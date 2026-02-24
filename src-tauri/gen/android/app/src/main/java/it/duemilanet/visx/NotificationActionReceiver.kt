package it.duemilanet.visx

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * ANDROID_VIS_APP: BroadcastReceiver for notification action buttons
 *
 * Handles Accept/Decline button clicks from incoming call notification
 * Receives broadcasts from LinphoneManager notification and forwards to VoIPRegistrationService
 *
 * */
class NotificationActionReceiver : BroadcastReceiver() {

    companion object {
        private const val TAG = "NotificationActionReceiver"
        const val ACTION_ACCEPT_CALL = "it.duemilanet.visx.ACTION_ACCEPT_CALL"
        const val ACTION_DECLINE_CALL = "it.duemilanet.visx.ACTION_DECLINE_CALL"
        const val ACTION_HANGUP_CALL = "it.duemilanet.visx.ACTION_HANGUP_CALL" // Terminate active call
    }

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
Log.i(TAG, "[NOTIFICATION BUTTON] Received action: $action")
when (action) {
            ACTION_ACCEPT_CALL -> {
                val sipCallId = intent.getStringExtra("call_id")
                val callUUID = intent.getStringExtra("call_uuid")
                val callerName = intent.getStringExtra("caller_name")
                val callerNumber = intent.getStringExtra("caller_number")

                Log.i(TAG, " [ACCEPT] Call ID: $sipCallId, UUID: $callUUID")

                try {
                    // CRITICAL FIX: Launch CallActivity FIRST (while notification is still active!)
                    // This is the key difference: Linphone's fullScreenIntent already opened CallActivity
                    // We need to open it BEFORE accepting the call, so it opens during the "grace period"
Log.i(TAG, " [ACCEPT] Launching CallActivity FIRST (before accepting call)")

                    val callActivityIntent = android.content.Intent(context, it.duemilanet.visx.CallActivity::class.java).apply {
                        addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
                        putExtra("call_id", sipCallId)
                        putExtra("call_uuid", callUUID)
                        putExtra("caller_name", callerName)
                        putExtra("caller_number", callerNumber)
                        putExtra("is_incoming", true)
                        putExtra("is_active", false)  // Still ringing, not connected yet
                    }

                    // Use PendingIntent with CREATOR+SENDER modes
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        // Step 1: Create PendingIntent with CREATOR mode
                        val creatorOptions = android.app.ActivityOptions.makeBasic()
                        creatorOptions.pendingIntentCreatorBackgroundActivityStartMode =
                            android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED

                        val pendingIntent = android.app.PendingIntent.getActivity(
                            context,
                            0,
                            callActivityIntent,
                            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
                            creatorOptions.toBundle()
                        )

                        // Step 2: Send PendingIntent with SENDER mode
                        val senderOptions = android.app.ActivityOptions.makeBasic()
                        senderOptions.pendingIntentBackgroundActivityStartMode =
                            android.app.ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                        pendingIntent.send(context, 0, null, null, null, null, senderOptions.toBundle())

                        Log.i(TAG, " [ACCEPT] CallActivity PendingIntent sent (BEFORE accepting call)")
                    } else {
                        context.startActivity(callActivityIntent)
                        Log.i(TAG, " [ACCEPT] CallActivity launched (pre-Android 14)")
                    }

                    // Small delay to let CallActivity start opening
                    android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                        try {
                            Log.i(TAG, " [ACCEPT] Now accepting call via LinphoneManager")
                            val linphoneManager = LinphoneManager.getInstance(context)
                            linphoneManager.acceptCall(sipCallId)
                            Log.i(TAG, " Call accepted - CallActivity already open")

                            // ONGOING_CALL_NOTIFICATION: DON'T dismiss notification when accepting!
                            // VoIPRegistrationService will update it to "Chiamata in corso" with Hangup button
} catch (e: Exception) {
                            Log.e(TAG, " Failed to accept call: ${e.message}", e)
                        }
                    }, 100)  // 100ms delay

                } catch (e: Exception) {
                    Log.e(TAG, " Failed to launch CallActivity or accept call: ${e.message}", e)
                }
            }

            ACTION_DECLINE_CALL -> {
                val sipCallId = intent.getStringExtra("call_id")
                val callUUID = intent.getStringExtra("call_uuid")

                Log.i(TAG, " [DECLINE] Call ID: $sipCallId, UUID: $callUUID")
                Log.i(TAG, " Action: Reject incoming call (not yet connected)")

                try {
                    val linphoneManager = LinphoneManager.getInstance(context)
                    linphoneManager.declineCall(sipCallId)
                    Log.i(TAG, " Call declined via LinphoneManager")

                    // Dismiss notification
                    dismissNotification(context)

                    // DON'T stop VoIPRegistrationService here!
                    // Let LinphoneManager stop it when call state becomes Released
                    // This allows Linphone to send the SIP CANCEL/DECLINE message to the server
Log.i(TAG, "️ VoIPRegistrationService will be stopped automatically when call is released")

                } catch (e: Exception) {
                    Log.e(TAG, " Failed to decline call: ${e.message}", e)
                }
            }

            ACTION_HANGUP_CALL -> {
                val sipCallId = intent.getStringExtra("call_id")
                val callUUID = intent.getStringExtra("call_uuid")

                Log.i(TAG, "️ [HANGUP] Call ID: $sipCallId, UUID: $callUUID")
                Log.i(TAG, " Action: Terminate active call (already connected)")

                try {
                    val linphoneManager = LinphoneManager.getInstance(context)
                    // CRITICAL: Use terminateCall() for active calls, not declineCall()
                    // declineCall() is for rejecting incoming calls
                    // terminateCall() is for ending active/connected calls
linphoneManager.terminateCall()
                    Log.i(TAG, " Active call terminated via LinphoneManager")

                    // Dismiss notification
                    dismissNotification(context)

                    // DON'T stop VoIPRegistrationService here!
                    // Let LinphoneManager stop it when call state becomes Released
Log.i(TAG, "️ VoIPRegistrationService will be stopped automatically when call is released")

                } catch (e: Exception) {
                    Log.e(TAG, " Failed to terminate call: ${e.message}", e)
                }
            }

            else -> {
                Log.w(TAG, "️ Unknown action received: $action")
            }
        }
    }

    /**
     * Dismiss the call notification
     * AUDIO_FIX: Now using NOTIFICATION_ID (1002) for all foreground notifications
     * Cancel both IDs to handle any edge cases
     */
    private fun dismissNotification(context: Context) {
        try {
            val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE)
                as android.app.NotificationManager
            // Cancel all notification IDs to handle any edge cases
            notificationManager.cancel(VoIPRegistrationService.NOTIFICATION_ID)
            notificationManager.cancel(VoIPRegistrationService.INCOMING_CALL_NOTIFICATION_ID)
            Log.i(TAG, " Notifications dismissed (IDs: 1002, 2001)")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to dismiss notification: ${e.message}", e)
        }
    }
}
