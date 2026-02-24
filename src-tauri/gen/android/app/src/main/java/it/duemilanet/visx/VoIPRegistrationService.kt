package it.duemilanet.visx

import android.app.*
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat

/**
 * ANDROID_VIS_APP: Foreground Service that handles VoIP push registration flow
 *
 * LINPHONE_INTEGRATION: Migrato da sip.js (headless WebView) a Linphone SDK nativo
 *
 * This service bypasses Android 14+ Background Activity Launch restrictions by:
 * 1. Starting as a Foreground Service (always allowed)
 * 2. Reporting incoming call to Telecom Framework (SELF_MANAGED)
 * 3. Launching CallActivity to show UI over lockscreen
 * 4. Registering SIP via LinphoneManager (native, no WebView needed)
 * 5. Linphone SDK handles INVITE natively via callbacks
 *
 * This replicates iOS PKPushRegistry behavior on Android.
 * Based on va1/VoIPRegistrationService.kt
     */
class VoIPRegistrationService : Service() {

    companion object {
        private const val TAG = "VoIPRegistrationService"
        const val NOTIFICATION_ID = 1002  // Service/call notification (public for LinphoneManager to cancel)
        const val INCOMING_CALL_NOTIFICATION_ID = 2001  // Legacy ID, kept for backwards compatibility
        const val MISSED_CALLS_NOTIFICATION_ID = 3001  // Missed calls notification (public for LinphoneManager)
        private const val SERVICE_CHANNEL_ID = "voip_service_channel" // Channel for service notification (IMPORTANCE_MIN)
        private const val CALL_CHANNEL_ID = "incoming_call_channel" // Channel for call notification (IMPORTANCE_HIGH)
        const val MISSED_CALLS_CHANNEL_ID = "missed_calls_channel" // Channel for missed calls notification (IMPORTANCE_DEFAULT)
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private var callUUID: String? = null
    private var sipCallId: String? = null
    private var callerId: String? = null
    private var callerName: String? = null
    private var registerServer: String? = null

    // LINPHONE_INTEGRATION: Variabili per credenziali SIP (estratte da push notification)
    private var sipUsername: String? = null
    private var sipPassword: String? = null
    private var sipDomain: String? = null

    override fun onCreate() {
        super.onCreate()
        Log.i(TAG, "VoIPRegistrationService created")

        // Create notification channel
        createNotificationChannel()

        // ANDROID_VIS_APP: Acquire wake lock to keep CPU running while registering
        // 60 seconds should be enough for SIP registration + INVITE
        val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = powerManager.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK, "VoIPRegistrationService::WakeLock" )
        wakeLock?.acquire(60000L) // 60 seconds wake lock
        Log.i(TAG, "Wake lock acquired for 60 seconds")

        // LINPHONE_INTEGRATION: Register BroadcastReceiver to receive INVITE notification from LinphoneManager
val filter = android.content.IntentFilter().apply {
            addAction("it.duemilanet.visx.ACTION_INCOMING_CALL_INVITE")
            addAction("it.duemilanet.visx.ACTION_LAUNCH_ACTIVE_CALL")
        }
        registerReceiver(inviteReceiver, filter, android.content.Context.RECEIVER_NOT_EXPORTED)
        Log.i(TAG, "BroadcastReceiver registered for INVITE and ACTIVE_CALL notifications")

        // VOIP_PROCESS: Register receiver for app foreground/background events from main process
// REQUEST_STATE_FIX: Added ACTION_REQUEST_REGISTRATION_STATES
// Note: ACTION_CLEAR_MISSED_CALLS is handled via startService, not broadcast
        val appStateFilter = android.content.IntentFilter().apply {
            addAction(VISxApplication.ACTION_APP_FOREGROUND)
            addAction(VISxApplication.ACTION_APP_BACKGROUND)
            addAction(VISxApplication.ACTION_WEBVIEW_PAUSED)
            addAction(VISxApplication.ACTION_WEBVIEW_RESUMED)
            addAction(VISxApplication.ACTION_DEREGISTER_SIP)
            addAction(VISxApplication.ACTION_REQUEST_REGISTRATION_STATES)
        }
        registerReceiver(appStateReceiver, appStateFilter, android.content.Context.RECEIVER_NOT_EXPORTED)
        Log.i(TAG, " Registered receiver for app state broadcasts from main process")

        // FIREBASE_PROCESS_FIX: Initialize Firebase in :call process
        // Firebase auto-initializes only in main process, not in secondary processes like :call
        // Without this, FirebaseMessaging.getInstance() throws IllegalStateException:
        // "Default FirebaseApp is not initialized in this process it.duemilanet.visx:call"
try {
            if (com.google.firebase.FirebaseApp.getApps(this).isEmpty()) {
                com.google.firebase.FirebaseApp.initializeApp(this)
                Log.i(TAG, " Firebase initialized in :call process")
            } else {
                Log.i(TAG, "️ Firebase already initialized in this process")
            }
        } catch (e: Exception) {
            Log.e(TAG, " Failed to initialize Firebase: ${e.message}", e)
        }

        // FCM_TOKEN_FIX: Request FCM token on service start
        // This ensures the token is available for SIP registration
requestFcmToken()
    }

    /**
     * FCM_TOKEN_FIX: Request FCM token from Firebase and save to SharedPreferences
     * This is needed because FCMService.onNewToken might not be called if token was already generated
     */
    private fun requestFcmToken() {
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    Log.i(TAG, " FCM Token obtained: ${token.take(20)}...")
                    // Save to SharedPreferences (same location as FCMService.onNewToken)
                    getSharedPreferences("app_prefs", Context.MODE_PRIVATE)
                        .edit()
                        .putString("fcm_token", token)
                        .apply()
                    Log.i(TAG, " FCM Token saved to SharedPreferences")
                }
                .addOnFailureListener { e ->
                    Log.e(TAG, " Failed to get FCM token: ${e.message}", e)
                }
        } catch (e: Exception) {
            Log.e(TAG, " Error requesting FCM token: ${e.message}", e)
        }
    }

    // LINPHONE_INTEGRATION: BroadcastReceiver per ricevere notifiche INVITE e ACTIVE_CALL da LinphoneManager
    // Quando LinphoneManager riceve INVITE, invia broadcast invece di startForegroundService()
    // per evitare Android 12+ BAL restrictions
private val inviteReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: android.content.Context?, intent: android.content.Intent?) {
            when (intent?.action) { "it.duemilanet.visx.ACTION_INCOMING_CALL_INVITE" -> handleIncomingCallInvite(intent) "it.duemilanet.visx.ACTION_LAUNCH_ACTIVE_CALL" -> handleLaunchActiveCall(intent)
                else -> Log.w(TAG, "️ Unknown broadcast action: ${intent?.action}")
            }
        }

        private fun handleIncomingCallInvite(intent: android.content.Intent) {
            Log.i(TAG, " [INVITE BROADCAST] Received from LinphoneManager")
                val sipCallId = intent.getStringExtra("call_id")
                val callUUID = intent.getStringExtra("call_uuid")
                val callerName = intent.getStringExtra("caller_name")
                val callerNumber = intent.getStringExtra("caller_number")

                // CALL_INFO_AVATAR: Extract avatar URL from broadcast
val avatarUrl = intent.getStringExtra("avatar_url")

                Log.i(TAG, " Call ID: $sipCallId")
                Log.i(TAG, " UUID: $callUUID")
                Log.i(TAG, " Caller: $callerName ($callerNumber)")
                if (avatarUrl != null) {
                    Log.i(TAG, " Avatar: $avatarUrl")
                }

                // ANDROID 14+ FIX: Ensure service is in foreground BEFORE showing CallStyle notification
                // If service was started from push without foreground, we need to call startForeground() now
                // CallStyle notifications for VoIP calls are ALLOWED even from background
// CRITICAL: Only create temp notification if service is NOT already running
                // If service is already running from previous call, skip this to avoid showing "used to keep" again
                if (!isServiceRunning) {
                    try {
                        val tempNotification = createConnectingNotification()
                        startForeground(NOTIFICATION_ID, tempNotification)
                        Log.i(TAG, " Service is now foreground (required for CallStyle notification)")
                    } catch (e: Exception) {
                        Log.w(TAG, "️ startForeground() failed (may already be foreground): ${e.message}")
                    }
                } else {
                    Log.i(TAG, "️ Service already foreground, skipping temp notification")
                }

                // Use NotificationCompat.CallStyle with fullScreenIntent (like Linphone does)
                // This is the CORRECT way to show incoming call on lockscreen
try {
                    val serviceContext = this@VoIPRegistrationService

                    // Report to Telecom Framework
                    // for localization
                    val unknownStr = LocalizedStrings.get(serviceContext, LocalizedStrings.UNKNOWN)
                    TelecomHelper.reportIncomingCall(
                        context = serviceContext,
                        callUUID = callUUID ?: "",
                        sipCallId = sipCallId ?: "",
                        callerName = callerName ?: unknownStr,
                        callerId = callerNumber ?: unknownStr
                    )
                    Log.i(TAG, " Call reported to Telecom Framework")

                    // Create Person object for CallStyle
                    val caller = androidx.core.app.Person.Builder()
                        .setName(callerName ?: unknownStr)
                        .setImportant(true)
                        .build()

                    // CRITICAL FIX: Answer button points DIRECTLY to CallActivity (NOT BroadcastReceiver!)
                    // This avoids trampoline detection since there's no intermediate component
                    // CallActivity will auto-accept the call when it receives auto_accept=true extra
val answerIntent = android.content.Intent(serviceContext, it.duemilanet.visx.CallActivity::class.java).apply {
                        addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        putExtra("call_id", sipCallId)
                        putExtra("call_uuid", callUUID)
                        putExtra("caller_name", callerName)
                        putExtra("caller_number", callerNumber)
                        putExtra("is_incoming", true)
                        putExtra("is_active", false)
                        putExtra("auto_accept", true)  // Tell CallActivity to auto-accept this call
                        putExtra("notificationId", INCOMING_CALL_NOTIFICATION_ID)  // So CallActivity can dismiss the notification

                        // CALL_INFO_AVATAR: Pass avatar URL to CallActivity
if (avatarUrl != null) {
                            putExtra("avatar_url", avatarUrl)
                        }
                    }

                    // Use getActivity (not getBroadcast) with CREATOR mode for BAL exemption
                    val answerOptions = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        val options = android.app.ActivityOptions.makeBasic()
                        options.pendingIntentCreatorBackgroundActivityStartMode =
                            android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                        options.toBundle()
                    } else {
                        null
                    }

                    val answerPendingIntent = android.app.PendingIntent.getActivity(
                        serviceContext,
                        1001,
                        answerIntent,
                        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                        answerOptions
                    )

                    // Create PendingIntent for decline action (broadcast to NotificationActionReceiver)
                    // CRITICAL FIX: Use explicit Intent with ComponentName instead of implicit Intent
                    // Implicit broadcasts may not work on Android 8+ (background restrictions)
val declineIntent = android.content.Intent(serviceContext, NotificationActionReceiver::class.java).apply {
                        action = "it.duemilanet.visx.ACTION_DECLINE_CALL"
                        putExtra("call_id", sipCallId)
                        putExtra("call_uuid", callUUID)
                    }
                    val declinePendingIntent = android.app.PendingIntent.getBroadcast(
                        serviceContext,
                        1002,
                        declineIntent,
                        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
                    )

                    // Create CallStyle for incoming call
                    val callStyle = androidx.core.app.NotificationCompat.CallStyle.forIncomingCall(
                        caller,
                        declinePendingIntent,
                        answerPendingIntent
                    )

                    // Create fullScreenIntent to launch CallActivity
                    val callActivityIntent = android.content.Intent(serviceContext, it.duemilanet.visx.CallActivity::class.java).apply {
                        addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        putExtra("call_id", sipCallId)
                        putExtra("call_uuid", callUUID)
                        putExtra("caller_name", callerName)
                        putExtra("caller_number", callerNumber)
                        putExtra("is_incoming", true)
                        putExtra("is_active", false)
                        putExtra("notificationId", INCOMING_CALL_NOTIFICATION_ID)  // So CallActivity can dismiss the notification

                        // CALL_INFO_AVATAR: Pass avatar URL to CallActivity
if (avatarUrl != null) {
                            putExtra("avatar_url", avatarUrl)
                        }
                    }

                    // CRITICAL: Create ActivityOptions to allow background activity start (like Linphone does)
                    // This is the KEY to bypass BAL restrictions on Android 14+
                    val activityOptions = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        android.app.ActivityOptions.makeBasic().apply {
                            pendingIntentCreatorBackgroundActivityStartMode =
                                android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                        }
                    } else {
                        android.app.ActivityOptions.makeBasic()
                    }

                    val fullScreenPendingIntent = android.app.PendingIntent.getActivity(
                        serviceContext,
                        System.currentTimeMillis().toInt(),
                        callActivityIntent,
                        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                        activityOptions.toBundle()  // Pass ActivityOptions to allow background launch
                    )

                    // Build notification with CallStyle
                    val notification = androidx.core.app.NotificationCompat.Builder(serviceContext, CALL_CHANNEL_ID)
                        .setSmallIcon(android.R.drawable.sym_call_incoming)
                        .setContentTitle(LocalizedStrings.get(serviceContext, LocalizedStrings.INCOMING_CALL))
                        .setContentText("$callerName ($callerNumber)")
                        .setStyle(callStyle)  // CRITICAL: Use CallStyle
                        .setPriority(androidx.core.app.NotificationCompat.PRIORITY_MAX)
                        .setCategory(androidx.core.app.NotificationCompat.CATEGORY_CALL)
                        .setVisibility(androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC)
                        .setContentIntent(fullScreenPendingIntent)
                        .setFullScreenIntent(fullScreenPendingIntent, true)
                        .setOngoing(true)
                        .setAutoCancel(false)
                        .build()

                    // CRITICAL: fullScreenIntent triggers ONLY when notification is shown for the FIRST TIME
                    // If we call startForeground() again with same ID, Android WON'T re-trigger fullScreenIntent
                    // Solution: Cancel old notification, then show NEW notification with notify()
                    val notificationManager = serviceContext.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager

                    // Cancel the "Connecting..." notification
                    notificationManager.cancel(NOTIFICATION_ID)
                    Log.i(TAG, " Cancelled old 'Connecting...' notification")

                    // Show NEW notification with fullScreenIntent using notify() with DIFFERENT ID
                    // This triggers fullScreenIntent because it's a NEW notification
                    notificationManager.notify(INCOMING_CALL_NOTIFICATION_ID, notification)
                    Log.i(TAG, " NEW CallStyle notification with fullScreenIntent shown - should trigger fullScreenIntent!")

                } catch (e: Exception) {
                    Log.e(TAG, " Failed to show CallStyle notification: ${e.message}", e)
                }
        }

        private fun handleLaunchActiveCall(intent: android.content.Intent) {
            Log.i(TAG, " [ACTIVE CALL] Received request to launch CallActivity in ACTIVE state")

            val sipCallId = intent.getStringExtra("call_id")
            val callUUID = intent.getStringExtra("call_uuid")
            val callerName = intent.getStringExtra("caller_name")
            val callerNumber = intent.getStringExtra("caller_number")
            val isActive = intent.getBooleanExtra("is_active", true)

            Log.i(TAG, " Call ID: $sipCallId")
            Log.i(TAG, " UUID: $callUUID")
            Log.i(TAG, " Caller: $callerName ($callerNumber)")
            Log.i(TAG, " Active: $isActive")

            try {
                val serviceContext = this@VoIPRegistrationService

                // Launch CallActivity DIRECTLY from Foreground Service
                // This bypasses BAL restrictions
                val callActivityIntent = Intent(serviceContext, it.duemilanet.visx.CallActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    putExtra("call_id", sipCallId)
                    putExtra("call_uuid", callUUID)
                    putExtra("caller_name", callerName)
                    putExtra("caller_number", callerNumber)
                    putExtra("is_incoming", false)
                    putExtra("is_active", isActive)
                }

                // CRITICAL FIX: Use applicationContext instead of serviceContext!
                // Linphone uses Application context, not Service context
                // This is the key difference that makes it work!
val appContext = applicationContext

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    Log.i(TAG, " Android 14+ - Using Application Context + PendingIntent with CREATOR and SENDER modes")

                    // CREATOR mode: Set when creating the PendingIntent
                    val creatorOptions = android.app.ActivityOptions.makeBasic()
                    creatorOptions.pendingIntentCreatorBackgroundActivityStartMode =
                        android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED

                    val pendingIntent = android.app.PendingIntent.getActivity(
                        appContext,  // ← Use APPLICATION context like Linphone!
                        System.currentTimeMillis().toInt(),
                        callActivityIntent,
                        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                        creatorOptions.toBundle()
                    )

                    // SENDER mode: Set when sending the PendingIntent
                    val senderOptions = android.app.ActivityOptions.makeBasic()
                    senderOptions.pendingIntentBackgroundActivityStartMode =
                        android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED

                    pendingIntent.send(appContext, 0, null, null, null, null, senderOptions.toBundle())
                    Log.i(TAG, " CallActivity PendingIntent sent with Application Context + CREATOR+SENDER modes")
                } else {
                    Log.i(TAG, " Android 13 or below - Direct startActivity() with Application Context")
                    appContext.startActivity(callActivityIntent)
                    Log.i(TAG, " CallActivity launched for ACTIVE call")
                }
            } catch (e: Exception) {
                Log.e(TAG, " Failed to launch CallActivity for active call: ${e.message}", e)
            }
        }
    }

    // VOIP_PROCESS: BroadcastReceiver for app state events from main process
    // When main process changes state, it sends broadcast to :call process
    // We then notify LinphoneManager to register/unregister accordingly
private val appStateReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: android.content.Context?, intent: android.content.Intent?) {
            val linphoneManager = try {
                LinphoneManager.getInstanceOrNull()
            } catch (e: Exception) {
                Log.w(TAG, "️ Could not get LinphoneManager: ${e.message}")
                null
            }

            when (intent?.action) {
                VISxApplication.ACTION_APP_FOREGROUND -> {
                    Log.i(TAG, " [APP STATE] Received APP_FOREGROUND from main process")
                    linphoneManager?.onScreenOn()
                    Log.i(TAG, " Notified LinphoneManager: app foreground (register)")
                }
                VISxApplication.ACTION_APP_BACKGROUND -> {
                    Log.i(TAG, " [APP STATE] Received APP_BACKGROUND from main process")
                    linphoneManager?.onScreenOff()
                    Log.i(TAG, " Notified LinphoneManager: app background (may unregister)")
                }
                VISxApplication.ACTION_WEBVIEW_PAUSED -> {
                    Log.i(TAG, " [APP STATE] Received WEBVIEW_PAUSED from main process")
                    linphoneManager?.onWebViewPaused()
                    Log.i(TAG, " Notified LinphoneManager: WebView paused")
                }
                VISxApplication.ACTION_WEBVIEW_RESUMED -> {
                    Log.i(TAG, " [APP STATE] Received WEBVIEW_RESUMED from main process")
                    linphoneManager?.onWebViewResumed()
                    Log.i(TAG, " Notified LinphoneManager: WebView resumed")
                }
                VISxApplication.ACTION_DEREGISTER_SIP -> {
                    Log.i(TAG, " [APP STATE] Received DEREGISTER_SIP from main process")
                    linphoneManager?.unregisterAll()
                    Log.i(TAG, " LinphoneManager: SIP deregistered")
                }
                VISxApplication.ACTION_REQUEST_REGISTRATION_STATES -> {
                    // REQUEST_STATE_FIX: WebView loads lines AFTER registration completed
                    // Re-broadcast current state for all accounts so frontend can update UI
Log.i(TAG, " [APP STATE] Received REQUEST_REGISTRATION_STATES from main process")
                    context?.let { ctx ->
                        linphoneManager?.broadcastAllRegistrationStates(ctx)
                    }
                    Log.i(TAG, " LinphoneManager: Registration states broadcasted")
                }
                // Note: ACTION_CLEAR_MISSED_CALLS is handled via startService in onStartCommand
                // because broadcasts with RECEIVER_NOT_EXPORTED don't work cross-process
            }
        }
    }

    // ANDROID_VIS_APP: Track if service is already running to avoid duplicate setup
private var isServiceRunning = false

    // NOTIFICATION_SMART_REMOVAL: Handler and runnable for timeout-based notification removal
    private val notificationHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private var notificationTimeoutRunnable: Runnable? = null
    private var isWaitingForRegistration = false
    private val NOTIFICATION_TIMEOUT_MS = 5000L  // 5 seconds timeout

    /**
     * NOTIFICATION_SMART_REMOVAL: Remove "Connecting..." notification intelligently
     *
     * Logic:
     * 1. If all lines already registered -> remove immediately
     * 2. If registration in progress -> wait for RegistrationState.Ok/Failed
     * 3. Timeout after 5 seconds -> remove anyway
     */
    private fun scheduleConnectingNotificationRemoval() {
        // Cancel any existing timeout
        notificationTimeoutRunnable?.let { notificationHandler.removeCallbacks(it) }

        // Check if already registered
        val linphoneManager = try {
            LinphoneManager.getInstanceOrNull()
        } catch (e: Exception) {
            null
        }

        val allRegistered = linphoneManager?.areAllLinesRegistered() ?: false

        if (allRegistered) {
            // Already registered - remove notification after short delay
            Log.i(TAG, " All lines already registered - removing notification in 500ms")
            notificationHandler.postDelayed({
                removeConnectingNotification()
            }, 500)
        } else {
            // Not yet registered - set up listener and timeout
            Log.i(TAG, " Registration in progress - waiting for completion (timeout: ${NOTIFICATION_TIMEOUT_MS}ms)")
            isWaitingForRegistration = true

            // Set up timeout
            notificationTimeoutRunnable = Runnable {
                Log.i(TAG, " Notification timeout reached - removing notification")
                isWaitingForRegistration = false
                removeConnectingNotification()
            }
            notificationHandler.postDelayed(notificationTimeoutRunnable!!, NOTIFICATION_TIMEOUT_MS)
        }
    }

    /**
     * NOTIFICATION_SMART_REMOVAL: Called by LinphoneManager when registration state changes
     */
    fun onRegistrationComplete() {
        if (isWaitingForRegistration) {
            Log.i(TAG, " Registration complete - removing notification")
            isWaitingForRegistration = false
            notificationTimeoutRunnable?.let { notificationHandler.removeCallbacks(it) }
            notificationHandler.postDelayed({
                removeConnectingNotification()
            }, 300)  // Small delay to ensure UI updates
        }
    }

    /**
     * NOTIFICATION_SMART_REMOVAL: Actually remove the foreground notification
     * Only removes if there are no active calls (to preserve ongoing call notification)
     */
    private fun removeConnectingNotification() {
        try {
            // Check if there are active calls - don't remove notification during a call
            val hasActiveCalls = try {
                LinphoneManager.getInstanceOrNull()?.hasActiveCalls() ?: false
            } catch (e: Exception) {
                false
            }

            if (hasActiveCalls) {
                Log.i(TAG, " Active call in progress - keeping notification visible")
                return
            }

            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
            Log.i(TAG, " 'Connecting...' notification removed")
        } catch (e: Exception) {
            Log.w(TAG, "️ Failed to remove notification: ${e.message}")
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
Log.i(TAG, "[VoIP Registration Service] onStartCommand called")
        Log.d(TAG, "[ANR_DEBUG] onStartCommand START - action: ${intent?.action}, thread: ${Thread.currentThread().name}")
        Log.i(TAG, "Service already running: $isServiceRunning")
        Log.i(TAG, "Action: ${intent?.action}")
// Check if this is an action from notification buttons
        val action = intent?.action

        // NOTIFICATION_SMART_REMOVAL: Handle registration complete notification from LinphoneManager
        if (action == "it.duemilanet.visx.ACTION_REGISTRATION_COMPLETE") {
            Log.i(TAG, " [SERVICE] Received REGISTRATION_COMPLETE from LinphoneManager")
            onRegistrationComplete()
            return START_STICKY
        }

        // VOIP_PROCESS_FIX: Handle start from MainActivity (app opened)
        // This keeps the service running so LinphoneManager lives in :call process
if (action == VISxApplication.ACTION_START_VOIP_SERVICE) {
            return handleStartVoIPService()
        }

        // VOIP_PROCESS_FIX: Handle SIP registration request from main process
        // Also handle literal action string from Rust JNI (can't use Kotlin constant)
if (action == VISxApplication.ACTION_REGISTER_SIP_FROM_STORAGE ||
            action == "it.duemilanet.visx.ACTION_REGISTER_SIP_FROM_STORAGE") {
            return handleRegisterSipFromStorage(intent)
        }

        // CROSS_PROCESS_FIX: Handle request registration states via startService (not broadcast)
        // Broadcasts with RECEIVER_NOT_EXPORTED don't work cross-process!
// LINPHONE_REINIT_FIX: If LinphoneManager is null, reinitialize and register
        // This happens when the :call process was killed and needs to restart
if (action == VISxApplication.ACTION_REQUEST_REGISTRATION_STATES ||
            action == "it.duemilanet.visx.ACTION_REQUEST_REGISTRATION_STATES") {
            Log.i(TAG, " [SERVICE] Received REQUEST_REGISTRATION_STATES via startService")
            var linphoneManager = try {
                LinphoneManager.getInstanceOrNull()
            } catch (e: Exception) {
                Log.w(TAG, "️ Could not get LinphoneManager: ${e.message}")
                null
            }

            // LINPHONE_REINIT_FIX: If LinphoneManager is null, we need to reinitialize
            // This happens when the :call process was killed/frozen by Android
            if (linphoneManager == null) {
                Log.w(TAG, "️ LinphoneManager is null - process was killed, reinitializing...")

                // Start as foreground service first (Android requirement)
                if (!isServiceRunning) {
                    val notification = createConnectingNotification()
                    startForeground(NOTIFICATION_ID, notification)
                    isServiceRunning = true
                    Log.i(TAG, " Service started in foreground")
                }

                // Initialize LinphoneManager and register from storage
                linphoneManager = LinphoneManager.getInstance(this)
                linphoneManager.initialize()
                linphoneManager.registerAllFromStorage(this, null)  // null = use server from storage
                Log.i(TAG, " LinphoneManager reinitialized and registering from storage")

                // NOTIFICATION_SMART_REMOVAL: Schedule notification removal
                scheduleConnectingNotificationRemoval()
            } else {
                linphoneManager.broadcastAllRegistrationStates(this)
                Log.i(TAG, " Registration states broadcasted")
            }
            return START_STICKY
        }

        // CROSS_PROCESS_FIX: Handle app foreground/background via startService
        // VISxApplication now uses startService instead of broadcast for cross-process
// LINPHONE_REINIT_FIX: If LinphoneManager is null, reinitialize and register
if (action == VISxApplication.ACTION_APP_FOREGROUND ||
            action == "it.duemilanet.visx.ACTION_APP_FOREGROUND") {
            Log.i(TAG, " [SERVICE] Received APP_FOREGROUND via startService")
            var linphoneManager = try {
                LinphoneManager.getInstanceOrNull()
            } catch (e: Exception) {
                Log.w(TAG, "️ Could not get LinphoneManager: ${e.message}")
                null
            }

            // LINPHONE_REINIT_FIX: If LinphoneManager is null, we need to reinitialize
            if (linphoneManager == null) {
                Log.w(TAG, "️ LinphoneManager is null - process was killed, reinitializing...")

                // Start as foreground service first (Android requirement)
                if (!isServiceRunning) {
                    val notification = createConnectingNotification()
                    startForeground(NOTIFICATION_ID, notification)
                    isServiceRunning = true
                    Log.i(TAG, " Service started in foreground")
                }

                // Initialize LinphoneManager and register from storage
                linphoneManager = LinphoneManager.getInstance(this)
                linphoneManager.initialize()
                linphoneManager.registerAllFromStorage(this, null)  // null = use server from storage
                Log.i(TAG, " LinphoneManager reinitialized and registering from storage")

                // NOTIFICATION_SMART_REMOVAL: Schedule notification removal
                scheduleConnectingNotificationRemoval()
            } else {
                linphoneManager.onScreenOn()
                Log.i(TAG, " Notified LinphoneManager: app foreground (register)")
            }
            return START_STICKY
        }

        if (action == VISxApplication.ACTION_APP_BACKGROUND ||
            action == "it.duemilanet.visx.ACTION_APP_BACKGROUND") {
            Log.i(TAG, " [SERVICE] Received APP_BACKGROUND via startService")
            val linphoneManager = try {
                LinphoneManager.getInstanceOrNull()
            } catch (e: Exception) {
                Log.w(TAG, "️ Could not get LinphoneManager: ${e.message}")
                null
            }
            linphoneManager?.onScreenOff()
            Log.i(TAG, " Notified LinphoneManager: app background (may unregister)")
            return START_STICKY
        }

        // MISSED_CALLS_NOTIFICATION: Handle clear missed calls via startService
        // Broadcasts with RECEIVER_NOT_EXPORTED don't work cross-process!
if (action == VISxApplication.ACTION_CLEAR_MISSED_CALLS ||
            action == "it.duemilanet.visx.ACTION_CLEAR_MISSED_CALLS") {
            Log.i(TAG, " [SERVICE] Received CLEAR_MISSED_CALLS via startService")
            try {
                // Clear the missed call count in SecureStorage (in :call process)
                val secureStorage = SecureStorageManager(this)
                secureStorage.clearMissedCallCount()

                // Cancel the notification
                val notificationManager = getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                notificationManager.cancel(MISSED_CALLS_NOTIFICATION_ID)

                Log.i(TAG, " Missed calls count cleared and notification dismissed")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to clear missed calls: ${e.message}", e)
            }
            return START_STICKY
        }

        // CALL_HISTORY_SYNC: Handle clear call history via startService
        // Called from AndroidSecureStorageBridge.getAndClearCallHistory() after syncing calls
        // This clears the backup storage in :call process to prevent duplicates on app restart
if (action == VISxApplication.ACTION_CLEAR_CALL_HISTORY ||
            action == "it.duemilanet.visx.ACTION_CLEAR_CALL_HISTORY") {
            Log.i(TAG, " [SERVICE] Received CLEAR_CALL_HISTORY via startService")
            try {
                val secureStorage = SecureStorageManager(this)
                secureStorage.clearCallHistory()
                Log.i(TAG, " Call history cleared from SecureStorage (:call process)")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to clear call history: ${e.message}", e)
            }
            return START_STICKY
        }

        // CALL_HISTORY_SYNC: Handle sync call history request via startService
        // Called from MainActivity.onCreate() to get calls saved while app was killed
        // Reads from SecureStorage and sends each call via broadcast to main process
if (action == VISxApplication.ACTION_SYNC_CALL_HISTORY ||
            action == "it.duemilanet.visx.ACTION_SYNC_CALL_HISTORY") {
            Log.i(TAG, " [SERVICE] Received SYNC_CALL_HISTORY via startService")
            try {
                val secureStorage = SecureStorageManager(this)
                val callHistoryJson = secureStorage.getCallHistory()

                if (callHistoryJson.isNotEmpty() && callHistoryJson != "[]") {
                    val callsArray = org.json.JSONArray(callHistoryJson)
                    Log.i(TAG, " Syncing ${callsArray.length()} calls from SecureStorage to main process")

                    for (i in 0 until callsArray.length()) {
                        val callJson = callsArray.optJSONObject(i)
                        if (callJson != null) {
                            // Send each call via broadcast (main process adds to pendingCalls list)
                            val broadcastIntent = android.content.Intent("it.duemilanet.visx.CALL_HISTORY_UPDATED").apply {
                                setPackage(packageName)
                                putExtra("callJson", callJson.toString())
                                putExtra("callId", callJson.optString("id", ""))
                                putExtra("callType", callJson.optString("type", ""))
                                putExtra("callerNumber", callJson.optString("number", ""))
                                putExtra("callerName", callJson.optString("displayName", ""))
                            }
                            sendBroadcast(broadcastIntent)
                            Log.i(TAG, " Sent call ${i + 1}/${callsArray.length()}: ${callJson.optString("id", "")}")
                        }
                    }
                    Log.i(TAG, " All calls synced to main process")
                } else {
                    Log.i(TAG, " No calls to sync from SecureStorage")
                }
            } catch (e: Exception) {
                Log.e(TAG, " Failed to sync call history: ${e.message}", e)
            }
            return START_STICKY
        }

        // VOIP_PROCESS_FIX: Handle make call request from main process
if (action == "it.duemilanet.visx.ACTION_MAKE_CALL") {
            return handleMakeCall(intent)
        }

        // CROSS_PROCESS_STORAGE: Handle credential sync from main process
        // AndroidSecureStorageBridge sends these when WebView saves credentials
        if (action == AndroidSecureStorageBridge.ACTION_SAVE_CREDENTIALS) {
            return handleSaveCredentials(intent)
        }

        if (action == AndroidSecureStorageBridge.ACTION_SAVE_TOKENS) {
            return handleSaveTokens(intent)
        }

        if (action == AndroidSecureStorageBridge.ACTION_SAVE_LANGUAGE) {
            return handleSaveLanguage(intent)
        }

        if (action == AndroidSecureStorageBridge.ACTION_SAVE_THEME) {
            return handleSaveTheme(intent)
        }

        if (action == AndroidSecureStorageBridge.ACTION_CLEAR_CREDENTIALS) {
            return handleClearCredentials()
        }

        if (action == AndroidSecureStorageBridge.ACTION_SAVE_LINPHONE_SETTINGS) {
            return handleSaveLinphoneSettings(intent)
        }

        // CROSS_PROCESS_FIX: Handle check/register line request from main process
        if (action == "it.duemilanet.visx.ACTION_CHECK_REGISTER_LINE") {
            return handleCheckRegisterLine(intent)
        }

        if (action == "ACTION_ACCEPT_CALL" || action == "ACTION_DECLINE_CALL") {
            handleNotificationAction(action, intent)
            return START_NOT_STICKY
        }

        // ONGOING_CALL_NOTIFICATION: Update to "Chiamata in corso" notification
        // This replaces the incoming call notification with ongoing call notification
        // Called from LinphoneManager when call state becomes StreamsRunning
        // Notification is ALWAYS visible during call (standard VoIP behavior)
// AUDIO_FIX: Removed stopForeground() call - it was causing audio streams to fail (error -19)
        // Now we just update the notification in place without ever leaving foreground state
if (action == "UPDATE_TO_ONGOING_CALL") {
Log.i(TAG, "[UPDATE TO ONGOING] Request from LinphoneManager")
Log.d(TAG, "[ANR_DEBUG] UPDATE_TO_ONGOING_CALL START")
val callId = intent.getStringExtra("call_id")
            val callUUID = intent.getStringExtra("call_uuid")
            val callerName = intent.getStringExtra("caller_name")
            val callerNumber = intent.getStringExtra("caller_number")
            val avatarUrl = intent.getStringExtra("avatar_url")

            Log.i(TAG, "Call ID: $callId")
            Log.i(TAG, "Caller: $callerName ($callerNumber)")

            // AUDIO_FIX: DO NOT call stopForeground() here!
            // Calling stopForeground() causes Android to release audio resources,
            // which makes Linphone's audio streams fail with error -19 (ENODEV)
            // Instead, just call startForeground() with the new notification - Android will update it in place
// Create ongoing call notification
            // Notification stays visible during entire call (even with CallActivity open)
            // This is standard behavior for VoIP apps (WhatsApp, Telegram, etc.)
            Log.d(TAG, "[ANR_DEBUG] creating ongoing notification...")
            val ongoingNotification = createOngoingCallNotification(
                callId, callUUID, callerName, callerNumber, avatarUrl
            )
            Log.d(TAG, "[ANR_DEBUG] notification created, calling startForeground...")

            // AUDIO_FIX: Use SAME notification ID (1002) for all foreground notifications
            // This ensures Android truly replaces the notification without any foreground transitions
startForeground(NOTIFICATION_ID, ongoingNotification)
            Log.d(TAG, "[ANR_DEBUG] startForeground done")
            Log.i(TAG, " Updated to 'Chiamata in corso' notification (ID 1002) - no stopForeground")

            return START_STICKY  // Keep service alive during call
        }

        // CRITICAL FIX: Stop foreground when call ends (remove notification)
        // but keep service running in background to manage the call
if (action == "STOP_FOREGROUND") {
            Log.i(TAG, " Stopping service as foreground (removing notification)")
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
            Log.i(TAG, " Service notification removed (service still running in background)")
            return START_STICKY  // Keep service alive during call
        }

        // Check if this is a request to launch CallActivity (from NotificationActionReceiver)
if (action == "ACTION_LAUNCH_CALL_ACTIVITY") {
            handleLaunchCallActivity(intent)
            return START_NOT_STICKY
        }

        // Check if this is a request to launch CallActivity for incoming call (from LinphoneManager)
if (action == "ACTION_LAUNCH_INCOMING_CALL") {
            handleLaunchIncomingCall(intent)
            return START_STICKY  // Keep service alive during call
        }

        // CRITICAL FIX: Check if this is an incoming call while service is already running
        // Case 1 (from push): Service just started, show "Connecting..." and register SIP
        // Case 2 (app registered): Service may be running, just show incoming call UI
val showIncomingCall = intent?.getBooleanExtra("show_incoming_call", false) ?: false

        if (showIncomingCall && isServiceRunning) {
            // Service already running (from previous push or call)
            // Just handle the new incoming call, don't re-register
            Log.i(TAG, " Service already running, handling new incoming call")

            // CRITICAL FIX: When startForegroundService() is used, MUST call startForeground()
            // within 5 seconds even if service is already running!
            // Otherwise: ForegroundServiceDidNotStartInTimeException
try {
                val tempNotification = createConnectingNotification()
                startForeground(NOTIFICATION_ID, tempNotification)
                Log.i(TAG, " startForeground() called (required by Android for startForegroundService)")
            } catch (e: Exception) {
                Log.w(TAG, "️ startForeground() failed: ${e.message}")
            }

            val newCallId = intent?.getStringExtra("call_id")
            val newCallUuid = intent?.getStringExtra("call_uuid")
            val newCallerName = intent?.getStringExtra("caller_name")
            val newCallerNumber = intent?.getStringExtra("caller_number")

            // CALL_INFO_AVATAR: Extract avatar URL
val avatarUrl = intent?.getStringExtra("avatar_url")

            Log.i(TAG, " New Call ID: $newCallId")
            Log.i(TAG, " Caller: $newCallerName ($newCallerNumber)")
            if (avatarUrl != null) {
                Log.i(TAG, " Avatar: $avatarUrl")
            }

            // CRITICAL FIX: Don't send broadcast - call handleIncomingCallInvite directly
            // Sending broadcast from within onStartCommand() may not work reliably
val callIntent = Intent("it.duemilanet.visx.ACTION_INCOMING_CALL_INVITE").apply {
                putExtra("call_id", newCallId)
                putExtra("call_uuid", newCallUuid)
                putExtra("caller_name", newCallerName)
                putExtra("caller_number", newCallerNumber)

                // CALL_INFO_AVATAR: Pass avatar URL
if (avatarUrl != null) {
                    putExtra("avatar_url", avatarUrl)
                }
            }

            // Call directly instead of broadcast
            inviteReceiver.onReceive(this, callIntent)
            Log.i(TAG, " handleIncomingCallInvite called directly")

            // NOTIFICATION_SMART_REMOVAL: The CallStyle notification will replace the "Connecting..." one
            // but schedule removal anyway in case something goes wrong
            scheduleConnectingNotificationRemoval()

            return START_STICKY  // Keep service alive
        }

        if (showIncomingCall && !isServiceRunning) {
            // First time starting service for incoming call (app was already registered)
            // Start as foreground and show incoming call UI DIRECTLY
            Log.i(TAG, " Service starting for incoming call (app already registered)")

            // Extract call data
            callUUID = intent?.getStringExtra("call_uuid")
            sipCallId = intent?.getStringExtra("call_id")
            callerId = intent?.getStringExtra("caller_number")
            callerName = intent?.getStringExtra("caller_name")

            // CALL_INFO_AVATAR: Extract avatar URL
val avatarUrl = intent?.getStringExtra("avatar_url")

            Log.i(TAG, " Call UUID: $callUUID")
            Log.i(TAG, " SIP Call ID: $sipCallId")
            Log.i(TAG, " Caller: $callerName ($callerId)")
            if (avatarUrl != null) {
                Log.i(TAG, " Avatar: $avatarUrl")
            }

            // CRITICAL FIX: Don't show "Connecting..." notification!
            // Show CallStyle notification directly via inviteReceiver
            // First start as foreground with minimal notification (Android requirement)
val tempNotification = createConnectingNotification()
            startForeground(NOTIFICATION_ID, tempNotification)
            isServiceRunning = true
            Log.i(TAG, " Service started in foreground with temp notification")

            // Immediately trigger incoming call UI (will replace temp notification)
            // Call directly instead of broadcast for reliability
val callIntent = Intent("it.duemilanet.visx.ACTION_INCOMING_CALL_INVITE").apply {
                putExtra("call_id", sipCallId)
                putExtra("call_uuid", callUUID)
                putExtra("caller_name", callerName)
                putExtra("caller_number", callerId)

                // CALL_INFO_AVATAR: Pass avatar URL
if (avatarUrl != null) {
                    putExtra("avatar_url", avatarUrl)
                }
            }
            inviteReceiver.onReceive(this, callIntent)
            Log.i(TAG, " handleIncomingCallInvite called directly - CallStyle notification will be shown")

            // NOTIFICATION_SMART_REMOVAL: Schedule removal in case CallStyle fails
            scheduleConnectingNotificationRemoval()

            return START_STICKY  // Keep service alive during call
        }

        // Normal flow: Started from FCM push notification
        // Need to register SIP and wait for INVITE
        Log.i(TAG, " Starting from push notification - will register SIP")

        // ANDROID_VIS_APP: Extract call data from intent
        callUUID = intent?.getStringExtra("callUUID")
        sipCallId = intent?.getStringExtra("sipCallId")
        callerId = intent?.getStringExtra("callerId")
        callerName = intent?.getStringExtra("callerName")
        registerServer = intent?.getStringExtra("registerServer")

        // LINPHONE_INTEGRATION: Extract SIP credentials from push notification
        sipUsername = intent?.getStringExtra("sipUsername")
        sipPassword = intent?.getStringExtra("sipPassword")
        sipDomain = intent?.getStringExtra("sipDomain")

        Log.i(TAG, "Call UUID: $callUUID")
        Log.i(TAG, "SIP Call ID: $sipCallId")
        Log.i(TAG, "Caller: $callerName ($callerId)")
        Log.i(TAG, "Register Server: $registerServer")
        Log.i(TAG, "SIP User: $sipUsername@$sipDomain")

        // SAMSUNG_FREEZE_FIX: MUST call startForeground() IMMEDIATELY when started via startForegroundService()!
        // Samsung's FreecessHandler will freeze the process if service doesn't become foreground quickly.
        // The previous comment about "Android 14+ blocks startForeground()" was WRONG:
        // - startForeground() is NOT blocked for VoIP/CALL type services
        // - Only certain service types (media playback in background) have restrictions
        // - startForegroundService() REQUIRES startForeground() within 5 seconds
        // to fix Samsung freeze issue
        try {
            val notification = createConnectingNotification()
            startForeground(NOTIFICATION_ID, notification)
            isServiceRunning = true
            Log.i(TAG, " Service started as FOREGROUND (prevents Samsung freeze)")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to start foreground: ${e.message}", e)
            isServiceRunning = true
        }
        Log.i(TAG, " Will update to CallStyle notification when INVITE arrives")

        // LINPHONE_INTEGRATION: iOS-like flow with Linphone SDK
        // Register SIP and wait for INVITE (CallActivity launched when INVITE arrives)
        Log.i(TAG, "[LINPHONE FLOW] Register SIP + Wait for INVITE")
        registerSIPAndWaitForInvite()

        // NOTIFICATION_SMART_REMOVAL: Schedule notification removal
        // If INVITE arrives, CallStyle notification will replace it
        // If no INVITE, notification will be removed after timeout
        scheduleConnectingNotificationRemoval()

        return START_STICKY  // Changed from START_NOT_STICKY to keep service alive
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        Log.i(TAG, "VoIPRegistrationService destroyed")

        // SMART_REGISTRATION_FIX: DO NOT call unregisterAll() here!
        // The SMART_REGISTRATION logic in LinphoneManager is responsible for
        // deciding when to unregister (based on WebView/CallActivity state).
        // Calling unregisterAll() here causes a race condition:
        // 1. Call ends -> LinphoneManager says "WebView in foreground, stay registered" // 2. LinphoneManager stops this service -> onDestroy() calls unregisterAll()
        // 3. User makes new call -> checkAndRegisterLine() re-registers
        // 4. SIGSEGV crash in liblinphone.so during SDP processing
// ANDROID_VIS_APP: Reset service running flag
isServiceRunning = false

        // LINPHONE_INTEGRATION: Unregister BroadcastReceiver
try {
            unregisterReceiver(inviteReceiver)
            Log.i(TAG, "BroadcastReceiver unregistered")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to unregister receiver (may not be registered): ${e.message}")
        }

        // VOIP_PROCESS: Unregister app state receiver
try {
            unregisterReceiver(appStateReceiver)
            Log.i(TAG, " App state receiver unregistered")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to unregister app state receiver: ${e.message}")
        }

        // Release wake lock
        wakeLock?.let {
            if (it.isHeld) {
                it.release()
                Log.i(TAG, "Wake lock released")
            }
        }

        super.onDestroy()
    }

    /**
     * UNREGISTER_FIX: Called when user swipes app from recent apps
     * This is critical because onDestroy() may NOT be called when process is killed
     * */
    override fun onTaskRemoved(rootIntent: Intent?) {
Log.i(TAG, "[TASK REMOVED] User swiped app from recents")
// ACTIVE_CALL_FIX: Only deregister if there's no active call
        // If there's an active call, keep the service running to maintain the call
        // THREAD_SAFE_CALL_FLAG: hasActiveCalls() now reads a volatile flag instead of
        // accessing linphoneCore.calls directly, which was causing crash:
        // "pthread_mutex_lock called on a destroyed mutex"
try {
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            if (linphoneManager != null) {
                val hasActiveCalls = linphoneManager.hasActiveCalls()
                Log.i(TAG, " [TASK REMOVED] hasActiveCalls flag = $hasActiveCalls")

                if (hasActiveCalls) {
                    Log.i(TAG, " [TASK REMOVED] Active call in progress - NOT unregistering, keeping service alive")
                    // Don't call super.onTaskRemoved() - keep service running
                    return
                }

                Log.i(TAG, " Unregistering SIP before task removal...")
                linphoneManager.unregisterAll()

                // Give Linphone time to send the REGISTER Expires=0 packet
                Thread.sleep(500)

                Log.i(TAG, " SIP unregistered before task removal")
            }
        } catch (e: Exception) {
            Log.e(TAG, " Failed to unregister SIP on task removed: ${e.message}", e)
        }

        super.onTaskRemoved(rootIntent)
    }

    /**
     * ANDROID_VIS_APP: Create notification channels
     *
     * NOTIFICATION_ACTIONS: Changed to IMPORTANCE_HIGH for CallStyle to work
     */
    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val notificationManager = getSystemService(NotificationManager::class.java)

            // Channel for VoIP registration service - SILENT/INVISIBLE
            // Used only for "Connecting..." notification during SIP registration
            // IMPORTANCE_MIN = almost invisible, no sound, no popup
val serviceChannel = NotificationChannel(
                SERVICE_CHANNEL_ID, "Connecting...",
                NotificationManager.IMPORTANCE_MIN  // MIN = silent, no heads-up, almost invisible
            ).apply {
                description = "VoIP background service"
                setSound(null, null)
                enableVibration(false)
                setShowBadge(false)
                lockscreenVisibility = Notification.VISIBILITY_SECRET  // Don't show on lockscreen
            }
            notificationManager.createNotificationChannel(serviceChannel)

            // Channel for incoming call notifications (with fullScreenIntent)
            // IMPORTANCE_HIGH is required for fullScreenIntent to work
            val callChannel = NotificationChannel(
                CALL_CHANNEL_ID, "Incoming Calls",
                NotificationManager.IMPORTANCE_HIGH  // HIGH required for fullScreenIntent
            ).apply {
                description = "Incoming VoIP calls"
                setSound(null, null)
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            notificationManager.createNotificationChannel(callChannel)

            // MISSED_CALLS_NOTIFICATION: Channel for missed calls notification
            // IMPORTANCE_DEFAULT = sound, no heads-up popup
val missedCallsChannel = NotificationChannel(
                MISSED_CALLS_CHANNEL_ID,
                LocalizedStrings.get(this, LocalizedStrings.MISSED_CALLS_CHANNEL),
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = LocalizedStrings.get(this@VoIPRegistrationService, LocalizedStrings.MISSED_CALLS_CHANNEL_DESC)
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setShowBadge(true)  // Show badge on app icon
            }
            notificationManager.createNotificationChannel(missedCallsChannel)

            Log.i(TAG, "Notification channels created (service=MIN, call=HIGH, missedCalls=DEFAULT)")
        }
    }

    /**
     * ONGOING_CALL_NOTIFICATION: Create ongoing call notification
     *
     * Creates a notification with CallStyle.forOngoingCall() that shows:
     * - Title: "Chiamata in corso" * - Caller name
     * - Single "Riaggancia" button
     * - Non-dismissible (setOngoing=true)
     * - Click reopens CallActivity
     *
     * */
    private fun createOngoingCallNotification(
        callId: String?,
        callUUID: String?,
        callerName: String?,
        callerNumber: String?,
        avatarUrl: String?
    ): Notification {
        // Create Person object for CallStyle
        // for localization
        val unknownStr = LocalizedStrings.get(this, LocalizedStrings.UNKNOWN)
        val caller = androidx.core.app.Person.Builder()
            .setName(callerName ?: unknownStr)
            .setImportant(true)
            .build()

        // Create PendingIntent for hangup action (broadcast to NotificationActionReceiver)
        // CRITICAL FIX: Use ACTION_HANGUP_CALL for active calls, not ACTION_DECLINE_CALL
        // - ACTION_DECLINE_CALL = reject incoming call (not yet connected) → calls declineCall()
        // - ACTION_HANGUP_CALL = terminate active call (already connected) → calls terminateCall()
        // Use explicit Intent with ComponentName (Android 8+ requirement)
val hangupIntent = android.content.Intent(this, NotificationActionReceiver::class.java).apply {
            action = "it.duemilanet.visx.ACTION_HANGUP_CALL"
            putExtra("call_id", callId)
            putExtra("call_uuid", callUUID)
        }
        val hangupPendingIntent = android.app.PendingIntent.getBroadcast(
            this,
            1003,
            hangupIntent,
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        )

        // Create CallStyle for ongoing call
        val callStyle = androidx.core.app.NotificationCompat.CallStyle.forOngoingCall(
            caller,
            hangupPendingIntent
        )

        // Create intent to reopen CallActivity when clicking notification
        val callActivityIntent = android.content.Intent(this, it.duemilanet.visx.CallActivity::class.java).apply {
            addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra("call_id", callId)
            putExtra("call_uuid", callUUID)
            putExtra("caller_name", callerName)
            putExtra("caller_number", callerNumber)
            putExtra("is_incoming", false)
            putExtra("is_active", true)  // Call is active

            // CALL_INFO_AVATAR: Pass avatar URL to CallActivity
            if (avatarUrl != null) {
                putExtra("avatar_url", avatarUrl)
            }
        }

        val contentPendingIntent = android.app.PendingIntent.getActivity(
            this,
            1004,
            callActivityIntent,
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        )

        // Build notification with CallStyle for ongoing call
        // DON'T use .addAction() - CallStyle.forOngoingCall() already provides the button
        // .addAction() would create a duplicate button
        // PRIORITY_LOW = visible in notification drawer, but NO heads-up popup
        // User can access by swiping down notification panel, not intrusive

        return androidx.core.app.NotificationCompat.Builder(this, CALL_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.sym_call_outgoing)
            .setContentTitle(LocalizedStrings.get(this, LocalizedStrings.CALL_IN_PROGRESS))
            .setContentText("$callerName")
            .setStyle(callStyle)  // Use CallStyle for ongoing call - provides hangup button
            .setPriority(androidx.core.app.NotificationCompat.PRIORITY_LOW)  // LOW = no heads-up, only in drawer
            .setCategory(androidx.core.app.NotificationCompat.CATEGORY_CALL)
            .setVisibility(androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentPendingIntent)
            .setOngoing(true)  // CRITICAL: Non-dismissible notification
            .setAutoCancel(false)
            .setSilent(true)  // No sound/vibration when notification appears
            .build()
    }

    /**
     * ANDROID_VIS_APP: Create simple connecting notification (no action buttons)
     * Shown during SIP registration, before INVITE arrives
     */
    private fun createConnectingNotification(): Notification {
        val intent = Intent(this, MainActivity::class.java).apply {
            putExtra("voip_call_id", sipCallId)
            putExtra("voip_caller_name", callerName)
            putExtra("voip_caller_number", callerId)
            putExtra("voip_register_server", registerServer)
            putExtra("voip_push_received", true)
            putExtra("voip_headless_mode", true)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_NO_USER_ACTION or
                    Intent.FLAG_ACTIVITY_NEW_TASK
        }

        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // for localization
        return NotificationCompat.Builder(this, SERVICE_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_call)
            .setContentTitle(LocalizedStrings.get(this, LocalizedStrings.CONNECTING))
            .setContentText("")  // Empty text - less visible
            .setPriority(NotificationCompat.PRIORITY_MIN)  // Minimal priority - almost invisible
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)  // Don't show on lockscreen
            .setOngoing(true)
            .setAutoCancel(false)
            .setSound(null)
            .setSilent(true)
            .setShowWhen(false)  // Don't show timestamp
            .setContentIntent(pendingIntent)
            .build()
    }

    /**
     * LINPHONE_INTEGRATION: Register SIP and wait for INVITE
     *
     * Flow:
     * 1. Initialize Linphone SDK and register SIP account (NATIVE, no WebView)
     * 2. Wait for INVITE from server
     * 3. When INVITE arrives → LinphoneManager will show notification with Accept/Decline buttons
     *
     *
     * No CallActivity launch - notification with buttons shown when INVITE arrives
     */
    private fun registerSIPAndWaitForInvite() {
Log.i(TAG, "[LINPHONE FLOW] Register SIP + Wait for INVITE")
Log.i(TAG, " Push notification data (for reference only):")
        Log.i(TAG, " Caller from push: $callerName ($callerId)")
        Log.i(TAG, " Call ID from push: $sipCallId")
        Log.i(TAG, "")
        Log.i(TAG, " Telecom Framework and CallActivity will be launched when INVITE arrives")
        Log.i(TAG, " Linphone will provide real caller data from SIP INVITE")

        try {
            // ANDROID_VIS_APP: Register from SecureStorage with server override
            // IMPORTANTE: Questo Service è l'UNICO posto dove possiamo registrare SIP
            // con schermo bloccato e app chiusa, perché è un Foreground Service.
            // MainActivity/WebView NON possono partire con schermo bloccato (BAL restrictions).
            if (registerServer != null) {
                Log.i(TAG, " Registering SIP from SecureStorage with server override")
                Log.i(TAG, " This is the ONLY way to handle push with locked screen and closed app")

                val linphoneManager = LinphoneManager.getInstance(this)

                // Initialize Linphone Core (se non già fatto)
                try {
                    linphoneManager.initialize()
                    Log.i(TAG, " Linphone SDK initialized")
                } catch (e: Exception) {
                    Log.w(TAG, "️ Linphone already initialized or init failed: ${e.message}")
                }

                // ANDROID_VIS_APP: Estrai solo l'hostname dal server URL
                // Esempio: wss://k1.centralinoincloud.it:443 -> k1.centralinoincloud.it
                val hostPattern = """://([^:/]+)""".toRegex()
                val match = hostPattern.find(registerServer!!)
                val serverHostname = match?.groupValues?.get(1) ?: registerServer!!

                Log.i(TAG, " Server extraction:")
                Log.i(TAG, " Original: $registerServer")
                Log.i(TAG, " Hostname only: $serverHostname")

                // Register from SecureStorage with server override
                // This method:
                // 1. Legge le credenziali da SecureStorage
                // 2. Sovra scrive il server con quello dalla push notification
                // 3. Registra tutti gli account al server specificato
                Log.i(TAG, " Calling registerAllFromStorage() with server override")
                linphoneManager.registerAllFromStorage(this, serverHostname)

            } else {
                Log.e(TAG, " Missing server URL in push notification!")
                Log.e(TAG, " Server: $registerServer")
            }

        } catch (e: Exception) {
            Log.e(TAG, " Failed to launch CallActivity or register SIP: ${e.message}", e)
        }

        // LINPHONE_INTEGRATION: Service rimane attivo
        // Quando arriva INVITE, Linphone chiama onCallStateChanged callback
        // CallActivity gestisce accept/decline tramite LinphoneManager
    }

    // LINPHONE_INTEGRATION: Funzione reportIncomingCallToTelecom() rimossa
    // Non serve più perché INVITE viene gestito automaticamente da Linphone SDK
    // via callback onCallStateChanged in LinphoneManager

    /**
     * Handle notification button actions (Accept/Decline)
     */
    private fun handleNotificationAction(action: String, intent: Intent) {
        val sipCallId = intent.getStringExtra("call_id")
        val callUUID = intent.getStringExtra("call_uuid")
Log.i(TAG, "[NOTIFICATION ACTION] $action")
        Log.i(TAG, "Call ID: $sipCallId, UUID: $callUUID")
try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            if (action == "ACTION_ACCEPT_CALL") {
                Log.i(TAG, " [ACCEPT] Accepting call from notification")
                linphoneManager.acceptCall(sipCallId)

                // Launch CallActivity in active call mode
                val callActivityIntent = Intent(this, CallActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    putExtra("call_id", sipCallId)
                    putExtra("call_uuid", callUUID)
                    putExtra("is_active", true)  // Tell CallActivity call is already active
                }

                // CRITICAL FIX: Use PendingIntent with ActivityOptions for Android 14+ to bypass BAL
                // Direct startActivity() gets blocked by Background Activity Launch restrictions!
if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    Log.i(TAG, " Android 14+ detected - using PendingIntent with MODE_BACKGROUND_ACTIVITY_START_ALLOWED")

                    val activityOptions = android.app.ActivityOptions.makeBasic().apply {
                        pendingIntentCreatorBackgroundActivityStartMode =
                            android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                    }

                    val pendingIntent = android.app.PendingIntent.getActivity(
                        this,
                        System.currentTimeMillis().toInt(),
                        callActivityIntent,
                        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                        activityOptions.toBundle()
                    )

                    // Send the PendingIntent to trigger activity launch
                    pendingIntent.send()
                    Log.i(TAG, " Call accepted, CallActivity PendingIntent sent (bypasses BAL restrictions)")
                } else {
                    // Android 13 and below - direct startActivity() works fine
                    Log.i(TAG, " Android 13 or below - using direct startActivity()")
                    startActivity(callActivityIntent)
                    Log.i(TAG, " Call accepted, CallActivity launched")
                }
            } else {
                Log.i(TAG, " [DECLINE] Declining call from notification")
                linphoneManager.declineCall(sipCallId)
                Log.i(TAG, " Call declined")
            }
        } catch (e: Exception) {
            Log.e(TAG, " Failed to handle action: ${e.message}", e)
        }

        // Stop service after handling action
        stopServiceAndCleanup()
    }

    /**
     * Handle request to launch CallActivity (from NotificationActionReceiver)
     * VoIPRegistrationService is a Foreground Service, so it can launch activities even with screen locked
     *
     * CRITICAL FIX: Use ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED for Android 14+ (API 34+)
     * Direct startActivity() gets blocked by BAL (Background Activity Launch) restrictions!
     */
    private fun handleLaunchCallActivity(intent: Intent) {
        val sipCallId = intent.getStringExtra("call_id")
        val callUUID = intent.getStringExtra("call_uuid")
        val isActive = intent.getBooleanExtra("is_active", false)
Log.i(TAG, "[LAUNCH CALL ACTIVITY] Request from NotificationActionReceiver")
        Log.i(TAG, "Call ID: $sipCallId, UUID: $callUUID, Active: $isActive")
try {
            val callActivityIntent = Intent(this, CallActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra("call_id", sipCallId)
                putExtra("call_uuid", callUUID)
                putExtra("is_active", isActive)
            }

            // CRITICAL FIX: Use PendingIntent with ActivityOptions for Android 14+ to bypass BAL
            // Direct startActivity() gets blocked by Background Activity Launch restrictions!
if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Log.i(TAG, " Android 14+ detected - using PendingIntent with MODE_BACKGROUND_ACTIVITY_START_ALLOWED")

                val activityOptions = android.app.ActivityOptions.makeBasic().apply {
                    pendingIntentCreatorBackgroundActivityStartMode =
                        android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                }

                val pendingIntent = android.app.PendingIntent.getActivity(
                    this,
                    System.currentTimeMillis().toInt(),
                    callActivityIntent,
                    android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                    activityOptions.toBundle()
                )

                // Send the PendingIntent to trigger activity launch
                pendingIntent.send()
                Log.i(TAG, " CallActivity PendingIntent sent (bypasses BAL restrictions)")
            } else {
                // Android 13 and below - direct startActivity() works fine
                Log.i(TAG, " Android 13 or below - using direct startActivity()")
                startActivity(callActivityIntent)
                Log.i(TAG, " CallActivity launched successfully")
            }
        } catch (e: Exception) {
            Log.e(TAG, " Failed to launch CallActivity: ${e.message}", e)
        }
    }

    /**
     * Handle request to launch CallActivity for incoming call (from LinphoneManager)
     * This is the MAIN entry point for incoming calls (not from push notifications)
     *
     */
    private fun handleLaunchIncomingCall(intent: Intent) {
        val unknownStr = LocalizedStrings.get(this, LocalizedStrings.UNKNOWN)
        val sipCallId = intent.getStringExtra("call_id")
        val callUUID = intent.getStringExtra("call_uuid")
        val callerName = intent.getStringExtra("caller_name") ?: unknownStr
        val callerNumber = intent.getStringExtra("caller_number") ?: unknownStr
Log.i(TAG, "[INCOMING CALL] Request from LinphoneManager")
        Log.i(TAG, "Call ID: $sipCallId, UUID: $callUUID")
        Log.i(TAG, "Caller: $callerName ($callerNumber)")
// ANDROID_VIS_APP: Launch CallActivity directly from Foreground Service
        // This bypasses Android 14+ BAL restrictions (Background Activity Launch)
        // Based on okregister working version - fullScreenIntent alone is NOT enough!
try {
            val uuid = callUUID ?: java.util.UUID.randomUUID().toString()

            // 1. Report incoming call to Telecom Framework
            // NOTE: Don't stop foreground - we NEED to stay foreground to launch Activity
            TelecomHelper.reportIncomingCall(
                context = this,
                callUUID = uuid,
                sipCallId = sipCallId ?: "",
                callerName = callerName,
                callerId = callerNumber
            )
            Log.i(TAG, " Call reported to Telecom Framework")

            // 3. Launch CallActivity via PendingIntent (to bypass BAL on Android 14+)
            // CRITICAL: Must use PendingIntent with ActivityOptions for Android 14+
val callActivityIntent = Intent(this, CallActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra("call_id", sipCallId)
                putExtra("call_uuid", uuid)
                putExtra("caller_name", callerName)
                putExtra("caller_number", callerNumber)
                putExtra("is_incoming", true)
                putExtra("is_active", false)  // Call is ringing, not yet active
            }

            // CRITICAL FIX: Use PendingIntent with ActivityOptions for Android 14+ to bypass BAL
            // Direct startActivity() gets blocked by Background Activity Launch restrictions!
if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Log.i(TAG, " Android 14+ detected - using PendingIntent with MODE_BACKGROUND_ACTIVITY_START_ALLOWED")

                val activityOptions = android.app.ActivityOptions.makeBasic().apply {
                    pendingIntentCreatorBackgroundActivityStartMode =
                        android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                }

                val pendingIntent = android.app.PendingIntent.getActivity(
                    this,
                    System.currentTimeMillis().toInt(),
                    callActivityIntent,
                    android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                    activityOptions.toBundle()
                )

                // Send the PendingIntent to trigger activity launch
                pendingIntent.send()
                Log.i(TAG, " CallActivity PendingIntent sent (bypasses BAL restrictions)")
            } else {
                // Android 13 and below - direct startActivity() works fine
                Log.i(TAG, " Android 13 or below - using direct startActivity()")
                startActivity(callActivityIntent)
                Log.i(TAG, " CallActivity launched directly from Foreground Service")
            }

        } catch (e: Exception) {
            Log.e(TAG, " Failed to launch CallActivity: ${e.message}", e)
        }
    }

    /**
     * ANDROID_VIS_APP: Stop the service and cleanup
     */
    private fun stopServiceAndCleanup() {
Log.i(TAG, "[CLEANUP] Stopping VoIPRegistrationService")
// Stop foreground and remove notification
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }

        // Stop service
        stopSelf()
    }

    /**
     * VOIP_PROCESS_FIX: Handle start from MainActivity (app opened)
     *
     * When MainActivity opens, it starts this service to ensure LinphoneManager
     * lives in the :call process. This fixes the process isolation issue where
     * CallActivity couldn't find calls because LinphoneManager was in main process.
     *
     * This method:
     * 1. Starts as foreground service (required for Android 8+)
     * 2. Initializes LinphoneManager in :call process
     * 3. Stays running to receive broadcasts from main process
     */
    private fun handleStartVoIPService(): Int {
Log.i(TAG, "[VOIP_PROCESS_FIX] Starting VoIP service from MainActivity")
if (isServiceRunning) {
            Log.i(TAG, "️ Service already running, skipping initialization")
            return START_STICKY
        }

        try {
            // ACTIVE_CALL_CHECK: Check if there's an active call before creating "Connecting..." notification
            val hasActiveCalls = try {
                LinphoneManager.getInstanceOrNull()?.hasActiveCalls() ?: false
            } catch (e: Exception) {
                Log.w(TAG, "️ Could not check Linphone calls: ${e.message}")
                false
            }
            Log.i(TAG, " Active calls check: hasActiveCalls=$hasActiveCalls")

            if (hasActiveCalls) {
                Log.i(TAG, " Active call detected - preserving ongoing call notification")
                isServiceRunning = true
                // Don't create "Connecting..." notification - keep the ongoing call notification
                // Just ensure LinphoneManager is initialized
                val linphoneManager = LinphoneManager.getInstance(this)
                try {
                    linphoneManager.initialize()
                } catch (e: Exception) {
                    // Already initialized
                }
                return START_STICKY
            }

            // Start as foreground service with silent notification
            val notification = createConnectingNotification()
            startForeground(NOTIFICATION_ID, notification)
            isServiceRunning = true
            Log.i(TAG, " Service started as foreground")

            // Initialize LinphoneManager in :call process
            Log.i(TAG, " Initializing LinphoneManager in :call process...")
            val linphoneManager = LinphoneManager.getInstance(this)

            try {
                linphoneManager.initialize()
                Log.i(TAG, " LinphoneManager initialized in :call process")
            } catch (e: Exception) {
                Log.w(TAG, "️ LinphoneManager already initialized or init failed: ${e.message}")
            }

            Log.i(TAG, " VoIP service ready - waiting for commands from main process")
            Log.i(TAG, " Listening for: APP_FOREGROUND, APP_BACKGROUND, WEBVIEW_PAUSED, WEBVIEW_RESUMED, DEREGISTER_SIP")

            // VOIP_PROCESS_FIX: Automatically register SIP when service is started from MainActivity
            // This ensures lines are registered as soon as the app opens
Log.i(TAG, " Auto-registering SIP from SecureStorage...")
            try {
                linphoneManager.registerAllFromStorage(this)
                Log.i(TAG, " Auto-registration triggered")
            } catch (e: Exception) {
                Log.w(TAG, "️ Auto-registration failed (will be triggered by WebView): ${e.message}")
            }

            // NOTIFICATION_SMART_REMOVAL: Schedule intelligent notification removal
            // Removes immediately if already registered, or waits for registration completion (max 5s)
            scheduleConnectingNotificationRemoval()

        } catch (e: Exception) {
            Log.e(TAG, " Failed to start VoIP service: ${e.message}", e)
        }

        return START_STICKY
    }

    /**
     * VOIP_PROCESS_FIX: Handle SIP registration request from main process
     *
     * When WebView wants to register SIP, it sends this action via Intent.
     * We read credentials from SecureStorage and register SIP in :call process.
     */
    private fun handleRegisterSipFromStorage(intent: Intent? = null): Int {
        val serverOverride = intent?.getStringExtra("server_override")
Log.i(TAG, "[VOIP_PROCESS_FIX] Registering SIP from SecureStorage")
        if (serverOverride != null) {
            Log.i(TAG, " Server override: $serverOverride")
        }
try {
            // FOREGROUND_FIX: ALWAYS call startForeground() when started via startForegroundService()
            // But preserve ongoing call notification if there's an active call
            val hasActiveCalls = try {
                LinphoneManager.getInstanceOrNull()?.hasActiveCalls() ?: false
            } catch (e: Exception) { false }

            val notification = if (hasActiveCalls) {
                Log.i(TAG, " Active call detected - preserving call notification")
                // DEADLOCK_FIX: Use cached call info instead of accessing core.currentCall
                // directly. Previous implementation accessed Core from main thread, risking
                // deadlock when CoreThread held the lock.
                val linphone = LinphoneManager.getInstanceOrNull()
                val callerName = linphone?.cachedActiveCallName ?: "Chiamata in corso"
                val callerNumber = linphone?.cachedActiveCallNumber
                val callId = linphone?.cachedActiveCallId
                createOngoingCallNotification(callId, callUUID, callerName, callerNumber, null)
            } else {
                createConnectingNotification()
            }
            startForeground(NOTIFICATION_ID, notification)
            isServiceRunning = true
            Log.i(TAG, " Service started as foreground (REGISTER_SIP)")

            // Get or initialize LinphoneManager
            val linphoneManager = LinphoneManager.getInstance(this)

            try {
                linphoneManager.initialize()
                Log.i(TAG, " LinphoneManager initialized")
            } catch (e: Exception) {
                Log.w(TAG, "️ LinphoneManager already initialized: ${e.message}")
            }

            // Register from SecureStorage with optional server override
            Log.i(TAG, " Calling registerAllFromStorage()...")
            linphoneManager.registerAllFromStorage(this, serverOverride)
            Log.i(TAG, " SIP registration initiated from SecureStorage")

            // NOTIFICATION_SMART_REMOVAL: Schedule intelligent notification removal
            // Removes immediately if already registered, or waits for registration completion (max 5s)
            scheduleConnectingNotificationRemoval()

        } catch (e: Exception) {
            Log.e(TAG, " Failed to register SIP from storage: ${e.message}", e)
        }

        return START_STICKY
    }

    /**
     * VOIP_PROCESS_FIX: Handle make call request from main process
     *
     * When WebView wants to make a call, it sends this action via Intent.
     * We make the call using LinphoneManager in :call process.
     *
     * @param intent Contains: number, line_username, display_name, with_video, from_angular
     */
    private fun handleMakeCall(intent: Intent?): Int {
        val number = intent?.getStringExtra("number") ?: ""
        val lineUsername = intent?.getStringExtra("line_username") ?: ""
        val displayName = intent?.getStringExtra("display_name") ?: ""
        val withVideo = intent?.getBooleanExtra("with_video", false) ?: false
        val fromAngular = intent?.getBooleanExtra("from_angular", true) ?: true
Log.i(TAG, "[VOIP_PROCESS_FIX] Making call from main process request")
        Log.i(TAG, " Number: $number")
        Log.i(TAG, " Line: $lineUsername")
        Log.i(TAG, " Display: $displayName")
        Log.i(TAG, " Video: $withVideo, FromAngular: $fromAngular")
try {
            // FOREGROUND_FIX: ALWAYS call startForeground() when started via startForegroundService()
            // Android requires this within ~5 seconds, even if the service is already "running"
            // But preserve ongoing call notification if there's an active call (e.g., making second call)
            val hasActiveCalls = try {
                LinphoneManager.getInstanceOrNull()?.hasActiveCalls() ?: false
            } catch (e: Exception) { false }

            val notification = if (hasActiveCalls) {
                Log.i(TAG, " Active call detected - preserving call notification")
                // DEADLOCK_FIX: Use cached call info instead of accessing core.currentCall
                val linphone = LinphoneManager.getInstanceOrNull()
                val callDisplayName = linphone?.cachedActiveCallName ?: "Chiamata in corso"
                val callNumber = linphone?.cachedActiveCallNumber
                val callIdStr = linphone?.cachedActiveCallId
                createOngoingCallNotification(callIdStr, callUUID, callDisplayName, callNumber, null)
            } else {
                createConnectingNotification()
            }
            startForeground(NOTIFICATION_ID, notification)
            isServiceRunning = true
            Log.i(TAG, " Service started as foreground (MAKE_CALL)")

            // Get or initialize LinphoneManager
            val linphoneManager = LinphoneManager.getInstance(this)

            try {
                linphoneManager.initialize()
                Log.i(TAG, " LinphoneManager initialized")
            } catch (e: Exception) {
                Log.w(TAG, "️ LinphoneManager already initialized: ${e.message}")
            }

            // AUTO_RECOVERY_FIX: If no accounts are registered, reload from storage before making call
            // This happens when :call process was killed and restarted without re-registration
val hasRegisteredAccounts = linphoneManager.hasRegisteredAccounts()
            if (!hasRegisteredAccounts) {
                Log.w(TAG, "️ No registered accounts! Auto-recovering from storage...")
                linphoneManager.registerAllFromStorage(this, null)
                Log.i(TAG, " Re-registration initiated from storage")

                // Wait a bit for registration to complete (max 3 seconds)
                var waitTime = 0
                val maxWait = 3000
                val checkInterval = 100
                while (!linphoneManager.hasRegisteredAccounts() && waitTime < maxWait) {
                    Thread.sleep(checkInterval.toLong())
                    waitTime += checkInterval
                }

                if (linphoneManager.hasRegisteredAccounts()) {
                    Log.i(TAG, " Account registered successfully after ${waitTime}ms")
                } else {
                    Log.w(TAG, "️ Registration still pending after ${waitTime}ms, proceeding anyway...")
                }
            }

            // Make the call
            Log.i(TAG, " Calling makeOutgoingCall()...")
            val result = linphoneManager.makeOutgoingCall(number, lineUsername, displayName, withVideo, fromAngular)
            Log.i(TAG, if (result) "✅ Call initiated successfully" else "❌ Call initiation failed")

            // NOTIFICATION_SMART_REMOVAL: Schedule notification removal
            // The call notification will replace the "Connecting..." one once call is active
            scheduleConnectingNotificationRemoval()

        } catch (e: Exception) {
            Log.e(TAG, " Failed to make call: ${e.message}", e)
        }

        return START_STICKY
    }

    // ========================================================================
    // CROSS_PROCESS_STORAGE: Handlers for credential sync from main process
    //
    // EncryptedSharedPreferences doesn't work across processes, so:
    // 1. Main process (AndroidSecureStorageBridge) sends credentials via startService
    // 2. :call process (this service) saves them in its own SecureStorageManager
    // 3. LinphoneManager reads from storage and registers SIP
    // ========================================================================

    /**
     * Save credentials received from main process
     * Called when WebView saves credentials via AndroidSecureStorageBridge
     */
    private fun handleSaveCredentials(intent: Intent?): Int {
        Log.i(TAG, "[CROSS_PROCESS_STORAGE] Saving credentials in :call process")

        try {
            val userId = intent?.getIntExtra("user_id", -1) ?: -1
            val username = intent?.getStringExtra("username") ?: ""
            val phonesJson = intent?.getStringExtra("phones_json") ?: "[]"
            val theme = intent?.getStringExtra("theme") ?: "light"
            val language = intent?.getStringExtra("language") ?: "it"

            if (userId == -1 || username.isEmpty()) {
                Log.e(TAG, "Invalid credentials received: userId=$userId, username=$username")
                return START_NOT_STICKY
            }

            val storage = SecureStorageManager(this)
            val result = storage.saveCredentials(userId, username, phonesJson, theme, language)

            if (result) {
                Log.i(TAG, "Credentials saved in :call process for user: $username")
                // Update LocalizedStrings cache with new language
                LocalizedStrings.setLanguage(language)
            } else {
                Log.e(TAG, "Failed to save credentials in :call process")
            }

        } catch (e: Exception) {
            Log.e(TAG, "Error saving credentials: ${e.message}", e)
        }

        return START_NOT_STICKY
    }

    /**
     * Save tokens received from main process
     * Called when WebView saves tokens via AndroidSecureStorageBridge
     */
    private fun handleSaveTokens(intent: Intent?): Int {
        Log.i(TAG, "[CROSS_PROCESS_STORAGE] Saving tokens in :call process")

        try {
            val jwtToken = intent?.getStringExtra("jwt_token") ?: ""
            val refreshToken = intent?.getStringExtra("refresh_token") ?: ""

            if (jwtToken.isEmpty()) {
                Log.w(TAG, "Empty JWT token received")
                return START_NOT_STICKY
            }

            val storage = SecureStorageManager(this)
            val result = storage.saveTokens(jwtToken, refreshToken)

            if (result) {
                Log.i(TAG, "Tokens saved in :call process")
            } else {
                Log.e(TAG, "Failed to save tokens in :call process")
            }

        } catch (e: Exception) {
            Log.e(TAG, "Error saving tokens: ${e.message}", e)
        }

        return START_NOT_STICKY
    }

    /**
     * Save language preference received from main process
     * Called when WebView changes language via AndroidSecureStorageBridge
     */
    private fun handleSaveLanguage(intent: Intent?): Int {
        Log.i(TAG, "[CROSS_PROCESS_STORAGE] Saving language in :call process")

        try {
            val language = intent?.getStringExtra("language") ?: "it"

            val storage = SecureStorageManager(this)
            val result = storage.saveLanguage(language)

            if (result) {
                Log.i(TAG, "Language saved in :call process: $language")
                // Update LocalizedStrings cache
                LocalizedStrings.setLanguage(language)
            } else {
                Log.e(TAG, "Failed to save language in :call process")
            }

        } catch (e: Exception) {
            Log.e(TAG, "Error saving language: ${e.message}", e)
        }

        return START_NOT_STICKY
    }

    /**
     * Save theme preference received from main process
     * Called when WebView changes theme via AndroidSecureStorageBridge
     */
    private fun handleSaveTheme(intent: Intent?): Int {
        Log.i(TAG, "[CROSS_PROCESS_STORAGE] Saving theme in :call process")

        try {
            val theme = intent?.getStringExtra("theme") ?: "light"

            val storage = SecureStorageManager(this)
            val result = storage.saveTheme(theme)

            if (result) {
                Log.i(TAG, "Theme saved in :call process: $theme")
            } else {
                Log.e(TAG, "Failed to save theme in :call process")
            }

        } catch (e: Exception) {
            Log.e(TAG, "Error saving theme: ${e.message}", e)
        }

        return START_NOT_STICKY
    }

    /**
     * Clear credentials in :call process
     * Called when user logs out via AndroidSecureStorageBridge
     */
    private fun handleClearCredentials(): Int {
        Log.i(TAG, "[CROSS_PROCESS_STORAGE] Clearing credentials in :call process")

        try {
            val storage = SecureStorageManager(this)
            val result = storage.clearCredentials()

            if (result) {
                Log.i(TAG, "Credentials cleared in :call process")
                // Clear LocalizedStrings cache
                LocalizedStrings.clearCache()
            } else {
                Log.e(TAG, "Failed to clear credentials in :call process")
            }

        } catch (e: Exception) {
            Log.e(TAG, "Error clearing credentials: ${e.message}", e)
        }

        return START_NOT_STICKY
    }

    /**
     * Save LinphoneSettings received from main process
     * Called when Angular saves settings via AndroidSecureStorageBridge
     */
    private fun handleSaveLinphoneSettings(intent: Intent?): Int {
        Log.i(TAG, "[CROSS_PROCESS_STORAGE] Saving LinphoneSettings in :call process")

        try {
            val settingsJson = intent?.getStringExtra("settings_json") ?: ""

            if (settingsJson.isEmpty()) {
                Log.w(TAG, "Empty LinphoneSettings received")
                return START_NOT_STICKY
            }

            val storage = SecureStorageManager(this)
            val result = storage.saveLinphoneSettings(settingsJson)

            if (result) {
                Log.i(TAG, "LinphoneSettings saved in :call process")
            } else {
                Log.e(TAG, "Failed to save LinphoneSettings in :call process")
            }

        } catch (e: Exception) {
            Log.e(TAG, "Error saving LinphoneSettings: ${e.message}", e)
        }

        return START_NOT_STICKY
    }

    /**
     * CROSS_PROCESS_FIX: Handle check/register line request from main process
     * Calls LinphoneManager.checkAndRegisterLine() in :call process
     * Results are broadcast via registration state events
     */
    private fun handleCheckRegisterLine(intent: Intent?): Int {
        val lineNumber = intent?.getStringExtra("line_number") ?: ""
        Log.i(TAG, "[CROSS_PROCESS_FIX] Check/register line in :call process: $lineNumber")

        if (lineNumber.isEmpty()) {
            Log.e(TAG, "Empty line number received")
            return START_NOT_STICKY
        }

        try {
            val linphoneManager = LinphoneManager.getInstance(this)
            // DEADLOCK_FIX: checkAndRegisterLine now runs on CoreThread asynchronously
            linphoneManager.checkAndRegisterLine(lineNumber)
            Log.i(TAG, "Line $lineNumber check/register requested via CoreThread")
        } catch (e: Exception) {
            Log.e(TAG, "Error checking/registering line: ${e.message}", e)
        }

        return START_NOT_STICKY
    }
}
