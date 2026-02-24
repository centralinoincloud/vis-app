package it.duemilanet.visx

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.WindowManager
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import it.duemilanet.visx.LocalizedStrings
import kotlinx.coroutines.launch
import androidx.lifecycle.lifecycleScope
import coil3.asDrawable
import coil3.request.SuccessResult
import coil3.request.ErrorResult
import coil3.request.ImageRequest
import coil3.SingletonImageLoader
import coil3.load
import com.google.android.material.bottomsheet.BottomSheetBehavior
import androidx.core.view.updatePadding
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.ViewCompat
import androidx.core.content.ContextCompat
import androidx.coordinatorlayout.widget.CoordinatorLayout
import android.content.pm.ActivityInfo

/**
 * ANDROID_VIS_APP: CallActivity - Full-screen incoming call UI
 *
 * CRITICAL: Shows OVER lockscreen WITHOUT unlocking the phone (iOS-like behavior)
 *
 * Based on va1 CallActivity with FIX from CLAUDE.md:
 * - ❌ DON'T call requestDismissKeyguard() for incoming calls
 * - ✅ Use only setShowWhenLocked(true) + setTurnScreenOn(true)
 * - This prevents screen flash and allows answering WITHOUT unlock
 */
class CallActivity : AppCompatActivity() {

    private lateinit var callerName: TextView
    private lateinit var callerNumber: TextView
    private lateinit var callStatus: TextView
    private lateinit var callDuration: TextView
    private lateinit var incomingCallButtons: View
    private lateinit var activeCallButtons: View
    private lateinit var acceptButton: View
    private lateinit var declineButton: View
    private lateinit var hangupButton: View
    private lateinit var openVisxButton: View

    private var callId: String? = null
    private var callUuid: String? = null
    private var name: String? = null
    private var number: String? = null
    private var registerServer: String? = null
    private var notificationId: Int = -1
    private var isCallActive: Boolean = false

    private var isOutgoingCall: Boolean = false  // DIALER_UI: Track outgoing calls
    private var isCallConnected: Boolean = false  // Track if call is connected (not just ringing)
    private var isInConference: Boolean = false   // Track if in conference call

    // LINPHONE_UI: Theme support and bottom sheet
    private var currentTheme: String = "dark"
    private var bottomSheetBehavior: BottomSheetBehavior<View>? = null
    private var avatarUrl: String? = null

    // RECORDING_STATE: Track recording state for *0 DTMF toggle
    private var isRecording: Boolean = false

    // PENDING_CALLS: Container for incoming calls while on active call
    private var pendingCallsContainer: LinearLayout? = null

    // Queue of pending incoming calls
    private data class PendingCall(val callId: String, val displayText: String)
    private val pendingCalls = mutableListOf<PendingCall>()

    // LOCALIZATION: Cached localized strings for CallActivity
    // These are initialized in onCreate() to avoid repeated SecureStorage reads
    private lateinit var strIncomingCall: String
    private lateinit var strCallInProgress: String
    private lateinit var strCallActive: String
    private lateinit var strConnecting: String
    private lateinit var strOnHold: String
    private lateinit var strResuming: String
    private lateinit var strUnknown: String
    private lateinit var strCallEnded: String
    private lateinit var strRinging: String
    private lateinit var strOutgoingCall: String
    private lateinit var strHangup: String
    private lateinit var strKeypad: String
    private lateinit var strAnswer: String
    private lateinit var strDecline: String
    private lateinit var strMute: String
    private lateinit var strSpeaker: String
    private lateinit var strHold: String
    private lateinit var strTransfer: String
    private lateinit var strNewCall: String
    private lateinit var strCallsList: String
    private lateinit var strRecord: String
    private lateinit var strVideo: String


    // VIDEO_CALL: Video UI state and auto-hide handler
    // VIDEO_CACHE_CLEANUP: Store video state locally (no more LinphoneManager cache)
    private var currentIsReceivingVideo: Boolean = false  // Updated from broadcasts
    private var currentIsSendingVideo: Boolean = false    // Updated from broadcasts
    private var previousIsSendingVideo: Boolean = false   // Track previous state for proximity/speaker logic
    private var isVideoMode: Boolean = false  // True when receiving video (fullscreen mode)
    private var isTablet: Boolean = false  // True if device is a tablet (>=600dp)
    private var isMenuVisible: Boolean = true  // Track bottom sheet visibility
    private val hideMenuHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val hideMenuRunnable = Runnable {
        // Auto-hide disabled - menu stays open until user closes it
        // if (isCallActive) {
        //     if (isVideoMode) {
        //         // Video mode: hide menu completely
        //         hideMenuWithAnimation()
        //     } else {
        //         // Portrait/audio mode: just collapse bottom sheet
        //         bottomSheetBehavior?.state = BottomSheetBehavior.STATE_COLLAPSED
        //         Log.d("CallActivity", " Bottom sheet auto-collapsed after timeout")
        //     }
        // }
    }
    private val MENU_AUTO_HIDE_DELAY = 4000L  // 4 seconds

    // CALL_DURATION: Timer for displaying call duration
    private var callStartTime: Long = 0L
    private val durationHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val durationRunnable = object : Runnable {
        override fun run() {
            if (isCallActive && callStartTime > 0) {
                val elapsed = (System.currentTimeMillis() - callStartTime) / 1000
                val minutes = elapsed / 60
                val seconds = elapsed % 60
                callDuration.text = String.format("%02d:%02d", minutes, seconds)
                durationHandler.postDelayed(this, 1000)
            }
        }
    }

    // AUDIO_ROUTING_UI: Listener for Telecom audio endpoint changes
    // Updates audio button icon (BT vs speaker) based on available/current endpoints
    private val audioEndpointListener = object : TelecomHelper.AudioEndpointListener {
        override fun onAvailableEndpointsChanged(endpoints: List<TelecomHelper.AudioEndpointInfo>) {
            Log.i("CallActivity", " Available audio endpoints changed: ${endpoints.size} devices")
            Log.d("CallActivity", "[ANR_DEBUG] onAvailableEndpointsChanged - posting to UI thread")
            runOnUiThread {
                Log.d("CallActivity", "[ANR_DEBUG] onAvailableEndpointsChanged - runOnUiThread START")
                updateAudioButtonIcon()
                Log.d("CallActivity", "[ANR_DEBUG] onAvailableEndpointsChanged - runOnUiThread END")
            }
        }

        override fun onCurrentEndpointChanged(endpoint: TelecomHelper.AudioEndpointInfo?) {
            Log.i("CallActivity", " Current audio endpoint: ${endpoint?.name} (${endpoint?.type})")
            Log.d("CallActivity", "[ANR_DEBUG] onCurrentEndpointChanged - posting to UI thread")
            runOnUiThread {
                Log.d("CallActivity", "[ANR_DEBUG] onCurrentEndpointChanged - runOnUiThread START")
                updateAudioButtonIcon()
                Log.d("CallActivity", "[ANR_DEBUG] onCurrentEndpointChanged - runOnUiThread END")
            }
        }
    }

    // CALL_ACTIVITY_AUTO_CLOSE: LinphoneManager listener to close activity when call ends
    // Now receives reason and errorCode directly
    // CALL_ERROR_CALLBACK_FIX: Shows error message before closing (fixes race condition)
    private val linphoneCallEndListener = object : LinphoneManager.CallStateListener {
        override fun onCallEnded(reason: String?, errorCode: Int) {
            Log.i("CallActivity", " Received onCallEnded callback - reason: $reason, code: $errorCode")
            runOnUiThread {
                // CALL_ERROR_CALLBACK_FIX: If there's an error (code >= 400), show it before closing
                // This fixes the race condition where broadcast arrived after activity closed
                if (errorCode >= 400 && reason != null && reason != strCallEnded) {
                    Log.i("CallActivity", " Showing error message: $reason (code: $errorCode)")
                    callStatus.text = reason
                    callStatus.setTextColor(android.graphics.Color.parseColor("#F44336")) // Red color

                    // Wait 2 seconds to show the error, then close
                    android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                        Log.i("CallActivity", " Closing activity after error display")
                        // FIX: Use finish() instead of finishAndRemoveTask() to not close MainActivity
finish()
                        overridePendingTransition(0, 0)
                    }, 2000)
                } else {
                    // No error or normal termination - close immediately
                    // ANR_FIX: Disable transition animations to prevent RenderThread blocking
                    // FIX: Use finish() instead of finishAndRemoveTask() to not close MainActivity
finish()
                    overridePendingTransition(0, 0)
                    Log.i("CallActivity", " Activity finished (no transition animation)")
                }
            }
        }
    }

    // CALL_ERROR_DETAILS: BroadcastReceiver for call error messages
    // Shows error for 2 seconds, then refreshes display to show remaining call if any
private val callErrorReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val errorMessage = intent?.getStringExtra("error_message") ?: LocalizedStrings.get(this@CallActivity, LocalizedStrings.CALL_ERROR)
            val errorCode = intent?.getIntExtra("error_code", 0) ?: 0
            Log.i("CallActivity", " Received call error: $errorMessage (code: $errorCode)")

            runOnUiThread {
                // Update call status text with error message
                callStatus.text = errorMessage
                callStatus.setTextColor(android.graphics.Color.parseColor("#F44336")) // Red color

                // After 2 seconds, refresh display to show remaining call if any
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                    Log.i("CallActivity", " Error timeout - refreshing display")
                    refreshCallDisplay()
                }, 2000)
            }
        }
    }
    private var isCallErrorReceiverRegistered = false

    // MULTI_CALL_UI_FIX: BroadcastReceiver for call connected
    // When a new call is answered, update CallActivity UI to show the active call
private val callConnectedReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val newName = intent?.getStringExtra("caller_name") ?: return
            val newNumber = intent?.getStringExtra("caller_number") ?: return
            val newCallId = intent?.getStringExtra("call_id")
            val newAvatarUrl = intent?.getStringExtra("avatar_url")
            Log.i("CallActivity", " Received CALL_CONNECTED: $newName ($newNumber)")

            runOnUiThread {
                // DIFFERENT_CALL_FIX: When switching to a different call, always update name
                // The old PRESERVE_NAME_FIX was keeping old name when new call had no display name
                val isDifferentCall = newCallId != null && newCallId != callId
                val currentName = name

                // If it's a different call, always update. If same call, use preserve logic.
                val shouldUpdateName = isDifferentCall ||
                    currentName.isNullOrEmpty() ||
                    currentName == number ||
                    currentName == newNumber ||
                    (newName != newNumber && newName.isNotEmpty())

                // Update UI with new call data
                if (shouldUpdateName) {
                    name = newName
                    callerName.text = newName
                    Log.i("CallActivity", " Updating name to: $newName (isDifferentCall=$isDifferentCall)")
                } else {
                    Log.i("CallActivity", " Keeping existing name: $currentName (not overwriting with: $newName)")
                }
                number = newNumber
                callId = newCallId
                avatarUrl = newAvatarUrl

                // Update displayed number (always update)
                callerNumber.text = newNumber
                callStatus.text = strCallActive
                callStatus.setTextColor(android.graphics.Color.WHITE)

                // Call is now connected - enable action buttons
                isCallConnected = true

                // Make sure active call UI is showing
                if (!isCallActive) {
                    isCallActive = true
                    showActiveCallUI()
                } else {
                    // Already showing active UI, just update buttons state
                    updateButtonsEnabledState()
                }

                // PAUSE_BUTTON_FIX: Reset pause button to "not paused" state when new call connects
                // The newly connected call is active, not on hold, so show pause icon with gray background
                val pauseButton = findViewById<ImageView>(R.id.pause_button)
                pauseButton?.setImageResource(R.drawable.pause)
                pauseButton?.setBackgroundResource(R.drawable.call_button_gray)

                // Load new avatar if available, otherwise reset to app logo
                val callerAvatar = findViewById<ImageView>(R.id.caller_avatar)
                if (newAvatarUrl != null) {
                    lifecycleScope.launch {
                        try {
                            val request = coil3.request.ImageRequest.Builder(this@CallActivity)
                                .data(newAvatarUrl)
                                .build()
                            val result = coil3.SingletonImageLoader.get(this@CallActivity).execute(request)
                            if (result is coil3.request.SuccessResult) {
                                callerAvatar.setImageDrawable(result.image.asDrawable(resources))
                                Log.i("CallActivity", " New call avatar loaded")
                            }
                        } catch (e: Exception) {
                            Log.e("CallActivity", "Failed to load new avatar: ${e.message}")
                        }
                    }
                } else {
                    // AVATAR_RESET_FIX: Reset avatar to app logo when new call has no avatar
                    // This fixes the issue where old avatar remained when switching calls
                    callerAvatar.setImageResource(R.mipmap.ic_launcher)
                    Log.i("CallActivity", " No avatar for new call, reset to app logo")
                }

                Log.i("CallActivity", " UI updated for connected call: $newName")
            }
        }
    }
    private var isCallConnectedReceiverRegistered = false

    // MULTI_CALL_UI_FIX: BroadcastReceiver for outgoing call
    // When making a new call during active call, immediately show outgoing call UI
private val callOutgoingReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val newName = intent?.getStringExtra("caller_name") ?: return
            val newNumber = intent?.getStringExtra("caller_number") ?: return
            val newCallId = intent?.getStringExtra("call_id")
            Log.i("CallActivity", " Received CALL_OUTGOING: $newName ($newNumber)")

            runOnUiThread {
                // Update UI with outgoing call data
                name = newName
                number = newNumber
                callId = newCallId

                // Outgoing call is not yet connected - disable action buttons
                isCallConnected = false

                // Update displayed name and number
                callerName.text = newName
                callerNumber.text = newNumber
                callStatus.text = strCallInProgress
                callStatus.setTextColor(android.graphics.Color.parseColor("#4a90e2")) // Blue for calling

                // Show active call UI (with hangup button)
                if (!isCallActive) {
                    isCallActive = true
                    showActiveCallUI()
                } else {
                    // Already showing active UI, just update buttons state
                    updateButtonsEnabledState()
                }

                // Set default avatar for outgoing call - use app logo
                val callerAvatar = findViewById<ImageView>(R.id.caller_avatar)
                callerAvatar.setImageResource(R.mipmap.ic_launcher)

                // PAUSE_BUTTON_FIX: Reset pause button to "not paused" state when new outgoing call starts
                // The outgoing call is not on hold, so show pause icon with gray background
                val pauseButton = findViewById<ImageView>(R.id.pause_button)
                pauseButton?.setImageResource(R.drawable.pause)
                pauseButton?.setBackgroundResource(R.drawable.call_button_gray)

                Log.i("CallActivity", " UI updated for outgoing call: $newName (buttons disabled)")
            }
        }
    }
    private var isCallOutgoingReceiverRegistered = false

    // OUTGOING_CONTACT_NAME_FIX: BroadcastReceiver for call name update from 200 OK Contact header
    // When outgoing call gets display name from 200 OK, update CallActivity UI
private val callNameUpdateReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val newDisplayName = intent?.getStringExtra("displayName") ?: return
            val newNumber = intent?.getStringExtra("number") ?: return
            Log.i("CallActivity", " Received CALL_NAME_UPDATE: '$newDisplayName' for $newNumber")

            runOnUiThread {
                // Only update if this is for our current call (same number)
                if (number == newNumber && newDisplayName.isNotEmpty() && newDisplayName != number) {
                    name = newDisplayName
                    callerName.text = newDisplayName
                    Log.i("CallActivity", " UI updated with contact name from 200 OK: $newDisplayName")
                }
            }
        }
    }
    private var isCallNameUpdateReceiverRegistered = false

    // CALL_ENDED_REFRESH: BroadcastReceiver for call ended
    // When a call ends with error, show reason for 2 seconds then refresh display or close
    // For normal hangup, proceed immediately without delay
    // Show end reason for 2 seconds ONLY for errors
    // Added null checks for views
    private val callEndedReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val remainingCalls = intent?.getIntExtra("remaining_calls", 0) ?: 0
            val hasConference = intent?.getBooleanExtra("has_conference", false) ?: false
            val endReason = intent?.getStringExtra("end_reason") ?: strCallEnded
            val errorCode = intent?.getIntExtra("error_code", 0) ?: 0
            val endedCallId = intent?.getStringExtra("callId")
            Log.i("CallActivity", " Received CALL_ENDED: remainingCalls=$remainingCalls, hasConference=$hasConference, reason=$endReason, errorCode=$errorCode, callId=$endedCallId")

            // SECOND_CALL_BANNER: Remove from pending list if call ended
            if (endedCallId != null) {
                runOnUiThread { removePendingCall(endedCallId) }
            }

            // Only show error with delay for actual errors (busy, rejected, etc.)
            // Error codes: 486=busy, 480=unavailable, 603=rejected, 404=not found, etc.
            // Normal hangup has errorCode=0 or 200, cancelled=487
            val isError = errorCode > 0 && errorCode != 200 && errorCode != 487

            val callStatus = findViewById<TextView>(R.id.call_status)

            if (isError) {
                // Show error message for 2 seconds before proceeding
                if (callStatus != null) {
                    callStatus.text = endReason
                    callStatus.setTextColor(android.graphics.Color.parseColor("#F44336")) // Red for errors
                    Log.i("CallActivity", " Showing error for 2 seconds: $endReason")
                } else {
                    // View not available - show Toast
                    Log.w("CallActivity", "️ call_status view not available, showing Toast")
                    android.widget.Toast.makeText(this@CallActivity, endReason, android.widget.Toast.LENGTH_LONG).show()
                }

                // Wait 2 seconds to show the error, then proceed
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                    if (remainingCalls > 0 || hasConference) {
                        Log.i("CallActivity", " Refreshing display for remaining call(s)")
                        refreshCallDisplay()
                    } else {
                        Log.i("CallActivity", " No remaining calls, closing CallActivity")
                        finish()
                        overridePendingTransition(0, 0)  // ANR_FIX: No animation
                    }
                }, 2000)
            } else {
                // ANR_FIX: Add delay for normal hangup too, to let Linphone Core complete cleanup
                // The broadcast is sent while JavaBridge thread is still terminating calls.
                // Accessing linphoneCore.calls immediately causes deadlock with Core's internal lock.
Log.i("CallActivity", " Normal hangup, waiting 500ms for Linphone cleanup")

                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                    if (remainingCalls > 0 || hasConference) {
                        Log.i("CallActivity", " Refreshing display for remaining call(s)")
                        refreshCallDisplay()
                    } else {
                        Log.i("CallActivity", " No remaining calls, closing CallActivity")
                        finish()
                        overridePendingTransition(0, 0)  // ANR_FIX: No animation
                    }
                }, 500)  // 500ms delay to let Linphone Core finish cleanup
            }
        }
    }
    private var isCallEndedReceiverRegistered = false

    // CALL_RESUMED_REFRESH: BroadcastReceiver for call resumed
    // When a call is resumed from CallsListActivity, refresh display
private val callResumedReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val resumedName = intent?.getStringExtra("caller_name") ?: strUnknown
            Log.i("CallActivity", " Received CALL_RESUMED: $resumedName")

            // Delay to allow call state to stabilize before refreshing
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                Log.i("CallActivity", " Refreshing display for resumed call")
                refreshCallDisplay()
            }, 300)
        }
    }
    private var isCallResumedReceiverRegistered = false

    // VIDEO_STATE_CHANGED: BroadcastReceiver for video state changes
    // When remote adds video or video state changes, update UI
// VIDEO_CACHE_CLEANUP: Save values locally instead of using LinphoneManager cache
    private val videoStateReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val isReceiving = intent?.getBooleanExtra("is_receiving_video", false) ?: false
            val isSending = intent?.getBooleanExtra("is_sending_video", false) ?: false
            Log.i("CallActivity", " Received VIDEO_STATE_CHANGED: receiving=$isReceiving, sending=$isSending")

            // VIDEO_CACHE_CLEANUP: Store values locally
            currentIsReceivingVideo = isReceiving
            currentIsSendingVideo = isSending

            // Update video UI
            runOnUiThread {
                updateVideoUI()
            }
        }
    }
    private var isVideoStateReceiverRegistered = false

    // AUDIO_STATE_CHANGED: BroadcastReceiver for audio state changes
    // Updates mute/speaker icons when state changes via broadcast
private val audioStateReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val isMuted = intent?.getBooleanExtra("is_muted", false) ?: false
            val isSpeaker = intent?.getBooleanExtra("is_speaker", false) ?: false
            Log.i("CallActivity", " Received AUDIO_STATE_CHANGED: muted=$isMuted, speaker=$isSpeaker")

            runOnUiThread {
                try {
                    // Update mute button
                    val muteButton = findViewById<ImageView>(R.id.toggle_mute_button)
                    if (isMuted) {
                        muteButton?.setImageResource(R.drawable.microphone_slash)
                        muteButton?.setBackgroundResource(R.drawable.call_button_active)
                    } else {
                        muteButton?.setImageResource(R.drawable.microphone)
                        muteButton?.setBackgroundResource(R.drawable.call_button_gray)
                    }

                    // AUDIO_BUTTON_SYNC_FIX: Always update speaker button from broadcast, then sync with Telecom
                    // The broadcast contains the real audio state from Linphone
val speakerButton = findViewById<ImageView>(R.id.toggle_speaker_button)
                    if (isSpeaker) {
                        speakerButton?.setImageResource(R.drawable.speaker_high)
                        speakerButton?.setBackgroundResource(R.drawable.call_button_active)
                        Log.d("CallActivity", " AUDIO_STATE_CHANGED: Speaker button set to ACTIVE")
                    } else {
                        speakerButton?.setImageResource(R.drawable.speaker_slash)
                        speakerButton?.setBackgroundResource(R.drawable.call_button_gray)
                        Log.d("CallActivity", " AUDIO_STATE_CHANGED: Speaker button set to INACTIVE")
                    }

                    // XIAOMI_UI_FIX: When Telecom earpiece is broken, the broadcast already has the
                    // correct state from Linphone. Skip updateAudioButtonIcon() which would overwrite
                    // with the stale Telecom endpoint (stuck on SPEAKER).
                    // EXCEPTION: Always call updateAudioButtonIcon when BT is available, because
                    // the broadcast only sets speaker on/off but doesn't handle BT icon state.
                    val linphoneManager = LinphoneManager.getInstanceOrNull()
                    val btAvailable = TelecomHelper.isBluetoothAvailable()
                    if (linphoneManager == null || !linphoneManager.telecomEarpieceBroken || btAvailable) {
                        // Normal path, or BT available (BT routing works even when earpiece is broken)
                        updateAudioButtonIcon()
                    } else {
                        Log.d("CallActivity", " Skipping updateAudioButtonIcon - Telecom earpiece broken, using broadcast state")
                    }
                } catch (e: Exception) {
                    Log.e("CallActivity", " Failed to update audio buttons: ${e.message}", e)
                }
            }
        }
    }
    private var isAudioStateReceiverRegistered = false

    // PENDING_CALLS: BroadcastReceiver for incoming call while on active call
    // Shows list at top of screen ONLY when screen is locked (notification not visible)
    private val secondCallReceiver = object : android.content.BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            Log.i("CallActivity", "PENDING_CALLS: Broadcast received! isCallActive=$isCallActive")

            // Only show list if we have an active call
            if (!isCallActive) {
                Log.i("CallActivity", "PENDING_CALLS: Ignoring - no active call")
                return
            }

            // Only show list if screen is locked (notification not visible)
            val keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
            val isScreenLocked = keyguardManager.isKeyguardLocked
            if (!isScreenLocked) {
                Log.i("CallActivity", "PENDING_CALLS: Ignoring - screen unlocked, notification visible")
                return
            }

            val incomingCallId = intent?.getStringExtra("callId")
            if (incomingCallId == null) {
                Log.w("CallActivity", "PENDING_CALLS: No callId in broadcast")
                return
            }

            val callerId = intent.getStringExtra("callerId") ?: "Unknown"
            val callerDisplayName = intent.getStringExtra("callerName") ?: callerId

            // Build display text
            val displayText = if (callerDisplayName != callerId && callerDisplayName != "Unknown") {
                "$callerDisplayName ($callerId)"
            } else {
                callerId
            }

            Log.i("CallActivity", "PENDING_CALLS: Adding call $incomingCallId - $displayText (screen locked)")

            runOnUiThread {
                addPendingCall(incomingCallId, displayText)
            }
        }
    }
    private var isSecondCallReceiverRegistered = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        Log.i("CallActivity", "onCreate called")

        // ANDROID_VIS_APP: Setup window flags to show over lockscreen
        setupWindowFlags()

        setContentView(R.layout.activity_call)

        // Detect tablet (>=600dp) - tablets always allow rotation
        isTablet = resources.configuration.smallestScreenWidthDp >= 600
        if (!isTablet) {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            Log.i("CallActivity", "Phone detected - locking to portrait (will unlock on video)")
        } else {
            Log.i("CallActivity", "Tablet detected - rotation always allowed")
        }

        // Extract call data from intent
        extractCallData()
        // LOCALIZATION: Initialize localized strings before UI setup
        // This must happen FIRST so all UI text is in the correct language
        strIncomingCall = LocalizedStrings.get(this, LocalizedStrings.INCOMING_CALL)
        strCallInProgress = LocalizedStrings.get(this, LocalizedStrings.CALL_IN_PROGRESS)
        strCallActive = LocalizedStrings.get(this, LocalizedStrings.CALL_ACTIVE)
        strConnecting = LocalizedStrings.get(this, LocalizedStrings.CONNECTING)
        strOnHold = LocalizedStrings.get(this, LocalizedStrings.ON_HOLD)
        strResuming = LocalizedStrings.get(this, LocalizedStrings.RESUMING)
        strUnknown = LocalizedStrings.get(this, LocalizedStrings.UNKNOWN)
        strCallEnded = LocalizedStrings.get(this, LocalizedStrings.CALL_ENDED)
        strRinging = LocalizedStrings.get(this, LocalizedStrings.RINGING)
        strOutgoingCall = LocalizedStrings.get(this, LocalizedStrings.OUTGOING_CALL)
        strHangup = LocalizedStrings.get(this, LocalizedStrings.HANGUP)
        strKeypad = LocalizedStrings.get(this, LocalizedStrings.KEYPAD)
        strAnswer = LocalizedStrings.get(this, LocalizedStrings.ANSWER)
        strDecline = LocalizedStrings.get(this, LocalizedStrings.DECLINE)
        strMute = LocalizedStrings.get(this, LocalizedStrings.MUTE)
        strSpeaker = LocalizedStrings.get(this, LocalizedStrings.SPEAKER)
        strHold = LocalizedStrings.get(this, LocalizedStrings.HOLD)
        strTransfer = LocalizedStrings.get(this, LocalizedStrings.TRANSFER)
        strNewCall = LocalizedStrings.get(this, LocalizedStrings.NEW_CALL)
        strCallsList = LocalizedStrings.get(this, LocalizedStrings.CALLS_LIST)
        strRecord = LocalizedStrings.get(this, LocalizedStrings.RECORD)
        strVideo = LocalizedStrings.get(this, LocalizedStrings.VIDEO)
        Log.i("CallActivity", " Localized strings initialized (language: ${LocalizedStrings.getLanguage(this)})")

        // Initialize UI
        initializeUI()

        // LOCALIZATION: Set button labels to localized strings
        // These override the hardcoded Italian text in XML layouts
// Main actions (call_actions_generic.xml)
        findViewById<TextView>(R.id.hangup_label)?.text = strHangup
        findViewById<TextView>(R.id.mute_label)?.text = strMute
        findViewById<TextView>(R.id.speaker_label)?.text = strSpeaker
        findViewById<TextView>(R.id.pause_label)?.text = strHold
        findViewById<TextView>(R.id.numpad_label)?.text = strKeypad
        findViewById<TextView>(R.id.video_label)?.text = strVideo
        // Bottom sheet extra buttons (call_actions_bottom_sheet.xml)
        findViewById<TextView>(R.id.transfer_label)?.text = strTransfer
        findViewById<TextView>(R.id.new_call_label)?.text = strNewCall
        findViewById<TextView>(R.id.calls_list_label)?.text = strCallsList
        findViewById<TextView>(R.id.record_label)?.text = strRecord
        Log.i("CallActivity", " Button labels localized")

        // Register LinphoneManager listener IMMEDIATELY after initializeUI
        // This MUST happen before any async operations (avatar loading, etc.)
        // because quick call errors (e.g., 603 Declined) can arrive before UI setup completes
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            linphoneManager.addCallStateListener(linphoneCallEndListener)
            Log.i("CallActivity", " Registered LinphoneManager listener for auto-close (early)")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to register LinphoneManager listener: ${e.message}", e)
        }

        // RACE_CONDITION_FIX: Register broadcast receivers IMMEDIATELY
        // Must be registered before any async operations
        try {
            val errorFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_ERROR")
            val connectedFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_CONNECTED")
            val outgoingFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_OUTGOING")
            val endedFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_ENDED")
            val resumedFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_RESUMED")
            val videoStateFilter = android.content.IntentFilter("it.duemilanet.visx.VIDEO_STATE_CHANGED")
            val audioStateFilter = android.content.IntentFilter("it.duemilanet.visx.AUDIO_STATE_CHANGED")
            val nameUpdateFilter = android.content.IntentFilter("it.duemilanet.visx.CALL_NAME_UPDATE")
            val secondCallFilter = android.content.IntentFilter(LinphoneManager.ACTION_INCOMING_CALL)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(callErrorReceiver, errorFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(callConnectedReceiver, connectedFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(callOutgoingReceiver, outgoingFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(callEndedReceiver, endedFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(callResumedReceiver, resumedFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(videoStateReceiver, videoStateFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(audioStateReceiver, audioStateFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(callNameUpdateReceiver, nameUpdateFilter, Context.RECEIVER_NOT_EXPORTED)
                registerReceiver(secondCallReceiver, secondCallFilter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(callErrorReceiver, errorFilter)
                registerReceiver(callConnectedReceiver, connectedFilter)
                registerReceiver(callOutgoingReceiver, outgoingFilter)
                registerReceiver(callEndedReceiver, endedFilter)
                registerReceiver(callResumedReceiver, resumedFilter)
                registerReceiver(videoStateReceiver, videoStateFilter)
                registerReceiver(audioStateReceiver, audioStateFilter)
                registerReceiver(callNameUpdateReceiver, nameUpdateFilter)
                registerReceiver(secondCallReceiver, secondCallFilter)
            }
            isCallErrorReceiverRegistered = true
            isCallConnectedReceiverRegistered = true
            isCallOutgoingReceiverRegistered = true
            isCallEndedReceiverRegistered = true
            isCallResumedReceiverRegistered = true
            isVideoStateReceiverRegistered = true
            isAudioStateReceiverRegistered = true
            isCallNameUpdateReceiverRegistered = true
            isSecondCallReceiverRegistered = true
            Log.i("CallActivity", " All broadcast receivers registered early (RACE_CONDITION_FIX)")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to register broadcast receivers: ${e.message}", e)
        }

        // CALL_INFO_AVATAR: Load caller avatar from Call-Info header URL
        // Extract avatar URL from Intent and load with Coil
avatarUrl = intent.getStringExtra("avatar_url")
        Log.i("CallActivity", "Avatar URL: ${avatarUrl}")
        val callerAvatar = findViewById<ImageView>(R.id.caller_avatar)

        // Make avatar circular using Android native clipping
        // CALL_INFO_AVATAR: Circle shape using clipToOutline (native Android, no Coil dependency)
        callerAvatar.clipToOutline = true
        callerAvatar.outlineProvider = object : android.view.ViewOutlineProvider() {
            override fun getOutline(view: android.view.View, outline: android.graphics.Outline) {
                outline.setOval(0, 0, view.width, view.height)
            }
        }

        // Set default avatar icon (app logo)
        callerAvatar.setImageResource(R.mipmap.ic_launcher)

        // Load remote avatar if available
        if (avatarUrl != null) {
            try {
                lifecycleScope.launch {
                    try {
                        val request = ImageRequest.Builder(this@CallActivity)
                            .data(avatarUrl)
                            .build()

                        val result = coil3.SingletonImageLoader.get(this@CallActivity).execute(request)

                        when (result) {
                            is SuccessResult -> {
                                val drawable = result.image.asDrawable(resources)
                                callerAvatar.setImageDrawable(drawable)
                                Log.i("CallActivity", " Avatar loaded successfully")
                            }
                            is ErrorResult -> {
                                Log.e("CallActivity", "Failed to load avatar: ${result.throwable.message}")
                                callerAvatar.setImageResource(R.mipmap.ic_launcher)
                            }
                        }
                    } catch (ex: Exception) {
                        Log.e("CallActivity", "Exception loading avatar: ${ex.message}", ex)
                        callerAvatar.setImageResource(R.mipmap.ic_launcher)
                    }
                }
            } catch (e: Exception) {
                Log.e("CallActivity", "Exception loading avatar: ${e.message}", e)
                callerAvatar.setImageResource(R.mipmap.ic_launcher)
            }
        }
        // Setup button listeners
        setupListeners()

        // BOTTOMSHEET_SETUP: Configure bottom sheet with icon toggle
try {
            // Setup BottomSheetBehavior on activeCallButtons
            bottomSheetBehavior = BottomSheetBehavior.from(activeCallButtons)

            // Setup BottomSheetBehavior on activeCallButtons
            // When using <include>, the root ID is replaced by the include ID
            bottomSheetBehavior = BottomSheetBehavior.from(activeCallButtons)
            bottomSheetBehavior?.isHideable = false
            bottomSheetBehavior?.peekHeight = resources.getDimensionPixelSize(R.dimen.call_main_actions_menu_height)
            bottomSheetBehavior?.state = BottomSheetBehavior.STATE_COLLAPSED
            bottomSheetBehavior?.isFitToContents = true
            bottomSheetBehavior?.isDraggable = true  // Enable swipe

            // Get handle ImageView to change icon dynamically based on state
            val handleImage = findViewById<ImageView>(R.id.call_actions_handle)
            if (handleImage == null) {
                Log.e("CallActivity", "Handle ImageView not found - icon will not change")
            }

            // Add callback to change icon when state changes (like Linphone)
            // Arc (drawer_handle_collapsed) when COLLAPSED, Bar (call_handle) when EXPANDED
            bottomSheetBehavior?.addBottomSheetCallback(object : BottomSheetBehavior.BottomSheetCallback() {
                override fun onStateChanged(bottomSheet: View, newState: Int) {
                    when (newState) {
                        BottomSheetBehavior.STATE_COLLAPSED -> {
                            handleImage?.setImageResource(R.drawable.drawer_handle_collapsed)
                            Log.d("CallActivity", "BottomSheet COLLAPSED - showing arc icon")
                            // Cancel timer since already collapsed
                            cancelMenuHide()
                        }
                        BottomSheetBehavior.STATE_EXPANDED -> {
                            handleImage?.setImageResource(R.drawable.call_handle)
                            Log.d("CallActivity", "BottomSheet EXPANDED - showing bar icon")
                            // Start auto-collapse timer
                            scheduleMenuHide()
                        }
                    }
                }

                override fun onSlide(bottomSheet: View, slideOffset: Float) {
                    // ANR_FIX: Only cancel timer during slide, don't reschedule every frame
                    // scheduleMenuHide() was being called 60+ times/sec causing ANR
                    // The timer will be rescheduled in onStateChanged() when EXPANDED
                    cancelMenuHide()
                }
            })

            // Set initial icon based on current state
            val currentState = bottomSheetBehavior?.state
            if (currentState == BottomSheetBehavior.STATE_COLLAPSED) {
                handleImage?.setImageResource(R.drawable.drawer_handle_collapsed)
            } else if (currentState == BottomSheetBehavior.STATE_EXPANDED) {
                handleImage?.setImageResource(R.drawable.call_handle)
            }

            // TAP support on handle container
            val handleContainer = findViewById<View>(R.id.call_actions_handle_container)
            handleContainer?.isClickable = true
            handleContainer?.isFocusable = true
            handleContainer?.setOnClickListener {
                if (bottomSheetBehavior?.state == BottomSheetBehavior.STATE_COLLAPSED) {
                    bottomSheetBehavior?.state = BottomSheetBehavior.STATE_EXPANDED
                } else {
                    bottomSheetBehavior?.state = BottomSheetBehavior.STATE_COLLAPSED
                }
            }

            Log.i("CallActivity", " BottomSheet configured with icon toggle callback")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup bottom sheet: ${e.message}", e)
        }

        // WINDOW_INSETS: Apply navigation bar padding dynamically
        // This lifts the bottom sheet above the navigation bar without breaking swipe
try {
            ViewCompat.setOnApplyWindowInsetsListener(activeCallButtons) { view, windowInsets ->
                val navBarInsets = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars())
                view.updatePadding(bottom = navBarInsets.bottom)

                // Also update peekHeight to account for nav bar
                val basePeekHeight = resources.getDimensionPixelSize(R.dimen.call_main_actions_menu_height)
                bottomSheetBehavior?.peekHeight = basePeekHeight + navBarInsets.bottom

                Log.i("CallActivity", " WindowInsets applied: navBar bottom = ${navBarInsets.bottom}px, new peekHeight = ${basePeekHeight + navBarInsets.bottom}px")
                windowInsets
            }
            // Trigger insets application
            ViewCompat.requestApplyInsets(activeCallButtons)
            Log.i("CallActivity", " WindowInsets listener configured for navigation bar")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup WindowInsets: ${e.message}", e)
        }

        // WINDOW_INSETS_INCOMING: Apply navigation bar padding to incoming call buttons
        // This lifts the answer/decline buttons above the navigation bar
try {
            // Save base padding from XML (24dp converted to px)
            val incomingBasePaddingBottom = incomingCallButtons.paddingBottom
            ViewCompat.setOnApplyWindowInsetsListener(incomingCallButtons) { view, windowInsets ->
                val navBarInsets = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars())
                view.updatePadding(bottom = incomingBasePaddingBottom + navBarInsets.bottom)
                Log.i("CallActivity", " Incoming call WindowInsets applied: base=${incomingBasePaddingBottom}px, navBar=${navBarInsets.bottom}px, total=${incomingBasePaddingBottom + navBarInsets.bottom}px")
                windowInsets
            }
            // Trigger insets application
            ViewCompat.requestApplyInsets(incomingCallButtons)
            Log.i("CallActivity", " WindowInsets listener configured for incoming call buttons")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup incoming call WindowInsets: ${e.message}", e)
        }

        // CALL_TRANSFER: Setup transfer button listener
        // Opens TransferActivity when user clicks the transfer button
        try {
            val transferButton = findViewById<ImageView>(R.id.transfer_button)
            transferButton?.setOnClickListener {
                Log.i("CallActivity", " Transfer button clicked - opening TransferActivity")
                val transferIntent = android.content.Intent(this@CallActivity, TransferActivity::class.java)
                transferIntent.putExtra("caller_name", name)
                transferIntent.putExtra("caller_number", number)
                startActivity(transferIntent)
            }
            Log.i("CallActivity", " Transfer button listener configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup transfer button: ${e.message}", e)
        }

        // DIALER_UI: Setup new call button listener
        // Opens DialerActivity in MODE_CALL for making new calls during active call
        // Puts current call on hold first
        try {
            val newCallButton = findViewById<ImageView>(R.id.new_call_button)
            newCallButton?.setOnClickListener {
                Log.i("CallActivity", " New call button clicked - putting call on hold and opening DialerActivity")
                // Put current call on hold before making new call
                try {
                    val linphoneManager = LinphoneManager.getInstance(applicationContext)
                    if (callId != null) {
                        linphoneManager.pauseCallById(callId!!)
                    } else {
                        linphoneManager.pauseCall()
                    }
                    // Update pause button UI
                    val pauseButton = findViewById<ImageView>(R.id.pause_button)
                    pauseButton?.setImageResource(R.drawable.play)
                    pauseButton?.setBackgroundResource(R.drawable.call_button_active)
                } catch (e: Exception) {
                    Log.e("CallActivity", " Failed to pause call before new call: ${e.message}", e)
                }
                val dialerIntent = android.content.Intent(this@CallActivity, DialerActivity::class.java).apply {
                    putExtra(DialerActivity.EXTRA_MODE, DialerActivity.MODE_CALL)
                    // ANR_FIX_9: Use original flags - NO finish() call from target activity
                    flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                }
                startActivity(dialerIntent)
            }
            Log.i("CallActivity", " New call button listener configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup new call button: ${e.message}", e)
        }

        // CALLS_LIST: Setup calls list button listener
        // Opens CallsListActivity to show all current calls with status
try {
            val callsListButton = findViewById<ImageView>(R.id.calls_list_button)
            callsListButton?.setOnClickListener {
                Log.i("CallActivity", " Calls list button clicked - opening CallsListActivity")
                val callsListIntent = android.content.Intent(this@CallActivity, CallsListActivity::class.java).apply {
                    // ANR_FIX_9: Use original flags - NO finish() call from target activity
                    flags = android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                }
                startActivity(callsListIntent)
            }
            Log.i("CallActivity", " Calls list button listener configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup calls list button: ${e.message}", e)
        }

        // PAUSE_BUTTON: Setup pause/resume button listener
        // Toggle hold state for the DISPLAYED call (using callId)
try {
            val pauseButton = findViewById<ImageView>(R.id.pause_button)
            pauseButton?.setOnClickListener {
                Log.i("CallActivity", " Pause button clicked - toggling hold for displayed call: $callId")
                try {
                    val linphoneManager = LinphoneManager.getInstance(applicationContext)

                    // Check if the DISPLAYED call (callId) is paused or active
                    val displayedCallState = callStatus.text.toString()

                    if (displayedCallState == strOnHold) {
                        // Displayed call is paused, resume it using its callId
                        Log.i("CallActivity", "▶️ Resuming displayed call: $callId")
                        // FIRE_AND_FORGET: resumeCallById now returns Unit
                        linphoneManager.resumeCallById(callId)
                        callStatus.text = strResuming
                        callStatus.setTextColor(android.graphics.Color.parseColor("#193760"))
                        pauseButton.setImageResource(R.drawable.pause)
                        pauseButton.setBackgroundResource(R.drawable.call_button_gray)
                        Log.i("CallActivity", " Call resumed: $callId")
                    } else if (displayedCallState == strCallActive || displayedCallState == strResuming) {
                        // Displayed call is active, pause it using its callId
                        Log.i("CallActivity", "️ Pausing displayed call: $callId")
                        // FIRE_AND_FORGET: pauseCallById now returns Unit
                        linphoneManager.pauseCallById(callId)
                        callStatus.text = strOnHold
                        callStatus.setTextColor(android.graphics.Color.parseColor("#9E9E9E"))
                        pauseButton.setImageResource(R.drawable.play)
                        pauseButton.setBackgroundResource(R.drawable.call_button_active)
                        Log.i("CallActivity", " Call paused: $callId")
                    } else {
                        Log.w("CallActivity", "️ Cannot toggle hold - call state: $displayedCallState")
                    }
                } catch (e: Exception) {
                    Log.e("CallActivity", " Failed to toggle hold: ${e.message}", e)
                }
            }
            Log.i("CallActivity", " Pause button listener configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup pause button: ${e.message}", e)
        }

        // MUTE_BUTTON: Setup mute/unmute button listener
        // Toggle mute state for the active call
try {
            val muteButton = findViewById<ImageView>(R.id.toggle_mute_button)
            muteButton?.setOnClickListener {
                Log.i("CallActivity", " Mute button clicked")
                try {
                    val linphoneManager = LinphoneManager.getInstance(applicationContext)
                    // BROADCAST_PATTERN: toggleMute sends broadcast, receiver updates icon
                    linphoneManager.toggleMute()
                    // Icon will be updated when AUDIO_STATE_CHANGED broadcast arrives
                } catch (e: Exception) {
                    Log.e("CallActivity", " Failed to toggle mute: ${e.message}", e)
                }
            }
            Log.i("CallActivity", " Mute button listener configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup mute button: ${e.message}", e)
        }

        // AUDIO_ROUTING_UI: Setup audio device button (speaker/BT)
        // If BT available: show menu with all devices
        // If no BT: simple toggle speaker on/off
try {
            val speakerButton = findViewById<ImageView>(R.id.toggle_speaker_button)
            speakerButton?.alpha = 1.0f
            speakerButton?.setOnClickListener {
                if (TelecomHelper.isBluetoothAvailable()) {
                    // BT available - show device selection menu
                    Log.i("CallActivity", " Audio button clicked - BT available, showing device menu")
                    showAudioDevicesMenu()
                } else {
                    // No BT - simple speaker toggle
                    Log.i("CallActivity", " Audio button clicked - no BT, toggling speaker")
                    toggleSpeaker(speakerButton)
                }
            }
            Log.i("CallActivity", " Audio device button listener configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup audio device button: ${e.message}", e)
        }

        // AUDIO_ROUTING_UI: Register Telecom audio endpoint listener
        // Updates button icon when BT becomes available/unavailable
try {
            TelecomHelper.setAudioEndpointListener(audioEndpointListener)
            // Update icon immediately in case BT is already connected
            updateAudioButtonIcon()
            // Also update after a delay to catch Telecom endpoint updates that arrive later
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                updateAudioButtonIcon()
            }, 500)
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                updateAudioButtonIcon()
            }, 1500)
            Log.i("CallActivity", " Telecom audio endpoint listener registered")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to register audio endpoint listener: ${e.message}", e)
        }

        // DTMF_NUMPAD_BUTTON: Setup DTMF numpad button listener
        // Opens a dialog with numpad to send DTMF tones during call
try {
            val numpadButton = findViewById<ImageView>(R.id.numpad_button)
            numpadButton?.setOnClickListener {
                Log.i("CallActivity", " Numpad button clicked - showing DTMF dialog")
                showDtmfDialog()
            }
            Log.i("CallActivity", " DTMF numpad button listener configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup DTMF numpad button: ${e.message}", e)
        }

        // RECORD_BUTTON: Setup recording button based on recordingMode from SecureStorage
        // - "disabled": hide button completely
        // - "auto": show active (recording always on), not clickable
        // - "on_demand": show clickable, sends *0 DTMF to toggle recording
try {
            val recordButton = findViewById<ImageView>(R.id.record_button)
            if (recordButton != null) {
                // Configure button based on initial recording mode
                updateRecordButtonState(recordButton)
            }
            Log.i("CallActivity", " Record button configured")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup record button: ${e.message}", e)
        }

        // VIDEO_CALL: Setup video surfaces and buttons
setupVideoUI()

        // THEME_HELPER: Apply theme from SecureStorage
        // Video mode will force dark theme, audio uses user preference
        applyCallTheme(forceDark = false)

        // NOTE: LinphoneManager listener and broadcast receivers are now registered
        // at the beginning of onCreate (RACE_CONDITION_FIX) to prevent missing quick errors
// CRITICAL FIX: Auto-accept if launched from notification Accept button
        // The Accept button now points directly to CallActivity (not BroadcastReceiver)
        // to avoid BAL trampoline detection
val autoAccept = intent.getBooleanExtra("auto_accept", false)
        if (autoAccept) {
            Log.i("CallActivity", " AUTO-ACCEPT triggered (from notification Accept button)")
            // Small delay to let UI initialize
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                handleAccept()
            }, 100)
        }

        // ALWAYS_REFRESH: Always refresh call display at the end of onCreate
        // This ensures we always show the correct call data (avatar, status, etc.)
        // regardless of how the activity was launched
android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
            Log.i("CallActivity", " onCreate complete - refreshing call display")
            refreshCallDisplay()
        }, 200)
    }
    /**
     * ANDROID_VIS_APP: CRITICAL - Setup window flags for lockscreen display
     *
     * IMPORTANT: DON'T call requestDismissKeyguard()!
     * It causes screen flash and returns to lockscreen.
     * We want the call UI to show OVER the lockscreen without unlocking.
     */
    private fun setupWindowFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            // Android 8.1+ (API 27+): Use setShowWhenLocked and setTurnScreenOn
            setShowWhenLocked(true)
            setTurnScreenOn(true)
            Log.i("CallActivity", "Set showWhenLocked=true and turnScreenOn=true (API 27+)")
        } else {
            // Android 8.0 and below: Use window flags
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
            Log.i("CallActivity", "Added window flags for showWhenLocked and turnScreenOn (API <27)")
        }

        // ANDROID_VIS_APP: DON'T request to dismiss keyguard for incoming calls!
        // We want the user to be able to answer WITHOUT unlocking
        // The call UI will show OVER the lockscreen, and that's correct behavior
        Log.i("CallActivity", "Showing call UI over lockscreen (NOT dismissing keyguard)")
    }

    private fun extractCallData() {
        callId = intent.getStringExtra("callId") ?: intent.getStringExtra("call_id")
        callUuid = intent.getStringExtra("callUuid") ?: intent.getStringExtra("call_uuid")
        name = intent.getStringExtra("name") ?: intent.getStringExtra("caller_name")
        number = intent.getStringExtra("number") ?: intent.getStringExtra("caller_number")
        registerServer = intent.getStringExtra("registerServer")
        notificationId = intent.getIntExtra("notificationId", -1)

        // ONGOING_CALL_NOTIFICATION: Check if this is an active call (from ongoing notification)
val isActive = intent.getBooleanExtra("is_active", false)
        if (isActive) {
            isCallActive = true
            isCallConnected = true  // Active call is already connected
            Log.i("CallActivity", "️ Launched with is_active=true - will show active call UI")
        }

        // DIALER_UI: Check if this is an outgoing call (from DialerActivity)
        // For outgoing calls, show active call UI immediately with "Calling..." status
isOutgoingCall = intent.getBooleanExtra("is_outgoing", false)
        if (isOutgoingCall) {
            isCallActive = true  // Show active call UI for outgoing calls
            isCallConnected = false  // Outgoing call not yet connected - buttons will be disabled
            Log.i("CallActivity", " Launched with is_outgoing=true - will show outgoing call UI (buttons disabled)")
        }

        Log.i("CallActivity", "Call data - callId: $callId, callUuid: $callUuid, name: $name, number: $number, registerServer: $registerServer, isActive: $isCallActive")
    }

    private fun initializeUI() {
        callerName = findViewById(R.id.callerName)
        callerNumber = findViewById(R.id.callerNumber)
        callStatus = findViewById(R.id.callStatus)
        callDuration = findViewById(R.id.callDuration)
        incomingCallButtons = findViewById(R.id.incomingCallButtons)
        activeCallButtons = findViewById(R.id.activeCallButtons)
        acceptButton = findViewById(R.id.acceptButton)
        declineButton = findViewById(R.id.declineButton)
        hangupButton = findViewById(R.id.hangupButton)
        openVisxButton = findViewById(R.id.openVisxButton)

        // PENDING_CALLS: Initialize container for incoming calls while on active call
        pendingCallsContainer = findViewById(R.id.pending_calls_container)

        // Set caller information
        callerName.text = name ?: strUnknown
        callerNumber.text = number ?: "" // ONGOING_CALL_NOTIFICATION: Show correct UI based on call state
        // If is_active=true, show active call UI (hangup button)
        // Otherwise show incoming call UI (accept/decline buttons)
if (isCallActive) {
            Log.i("CallActivity", "Showing active call UI (from ongoing notification)")
            showActiveCallUI()
        } else {
            Log.i("CallActivity", "Showing incoming call UI (default)")
            showIncomingCallUI()
        }

        Log.i("CallActivity", "UI initialized with name: $name, number: $number, isActive: $isCallActive")
    }

    private fun setupListeners() {
        // Incoming call buttons
        acceptButton.setOnClickListener {
            Log.i("CallActivity", "Accept button clicked")
            handleAccept()
        }

        declineButton.setOnClickListener {
            Log.i("CallActivity", "Decline button clicked")
            handleDecline()
        }

        // Active call buttons
        hangupButton.setOnClickListener {
            Log.i("CallActivity", "Hangup button clicked")
            handleHangup()
        }

        openVisxButton.setOnClickListener {
            Log.i("CallActivity", "Open VisX button clicked")
            handleOpenVisX()
        }
    }

    /**
     * Show incoming call UI (accept/decline buttons)
     */
    private fun showIncomingCallUI() {
        incomingCallButtons.visibility = android.view.View.VISIBLE
        activeCallButtons.visibility = android.view.View.GONE
        callStatus.text = strIncomingCall
        isCallActive = false
    }

    /**
     * Show active call UI (hangup/visx buttons)
     */
    private fun showActiveCallUI() {
        incomingCallButtons.visibility = android.view.View.GONE
        activeCallButtons.visibility = android.view.View.VISIBLE
        // DIALER_UI: Show appropriate status text based on call type
        // strCallInProgress for outgoing calls, strCallActive for connected calls
        callStatus.text = if (isOutgoingCall) strCallInProgress else strCallActive
        isCallActive = true

        // CALL_DURATION: Start timer when call becomes active
        startDurationTimer()

        // VIDEO_PROXIMITY_SPEAKER: Enable proximity sensor when call becomes active
        // Only if user is NOT currently sending video
if (!currentIsSendingVideo) {
            try {
                val linphoneManager = LinphoneManager.getInstance(applicationContext)
                linphoneManager.enableProximitySensor(true)
                Log.i("CallActivity", " Proximity sensor enabled (call active, not sending video)")
            } catch (e: Exception) {
                Log.e("CallActivity", " Failed to enable proximity sensor: ${e.message}", e)
            }
        }

        // Update buttons enabled state based on call connection status
        updateButtonsEnabledState()
    }

    /**
     * Update buttons enabled/disabled state based on call connection status
     * During outgoing call (before connected), disable most buttons except speaker and hangup
     */
    private fun updateButtonsEnabledState() {
        // Check if call is actually connected by verifying status text
        val statusText = callStatus.text.toString()
        val isActuallyConnected = isCallConnected &&
            statusText != strCallInProgress &&
            statusText != strRinging &&
            statusText != strConnecting &&
            statusText != strOutgoingCall

        val enabled = isActuallyConnected
        val alpha = if (enabled) 1.0f else 0.4f

        Log.i("CallActivity", " updateButtonsEnabledState: isCallConnected=$isCallConnected, statusText=$statusText, enabled=$enabled")

        // Buttons to disable during ringing/connecting
        val muteButton = findViewById<ImageView>(R.id.toggle_mute_button)
        val pauseButton = findViewById<ImageView>(R.id.pause_button)
        val transferButton = findViewById<ImageView>(R.id.transfer_button)
        val numpadButton = findViewById<ImageView>(R.id.numpad_button)
        val recordButton = findViewById<ImageView>(R.id.record_button)
        val newCallButton = findViewById<ImageView>(R.id.new_call_button)
        val callsListButton = findViewById<ImageView>(R.id.calls_list_button)
        val videoButton = findViewById<ImageView>(R.id.toggle_video_button)

        muteButton?.isEnabled = enabled
        muteButton?.alpha = alpha
        pauseButton?.isEnabled = enabled
        pauseButton?.alpha = alpha
        // CONFERENCE_BUTTONS: Disable transfer and new call buttons during conference
        val transferEnabled = enabled && !isInConference
        val newCallEnabled = enabled && !isInConference
        transferButton?.isEnabled = transferEnabled
        transferButton?.alpha = if (transferEnabled) 1.0f else 0.4f
        numpadButton?.isEnabled = enabled
        numpadButton?.alpha = alpha
        recordButton?.isEnabled = enabled
        recordButton?.alpha = alpha
        newCallButton?.isEnabled = newCallEnabled
        newCallButton?.alpha = if (newCallEnabled) 1.0f else 0.4f
        callsListButton?.isEnabled = enabled
        callsListButton?.alpha = alpha
        // CONFERENCE_BUTTONS: Disable video button during conference
        val videoEnabled = enabled && !isInConference
        videoButton?.isEnabled = videoEnabled
        videoButton?.alpha = if (videoEnabled) 1.0f else 0.4f

        // Update record button state (respects recording mode + connection state)
        if (recordButton != null) {
            updateRecordButtonState(recordButton)
        }

        Log.i("CallActivity", " Buttons enabled state updated: $enabled")
    }

    /**
     * CALL_DURATION: Start the call duration timer
     */
    private fun startDurationTimer() {
        if (callStartTime == 0L) {
            callStartTime = System.currentTimeMillis()
        }
        callDuration.visibility = android.view.View.VISIBLE
        callDuration.text = "00:00"
        durationHandler.post(durationRunnable)
        Log.i("CallActivity", " Call duration timer started")
    }

    /**
     * CALL_DURATION: Stop the call duration timer
     */
    private fun stopDurationTimer() {
        durationHandler.removeCallbacks(durationRunnable)
        callStartTime = 0L
        Log.i("CallActivity", " Call duration timer stopped")
    }

    /**
     * LINPHONE_INTEGRATION: Handle call acceptance with Linphone SDK
     *
     * NEW_FLOW: Stay in CallActivity with Hangup/VisX buttons instead of launching MainActivity
     */
    private fun handleAccept() {
Log.i("CallActivity", " ACCEPT button pressed - Linphone native")
        Log.i("CallActivity", "CallId: $callId")
// Dismiss notification if we have the ID
        if (notificationId != -1) {
            try {
                val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                notificationManager.cancel(notificationId)
                Log.i("CallActivity", " Cancelled notification: $notificationId")
            } catch (e: Exception) {
                Log.e("CallActivity", " Failed to cancel notification: \${e.message}", e)
            }
        }

        // LINPHONE_INTEGRATION: Accept call natively via LinphoneManager
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            linphoneManager.acceptCall(callId)
            Log.i("CallActivity", " Call accepted via LinphoneManager")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to accept call via LinphoneManager: \${e.message}", e)
        }

        // Incoming call accepted - it's now connected, enable action buttons
        isCallConnected = true

        // NEW_FLOW: Switch to active call UI instead of closing
        showActiveCallUI()
        Log.i("CallActivity", " Switched to active call UI (Hangup/VisX buttons)")
    }

    /**
     * SECOND_CALL_ACCEPT_FIX: Accept a call by its specific callId
     * This avoids race condition where refreshCallDisplay() overwrites the class member callId
     * Used when accepting a second incoming call while already in an active call
     * Linphone SDK automatically puts the current call on hold when accepting a new one
     */
    private fun acceptCallById(callIdToAccept: String?) {
        Log.i("CallActivity", " acceptCallById - accepting specific call: $callIdToAccept")

        // Dismiss notification if we have the ID
        if (notificationId != -1) {
            try {
                val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                notificationManager.cancel(notificationId)
                Log.i("CallActivity", " Cancelled notification: $notificationId")
            } catch (e: Exception) {
                Log.e("CallActivity", " Failed to cancel notification: ${e.message}", e)
            }
        }

        if (callIdToAccept == null) {
            Log.e("CallActivity", " acceptCallById called with null callId!")
            return
        }

        // Accept the call via LinphoneManager
        // Linphone SDK will automatically put any active call on hold
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            linphoneManager.acceptCall(callIdToAccept)
            callId = callIdToAccept
            Log.i("CallActivity", " Call $callIdToAccept accepted via LinphoneManager")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to accept call $callIdToAccept: ${e.message}", e)
        }

        isCallActive = true
        isCallConnected = true
        updateButtonsEnabledState()
        // Note: refreshCallDisplay() will update the UI correctly after the call state changes
    }

    /**
     * LINPHONE_INTEGRATION: Handle call rejection with Linphone SDK
     *
     * Modificato da deep link (sip.js) a chiamata diretta LinphoneManager
     */
    private fun handleDecline() {
Log.i("CallActivity", " DECLINE button pressed - Linphone native")
        Log.i("CallActivity", "CallId: $callId")
// Dismiss notification if we have the ID
        if (notificationId != -1) {
            try {
                val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                notificationManager.cancel(notificationId)
                Log.i("CallActivity", " Cancelled notification: $notificationId")
            } catch (e: Exception) {
                Log.e("CallActivity", " Failed to cancel notification: \${e.message}", e)
            }
        }

        // LINPHONE_INTEGRATION: Decline call natively via LinphoneManager
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            linphoneManager.declineCall(callId)
            Log.i("CallActivity", " Call declined via LinphoneManager")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to decline call via LinphoneManager: \${e.message}", e)
        }

        // ANDROID_VIS_APP: Telecom callbacks handle decline automatically via onDisconnect
        // No need to manually notify - Telecom calls LinphoneManager directly
// Close this activity
        finish()
        Log.i("CallActivity", " CallActivity finished - call rejected by Linphone SDK")
    }

    /**
     * NEW_FLOW: Handle hangup from active call
     * CRITICAL FIX: Use terminateCall() for active calls, not declineCall()
     * - declineCall() is for rejecting incoming calls (not yet connected)
     * - terminateCall() is for ending active calls (already connected)
     */
    private fun handleHangup() {
Log.i("CallActivity", " HANGUP button pressed - terminating active call")
        Log.i("CallActivity", "CallId: $callId")
// Terminate active call via LinphoneManager
        // CRITICAL: Use terminateCall() not declineCall()!
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            linphoneManager.terminateCall()  // Terminate active call (not decline!)
            Log.i("CallActivity", " Active call terminated via LinphoneManager.terminateCall()")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to terminate call: \${e.message}", e)
        }

        // MULTI_CALL_HANGUP_FIX: Let callEndedReceiver handle the rest
        // Don't call finish() here - the CALL_ENDED broadcast will handle it
Log.i("CallActivity", " Waiting for CALL_ENDED broadcast to handle UI update")
    }

    /**
     * Launch MainActivity (VisX webview) while keeping call active.
     * Note: Removed finish() call - FLAG_ACTIVITY_NEW_TASK already handles the backstack.
     * Calling finish() while the activity is transitioning caused FocusEvent ANR.
     */
    private fun handleOpenVisX() {
        Log.i("CallActivity", " VISX button pressed - launching MainActivity")
        // Launch MainActivity with active call data
        try {
            val mainIntent = Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra("active_call_id", callId)
                putExtra("active_call_uuid", callUuid)
            }
            startActivity(mainIntent)
            Log.i("CallActivity", " MainActivity launched with active call")
            // ANR_FIX_2: Don't call finish() - let the activity transition naturally
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to launch MainActivity: ${e.message}", e)
        }
    }

    override fun onPause() {
        // PROXIMITY_SENSOR: Disable proximity sensor when activity pauses (like Linphone)
        // This ensures screen turns back on when user leaves the call screen
try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            linphoneManager.enableProximitySensor(false)
            Log.i("CallActivity", " Proximity sensor disabled (onPause)")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to disable proximity sensor: ${e.message}", e)
        }

        // SMART_REGISTRATION: Notify LinphoneManager that CallActivity is going to background
try {
            LinphoneManager.getInstanceOrNull()?.onCallActivityPaused()
        } catch (e: Exception) {
            Log.w("CallActivity", "️ Could not notify LinphoneManager: ${e.message}")
        }

        super.onPause()
        Log.i("CallActivity", "onPause called")
    }


    // ACTIVE_CALL_DISPLAY: Refresh UI with current active call data
    // Called in onResume to always show the active call (not call in hold)
    // DEADLOCK_FIX: Use async version to avoid deadlock between main thread and core thread
private fun refreshCallDisplay() {
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            // DEADLOCK_FIX: Use async version - callback runs on main thread
            linphoneManager.getActiveCallDisplayInfoAsync { activeCallInfo ->
                if (activeCallInfo == null) {
                    Log.i("CallActivity", " refreshCallDisplay: No active call info - closing CallActivity")
                    finish()
                    return@getActiveCallDisplayInfoAsync
                }

                Log.i("CallActivity", " refreshCallDisplay: ${activeCallInfo.displayName} - ${activeCallInfo.callState}")

            // Update UI with active call data
            name = activeCallInfo.displayName
            number = activeCallInfo.displayNumber
            callId = activeCallInfo.callId
            val oldAvatarUrl = avatarUrl  // Save old value for comparison
            avatarUrl = activeCallInfo.avatarUrl

            callerName.text = activeCallInfo.displayName
            callerNumber.text = activeCallInfo.displayNumber
            callStatus.text = activeCallInfo.callState

            // Set status color based on state
            val statusColor = when (activeCallInfo.callState) {
                strCallActive -> android.graphics.Color.WHITE
                strResuming -> android.graphics.Color.parseColor("#193760") // Green (resuming)
                strCallInProgress -> android.graphics.Color.parseColor("#4a90e2") // Blue
                strOnHold -> android.graphics.Color.parseColor("#9E9E9E") // Gray
                else -> android.graphics.Color.WHITE
            }
            callStatus.setTextColor(statusColor)

            // AVATAR_FIX: Only change avatar if URL changed (avoids flash)
            // Use Coil cache for faster loading
val callerAvatar = findViewById<ImageView>(R.id.caller_avatar)
            val newAvatarUrl = activeCallInfo.avatarUrl

            // Load remote avatar if available (not for conference)
            if (!activeCallInfo.isConference && newAvatarUrl != null) {
                // Only reload if URL changed
                if (newAvatarUrl != oldAvatarUrl) {
                    Log.i("CallActivity", " Loading NEW avatar from: ${newAvatarUrl}")
                    lifecycleScope.launch {
                        try {
                            val request = coil3.request.ImageRequest.Builder(this@CallActivity)
                                .data(newAvatarUrl)
                                .build()
                            val result = coil3.SingletonImageLoader.get(this@CallActivity).execute(request)
                            if (result is coil3.request.SuccessResult) {
                                callerAvatar.setImageDrawable(result.image.asDrawable(resources))
                                Log.i("CallActivity", " Avatar loaded for ${activeCallInfo.displayName}")
                            }
                        } catch (e: Exception) {
                            Log.e("CallActivity", "Failed to load avatar: ${e.message}")
                        }
                    }
                }
            } else if (newAvatarUrl == null) {
                // No avatar for this call - always show app logo
                Log.i("CallActivity", " No avatar for this call, showing app logo")
                callerAvatar.setImageResource(R.mipmap.ic_launcher)
            }

            // Ensure correct UI state is shown
            // INCOMING_UI_FIX: Don't override incoming call UI in refreshCallDisplay()
            // The transition from incoming to active should only happen via handleAccept() or callConnectedReceiver
            // This fixes the issue where incoming call UI doesn't show when screen is off
val isCurrentlyShowingIncoming = incomingCallButtons.visibility == android.view.View.VISIBLE
            val shouldShowActiveUI = activeCallInfo.callState != strIncomingCall
            if (shouldShowActiveUI && !isCallActive && !isCurrentlyShowingIncoming) {
                isCallActive = true
                showActiveCallUI()
            }

            // PAUSE_BUTTON_ICON: Update pause button icon and background based on call state
            // Show play icon with active background when call is paused, pause icon with gray background when active
            // Added background color change
            val pauseButton = findViewById<ImageView>(R.id.pause_button)
            val isPaused = activeCallInfo.callState == strOnHold
            Log.i("CallActivity", " PAUSE_BUTTON: callState='${activeCallInfo.callState}', strOnHold='$strOnHold', isPaused=$isPaused")
            if (isPaused) {
                pauseButton?.setImageResource(R.drawable.play)
                pauseButton?.setBackgroundResource(R.drawable.call_button_active)
                Log.i("CallActivity", " Pause button set to PLAY (call is on hold)")
            } else {
                pauseButton?.setImageResource(R.drawable.pause)
                pauseButton?.setBackgroundResource(R.drawable.call_button_gray)
                Log.i("CallActivity", " Pause button set to PAUSE (call is active)")
            }

            // BROADCAST_PATTERN: Request audio state broadcast
            // Mute/speaker icons will be updated by audioStateReceiver
try {
                linphoneManager.broadcastAudioState()
            } catch (e: Exception) {
                Log.w("CallActivity", "️ Could not request audio state: ${e.message}")
            }

            // RECORDING_MODE: Update record button state when call changes
            // Different lines may have different recording modes
try {
                val recordButton = findViewById<ImageView>(R.id.record_button)
                if (recordButton != null) {
                    updateRecordButtonState(recordButton)
                }
            } catch (e: Exception) {
                Log.w("CallActivity", "️ Could not update record button state: ${e.message}")
            }

            // VIDEO_CALL: Update video UI state when call changes
            // VIDEO_CACHE_CLEANUP: Request fresh video state broadcast
try {
                linphoneManager.broadcastVideoStateChanged()
            } catch (e: Exception) {
                Log.w("CallActivity", "️ Could not request video state: ${e.message}")
            }

            // EXTERNAL_CALL_NO_VIDEO: Update video button visibility when switching calls
            // Internal calls show video button, external calls hide it
            try {
                updateVideoButtonVisibility()
            } catch (e: Exception) {
                Log.w("CallActivity", " Could not update video button visibility: ${e.message}")
            }

            // UPDATE_BUTTONS_STATE: Update isCallConnected and button states based on current call
            // Call is connected if status is "Active" or "On Hold" or "Resuming"
            val wasConnected = isCallConnected
            isCallConnected = activeCallInfo.callState == strCallActive ||
                activeCallInfo.callState == strOnHold ||
                activeCallInfo.callState == strResuming
            if (wasConnected != isCallConnected) {
                Log.i("CallActivity", " isCallConnected changed: $wasConnected -> $isCallConnected")
            }

            // CONFERENCE_BUTTONS: Track conference state to disable new call and transfer buttons
            val wasInConference = isInConference
            isInConference = activeCallInfo.isConference
            if (wasInConference != isInConference) {
                Log.i("CallActivity", " isInConference changed: $wasInConference -> $isInConference")
            }

            updateButtonsEnabledState()

            Log.i("CallActivity", " refreshCallDisplay completed")
            } // end of getActiveCallDisplayInfoAsync callback

        } catch (e: Exception) {
            Log.e("CallActivity", " refreshCallDisplay error: ${e.message}", e)
        }
    }

    override fun onResume() {
        super.onResume()
        Log.i("CallActivity", " onResume - refreshing call display")
        refreshCallDisplay()

        // AUDIO_BUTTON_STATE_FIX: Refresh audio/mute button icons on resume
        // When screen rotates, Activity is recreated but buttons show default state
        // Request LinphoneManager to broadcast current audio state so receiver updates icons

        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            // Request audio state broadcast - receiver will update mute/speaker icons
            linphoneManager.broadcastAudioState()
            Log.i("CallActivity", " Requested audio state broadcast (onResume)")

            // Also update audio button icon directly from TelecomHelper
            // This ensures BT/speaker icon is correct even if Linphone state differs
            updateAudioButtonIcon()

            // HOLD_BUTTON_GSM_FIX: Update pause button directly based on Linphone call state
            // When returning from GSM call, the async refreshCallDisplay callback may not fire
            // So we also check directly if any call is paused and update the button
            updatePauseButtonFromCallState(linphoneManager)
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to refresh audio state: ${e.message}", e)
        }

        // VIDEO_PROXIMITY_SPEAKER: Re-enable proximity sensor when activity resumes
        // Only if call is active and user is NOT currently sending video
if (isCallActive && !currentIsSendingVideo) {
            try {
                val linphoneManager = LinphoneManager.getInstance(applicationContext)
                linphoneManager.enableProximitySensor(true)
                Log.i("CallActivity", " Proximity sensor re-enabled (onResume, not sending video)")
            } catch (e: Exception) {
                Log.e("CallActivity", " Failed to enable proximity sensor: ${e.message}", e)
            }
        }
    }

    // MULTI_CALL_FIX: Handle relaunch with new call data
    // When DialerActivity/CallsListActivity launches CallActivity (via singleTask launchMode)
    // Also handles auto_accept when answering incoming call while another call is active
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        Log.i("CallActivity", " onNewIntent called - refreshing call display from LinphoneManager")

        // Update intent
        setIntent(intent)

        // IMMEDIATE_UI_UPDATE: Update UI immediately with intent data to avoid showing old call data
        // This prevents the "flash" of old call info when switching to a new call
        val newName = intent.getStringExtra("name")
        val newNumber = intent.getStringExtra("number")
        if (newName != null || newNumber != null) {
            Log.i("CallActivity", " Immediate UI update: $newName - $newNumber")
            if (newName != null) {
                name = newName
                callerName.text = newName
            }
            if (newNumber != null) {
                number = newNumber
                callerNumber.text = newNumber
            }
            // Reset avatar to app icon until refreshCallDisplay loads the correct one
            val callerAvatar = findViewById<ImageView>(R.id.caller_avatar)
            callerAvatar?.setImageResource(R.mipmap.ic_launcher)
            avatarUrl = null
            // Show "Connecting..." status for new outgoing calls
            if (intent.getBooleanExtra("is_outgoing", false)) {
                callStatus.text = strOutgoingCall
                callStatus.setTextColor(android.graphics.Color.parseColor("#4a90e2"))
                // New call is not connected yet - disable buttons
                isCallConnected = false
                updateButtonsEnabledState()
            }
        }

        // SECOND_CALL_ANSWER_FIX: Check if this is an auto-accept request (from notification Answer button)
        // This is needed when there's already an active call and user clicks Answer on incoming call notification
        val autoAccept = intent.getBooleanExtra("auto_accept", false)
        if (autoAccept) {
            Log.i("CallActivity", " AUTO-ACCEPT triggered in onNewIntent (answering second call)")

            // Get callId from the new intent (the incoming call we want to answer)
            // CRITICAL: Save it in a local val so it's not overwritten by refreshCallDisplay()
            val incomingCallId = intent.getStringExtra("callId") ?: intent.getStringExtra("call_id")
            Log.i("CallActivity", " Incoming callId to accept: $incomingCallId")

            // Dismiss notification if we have the ID
            val incomingNotificationId = intent.getIntExtra("notificationId", -1)
            if (incomingNotificationId != -1) {
                notificationId = incomingNotificationId
            }

            // Small delay to let UI settle, then accept the call
            // CRITICAL: Pass incomingCallId directly to avoid race condition with refreshCallDisplay()
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                acceptCallById(incomingCallId)
            }, 100)
        }

        // Small delay to let any call state changes settle
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
            refreshCallDisplay()
        }, 200)
    }

    override fun onDestroy() {
        // CALL_DURATION: Stop timer to prevent memory leak
        stopDurationTimer()

        // NOTE: DO NOT release ImageView resources here!
        // Setting setImageDrawable(null) causes race conditions with RenderThread
        // that result in GPU driver crashes (SIGSEGV in eglDestroySurfaceImpl)
        // Let Android handle the cleanup naturally
// RECEIVER_LEAK_FIX: Unregister all broadcast receivers to prevent memory leaks
        // and crashes when receivers try to update UI on destroyed Activity
try {
            if (isCallErrorReceiverRegistered) {
                unregisterReceiver(callErrorReceiver)
                isCallErrorReceiverRegistered = false
                Log.i("CallActivity", " Unregistered callErrorReceiver")
            }
            if (isCallConnectedReceiverRegistered) {
                unregisterReceiver(callConnectedReceiver)
                isCallConnectedReceiverRegistered = false
                Log.i("CallActivity", " Unregistered callConnectedReceiver")
            }
            if (isCallOutgoingReceiverRegistered) {
                unregisterReceiver(callOutgoingReceiver)
                isCallOutgoingReceiverRegistered = false
                Log.i("CallActivity", " Unregistered callOutgoingReceiver")
            }
            if (isCallEndedReceiverRegistered) {
                unregisterReceiver(callEndedReceiver)
                isCallEndedReceiverRegistered = false
                Log.i("CallActivity", " Unregistered callEndedReceiver")
            }
            if (isCallResumedReceiverRegistered) {
                unregisterReceiver(callResumedReceiver)
                isCallResumedReceiverRegistered = false
                Log.i("CallActivity", " Unregistered callResumedReceiver")
            }
            if (isVideoStateReceiverRegistered) {
                unregisterReceiver(videoStateReceiver)
                isVideoStateReceiverRegistered = false
                Log.i("CallActivity", " Unregistered videoStateReceiver")
            }
            if (isAudioStateReceiverRegistered) {
                unregisterReceiver(audioStateReceiver)
                isAudioStateReceiverRegistered = false
                Log.i("CallActivity", " Unregistered audioStateReceiver")
            }
            if (isCallNameUpdateReceiverRegistered) {
                unregisterReceiver(callNameUpdateReceiver)
                isCallNameUpdateReceiverRegistered = false
                Log.i("CallActivity", " Unregistered callNameUpdateReceiver")
            }
            if (isSecondCallReceiverRegistered) {
                unregisterReceiver(secondCallReceiver)
                isSecondCallReceiverRegistered = false
                Log.i("CallActivity", " Unregistered secondCallReceiver")
            }
        } catch (e: Exception) {
            Log.w("CallActivity", "️ Failed to unregister broadcast receivers: ${e.message}")
        }

        // VIDEO_CALL: Cancel any pending menu hide operations
cancelMenuHide()

        // CALL_ACTIVITY_AUTO_CLOSE: Unregister LinphoneManager listener
        // ANR_FIX: Use getInstanceOrNull() to avoid blocking main thread in onDestroy
try {
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            if (linphoneManager != null) {
                linphoneManager.removeCallStateListener(linphoneCallEndListener)
                Log.i("CallActivity", " Unregistered LinphoneManager listener")
            } else {
                Log.w("CallActivity", "️ LinphoneManager not available, skipping listener removal")
            }
        } catch (e: Exception) {
            Log.w("CallActivity", "️ Failed to unregister LinphoneManager listener: ${e.message}")
        }

        // PROXIMITY_SENSOR: Disable proximity sensor when activity destroyed (like Linphone)
        // ANR_FIX: Use getInstanceOrNull() to avoid blocking main thread in onDestroy
try {
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            if (linphoneManager != null) {
                linphoneManager.enableProximitySensor(false)
                Log.i("CallActivity", " Proximity sensor disabled (onDestroy)")
            } else {
                Log.w("CallActivity", "️ LinphoneManager not available, skipping proximity sensor disable")
            }
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to disable proximity sensor: ${e.message}", e)
        }

        // AUDIO_ROUTING_UI: Unregister audio endpoint listener
try {
            TelecomHelper.setAudioEndpointListener(null)
            Log.i("CallActivity", " Unregistered Telecom audio endpoint listener")
        } catch (e: Exception) {
            Log.w("CallActivity", "️ Failed to unregister audio endpoint listener: ${e.message}")
        }

        super.onDestroy()
        Log.i("CallActivity", "onDestroy called")
    }
    // DTMF_DIALOG: Show Linphone-style DTMF numpad as BottomSheetDialog
    // Simplified: No display/backspace - just send DTMF tones
private fun showDtmfDialog() {
        try {
            val bottomSheet = com.google.android.material.bottomsheet.BottomSheetDialog(this, com.google.android.material.R.style.Theme_Design_BottomSheetDialog)
            bottomSheet.setContentView(R.layout.bottom_sheet_dtmf)

            // Remove ALL white backgrounds - window, dim, and container
            bottomSheet.window?.apply {
                setBackgroundDrawableResource(android.R.color.transparent)
                setDimAmount(0.5f)
            }

            // CRITICAL: Set the design_bottom_sheet background to transparent
            bottomSheet.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)?.apply {
                setBackgroundResource(android.R.color.transparent)
                background = null
            }

            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            // Helper to send DTMF tone
            fun sendDtmfTone(digit: Char) {
                linphoneManager.sendDtmf(digit)
                Log.i("CallActivity", " DTMF sent: $digit")
            }

            // Setup numpad button listeners
            bottomSheet.findViewById<View>(R.id.dtmf_btn_1)?.setOnClickListener { sendDtmfTone('1') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_2)?.setOnClickListener { sendDtmfTone('2') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_3)?.setOnClickListener { sendDtmfTone('3') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_4)?.setOnClickListener { sendDtmfTone('4') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_5)?.setOnClickListener { sendDtmfTone('5') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_6)?.setOnClickListener { sendDtmfTone('6') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_7)?.setOnClickListener { sendDtmfTone('7') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_8)?.setOnClickListener { sendDtmfTone('8') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_9)?.setOnClickListener { sendDtmfTone('9') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_0)?.setOnClickListener { sendDtmfTone('0') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_star)?.setOnClickListener { sendDtmfTone('*') }
            bottomSheet.findViewById<View>(R.id.dtmf_btn_hash)?.setOnClickListener { sendDtmfTone('#') }

            bottomSheet.show()
            Log.i("CallActivity", " DTMF BottomSheet shown")

        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to show DTMF dialog: ${e.message}", e)
            android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.ERROR_OPENING_DTMF), android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    // HOLD_BUTTON_GSM_FIX: Update pause button directly from Linphone call state
    // Called on onResume to ensure button shows correct state after returning from GSM call
    // The async refreshCallDisplay callback may not fire after GSM interruption
    private fun updatePauseButtonFromCallState(linphoneManager: LinphoneManager) {
        try {
            val pauseButton = findViewById<ImageView>(R.id.pause_button) ?: return

            // Check if any call is paused using async method with timeout fallback
            linphoneManager.isAnyCallPausedAsync { isPaused ->
                runOnUiThread {
                    if (isPaused) {
                        // Call is paused - show play icon with active background
                        pauseButton.setImageResource(R.drawable.play)
                        pauseButton.setBackgroundResource(R.drawable.call_button_active)
                        Log.i("CallActivity", " HOLD_BUTTON_GSM_FIX: Call is paused, showing play icon")
                    } else {
                        // Call is active - show pause icon with gray background
                        pauseButton.setImageResource(R.drawable.pause)
                        pauseButton.setBackgroundResource(R.drawable.call_button_gray)
                        Log.i("CallActivity", " HOLD_BUTTON_GSM_FIX: Call is active, showing pause icon")
                    }
                }
            }
        } catch (e: Exception) {
            Log.e("CallActivity", " updatePauseButtonFromCallState error: ${e.message}", e)
        }
    }

    // AUDIO_ROUTING_UI: Update audio button icon and label based on CURRENTLY SELECTED device
    // When BT available: icon/label reflects current device (BT→"BT", Speaker→"Vivavoce")
    // When no BT: always show Vivavoce, toggle speaker/earpiece
    private fun updateAudioButtonIcon() {
        try {
            Log.d("CallActivity", "[ANR_DEBUG] updateAudioButtonIcon START")
            val speakerButton = findViewById<ImageView>(R.id.toggle_speaker_button) ?: return
            val speakerLabel = findViewById<TextView>(R.id.speaker_label)

            Log.d("CallActivity", "[ANR_DEBUG] calling isBluetoothAvailable...")
            val isBtAvailable = TelecomHelper.isBluetoothAvailable()
            Log.d("CallActivity", "[ANR_DEBUG] isBluetoothAvailable done: $isBtAvailable")

            // XIAOMI_UI_FIX: When Telecom earpiece is broken, the Telecom endpoint
            // is stale (stuck on SPEAKER). Use Linphone's actual audio state instead.
            val linphoneManager = LinphoneManager.getInstanceOrNull()
            val telecomBroken = linphoneManager?.telecomEarpieceBroken == true

            Log.d("CallActivity", "[ANR_DEBUG] calling getCurrentAudioEndpoint...")
            val currentEndpoint = TelecomHelper.getCurrentAudioEndpoint()
            Log.d("CallActivity", "[ANR_DEBUG] getCurrentAudioEndpoint done")

            // Determine effective audio type
            // When Telecom earpiece is broken, the ONLY unreliable case is:
            // Telecom says SPEAKER but Linphone says earpiece (after forceEarpieceDirect).
            // In all other cases, trust Telecom: BT works, Speaker works, Earpiece works.
            val currentType = if (telecomBroken) {
                val telecomType = currentEndpoint?.type
                val linphoneOnSpeaker = linphoneManager?.isSpeakerActive() ?: false
                if (telecomType == TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER && !linphoneOnSpeaker) {
                    // Telecom stuck on SPEAKER after forceEarpieceDirect - use Linphone state
                    Log.d("CallActivity", " updateAudioButtonIcon: Telecom broken, SPEAKER stale (Linphone=earpiece), effectiveType=EARPIECE")
                    TelecomHelper.AudioEndpointInfo.TYPE_EARPIECE
                } else {
                    // Trust Telecom for BT, real Speaker, and Earpiece
                    Log.d("CallActivity", " updateAudioButtonIcon: Telecom broken but endpoint trusted (${currentEndpoint?.name}, type=$telecomType, linphoneSpeaker=$linphoneOnSpeaker)")
                    telecomType
                }
            } else {
                currentEndpoint?.type
            }

            Log.d("CallActivity", " updateAudioButtonIcon: btAvailable=$isBtAvailable, current=${currentEndpoint?.name} (type=${currentEndpoint?.type}), effectiveType=$currentType, telecomBroken=$telecomBroken")

            if (isBtAvailable) {
                // BT is available - show icon/label based on CURRENT device
                when (currentType) {
                    TelecomHelper.AudioEndpointInfo.TYPE_BLUETOOTH -> {
                        // BT is selected - show BT icon (active) + "BT"
                        speakerButton.setImageResource(R.drawable.bluetooth)
                        speakerButton.setBackgroundResource(R.drawable.call_button_active)
                        speakerLabel?.text = "BT"
                        Log.d("CallActivity", " Audio button: BT selected (active)")
                    }
                    TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER -> {
                        // Speaker is selected - show speaker icon (active) + localized label
                        speakerButton.setImageResource(R.drawable.speaker_high)
                        speakerButton.setBackgroundResource(R.drawable.call_button_active)
                        speakerLabel?.text = LocalizedStrings.get(this, LocalizedStrings.SPEAKERPHONE)
                        Log.d("CallActivity", " Audio button: Speaker selected (BT available)")
                    }
                    else -> {
                        // Earpiece or other - show BT icon (gray) + "BT" (since BT is available)
                        speakerButton.setImageResource(R.drawable.bluetooth)
                        speakerButton.setBackgroundResource(R.drawable.call_button_gray)
                        speakerLabel?.text = "BT"
                        Log.d("CallActivity", " Audio button: Earpiece (BT available)")
                    }
                }
            } else {
                // No BT available - always show speakerphone icon
                when (currentType) {
                    TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER -> {
                        // Speaker active
                        speakerButton.setImageResource(R.drawable.speaker_high)
                        speakerButton.setBackgroundResource(R.drawable.call_button_active)
                        speakerLabel?.text = LocalizedStrings.get(this, LocalizedStrings.SPEAKERPHONE)
                        Log.d("CallActivity", " Audio button: Speaker active (no BT)")
                    }
                    else -> {
                        // Earpiece or other
                        speakerButton.setImageResource(R.drawable.speaker_slash)
                        speakerButton.setBackgroundResource(R.drawable.call_button_gray)
                        speakerLabel?.text = LocalizedStrings.get(this, LocalizedStrings.SPEAKERPHONE)
                        Log.d("CallActivity", " Audio button: Earpiece (no BT)")
                    }
                }
            }
            Log.d("CallActivity", "[ANR_DEBUG] updateAudioButtonIcon END")
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to update audio button icon: ${e.message}", e)
        }
    }

    // AUDIO_ROUTING_UI: Show WhatsApp-style audio devices menu
    // Lists all available audio endpoints with current selection highlighted
private fun showAudioDevicesMenu() {
        try {
            val bottomSheet = com.google.android.material.bottomsheet.BottomSheetDialog(this, com.google.android.material.R.style.Theme_Design_BottomSheetDialog)
            bottomSheet.setContentView(R.layout.bottom_sheet_audio_devices)

            // Remove white backgrounds
            bottomSheet.window?.apply {
                setBackgroundDrawableResource(android.R.color.transparent)
                setDimAmount(0.5f)
            }
            bottomSheet.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)?.apply {
                setBackgroundResource(android.R.color.transparent)
                background = null
            }

            // Get container for device items
            val container = bottomSheet.findViewById<android.widget.LinearLayout>(R.id.audio_devices_container)
            if (container == null) {
                Log.e("CallActivity", " Audio devices container not found")
                return
            }

            // Get available endpoints and current endpoint
            val endpoints = TelecomHelper.getAvailableAudioEndpoints()
            val currentEndpoint = TelecomHelper.getCurrentAudioEndpoint()

            Log.i("CallActivity", " Showing audio menu: ${endpoints.size} devices, current: ${currentEndpoint?.name}")

            // Add item for each endpoint
            for (endpoint in endpoints) {
                // Create custom layout for the item
                val itemLayout = android.widget.LinearLayout(this).apply {
                    orientation = android.widget.LinearLayout.HORIZONTAL
                    gravity = android.view.Gravity.CENTER_VERTICAL
                    setPadding(48, 32, 48, 32)
                    isClickable = true
                    isFocusable = true
                    // Get selectableItemBackground from theme
                    val typedValue = android.util.TypedValue()
                    theme.resolveAttribute(android.R.attr.selectableItemBackground, typedValue, true)
                    setBackgroundResource(typedValue.resourceId)
                }

                // Icon based on endpoint type
                val iconRes = when (endpoint.type) {
                    TelecomHelper.AudioEndpointInfo.TYPE_BLUETOOTH -> R.drawable.bluetooth
                    TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER -> R.drawable.speaker_high
                    TelecomHelper.AudioEndpointInfo.TYPE_EARPIECE -> R.drawable.ear
                    TelecomHelper.AudioEndpointInfo.TYPE_WIRED_HEADSET -> R.drawable.headset
                    else -> R.drawable.speaker_high
                }

                val iconView = ImageView(this).apply {
                    setImageResource(iconRes)
                    layoutParams = android.widget.LinearLayout.LayoutParams(64, 64)
                    setColorFilter(android.graphics.Color.WHITE)
                }

                // Label
                val labelView = TextView(this).apply {
                    text = getEndpointDisplayName(endpoint)
                    textSize = 16f
                    setTextColor(android.graphics.Color.WHITE)
                    layoutParams = android.widget.LinearLayout.LayoutParams(0, android.widget.LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginStart = 32
                    }
                }

                // Checkmark if current
                val checkView = ImageView(this).apply {
                    setImageResource(R.drawable.check)
                    layoutParams = android.widget.LinearLayout.LayoutParams(64, 64)
                    setColorFilter(android.graphics.Color.parseColor("#193760"))
                    visibility = if (endpoint.identifier == currentEndpoint?.identifier) View.VISIBLE else View.GONE
                }

                itemLayout.addView(iconView)
                itemLayout.addView(labelView)
                itemLayout.addView(checkView)

                // Click handler
                itemLayout.setOnClickListener {
                    Log.i("CallActivity", " Selected audio device: ${endpoint.name}")
                    TelecomHelper.requestAudioEndpointChange(endpoint.identifier)
                    bottomSheet.dismiss()
                }

                container.addView(itemLayout)
            }

            bottomSheet.show()
            Log.i("CallActivity", " Audio devices menu shown")

        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to show audio devices menu: ${e.message}", e)
            android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.ERROR_OPENING_AUDIO_MENU), android.widget.Toast.LENGTH_SHORT).show()
        }
    }

    // AUDIO_ROUTING_UI: Get display name for endpoint
    // Translates endpoint type to localized string for UI
    // Added localization
    private fun getEndpointDisplayName(endpoint: TelecomHelper.AudioEndpointInfo): String {
        return when (endpoint.type) {
            TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER -> LocalizedStrings.get(this, LocalizedStrings.AUDIO_SPEAKER)
            TelecomHelper.AudioEndpointInfo.TYPE_EARPIECE -> LocalizedStrings.get(this, LocalizedStrings.AUDIO_EARPIECE)
            TelecomHelper.AudioEndpointInfo.TYPE_BLUETOOTH -> endpoint.name // Use actual BT device name
            TelecomHelper.AudioEndpointInfo.TYPE_WIRED_HEADSET -> LocalizedStrings.get(this, LocalizedStrings.AUDIO_WIRED_HEADSET)
            else -> endpoint.name
        }
    }

    // AUDIO_ROUTING_UI: Toggle speaker on/off (when no BT available)
    // Simple toggle between speaker and earpiece using LinphoneManager
    private fun toggleSpeaker(speakerButton: ImageView) {
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            // BROADCAST_PATTERN: toggleSpeaker sends broadcast, receiver updates icon
            linphoneManager.toggleSpeaker()
            // Icon will be updated when AUDIO_STATE_CHANGED broadcast arrives
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to toggle speaker: ${e.message}", e)
        }
    }

    // RECORDING_MODE: Update record button state based on line's recordingMode
    // - "disabled": hide entire container (button + label)
    // - "auto": show active (orange background), not clickable - recording is always on
    // - "on_demand": show clickable, sends *0 DTMF to toggle recording
private fun updateRecordButtonState(recordButton: ImageView) {
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            // ANR_FIX: Use async version to avoid blocking main thread
            linphoneManager.getCurrentCallRecordingModeAsync { recordingMode ->
                // Get the container (LinearLayout with button + label)
                val recordContainer = findViewById<View>(R.id.record_container)

                Log.i("CallActivity", " updateRecordButtonState: mode=$recordingMode")

                when (recordingMode) { "disabled" -> {
                        // Hide entire container (button + label)
                        recordContainer?.visibility = View.GONE
                        recordButton.setOnClickListener(null)
                        Log.i("CallActivity", " Record container HIDDEN (disabled mode)")
                    } "auto" -> {
                        // Show container and button as always active (orange), not clickable
                        recordContainer?.visibility = View.VISIBLE
                        recordButton.visibility = View.VISIBLE
                        // In auto mode, show orange when connected, gray when not connected
                        val statusText = callStatus.text.toString()
                        val isActuallyConnected = isCallConnected &&
                            statusText != strCallInProgress &&
                            statusText != strRinging &&
                            statusText != strConnecting &&
                            statusText != strOutgoingCall
                        if (isActuallyConnected) {
                            recordButton.setBackgroundResource(R.drawable.call_button_active)
                            recordButton.alpha = 1.0f
                        } else {
                            recordButton.setBackgroundResource(R.drawable.call_button_gray)
                            recordButton.alpha = 0.4f
                        }
                        recordButton.isEnabled = false
                        recordButton.setOnClickListener(null)
                        // Set recording state to true since it's always on
                        isRecording = true
                        Log.i("CallActivity", " Record button ACTIVE (auto mode - always recording, connected=$isActuallyConnected)")
                    } "on_demand" -> {
                        // Show container and clickable button, toggle with *0 DTMF
                        recordContainer?.visibility = View.VISIBLE
                        recordButton.visibility = View.VISIBLE
                        // Only enable if call is actually connected
                        val statusText = callStatus.text.toString()
                        val isActuallyConnected = isCallConnected &&
                            statusText != strCallInProgress &&
                            statusText != strRinging &&
                            statusText != strConnecting &&
                            statusText != strOutgoingCall
                        recordButton.isEnabled = isActuallyConnected
                        recordButton.alpha = if (isActuallyConnected) 1.0f else 0.4f
                        // Set initial state based on isRecording
                        if (isRecording) {
                            recordButton.setBackgroundResource(R.drawable.call_button_active)
                        } else {
                            recordButton.setBackgroundResource(R.drawable.call_button_gray)
                        }
                        // Setup click listener for on_demand mode
                        recordButton.setOnClickListener {
                            Log.i("CallActivity", " Record button clicked (on_demand) - sending *0 DTMF")
                            try {
                                // FIRE_AND_FORGET: sendDtmfString now uses postOnCoreThread internally
                                // Do NOT use Thread{} - violates Linphone thread safety!
                                // Use silent=true to not play local DTMF tones for recording toggle
                                linphoneManager.sendDtmfString("*0", silent = true)

                                // Toggle recording state optimistically
                                isRecording = !isRecording

                                // Update button appearance
                                if (isRecording) {
                                    recordButton.setBackgroundResource(R.drawable.call_button_active)
                                    android.widget.Toast.makeText(this@CallActivity, LocalizedStrings.get(this@CallActivity, LocalizedStrings.RECORDING_STARTED), android.widget.Toast.LENGTH_SHORT).show()
                                    Log.i("CallActivity", " Recording started - button activated")
                                } else {
                                    recordButton.setBackgroundResource(R.drawable.call_button_gray)
                                    android.widget.Toast.makeText(this@CallActivity, LocalizedStrings.get(this@CallActivity, LocalizedStrings.RECORDING_STOPPED), android.widget.Toast.LENGTH_SHORT).show()
                                    Log.i("CallActivity", "️ Recording stopped - button deactivated")
                                }
                            } catch (e: Exception) {
                                Log.e("CallActivity", " Failed to toggle recording: ${e.message}", e)
                            }
                        }
                        Log.i("CallActivity", " Record button CLICKABLE (on_demand mode)")
                    }
                    else -> {
                        // Default to disabled for safety
                        recordContainer?.visibility = View.GONE
                        recordButton.setOnClickListener(null)
                        Log.w("CallActivity", " Record container HIDDEN (unknown mode: $recordingMode)")
                    }
                }
            }
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to update record button state: ${e.message}", e)
            // On error, hide container for safety
            val recordContainer = findViewById<View>(R.id.record_container)
            recordContainer?.visibility = View.GONE
        }
    }

    // ========================================================================
    // VIDEO CALL SUPPORT
// ========================================================================

    /**
     * VIDEO_CALL: Setup video UI components
     * - Remote video surface (fullscreen)
     * - Local preview surface (miniature bottom-right)
     * - Switch camera button (top-right)
     * - Video toggle button listener
     * - Touch listener for showing menu when video is fullscreen
     *
     * */
    private fun setupVideoUI() {
        try {
            // Get video surfaces
            val remoteVideoSurface = findViewById<View>(R.id.remote_video_surface)
            val localPreviewSurface = findViewById<View>(R.id.local_preview_surface)
            val switchCameraButton = findViewById<ImageView>(R.id.switch_camera_button)
            val videoButton = findViewById<ImageView>(R.id.toggle_video_button)
            val mainContent = findViewById<View>(R.id.main_content)

            // Set video windows on LinphoneManager
            try {
                val linphoneManager = LinphoneManager.getInstance(applicationContext)
                linphoneManager.setVideoWindows(remoteVideoSurface, localPreviewSurface)
                Log.i("CallActivity", " Video windows set on LinphoneManager")
            } catch (e: Exception) {
                Log.e("CallActivity", " Failed to set video windows: ${e.message}", e)
            }

            // EXTERNAL_CALL_NO_VIDEO: Hide video button AND label for external calls
            // External calls are those where the dialed number (without prefix) is longer than lineDigits
            updateVideoButtonVisibility()

            // Setup VIDEO toggle button
            videoButton?.setOnClickListener {
                Log.i("CallActivity", " Video button clicked")
                toggleVideo()
            }

            // Setup SWITCH CAMERA button
            switchCameraButton?.setOnClickListener {
                Log.i("CallActivity", " Switch camera button clicked")
                try {
                    val linphoneManager = LinphoneManager.getInstance(applicationContext)
                    linphoneManager.switchCamera()
                } catch (e: Exception) {
                    Log.e("CallActivity", " Failed to switch camera: ${e.message}", e)
                }
            }

            // Setup touch listener on remote video for showing menu
            remoteVideoSurface?.setOnClickListener {
                Log.i("CallActivity", " Remote video tapped - showing menu")
                showMenuWithAnimation()
            }

            // Also setup touch on main_content (for when video is behind it)
            mainContent?.setOnClickListener {
                if (isVideoMode && !isMenuVisible) {
                    Log.i("CallActivity", " Main content tapped - showing menu")
                    showMenuWithAnimation()
                }
            }

            Log.i("CallActivity", " Video UI setup complete")

        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to setup video UI: ${e.message}", e)
        }
    }

    /**
     * EXTERNAL_CALL_NO_VIDEO: Update video button and label visibility based on call type
     * Hides both button and label for external calls, shows them for internal calls
     * Called from setupVideoUI() and refreshCallDisplay() to handle call switching
     */
    private fun updateVideoButtonVisibility() {
        val videoButton = findViewById<ImageView>(R.id.toggle_video_button)
        val videoLabel = findViewById<TextView>(R.id.video_label)

        Log.i("CallActivity", " updateVideoButtonVisibility: number=$number, videoButton=${videoButton != null}, videoLabel=${videoLabel != null}")

        val isExternalCall = isCallToExternalNumber()

        if (isExternalCall) {
            videoButton?.visibility = View.GONE
            videoLabel?.visibility = View.GONE
            Log.i("CallActivity", " Video button and label hidden (external call)")
        } else {
            videoButton?.visibility = View.VISIBLE
            videoLabel?.visibility = View.VISIBLE
            Log.i("CallActivity", " Video button and label visible (internal call)")
        }
    }

    /**
     * EXTERNAL_CALL_NO_VIDEO: Check if the current call is to/from an external number
     *
     * OUTGOING call is external if:
     * - Starts with "+" (international format)
     * - Starts with "*67#" followed by external number
     * - Number length > lineDigits (after removing "0" prefix if present)
     *
     * INCOMING call is external if:
     * - Caller number starts with "+" (international format)
     */
    private fun isCallToExternalNumber(): Boolean {
        val callNumber = number ?: return false

        // Numbers starting with + are external (international format - incoming or outgoing)
        if (callNumber.startsWith("+")) {
            Log.i("CallActivity", " isCallToExternalNumber: number starts with +, is external")
            return true
        }

        // Get lineDigits from LinphoneManager
        val lineDigits: Int
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            lineDigits = linphoneManager.lineDigits
        } catch (e: Exception) {
            Log.w("CallActivity", " isCallToExternalNumber: LinphoneManager not available, assuming internal call")
            return false
        }

        // Numbers starting with ** are internal service codes (never external)
        if (callNumber.startsWith("**")) {
            Log.i("CallActivity", " isCallToExternalNumber: starts with **, is internal service code")
            return false
        }

        // Numbers starting with *67# are always external (caller ID hidden for external calls)
        if (callNumber.startsWith("*67#")) {
            Log.i("CallActivity", " isCallToExternalNumber: starts with *67#, is external")
            return true
        }

        // Other * codes are internal features
        if (callNumber.startsWith("*")) {
            Log.i("CallActivity", " isCallToExternalNumber: starts with * (not ** or *67#), is internal")
            return false
        }

        // Remove leading "0" if present (it was added by makeCall for external calls)
        val originalNumber = if (callNumber.startsWith("0") && callNumber.length > lineDigits + 1) {
            callNumber.substring(1)
        } else {
            callNumber
        }

        val isExternal = originalNumber.length > lineDigits
        Log.i("CallActivity", " isCallToExternalNumber: number=$callNumber, originalNumber=$originalNumber, lineDigits=$lineDigits, isExternal=$isExternal")
        return isExternal
    }

    /**
     * VIDEO_CALL: Toggle sending video on/off
     * Also requests camera permission if needed
     *
     * */
    private fun toggleVideo() {
        try {
            // Check camera permission first
            if (checkSelfPermission(android.Manifest.permission.CAMERA) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                Log.i("CallActivity", " Requesting camera permission")
                requestPermissions(arrayOf(android.Manifest.permission.CAMERA), REQUEST_CAMERA_PERMISSION)
                return
            }

            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            // FIRE_AND_FORGET: toggleVideoSend now returns Unit
            linphoneManager.toggleVideoSend()

            // VIDEO_CACHE_CLEANUP: Request fresh video state after toggle
            // call.update() is async, so we need to wait for the state to change
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                linphoneManager.broadcastVideoStateChanged()
            }, 300)

        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to toggle video: ${e.message}", e)
        }
    }

    /**
     * VIDEO_CALL: Update video UI based on current video state
     * - Show/hide remote video surface
     * - Show/hide local preview
     * - Show/hide switch camera button
     * - Show/hide avatar (hidden when receiving video)
     * - Update video button state
     * - Start/stop auto-hide timer
     *
     * */
    private fun updateVideoUI() {
        try {
            // VIDEO_CACHE_CLEANUP: Use local variables instead of LinphoneManager.getVideoState()
            // Values are updated from VIDEO_STATE_CHANGED broadcast

            val remoteVideoSurface = findViewById<View>(R.id.remote_video_surface)
            val localPreviewSurface = findViewById<View>(R.id.local_preview_surface)
            val switchCameraButton = findViewById<ImageView>(R.id.switch_camera_button)
            val videoButton = findViewById<ImageView>(R.id.toggle_video_button)
            val callerAvatar = findViewById<ImageView>(R.id.caller_avatar)

            Log.i("CallActivity", " Updating video UI: receiving=$currentIsReceivingVideo, sending=$currentIsSendingVideo")

            // Update video mode flag
            val wasVideoMode = isVideoMode
            isVideoMode = currentIsReceivingVideo

            // Rotation control on phones only (tablets always allow rotation)
            // Theme control: video mode forces dark theme
            if (isVideoMode && !wasVideoMode) {
                // Entering video mode
                if (!isTablet) {
                    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                    Log.i("CallActivity", "Phone: rotation UNLOCKED for video")
                }
                // Force dark theme for video
                applyCallTheme(forceDark = true)
            } else if (!isVideoMode && wasVideoMode) {
                // Leaving video mode
                if (!isTablet) {
                    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    Log.i("CallActivity", "Phone: rotation LOCKED to portrait (no video)")
                }
                // Restore user's theme preference
                applyCallTheme(forceDark = false)
            }

            // Remote video surface - visible when receiving video
            if (currentIsReceivingVideo) {
                remoteVideoSurface?.visibility = View.VISIBLE
                // Hide avatar when video is fullscreen
                callerAvatar?.visibility = View.GONE
                // Start auto-hide timer
                scheduleMenuHide()
            } else {
                remoteVideoSurface?.visibility = View.GONE
                // Show avatar when no video
                callerAvatar?.visibility = View.VISIBLE
                // Cancel auto-hide
                cancelMenuHide()
                // Ensure menu is visible
                showMenuWithAnimation()
            }

            // Local preview - visible when sending video
            if (currentIsSendingVideo) {
                localPreviewSurface?.visibility = View.VISIBLE
                switchCameraButton?.visibility = View.VISIBLE
            } else {
                localPreviewSurface?.visibility = View.GONE
                switchCameraButton?.visibility = View.GONE
            }

            // EXTERNAL_CALL_NO_VIDEO: Ensure video button stays hidden for external calls
            // This is needed because updateVideoUI() is called from broadcast receivers
            // and could override the visibility set by updateVideoButtonVisibility()
            val isExternalCall = isCallToExternalNumber()
            val videoLabel = findViewById<TextView>(R.id.video_label)

            if (isExternalCall) {
                // Keep video button and label hidden for external calls
                videoButton?.visibility = View.GONE
                videoLabel?.visibility = View.GONE
            } else {
                // Show video button and label for internal calls
                videoButton?.visibility = View.VISIBLE
                videoLabel?.visibility = View.VISIBLE
                // Update video button appearance
                if (currentIsSendingVideo) {
                    videoButton?.setImageResource(R.drawable.video_camera)
                    videoButton?.setBackgroundResource(R.drawable.call_button_active)
                } else {
                    videoButton?.setImageResource(R.drawable.video_camera_slash)
                    videoButton?.setBackgroundResource(R.drawable.call_button_gray)
                }
            }

            // VIDEO_PROXIMITY_SPEAKER: Handle proximity sensor and speaker based on video sending state
            // - Sending video ON: disable proximity sensor, enable speaker (if no BT/headset)
            // - Sending video OFF: re-enable proximity sensor
handleVideoProximityAndSpeaker()

            Log.i("CallActivity", " Video UI updated")

        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to update video UI: ${e.message}", e)
        }
    }

    /**
     * VIDEO_PROXIMITY_SPEAKER: Handle proximity sensor and speaker based on video sending state
     *
     * Logic:
     * - If user STARTS sending video: disable proximity sensor, enable speaker (if no BT/headset)
     * - If user STOPS sending video: re-enable proximity sensor
     * - Receiving video only (not sending): keep proximity sensor enabled
     *
     * */
    private fun handleVideoProximityAndSpeaker() {
        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            // Check if sending video state changed
            val startedSendingVideo = currentIsSendingVideo && !previousIsSendingVideo
            val stoppedSendingVideo = !currentIsSendingVideo && previousIsSendingVideo

            if (startedSendingVideo) {
                // User started sending video
                Log.i("CallActivity", " User started sending video - disabling proximity sensor")

                // Disable proximity sensor (don't turn off screen when near ear during video)
                linphoneManager.enableProximitySensor(false)

                // Enable speaker if no external audio device (BT, wired headset, Android Auto) connected
                if (!TelecomHelper.isExternalAudioDeviceAvailable()) {
                    Log.i("CallActivity", " No external audio device - enabling speaker for video call")
                    linphoneManager.enableSpeaker()
                } else {
                    Log.i("CallActivity", " External audio device available - keeping current audio route")
                }
            } else if (stoppedSendingVideo) {
                // User stopped sending video
                // PROXIMITY_VIDEO_FIX: Only re-enable proximity if on earpiece
                // If user is on speaker/BT, proximity should stay disabled
val currentEndpoint = TelecomHelper.getCurrentAudioEndpoint()
                val isEarpiece = currentEndpoint?.type == TelecomHelper.AudioEndpointInfo.TYPE_EARPIECE

                if (isEarpiece) {
                    Log.i("CallActivity", " User stopped sending video (earpiece) - re-enabling proximity sensor")
                    linphoneManager.enableProximitySensor(true)
                } else {
                    Log.i("CallActivity", " User stopped sending video (speaker/BT) - proximity stays disabled")
                }

                // Don't automatically switch audio back - user can manually change if needed
            }

            // Update previous state for next comparison
            previousIsSendingVideo = currentIsSendingVideo

        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to handle video proximity/speaker: ${e.message}", e)
        }
    }

    /**
     * VIDEO_CALL: Schedule menu auto-hide after delay
     *
     * */
    private fun scheduleMenuHide() {
        cancelMenuHide()  // Cancel any pending hide
        hideMenuHandler.postDelayed(hideMenuRunnable, MENU_AUTO_HIDE_DELAY)
        Log.d("CallActivity", " Menu hide scheduled in ${MENU_AUTO_HIDE_DELAY}ms")
    }

    /**
     * VIDEO_CALL: Cancel scheduled menu hide
     *
     * */
    private fun cancelMenuHide() {
        hideMenuHandler.removeCallbacks(hideMenuRunnable)
    }

    /**
     * VIDEO_CALL: Hide menu with fade animation
     * Also hides caller info (name, number, status) during video fullscreen
     *
     *
     */
    private fun hideMenuWithAnimation() {
        if (!isMenuVisible) return

        try {
            val mainContent = findViewById<View>(R.id.main_content)

            // Collapse bottom sheet before hiding (so it's collapsed when shown again)
            bottomSheetBehavior?.state = BottomSheetBehavior.STATE_COLLAPSED

            // Animate both activeCallButtons and main_content together
            activeCallButtons.animate()
                .alpha(0f)
                .setDuration(300)
                .withEndAction {
                    activeCallButtons.visibility = View.GONE
                    isMenuVisible = false
                    Log.d("CallActivity", " Menu hidden with animation")
                }
                .start()

            // Also hide caller info (name, number, status)
            mainContent?.animate()
                ?.alpha(0f)
                ?.setDuration(300)
                ?.withEndAction {
                    mainContent.visibility = View.GONE
                    Log.d("CallActivity", " Caller info hidden with animation")
                }
                ?.start()
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to hide menu: ${e.message}", e)
        }
    }

    /**
     * VIDEO_CALL: Show menu with fade animation
     * Also shows caller info (name, number, status)
     *
     *
     */
    private fun showMenuWithAnimation() {
        if (isMenuVisible) {
            // Menu already visible, just reschedule hide
            if (isVideoMode) {
                scheduleMenuHide()
            }
            return
        }

        try {
            val mainContent = findViewById<View>(R.id.main_content)

            // Show and animate activeCallButtons
            activeCallButtons.alpha = 0f
            activeCallButtons.visibility = View.VISIBLE
            activeCallButtons.animate()
                .alpha(1f)
                .setDuration(300)
                .withEndAction {
                    isMenuVisible = true
                    Log.d("CallActivity", " Menu shown with animation")
                    // Schedule hide if in video mode
                    if (isVideoMode) {
                        scheduleMenuHide()
                    }
                }
                .start()

            // Also show and animate caller info (name, number, status)
            mainContent?.alpha = 0f
            mainContent?.visibility = View.VISIBLE
            mainContent?.animate()
                ?.alpha(1f)
                ?.setDuration(300)
                ?.withEndAction {
                    Log.d("CallActivity", " Caller info shown with animation")
                }
                ?.start()
        } catch (e: Exception) {
            Log.e("CallActivity", " Failed to show menu: ${e.message}", e)
        }
    }

    /**
     * VIDEO_CALL: Handle camera permission result
     *
     * */
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)

        if (requestCode == REQUEST_CAMERA_PERMISSION) {
            if (grantResults.isNotEmpty() && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                Log.i("CallActivity", " Camera permission granted - enabling video")
                toggleVideo()
            } else {
                Log.w("CallActivity", " Camera permission denied")
                android.widget.Toast.makeText(this, LocalizedStrings.get(this, LocalizedStrings.CAMERA_PERMISSION_DENIED), android.widget.Toast.LENGTH_SHORT).show()
            }
        }
    }

    companion object {
        private const val REQUEST_CAMERA_PERMISSION = 1001
    }

    // ========================================================================
    // THEME: Apply theme based on video mode
    // ========================================================================

    /**
     * Apply call screen theme
     * @param forceDark If true, always use dark theme (for video mode)
     *                  If false, use user's theme preference from SecureStorage
     */
    private fun applyCallTheme(forceDark: Boolean) {
        try {
            val themeHelper = ThemeHelper(this@CallActivity)

            // Get colors: dark if forced or if user prefers dark
            val useDark = forceDark || themeHelper.getCurrentTheme() == "dark"
            currentTheme = if (useDark) "dark" else "light"

            // Define colors
            val backgroundColor = if (useDark) android.graphics.Color.parseColor("#1A1A1A") else android.graphics.Color.parseColor("#FFFFFF")
            val textPrimaryColor = if (useDark) android.graphics.Color.WHITE else android.graphics.Color.BLACK
            val textSecondaryColor = if (useDark) android.graphics.Color.parseColor("#999999") else android.graphics.Color.parseColor("#666666")

            // Apply background
            findViewById<View>(R.id.call_coordinator)?.setBackgroundColor(backgroundColor)

            // Apply text colors
            callerName.setTextColor(textPrimaryColor)
            callerNumber.setTextColor(textSecondaryColor)
            callStatus.setTextColor(textSecondaryColor)
            callDuration?.setTextColor(textSecondaryColor)

            // Apply to system bars
            window.statusBarColor = backgroundColor
            window.navigationBarColor = backgroundColor
            val controller = androidx.core.view.WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = !useDark
            controller.isAppearanceLightNavigationBars = !useDark

            Log.i("CallActivity", "Theme applied: $currentTheme (forceDark=$forceDark, isVideoMode=$isVideoMode)")
        } catch (e: Exception) {
            Log.e("CallActivity", "Failed to apply call theme: ${e.message}", e)
        }
    }

    // ========================================================================
    // PENDING_CALLS: Handle incoming calls while on active call
    // ========================================================================

    /**
     * Add a pending call to the list and update UI
     */
    private fun addPendingCall(callId: String, displayText: String) {
        if (pendingCalls.any { it.callId == callId }) {
            Log.d("CallActivity", "PENDING_CALLS: Call already in list: $callId")
            return
        }

        pendingCalls.add(PendingCall(callId, displayText))
        Log.i("CallActivity", "PENDING_CALLS: Added call. Total: ${pendingCalls.size}")
        updatePendingCallsUI()
    }

    /**
     * Remove a pending call from the list and update UI
     */
    private fun removePendingCall(callId: String) {
        val removed = pendingCalls.removeAll { it.callId == callId }
        if (removed) {
            Log.i("CallActivity", "PENDING_CALLS: Removed call. Total: ${pendingCalls.size}")
            updatePendingCallsUI()
        }
    }

    /**
     * Update pending calls container - creates a row for each pending call
     */
    private fun updatePendingCallsUI() {
        val container = pendingCallsContainer ?: return
        container.removeAllViews()

        if (pendingCalls.isEmpty()) {
            container.visibility = View.GONE
            Log.i("CallActivity", "PENDING_CALLS: Container hidden (no pending calls)")
            return
        }

        container.visibility = View.VISIBLE

        for (pending in pendingCalls) {
            val row = createPendingCallRow(pending)
            container.addView(row)
        }

        Log.i("CallActivity", "PENDING_CALLS: Showing ${pendingCalls.size} pending call(s)")
    }

    /**
     * Create a row view for a pending call with text and answer/reject buttons
     */
    private fun createPendingCallRow(pending: PendingCall): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(0, 0, 0, 8)
            }
            setPadding(16, 12, 16, 12)
            gravity = android.view.Gravity.CENTER_VERTICAL
        }

        // "Chiamata da: Name (number)" text
        val textView = TextView(this).apply {
            text = "Chiamata da: ${pending.displayText}"
            setTextColor(android.graphics.Color.WHITE)
            textSize = 14f
            layoutParams = LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1f
            )
        }

        // Reject button (red phone disconnect)
        val rejectBtn = ImageView(this).apply {
            setImageResource(R.drawable.phone_disconnect)
            setColorFilter(android.graphics.Color.WHITE)
            setPadding(16, 16, 16, 16)
            setBackgroundResource(R.drawable.call_button_red)
            layoutParams = LinearLayout.LayoutParams(48.dpToPx(), 48.dpToPx()).apply {
                setMargins(8, 0, 8, 0)
            }
            contentDescription = "Rifiuta"
            isClickable = true
            isFocusable = true
            setOnClickListener {
                handlePendingCallReject(pending.callId)
            }
        }

        // Answer button (green phone)
        val answerBtn = ImageView(this).apply {
            setImageResource(android.R.drawable.ic_menu_call)
            setColorFilter(android.graphics.Color.WHITE)
            setPadding(16, 16, 16, 16)
            setBackgroundResource(R.drawable.call_button_green)
            layoutParams = LinearLayout.LayoutParams(48.dpToPx(), 48.dpToPx())
            contentDescription = "Rispondi"
            isClickable = true
            isFocusable = true
            setOnClickListener {
                handlePendingCallAnswer(pending.callId)
            }
        }

        row.addView(textView)
        row.addView(rejectBtn)
        row.addView(answerBtn)

        return row
    }

    /**
     * Convert dp to pixels
     */
    private fun Int.dpToPx(): Int {
        return (this * resources.displayMetrics.density).toInt()
    }

    /**
     * Answer a specific pending call
     */
    private fun handlePendingCallAnswer(pendingCallId: String) {
        val pending = pendingCalls.find { it.callId == pendingCallId }
        if (pending == null) {
            Log.w("CallActivity", "PENDING_CALLS: Call not found: $pendingCallId")
            return
        }

        Log.i("CallActivity", "PENDING_CALLS: Answering ${pending.displayText}")
        val currentCallId = callId

        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)

            // Put current call on hold
            if (currentCallId != null) {
                linphoneManager.pauseCallById(currentCallId)
            } else {
                linphoneManager.pauseCall()
            }

            // Remove from pending list and update UI
            pendingCalls.removeAll { it.callId == pendingCallId }
            updatePendingCallsUI()

            // Accept the call after short delay
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                linphoneManager.acceptCall(pendingCallId)
                callId = pendingCallId
                Log.i("CallActivity", "PENDING_CALLS: Accepted $pendingCallId")
            }, 300)

        } catch (e: Exception) {
            Log.e("CallActivity", "PENDING_CALLS: Failed to answer: ${e.message}", e)
        }
    }

    /**
     * Reject a specific pending call
     */
    private fun handlePendingCallReject(pendingCallId: String) {
        val pending = pendingCalls.find { it.callId == pendingCallId }
        if (pending == null) {
            Log.w("CallActivity", "PENDING_CALLS: Call not found: $pendingCallId")
            return
        }

        Log.i("CallActivity", "PENDING_CALLS: Rejecting ${pending.displayText}")

        try {
            val linphoneManager = LinphoneManager.getInstance(applicationContext)
            linphoneManager.declineCall(pendingCallId)

            // Remove from pending list and update UI
            pendingCalls.removeAll { it.callId == pendingCallId }
            updatePendingCallsUI()

            Log.i("CallActivity", "PENDING_CALLS: Rejected $pendingCallId")

        } catch (e: Exception) {
            Log.e("CallActivity", "PENDING_CALLS: Failed to reject: ${e.message}", e)
        }
    }

}
