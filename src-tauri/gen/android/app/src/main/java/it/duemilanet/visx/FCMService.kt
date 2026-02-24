package it.duemilanet.visx

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject

/**
 * ANDROID_VIS_APP: Firebase Cloud Messaging Service - Equivalent to iOS PKPushRegistry
 *
 * Receives push notifications for incoming calls when app is in background/killed.
 * This replaces the default FirebaseMessagingService from the plugin.
 *
 * Based on va1/FCMService.kt - Implements VoIP push notification flow:
 * 1. Receive FCM push with call data (From, DisplayName, CallID, RegisterServer)
 * 2. Start VoIPRegistrationService as Foreground Service (bypasses Android 14+ BAL restrictions)
 * 3. VoIPRegistrationService will:
 *    - Report incoming call to Telecom Framework (SELF_MANAGED)
 *    - Launch CallActivity to show UI over lockscreen
 *    - Launch MainActivity in headless mode to register SIP in background
 */
class FCMService : FirebaseMessagingService() {

    companion object {
        private const val TAG = "FCMService"
        private const val CHANNEL_ID = "incoming_calls"
        private const val NOTIFICATION_ID = 1001
    }

    override fun onCreate() {
        super.onCreate()
        Log.i(TAG, "FCMService created")
        createNotificationChannel()
    }

    /**
     * Called when a new FCM token is generated.
     * Just save to SharedPreferences - the token will be read at next REGISTER.
     * No need to force re-registration since we read the current token on every REGISTER.
     */
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.i(TAG, "[FCM TOKEN] New token received: ${token.take(20)}...")

        // Save token to SharedPreferences - will be used at next REGISTER
        getSharedPreferences("app_prefs", Context.MODE_PRIVATE)
            .edit()
            .putString("fcm_token", token)
            .apply()
    }

    /**
     * ANDROID_VIS_APP: Called when a push notification is received
     * Equivalent to iOS pushRegistry(_:didReceiveIncomingPushWith:for:completion:)
     *
     * Flow:
     * FCM Push → Start VoIPRegistrationService (Foreground Service)
     *          → VoIPRegistrationService launches CallActivity + MainActivity headless
     *          → MainActivity registers SIP in background
     *          → Wait for INVITE
     *          → Show Telecom UI
     */
    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        Log.i(TAG, "[INCOMING PUSH] Received at ${System.currentTimeMillis()}")
        Log.i(TAG, "From: ${message.from}")
        Log.i(TAG, "Data: ${message.data}")
        // ANDROID_VIS_APP: Extract call information from push notification
        // to parse custom-payload
        val fromUri = message.data["from-uri"] ?: message.data["FromUri"] ?: ""
        val callerName = message.data["display-name"] ?: message.data["DisplayName"] ?: "Unknown"
        val sipCallId = message.data["call-id"] ?: message.data["CallID"] ?: ""
        val callUUID = message.data["uuid"] ?: message.data["Uuid"] ?: java.util.UUID.randomUUID().toString()
        val locKey = message.data["loc-key"] ?: message.data["LocKey"] ?: "IC_MSG"
        val sendTime = message.data["send-time"] ?: message.data["SendTime"] ?: ""
        // ANDROID_VIS_APP: Parse custom-payload JSON to extract registerServer
        // custom-payload is a JSON string like: {"registerServer":"sip.example.com"}
        var registerServer = ""
        val customPayload = message.data["custom-payload"]
        if (!customPayload.isNullOrEmpty()) {
            try {
                val payloadJson = JSONObject(customPayload)
                registerServer = payloadJson.optString("registerServer", "")
                Log.i(TAG, " Parsed custom-payload: registerServer=$registerServer")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to parse custom-payload: ${e.message}", e)
            }
        }

        val hasVideo = false  // Not used yet

        // Extract caller ID from SIP URI (e.g., "sip:72@domain.com" -> "72")
        val callerId = if (fromUri.isNotEmpty()) {
            val match = """sip:([^@]+)""".toRegex().find(fromUri)
            match?.groupValues?.get(1) ?: fromUri
        } else { "Unknown" }

        Log.i(TAG, " Call Info:")
        Log.i(TAG, " From URI: $fromUri")
        Log.i(TAG, " Caller ID: $callerId")
        Log.i(TAG, " Caller Name: $callerName")
        Log.i(TAG, " SIP Call ID: $sipCallId")
        Log.i(TAG, " UUID: $callUUID")
        Log.i(TAG, " Register Server: $registerServer")
        Log.i(TAG, " Loc Key: $locKey")

        // ANDROID_VIS_APP: NEW FLOW - Start Foreground Service to handle registration
        // This bypasses Android 14+ Background Activity Launch restrictions
        // Flow: FCM → Foreground Service → Launch MainActivity headless → Register SIP → INVITE → Show Telecom UI
        Log.i(TAG, "[VoIP FLOW v2] Using Foreground Service for iOS-like behavior")
        Log.i(TAG, "[VoIP FLOW v2] Phase 1: Start VoIPRegistrationService")
        Log.i(TAG, "[VoIP FLOW v2] Phase 2: Service launches CallActivity + WebView in background")
        Log.i(TAG, "[VoIP FLOW v2] Phase 3: WebView registers SIP to $registerServer")
        Log.i(TAG, "[VoIP FLOW v2] Phase 4: Wait for INVITE to arrive")
        Log.i(TAG, "[VoIP FLOW v2] Phase 5: User can answer/reject from CallActivity")
        try {
            // ANDROID_VIS_APP: Start VoIPRegistrationService as Foreground Service
            // This service will handle the registration and wait for INVITE
            val serviceIntent = Intent(this, VoIPRegistrationService::class.java).apply {
                putExtra("callUUID", callUUID)
                putExtra("callerId", callerId)
                putExtra("callerName", callerName)
                putExtra("sipCallId", sipCallId)
                putExtra("registerServer", registerServer)
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent)
            } else {
                startService(serviceIntent)
            }

            Log.i(TAG, " VoIPRegistrationService started")
            Log.i(TAG, "Service will launch WebView → register SIP → wait for INVITE")

        } catch (e: Exception) {
            Log.e(TAG, " Failed to start VoIPRegistrationService: ${e.message}", e)
            Log.e(TAG, "Fallback: Using old hybrid flow")

            // ANDROID_VIS_APP: Fallback - Use old flow if service fails to start
            val callUUID = java.util.UUID.randomUUID().toString()
            try {
                TelecomHelper.reportIncomingCall(
                    context = this,
                    callUUID = callUUID,
                    sipCallId = sipCallId,
                    callerName = callerName,
                    callerId = callerId
                )
                launchAppForIncomingCall(callerId, callerName, sipCallId, registerServer)
            } catch (fallbackError: Exception) {
                Log.e(TAG, " Fallback also failed: ${fallbackError.message}", fallbackError)
                showIncomingCallNotification(callerId, callerName, sipCallId, registerServer)
            }
        }
    }

    /**
     * ANDROID_VIS_APP: Show incoming call notification as fallback
     * Used when Foreground Service fails to start
     */
    private fun showIncomingCallNotification(
        callerId: String,
        callerName: String,
        sipCallId: String,
        registerServer: String
    ) {
        val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        // ANDROID_VIS_APP: Intent to launch MainActivity with VoIP call data
        // This is used by fullScreenIntent to bypass Android 14 BAL restrictions
        val intent = Intent(this, MainActivity::class.java).apply {
            putExtra("voip_call_id", sipCallId)
            putExtra("voip_caller_name", callerName)
            putExtra("voip_caller_number", callerId)
            putExtra("voip_register_server", registerServer)
            putExtra("voip_push_received", true)
            putExtra("show_on_lockscreen", true)  // Tell MainActivity to show on lockscreen
            // CRITICAL: Bring activity to front and show on lockscreen
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }

        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE // MUTABLE for fullScreenIntent
        )

        // Answer action
        val answerIntent = Intent(Intent.ACTION_VIEW).apply {
            data = Uri.parse("visx://incoming_call?action=answer&callId=$sipCallId&name=$callerName&number=$callerId&registerServer=$registerServer")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

        val answerPendingIntent = PendingIntent.getActivity(
            this,
            1,
            answerIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // Reject action (handled in background via broadcast)
        val rejectIntent = Intent("it.duemilanet.visx.REJECT_CALL").apply {
            putExtra("callId", sipCallId)
            putExtra("name", callerName)
            putExtra("number", callerId)
            putExtra("registerServer", registerServer)
        }

        val rejectPendingIntent = PendingIntent.getBroadcast(
            this,
            2,
            rejectIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // Build notification
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_call)
            .setContentTitle("Incoming Call")
            .setContentText("$callerName ($callerId)")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setFullScreenIntent(pendingIntent, true)
            .setOngoing(true)
            .setAutoCancel(false)
            .addAction(
                android.R.drawable.ic_menu_call, "Answer",
                answerPendingIntent
            )
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel, "Reject",
                rejectPendingIntent
            )
            .build()

        notificationManager.notify(NOTIFICATION_ID, notification)
        Log.i(TAG, "Incoming call notification displayed")
    }

    /**
     * ANDROID_VIS_APP: Launch app in background for SIP registration
     * Used as fallback when VoIPRegistrationService fails
     */
    private fun launchAppForIncomingCall(
        callerId: String,
        callerName: String,
        sipCallId: String,
        registerServer: String
    ) {
        try {
Log.i(TAG, "[VoIP PUSH] Launching MainActivity in background")
            Log.i(TAG, "This will start WebView -> SIP register -> receive INVITE")
// ANDROID_VIS_APP: Launch MainActivity in background (like iOS VoIP push behavior)
            // This will:
            // 1. Start the WebView in background
            // 2. WebView will auto-register to SIP server
            // 3. Server will send INVITE
            // 4. TelecomBridge will show the native Android call UI
            val intent = Intent(this, MainActivity::class.java).apply {
                // Store VoIP call info for later retrieval by JavaScript
                putExtra("voip_call_id", sipCallId)
                putExtra("voip_caller_name", callerName)
                putExtra("voip_caller_number", callerId)
                putExtra("voip_register_server", registerServer)
                putExtra("voip_push_received", true)

                // CRITICAL: Use FLAG_ACTIVITY_SINGLE_TOP to ensure onNewIntent() is called
                // if MainActivity is already running, otherwise create new instance
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_NO_USER_ACTION

                // Don't bring to front - keep in background until INVITE arrives
                // Remove EXCLUDE_FROM_RECENTS to allow multiple launches
            }

            startActivity(intent)
            Log.i(TAG, " MainActivity launched/resumed in background - waiting for WebView to register and receive INVITE")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to launch MainActivity in background: ${e.message}", e)

            // If we can't launch in background, show notification as fallback
            Log.e(TAG, "Fallback: Showing notification for user to tap")
        }
    }

    /**
     * ANDROID_VIS_APP: Create notification channel for incoming calls
     */
    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID, "Incoming Calls",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Notifications for incoming VoIP calls"
                setSound(null, null) // We'll play custom ringtone
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 1000, 500, 1000)
                // CRITICAL: Show notifications on lockscreen
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }

            val notificationManager = getSystemService(NotificationManager::class.java)
            notificationManager.createNotificationChannel(channel)
            Log.i(TAG, "Notification channel created")
        }
    }
}
