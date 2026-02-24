package it.duemilanet.visx

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceCallback
import android.media.AudioManager
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject
import org.linphone.core.*
import java.util.concurrent.ConcurrentHashMap

/**
 * LINPHONE_INTEGRATION: Singleton manager for Linphone SDK
 *
 * Manages:
 * - Initialization Linphone Core
 * - Account registration SIP via WebSocket
 * - Call management incoming/outgoing
 * - Callbacks to frontend (via eventi Tauri)
 *
 * Replaces pjsip/sip.js per le native calls on Android.
     */
class LinphoneManager private constructor(private val context: Context) {

    /**
     * CALL_ACTIVITY_AUTO_CLOSE: Interface for call state listeners
     * Allows CallActivity to be notified when call ends
     *
     */
    interface CallStateListener {
        fun onCallEnded(reason: String? = null, errorCode: Int = 0)
    }

    companion object {
        private const val TAG = "LinphoneManager"
        // LINPHONE_INTEGRATION: Actions for broadcasts to MainActivity/Tauri
        const val ACTION_REGISTRATION_STATE = "it.duemilanet.visx.LINPHONE_REGISTRATION_STATE"
        const val ACTION_CALL_STATE = "it.duemilanet.visx.LINPHONE_CALL_STATE"
        const val ACTION_INCOMING_CALL = "it.duemilanet.visx.LINPHONE_INCOMING_CALL"

        @Volatile
        private var INSTANCE: LinphoneManager? = null

        @JvmStatic
        fun getInstance(context: Context): LinphoneManager {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: LinphoneManager(context.applicationContext).also { INSTANCE = it }
            }
        }

        /**
         * LINPHONE_OFFICIAL_FIX: Get instance if already created, or null
         * Used by AudioUtils to avoid requiring Context parameter
     */
        @JvmStatic
        fun getInstanceOrNull(): LinphoneManager? {
            return INSTANCE
        }
    }

    // ANDROID_VIS_APP: Expose core for Telecom integration
    internal var core: Core? = null
        private set

    private var currentAccount: Account? = null

    // LINEDIGITS: Number of digits for internal extensions (from tenant config)
    // Used to determine if a call is internal or external
    var lineDigits: Int = 2
        private set

    // CALL_HISTORY_SYNC: Store actual line number and name for call history
    // These come from SecureStorage credentials (lineNumber, lineName)
    private var currentLineNumber: String = "Unknown"
    private var currentLineName: String = "Linea"

    // REGISTER_EXPIRES: SIP registration expire time in seconds
    // Comes from SecureStorage credentials, default 3600 (1 hour)
    private var registerExpires: Int = 3600

    // AUDIO_FIX: AudioManager for volume management during calls
    private val audioManager: AudioManager by lazy {
        context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    }

    // ANR_FIX: Singleton SecureStorageManager to avoid repeated Keystore access
    // Creating new EncryptedSharedPreferences is slow (hardware Keystore access)
    // Each call to SecureStorageManager(context) creates MasterKey and cipher - can block 1-2 seconds
    // Using lazy singleton avoids this overhead
private val secureStorage: SecureStorageManager by lazy {
        SecureStorageManager(context)
    }

    // PENDING_ERROR_FIX: Store last call error for race condition handling
    // When CallActivity is still initializing and call ends with error,
    // the broadcast may arrive before receivers are registered.
    // CallActivity can check for pending error after registration.
private var pendingCallError: PendingCallError? = null
    private val pendingErrorLock = Any()

    // PENDING_CALL: Address waiting for registration before dialing
    // When makeCall() is invoked without active registration, the address is saved here
    // and the call is executed once onRegistrationStateChanged reports Ok.
    @Volatile
    private var pendingCallAddress: String? = null
    private var pendingCallTimestamp: Long = 0L

    data class PendingCallError(
        val message: String,
        val errorCode: Int,
        val errorReason: String,
        val timestamp: Long = System.currentTimeMillis()
    )

    // CACHE_CLEANUP: Removed preferences (PreferencesManager) - not used
    //// PROXIMITY_SENSOR: WakeLock for proximity sensor (like Linphone)
    // Turns screen off when phone is near face during voice calls
private var proximityWakeLock: PowerManager.WakeLock? = null

    // PROXIMITY_SENSOR: Track current call and its listener (like Linphone)
private var currentCall: Call? = null
    private var currentCallListener: CallListenerStub? = null

    // CALL_ACTIVITY_AUTO_CLOSE: List of external listeners for call state changes
private val callStateListeners = mutableListOf<CallStateListener>()

    // AVATAR_CACHE: Cache avatar URLs by call address (SIP URI)
    // This is needed because Call-Info header is lost after hold/resume
private val avatarUrlCache = mutableMapOf<String, String>()

    // CLEANUP: Removed ANR_FIX caches - now using postOnCoreThread pattern
    // All Linphone API calls go through postOnCoreThread which handles threading correctly
    //// CORE_THREAD_PATTERN: Dedicated HandlerThread for Linphone Core (like Linphone Android)
    // All Linphone API calls must happen on this thread to avoid ANR and crashes.
    // CoreContext in Linphone Android extends HandlerThread - we use composition instead.
private var coreHandlerThread: HandlerThread? = null
    private var coreThreadHandler: Handler? = null

    // RACE_CONDITION_FIX: Queue for operations that arrive before Core is initialized
    // When register_line is called right after init_core, the Core may not be ready yet.
    // We queue these operations and process them after Core initialization completes.
private val pendingCoreOperations = mutableListOf<(Core) -> Unit>()
    private val pendingOperationsLock = Object()

    // CALL_HISTORY_SYNC: Track active calls for history synchronization with WebView
    // Maps SIP Call-ID to call metadata (start time, type, etc.)
    // When call ends, we calculate duration and save to SecureStorage
private data class ActiveCallInfo(
        val id: String,              // Unique ID for this call record
        val callId: String,          // SIP Call-ID
        val number: String,          // Remote party number
        val startTime: Long,         // Unix timestamp (seconds) when call started
        val type: String,            // "incoming" or "outgoing"
        val lineName: String,        // Line display name
        val lineNumber: String,      // Line extension number
        val displayName: String,     // Caller/callee display name
        val wasConnected: Boolean = false  // True if call was answered (StreamsRunning reached)
    )
    private val activeCallsForHistory = mutableMapOf<String, ActiveCallInfo>()

    // PRESERVE_ORIGINAL_NUMBER: Temporary storage for original number during outgoing call
    // When makeCall() adds "0" prefix, we save the original here
    // It gets used when trackCallForHistory() is called for the new outgoing call
    private var pendingOriginalNumber: String? = null
    // Timestamp when pendingOriginalNumber was set, to avoid using stale values
    private var pendingOriginalNumberTimestamp: Long = 0

    // SMART_REGISTRATION: Track app state to decide when to register/unregister
    // The phone should be registered ONLY when it can actually receive calls:
    // - WebView is in foreground
    // - CallActivity is in foreground
    // - There's an active call
    // Otherwise, deregister to receive push notifications instead
private var isWebViewInForeground = false
    private var isCallActivityInForeground = false
    private var isScreenOn = true
    private var isPushInitiatedCall = false
    // PENDING_DECLINE: Track call IDs that the user rejected before the INVITE arrived
    // When the user presses Decline before Linphone receives the SIP INVITE,
    // we store the call ID here so we can reject it immediately when it arrives
    private val pendingDeclineCallIds = mutableSetOf<String>()
    // DUPLICATE_TELECOM_FIX: Track outgoing calls already reported to Telecom
    // Linphone SDK cycles OutgoingProgress → OutgoingInit → OutgoingProgress during SDP renegotiation
    // creating a NEW sipCallId AND a new Call Java wrapper (different identityHashCode).
    // We track by remote SIP address to detect the same logical call across re-INVITE cycles.
    // Map: remote SIP address → (timestamp, first sipCallId reported to Telecom)
    private val callsReportedToTelecom = ConcurrentHashMap<String, Pair<Long, String>>()
    // Timer removed - simplified logic: unregister only when app goes to background

    // ========================================================================
    // CACHE_CLEANUP: Removed all cache variables and StateObserver pattern
    // Now using broadcast pattern for all state updates:
    // - broadcastActiveCallInfo() for call info
    // - broadcastAudioState() for mute/speaker state
    // - broadcastVideoStateChanged() for video state
    //// ========================================================================

    /**
     * MINIMALIST_APPROACH: Android AudioDeviceCallback
     *
     * Following Linphone documentation - only call reloadSoundDevices() and let
     * Linphone/Android handle routing automatically.
     *
     * NO manual routing with AudioUtils.routeAudioToBluetooth() etc.
     * Let the system handle audio device switching.
     *
     */
    private val androidAudioDeviceCallback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out android.media.AudioDeviceInfo>?) {
            if (addedDevices.isNullOrEmpty()) return
Log.i(TAG, " [ANDROID] Audio devices ADDED (${addedDevices.size}):")

            // LINPHONE_ANDROID_ROUTING: Detect if any Bluetooth device was added
var atLeastOneNewDeviceIsBluetooth = false
            addedDevices.forEach { device ->
                Log.i(TAG, " + [${deviceTypeToString(device.type)}] ${device.productName}")

                when (device.type) {
                    android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                    android.media.AudioDeviceInfo.TYPE_BLE_HEADSET,
                    android.media.AudioDeviceInfo.TYPE_BLE_SPEAKER,
                    android.media.AudioDeviceInfo.TYPE_HEARING_AID -> {
                        atLeastOneNewDeviceIsBluetooth = true
                    }
                }
            }
// TELECOM_AUDIO_FIX: Disabled reloadSoundDevices() - it causes audio to reset to earpiece
            // Telecom Framework handles BT routing, Linphone reload interferes with it
// Handler(Looper.getMainLooper()).postDelayed({
            //     core?.reloadSoundDevices()
            //     Log.i(TAG, " reloadSoundDevices() called - Linphone device list updated")
            // }, 500)
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out android.media.AudioDeviceInfo>?) {
            if (removedDevices.isNullOrEmpty()) return
Log.i(TAG, " [ANDROID] Audio devices REMOVED (${removedDevices.size}):")
            removedDevices.forEach { device ->
                Log.i(TAG, " - [${deviceTypeToString(device.type)}] ${device.productName}")
            }
// BT_REMOVAL_FIX: When Bluetooth headphones are removed, route to earpiece
            // NOT to Watch (which is still connected as BT)
val btHeadphonesRemoved = removedDevices.any { device ->
                device.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                device.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                device.type == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET ||
                device.type == android.media.AudioDeviceInfo.TYPE_BLE_SPEAKER
            }

            // Let Telecom handle audio routing automatically when BT devices are removed
            if (btHeadphonesRemoved) {
                Log.i(TAG, " [BT_REMOVAL] Bluetooth audio device removed - Telecom will handle routing")
            }
        }

        private fun deviceTypeToString(type: Int): String {
            return when (type) {
                android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "Earpiece"
                android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "Speaker"
                android.media.AudioDeviceInfo.TYPE_BUILTIN_MIC -> "Microphone"
                android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "Bluetooth SCO"
                android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "Bluetooth A2DP"
                android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Wired Headset"
                android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> "Wired Headphones"
                android.media.AudioDeviceInfo.TYPE_USB_HEADSET -> "USB Headset"
                android.media.AudioDeviceInfo.TYPE_USB_DEVICE -> "USB Device"
                android.media.AudioDeviceInfo.TYPE_HEARING_AID -> "Hearing Aid"
                android.media.AudioDeviceInfo.TYPE_BLE_HEADSET -> "BLE Headset"
                android.media.AudioDeviceInfo.TYPE_BLE_SPEAKER -> "BLE Speaker"
                else -> "Unknown($type)"
            }
        }
    }

    private val coreListener = object : CoreListenerStub() {

        /**
         * MINIMALIST_APPROACH: Called when audio devices list changes
         *
         * Only log the available devices - NO manual routing!
         * Let Linphone/Android handle routing automatically.
         *
     */
        override fun onAudioDevicesListUpdated(core: Core) {
            Log.i(TAG, " [AUDIO] Audio devices list updated")

            // ANR_FIX: Defer extendedAudioDevices access to avoid AudioManager lock contention
            // The callback is called while AudioPortEventHandler holds a lock on AudioManager.
            // Calling core.extendedAudioDevices here causes a deadlock because it also needs
            // that lock. Using Handler.post() breaks the circular wait.
            coreThreadHandler?.post {
                try {
                    val devices = core.extendedAudioDevices
                    Log.i(TAG, " Extended audio devices (${devices.size}):")
                    devices.forEach { device ->
                        val caps = mutableListOf<String>()
                        if (device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityPlay)) caps.add("Play")
                        if (device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityRecord)) caps.add("Record")
                        Log.i(TAG, " - [${device.type}] ${device.deviceName} (${device.driverName}) caps=$caps")
                    }

                    // TELECOM_MASTER: Removed BT auto-routing. Telecom is the audio routing master.
                    // When BT connects, Telecom will decide if/when to route to BT and notify us
                    // via currentCallEndpoint.onEach{} in TelecomHelper, which then syncs Linphone.
} catch (e: Exception) {
                    Log.w(TAG, "️ [AUDIO] Error processing audio devices update: ${e.message}")
                }
            }
        }

        // LINPHONE_INTEGRATION: Callback per stato registrazione
        override fun onAccountRegistrationStateChanged(
            core: Core,
            account: Account,
            state: RegistrationState,
            message: String
        ) {
            Log.i(TAG, " Registration state: ${state.name} - $message")

            // DEADLOCK_FIX: Update cached registration state before any broadcasts
            updateCachedRegistrationState()

            // LINPHONE_INTEGRATION: Invia broadcast a MainActivity per evento Tauri
            sendRegistrationStateEvent(state, message, account)

            when (state) {
                RegistrationState.Ok -> {
                    Log.i(TAG, " SIP Registration successful")
                    // NOTIFICATION_SMART_REMOVAL: Check if all lines are now registered
                    notifyRegistrationCompleteIfNeeded()
                    // PENDING_CALL: Execute pending call if registration was triggered by makeCall
                    executePendingCallIfNeeded()
                }
                RegistrationState.Failed -> {
                    Log.e(TAG, " SIP Registration failed: $message")
                    // NOTIFICATION_SMART_REMOVAL: Check if all lines are now done (Ok or Failed)
                    notifyRegistrationCompleteIfNeeded()
                }
                RegistrationState.Progress -> {
                    Log.i(TAG, " SIP Registration in progress...")
                }
                RegistrationState.Cleared -> {
                    Log.i(TAG, " SIP Registration cleared")
                }
                else -> {
                    Log.d(TAG, "Registration state: ${state.name}")
                }
            }
        }

        // LINPHONE_INTEGRATION: Callback per chiamate incoming
        override fun onCallStateChanged(
            core: Core,
            call: Call,
            state: Call.State,
            message: String
        ) {
            Log.i(TAG, " Call state: ${state.name} - $message")

            // DEADLOCK_FIX: Update cached call state FIRST, before any broadcasts
            // This ensures hasActiveCalls()/getCallsCount() return correct values
            // when called from main thread in response to broadcasts
            updateCachedCallState(core)

            // BROADCAST_PATTERN: Send call info via broadcast on state change
            // CallActivity receives this and updates its UI
            broadcastActiveCallInfo()

            // LINPHONE_INTEGRATION: Invia broadcast a MainActivity per evento Tauri
            sendCallStateEvent(call, state, message)

            when (state) {
                Call.State.IncomingReceived -> {
                    Log.i(TAG, " Incoming call from: ${call.remoteAddress.asStringUriOnly()}")

                    // CALL_HISTORY_SYNC: Track incoming call for history
                    trackCallForHistory(call, "incoming")

                    // PENDING_DECLINE: Check if user already rejected this call before INVITE arrived
                    val incomingSipCallId = call.callLog.callId
                    if (incomingSipCallId != null && pendingDeclineCallIds.remove(incomingSipCallId)) {
                        Log.i(TAG, " [PENDING_DECLINE] User already rejected this call, sending 486 Busy")
                        call.decline(Reason.Busy)
                        return
                    }

                    handleIncomingCall(call)
                }
                Call.State.OutgoingInit, Call.State.OutgoingProgress -> {
                    Log.i(TAG, " Outgoing call initiated/in progress")

                    // CALL_HISTORY_FIX: Track outgoing call EARLY (before it rings)
                    // This ensures calls to non-existent numbers (404/480) are saved to history
                    // Previously only tracked at OutgoingRinging, which is never reached for failed calls
val sipCallId = call.callLog.callId
                    if (!activeCallsForHistory.containsKey(sipCallId)) {
                        trackCallForHistory(call, "outgoing")
                    }

                    // TELECOM_OUTGOING: Report outgoing call to Telecom Framework
                    // This enables Telecom audio flows and automatic audio device switching
                    // Without this, outgoing calls don't get Telecom integration!
                    // NOTE: Use OutgoingProgress instead of OutgoingInit because sipCallId
                    // may be null at OutgoingInit (Linphone SDK timing issue)
                    // DUPLICATE_TELECOM_FIX: Linphone SDK cycles OutgoingProgress → OutgoingInit → OutgoingProgress
                    // during SDP renegotiation creating BOTH a new sipCallId AND a new Call Java wrapper.
                    // Track by remote SIP address to detect the same logical call across re-INVITE cycles.
                    // A 3-second window prevents re-reporting the same call after SDP renegotiation.
                    val remoteSipAddress = call.remoteAddress.asStringUriOnly()
                    val now = System.currentTimeMillis()
                    val existingEntry = callsReportedToTelecom[remoteSipAddress]
                    val isDuplicate = existingEntry != null && (now - existingEntry.first) < 3000

                    if (state == Call.State.OutgoingProgress && sipCallId != null && !isDuplicate) {
                        callsReportedToTelecom[remoteSipAddress] = Pair(now, sipCallId)
                        Log.i(TAG, " [TELECOM] First OutgoingProgress for $remoteSipAddress, reporting to Telecom")
                        val remoteAddress = call.remoteAddress
                        val calleeName = remoteAddress.displayName ?: remoteAddress.username ?: "Unknown"
                        val calleeNumber = remoteAddress.username ?: "Unknown"
                        val callUUID = java.util.UUID.randomUUID().toString()

                        try {
                            TelecomHelper.reportOutgoingCall(
                                context = context,
                                callUUID = callUUID,
                                sipCallId = sipCallId,
                                calleeName = calleeName,
                                calleeId = calleeNumber
                            )
                            Log.i(TAG, " [TELECOM] Reported outgoing call to Telecom: $calleeName ($calleeNumber)")
                        } catch (e: Exception) {
                            Log.e(TAG, " [TELECOM] Failed to report outgoing call: ${e.message}", e)
                        }

                        // IMMEDIATE_UI_UPDATE: Broadcast CALL_OUTGOING immediately when call starts
                        // Previously sent at OutgoingRinging which caused 1+ second delay
                        // Now CallActivity receives update right away
                        try {
                            val outgoingIntent = android.content.Intent("it.duemilanet.visx.CALL_OUTGOING")
                            outgoingIntent.setPackage(context.packageName)
                            outgoingIntent.putExtra("caller_name", calleeName)
                            outgoingIntent.putExtra("caller_number", calleeNumber)
                            outgoingIntent.putExtra("call_id", sipCallId)
                            context.sendBroadcast(outgoingIntent)
                            Log.i(TAG, " Broadcast CALL_OUTGOING (early): $calleeName ($calleeNumber)")
                        } catch (e: Exception) {
                            Log.e(TAG, " Failed to broadcast CALL_OUTGOING: ${e.message}", e)
                        }
                    } else if (state == Call.State.OutgoingProgress && sipCallId != null && isDuplicate) {
                        // SDP renegotiation: sipCallId changed, update the Telecom mapping
                        val oldSipCallId = existingEntry!!.second
                        if (oldSipCallId != sipCallId) {
                            TelecomHelper.updateSipCallId(oldSipCallId, sipCallId)
                            callsReportedToTelecom[remoteSipAddress] = Pair(now, sipCallId)
                            Log.i(TAG, " [TELECOM] Updated sipCallId in Telecom: $oldSipCallId → $sipCallId")
                        } else {
                            Log.i(TAG, " [TELECOM] Skipping duplicate OutgoingProgress for $remoteSipAddress (already reported)")
                        }
                    }
                }
                Call.State.OutgoingRinging, Call.State.OutgoingEarlyMedia -> {
                    Log.i(TAG, " Outgoing call ringing/early media")

                    // SIPID_UPDATE: sipCallId may have changed since OutgoingProgress
                    val sipCallId = call.callLog.callId
                    try {
                        val remoteSipAddr = call.remoteAddress.asStringUriOnly()
                        val trackedEntry = callsReportedToTelecom[remoteSipAddr]
                        if (trackedEntry != null && sipCallId != null && trackedEntry.second != sipCallId) {
                            TelecomHelper.updateSipCallId(trackedEntry.second, sipCallId)
                            callsReportedToTelecom[remoteSipAddr] = Pair(trackedEntry.first, sipCallId)
                            Log.i(TAG, " [TELECOM] Updated sipCallId at Ringing: ${trackedEntry.second} → $sipCallId")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " [TELECOM] Failed to update sipCallId at Ringing: ${e.message}", e)
                    }

                    // CALL_HISTORY_SYNC: Track outgoing call for history (only on first ring)
                    // kept as fallback
                    if (!activeCallsForHistory.containsKey(sipCallId)) {
                        trackCallForHistory(call, "outgoing")
                    }

                    // MULTI_CALL_UI_FIX: Broadcast CALL_OUTGOING so CallActivity can update UI immediately
                    // When making a new call during an active call, CallActivity should show the new outgoing call
                    try {
                        val remoteAddress = call.remoteAddress
                        val outgoingName = remoteAddress.displayName ?: remoteAddress.username ?: "Unknown"
                        val outgoingNumber = remoteAddress.username ?: "Unknown"
                        val outgoingCallId = call.callLog.callId

                        val outgoingIntent = android.content.Intent("it.duemilanet.visx.CALL_OUTGOING")
                        outgoingIntent.setPackage(context.packageName)
                        outgoingIntent.putExtra("caller_name", outgoingName)
                        outgoingIntent.putExtra("caller_number", outgoingNumber)
                        outgoingIntent.putExtra("call_id", outgoingCallId)
                        context.sendBroadcast(outgoingIntent)
                        Log.i(TAG, " Broadcast CALL_OUTGOING: $outgoingName ($outgoingNumber)")
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to broadcast CALL_OUTGOING: ${e.message}", e)
                    }
                }
                Call.State.Connected -> {
                    Log.i(TAG, " Call connected")

                    // Stop vibration when call is answered
                    VibrationHelper.stopVibration()

                    // TELECOM_RESET: Reset earpiece broken flag for new call
                    // The flag is per-call: a Telecom failure in call N should not affect call N+1
                    if (telecomEarpieceBroken) {
                        Log.i(TAG, " [CONNECTED] Resetting telecomEarpieceBroken for new call")
                        telecomEarpieceBroken = false
                    }

                    // AUDIO_FIX_EARPIECE: Set audio device to Earpiece BEFORE Linphone opens streams
                    // Linphone opens AAudio streams between Connected and StreamsRunning states.
                    // If we don't set the device here, Linphone may try to open the wrong device
                    // (e.g., Speaker instead of Earpiece) and fail with MMAP error -19.
try {
                        core?.reloadSoundDevices()
                        val devices = core?.extendedAudioDevices ?: emptyArray()

                        // Find Earpiece for output
                        val earpiece = devices.firstOrNull { device ->
                            device.type == org.linphone.core.AudioDevice.Type.Earpiece &&
                            device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityPlay)
                        }

                        // Find Microphone for input
                        val microphone = devices.firstOrNull { device ->
                            device.type == org.linphone.core.AudioDevice.Type.Microphone &&
                            device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityRecord)
                        }

                        if (earpiece != null) {
                            call.outputAudioDevice = earpiece
                            Log.i(TAG, " [CONNECTED] Set output to Earpiece: ${earpiece.deviceName}")
                        } else {
                            Log.w(TAG, "️ [CONNECTED] Earpiece not found in devices")
                        }

                        if (microphone != null) {
                            call.inputAudioDevice = microphone
                            Log.i(TAG, " [CONNECTED] Set input to Microphone: ${microphone.deviceName}")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " [CONNECTED] Failed to set audio devices: ${e.message}", e)
                    }

                    // CRITICAL FIX: CallActivity is already launched by NotificationActionReceiver
                    // When user clicks Accept button, NotificationActionReceiver launches CallActivity FIRST
                    // Then accepts the call. So CallActivity is already open when we reach Connected state.
                    // We just need to notify CallActivity to update UI from "incoming" to "active"
Log.i(TAG, "️ [CONNECTED] CallActivity should already be open (launched by NotificationActionReceiver)")

                    // PROXIMITY_SENSOR: Don't update here - wait for StreamsRunning to avoid interfering with audio routing
}
                Call.State.StreamsRunning -> {
                    Log.i(TAG, " Call streams running - audio active")

                    // OUTGOING_CONTACT_NAME_FIX: For outgoing calls, update displayName from 200 OK Contact header
                    // The Contact header in 200 OK may contain the callee's display name from the server
                    // Also update CallActivity GUI and broadcast to WebView
call.callLog.callId?.let { sipCallIdForHistory ->
                        activeCallsForHistory[sipCallIdForHistory]?.let { info ->
                            // Always try to update name from server for outgoing calls
                            // Server name (P-Asserted-Identity) is more authoritative than local address book
                            if (info.type == "outgoing") {
                                // P-ASSERTED-IDENTITY: Try to get display name from P-Asserted-Identity or Remote-Party-ID headers
                                // These headers are set by the server in the 200 OK response
                                // Format: "Display Name" <sip:user@domain> or Name <sip:user@domain>
                                val remoteParams = call.remoteParams
                                val pAssertedIdentity = remoteParams?.getCustomHeader("P-Asserted-Identity")
                                val remotePartyId = remoteParams?.getCustomHeader("Remote-Party-ID")

                                Log.i(TAG, " [DEBUG] P-Asserted-Identity: $pAssertedIdentity")
                                Log.i(TAG, " [DEBUG] Remote-Party-ID: $remotePartyId")

                                // Parse display name from P-Asserted-Identity or Remote-Party-ID
                                var contactDisplayName: String? = null

                                val headerToParse = pAssertedIdentity ?: remotePartyId
                                if (!headerToParse.isNullOrEmpty()) {
                                    // First try: extract name in quotes "Name"
                                    val quoteMatch = Regex("\"([^\"]+)\"").find(headerToParse)
                                    if (quoteMatch != null) {
                                        contactDisplayName = quoteMatch.groupValues[1]
                                        Log.i(TAG, " [DEBUG] Extracted displayName from quotes: '$contactDisplayName'")
                                    } else {
                                        // Fallback: extract name before <sip:...> without quotes
                                        val angleBracketIndex = headerToParse.indexOf('<')
                                        if (angleBracketIndex > 0) {
                                            val namePart = headerToParse.substring(0, angleBracketIndex).trim()
                                            if (namePart.isNotEmpty()) {
                                                contactDisplayName = namePart
                                                Log.i(TAG, " [DEBUG] Extracted displayName before '<': '$contactDisplayName'")
                                            }
                                        }
                                    }
                                }

                                // Fallback to remoteContactAddress or remoteAddress
                                if (contactDisplayName.isNullOrEmpty()) {
                                    contactDisplayName = call.remoteContactAddress?.displayName
                                        ?: call.remoteAddress.displayName
                                    Log.i(TAG, " [DEBUG] Fallback displayName: '$contactDisplayName'")
                                }

                                if (!contactDisplayName.isNullOrEmpty() && contactDisplayName != info.number) {
                                    Log.i(TAG, " [HISTORY] Updated displayName from server: '$contactDisplayName' for ${info.number}")
                                    activeCallsForHistory[sipCallIdForHistory] = info.copy(
                                        wasConnected = true,
                                        displayName = contactDisplayName
                                    )

                                    // Update CallActivity GUI
                                    try {
                                        val updateIntent = android.content.Intent("it.duemilanet.visx.CALL_NAME_UPDATE")
                                        updateIntent.setPackage(context.packageName)
                                        updateIntent.putExtra("callId", sipCallIdForHistory)
                                        updateIntent.putExtra("displayName", contactDisplayName)
                                        updateIntent.putExtra("number", info.number)
                                        context.sendBroadcast(updateIntent)
                                        Log.i(TAG, " Sent CALL_NAME_UPDATE broadcast: $contactDisplayName")
                                    } catch (e: Exception) {
                                        Log.e(TAG, " Failed to send CALL_NAME_UPDATE: ${e.message}")
                                    }
                                } else {
                                    activeCallsForHistory[sipCallIdForHistory] = info.copy(wasConnected = true)
                                    Log.d(TAG, " [HISTORY] Call marked as connected (no name update needed): ${info.id}")
                                }
                            } else {
                                activeCallsForHistory[sipCallIdForHistory] = info.copy(wasConnected = true)
                                Log.d(TAG, " [HISTORY] Call marked as connected: ${info.id}")
                            }
                        }
                    }

                    // SIPID_UPDATE: Ensure Telecom mapping has the latest sipCallId
                    // Linphone SDK may have changed it during SDP renegotiation
                    try {
                        val currentSipCallId = call.callLog.callId
                        val remoteSipAddr = call.remoteAddress.asStringUriOnly()
                        val trackedEntry = callsReportedToTelecom[remoteSipAddr]
                        if (trackedEntry != null && currentSipCallId != null && trackedEntry.second != currentSipCallId) {
                            TelecomHelper.updateSipCallId(trackedEntry.second, currentSipCallId)
                            callsReportedToTelecom[remoteSipAddr] = Pair(trackedEntry.first, currentSipCallId)
                            Log.i(TAG, " [TELECOM] Updated sipCallId at StreamsRunning: ${trackedEntry.second} → $currentSipCallId")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " [TELECOM] Failed to update sipCallId: ${e.message}", e)
                    }

                    // CRITICAL FIX: Notify Telecom that call is now ACTIVE
                    // Without this, Telecom thinks call is still ringing!
                    try {
                        val sipCallId = call.callLog.callId
                        TelecomHelper.setCallActive(sipCallId)
                        Log.i(TAG, " Notified Telecom that call is active")
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to notify Telecom: ${e.message}", e)
                    }

                    // STREAMS_RUNNING_AUDIO_SYNC: Sync audio device IMMEDIATELY when streams start
                    // When a new call is created, Linphone uses default device (Earpiece).
                    // We must set the device DIRECTLY on this call NOW, not via delayed sync.

                  try {
                        val currentEndpoint = TelecomHelper.getCurrentAudioEndpoint()
                        if (currentEndpoint != null && currentEndpoint.type != TelecomHelper.AudioEndpointInfo.TYPE_EARPIECE) {
                            Log.i(TAG, " [STREAMS_RUNNING] Immediate sync to: ${currentEndpoint.name} (type=${currentEndpoint.type})")

                            // Reload devices so we see current state
                            core?.reloadSoundDevices()
                            val devices = core?.extendedAudioDevices ?: emptyArray()

                            // Map Telecom type to Linphone type
                            val targetType = when (currentEndpoint.type) {
                                TelecomHelper.AudioEndpointInfo.TYPE_BLUETOOTH -> org.linphone.core.AudioDevice.Type.Bluetooth
                                TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER -> org.linphone.core.AudioDevice.Type.Speaker
                                TelecomHelper.AudioEndpointInfo.TYPE_WIRED_HEADSET -> org.linphone.core.AudioDevice.Type.Headphones
                                else -> null
                            }

                            if (targetType != null) {
                                // Find and set output device
                                val outputDevice = devices.firstOrNull { device ->
                                    device.type == targetType &&
                                    device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityPlay)
                                }
                                if (outputDevice != null) {
                                    Log.i(TAG, " [STREAMS_RUNNING] Setting output to: ${outputDevice.deviceName}")
                                    call.outputAudioDevice = outputDevice
                                }

                                // Find and set input device (BT uses same device, others use mic)
                                val inputDevice = if (targetType == org.linphone.core.AudioDevice.Type.Bluetooth) {
                                    devices.firstOrNull { device ->
                                        device.type == targetType &&
                                        device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityRecord)
                                    }
                                } else {
                                    devices.firstOrNull { device ->
                                        device.type == org.linphone.core.AudioDevice.Type.Microphone &&
                                        device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityRecord)
                                    }
                                }
                                if (inputDevice != null) {
                                    Log.i(TAG, " [STREAMS_RUNNING] Setting input to: ${inputDevice.deviceName}")
                                    call.inputAudioDevice = inputDevice
                                }

                                if (outputDevice != null) {
                                    Log.i(TAG, " [STREAMS_RUNNING] Audio synced to: ${currentEndpoint.name}")
                                } else {
                                    Log.w(TAG, "️ [STREAMS_RUNNING] Output device not found, scheduling delayed sync")
                                    syncAudioWithTelecom(currentEndpoint.type, currentEndpoint.name)
                                }
                            }
                        } else {
                            Log.d(TAG, " [STREAMS_RUNNING] Endpoint is Earpiece or null, using defaults")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " [STREAMS_RUNNING] Failed to sync audio: ${e.message}", e)
                    }

                    // ONGOING_CALL_NOTIFICATION: Update notification to "Chiamata in corso" with Hangup button
                    // This replaces the incoming call notification with an ongoing call notification
                    // Notification stays visible during entire call (standard VoIP behavior)
                    // User can tap to reopen CallActivity or tap Hangup to end call
                    try {
                        val sipCallId = call.callLog.callId
                        val remoteAddress = call.remoteAddress
                        var callerName = remoteAddress.displayName ?: remoteAddress.username ?: "Unknown"
                        val callerNumber = remoteAddress.username ?: "Unknown"

                        // CONTACT_LOOKUP: If displayName starts with "+", try device contacts
                        if (callerName.startsWith("+")) {
                            val deviceContactName = DeviceContactsHelper.lookupContactName(context, callerName)
                            if (deviceContactName != null) {
                                callerName = deviceContactName
                            }
                        }

                        val avatarUrl = extractAvatarUrlFromCallInfo(call)

                        // Send Intent to VoIPRegistrationService to update notification
                        // Service will call startForeground() with ongoing notification
                        val serviceIntent = android.content.Intent(context, VoIPRegistrationService::class.java).apply {
                            action = "UPDATE_TO_ONGOING_CALL"
                            putExtra("call_id", sipCallId)
                            putExtra("call_uuid", null as String?)  // We don't have UUID here
                            putExtra("caller_name", callerName)
                            putExtra("caller_number", callerNumber)
                            if (avatarUrl != null) {
                                putExtra("avatar_url", avatarUrl)
                            }
                        }

                        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                            context.startForegroundService(serviceIntent)
                        } else {
                            context.startService(serviceIntent)
                        }
                        Log.i(TAG, " Sent UPDATE_TO_ONGOING_CALL request to VoIPRegistrationService")
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to update notification: ${e.message}", e)
                    }

                    // PROXIMITY_SENSOR: Configure call listener to monitor audio device changes (like Linphone)
                    configureCallListener(call)

                    // MULTI_CALL_UI_FIX: Broadcast CALL_CONNECTED so CallActivity can update UI
                    // When a new call connects, CallActivity should show the new call's data
                    try {
                        val remoteAddress = call.remoteAddress
                        val connectedName = remoteAddress.displayName ?: remoteAddress.username ?: "Unknown"
                        val connectedNumber = remoteAddress.username ?: "Unknown"
                        val connectedCallId = call.callLog.callId
                        val connectedAvatarUrl = extractAvatarUrlFromCallInfo(call)

                        val connectIntent = android.content.Intent("it.duemilanet.visx.CALL_CONNECTED")
                        connectIntent.setPackage(context.packageName)
                        connectIntent.putExtra("caller_name", connectedName)
                        connectIntent.putExtra("caller_number", connectedNumber)
                        connectIntent.putExtra("call_id", connectedCallId)
                        if (connectedAvatarUrl != null) {
                            connectIntent.putExtra("avatar_url", connectedAvatarUrl)
                        }
                        context.sendBroadcast(connectIntent)
                        Log.i(TAG, " Broadcast CALL_CONNECTED: $connectedName ($connectedNumber)")
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to broadcast CALL_CONNECTED: ${e.message}", e)
                    }

                    // VIDEO_CALL: Broadcast video state when streams start
                    // This notifies CallActivity to check if video is enabled
                    broadcastVideoStateChanged()
                }
                Call.State.Pausing -> {
                    Log.i(TAG, " Call pausing (going on hold)")
                }
                Call.State.Paused -> {
                    Log.i(TAG, " Call paused (on hold)")
                    // Notify Telecom that this call is now INACTIVE
                    // Without this, Telecom thinks call is still active:
                    // - Android Auto shows wrong state
                    // - Volume keys control wrong stream
                    // - Second outgoing call triggers "already in progress" warning
                    try {
                        val pausedSipCallId = call.callLog.callId
                        TelecomHelper.setCallInactive(pausedSipCallId)
                        Log.i(TAG, " [TELECOM] Notified Telecom: call INACTIVE (on hold)")
                    } catch (e: Exception) {
                        Log.e(TAG, " [TELECOM] Failed to set call inactive: ${e.message}", e)
                    }
                }
                Call.State.PausedByRemote -> {
                    Log.i(TAG, " Call paused by remote party")
                    try {
                        val pausedSipCallId = call.callLog.callId
                        TelecomHelper.setCallInactive(pausedSipCallId)
                        Log.i(TAG, " [TELECOM] Notified Telecom: call INACTIVE (paused by remote)")
                    } catch (e: Exception) {
                        Log.e(TAG, " [TELECOM] Failed to set call inactive: ${e.message}", e)
                    }
                }
                Call.State.Resuming -> {
                    Log.i(TAG, " Call resuming from hold")
                    // setCallActive will be called when StreamsRunning is reached after resume
                }
                Call.State.Updating -> {
                    // VIDEO_CALL: Call is being updated (possibly adding/removing video)
                    // PROXIMITY_FIX: Broadcast video state after delay so currentParams is updated
                    // Added delayed broadcast + proximity update
                    Log.i(TAG, " [VIDEO] Call updating - checking for video changes")

                    // DEADLOCK_FIX: Delay broadcast on main thread, but proximity on Core thread
                    // updateProximitySensor accesses Core properties - must run on Core thread
                    android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                        broadcastVideoStateChanged()
                    }, 300)
                    // DEADLOCK_FIX: Run updateProximitySensor on Core thread to avoid deadlock
                    // Previous code caused ANR: main thread holding CallImpl lock waiting for CoreImpl
                    android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                        postOnCoreThread { _ ->
                            updateProximitySensor(call)
                        }
                    }, 300)
                }
                Call.State.UpdatedByRemote -> {
                    // VIDEO_CALL: Remote party updated call params (possibly added video)
                    // We need to accept the update and notify UI
Log.i(TAG, " [VIDEO] Call updated by remote - checking for video")

                    val remoteParams = call.remoteParams
                    val remoteVideoEnabled = remoteParams?.isVideoEnabled ?: false
                    Log.i(TAG, " [VIDEO] Remote video enabled: $remoteVideoEnabled")

                    if (remoteVideoEnabled) {
                        // Check if we are currently sending video
                        val currentParams = call.currentParams
                        val currentlyWeSendVideo = currentParams?.videoDirection == org.linphone.core.MediaDirection.SendOnly ||
                            currentParams?.videoDirection == org.linphone.core.MediaDirection.SendRecv

                        Log.i(TAG, " [VIDEO] Currently sending video: $currentlyWeSendVideo (direction=${currentParams?.videoDirection})")

                        val callParams = core.createCallParams(call)
                        if (callParams != null) {
                            callParams.isVideoEnabled = true
                            // If we're already sending video, use SendRecv to keep sending
                            // Otherwise, use RecvOnly (only receive remote video)
                            callParams.videoDirection = if (currentlyWeSendVideo) {
                                org.linphone.core.MediaDirection.SendRecv
                            } else {
                                org.linphone.core.MediaDirection.RecvOnly
                            }
                            call.acceptUpdate(callParams)
                            Log.i(TAG, " [VIDEO] Accepted remote video request with ${callParams.videoDirection}")

                            // Notify UI after a short delay to let the update process
                            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                                broadcastVideoStateChanged()
                            }, 500)
                        } else {
                            // Accept update with default params
                            call.acceptUpdate(null)
                            Log.w(TAG, " [VIDEO] Accepted update with default params")
                        }
                    } else {
                        // Accept update (no video change)
                        call.acceptUpdate(null)
                    }
                }
                Call.State.End -> {
                    Log.i(TAG, " Call ended")

                    // Stop vibration if call was rejected or ended before answering
                    VibrationHelper.stopVibration()

                    // WATCH_FIX: Notify Telecom that call has ended
                    // Without this, Samsung Watch continues showing call as active!
try {
                        val sipCallId = call.callLog.callId
                        TelecomHelper.setCallDisconnected(sipCallId, android.telecom.DisconnectCause.LOCAL)
                        Log.i(TAG, " Notified Telecom that call ended")
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to notify Telecom of call end: ${e.message}", e)
                    }

                    // AVATAR_CACHE: Remove avatar URL from cache when call ends
                    try {
                        val cacheKey = call.remoteAddress.asStringUriOnly()
                        avatarUrlCache.remove(cacheKey)
                        Log.d(TAG, " Removed avatar cache for $cacheKey")
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to clean avatar cache: ${e.message}")
                    }

                    // CALL_ERROR_DETAILS: Check if call ended with an error (e.g. busy, declined)
                    // The call may end with End state but still have error info
                    val errorInfo = call.errorInfo
                    val errorCode = errorInfo?.protocolCode ?: 0
                    val errorReason = errorInfo?.reason?.name ?: "Unknown"
                    val errorPhrase = errorInfo?.phrase ?: ""
                    Log.i(TAG, " Call end details - Code: $errorCode, Reason: $errorReason, Phrase: $errorPhrase")

                    // CALL_HISTORY_SYNC: Save call to SecureStorage for WebView sync
                    saveCallToHistory(call, errorCode)

                    // SIP_ERROR_FIX: Only treat SIP error codes (4xx, 5xx, 6xx) as errors
                    // Values < 400 are not SIP errors (e.g., 16 could be internal Reason enum value)
                    // Normal call termination (BYE) should not show as error
                    if (errorCode >= 400) {
                        // LOCALIZATION: Use LocalizedStrings for error messages
                        val userMessage = when (errorCode) {
                            486 -> LocalizedStrings.get(context, LocalizedStrings.USER_BUSY)
                            480 -> LocalizedStrings.get(context, LocalizedStrings.USER_UNAVAILABLE)
                            487 -> LocalizedStrings.get(context, LocalizedStrings.CALL_CANCELLED)
                            603 -> LocalizedStrings.get(context, LocalizedStrings.CALL_REJECTED)
                            404 -> LocalizedStrings.get(context, LocalizedStrings.NUMBER_NOT_FOUND)
                            408 -> LocalizedStrings.get(context, LocalizedStrings.TIMEOUT_NO_ANSWER)
                            503 -> LocalizedStrings.get(context, LocalizedStrings.SERVICE_UNAVAILABLE)
                            401, 407 -> LocalizedStrings.get(context, LocalizedStrings.AUTH_ERROR)
                            403 -> LocalizedStrings.get(context, LocalizedStrings.CALL_NOT_AUTHORIZED)
                            488 -> LocalizedStrings.get(context, LocalizedStrings.CODEC_NOT_COMPATIBLE)
                            else -> if (errorPhrase.isNotEmpty()) "${LocalizedStrings.get(context, LocalizedStrings.ERROR_PREFIX)} ($errorCode): $errorPhrase" else "${LocalizedStrings.get(context, LocalizedStrings.ERROR_PREFIX)} ($errorCode)"
                        }
                        Log.i(TAG, " Broadcasting call error from End state: $userMessage")
                        notifyCallError(userMessage, errorCode, errorReason)
                    }

                    // PROXIMITY_SENSOR: Remove call listener and disable proximity sensor (like Linphone)
                    removeCallListener()
                    enableProximitySensor(false)

                    // CONFERENCE_FIX: Check if there are still other calls or a conference active
                    // Don't close CallActivity if we still have calls or a conference
                    // CALL_END_FIX: Filter out the current call (which is ending) from the count
                    val otherCalls = core?.calls?.filter { otherCall ->
                        otherCall != call &&
                        otherCall.state != Call.State.End &&
                        otherCall.state != Call.State.Released &&
                        otherCall.state != Call.State.Error
                    } ?: emptyList()
                    val remainingCalls = otherCalls.size
                    // Check if any remaining call is in a conference (core.conference doesn't exist)
                    val hasConference = otherCalls.any { it.conference != null }
                    val callInConference = call.conference != null

                    Log.i(TAG, " Remaining calls (filtered): $remainingCalls, Has conference: $hasConference, Call was in conference: $callInConference")

                    // CALL_END_REASON: Calculate reason why call ended for UI display
                    // SIP_ERROR_FIX: Only show error for SIP error codes (>= 400)
                    // LOCALIZATION: Use LocalizedStrings for all messages
                    val endReason = when {
                        errorCode == 486 -> LocalizedStrings.get(context, LocalizedStrings.USER_BUSY)
                        errorCode == 480 -> LocalizedStrings.get(context, LocalizedStrings.USER_UNAVAILABLE)
                        errorCode == 487 -> LocalizedStrings.get(context, LocalizedStrings.CALL_CANCELLED)
                        errorCode == 603 -> LocalizedStrings.get(context, LocalizedStrings.CALL_REJECTED)
                        errorCode == 404 -> LocalizedStrings.get(context, LocalizedStrings.NUMBER_NOT_FOUND)
                        errorCode == 408 -> LocalizedStrings.get(context, LocalizedStrings.TIMEOUT_NO_ANSWER)
                        errorCode == 503 -> LocalizedStrings.get(context, LocalizedStrings.SERVICE_UNAVAILABLE)
                        errorCode in listOf(401, 407) -> LocalizedStrings.get(context, LocalizedStrings.AUTH_ERROR)
                        errorCode == 403 -> LocalizedStrings.get(context, LocalizedStrings.CALL_NOT_AUTHORIZED)
                        errorCode == 488 -> LocalizedStrings.get(context, LocalizedStrings.CODEC_NOT_COMPATIBLE)
                        errorCode >= 400 -> if (errorPhrase.isNotEmpty()) "${LocalizedStrings.get(context, LocalizedStrings.ERROR_PREFIX)}: $errorPhrase" else "${LocalizedStrings.get(context, LocalizedStrings.ERROR_PREFIX)} ($errorCode)"
                        else -> LocalizedStrings.get(context, LocalizedStrings.CALL_ENDED)
                    }

                    // CALL_ENDED_BROADCAST: Always broadcast call ended so CallActivity can refresh
                    // This allows CallActivity to show the remaining call when one ends
                    // Added end_reason for UI display
                    // SECOND_CALL_BANNER: Added callId so CallActivity can hide banner if needed
                    try {
                        val endedCallId = call.callLog.callId ?: ""
                        val endedIntent = android.content.Intent("it.duemilanet.visx.CALL_ENDED")
                        endedIntent.setPackage(context.packageName)
                        endedIntent.putExtra("remaining_calls", remainingCalls)
                        endedIntent.putExtra("has_conference", hasConference)
                        endedIntent.putExtra("end_reason", endReason)
                        endedIntent.putExtra("error_code", errorCode)
                        endedIntent.putExtra("callId", endedCallId)

                        context.sendBroadcast(endedIntent)
                        Log.i(TAG, " Broadcast CALL_ENDED: callId=$endedCallId, remaining=$remainingCalls, hasConference=$hasConference, reason=$endReason")
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to broadcast CALL_ENDED: ${e.message}", e)
                    }

                    if (remainingCalls == 0 && !hasConference) {
                        // VIDEO_CACHE_CLEANUP: Broadcast video state reset when all calls end
                        // This ensures CallActivity gets notified of video being off
Log.i(TAG, " [VIDEO] Broadcasting video reset (all calls ended)")
                        broadcastVideoStateChanged()

                        // AUDIO_FIX: Ripristina AudioManager a modalità normale
try {
                            audioManager.mode = AudioManager.MODE_NORMAL
                            Log.i(TAG, " AudioManager mode restored to MODE_NORMAL")
                        } catch (e: Exception) {
                            Log.e(TAG, " Failed to restore audio mode: ${e.message}", e)
                        }

                        // ANDROID_VIS_APP: Cancel call notification
                        // AUDIO_FIX: Now using NOTIFICATION_ID (1002) for all foreground notifications
                        // Cancel both IDs to handle any edge cases
try {
                            val notificationManager = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                            notificationManager.cancel(VoIPRegistrationService.NOTIFICATION_ID)
                            notificationManager.cancel(VoIPRegistrationService.INCOMING_CALL_NOTIFICATION_ID)
                            Log.i(TAG, " Call notifications cancelled (IDs: 1002, 2001)")
                        } catch (e: Exception) {
                            Log.w(TAG, "️ Could not cancel notification: ${e.message}")
                        }

                        // CALL_ACTIVITY_AUTO_CLOSE: Notify listeners that call ended
                        // Notification happens only here in End state (not in Released)
// Pass endReason and errorCode to CallActivity
                        Log.i(TAG, " Notifying listeners to close CallActivity with reason: $endReason")
                        notifyCallEnded(endReason, errorCode)

                        // PUSH_CALL_UNREGISTER: If this was a push-initiated call and no more calls,
                        // unregister immediately to go back to push notification mode
                        // MOVED FROM Released TO End: Android may kill process before Released state
                        // Without unregister, server thinks app is still online and sends INVITE instead of push
if (isPushInitiatedCall) {
                            Log.i(TAG, " [SMART_REG] Push call ended in End state, no more calls - unregistering to receive push")
                            isPushInitiatedCall = false
                            unregisterAll()
                        } else {
                            // Non-push call (user opened app): stay registered, deregister on screen off
                            Log.i(TAG, " [SMART_REG] Call ended, staying registered (deregister on screen off or app close)")
                        }
                    } else {
                        Log.i(TAG, " Keeping CallActivity open: still have $remainingCalls call(s) or conference active")
                    }
                }
                Call.State.Released -> {
                    Log.i(TAG, " Call released")

                    // DUPLICATE_TELECOM_FIX: Cleanup tracked call address
                    val releasedAddress = call.remoteAddress.asStringUriOnly()
                    callsReportedToTelecom.remove(releasedAddress)

                    // NOTE: SMART_REGISTRATION unregister logic moved to Call.State.End
                    // Android may kill process before Released state arrives
// PROXIMITY_SENSOR: Remove call listener and disable proximity sensor (like Linphone)
removeCallListener()
                    enableProximitySensor(false)

                    // AUDIO_FIX: Ripristina AudioManager a modalità normale (se non già fatto)
try {
                        if (audioManager.mode != AudioManager.MODE_NORMAL) {
                            audioManager.mode = AudioManager.MODE_NORMAL
                            Log.i(TAG, " AudioManager mode restored to MODE_NORMAL (on Released)")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to restore audio mode: ${e.message}", e)
                    }

                    // ANDROID_VIS_APP: Cancel call notification (if not already cancelled)
                    // AUDIO_FIX: Now using NOTIFICATION_ID (1002) for all foreground notifications
                    // Cancel both IDs to handle any edge cases
try {
                        val notificationManager = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                        notificationManager.cancel(VoIPRegistrationService.NOTIFICATION_ID)
                        notificationManager.cancel(VoIPRegistrationService.INCOMING_CALL_NOTIFICATION_ID)
                        Log.i(TAG, " Call notifications cancelled (IDs: 1002, 2001)")
                    } catch (e: Exception) {
                        Log.w(TAG, "️ Could not cancel notification: ${e.message}")
                    }

                    // CALL_ACTIVITY_AUTO_CLOSE: Notification now happens only in End state
                    // Released is just for cleanup (stop service, etc.)
val remainingCallsForNotify = core?.callsNb ?: 0
                    val hasConferenceForNotify = core?.calls?.any { it.conference != null } ?: false
                    if (remainingCallsForNotify == 0 && !hasConferenceForNotify) {
                        // ANDROID_VIS_APP: Stop VoIPRegistrationService when call is fully released
                        // Only stop when all calls are released
try {
                            val serviceIntent = android.content.Intent(context, VoIPRegistrationService::class.java)
                            context.stopService(serviceIntent)
                            Log.i(TAG, " VoIPRegistrationService stopped (all calls released)")
                        } catch (e: Exception) {
                            Log.w(TAG, "️ Could not stop VoIPRegistrationService: ${e.message}")
                        }
                    } else {
                        Log.i(TAG, " Not closing CallActivity: still have $remainingCallsForNotify call(s) or conference active")
                    }
                }
                Call.State.Error -> {
                    Log.e(TAG, " Call error: $message")

                    // Stop vibration on call error
                    VibrationHelper.stopVibration()

                    // CALL_ERROR_DETAILS: Extract detailed error information from Linphone
val errorInfo = call.errorInfo
                    val errorCode = errorInfo?.protocolCode ?: 0
                    val errorReason = errorInfo?.reason?.name ?: "Unknown"
                    val errorPhrase = errorInfo?.phrase ?: message ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN_ERROR)

                    Log.e(TAG, " Call error details - Code: $errorCode, Reason: $errorReason, Phrase: $errorPhrase")

                    // Create user-friendly error message based on SIP code
                    // SIP_ERROR_FIX: Only show SIP error codes (>= 400) as numbered errors
                    // Values < 400 (like 16) are not SIP errors
                    // LOCALIZATION: Use LocalizedStrings for all messages
val userMessage = when (errorCode) {
                        486 -> LocalizedStrings.get(context, LocalizedStrings.USER_BUSY)
                        480 -> LocalizedStrings.get(context, LocalizedStrings.USER_UNAVAILABLE)
                        487 -> LocalizedStrings.get(context, LocalizedStrings.CALL_CANCELLED)
                        603 -> LocalizedStrings.get(context, LocalizedStrings.CALL_REJECTED)
                        404 -> LocalizedStrings.get(context, LocalizedStrings.NUMBER_NOT_FOUND)
                        408 -> LocalizedStrings.get(context, LocalizedStrings.TIMEOUT_NO_ANSWER)
                        503 -> LocalizedStrings.get(context, LocalizedStrings.SERVICE_UNAVAILABLE)
                        401, 407 -> LocalizedStrings.get(context, LocalizedStrings.AUTH_ERROR)
                        403 -> LocalizedStrings.get(context, LocalizedStrings.CALL_NOT_AUTHORIZED)
                        488 -> LocalizedStrings.get(context, LocalizedStrings.CODEC_NOT_COMPATIBLE)
                        0 -> errorPhrase
                        in 400..699 -> "${LocalizedStrings.get(context, LocalizedStrings.ERROR_PREFIX)} ($errorCode): $errorPhrase" else -> if (errorPhrase.isNotEmpty()) errorPhrase else LocalizedStrings.get(context, LocalizedStrings.CALL_ENDED)
                    }

                    // Send broadcast with error details
                    notifyCallError(userMessage, errorCode, errorReason)

                    // Notify Telecom that call has ended due to error
                    // Without this, Android Auto / smartwatch show a ghost call
                    try {
                        val errorSipCallId = call.callLog.callId
                        TelecomHelper.setCallDisconnected(errorSipCallId, android.telecom.DisconnectCause.ERROR)
                        Log.i(TAG, " [TELECOM] Notified Telecom: call disconnected (Error state)")
                    } catch (e: Exception) {
                        Log.e(TAG, " [TELECOM] Failed to notify disconnect on Error: ${e.message}", e)
                    }

                    // Cleanup duplicate tracking
                    try {
                        val errorAddress = call.remoteAddress.asStringUriOnly()
                        callsReportedToTelecom.remove(errorAddress)
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to cleanup callsReportedToTelecom: ${e.message}", e)
                    }

                    // AUDIO_FIX: Ripristina AudioManager a modalità normale anche in caso di errore
try {
                        if (audioManager.mode != AudioManager.MODE_NORMAL) {
                            audioManager.mode = AudioManager.MODE_NORMAL
                            Log.i(TAG, " AudioManager mode restored to MODE_NORMAL (on Error)")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " Failed to restore audio mode: ${e.message}", e)
                    }

                    // CALL_ACTIVITY_AUTO_CLOSE: Notify listeners that call ended
                    // MULTI_CALL_FIX: Only notify if no other calls remain
// Pass error message and code
                    val remainingCallsOnError = core?.callsNb ?: 0
                    val hasConferenceOnError = core?.calls?.any { it.conference != null } ?: false
                    if (remainingCallsOnError == 0 && !hasConferenceOnError) {
                        Log.i(TAG, " Notifying listeners to close CallActivity with error: $userMessage")
                        notifyCallEnded(userMessage, errorCode)

                        // ANDROID_VIS_APP: Stop VoIPRegistrationService on call error
                        // Only stop when all calls have ended
try {
                            val serviceIntent = android.content.Intent(context, VoIPRegistrationService::class.java)
                            context.stopService(serviceIntent)
                            Log.i(TAG, " VoIPRegistrationService stopped (call error, no other calls)")
                        } catch (e: Exception) {
                            Log.w(TAG, "️ Could not stop VoIPRegistrationService: ${e.message}")
                        }
                    } else {
                        Log.i(TAG, " Not closing CallActivity on error: still have $remainingCallsOnError call(s) or conference active")
                    }
                }
                else -> {
                    Log.d(TAG, "Call state: ${state.name}")
                }
            }
        }
    }

    /**
     * ANDROID_VIS_APP: Copy file from assets to filesystem (like Linphone)
     * Required because Linphone SDK can only load config files from filesystem, not from assets
     */
    private fun copyAssetToFilesystem(assetFilename: String, outputFilename: String): String {
        val outputPath = context.filesDir.absolutePath + "/$outputFilename"
        val outputFile = java.io.File(outputPath)

        try {
            // Always overwrite to ensure latest config is used
            context.assets.open(assetFilename).use { inputStream ->
                java.io.FileOutputStream(outputFile).use { outputStream ->
                    inputStream.copyTo(outputStream)
                }
            }
            Log.i(TAG, " Copied asset '$assetFilename' to '$outputPath'")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to copy asset '$assetFilename': ${e.message}", e)
        }

        return outputPath
    }

    /**
     * LINPHONE_INTEGRATION: Inizializza Linphone Core
     *
     * CORE_THREAD_PATTERN: Like Linphone Android, we create a dedicated HandlerThread
     * for all Linphone operations. The Core is created and runs on this thread.
     * This prevents ANR when accessing Core from main thread.
     *
     * Configura:
     * - Dedicated HandlerThread for Core
     * - Factory e Core (on Core thread)
     * - Trasporti (TCP, UDP, TLS)
     * - Audio codecs
     * - Listeners
     *
     */
    fun initialize() {
        if (core != null) {
            Log.w(TAG, "️ Linphone already initialized")
            return
        }

        Log.i(TAG, " Initializing Linphone SDK with dedicated Core thread...")

        // CORE_THREAD_PATTERN: Create dedicated HandlerThread like Linphone Android's CoreContext
        // All Linphone operations will run on this thread
        coreHandlerThread = HandlerThread("LinphoneCoreThread").apply {
            start()
            coreThreadHandler = Handler(looper)
            Log.i(TAG, " [CORE_THREAD] HandlerThread started: ${this.name}")
        }

        // Post Core initialization to the dedicated thread
        coreThreadHandler?.post {
            try {
                initializeCoreOnThread()
            } catch (e: Exception) {
                Log.e(TAG, " Failed to initialize Linphone on Core thread: ${e.message}", e)
                core = null
            }
        }
    }

    /**
     * CORE_THREAD_PATTERN: Initialize Core on the dedicated thread
     *
     * This runs on LinphoneCoreThread, not main thread.
     * All Core operations (create, configure, start) happen here.
     */
    private fun initializeCoreOnThread() {
        Log.i(TAG, " [CORE_THREAD] Initializing Core on thread: ${Thread.currentThread().name}")

        val factory = Factory.instance()

        // LINPHONE_INTEGRATION: Abilita logging Linphone SDK (DEBUG)
        factory.enableLogCollection(LogCollectionState.Enabled)
        // SIP_DEBUG: Trace level to see full SIP messages (200 OK, etc.)
        factory.loggingService.setLogLevel(LogLevel.Trace)

        // LOGCAT_OUTPUT: Add listener to output native SDK logs to Android logcat
        // enableLogCollection() writes to file, this listener outputs to logcat
        factory.loggingService.addListener(object : org.linphone.core.LoggingServiceListener {
            override fun onLogMessageWritten(
                loggingService: org.linphone.core.LoggingService,
                domain: String,
                level: LogLevel,
                message: String
            ) {
                val tag = "LinphoneSDK"
                val formattedMsg = "[$domain] $message"
                when (level) {
                    LogLevel.Debug -> Log.d(tag, formattedMsg)
                    LogLevel.Trace -> Log.v(tag, formattedMsg)
                    LogLevel.Message -> Log.i(tag, formattedMsg)
                    LogLevel.Warning -> Log.w(tag, formattedMsg)
                    LogLevel.Error -> Log.e(tag, formattedMsg)
                    LogLevel.Fatal -> Log.e(tag, "FATAL: $formattedMsg")
                }
            }
        })
        Log.i(TAG, " Linphone SDK logging enabled (LogLevel.Debug) with logcat output")

        // ANDROID_VIS_APP: Copy linphonerc_factory from assets (like Linphone)
        // This file contains all SDK configuration including audio settings
        val factoryConfigPath = copyAssetToFilesystem("linphonerc_factory", "linphonerc_factory")
        Log.i(TAG, " Factory config copied to: $factoryConfigPath")

        // LINPHONE_OFFICIAL_FIX: Register Android AudioDeviceCallback to detect Bluetooth/Headset
        // Register on Core thread handler (like Linphone Android does)
        audioManager.registerAudioDeviceCallback(androidAudioDeviceCallback, coreThreadHandler)
        Log.i(TAG, " Android AudioDeviceCallback registered on Core thread")

        // LINPHONE_INTEGRATION: Crea Core con factory config
        // Pass factoryConfigPath to load audio and other settings from file
        core = factory.createCore(null, factoryConfigPath, context)

        core?.let { linphoneCore ->

            // USER_AGENT: Set custom User-Agent for SIP messages (like iOS)
            val appVersion = try {
                context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "unknown"
            } catch (e: Exception) {
                "unknown"
            }
            linphoneCore.setUserAgent("VISx-Android", appVersion)
            Log.i(TAG, " User-Agent set: VISx-Android/$appVersion")

            // LINPHONE_INTEGRATION: Aggiungi listener per eventi
            linphoneCore.addListener(coreListener)

            // LINPHONE_INTEGRATION: Abilita push notifications
            linphoneCore.setPushNotificationEnabled(true)
            Log.i(TAG, " Push notifications enabled on Core")

            // CORE_THREAD_PATTERN: Enable auto iterate - Core will call iterate() automatically
            // This is what Linphone Android does in CoreContext
            linphoneCore.isAutoIterateEnabled = true
            Log.i(TAG, " Auto iterate enabled on Core")

            // LINPHONE_SETTINGS: Apply all configuration from SecureStorage
            // This reads the JSON settings saved by Angular and applies them to Core
            // Must be called BEFORE start() so settings are active when Core starts
            applyLinphoneSettings(linphoneCore)

            // LINPHONE_INTEGRATION: Configura audio
            // Note: Most settings are now in linphonerc_factory or applied via applyLinphoneSettings
            linphoneCore.setUseFiles(false)
            Log.i(TAG, " Audio configured")

            // SRTP_CORE_FIX: Set SRTP crypto suites at Core level (no GCM)
            // This is required because linphonerc_factory setting may not be applied correctly.
            // rtpengine kernel module doesn't support GCM ciphers, causing audio to fail.
            // Format: comma-separated cipher names as string
            val srtpSuitesString = "AES_CM_128_HMAC_SHA1_80,AES_256_CM_HMAC_SHA1_80,AES_CM_128_HMAC_SHA1_32,AES_256_CM_HMAC_SHA1_32"
            linphoneCore.setSrtpCryptoSuites(srtpSuitesString)
            Log.i(TAG, " [SRTP] Core SRTP suites set (no GCM): $srtpSuitesString")

            // LINPHONE_INTEGRATION: Avvia core
            linphoneCore.start()

            // NATIVE_RINGING_FIX: Use Android MediaPlayer for ringtone instead of Linphone internal player
            linphoneCore.isNativeRingingEnabled = true
            Log.i(TAG, " Native ringing enabled (using Android device ringtone)")

            Log.i(TAG, " [CORE_THREAD] Linphone SDK initialized successfully on ${Thread.currentThread().name}")
            Log.i(TAG, " Linphone version: ${linphoneCore.version}")

            // RACE_CONDITION_FIX: Process any operations that were queued while Core was initializing
            // This handles the case where register_line is called right after init_core
processPendingOperations(linphoneCore)
        } ?: throw Exception("Failed to create Linphone Core")

        // PROXIMITY_SENSOR: Initialize proximity sensor WakeLock (like Linphone)
        // This can run on any thread
        Handler(Looper.getMainLooper()).post {
            initializeProximitySensor()
        }
    }

    /**
     * Process all queued operations after Core is initialized.
     *
     * When register_line is called immediately after init_core, the operations
     * are queued because Core is not ready yet. This method processes them.
     *
     * @param linphoneCore The initialized Core instance
     */
    private fun processPendingOperations(linphoneCore: Core) {
        val operations: List<(Core) -> Unit>
        synchronized(pendingOperationsLock) {
            if (pendingCoreOperations.isEmpty()) {
                Log.i(TAG, " [CORE_THREAD] No pending operations to process")
                return
            }
            operations = pendingCoreOperations.toList()
            pendingCoreOperations.clear()
        }

        Log.i(TAG, " [CORE_THREAD] Processing ${operations.size} pending operations...")
        operations.forEachIndexed { index, operation ->
            try {
                Log.i(TAG, " [CORE_THREAD] Executing pending operation ${index + 1}/${operations.size}")
                operation.invoke(linphoneCore)
            } catch (e: Exception) {
                Log.e(TAG, " [CORE_THREAD] Error executing pending operation ${index + 1}: ${e.message}", e)
            }
        }
        Log.i(TAG, " [CORE_THREAD] All pending operations processed")
    }

    // ========================================================================
    // LINPHONE_SETTINGS: Apply all Linphone SDK configuration from SecureStorage
    //
    // This method reads the JSON settings saved by Angular via
    // window.AndroidSecureStorage.saveLinphoneSettings() and applies them to Core.
    //
    // Only IPv6, echo cancellation, and codecs are configurable from Angular.
    // All other settings come from linphonerc_factory.
    // ========================================================================

    /**
     * Apply settings from SecureStorage to Core.
     * Only IPv6, echo cancellation, and codecs are configurable from Angular.
     * All other settings come from linphonerc_factory.
     */
    private fun applyLinphoneSettings(linphoneCore: Core) {
        try {
            val settingsJson = secureStorage.getLinphoneSettings()
            if (settingsJson.isNullOrEmpty()) {
                Log.i(TAG, " [SETTINGS] No LinphoneSettings found, using linphonerc_factory defaults")
                return
            }

            Log.i(TAG, " [SETTINGS] Applying LinphoneSettings from SecureStorage...")
            val settings = org.json.JSONObject(settingsJson)

            // ═══════════════════════════════════════════════════════════════
            // IPv6 (only network setting from Angular)
            // ═══════════════════════════════════════════════════════════════
            settings.optJSONObject("network")?.let { network ->
                linphoneCore.isIpv6Enabled = network.optBoolean("ipv6Enabled", true)
                Log.i(TAG, " [SETTINGS] IPv6=${linphoneCore.isIpv6Enabled}")
            }

            // ═══════════════════════════════════════════════════════════════
            // ECHO CANCELLATION
            // ═══════════════════════════════════════════════════════════════
            settings.optJSONObject("audio")?.let { audio ->
                linphoneCore.isEchoCancellationEnabled = audio.optBoolean("echoCancellation", true)
                Log.i(TAG, " [SETTINGS] Echo cancellation=${linphoneCore.isEchoCancellationEnabled}")
            }

            // ═══════════════════════════════════════════════════════════════
            // CODECS (audio and video)
            // IMPORTANT: Only modify codecs if array is NOT empty!
            // Empty array would disable ALL codecs causing silence.
            // ═══════════════════════════════════════════════════════════════
            settings.optJSONObject("codecs")?.let { codecs ->
                // Audio codecs - only process if array has entries
                codecs.optJSONArray("audio")?.let { audioCodecs ->
                    if (audioCodecs.length() > 0) {
                        // Build ordered list of PayloadTypes based on config order
                        val orderedPayloadTypes = mutableListOf<org.linphone.core.PayloadType>()
                        val allPayloadTypes = linphoneCore.audioPayloadTypes.toList()

                        // First, add codecs in the order specified in config
                        for (i in 0 until audioCodecs.length()) {
                            val codecConfig = audioCodecs.optJSONObject(i) ?: continue
                            val mime = codecConfig.optString("mime", "")
                            val enabled = codecConfig.optBoolean("enabled", false)

                            allPayloadTypes
                                .filter { it.mimeType.equals(mime, ignoreCase = true) }
                                .forEach { pt ->
                                    pt.enable(enabled)
                                    orderedPayloadTypes.add(pt)
                                    Log.d(TAG, " [SETTINGS] Audio codec ${pt.mimeType}: enabled=$enabled, priority=${orderedPayloadTypes.size}")
                                }
                        }

                        // Add any remaining codecs not in config (disabled, at the end)
                        allPayloadTypes.forEach { pt ->
                            if (!orderedPayloadTypes.any { it.mimeType == pt.mimeType && it.clockRate == pt.clockRate }) {
                                pt.enable(false)
                                orderedPayloadTypes.add(pt)
                            }
                        }

                        // Set the ordered list to establish priority (use explicit setter method)
                        linphoneCore.setAudioPayloadTypes(orderedPayloadTypes.toTypedArray())
                        Log.i(TAG, " [SETTINGS] Audio codecs configured with priority order")
                    } else {
                        Log.i(TAG, " [SETTINGS] Audio codecs array empty, using linphonerc_factory defaults")
                    }
                }

                // Video codecs - only process if array has entries
                codecs.optJSONArray("video")?.let { videoCodecs ->
                    if (videoCodecs.length() > 0) {
                        linphoneCore.videoPayloadTypes.forEach { it.enable(false) }

                        for (i in 0 until videoCodecs.length()) {
                            val codecConfig = videoCodecs.optJSONObject(i) ?: continue
                            val mime = codecConfig.optString("mime", "")
                            val enabled = codecConfig.optBoolean("enabled", false)

                            linphoneCore.videoPayloadTypes
                                .filter { it.mimeType.equals(mime, ignoreCase = true) }
                                .forEach { it.enable(enabled) }
                        }
                        Log.i(TAG, " [SETTINGS] Video codecs configured from SecureStorage")
                    } else {
                        Log.i(TAG, " [SETTINGS] Video codecs array empty, using linphonerc_factory defaults")
                    }
                }
            }

            Log.i(TAG, " [SETTINGS] LinphoneSettings applied (IPv6 + echo cancellation + codecs)")

        } catch (e: Exception) {
            Log.e(TAG, " [SETTINGS] Failed to apply LinphoneSettings: ${e.message}", e)
        }
    }

    // DEADLOCK_FIX: Cached registration state updated from CoreThread (onRegistrationStateChanged).
    // Avoids accessing core.accountList from service/main thread in busy-wait loops.
    @Volatile
    private var cachedHasRegisteredAccounts: Boolean = false
    @Volatile
    private var cachedAllLinesRegistered: Boolean = false

    /**
     * AUTO_RECOVERY_FIX: Check if there are any registered SIP accounts
     *
     * DEADLOCK_FIX: Returns cached value updated on CoreThread. Previously accessed
     * core.accountList directly, risking deadlock in VoIPRegistrationService busy-wait loop.
     */
    fun hasRegisteredAccounts(): Boolean {
        return cachedHasRegisteredAccounts
    }

    /**
     * NOTIFICATION_SMART_REMOVAL: Check if all configured lines are registered
     *
     * DEADLOCK_FIX: Returns cached value updated on CoreThread.
     */
    fun areAllLinesRegistered(): Boolean {
        return cachedAllLinesRegistered
    }

    /**
     * DEADLOCK_FIX: Update cached registration state from CoreThread.
     * Called from onRegistrationStateChanged callback.
     */
    private fun updateCachedRegistrationState() {
        try {
            val linphoneCore = core ?: return
            val accounts = linphoneCore.accountList
            cachedHasRegisteredAccounts = accounts.any { it.state == RegistrationState.Ok }
            cachedAllLinesRegistered = accounts.isNotEmpty() && accounts.all {
                it.state == RegistrationState.Ok || it.state == RegistrationState.Failed
            }
        } catch (e: Exception) {
            Log.e(TAG, " [updateCachedRegistrationState] Error: ${e.message}")
        }
    }

    /**
     * NOTIFICATION_SMART_REMOVAL: Notify VoIPRegistrationService when all lines are registered
     * Called from onRegistrationStateChanged when state is Ok or Failed
     */
    private fun notifyRegistrationCompleteIfNeeded() {
        if (areAllLinesRegistered()) {
            Log.i(TAG, " All lines registration complete - notifying VoIPRegistrationService")
            try {
                // Get service instance and notify
                val serviceIntent = android.content.Intent(context, VoIPRegistrationService::class.java)
                serviceIntent.action = "it.duemilanet.visx.ACTION_REGISTRATION_COMPLETE"
                context.startService(serviceIntent)
            } catch (e: Exception) {
                Log.w(TAG, "️ Failed to notify VoIPRegistrationService: ${e.message}")
            }
        }
    }

    /**
     * ANDROID_VIS_APP: Registra account da SecureStorage con server override
     *
     * Chiamato da VoIPRegistrationService quando arriva una push notification.
     * Legge le credenziali da SecureStorage e registra tutti gli account,
     * sovrascrivendo il server con quello ricevuto dalla push notification.
     *
     * @param server URL del server dalla push notification (es: "wss://k2.centralinoincloud.it:443")
     */
    fun registerAllFromStorage(context: android.content.Context, serverOverride: String? = null) {
        // CALL_PROTECTION: Don't clear/re-register accounts during active call
        // This would interrupt the SIP connection and lose call state events
        // DEADLOCK_FIX: Use cached value instead of core.callsNb to avoid lock contention
        val callsCount = cachedCallsCount
        if (callsCount > 0) {
            Log.i(TAG, " SKIPPING re-registration - $callsCount active call(s)")
            return
        }

        Log.i(TAG, " Registering all lines from SecureStorage...")
        if (serverOverride != null) {
            Log.i(TAG, " Server override from push: $serverOverride")
        } else {
            Log.i(TAG, " Fresh registration (will clear existing accounts)")
        }

        try {
            // 1. Leggi credenziali da SecureStorage (using cached instance - ANR_FIX)
            val credentialsJson = secureStorage.getCredentials()

            if (credentialsJson.isNullOrEmpty()) {
                Log.w(TAG, "️ No credentials found in SecureStorage")
                return
            }

            Log.i(TAG, " Credentials loaded from SecureStorage")

            // FCM_TOKEN_FIX: Read FCM token from SharedPreferences
            val sharedFcmToken = context.getSharedPreferences("app_prefs", android.content.Context.MODE_PRIVATE)
                .getString("fcm_token", null)
            if (sharedFcmToken.isNullOrEmpty()) {
                Log.w(TAG, "️ FCM Token not found in SharedPreferences - push notifications won't work!")
            } else {
                Log.i(TAG, " FCM Token loaded from SharedPreferences: ${sharedFcmToken.take(20)}...")
            }

            // 2. Parse JSON
            val json = org.json.JSONObject(credentialsJson)
            val phonesArray = json.optJSONArray("phones")

            if (phonesArray == null || phonesArray.length() == 0) {
                Log.w(TAG, "️ No phones found in credentials")
                return
            }

            Log.i(TAG, " Found ${phonesArray.length()} phone(s) to register")

            // CLEAN_ACCOUNTS_FIX: Two different behaviors based on serverOverride
if (serverOverride != null) {
                // PUSH MODE: Just update server on existing accounts
                Log.i(TAG, " [PUSH MODE] Updating server to $serverOverride on existing accounts")
                updateServerOnAllAccounts(context, serverOverride)
                return
            }

            // FRESH MODE: Prepare account data on main thread, then execute ALL on core thread
            // This fixes the race condition where clear and create were interleaved
Log.i(TAG, "️ [FRESH MODE] Preparing fresh registration...")

            // Prepare all phone data on main thread
            data class PhoneData(
                val username: String,
                val password: String,
                val domain: String,
                val server: String,
                val fcmToken: String,
                val lineNumber: String,
                val lineName: String,
                val lineDigits: Int,
                val registerExpires: Int
            )

            val phonesToCreate = mutableListOf<PhoneData>()

            for (i in 0 until phonesArray.length()) {
                val phone = phonesArray.getJSONObject(i)
                val username = phone.optString("username", "")
                val password = phone.optString("password", "")
                val domain = phone.optString("domain", "centralinoincloud.it")
                val fcmToken = sharedFcmToken ?: phone.optString("fcmToken", "")

                val proto = phone.optString("proto", "sip:")
                val transport = phone.optString("transport", "tcp")
                val sipPort = phone.optString("sipPort", "5060")
                val sipServer = phone.optString("sipServer", "")

                val phoneLineDigits = phone.optInt("lineDigits", 2)
                val phoneLineNumber = phone.optString("lineNumber", "")
                val phoneLineName = phone.optString("lineName", "")
                val phoneRegisterExpires = phone.optInt("registerExpires", 3600)

                if (username.isEmpty() || password.isEmpty() || sipServer.isEmpty()) {
                    Log.w(TAG, "️ Skipping phone #${i + 1}: missing required fields")
                    continue
                }

                val composedServerUrl = if (transport.isNotEmpty()) { "$proto$sipServer:$sipPort;transport=$transport" } else { "$proto$sipServer:$sipPort" }

                phonesToCreate.add(PhoneData(
                    username = username,
                    password = password,
                    domain = domain,
                    server = composedServerUrl,
                    fcmToken = fcmToken,
                    lineNumber = phoneLineNumber,
                    lineName = phoneLineName,
                    lineDigits = phoneLineDigits,
                    registerExpires = phoneRegisterExpires
                ))

                Log.i(TAG, " Prepared phone #${i + 1}: $username@$domain -> $composedServerUrl")
            }

            // Now execute EVERYTHING on core thread in one atomic operation
            postOnCoreThread { linphoneCore ->
                try {
                    // Step 1: Clear ALL existing accounts
                    val existingAccounts = linphoneCore.accountList.toList()
                    Log.i(TAG, "️ Clearing ${existingAccounts.size} existing account(s)...")
                    existingAccounts.forEach { account ->
                        val identity = account.params?.identityAddress?.asStringUriOnly() ?: "unknown"
                        Log.i(TAG, " Removing: $identity")
                        linphoneCore.removeAccount(account)
                    }
                    linphoneCore.clearAllAuthInfo()
                    Log.i(TAG, " All accounts cleared")

                    // Step 2: Create ALL new accounts
                    val factory = Factory.instance()
                    phonesToCreate.forEachIndexed { index, phoneData ->
                        Log.i(TAG, " Creating account ${index + 1}/${phonesToCreate.size}: ${phoneData.username}@${phoneData.domain}")

                        // Update instance variables
                        if (phoneData.lineDigits > 0) lineDigits = phoneData.lineDigits
                        if (phoneData.lineNumber.isNotEmpty()) {
                            currentLineNumber = phoneData.lineNumber
                            currentLineName = if (phoneData.lineName.isNotEmpty()) phoneData.lineName else "Linea ${phoneData.lineNumber}" }
                        if (phoneData.registerExpires > 0) registerExpires = phoneData.registerExpires

                        // Create identity
                        val identity = factory.createAddress("sip:${phoneData.username}@${phoneData.domain}")
                        if (identity == null) {
                            Log.e(TAG, " Failed to create identity")
                            return@forEachIndexed
                        }

                        // Create server address
                        val serverAddr = factory.createAddress(phoneData.server)
                        if (serverAddr == null) {
                            Log.e(TAG, " Failed to create server address")
                            return@forEachIndexed
                        }

                        // Create auth info
                        val authInfo = factory.createAuthInfo(
                            phoneData.username, null, phoneData.password, null, phoneData.domain, phoneData.domain
                        )
                        linphoneCore.addAuthInfo(authInfo)

                        // Create account params
                        val accountParams = linphoneCore.createAccountParams()
                        accountParams.identityAddress = identity
                        accountParams.serverAddress = serverAddr
                        accountParams.setRegisterEnabled(true)
                        accountParams.expires = phoneData.registerExpires

                        // Push notifications - use core.pushNotificationConfig instead of accountParams
                        // The push config is already set up by AndroidPlatformHelper/FirebaseMessaging
                        // We just need to enable push on the account
                        // DEBUG: Temporarily disabled to test if push causes Bad Request
if (phoneData.fcmToken.isNotEmpty()) {
                            // Get push config from core (set by AndroidPlatformHelper)
                            val corePushConfig = linphoneCore.pushNotificationConfig
                            if (corePushConfig != null) {
                                Log.i(TAG, " Core push config: provider=${corePushConfig.provider}, prid=${corePushConfig.prid?.take(20)}...")
                                accountParams.pushNotificationAllowed = true
                                accountParams.remotePushNotificationAllowed = true
                            } else {
                                Log.w(TAG, " ️ Core push config is null, push notifications won't work")
                                accountParams.pushNotificationAllowed = false
                                accountParams.remotePushNotificationAllowed = false
                            }
                        } else {
                            accountParams.pushNotificationAllowed = false
                            accountParams.remotePushNotificationAllowed = false
                        }

                        // Create and add account
                        val account = linphoneCore.createAccount(accountParams)
                        linphoneCore.addAccount(account)

                        if (linphoneCore.defaultAccount == null) {
                            linphoneCore.defaultAccount = account
                        }
                        currentAccount = account

                        sendRegistrationStateEvent(RegistrationState.Progress, "Registering...", account)
                        Log.i(TAG, " Account created")
                    }

                    Log.i(TAG, " All ${phonesToCreate.size} accounts created")

                } catch (e: Exception) {
                    Log.e(TAG, " Failed in core thread: ${e.message}", e)
                }
            }

            Log.i(TAG, " Fresh registration queued on core thread")

        } catch (e: Exception) {
            Log.e(TAG, " Failed to register from storage: ${e.message}", e)
        }
    }

    /**
     * PUSH_SERVER_FIX: Update server address on all existing accounts
     * Called when a push notification specifies a different server
     */
    private fun updateServerOnAllAccounts(context: android.content.Context, serverHostname: String) {
        // PUSH_FRESH_REGISTRATION_FIX: Pre-read credentials and FCM token on calling thread (may be Main thread)
        // This avoids ANR from reading SecureStorage on Core thread
val credentialsJson = secureStorage.getCredentials()
        val fcmToken = context.getSharedPreferences("app_prefs", android.content.Context.MODE_PRIVATE)
            .getString("fcm_token", null)

        postOnCoreThread { linphoneCore ->
            try {
                val accounts = linphoneCore.accountList
                if (accounts.isEmpty()) {
                    Log.w(TAG, "️ No existing accounts to update, creating fresh accounts with push server")
                    // PUSH_FRESH_REGISTRATION_FIX: When no accounts exist, create them fresh
                    // This happens when push arrives but Core was restarted and lost accounts
                    // We create accounts using credentials from SecureStorage + serverHostname from push
createFreshAccountsWithServer(linphoneCore, serverHostname, credentialsJson, fcmToken)
                    return@postOnCoreThread
                }

                Log.i(TAG, " Updating server to $serverHostname on ${accounts.size} account(s)")

                // Use pre-read credentials to get proto/port/transport for composing server URL
                val json = org.json.JSONObject(credentialsJson ?: "{}")
                val phonesArray = json.optJSONArray("phones")

                // Default values if can't read from credentials
                var proto = "sip:"
                var sipPort = "6061"
                var transport = "tls"
                if (phonesArray != null && phonesArray.length() > 0) {
                    val firstPhone = phonesArray.getJSONObject(0)
                    proto = firstPhone.optString("proto", "sip:")
                    sipPort = firstPhone.optString("sipPort", "6061")
                    transport = firstPhone.optString("transport", "tls")
                }

                val newServerUrl = if (transport.isNotEmpty()) { "$proto$serverHostname:$sipPort;transport=$transport" } else { "$proto$serverHostname:$sipPort" }

                Log.i(TAG, " New server URL: $newServerUrl")

                val factory = Factory.instance()
                val newServerAddr = factory.createAddress(newServerUrl)

                if (newServerAddr == null) {
                    Log.e(TAG, " Failed to create server address: $newServerUrl")
                    return@postOnCoreThread
                }

                accounts.forEach { account ->
                    val identity = account.params?.identityAddress?.asStringUriOnly() ?: "unknown"
                    val currentServer = account.params?.serverAddress?.asStringUriOnly() ?: ""
                    Log.i(TAG, " Account: $identity")
                    Log.i(TAG, " Current server: $currentServer")
                    Log.i(TAG, " New server: ${newServerAddr.asStringUriOnly()}")

                    val params = account.params?.clone()
                    if (params != null) {
                        params.serverAddress = newServerAddr
                        params.setRegisterEnabled(true)
                        account.params = params
                        Log.i(TAG, " Server updated, registration triggered")
                        sendRegistrationStateEvent(RegistrationState.Progress, "Re-registering on $serverHostname...", account)
                    }
                }

                Log.i(TAG, " All accounts updated with new server")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to update server: ${e.message}", e)
            }
        }
    }

    /**
     * PUSH_FRESH_REGISTRATION_FIX: Create fresh accounts when push arrives but no accounts exist
     * This uses credentials passed as parameter but overrides the server with the one from push
     * Called from updateServerOnAllAccounts when accounts.isEmpty()
     * */
    private fun createFreshAccountsWithServer(linphoneCore: Core, serverHostname: String, credentialsJson: String?, sharedFcmToken: String?) {
        try {
            Log.i(TAG, " [createFreshAccountsWithServer] Creating accounts with server: $serverHostname")

            if (credentialsJson.isNullOrEmpty()) {
                Log.e(TAG, " No credentials provided, cannot create accounts")
                return
            }

            val json = org.json.JSONObject(credentialsJson)
            val phonesArray = json.optJSONArray("phones")

            if (phonesArray == null || phonesArray.length() == 0) {
                Log.e(TAG, " No phones in credentials, cannot create accounts")
                return
            }

            val factory = Factory.instance()

            for (i in 0 until phonesArray.length()) {
                val phone = phonesArray.getJSONObject(i)
                val username = phone.optString("username", "")
                val password = phone.optString("password", "")
                val domain = phone.optString("domain", "centralinoincloud.it")
                val fcmToken = sharedFcmToken ?: phone.optString("fcmToken", "")

                val proto = phone.optString("proto", "sip:")
                val transport = phone.optString("transport", "tls")
                val sipPort = phone.optString("sipPort", "6061")

                val phoneLineDigits = phone.optInt("lineDigits", 2)
                val phoneLineNumber = phone.optString("lineNumber", "")
                val phoneLineName = phone.optString("lineName", "")
                val phoneRegisterExpires = phone.optInt("registerExpires", 3600)

                if (username.isEmpty() || password.isEmpty()) {
                    Log.w(TAG, "️ Skipping phone #${i + 1}: missing username or password")
                    continue
                }

                // Compose server URL using push hostname instead of stored server
                val composedServerUrl = if (transport.isNotEmpty()) { "$proto$serverHostname:$sipPort;transport=$transport" } else { "$proto$serverHostname:$sipPort" }

                Log.i(TAG, " Creating account ${i + 1}: $username@$domain -> $composedServerUrl")

                // Update instance variables
                if (phoneLineDigits > 0) lineDigits = phoneLineDigits
                if (phoneLineNumber.isNotEmpty()) {
                    currentLineNumber = phoneLineNumber
                    currentLineName = if (phoneLineName.isNotEmpty()) phoneLineName else "Linea $phoneLineNumber" }
                if (phoneRegisterExpires > 0) registerExpires = phoneRegisterExpires

                // Create identity
                val identity = factory.createAddress("sip:$username@$domain")
                if (identity == null) {
                    Log.e(TAG, " Failed to create identity for $username@$domain")
                    continue
                }

                // Create server address
                val serverAddr = factory.createAddress(composedServerUrl)
                if (serverAddr == null) {
                    Log.e(TAG, " Failed to create server address: $composedServerUrl")
                    continue
                }

                // Create auth info
                val authInfo = factory.createAuthInfo(
                    username, null, password, null, domain, domain
                )
                linphoneCore.addAuthInfo(authInfo)

                // Create account params
                val accountParams = linphoneCore.createAccountParams()
                accountParams.identityAddress = identity
                accountParams.serverAddress = serverAddr
                accountParams.setRegisterEnabled(true)
                accountParams.expires = phoneRegisterExpires

                // Push notification settings
                if (fcmToken.isNotEmpty()) {
                    accountParams.pushNotificationAllowed = true
                    accountParams.remotePushNotificationAllowed = true
                    accountParams.pushNotificationConfig?.provider = "fcm"
                    accountParams.pushNotificationConfig?.param = fcmToken
                    Log.i(TAG, " Push enabled with FCM token")
                }

                // Create and add account
                val account = linphoneCore.createAccount(accountParams)
                linphoneCore.addAccount(account)

                // Set as default if first account
                if (i == 0) {
                    linphoneCore.defaultAccount = account
                    Log.i(TAG, " Set as default account")
                }

                Log.i(TAG, " Account created, registration will start automatically")
                sendRegistrationStateEvent(RegistrationState.Progress, "Registering on $serverHostname...", account)
            }

            Log.i(TAG, " Fresh accounts created with push server: $serverHostname")

        } catch (e: Exception) {
            Log.e(TAG, " Failed to create fresh accounts: ${e.message}", e)
        }
    }

    /**
     * LINPHONE_INTEGRATION: Ri-registra tutti gli account esistenti
     *
     * Riabilita la registrazione su tutti gli account che erano stati deregistrati.
     * Linphone invia automaticamente REGISTER al server per ogni account.
     * Questo è MOLTO più veloce di ricreare gli account da zero.
     *
     * Usare questo metodo quando:
     * - Arriva una push notification e l'app deve registrarsi velocemente
     * - L'app torna in foreground dopo essere andata in background
     */
    fun reRegisterAll() {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
postOnCoreThread { linphoneCore ->
            try {
                val accounts = linphoneCore.accountList
                if (accounts.isEmpty()) {
                    Log.w(TAG, "️ No accounts to re-register")
                    return@postOnCoreThread
                }

                Log.i(TAG, " Re-registering all accounts...")

                accounts.forEach { account ->
                    try {
                        // Check if the account is already registered
                        val currentState = account.state
                        if (currentState == RegistrationState.Ok) {
                            Log.i(TAG, " Already registered: ${account.params?.identityAddress?.asStringUriOnly()}")
                            return@forEach
                        }

                        // MUST clone params before modifying - original is const!
                        val originalParams = account.params
                        if (originalParams == null) {
                            Log.w(TAG, " ️ Account params is null, skipping")
                            return@forEach
                        }

                        val clonedParams = originalParams.clone()
                        clonedParams.setRegisterEnabled(true)
                        account.params = clonedParams

                        Log.i(TAG, " Re-registering: ${originalParams.identityAddress?.asStringUriOnly()}")
                    } catch (e: Exception) {
                        Log.e(TAG, " Error re-registering account: ${e.message}")
                    }
                }

                // Set the first account as default if no default exists
                if (linphoneCore.defaultAccount == null && accounts.isNotEmpty()) {
                    linphoneCore.defaultAccount = accounts[0]
                    currentAccount = accounts[0]
                }

                Log.i(TAG, " All accounts re-registration triggered (${accounts.size} accounts)")

            } catch (e: Exception) {
                Log.e(TAG, " Failed to re-register accounts: ${e.message}", e)
            }
        }
    }

    // ============================================================================
    // SMART_REGISTRATION: Methods to manage SIP registration based on app state
    // The phone should be registered ONLY when it can respond to calls:
    // - WebView is in foreground
    // - CallActivity is in foreground
    // - There's an active call
    // Otherwise, deregister so push notifications work
// ============================================================================

    /**
     * Called when MainActivity (WebView) comes to foreground
     * Solo tracciamento stato - nessuna azione di registrazione
     * Le registrazioni sono gestite solo da: screen on/off, call end
     */
    fun onWebViewResumed() {
        Log.i(TAG, " [SMART_REG] WebView resumed (foreground)")
        isWebViewInForeground = true
        // NO checkAndUpdateRegistration() qui - evita race conditions durante transizioni UI
    }

    /**
     * Called when MainActivity (WebView) goes to background
     * Solo tracciamento stato - nessuna azione di registrazione
     */
    fun onWebViewPaused() {
        Log.i(TAG, " [SMART_REG] WebView paused (background)")
        isWebViewInForeground = false

        // NO checkAndUpdateRegistration() qui - evita race conditions durante transizioni UI
        // La deregistrazione avviene quando:
        // - Screen si spegne (onScreenOff)
        // - Chiamata termina e user non torna all'app (startPostCallUnregisterTimer)
    }

    /**
     * Called when CallActivity comes to foreground
     */
    fun onCallActivityResumed() {
        Log.i(TAG, " [SMART_REG] CallActivity resumed (foreground)")
        isCallActivityInForeground = true
    }

    /**
     * Called when CallActivity goes to background
     */
    fun onCallActivityPaused() {
        Log.i(TAG, " [SMART_REG] CallActivity paused (background)")
        isCallActivityInForeground = false

        // Don't unregister here - wait for call to end
    }

    /**
     * Called when screen turns off
     * Questo è un trigger sicuro per deregistrazione (non durante transizione UI)
     *
     * BROADCAST_PATTERN: Uses postOnCoreThread to check active calls safely.
     */
    fun onScreenOff() {
        Log.i(TAG, " [SMART_REG] Screen OFF")
        isScreenOn = false

        // BROADCAST_PATTERN: Check active calls via postOnCoreThread
        postOnCoreThread { linphoneCore ->
            val hasActiveCalls = linphoneCore.calls.isNotEmpty()
            if (!hasActiveCalls) {
                Log.i(TAG, " [SMART_REG] No active calls, unregistering...")
                unregisterAll()
            } else {
                Log.i(TAG, " [SMART_REG] Active call in progress, staying registered")
            }
        }
    }

    /**
     * Called when screen turns on
     * Questo è un trigger sicuro per registrazione (non durante transizione UI)
     */
    fun onScreenOn() {
        Log.i(TAG, "️ [SMART_REG] Screen ON / App to foreground")
        isScreenOn = true

        // PUSH_CALL_FOREGROUND_FIX: When user brings app to foreground, reset push flag
        // This prevents the race condition where:
        // 1. App comes to foreground -> starts registering
        // 2. Call ends almost simultaneously -> deregisters because isPushInitiatedCall is true
        // Now that user is actively using the app, stay registered like a normal session
if (isPushInitiatedCall) {
            Log.i(TAG, " [SMART_REG] User brought app to foreground - resetting push flag, will stay registered")
            isPushInitiatedCall = false
        }

        // ACTIVITY_COUNT_FIX: Always register when app comes to foreground
        // This is called from VISxApplication.onActivityResumed when wasInBackground is true
        // At this point isWebViewInForeground may not be set yet, so we just register
        Log.i(TAG, " [SMART_REG] Registering...")
        registerAll()
    }

    /**
     * Mark the current/next incoming call as push-initiated
     * Called when handling a push notification for incoming call
     */
    fun markNextCallAsPushInitiated() {
        Log.i(TAG, " [SMART_REG] Next call marked as push-initiated")
        isPushInitiatedCall = true
    }

    /**
     * LINPHONE_INTEGRATION: Registra tutti gli account
     *
     * Abilita la registrazione su tutti gli account esistenti.
     * Se gli account sono già registrati, non fa nulla.
     */
    fun registerAll() {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
postOnCoreThread { linphoneCore ->
            try {
                val accounts = linphoneCore.accountList
                if (accounts.isEmpty()) {
                    Log.w(TAG, "️ No accounts to register")
                    return@postOnCoreThread
                }

                var registeredCount = 0
                accounts.forEach { account ->
                    try {
                        val currentState = account.state
                        if (currentState != RegistrationState.Ok && currentState != RegistrationState.Progress) {
                            // SAFE_CLONE: Get params with null check
                            val originalParams = account.params
                            if (originalParams == null) {
                                Log.w(TAG, " ️ Account params is null, skipping")
                                return@forEach
                            }

                            // Clone params to get a mutable copy
                            val params = originalParams.clone()
                            params.setRegisterEnabled(true)
                            account.params = params
                            registeredCount++
                            Log.i(TAG, " Registering: ${originalParams.identityAddress?.asStringUriOnly()}")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " Error registering account: ${e.message}")
                    }
                }

                if (registeredCount > 0) {
                    Log.i(TAG, " Registered $registeredCount account(s)")
                } else {
                    Log.i(TAG, "️ All accounts already registered")
                }

            } catch (e: Exception) {
                Log.e(TAG, " Failed to register accounts: ${e.message}", e)
            }
        }
    }

    /**
     * LINPHONE_INTEGRATION: Deregistra tutti gli account
     *
     * Invia REGISTER con Expires=0 al server SIP per deregistrare tutti gli account.
     * NON rimuove gli account dal core, li lascia in stato "unregistered".
     * Questo permette di ri-registrarli velocemente senza ricrearli.
     */
    fun unregisterAll() {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
postOnCoreThread { linphoneCore ->
            try {
                // SMART_REGISTRATION: Don't unregister if there are active calls
                // This way, if WebView is closed during a call,
                // registration stays active and the call continues
                val activeCalls = linphoneCore.callsNb
                if (activeCalls > 0) {
                    Log.i(TAG, " [SMART_REG] $activeCalls active call(s), NOT unregistering")
                    return@postOnCoreThread
                }

                Log.i(TAG, " Unregistering all accounts...")

                // For each account, disable registration
                // This makes Linphone send REGISTER con Expires=0
                linphoneCore.accountList.forEach { account ->
                    try {
                        // SAFE_CLONE: Get params with null check
                        val originalParams = account.params
                        if (originalParams == null) {
                            Log.w(TAG, " ️ Account params is null, skipping")
                            return@forEach
                        }

                        // Clone params to get a mutable copy
                        val params = originalParams.clone()
                        // API 5.4.x: setRegisterEnabled() invece di property registerEnabled
                        params.setRegisterEnabled(false)
                        account.params = params

                        Log.i(TAG, " Unregistering: ${originalParams.identityAddress?.asStringUriOnly()}")
                    } catch (e: Exception) {
                        Log.e(TAG, " Error unregistering account: ${e.message}")
                    }
                }

                // IMPORTANT: DO NOT call clearAccounts() qui!
                // If you call it, Linphone has no time to send REGISTER Expires=0
                // Accounts remain in core in state "unregistered" // and can be re-registered by calling registerEnabled=true

                currentAccount = null

                Log.i(TAG, " All accounts unregistered (REGISTER Expires=0 sent to server)")

            } catch (e: Exception) {
                Log.e(TAG, " Failed to unregister accounts: ${e.message}", e)
            }
        }
    }

    /**
     * Broadcast current registration state for all accounts.
     *
     * Called when WebView loads lines AFTER SIP registration has already completed.
     * The problem: WebView loads lines at T+10s, but registration completed at T+3s,
     * so the sipRegistrationState event was sent before lines existed in frontend.
     *
     * Solution: After lines are created, frontend requests this method via Intent
     * to re-broadcast the current state for all registered accounts.
     */
    fun broadcastAllRegistrationStates(context: android.content.Context) {
        postOnCoreThread { linphoneCore ->
            Log.i(TAG, " [REQUEST_STATE] Broadcasting current registration states...")

            // AUTO_REGISTER_FIX: Check if any account is not registered
            // If so, attempt registration before broadcasting states
            // This ensures lines turn green when user brings app to foreground
var hasUnregisteredAccount = false
            linphoneCore.accountList.forEach { account ->
                val state = account.state
                if (state != RegistrationState.Ok && state != RegistrationState.Progress && state != RegistrationState.Refreshing) {
                    hasUnregisteredAccount = true
                    Log.i(TAG, " [REQUEST_STATE] Found unregistered account: ${account.params?.identityAddress?.asStringUriOnly()}")
                }
            }

            if (hasUnregisteredAccount) {
                Log.i(TAG, " [REQUEST_STATE] Some accounts are not registered - attempting registration...")
                // Call registerAll() which will trigger registration
                // The registration callback will broadcast the updated state
                registerAll()
                Log.i(TAG, " [REQUEST_STATE] Registration triggered - states will be broadcast via callbacks")
            }

            // Always broadcast current state (even if we triggered registration)
            // This gives immediate feedback to the frontend
            linphoneCore.accountList.forEach { account ->
                val identity = account.params?.identityAddress?.asStringUriOnly() ?: return@forEach
                val state = account.state
                val stateString = when (state) {
                    RegistrationState.Ok -> "Ok"
                    RegistrationState.Progress, RegistrationState.Refreshing -> "Progress"
                    RegistrationState.Cleared -> "Cleared"
                    RegistrationState.Failed -> "Failed"
                    else -> "None"
                }

                Log.i(TAG, " [REQUEST_STATE] Sending state for $identity: $stateString")

                // Send broadcast to WebView
                val intent = android.content.Intent("it.duemilanet.visx.LINPHONE_REGISTRATION_STATE").apply {
                    putExtra("identity", identity)
                    putExtra("state", stateString)
                    putExtra("message", "Requested state broadcast")
                    setPackage(context.packageName)
                }
                context.sendBroadcast(intent)
            }

            Log.i(TAG, " [REQUEST_STATE] All registration states broadcasted")
        }
    }

    /**
     * LINPHONE_INTEGRATION: Accetta una chiamata incoming
     *
     * VIDEO_CALL: If incoming call has video, accept with RecvOnly (receive video, don't send)
     * This allows user to see remote video immediately without activating their camera.
     * User can toggle their camera on later using the video button.
     *
     * @param callId ID della chiamata (opzionale, accetta la prima disponibile)
     *
     */
    fun acceptCall(callId: String? = null) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                // LINPHONE_INTEGRATION: Trova la chiamata da accettare
                val call = if (callId != null) {
                    linphoneCore.calls.find { it.callLog.callId == callId }
                } else {
                    linphoneCore.currentCall ?: linphoneCore.calls.firstOrNull()
                }

                if (call == null) {
                    Log.w(TAG, "️ No call to accept")
                    return@postOnCoreThread
                }

                Log.i(TAG, " Accepting call from: ${call.remoteAddress.asStringUriOnly()}")

                // VIDEO_CALL: Check if incoming call has video
                val hasVideo = isIncomingVideoCall(call)
                Log.i(TAG, " [VIDEO] Incoming call has video: $hasVideo")

                if (hasVideo) {
                    // Accept with video enabled but RecvOnly (see remote, don't send ours)
                    val callParams = linphoneCore.createCallParams(call)
                    if (callParams != null) {
                        callParams.isVideoEnabled = true
                        callParams.videoDirection = org.linphone.core.MediaDirection.RecvOnly
                        call.acceptWithParams(callParams)
                        broadcastVideoStateChanged()
                        Log.i(TAG, " Call accepted with video RecvOnly")
                    } else {
                        call.accept()
                        broadcastVideoStateChanged()
                        Log.i(TAG, " Call accepted (video params failed)")
                    }
                } else {
                    // Audio-only call - use simple accept()
                    // SRTP suites are configured at Core level in initCore()
                    call.accept()
                    broadcastVideoStateChanged()
                    Log.i(TAG, " Call accepted (audio only)")
                }

                Log.i(TAG, " Call accepted - Telecom Framework will handle audio routing")

            } catch (e: Exception) {
                Log.e(TAG, " Failed to accept call: ${e.message}", e)
            }
        }
    }

    /**
     * LINPHONE_INTEGRATION: Rifiuta una chiamata incoming
     *
     * @param callId ID della chiamata (opzionale, rifiuta la prima disponibile)
     */
    fun declineCall(callId: String? = null) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                // LINPHONE_INTEGRATION: Find the call to reject
                val call = if (callId != null) {
                    linphoneCore.calls.find { it.callLog.callId == callId }
                } else {
                    linphoneCore.currentCall ?: linphoneCore.calls.firstOrNull()
                }

                if (call == null) {
                    // PENDING_DECLINE: INVITE hasn't arrived yet from Linphone
                    // Store the call ID so we can reject it when it arrives
                    if (callId != null) {
                        pendingDeclineCallIds.add(callId)
                        Log.w(TAG, " [PENDING_DECLINE] Call not yet in Linphone, queued for rejection: $callId")
                    } else {
                        Log.w(TAG, " No call to decline")
                    }
                    return@postOnCoreThread
                }

                Log.i(TAG, " Declining call from: ${call.remoteAddress.asStringUriOnly()}")
                Log.i(TAG, " Call state BEFORE decline: ${call.state}")
                call.decline(Reason.Busy)
                Log.i(TAG, " Call state AFTER decline: ${call.state}")
                Log.i(TAG, " Call declined with 486 Busy")

            } catch (e: Exception) {
                Log.e(TAG, " Failed to decline call: ${e.message}", e)
            }
        }
    }

    /**
     * TELECOM_DISCONNECT_FIX: End a call by ID, handling both incoming and active calls
     *
     * This is called by TelecomHelper.handleDisconnect() when Telecom requests to end a call.
     * Unlike declineCall() which only works for incoming calls, this handles:
     * - IncomingReceived/IncomingEarlyMedia: uses decline()
     * - Connected/StreamsRunning/Paused/etc: uses terminate()
     *
     * */
    fun endCallById(callId: String) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                val call = linphoneCore.calls.find { it.callLog.callId == callId }
                if (call == null) {
                    Log.w(TAG, "️ [endCallById] No call found with ID: $callId")
                    return@postOnCoreThread
                }

                Log.i(TAG, " [endCallById] Call state: ${call.state.name}, ID: $callId")

                when (call.state) {
                    Call.State.IncomingReceived, Call.State.IncomingEarlyMedia -> {
                        Log.i(TAG, " [endCallById] Declining incoming call with 486 Busy")
                        call.decline(Reason.Busy)
                    }
                    Call.State.End, Call.State.Released, Call.State.Error -> {
                        Log.i(TAG, "️ [endCallById] Call already ended (state: ${call.state.name})")
                    }
                    else -> {
                        Log.i(TAG, " [endCallById] Terminating active call")
                        call.terminate()
                    }
                }
                Log.i(TAG, " [endCallById] Call end requested successfully")

            } catch (e: Exception) {
                Log.e(TAG, " [endCallById] Failed to end call: ${e.message}", e)
            }
        }
    }

    /**
     * LINPHONE_INTEGRATION: Termina una chiamata in corso o la conferenza
     */
    fun terminateCall() {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                // Check if there's an active conference
                val hasConference = linphoneCore.calls.any { it.conference != null }

                if (hasConference) {
                    Log.i(TAG, " Terminating conference - ending all calls")
                    linphoneCore.terminateAllCalls()
                } else {
                    // MULTI_CALL_HANGUP: Find the right call to terminate
                    // Priority: currentCall > active call > any non-ended call
                    val callToTerminate = linphoneCore.currentCall
                        ?: linphoneCore.calls.firstOrNull { call ->
                            call.state == Call.State.StreamsRunning ||
                            call.state == Call.State.Connected ||
                            call.state == Call.State.Resuming ||
                            call.state == Call.State.Updating
                        }
                        ?: linphoneCore.calls.firstOrNull { call ->
                            call.state != Call.State.End &&
                            call.state != Call.State.Released &&
                            call.state != Call.State.Error
                        }

                    if (callToTerminate != null) {
                        Log.i(TAG, " Terminating call: ${callToTerminate.remoteAddress.asStringUriOnly()} (state: ${callToTerminate.state.name})")
                        callToTerminate.terminate()
                    } else {
                        Log.w(TAG, "️ No active call to terminate")
                    }
                }

            } catch (e: Exception) {
                Log.e(TAG, " Failed to terminate call: ${e.message}", e)
            }
        }
    }

    /**
     * DIALER_UI: Make an outgoing call to the specified number or SIP address.
     *
     * Creates a new outgoing call using the current account configuration.
     * If the address doesn't contain @, appends the current account's domain.
     *
     * AUTO-REGISTRATION: If not registered, automatically registers using
     * registerAllFromStorage() before making the call.
     *
     * @param address The number or SIP address to call (e.g., "1002" or "sip:user@domain.com")
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget. Listen to onCallStateChanged for result.
     *
     * *
     */
    fun makeCall(address: String) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
            // Sanitize phone number: remove spaces, dashes, parentheses (keep + for international)
            val sanitizedAddress = address.replace(Regex("[\\s\\-\\(\\)]"), "")
            Log.i(TAG, " [makeCall] Initiating call to: $sanitizedAddress (original: $address)")

            // Check registration status
            val isRegistered = linphoneCore.accountList.any { it.state == RegistrationState.Ok }
            Log.i(TAG, " [makeCall] Registration status: ${if (isRegistered) "REGISTERED" else "NOT REGISTERED"}")

            if (!isRegistered) {
                // ASYNC_REGISTER_FIX: Save address and trigger registration.
                // onRegistrationStateChanged will call executePendingCallIfNeeded() when Ok.
                // Previous implementation used Thread.sleep on CoreThread which blocked the
                // handler queue, preventing the registration callback from ever executing.
                Log.i(TAG, " [makeCall] Not registered, saving pending call: $sanitizedAddress")
                pendingCallAddress = sanitizedAddress
                pendingCallTimestamp = System.currentTimeMillis()

                val hasAccounts = linphoneCore.accountList.isNotEmpty()
                if (hasAccounts) {
                    Log.i(TAG, " [makeCall] Re-registering existing accounts...")
                    reRegisterAll()
                } else {
                    Log.i(TAG, " [makeCall] No accounts, registering from SecureStorage...")
                    val credentialsJson = secureStorage.getCredentials()
                    if (credentialsJson.isNullOrEmpty()) {
                        Log.e(TAG, " [makeCall] No credentials in SecureStorage, cannot make call")
                        pendingCallAddress = null
                        return@postOnCoreThread
                    }
                    val json = org.json.JSONObject(credentialsJson)
                    val phonesArray = json.optJSONArray("phones")
                    if (phonesArray != null && phonesArray.length() > 0) {
                        val phone = phonesArray.getJSONObject(0)
                        val server = phone.optString("sipServer", "centralinoincloud.it")
                        registerAllFromStorage(context, server)
                    } else {
                        Log.e(TAG, " [makeCall] No phones in credentials")
                        pendingCallAddress = null
                    }
                }

                // Timeout: if registration doesn't complete in 5s, clear pending call
                coreThreadHandler?.postDelayed({
                    val pending = pendingCallAddress
                    if (pending != null) {
                        val elapsed = System.currentTimeMillis() - pendingCallTimestamp
                        Log.e(TAG, " [makeCall] Auto-registration timeout after ${elapsed}ms, clearing pending call: $pending")
                        pendingCallAddress = null
                    }
                }, 5000)

                return@postOnCoreThread
            }

            // LINEDIGITS: Apply prefix "0" logic for external numbers
            // Same logic as Angular getNumberToCall() but done natively
val processedAddress = if (sanitizedAddress.length > lineDigits && !sanitizedAddress.startsWith("*") && !sanitizedAddress.startsWith("+") && !sanitizedAddress.contains("@")) {
                Log.i(TAG, " [makeCall] Adding '0' prefix (number length ${sanitizedAddress.length} > lineDigits $lineDigits)")
                "0$sanitizedAddress"
            } else {
                sanitizedAddress
            }
            Log.i(TAG, " [makeCall] Processed address: $processedAddress (original: $sanitizedAddress)")

            // PRESERVE_ORIGINAL_NUMBER: Save original number for call history
            // If we added "0" prefix, save original for trackCallForHistory()
            if (processedAddress != sanitizedAddress) {
                pendingOriginalNumber = sanitizedAddress
                pendingOriginalNumberTimestamp = System.currentTimeMillis()
                Log.i(TAG, " [makeCall] Saved pending original number: $sanitizedAddress (processed: $processedAddress)")
            } else {
                pendingOriginalNumber = null
            }

            // Create the target address
            val factory = Factory.instance()

            // ACTIVE_CALL_ACCOUNT: If there's an active call, use its account for the new call
            // This is crucial for attended transfer scenarios where the new call must use
            // the same account as the existing call
val activeCall = linphoneCore.currentCall ?: linphoneCore.calls.firstOrNull()
            val accountToUse = if (activeCall != null) {
                // Use the account from the active call's params
                val activeCallAccount = activeCall.params?.account
                if (activeCallAccount != null) {
                    Log.i(TAG, " [makeCall] Using account from active call: ${activeCallAccount.params?.identityAddress?.asStringUriOnly()}")
                }
                activeCallAccount
            } else {
                null
            }

            // Fall back to first registered account if no active call account found
            val registeredAccount = accountToUse
                ?: linphoneCore.accountList.firstOrNull { it.state == RegistrationState.Ok }

            val fullAddress = if (processedAddress.contains("@")) {
                if (processedAddress.startsWith("sip:")) processedAddress else "sip:$processedAddress"
            } else {
                // Get domain from the account we'll use for the call
                val domain = registeredAccount?.params?.identityAddress?.domain
                    ?: currentAccount?.params?.identityAddress?.domain
                    ?: "centralinoincloud.it"
                "sip:$processedAddress@$domain"
            }

            Log.i(TAG, " [makeCall] Full SIP address: $fullAddress")
            Log.i(TAG, " [makeCall] Using account: ${registeredAccount?.params?.identityAddress?.asStringUriOnly() ?: "default"}")

            val targetAddress = factory.createAddress(fullAddress)
            if (targetAddress == null) {
                Log.e(TAG, " [makeCall] Failed to create target address: $fullAddress")
                return@postOnCoreThread
            }

            // Create call params for audio call
            val callParams = linphoneCore.createCallParams(null)
            if (callParams == null) {
                Log.e(TAG, " [makeCall] Failed to create call params")
                return@postOnCoreThread
            }
            callParams.isVideoEnabled = false
            callParams.isAudioEnabled = true

            // SRTP_ENCRYPTION: Enable SRTP for outgoing calls
            // This is required by many SIP servers for security
callParams.mediaEncryption = org.linphone.core.MediaEncryption.SRTP
            Log.i(TAG, " [makeCall] SRTP encryption enabled")

            // ACTIVE_CALL_ACCOUNT: Set the account to use for the new call
            // This ensures the INVITE is sent from the correct SIP identity
            if (registeredAccount != null) {
                callParams.account = registeredAccount
                Log.i(TAG, " [makeCall] Set callParams.account to: ${registeredAccount.params?.identityAddress?.asStringUriOnly()}")
            }

            // Make the call
            val call = linphoneCore.inviteAddressWithParams(targetAddress, callParams)

            if (call != null) {
                Log.i(TAG, " [makeCall] Call initiated successfully")
            } else {
                Log.e(TAG, " [makeCall] Failed to initiate call")
            }

            } catch (e: Exception) {
                Log.e(TAG, " [makeCall] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * PENDING_CALL: Execute pending call after successful registration.
     * Called from onRegistrationStateChanged when RegistrationState.Ok is received
     * and a pendingCallAddress was saved by makeCall().
     */
    private fun executePendingCallIfNeeded() {
        val address = pendingCallAddress ?: return
        val elapsed = System.currentTimeMillis() - pendingCallTimestamp
        if (elapsed > 5000) {
            Log.w(TAG, " [executePendingCall] Pending call expired (${elapsed}ms): $address")
            pendingCallAddress = null
            return
        }
        pendingCallAddress = null
        Log.i(TAG, " [executePendingCall] Registration complete after ${elapsed}ms, executing pending call: $address")
        makeCall(address)
    }

    /**
     * MAKE_OUTGOING_CALL: Effettua una chiamata usando una linea specifica
     *
     * Chiamato da Angular/Tauri quando l'utente avvia una chiamata dall'app.
     * Usa la linea (account) specificata dal parametro lineUsername.
     * Automatically opens CallActivity to show the call UI.
     *
     * @param number Number to call
     * @param lineUsername SIP line username (e.g. "tenant-phoneId-lineNumber")
     * @param displayName Name to display for the callee
     * @param withVideo If true, make a video call (default: false)
     * @param fromAngular Indicates call originates from Angular (for future use, default: true)
     *
     * Fire-and-forget pattern: listen to onCallStateChanged for result.
     */
    fun makeOutgoingCall(number: String, lineUsername: String, displayName: String, withVideo: Boolean = false, fromAngular: Boolean = true): Boolean {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        // IPC_COMPAT: Return true immediately for JNI, actual call is async
        postOnCoreThread { linphoneCore ->
            try {
            Log.i(TAG, " [makeOutgoingCall] Initiating call to: $number using line: $lineUsername (video=$withVideo, fromAngular=$fromAngular)")

            // Find the account matching the lineUsername
            val account = linphoneCore.accountList.firstOrNull { account ->
                val accountUsername = account.params?.identityAddress?.username
                Log.d(TAG, " [makeOutgoingCall] Checking account: $accountUsername vs $lineUsername")
                accountUsername == lineUsername
            }

            if (account == null) {
                Log.e(TAG, " [makeOutgoingCall] No account found for lineUsername: $lineUsername")
                Log.i(TAG, " Available accounts: ${linphoneCore.accountList.map { it.params?.identityAddress?.username }}")

                // Fallback: use first registered account
                val fallbackAccount = linphoneCore.accountList.firstOrNull { it.state == RegistrationState.Ok }
                if (fallbackAccount == null) {
                    Log.e(TAG, " [makeOutgoingCall] No registered accounts available")
                    return@postOnCoreThread
                }
                Log.w(TAG, "️ [makeOutgoingCall] Using fallback account: ${fallbackAccount.params?.identityAddress?.username}")
            }

            val accountToUse = account ?: linphoneCore.accountList.firstOrNull { it.state == RegistrationState.Ok }
            if (accountToUse == null) {
                Log.e(TAG, " [makeOutgoingCall] No account available to make call")
                return@postOnCoreThread
            }

            // LINEDIGITS: Apply prefix "0" logic for external numbers
            // Same logic as Angular getNumberToCall() but done natively
            val processedNumber = if (number.length > lineDigits && !number.startsWith("*") && !number.startsWith("+")) {
                Log.i(TAG, " [makeOutgoingCall] Adding '0' prefix (number length ${number.length} > lineDigits $lineDigits)")
                "0$number"
            } else {
                number
            }
            Log.i(TAG, " [makeOutgoingCall] Processed number: $processedNumber (original: $number)")

            // PRESERVE_ORIGINAL_NUMBER: Save original number for call history
            // If we added "0" prefix, save original for trackCallForHistory()
            if (processedNumber != number) {
                pendingOriginalNumber = number
                pendingOriginalNumberTimestamp = System.currentTimeMillis()
                Log.i(TAG, " [makeOutgoingCall] Saved pending original number: $number (processed: $processedNumber)")
            } else {
                pendingOriginalNumber = null
            }

            // Create the target SIP address
            val factory = Factory.instance()
            val domain = accountToUse.params?.identityAddress?.domain ?: "centralinoincloud.it"
            val fullAddress = if (processedNumber.contains("@")) {
                if (processedNumber.startsWith("sip:")) processedNumber else "sip:$processedNumber"
            } else {
                "sip:$processedNumber@$domain"
            }

            Log.i(TAG, " [makeOutgoingCall] Full SIP address: $fullAddress")
            Log.i(TAG, " [makeOutgoingCall] Using account: ${accountToUse.params?.identityAddress?.asStringUriOnly()}")

            val targetAddress = factory.createAddress(fullAddress)
            if (targetAddress == null) {
                Log.e(TAG, " [makeOutgoingCall] Failed to create target address: $fullAddress")
                return@postOnCoreThread
            }

            // Set display name on target address
            if (displayName.isNotEmpty()) {
                targetAddress.displayName = displayName
            }

            // Create call params
            val callParams = linphoneCore.createCallParams(null)
            if (callParams == null) {
                Log.e(TAG, " [makeOutgoingCall] Failed to create call params")
                return@postOnCoreThread
            }
            callParams.isVideoEnabled = withVideo
            callParams.isAudioEnabled = true
            callParams.mediaEncryption = org.linphone.core.MediaEncryption.SRTP
            callParams.account = accountToUse

            // VIDEO_OUTGOING_FIX: When withVideo=true, set proper direction and camera
            // Without this, videoDirection defaults to something other than SendRecv,
            // causing speaker not to activate and video state to be incorrect
            if (withVideo) {
                callParams.videoDirection = org.linphone.core.MediaDirection.SendRecv
                setFrontCameraAsDefault(linphoneCore)
                linphoneCore.isVideoPreviewEnabled = true
                Log.i(TAG, " [makeOutgoingCall] Video enabled with SendRecv direction, camera set")
            }

            Log.i(TAG, " [makeOutgoingCall] Call params: video=$withVideo, audio=true, SRTP=enabled")

            // Make the call
            val call = linphoneCore.inviteAddressWithParams(targetAddress, callParams)

            if (call != null) {
                Log.i(TAG, " [makeOutgoingCall] Call initiated successfully")

                // BROADCAST_PATTERN: Send call info via broadcast
                // CallActivity will receive this and update its UI
broadcastActiveCallInfo()
                Log.i(TAG, " [makeOutgoingCall] Broadcast sent")

                // Launch CallActivity to show call UI
                try {
                    val intent = android.content.Intent(context, Class.forName("it.duemilanet.visx.CallActivity"))
                    intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                    intent.putExtra("is_active", true)
                    intent.putExtra("is_outgoing", true)
                    intent.putExtra("name", displayName)
                    intent.putExtra("number", number)
                    context.startActivity(intent)
                    Log.i(TAG, " [makeOutgoingCall] CallActivity launched with is_outgoing=true")
                } catch (e: Exception) {
                    Log.e(TAG, "️ [makeOutgoingCall] Failed to launch CallActivity: ${e.message}", e)
                    // Call is still active even if UI fails to open
                }

            } else {
                Log.e(TAG, " [makeOutgoingCall] Failed to initiate call")
            }

            } catch (e: Exception) {
                Log.e(TAG, " [makeOutgoingCall] Exception: ${e.message}", e)
            }
        }
        return true  // IPC_COMPAT: Return true for JNI, actual result is async
    }

    /**
     * CALL_TRANSFER: Blind transfer the current call to a SIP address
     *
     * Transfers the active call to another party. The current call will be
     * disconnected and the remote party will be connected to the transfer target.
     *
     * @param sipAddress The SIP address to transfer to (e.g., "sip:1002@domain.com" or just "1002")
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget. Listen to onCallStateChanged for result.
     *
     *
     */
    fun transferCall(sipAddress: String) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                val currentCall = linphoneCore.currentCall
                if (currentCall == null) {
                    Log.w(TAG, "️ [transferCall] No active call to transfer")
                    return@postOnCoreThread
                }

                Log.i(TAG, " [transferCall] Initiating blind transfer to: $sipAddress")

                // LINEDIGITS: Apply prefix "0" logic for external numbers (same as makeCall)
                val processedAddress = if (sipAddress.length > lineDigits && !sipAddress.startsWith("*") && !sipAddress.startsWith("+") && !sipAddress.contains("@")) {
                    Log.i(TAG, " [transferCall] Adding '0' prefix (number length ${sipAddress.length} > lineDigits $lineDigits)")
                    "0$sipAddress"
                } else {
                    sipAddress
                }
                Log.i(TAG, " [transferCall] Processed address: $processedAddress (original: $sipAddress)")

                // Create the target address
                val factory = Factory.instance()

                // If address doesn't contain @, append current account's domain
                val fullAddress = if (processedAddress.contains("@")) {
                    if (processedAddress.startsWith("sip:")) processedAddress else "sip:$processedAddress"
                } else {
                    // Get domain from current account
                    val domain = currentAccount?.params?.identityAddress?.domain ?: "centralinoincloud.it"
                    "sip:$processedAddress@$domain"
                }

                Log.i(TAG, " [transferCall] Full transfer address: $fullAddress")

                val targetAddress = factory.createAddress(fullAddress)
                if (targetAddress == null) {
                    Log.e(TAG, " [transferCall] Failed to create target address: $fullAddress")
                    return@postOnCoreThread
                }

                // Perform the blind transfer
                val result = currentCall.transferTo(targetAddress)

                if (result == 0) {
                    Log.i(TAG, " [transferCall] Blind transfer initiated successfully")
                } else {
                    Log.e(TAG, " [transferCall] Transfer failed with code: $result")
                }

            } catch (e: Exception) {
                Log.e(TAG, " [transferCall] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * ATTENDED_TRANSFER: Transfer one call to another call (attended transfer)
     *
     * Connects two existing calls together. The first call (active) will be
     * transferred to the second call (paused), and both calls will be disconnected
     * from our device while the two remote parties will be connected together.
     *
     * CORE_THREAD_PATTERN: This method posts to Core thread and returns immediately.
     * The actual operation happens asynchronously on LinphoneCoreThread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * @param activeCallId The call ID of the active call to transfer
     * @param pausedCallId The call ID of the paused call to transfer to
     *
     * *
     */
    fun transferCallToCall(activeCallId: String, pausedCallId: String) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                Log.i(TAG, " [transferCallToCall] Initiating attended transfer: $activeCallId -> $pausedCallId")

                // Find the active call
                var activeCall: org.linphone.core.Call? = null
                var pausedCall: org.linphone.core.Call? = null

                for (call in linphoneCore.calls) {
                    val callId = call.callLog?.callId ?: continue
                    if (callId == activeCallId) {
                        activeCall = call
                    } else if (callId == pausedCallId) {
                        pausedCall = call
                    }
                }

                if (activeCall == null) {
                    Log.e(TAG, " [transferCallToCall] Active call not found: $activeCallId")
                    return@postOnCoreThread
                }

                if (pausedCall == null) {
                    Log.e(TAG, " [transferCallToCall] Paused call not found: $pausedCallId")
                    return@postOnCoreThread
                }

                Log.i(TAG, " [transferCallToCall] Found both calls, performing attended transfer")

                // Perform attended transfer: transfer activeCall to pausedCall
                val result = activeCall.transferToAnother(pausedCall)

                if (result == 0) {
                    Log.i(TAG, " [transferCallToCall] Attended transfer initiated successfully")
                } else {
                    Log.e(TAG, " [transferCallToCall] Transfer failed with code: $result")
                }

            } catch (e: Exception) {
                Log.e(TAG, " [transferCallToCall] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * CALL_TRANSFER: Pause the current call (put on hold)
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * *
     */
    fun pauseCall() {
        postOnCoreThread { linphoneCore ->
            try {
                val currentCall = linphoneCore.currentCall
                if (currentCall == null) {
                    Log.w(TAG, "️ [pauseCall] No active call to pause")
                    return@postOnCoreThread
                }

                Log.i(TAG, "️ [pauseCall] Pausing current call")
                val result = currentCall.pause()

                if (result == 0) {
                    Log.i(TAG, " [pauseCall] Call paused successfully")
                } else {
                    Log.e(TAG, " [pauseCall] Pause failed with code: $result")
                }
            } catch (e: Exception) {
                Log.e(TAG, " [pauseCall] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * MULTI_CALL_FIX: Pause a specific call by its callId
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * @param callId The SIP call ID of the call to pause
     *
     * *
     */
    fun pauseCallById(callId: String?) {
        if (callId == null) {
            Log.w(TAG, "️ [pauseCallById] No callId provided, using default pauseCall")
            pauseCall()
            return
        }

        postOnCoreThread { linphoneCore ->
            try {
                val call = linphoneCore.calls.firstOrNull { it.callLog?.callId == callId }
                if (call == null) {
                    Log.w(TAG, "️ [pauseCallById] Call not found: $callId")
                    return@postOnCoreThread
                }

                Log.i(TAG, "️ [pauseCallById] Pausing call: $callId (state: ${call.state.name})")
                val result = call.pause()

                if (result == 0) {
                    Log.i(TAG, " [pauseCallById] Call paused successfully")
                } else {
                    Log.e(TAG, " [pauseCallById] Pause failed with code: $result")
                }
            } catch (e: Exception) {
                Log.e(TAG, " [pauseCallById] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * MULTI_CALL_FIX: Resume a specific call by its callId
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * @param callId The SIP call ID of the call to resume
     *
     * *
     */
    fun resumeCallById(callId: String?) {
        if (callId == null) {
            Log.w(TAG, "️ [resumeCallById] No callId provided, using default resumeCall")
            resumeCall()
            return
        }

        postOnCoreThread { linphoneCore ->
            try {
                val call = linphoneCore.calls.firstOrNull { it.callLog?.callId == callId }
                if (call == null) {
                    Log.w(TAG, "️ [resumeCallById] Call not found: $callId")
                    return@postOnCoreThread
                }

                Log.i(TAG, "▶️ [resumeCallById] Resuming call: $callId (state: ${call.state.name})")
                val result = call.resume()

                if (result == 0) {
                    Log.i(TAG, " [resumeCallById] Call resumed successfully")
                } else {
                    Log.e(TAG, " [resumeCallById] Resume failed with code: $result")
                }
            } catch (e: Exception) {
                Log.e(TAG, " [resumeCallById] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * CALL_TRANSFER: Resume a paused call
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * *
     */
    fun resumeCall() {
        postOnCoreThread { linphoneCore ->
            try {
                val pausedCall = linphoneCore.calls.firstOrNull { it.state == Call.State.Paused }
                if (pausedCall == null) {
                    Log.w(TAG, "️ [resumeCall] No paused call to resume")
                    return@postOnCoreThread
                }

                Log.i(TAG, "▶️ [resumeCall] Resuming paused call")
                val result = pausedCall.resume()

                if (result == 0) {
                    Log.i(TAG, " [resumeCall] Call resumed successfully")
                } else {
                    Log.e(TAG, " [resumeCall] Resume failed with code: $result")
                }
            } catch (e: Exception) {
                Log.e(TAG, " [resumeCall] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * MUTE_MICROPHONE: Toggle mute for the current active call
     *
     * Toggles the microphone mute state for the active call.
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * BROADCAST_PATTERN: Sends audio state via broadcast after toggle.
     *
     *
     */
    // GLOBAL_MUTE: Track global mute state that persists across calls
    @Volatile
    private var isGlobalMuted: Boolean = false

    // DEADLOCK_FIX: Cached call state for thread-safe access from main thread
    // Updated by onCallStateChanged on CoreThread, read by hasActiveCalls()/getCallsCount() from any thread
    // This avoids deadlock when main thread accesses core.calls while CoreThread holds lock
    @Volatile
    private var cachedCallsCount: Int = 0
    @Volatile
    private var cachedHasActiveCalls: Boolean = false
    // DEADLOCK_FIX: Cached speaker state updated from CoreThread, read from any thread.
    // Avoids accessing core.currentCall.outputAudioDevice from main thread.
    @Volatile
    private var cachedSpeakerActive: Boolean = false
    // DEADLOCK_FIX: Cached active call info for notification, updated from CoreThread.
    // Avoids accessing core.currentCall from VoIPRegistrationService main thread.
    @Volatile
    var cachedActiveCallName: String? = null
        private set
    @Volatile
    var cachedActiveCallNumber: String? = null
        private set
    @Volatile
    var cachedActiveCallId: String? = null
        private set

    /**
     * DEADLOCK_FIX: Update cached call state from CoreThread
     * Called at the start of onCallStateChanged to ensure cache is updated
     * before any broadcasts that might trigger main thread to read call state.
     *
     * IMPORTANT: This must only be called from CoreThread (inside CoreListener callbacks
     * or postOnCoreThread blocks).
     */
    private fun updateCachedCallState(linphoneCore: Core) {
        try {
            val activeCalls = linphoneCore.calls.filter { call ->
                call.state != Call.State.End &&
                call.state != Call.State.Released &&
                call.state != Call.State.Error
            }
            cachedCallsCount = activeCalls.size
            cachedHasActiveCalls = activeCalls.isNotEmpty()
            // Update cached speaker state
            cachedSpeakerActive = linphoneCore.currentCall?.outputAudioDevice?.type == org.linphone.core.AudioDevice.Type.Speaker
                ?: (linphoneCore.outputAudioDevice?.type == org.linphone.core.AudioDevice.Type.Speaker)
            // Update cached active call info for notifications
            val activeCall = linphoneCore.currentCall ?: activeCalls.firstOrNull()
            cachedActiveCallName = activeCall?.remoteAddress?.displayName
                ?: activeCall?.remoteAddress?.username
            cachedActiveCallNumber = activeCall?.remoteAddress?.username
            cachedActiveCallId = activeCall?.callLog?.callId
        } catch (e: Exception) {
            Log.e(TAG, " [updateCachedCallState] Error: ${e.message}", e)
            // Keep previous values on error
        }
    }

    fun toggleMute() {
        postOnCoreThread { linphoneCore ->
            try {
                // GLOBAL_MUTE: Toggle global mute and apply to all active calls
                isGlobalMuted = !isGlobalMuted

                // Apply mute to all calls (active and paused)
                for (call in linphoneCore.calls) {
                    call.microphoneMuted = isGlobalMuted
                }

                if (isGlobalMuted) {
                    Log.i(TAG, " [toggleMute] Microphone muted (global)")
                } else {
                    Log.i(TAG, " [toggleMute] Microphone unmuted (global)")
                }

                // BROADCAST_PATTERN: Send audio state broadcast
                broadcastAudioState()
            } catch (e: Exception) {
                Log.e(TAG, " [toggleMute] Exception: ${e.message}", e)
            }
        }
    }

    // CACHE_CLEANUP: Removed isMuted() - use broadcastAudioState() and receive via BroadcastReceiver

    /**
     * SPEAKER_TOGGLE: Toggle speaker/earpiece for audio output
     *
     * Toggles between speaker and earpiece for audio output.
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * BROADCAST_PATTERN: Sends audio state via broadcast after toggle.
     *
     *
     */
    // XIAOMI_EARPIECE_FIX: Track if Telecom earpiece switch is known to be broken
    // Once detected, skip Telecom entirely for earpiece and use direct control
    @Volatile
    var telecomEarpieceBroken = false
        private set

    /**
     * Reset the telecomEarpieceBroken flag.
     *
     * Called when the user explicitly selects a different audio device from the menu.
     * The flag tracks a specific Telecom failure (speaker→earpiece), and should be
     * cleared when the user makes a new audio routing decision.
     */
    fun resetTelecomEarpieceBroken() {
        if (telecomEarpieceBroken) {
            Log.i(TAG, " [TELECOM_RESET] Resetting telecomEarpieceBroken - user selected new audio device")
            telecomEarpieceBroken = false
        }
    }

    /**
     * Mark Telecom earpiece as broken (Xiaomi/MIUI rejects speaker→earpiece).
     *
     * Called from TelecomHelper when requestAudioEndpointChange to earpiece fails.
     * Subsequent earpiece requests will use forceEarpieceDirect() directly.
     */
    fun markTelecomEarpieceBroken() {
        if (!telecomEarpieceBroken) {
            Log.i(TAG, " [TELECOM_BROKEN] Marking Telecom earpiece as broken")
            telecomEarpieceBroken = true
        }
    }

    /**
     * XIAOMI_UI_FIX: Check if speaker is currently active via cached Linphone state.
     *
     * DEADLOCK_FIX: Returns cached value updated on CoreThread (in updateCachedCallState
     * and broadcastAudioState). Previous implementation accessed core.currentCall.outputAudioDevice
     * directly, causing deadlock when called from main thread while CoreThread held lock.
     */
    fun isSpeakerActive(): Boolean {
        return cachedSpeakerActive
    }

    // DEBOUNCE: Prevent rapid-fire toggle clicks
    @Volatile
    private var lastToggleSpeakerTime = 0L

    fun toggleSpeaker() {
        // DEBOUNCE: Ignore clicks within 1 second of each other
        val now = System.currentTimeMillis()
        if (now - lastToggleSpeakerTime < 1000) {
            Log.d(TAG, " [toggleSpeaker] Debounce - ignoring rapid click")
            return
        }
        lastToggleSpeakerTime = now

        try {
            // Check if Telecom audio routing is available
            if (!TelecomHelper.isTelecomAudioAvailable()) {
                Log.w(TAG, " [toggleSpeaker] Telecom not available, using AudioManager fallback")
                toggleSpeakerViaAudioManager()
                return
            }

            val currentEndpoint = TelecomHelper.getCurrentAudioEndpoint()
            val currentType = currentEndpoint?.type

            // DEADLOCK_FIX: Use cached speaker state instead of accessing Core directly.
            // cachedSpeakerActive is updated on CoreThread and safe to read from main thread.
            val linphoneOnSpeaker = cachedSpeakerActive

            Log.i(TAG, " [toggleSpeaker] Telecom endpoint: ${currentEndpoint?.name} (type=$currentType), linphoneOnSpeaker=$linphoneOnSpeaker, telecomEarpieceBroken=$telecomEarpieceBroken")

            // XIAOMI_TOGGLE_FIX: When Telecom earpiece is broken, the Telecom endpoint
            // is stale (stuck on SPEAKER even after forceEarpieceDirect succeeded).
            // In this mode, use ONLY Linphone's state to decide the toggle direction.
            if (telecomEarpieceBroken) {
                if (linphoneOnSpeaker) {
                    // Audio is on speaker, user wants earpiece → use direct control
                    Log.i(TAG, " [toggleSpeaker] Telecom broken: forcing earpiece (Linphone on speaker)")
                    forceEarpieceDirect()
                } else {
                    // Audio is on earpiece, user wants speaker → restore via Telecom + direct
                    Log.i(TAG, " [toggleSpeaker] Telecom broken: restoring speaker (Linphone on earpiece)")
                    telecomEarpieceBroken = false
                    forceSpeakerDirect()
                    TelecomHelper.requestSpeaker()
                }
                return
            }

            // Normal path: Telecom endpoint is reliable
            // Toggle based on current state: if on speaker, switch to earpiece and vice versa
            val wantEarpiece = currentType == TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER

            if (wantEarpiece) {
                Log.i(TAG, " [toggleSpeaker] Requesting earpiece via Telecom")
                TelecomHelper.requestEarpiece {
                    // Telecom failed (Xiaomi rejects speaker→earpiece)
                    Log.w(TAG, " [toggleSpeaker] Telecom earpiece switch failed, marking broken")
                    telecomEarpieceBroken = true
                    // Reset debounce: the fallback runs ~1s after the original click,
                    // so the user may click again immediately after. Without resetting,
                    // that click would pass debounce and see linphoneOnSpeaker=false
                    // (just set by forceEarpieceDirect), entering the "restore speaker" branch.
                    lastToggleSpeakerTime = System.currentTimeMillis()
                    forceEarpieceDirect()
                }
            } else {
                Log.i(TAG, " [toggleSpeaker] Requesting speaker via Telecom")
                TelecomHelper.requestSpeaker()
            }
        } catch (e: Exception) {
            Log.e(TAG, " [toggleSpeaker] Exception: ${e.message}", e)
        }
    }

    /**
     * MIUI_FALLBACK: Toggle speaker using AudioManager directly
     *
     * Used as fallback when Telecom audio routing is not available (e.g., on MIUI devices).
     * Also syncs Linphone's audio output device.
     */
    private fun toggleSpeakerViaAudioManager() {
        try {
            val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
            val currentSpeakerOn = audioManager.isSpeakerphoneOn
            val newSpeakerOn = !currentSpeakerOn

            Log.i(TAG, " [toggleSpeakerViaAudioManager] Current: $currentSpeakerOn -> New: $newSpeakerOn")

            // Set AudioManager speaker state
            audioManager.isSpeakerphoneOn = newSpeakerOn

            // Sync Linphone audio output device
            postOnCoreThread { linphoneCore ->
                try {
                    val targetDevice = if (newSpeakerOn) {
                        linphoneCore.audioDevices.find { it.type == org.linphone.core.AudioDevice.Type.Speaker }
                    } else {
                        linphoneCore.audioDevices.find { it.type == org.linphone.core.AudioDevice.Type.Earpiece }
                    }

                    if (targetDevice != null) {
                        linphoneCore.outputAudioDevice = targetDevice
                        Log.i(TAG, " [toggleSpeakerViaAudioManager] Linphone output set to: ${targetDevice.deviceName}")
                    } else {
                        Log.w(TAG, " [toggleSpeakerViaAudioManager] Target device not found in Linphone")
                    }

                    // Broadcast the new audio state
                    broadcastAudioState()
                } catch (e: Exception) {
                    Log.e(TAG, " [toggleSpeakerViaAudioManager] Linphone sync failed: ${e.message}", e)
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, " [toggleSpeakerViaAudioManager] Exception: ${e.message}", e)
        }
    }

    /**
     * XIAOMI_EARPIECE_FIX: Force audio to earpiece bypassing Telecom Framework.
     *
     * On Xiaomi/MIUI (and some other vendors), the Telecom Framework silently fails
     * to switch from speaker to earpiece (EndpointChangeTransaction code=1).
     * All AudioManager APIs are also blocked by the system:
     * - setCommunicationDevice(earpiece): "Miss dispatch to system client because uid >= 10000"
     * - setSpeakerphoneOn(false): "Skip the setSpeakerphoneOn setting because phone is in add call state"
     * - setMode(MODE_NORMAL): does not affect Telecom's CallAudioModeStateMachine
     *
     * The only working approach is to set Linphone's output audio device directly.
     * Linphone uses AAudio with explicit device ID, which bypasses Android's audio
     * routing. AAudio opens the stream on the physical earpiece device (ID 2).
     * The first stream may get disconnected by AudioPolicyManager (which still has
     * speaker routing), but Linphone automatically restarts the stream, and the second
     * attempt succeeds because APM updates its prevDevice to earpiece.
     */
    internal fun forceEarpieceDirect() {
        try {
            Log.i(TAG, " [forceEarpieceDirect] Forcing earpiece via Linphone AAudio (bypassing Telecom)")

            // Set Linphone output to earpiece - this triggers AAudio stream restart
            // with explicit device ID for earpiece, bypassing Android's routing system
            postOnCoreThread { linphoneCore ->
                try {
                    linphoneCore.reloadSoundDevices()

                    val earpieceLinphone = linphoneCore.audioDevices.find {
                        it.type == org.linphone.core.AudioDevice.Type.Earpiece &&
                        it.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityPlay)
                    }
                    if (earpieceLinphone != null) {
                        linphoneCore.outputAudioDevice = earpieceLinphone
                        linphoneCore.currentCall?.outputAudioDevice = earpieceLinphone
                        Log.i(TAG, " [forceEarpieceDirect] Linphone output set to: ${earpieceLinphone.deviceName}")
                    } else {
                        Log.w(TAG, " [forceEarpieceDirect] No earpiece device in Linphone")
                    }

                    broadcastAudioState()
                } catch (e: Exception) {
                    Log.e(TAG, " [forceEarpieceDirect] Linphone sync failed: ${e.message}", e)
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, " [forceEarpieceDirect] Exception: ${e.message}", e)
        }
    }

    /**
     * XIAOMI_EARPIECE_FIX: Force audio to speaker bypassing Telecom.
     *
     * Used when returning to speaker from a direct earpiece override.
     * Telecom may still think we're on speaker, so we also need to
     * sync the actual audio device.
     */
    private fun forceSpeakerDirect() {
        try {
            val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager

            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
                val speakerDevice = audioManager.availableCommunicationDevices.find {
                    it.type == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                }
                if (speakerDevice != null) {
                    val result = audioManager.setCommunicationDevice(speakerDevice)
                    Log.i(TAG, " [forceSpeakerDirect] clearCommunicationDevice + setCommunicationDevice(speaker) = $result")
                } else {
                    Log.w(TAG, " [forceSpeakerDirect] No speaker in availableCommunicationDevices")
                }
            }

            postOnCoreThread { linphoneCore ->
                try {
                    val speakerLinphone = linphoneCore.audioDevices.find {
                        it.type == org.linphone.core.AudioDevice.Type.Speaker &&
                        it.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityPlay)
                    }
                    if (speakerLinphone != null) {
                        linphoneCore.outputAudioDevice = speakerLinphone
                        linphoneCore.currentCall?.outputAudioDevice = speakerLinphone
                        Log.i(TAG, " [forceSpeakerDirect] Linphone output set to: ${speakerLinphone.deviceName}")
                    }

                    broadcastAudioState()
                } catch (e: Exception) {
                    Log.e(TAG, " [forceSpeakerDirect] Linphone sync failed: ${e.message}", e)
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, " [forceSpeakerDirect] Exception: ${e.message}", e)
        }
    }

    // CACHE_CLEANUP: Removed isSpeakerEnabled() - use broadcastAudioState() and receive via BroadcastReceiver

    /**
     * VIDEO_AUTO_SPEAKER: Enable speaker explicitly (not toggle)
     *
     * Used when user starts sending video without headphones - we want to ensure speaker is on.
     * Unlike toggleSpeaker(), this will always set speaker regardless of current state.
     *
     * TELECOM_MASTER: Only asks Telecom to switch. Linphone will follow via
     * TelecomHelper.currentCallEndpoint.onEach{} callback.
     *
     * MIUI_FALLBACK: Falls back to AudioManager on devices where Telecom doesn't work.
     */
    fun enableSpeaker() {
        try {
            // Check if Telecom audio routing is available
            if (!TelecomHelper.isTelecomAudioAvailable()) {
                Log.w(TAG, " [enableSpeaker] Telecom not available, using AudioManager fallback")
                enableSpeakerViaAudioManager()
                return
            }

            val currentEndpoint = TelecomHelper.getCurrentAudioEndpoint()
            val currentType = currentEndpoint?.type

            // Already on speaker? No need to change
            if (currentType == TelecomHelper.AudioEndpointInfo.TYPE_SPEAKER) {
                Log.i(TAG, " [enableSpeaker] Already on speaker, no change needed")
                return
            }

            Log.i(TAG, " [enableSpeaker] Requesting speaker via Telecom for video call")
            TelecomHelper.requestSpeaker()
        } catch (e: Exception) {
            Log.e(TAG, " [enableSpeaker] Exception: ${e.message}", e)
        }
    }

    /**
     * MIUI_FALLBACK: Enable speaker using AudioManager directly
     *
     * Used as fallback when Telecom audio routing is not available.
     */
    private fun enableSpeakerViaAudioManager() {
        try {
            val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager

            // Already on speaker?
            if (audioManager.isSpeakerphoneOn) {
                Log.i(TAG, " [enableSpeakerViaAudioManager] Already on speaker, no change needed")
                return
            }

            Log.i(TAG, " [enableSpeakerViaAudioManager] Enabling speaker via AudioManager")
            audioManager.isSpeakerphoneOn = true

            // Sync Linphone audio output device
            postOnCoreThread { linphoneCore ->
                try {
                    val speakerDevice = linphoneCore.audioDevices.find { it.type == org.linphone.core.AudioDevice.Type.Speaker }
                    if (speakerDevice != null) {
                        linphoneCore.outputAudioDevice = speakerDevice
                        Log.i(TAG, " [enableSpeakerViaAudioManager] Linphone output set to: ${speakerDevice.deviceName}")
                    }
                    broadcastAudioState()
                } catch (e: Exception) {
                    Log.e(TAG, " [enableSpeakerViaAudioManager] Linphone sync failed: ${e.message}", e)
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, " [enableSpeakerViaAudioManager] Exception: ${e.message}", e)
        }
    }

    /**
     * DTMF: Send a single DTMF tone on the active call
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * @param digit The DTMF digit to send (0-9, *, #)
     *
     * *
     */
    fun sendDtmf(digit: Char) {
        postOnCoreThread { linphoneCore ->
            try {
                val activeCall = linphoneCore.calls.firstOrNull {
                    it.state == Call.State.StreamsRunning || it.state == Call.State.Connected
                }
                if (activeCall == null) {
                    Log.w(TAG, "️ [sendDtmf] No active call to send DTMF")
                    return@postOnCoreThread
                }

                Log.i(TAG, " [sendDtmf] Sending DTMF: $digit")
                activeCall.sendDtmf(digit)
                linphoneCore.playDtmf(digit, 100)
            } catch (e: Exception) {
                Log.e(TAG, " [sendDtmf] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * DTMF: Send a string of DTMF tones on the active call
     * CORE_THREAD_PATTERN: Posts to Core thread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * @param digits The DTMF string to send (e.g., "*0" for recording)
     * @param silent If true, don't play local DTMF tones (for recording toggle)
     *
     * *
     */
    fun sendDtmfString(digits: String, silent: Boolean = false) {
        // Schedule each digit with 150ms spacing using delayed posts.
        // Previous implementation used Thread.sleep(150) per digit which blocked
        // CoreThread for the entire sequence duration (e.g. 1.5s for 10 digits).
        postOnCoreThread { linphoneCore ->
            try {
                val activeCall = linphoneCore.calls.firstOrNull {
                    it.state == Call.State.StreamsRunning || it.state == Call.State.Connected
                }
                if (activeCall == null) {
                    Log.w(TAG, " [sendDtmfString] No active call to send DTMF")
                    return@postOnCoreThread
                }

                Log.i(TAG, " [sendDtmfString] Sending DTMF string: $digits (silent=$silent)")

                // Send first digit immediately
                if (digits.isNotEmpty()) {
                    activeCall.sendDtmf(digits[0])
                    if (!silent) {
                        linphoneCore.playDtmf(digits[0], 100)
                    }
                }

                // Schedule remaining digits with 150ms spacing via delayed posts
                for (i in 1 until digits.length) {
                    val digit = digits[i]
                    postOnCoreThreadDelayed({ core ->
                        try {
                            val call = core.calls.firstOrNull {
                                it.state == Call.State.StreamsRunning || it.state == Call.State.Connected
                            }
                            if (call != null) {
                                call.sendDtmf(digit)
                                if (!silent) {
                                    core.playDtmf(digit, 100)
                                }
                            }
                        } catch (e: Exception) {
                            Log.e(TAG, " [sendDtmfString] Error sending digit '$digit': ${e.message}")
                        }
                    }, (i * 150).toLong())
                }
            } catch (e: Exception) {
                Log.e(TAG, " [sendDtmfString] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * ATTENDED_TRANSFER: Data class representing a held call for UI display
     *
     * */
    data class HeldCallInfo(
        val callId: String,
        val remoteAddress: String,
        val displayName: String,
        val number: String,
        val duration: Int // in seconds
    )

    /**
     * Get all held (paused) calls for DialerActivity attended transfer.
     *
     * DEADLOCK_FIX: Made private - must only be called from CoreThread (via
     * getHeldCallsAsync). Previous public access allowed main thread to call
     * this directly, causing deadlock with core.calls access.
     */
    private fun getHeldCalls(): List<HeldCallInfo> {
        val linphoneCore = core ?: return emptyList()

        return try {
            linphoneCore.calls.mapNotNull { call ->
                if (call.state == Call.State.Paused || call.state == Call.State.PausedByRemote) {
                    val remoteAddress = call.remoteAddress
                    HeldCallInfo(
                        callId = call.callLog?.callId ?: "",
                        remoteAddress = remoteAddress.asStringUriOnly(),
                        displayName = remoteAddress.displayName?.takeIf { it.isNotEmpty() }
                            ?: remoteAddress.username ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN),
                        number = remoteAddress.username ?: "",
                        duration = call.duration
                    )
                } else {
                    null
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, " [getHeldCalls] Error: ${e.message}", e)
            emptyList()
        }
    }

    /**
     * ANR_FIX: Async version of getHeldCalls() that runs on Core thread.
     * Callback is invoked on main thread with the result.
     */
    fun getHeldCallsAsync(callback: (List<HeldCallInfo>) -> Unit) {
        postOnCoreThread { linphoneCore ->
            val result = try {
                linphoneCore.calls.mapNotNull { call ->
                    if (call.state == Call.State.Paused || call.state == Call.State.PausedByRemote) {
                        val remoteAddress = call.remoteAddress
                        HeldCallInfo(
                            callId = call.callLog?.callId ?: "",
                            remoteAddress = remoteAddress.asStringUriOnly(),
                            displayName = remoteAddress.displayName?.takeIf { it.isNotEmpty() }
                                ?: remoteAddress.username ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN),
                            number = remoteAddress.username ?: "",
                            duration = call.duration
                        )
                    } else {
                        null
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, " [getHeldCallsAsync] Error: ${e.message}", e)
                emptyList()
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(result)
            }
        }
    }

    /**
     * ATTENDED_TRANSFER: Perform attended transfer (transfer with consultation)
     *
     * Transfers the held call to the currently active call.
     * This is the final step of attended transfer after:
     * 1. Receiving call A, answering
     * 2. Making new call B (A goes on hold)
     * 3. Talking to B
     * 4. Pressing transfer → selecting A → this method connects A to B
     *
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * @param heldCallId The callId of the held call to transfer
     *
     *
     */
    fun attendedTransfer(heldCallId: String) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                Log.i(TAG, " [attendedTransfer] Starting attended transfer for held call: $heldCallId")

                // Find the held call
                val heldCall = linphoneCore.calls.find {
                    it.callLog.callId == heldCallId &&
                    (it.state == Call.State.Paused || it.state == Call.State.PausedByRemote)
                }

                if (heldCall == null) {
                    Log.e(TAG, " [attendedTransfer] Held call not found: $heldCallId")
                    return@postOnCoreThread
                }

                Log.i(TAG, " Found held call: ${heldCall.remoteAddress.asStringUriOnly()}")

                // Find the active/current call (the destination)
                val activeCall = linphoneCore.currentCall
                    ?: linphoneCore.calls.firstOrNull {
                        it.state == Call.State.StreamsRunning || it.state == Call.State.Connected
                    }

                if (activeCall == null) {
                    Log.e(TAG, " [attendedTransfer] No active call found for transfer")
                    return@postOnCoreThread
                }

                Log.i(TAG, " Found active call: ${activeCall.remoteAddress.asStringUriOnly()}")

                // Perform attended transfer: transfer heldCall to activeCall
                // This connects the held party (A) to the active party (B)
                Log.i(TAG, " [attendedTransfer] Transferring ${heldCall.remoteAddress.username} to ${activeCall.remoteAddress.username}")

                val result = heldCall.transferToAnother(activeCall)

                if (result == 0) {
                    Log.i(TAG, " [attendedTransfer] Attended transfer initiated successfully")
                } else {
                    Log.e(TAG, " [attendedTransfer] Transfer failed with code: $result")
                }

            } catch (e: Exception) {
                Log.e(TAG, " [attendedTransfer] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * CALLS_LIST: Data class representing any call for UI display
     * Includes status (active, paused, etc.)
     *
     * */
    data class CallInfo(
        val callId: String,
        val remoteAddress: String,
        val displayName: String,
        val number: String,
        val duration: Int, // in seconds
        val isActive: Boolean, // true if StreamsRunning/Connected, false if Paused
        val state: String, // Human-readable state: "Attiva", "In pausa", "In conferenza"
        val isInConference: Boolean = false, // true if call is part of a conference
        val avatarUrl: String? = null // Avatar URL from Call-Info header
    )

    // CACHE_CLEANUP: Removed cache, now reading directly from Core
/**
     * DIRECT_READ: Data class for active call display info
     * Used by CallActivity.refreshCallDisplay() to update UI synchronously
     * */
    data class ActiveCallDisplayInfo(
        val callId: String,
        val displayName: String,
        val displayNumber: String,
        val callState: String,
        val avatarUrl: String?,
        val isConference: Boolean
    )

    /**
     * ACTIVE_CALL_CHECK: Check if there are any active calls
     * Used by VoIPRegistrationService.onTaskRemoved() to decide whether to unregister
     *
     * DEADLOCK_FIX: Now reads from cached value instead of accessing core.calls directly.
     * This avoids deadlock when main thread calls this while CoreThread holds lock.
     * Cache is updated by updateCachedCallState() in onCallStateChanged.
     */
    fun hasActiveCalls(): Boolean {
        // DEADLOCK_FIX: Read from cache - safe to call from any thread
        return cachedHasActiveCalls
    }

    /**
     * ANR_FIX: Async version of hasActiveCalls() that runs on Core thread.
     * Callback is invoked on main thread with the result.
     */
    fun hasActiveCallsAsync(callback: (Boolean) -> Unit) {
        postOnCoreThread { linphoneCore ->
            val result = try {
                linphoneCore.calls.any { call ->
                    call.state != Call.State.End &&
                    call.state != Call.State.Released &&
                    call.state != Call.State.Error
                }
            } catch (e: Exception) {
                Log.e(TAG, " [hasActiveCallsAsync] Error: ${e.message}", e)
                false
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(result)
            }
        }
    }

    /**
     * Get active call display info by reading directly from Core.
     *
     * DEADLOCK_FIX: Made private - must only be called from CoreThread (via
     * getActiveCallDisplayInfoAsync). Previous public access allowed main thread
     * to call this directly, causing deadlock with core.calls access.
     */
    private fun getActiveCallDisplayInfo(): ActiveCallDisplayInfo? {
        val linphoneCore = core ?: return null

        try {
            val allCalls = linphoneCore.calls
            val hasConference = allCalls.any { it.conference != null }

            // Filter out ended calls
            val validCalls = allCalls.filter { call ->
                call.state != Call.State.End &&
                call.state != Call.State.Released &&
                call.state != Call.State.Error
            }

            if (validCalls.isEmpty()) return null

            // Find active, outgoing, or incoming call (in priority order)
            // Priority: Active > Outgoing > Incoming > Paused > Other
            var targetCall: Call? = null
            var targetPriority = 0
            for (call in validCalls) {
                val priority = when (call.state) {
                    Call.State.StreamsRunning, Call.State.Connected,
                    Call.State.Resuming, Call.State.Updating -> 5 // Highest - active call
                    Call.State.OutgoingInit, Call.State.OutgoingProgress,
                    Call.State.OutgoingRinging, Call.State.OutgoingEarlyMedia -> 4 // Outgoing
                    Call.State.IncomingReceived, Call.State.IncomingEarlyMedia -> 3 // Incoming
                    Call.State.Pausing, Call.State.Paused, Call.State.PausedByRemote -> 2 // Paused
                    else -> 1 // Other
                }
                if (priority > targetPriority) {
                    targetCall = call
                    targetPriority = priority
                    if (priority == 5) break // Active call has highest priority, no need to continue
                }
            }

            val call = targetCall ?: validCalls.firstOrNull() ?: return null

            // CONFERENCE_DISPLAY_FIX: Check if this is a conference call
            val isInConference = hasConference && call.conference != null
            val participantCount = if (isInConference) validCalls.size else 0

            // Get display info
            val remoteAddress = call.remoteAddress

            // CONFERENCE_DISPLAY_FIX: Show "Conferenza (N partecipanti)" for conference calls
            var displayName = if (isInConference && participantCount > 1) {
                "${LocalizedStrings.get(context, LocalizedStrings.CONFERENCE)} ($participantCount ${LocalizedStrings.get(context, LocalizedStrings.PARTICIPANTS)})"
            } else {
                remoteAddress.displayName?.takeIf { it.isNotEmpty() }
                    ?: remoteAddress.username
                    ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN)
            }

            // CONTACT_LOOKUP: If displayName starts with "+", try device contacts
            if (displayName.startsWith("+")) {
                val deviceContactName = DeviceContactsHelper.lookupContactName(context, displayName)
                if (deviceContactName != null) {
                    displayName = deviceContactName
                }
            }
            val displayNumber = if (isInConference) "" else (remoteAddress.username ?: "")

            // Get call state string using LocalizedStrings for consistency with CallActivity
            // Note: Pausing state is mapped to ON_HOLD because when returning from a failed
            // second call, the first call may still be in Pausing state
            val callStateStr = when (call.state) {
                Call.State.StreamsRunning, Call.State.Connected ->
                    LocalizedStrings.get(context, LocalizedStrings.CALL_ACTIVE)
                Call.State.Pausing, Call.State.Paused, Call.State.PausedByRemote ->
                    LocalizedStrings.get(context, LocalizedStrings.ON_HOLD)
                Call.State.Resuming ->
                    LocalizedStrings.get(context, LocalizedStrings.RESUMING)
                Call.State.OutgoingInit, Call.State.OutgoingProgress,
                Call.State.OutgoingRinging, Call.State.OutgoingEarlyMedia ->
                    LocalizedStrings.get(context, LocalizedStrings.CALL_IN_PROGRESS)
                Call.State.IncomingReceived, Call.State.IncomingEarlyMedia ->
                    LocalizedStrings.get(context, LocalizedStrings.INCOMING_CALL)
                else -> call.state.name
            }

            // Get avatar URL from cache
            val remoteAddressStr = remoteAddress.asStringUriOnly()
            val avatarUrl = avatarUrlCache[remoteAddressStr]

            return ActiveCallDisplayInfo(
                callId = call.callLog?.callId ?: "",
                displayName = displayName,
                displayNumber = displayNumber,
                callState = callStateStr,
                avatarUrl = avatarUrl,
                isConference = isInConference
            )
        } catch (e: Exception) {
            Log.e(TAG, " [getActiveCallDisplayInfo] Error: ${e.message}", e)
            return null
        }
    }

    /**
     * DEADLOCK_FIX: Async version that runs on CoreThread and returns result via callback on main thread.
     * This avoids deadlock when main thread and core thread both try to access Call objects.
     */
    fun getActiveCallDisplayInfoAsync(callback: (ActiveCallDisplayInfo?) -> Unit) {
        postOnCoreThread { _ ->
            val result = getActiveCallDisplayInfo()
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(result)
            }
        }
    }

    /**
     * HOLD_BUTTON_GSM_FIX: Check if any call is paused (on hold)
     * Returns true if any call is in Paused, PausedByRemote, or Pausing state
     * Used by CallActivity to update pause button on resume after GSM call
     */
    fun isAnyCallPausedAsync(callback: (Boolean) -> Unit) {
        postOnCoreThread { linphoneCore ->
            val isPaused = try {
                linphoneCore.calls.any { call ->
                    call.state == Call.State.Paused ||
                    call.state == Call.State.PausedByRemote ||
                    call.state == Call.State.Pausing
                }
            } catch (e: Exception) {
                Log.e(TAG, " isAnyCallPausedAsync error: ${e.message}", e)
                false
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(isPaused)
            }
        }
    }

    /**
     * BROADCAST_PATTERN: Send current active call info via broadcast
     * CallActivity receives this and updates its UI.
     * Called when call state changes or when CallActivity requests refresh.
     *
     * ANR_FIX: Uses postOnCoreThread to avoid deadlock when called from main thread.
     */
    fun broadcastActiveCallInfo() {
        // Check if core exists first (fast path for no core case)
        if (core == null) {
            val intent = Intent("it.duemilanet.visx.ACTIVE_CALL_INFO")
            intent.setPackage(context.packageName)
            intent.putExtra("has_call", false)
            context.sendBroadcast(intent)
            return
        }

        postOnCoreThread { linphoneCore ->
            try {
                val allCalls = linphoneCore.calls
                val hasConference = allCalls.any { it.conference != null }

                // Filter out ended calls
                val validCalls = allCalls.filter { call ->
                    call.state != Call.State.End &&
                    call.state != Call.State.Released &&
                    call.state != Call.State.Error
                }

                if (validCalls.isEmpty()) {
                    val intent = Intent("it.duemilanet.visx.ACTIVE_CALL_INFO")
                    intent.setPackage(context.packageName)
                    intent.putExtra("has_call", false)
                    context.sendBroadcast(intent)
                    return@postOnCoreThread
                }

                // Find active or outgoing call
                var activeCall: Call? = null
                var outgoingCall: Call? = null
                for (call in validCalls) {
                    when (call.state) {
                        Call.State.StreamsRunning, Call.State.Connected,
                        Call.State.Resuming, Call.State.Updating -> activeCall = call
                        Call.State.OutgoingRinging, Call.State.OutgoingProgress,
                        Call.State.OutgoingInit, Call.State.OutgoingEarlyMedia -> outgoingCall = call
                        else -> {}
                    }
                }

                val intent = Intent("it.duemilanet.visx.ACTIVE_CALL_INFO")
                intent.setPackage(context.packageName)
                intent.putExtra("has_call", true)

                // LOCALIZATION_FIX: Use LocalizedStrings for all call state strings
                if (hasConference) {
                    val conference = validCalls.firstOrNull { it.conference != null }?.conference
                    val participantCount = conference?.participantCount ?: validCalls.size
                    val participantNames = validCalls.map { call ->
                        call.remoteAddress.displayName ?: call.remoteAddress.username ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN)
                    }.joinToString(", ")

                    intent.putExtra("is_conference", true)
                    intent.putExtra("display_name", LocalizedStrings.get(context, LocalizedStrings.CONFERENCE))
                    intent.putExtra("display_number", "$participantCount ${LocalizedStrings.get(context, LocalizedStrings.PARTICIPANTS)}: $participantNames")
                    intent.putExtra("call_state", LocalizedStrings.get(context, LocalizedStrings.CALL_ACTIVE))
                    intent.putExtra("duration", validCalls.firstOrNull()?.duration ?: 0)
                } else {
                    val callToShow = activeCall ?: outgoingCall ?: validCalls.firstOrNull()
                    if (callToShow != null) {
                        val remoteAddress = callToShow.remoteAddress
                        val displayName = remoteAddress.displayName ?: remoteAddress.username ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN)
                        val number = remoteAddress.username ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN)
                        val avatarUrl = extractAvatarUrlFromCallInfo(callToShow)

                        val callStateText = when (callToShow.state) {
                            Call.State.StreamsRunning, Call.State.Connected ->
                                LocalizedStrings.get(context, LocalizedStrings.CALL_ACTIVE)
                            Call.State.Resuming, Call.State.Updating ->
                                LocalizedStrings.get(context, LocalizedStrings.RESUMING)
                            Call.State.OutgoingRinging, Call.State.OutgoingProgress,
                            Call.State.OutgoingEarlyMedia ->
                                LocalizedStrings.get(context, LocalizedStrings.CALL_IN_PROGRESS)
                            Call.State.OutgoingInit ->
                                LocalizedStrings.get(context, LocalizedStrings.CONNECTING)
                            Call.State.Paused, Call.State.PausedByRemote ->
                                LocalizedStrings.get(context, LocalizedStrings.ON_HOLD)
                            Call.State.IncomingReceived ->
                                LocalizedStrings.get(context, LocalizedStrings.INCOMING_CALL)
                            else -> callToShow.state.name
                        }

                        intent.putExtra("is_conference", false)
                        intent.putExtra("display_name", displayName)
                        intent.putExtra("display_number", number)
                        intent.putExtra("call_id", callToShow.callLog?.callId ?: "")
                        intent.putExtra("avatar_url", avatarUrl ?: "")
                        intent.putExtra("call_state", callStateText)
                        intent.putExtra("duration", callToShow.duration)
                    }
                }

                context.sendBroadcast(intent)
                Log.d(TAG, " [BROADCAST] Sent ACTIVE_CALL_INFO")

            } catch (e: Exception) {
                Log.e(TAG, " [BROADCAST] Failed to send active call info: ${e.message}", e)
            }
        }
    }

    /**
     * BROADCAST_PATTERN: Send current audio state (mute/speaker) via broadcast
     * CallActivity receives this and updates button states.
     *
     * ANR_FIX: Uses postOnCoreThread to avoid deadlock when called from main thread.
     * Previously this accessed core.currentCall and linphoneCore.outputAudioDevice
     * directly from main thread, causing ANR when Core Thread was also accessing
     * Linphone objects (e.g., during call setup).
     */
    fun broadcastAudioState() {
        postOnCoreThread { linphoneCore ->
            try {
                // GLOBAL_MUTE: Use isGlobalMuted for global mute state
                // Previously used currentCall?.microphoneMuted which was per-call
                val isMuted = isGlobalMuted

                // MIUI_FALLBACK: Check both Linphone and AudioManager for speaker state
                // On MIUI devices, Linphone device might not reflect actual state
                val linphoneSpeaker = linphoneCore.outputAudioDevice?.type == org.linphone.core.AudioDevice.Type.Speaker
                val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
                val audioManagerSpeaker = audioManager.isSpeakerphoneOn

                // Use AudioManager as source of truth if Telecom is not available
                val isSpeaker = if (!TelecomHelper.isTelecomAudioAvailable()) {
                    audioManagerSpeaker
                } else {
                    linphoneSpeaker
                }

                // DEADLOCK_FIX: Update cached speaker state on CoreThread
                cachedSpeakerActive = linphoneSpeaker

                val intent = Intent("it.duemilanet.visx.AUDIO_STATE_CHANGED")
                intent.setPackage(context.packageName)
                intent.putExtra("is_muted", isMuted)
                intent.putExtra("is_speaker", isSpeaker)
                context.sendBroadcast(intent)
                Log.d(TAG, " [BROADCAST] Sent AUDIO_STATE_CHANGED: muted=$isMuted (global), speaker=$isSpeaker (linphone=$linphoneSpeaker, audioManager=$audioManagerSpeaker)")

            } catch (e: Exception) {
                Log.e(TAG, " [BROADCAST] Failed to send audio state: ${e.message}", e)
            }
        }
    }

    // CACHE_CLEANUP: Removed ActiveCallDisplayInfo data class and getActiveCallDisplayInfo()
    // Now using broadcastActiveCallInfo() which sends data via Intent extras

    /**
     * CALLS_LIST: Switch to a specific call (resume it, pause others)
     *
     * Resumes the specified call and pauses all other calls.
     * Used when user taps on a paused call in the calls list.
     *
     * CORE_THREAD_PATTERN: This method posts to Core thread and returns immediately.
     * The actual operation happens asynchronously on LinphoneCoreThread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * @param callId The callId of the call to switch to
     *
     * *
     */
    fun switchToCall(callId: String) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                Log.i(TAG, " [switchToCall] Switching to call: $callId")

                // Find the target call
                val targetCall = linphoneCore.calls.find { it.callLog.callId == callId }

                if (targetCall == null) {
                    Log.e(TAG, " [switchToCall] Call not found: $callId")
                    return@postOnCoreThread
                }

                val targetState = targetCall.state
                Log.i(TAG, " Target call state: $targetState")

                // If target is already active, nothing to do
                if (targetState == Call.State.StreamsRunning || targetState == Call.State.Connected) {
                    Log.i(TAG, " [switchToCall] Call is already active")
                    return@postOnCoreThread
                }

                // If target is paused, resume it (this automatically pauses others)
                if (targetState == Call.State.Paused || targetState == Call.State.PausedByRemote) {
                    Log.i(TAG, "▶️ [switchToCall] Resuming paused call")
                    val result = targetCall.resume()

                    if (result == 0) {
                        Log.i(TAG, " [switchToCall] Call resumed successfully")

                        // CALL_RESUMED_BROADCAST: Notify CallActivity to refresh display
                        try {
                            val remoteAddress = targetCall.remoteAddress
                            val resumedName = remoteAddress.displayName ?: remoteAddress.username ?: "Unknown"
                            val resumedNumber = remoteAddress.username ?: ""
                            val resumedIntent = android.content.Intent("it.duemilanet.visx.CALL_RESUMED")
                            resumedIntent.setPackage(context.packageName)
                            resumedIntent.putExtra("caller_name", resumedName)
                            resumedIntent.putExtra("caller_number", resumedNumber)
                            resumedIntent.putExtra("call_id", targetCall.callLog?.callId)
                            context.sendBroadcast(resumedIntent)
                            Log.i(TAG, " Broadcast CALL_RESUMED: $resumedName")
                        } catch (e: Exception) {
                            Log.e(TAG, " Failed to broadcast CALL_RESUMED: ${e.message}", e)
                        }
                    } else {
                        Log.e(TAG, " [switchToCall] Resume failed with code: $result")
                    }
                } else {
                    Log.w(TAG, "️ [switchToCall] Call is in unexpected state: $targetState")
                }

            } catch (e: Exception) {
                Log.e(TAG, " [switchToCall] Exception: ${e.message}", e)
            }
        }
    }

    /**
     * CALLS_LIST: Start a conference with all current calls
     *
     * Merges all active/paused calls into a conference call.
     * Uses Linphone's local conference feature.
     *
     * CORE_THREAD_PATTERN: This method posts to Core thread and returns immediately.
     * The actual operation happens asynchronously on LinphoneCoreThread.
     * LINPHONE_LIVEDATA_PATTERN: Fire-and-forget, no return value.
     *
     * *
     */
    fun startConference() {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                val callsCount = linphoneCore.callsNb
                Log.i(TAG, " [startConference] Starting conference with $callsCount call(s)")

                if (callsCount < 2) {
                    Log.w(TAG, "️ [startConference] Need at least 2 calls for conference")
                    return@postOnCoreThread
                }

                // Get all calls FIRST before creating conference
                val allCalls = linphoneCore.calls
                Log.i(TAG, " Found ${allCalls.size} calls:")
                for ((index, call) in allCalls.withIndex()) {
                    val addr = call.remoteAddress?.asStringUriOnly() ?: "unknown"
                    val state = call.state.name
                    Log.i(TAG, " [$index] $addr - State: $state")
                }

                // Create conference params - matching linphone-android approach
                val conferenceParams = linphoneCore.createConferenceParams(null)
                conferenceParams.isVideoEnabled = false  // Audio only
                conferenceParams.subject = LocalizedStrings.get(context, LocalizedStrings.CONFERENCE)

                Log.i(TAG, " Creating local conference with params:")
                Log.i(TAG, " - Video enabled: ${conferenceParams.isVideoEnabled}")
                Log.i(TAG, " - Subject: ${conferenceParams.subject}")

                // Create a local conference (like linphone-android does)
                val conference = linphoneCore.createConferenceWithParams(conferenceParams)

                if (conference == null) {
                    Log.e(TAG, " [startConference] Failed to create conference - createConferenceWithParams returned null")
                    return@postOnCoreThread
                }

                Log.i(TAG, " Conference created, ID: ${conference.conferenceAddress?.asStringUriOnly() ?: "local"}")
                Log.i(TAG, " Adding ${allCalls.size} calls to conference...")

                // Add ALL calls to the conference at once using addParticipants
                conference.addParticipants(allCalls)

                // Log conference state after adding
                Log.i(TAG, " Conference participants count: ${conference.participantCount}")
                Log.i(TAG, " Conference state: ${conference.state.name}")

                Log.i(TAG, " [startConference] Conference started")

            } catch (e: Exception) {
                Log.e(TAG, " [startConference] Exception: ${e.message}", e)
                e.printStackTrace()
            }
        }
    }

    /**
     * CALL_ACTIVITY_AUTO_CLOSE: Add listener for call state changes
     * */
    fun addCallStateListener(listener: CallStateListener) {
        synchronized(callStateListeners) {
            if (!callStateListeners.contains(listener)) {
                callStateListeners.add(listener)
                Log.i(TAG, " Added call state listener: ${listener.javaClass.simpleName}")
            }
        }
    }

    /**
     * CALL_ACTIVITY_AUTO_CLOSE: Remove listener for call state changes
     * */
    fun removeCallStateListener(listener: CallStateListener) {
        synchronized(callStateListeners) {
            callStateListeners.remove(listener)
            Log.i(TAG, " Removed call state listener: ${listener.javaClass.simpleName}")
        }
    }

    /**
     * CALL_ACTIVITY_AUTO_CLOSE: Notify all listeners that call has ended
     *
     */
    private fun notifyCallEnded(reason: String? = null, errorCode: Int = 0) {
        // DEADLOCK_FIX: Copy listeners OUTSIDE synchronized block before calling them
        // Problem: notifyCallEnded() is called from Core thread, holds callStateListeners lock,
        // then calls listener.onCallEnded() which does runOnUiThread { finish() }.
        // finish() triggers onDestroy() which calls removeCallStateListener() needing the same lock.
        // Result: Core thread waits for UI thread, UI thread waits for Core thread = DEADLOCK
        // Solution: Copy list while holding lock, release lock, then call listeners
        val listenersCopy: List<CallStateListener>
        synchronized(callStateListeners) {
            listenersCopy = callStateListeners.toList()
        }
        // Now call listeners WITHOUT holding the lock
        listenersCopy.forEach { listener ->
            try {
                listener.onCallEnded(reason, errorCode)
                Log.i(TAG, " Notified listener: ${listener.javaClass.simpleName} (reason=$reason, code=$errorCode)")
            } catch (e: Exception) {
                Log.e(TAG, " Error notifying listener: ${e.message}", e)
            }
        }
    }

    /**
     * CALL_ERROR_DETAILS: Notify listeners and send broadcast about call error
     *
     */
    private fun notifyCallError(message: String, errorCode: Int, errorReason: String) {
        Log.i(TAG, " Broadcasting call error: $message (code: $errorCode)")

        // PENDING_ERROR_FIX: Store the error for CallActivity to check after registration
        // This handles the race condition where call ends before CallActivity finishes onCreate
        synchronized(pendingErrorLock) {
            pendingCallError = PendingCallError(message, errorCode, errorReason)
            Log.d(TAG, " Stored pending call error for late receivers")
        }

        // Send broadcast for CallActivity to show error message
        // RECEIVER_NOT_EXPORTED_FIX: Must set package for receivers registered with RECEIVER_NOT_EXPORTED on Android 13+
val intent = android.content.Intent("it.duemilanet.visx.CALL_ERROR")
        intent.setPackage(context.packageName)  // Required for RECEIVER_NOT_EXPORTED
        intent.putExtra("error_message", message)
        intent.putExtra("error_code", errorCode)
        intent.putExtra("error_reason", errorReason)
        context.sendBroadcast(intent)
    }

    /**
     * Get and clear pending call error.
     * CallActivity should call this after registering receivers to check for missed errors.
     * Returns null if no pending error or if error is stale (older than 5 seconds).
     */
    fun getPendingCallError(): PendingCallError? {
        synchronized(pendingErrorLock) {
            val error = pendingCallError
            pendingCallError = null  // Clear after reading

            if (error == null) return null

            // Only return if error is recent (within 5 seconds)
            val age = System.currentTimeMillis() - error.timestamp
            if (age > 5000) {
                Log.d(TAG, " Pending error too old (${age}ms), discarding")
                return null
            }

            Log.i(TAG, " Returning pending call error: ${error.message} (age: ${age}ms)")
            return error
        }
    }

    /**
     * MISSED_CALLS_NOTIFICATION: Show or update the missed calls notification
     *
     * This creates a single notification that shows "Chiamata persa" for 1 call
     * or "X chiamate perse" for multiple calls. The notification:
     * - Uses a fixed ID so it updates instead of creating new ones
     * - Shows the caller name/number for single missed call
     * - Opens MainActivity (WebView) when tapped
     * - Updates the app icon badge with the count
     *
     * @param callerName Display name of the last missed caller
     * @param callerNumber Phone number of the last missed caller
     */
    private fun showMissedCallNotification(callerName: String, callerNumber: String) {
        try {
            // Increment the missed call count and get new total
            val missedCount = secureStorage.incrementMissedCallCount()

            Log.i(TAG, " [MISSED] Showing notification: count=$missedCount, caller=$callerName ($callerNumber)")

            // Build notification title and content
            val title: String
            val content: String

            if (missedCount == 1) {
                // Single missed call: "Chiamata persa"
                title = LocalizedStrings.get(context, LocalizedStrings.MISSED_CALLS_SINGLE)
                content = if (callerName.isNotEmpty() && callerName != callerNumber) {
                    "$callerName ($callerNumber)"
                } else {
                    callerNumber
                }
            } else {
                // Multiple missed calls: "X chiamate perse"
                title = "$missedCount ${LocalizedStrings.get(context, LocalizedStrings.MISSED_CALLS_MULTIPLE)}"
                // Show last caller info
                content = if (callerName.isNotEmpty() && callerName != callerNumber) {
                    "$callerName ($callerNumber)"
                } else {
                    callerNumber
                }
            }

            // Intent to open MainActivity when notification is tapped
            val mainIntent = android.content.Intent(context, MainActivity::class.java).apply {
                flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK or
                        android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("from_missed_calls", true)
            }

            val pendingIntent = android.app.PendingIntent.getActivity(
                context,
                VoIPRegistrationService.MISSED_CALLS_NOTIFICATION_ID,
                mainIntent,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
            )

            // Build the notification
            // Use Android system icon for missed calls (available on all Android versions)
            val notification = androidx.core.app.NotificationCompat.Builder(context, VoIPRegistrationService.MISSED_CALLS_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_notify_missed_call)
                .setContentTitle(title)
                .setContentText(content)
                .setContentIntent(pendingIntent)
                .setAutoCancel(true)  // Dismiss when tapped
                .setNumber(missedCount)  // Badge number for Android 8+
                .setPriority(androidx.core.app.NotificationCompat.PRIORITY_DEFAULT)
                .setCategory(androidx.core.app.NotificationCompat.CATEGORY_MISSED_CALL)
                .setVisibility(androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC)
                .build()

            // Show the notification (same ID = update existing)
            val notificationManager = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
            notificationManager.notify(VoIPRegistrationService.MISSED_CALLS_NOTIFICATION_ID, notification)

            Log.i(TAG, " [MISSED] Notification shown: $title - $content")

        } catch (e: Exception) {
            Log.e(TAG, " [MISSED] Failed to show notification: ${e.message}", e)
        }
    }

    // ========================================================================
    // CALL_HISTORY_SYNC: Track and save calls to SecureStorage for WebView sync
// ========================================================================

    /**
     * Track a new call for history (called on IncomingReceived or OutgoingRinging)
     * Stores metadata in memory until call ends, then saves to SecureStorage
     */
    private fun trackCallForHistory(call: Call, callType: String) {
        try {
            val sipCallIdNullable = call.callLog.callId
            if (sipCallIdNullable.isNullOrEmpty()) {
                Log.w(TAG, " [HISTORY] Cannot track call: no callId")
                return
            }
            // Explicitly assign to non-null after null check (smart cast doesn't always work)
            val sipCallId: String = sipCallIdNullable

            val remoteAddress = call.remoteAddress
            var remoteNumber = remoteAddress.username ?: "Unknown"
            var displayName = remoteAddress.displayName ?: ""

            // PRESERVE_ORIGINAL_NUMBER: For outgoing calls, use original number (without "0" prefix) if available
            // This ensures call history shows the number user dialed, not the processed one
            // DON'T consume pendingOriginalNumber - it may be needed for multiple events from same call
            // Only use if it was set recently (within 5 seconds) to avoid using stale values
            if (callType == "outgoing") {
                val now = System.currentTimeMillis()
                val isRecent = (now - pendingOriginalNumberTimestamp) < 5000
                if (pendingOriginalNumber != null && isRecent) {
                    // DUPLICATE_PREVENTION: Check if we already have a RECENT entry with this original number
                    // This prevents creating duplicate entries when Linphone fires multiple events (~200ms apart)
                    // But allows tracking separate calls to the same number (which would be >1 second apart)
                    val recentDuplicateThreshold = 1000L // 1 second
                    val alreadyTracked = activeCallsForHistory.values.any {
                        it.number == pendingOriginalNumber &&
                        it.type == "outgoing" &&
                        (now / 1000 - it.startTime) < (recentDuplicateThreshold / 1000)
                    }
                    if (alreadyTracked) {
                        Log.i(TAG, " [HISTORY] Skipping duplicate tracking for: $pendingOriginalNumber (already tracked within ${recentDuplicateThreshold}ms)")
                        return
                    }
                    Log.i(TAG, " [HISTORY] Using original number: $pendingOriginalNumber (instead of processed: $remoteNumber)")
                    remoteNumber = pendingOriginalNumber!!
                    // Don't clear pendingOriginalNumber here - may be needed for subsequent events
                }

                // OUTGOING_DISPLAYNAME_FIX: For outgoing calls, only keep displayName if it's different
                // from the dialed number (meaning it was resolved by the SIP server)
                // If displayName equals the number, clear it - Angular will resolve it locally
                // This applies to both WebView and native-initiated calls
                if (displayName.isNotEmpty() && displayName == remoteNumber) {
                    Log.i(TAG, " [HISTORY] Clearing displayName (same as number: $displayName)")
                    displayName = ""
                }
            }

            // CALL_HISTORY_SYNC: Get line info - try from stored values first, then read from SecureStorage
var lineNumber = currentLineNumber
            var lineName = currentLineName

            // If not yet loaded, try to read from SecureStorage now (ANR_FIX: use cached instance)
            if (lineNumber == "Unknown") {
                try {
                    val credsJson = secureStorage.getCredentials()
                    if (credsJson.isNotEmpty()) {
                        val creds = org.json.JSONObject(credsJson)
                        val phonesArray = creds.optJSONArray("phones")
                        if (phonesArray != null && phonesArray.length() > 0) {
                            val phone = phonesArray.getJSONObject(0)
                            val phoneLineNumber = phone.optString("lineNumber", "")
                            val phoneLineName = phone.optString("lineName", "")
                            if (phoneLineNumber.isNotEmpty()) {
                                lineNumber = phoneLineNumber
                                lineName = if (phoneLineName.isNotEmpty()) phoneLineName else "Linea $phoneLineNumber" // Cache for future calls
                                currentLineNumber = lineNumber
                                currentLineName = lineName
                                Log.i(TAG, " [HISTORY] Loaded line info from SecureStorage: $lineNumber / $lineName")
                            }
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, " [HISTORY] Could not read line info from SecureStorage: ${e.message}")
                }
            }

            // Generate unique ID for this call record
            val uniqueId = "${System.currentTimeMillis()}_${sipCallId.hashCode()}" // Current time in seconds
            val startTime = System.currentTimeMillis() / 1000

            val callInfo = ActiveCallInfo(
                id = uniqueId,
                callId = sipCallId,
                number = remoteNumber,
                startTime = startTime,
                type = callType,
                lineName = lineName,
                lineNumber = lineNumber,
                displayName = displayName,
                wasConnected = false
            )

            activeCallsForHistory[sipCallId] = callInfo
            Log.i(TAG, " [HISTORY] Tracking $callType call: $uniqueId ($remoteNumber)")
        } catch (e: Exception) {
            Log.e(TAG, " [HISTORY] Failed to track call: ${e.message}", e)
        }
    }

    /**
     * Save a call to SecureStorage when it ends
     * Calculates duration and determines outcome based on call state
     */
    private fun saveCallToHistory(call: Call, errorCode: Int) {
        try {
            val sipCallId = call.callLog.callId ?: ""
            if (sipCallId.isEmpty()) {
                Log.w(TAG, " [HISTORY] Cannot save call: no callId")
                return
            }

            val callInfo = activeCallsForHistory.remove(sipCallId)

            if (callInfo == null) {
                Log.w(TAG, " [HISTORY] No tracked call found for: $sipCallId")
                return
            }

            // Calculate duration (only if call was connected)
            val endTime = System.currentTimeMillis() / 1000
            val duration = if (callInfo.wasConnected) {
                (endTime - callInfo.startTime).toInt()
            } else {
                null
            }

            // Determine outcome based on call state and error code
            // CALL_HISTORY_FIX: Fixed 487 handling - different meaning for incoming vs outgoing
            // For OUTGOING 487: we cancelled the call → no outcome needed
            // For INCOMING 487: caller gave up waiting → missed call
val outcome: String? = when {
                callInfo.wasConnected -> null  // Normal call, no special outcome
                errorCode == 486 -> "busy"
                errorCode == 603 -> "rejected"
                errorCode == 487 && callInfo.type == "outgoing" -> null  // We cancelled outgoing call
                errorCode == 487 && callInfo.type == "incoming" -> "missed" // Caller gave up waiting
                errorCode == 480 || errorCode == 408 -> "not_answered"
                callInfo.type == "incoming" && !callInfo.wasConnected -> "missed"
                callInfo.type == "outgoing" && !callInfo.wasConnected -> "not_answered"
                else -> null
            }

            // Build JSON for the call
            val callJson = org.json.JSONObject().apply {
                put("id", callInfo.id)
                put("callId", callInfo.callId)
                put("number", callInfo.number)
                put("time", callInfo.startTime)
                put("type", callInfo.type)
                put("lineName", callInfo.lineName)
                put("lineNumber", callInfo.lineNumber)
                put("displayName", callInfo.displayName)
                if (duration != null) {
                    put("duration", duration)
                }
                if (outcome != null) {
                    put("outcome", outcome)
                }
            }

            // MULTI_PROCESS_FIX: Only LinphoneManager saves to SecureStorage!
            // MainActivity must NOT save (removed from broadcast receiver) to avoid duplicates.
            // Both processes access the same file on disk.
val saved = secureStorage.addCallToHistory(callJson.toString())

            if (saved) {
                Log.i(TAG, " [HISTORY] Call saved: ${callInfo.id} (${callInfo.type}, duration: ${duration ?: 0}s, outcome: $outcome)")

                // MISSED_CALLS_NOTIFICATION: Show notification for missed calls
if (outcome == "missed") {
                    showMissedCallNotification(callInfo.displayName, callInfo.number)
                }

                // CALL_HISTORY_CROSS_PROCESS_FIX: Send broadcast with FULL call data to main process
                // The previous approach (MainActivity.notifyCallHistoryUpdated()) didn't work because:
                // - LinphoneManager runs in :call process
                // - MainActivity runs in main process
                // - EncryptedSharedPreferences is NOT shared between processes
                // Solution: Send the full call JSON so main process can save it in its own SecureStorage
try {
                    val intent = Intent("it.duemilanet.visx.CALL_HISTORY_UPDATED").apply {
                        setPackage(context.packageName)
                        // Send full call JSON so main process can save it
                        putExtra("callJson", callJson.toString())
                        // Also send individual fields for logging/display
                        putExtra("callId", callInfo.id)
                        putExtra("callType", callInfo.type)
                        putExtra("callerNumber", callInfo.number)
                        putExtra("callerName", callInfo.displayName)
                    }
                    context.sendBroadcast(intent)
                    Log.i(TAG, " [HISTORY] Sent CALL_HISTORY_UPDATED broadcast with full call data to main process")
                } catch (e: Exception) {
                    Log.w(TAG, "️ [HISTORY] Could not send broadcast: ${e.message}")
                }
            } else {
                Log.e(TAG, " [HISTORY] Failed to save call to SecureStorage")
            }
        } catch (e: Exception) {
            Log.e(TAG, " [HISTORY] Failed to save call: ${e.message}", e)
        }
    }

    /**
     * LINPHONE_INTEGRATION: Shutdown Linphone Core
     * CORE_THREAD_PATTERN: Posts Core operations to Core thread.
     */
    fun shutdown() {
        Log.i(TAG, " Shutting down Linphone SDK...")

        // LINPHONE_OFFICIAL_FIX: Unregister Android AudioDeviceCallback
        // This can run on any thread
        try {
            audioManager.unregisterAudioDeviceCallback(androidAudioDeviceCallback)
            Log.i(TAG, " Android AudioDeviceCallback unregistered")
        } catch (e: Exception) {
            Log.w(TAG, "️ Failed to unregister AudioDeviceCallback: ${e.message}")
        }

        // CORE_THREAD_PATTERN: Post Core operations to Core thread
        postOnCoreThread { linphoneCore ->
            try {
                // LINPHONE_INTEGRATION: Deregistra tutti gli account
                // Note: unregisterAll also uses postOnCoreThread but since we're already on Core thread,
                // we call the internal logic directly
                linphoneCore.accountList.forEach { account ->
                    try {
                        val originalParams = account.params
                        if (originalParams != null) {
                            val params = originalParams.clone()
                            params.setRegisterEnabled(false)
                            account.params = params
                            Log.i(TAG, " Unregistering: ${originalParams.identityAddress?.asStringUriOnly()}")
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, " Error unregistering account: ${e.message}")
                    }
                }

                // LINPHONE_INTEGRATION: Rimuovi listener
                linphoneCore.removeListener(coreListener)

                // LINPHONE_INTEGRATION: Ferma core
                linphoneCore.stop()

                core = null
                currentAccount = null

                Log.i(TAG, " Linphone SDK shutdown complete")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to shutdown Linphone: ${e.message}", e)
            }
        }

        // Stop the Core handler thread after posting shutdown
        coreHandlerThread?.quitSafely()
        coreHandlerThread = null
        coreThreadHandler = null
    }

    /**
     * LINPHONE_INTEGRATION: Handler per chiamate incoming
     *
     * Quando Linphone riceve un INVITE SIP:
     * 1. Estrae info chiamante dall'INVITE (username, display name)
     * 2. Report incoming call a Telecom Framework (con dati reali dall'INVITE)
     * 3. Lancia CallActivity per mostrare UI chiamata
     * 4. Invia broadcast a MainActivity per evento Tauri
     *
     *
     * Uses real caller data from SIP INVITE headers
     */
    private fun handleIncomingCall(call: Call) {
        try {
            val remoteAddress = call.remoteAddress
            val callerId = remoteAddress.username ?: "Unknown"
            var callerName = remoteAddress.displayName ?: callerId
            val sipCallId = call.callLog.callId ?: "unknown"

            // CONTACT_LOOKUP: If displayName starts with "+", server didn't resolve it
            // Try to find contact name from device contacts (like iOS)
            if (callerName.startsWith("+")) {
                val deviceContactName = DeviceContactsHelper.lookupContactName(context, callerName)
                if (deviceContactName != null) {
                    Log.i(TAG, " Device contact found: '$deviceContactName' for '$callerName'")
                    callerName = deviceContactName
                }
            }
            // SMART_REGISTRATION: Mark call as push-initiated if WebView is not in foreground
            // This is used to determine whether to unregister after call ends
if (!isWebViewInForeground) {
                Log.i(TAG, " [SMART_REG] Incoming call while WebView NOT in foreground - marking as push-initiated")
                isPushInitiatedCall = true
            } else {
                Log.i(TAG, " [SMART_REG] Incoming call while WebView in foreground - NOT a push call")
                isPushInitiatedCall = false
            }

            Log.i(TAG, " Handling incoming call:")
            Log.i(TAG, " Caller ID: $callerId")
            Log.i(TAG, " Caller Name: $callerName")
            Log.i(TAG, " SIP Call ID: $sipCallId")

            // Start loop vibration for incoming call
            VibrationHelper.startVibration(context)

            // CALL_INFO_AVATAR: Extract avatar URL from Call-Info header
val avatarUrl = extractAvatarUrlFromCallInfo(call)
            if (avatarUrl != null) {
                Log.i(TAG, " Avatar URL: $avatarUrl")
            }

            // ANDROID_VIS_APP: Generate UUID for call tracking
            val callUUID = java.util.UUID.randomUUID().toString()

            // CRITICAL FIX: Report incoming call to Telecom Framework
            // This enables Telecom audio flows and automatic audio device switching
try {
                TelecomHelper.reportIncomingCall(
                    context = context,
                    callUUID = callUUID,
                    sipCallId = sipCallId,
                    callerName = callerName,
                    callerId = callerId
                )
                Log.i(TAG, " Incoming call reported to Telecom Framework")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to report call to Telecom: ${e.message}", e)
            }

            // CRITICAL FIX: Always start VoIPRegistrationService when INVITE arrives
            // Case 1 (from push): Service already running → onStartCommand handles incoming call
            // Case 2 (app registered): Service NOT running → we start it now to show UI
            // VoIPRegistrationService is a Foreground Service with BAL permissions
val keyguardManager = context.getSystemService(android.content.Context.KEYGUARD_SERVICE) as android.app.KeyguardManager
            val isScreenLocked = keyguardManager.isKeyguardLocked

            Log.i(TAG, " Screen locked: $isScreenLocked")
            Log.i(TAG, " Starting VoIPRegistrationService to handle incoming call UI")

            try {
                // Start VoIPRegistrationService with call data
                // Service will handle showing notification + CallActivity
                // If service already running (from push), onStartCommand will handle the new INVITE
                val serviceIntent = android.content.Intent(context, VoIPRegistrationService::class.java).apply {
                    putExtra("call_id", sipCallId)
                    putExtra("call_uuid", callUUID)
                    putExtra("caller_name", callerName)
                    putExtra("caller_number", callerId)
                    putExtra("show_incoming_call", true)  // Tell service to show UI immediately

                    // CALL_INFO_AVATAR: Pass avatar URL to service
if (avatarUrl != null) {
                        putExtra("avatar_url", avatarUrl)
                    }
                }

                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                    context.startForegroundService(serviceIntent)
                } else {
                    context.startService(serviceIntent)
                }

                Log.i(TAG, " VoIPRegistrationService start requested - will show incoming call UI")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to start VoIPRegistrationService: ${e.message}", e)
            }

            // ANDROID_VIS_APP: VoIPRegistrationService will remain active during call
            // and stop when call ends (in Call.State.Released handler)
            Log.i(TAG, "️ Incoming call handling completed")

            // LINPHONE_INTEGRATION: Invia evento a MainActivity/Tauri
            sendIncomingCallEvent(call, callerName)

        } catch (e: Exception) {
            Log.e(TAG, " Failed to handle incoming call: ${e.message}", e)
        }
    }

    // CACHE_CLEANUP: Removed getRegistrationState() - not used externally

    /**
     * LINPHONE_INTEGRATION: Controlla e registra una linea specifica
     *
     * Verifica se la linea (identificata dal numero) è già registrata.
     * Se non lo è, tenta di registrarla leggendo le credenziali da SecureStorage.
     *
     * BROADCAST_PATTERN: Reads account state directly from Core.
     * If account needs re-registration, posts to Core thread asynchronously.
     *
     * @param lineNumber Line number to check/register
     * @return "registered" | "not_registered" | "registering"
     */
    // DEADLOCK_FIX: Runs entirely on CoreThread to avoid accessing core.accountList from Service thread
    fun checkAndRegisterLine(lineNumber: String) {
        Log.i(TAG, " [checkAndRegisterLine] Checking line: $lineNumber")

        postOnCoreThread { linphoneCore ->
            try {
                // Find account with matching username
                val account = linphoneCore.accountList.firstOrNull { acc ->
                    acc.params?.identityAddress?.username == lineNumber
                }

                if (account == null) {
                    Log.i(TAG, " [checkAndRegisterLine] Account not found for $lineNumber")
                    return@postOnCoreThread
                }

                // Get state from account
                val stateString = when (account.state) {
                    RegistrationState.Ok -> "registered"
                    RegistrationState.Progress, RegistrationState.Refreshing -> "registering"
                    else -> "not_registered"
                }

                Log.i(TAG, " [checkAndRegisterLine] Account state for $lineNumber: $stateString")

                // If not registered, try to re-register
                if (stateString == "not_registered") {
                    Log.i(TAG, " [checkAndRegisterLine] Attempting re-registration...")
                    val originalParams = account.params
                    if (originalParams != null) {
                        val clonedParams = originalParams.clone()
                        clonedParams.setRegisterEnabled(true)
                        account.params = clonedParams
                    }
                    linphoneCore.refreshRegisters()
                    Log.i(TAG, " [checkAndRegisterLine] Re-registration triggered for $lineNumber")
                }
            } catch (e: Exception) {
                Log.e(TAG, " [checkAndRegisterLine] Error: ${e.message}", e)
            }
        }
    }


    // CACHE_CLEANUP: Removed getCurrentCall() and hasActiveCall() - use broadcastActiveCallInfo()

    /**
     * DIRECT_READ: Get all current calls for CallsListActivity
     * Reads directly from Core (thread-safe when called from main thread).
     * Returns list of CallInfo for UI display.
     * @deprecated Use getAllCallsAsync() to avoid ANR
     * */
    // DEADLOCK_FIX: Made private - use getAllCallsAsync() to safely access from any thread
    private fun getAllCalls(): List<CallInfo> {
        val linphoneCore = core ?: return emptyList()

        return try {
            val allCalls = linphoneCore.calls
            allCalls.mapNotNull { call ->
                if (call.state == Call.State.End ||
                    call.state == Call.State.Released ||
                    call.state == Call.State.Error) {
                    return@mapNotNull null
                }

                val remoteAddress = call.remoteAddress
                val callId = call.callLog?.callId ?: ""
                // DISPLAY_NUMBER_FIX: Remove leading "0" prefix added for external calls
                val rawNumber = remoteAddress.username ?: ""
                val number = if (rawNumber.startsWith("0") && rawNumber.length > lineDigits + 1) {
                    rawNumber.substring(1)
                } else {
                    rawNumber
                }
                // Use cleaned number as fallback for displayName
                val displayName = remoteAddress.displayName?.takeIf { it.isNotEmpty() }
                    ?: number
                    ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN)
                val duration = call.duration
                val isInConference = call.conference != null
                val avatarUrl = avatarUrlCache[remoteAddress.asStringUriOnly()]

                val isActive = when (call.state) {
                    Call.State.StreamsRunning, Call.State.Connected,
                    Call.State.Resuming, Call.State.Updating -> true
                    else -> false
                }

                val stateStr = when {
                    isInConference -> LocalizedStrings.get(context, LocalizedStrings.IN_CONFERENCE)
                    call.state == Call.State.StreamsRunning || call.state == Call.State.Connected -> LocalizedStrings.get(context, LocalizedStrings.ACTIVE)
                    call.state == Call.State.Paused || call.state == Call.State.PausedByRemote -> LocalizedStrings.get(context, LocalizedStrings.PAUSED)
                    call.state == Call.State.Resuming -> LocalizedStrings.get(context, LocalizedStrings.RESUMING)
                    call.state == Call.State.Pausing -> LocalizedStrings.get(context, LocalizedStrings.ON_HOLD) + "..."
                    else -> call.state.name
                }

                CallInfo(
                    callId = callId,
                    remoteAddress = remoteAddress.asStringUriOnly(),
                    displayName = displayName,
                    number = number,
                    duration = duration,
                    isActive = isActive,
                    state = stateStr,
                    isInConference = isInConference,
                    avatarUrl = avatarUrl
                )
            }
        } catch (e: Exception) {
            Log.e(TAG, " [getAllCalls] Error: ${e.message}", e)
            emptyList()
        }
    }

    /**
     * ANR_FIX: Async version of getAllCalls() that runs on Core thread.
     * Callback is invoked on main thread with the result.
     */
    fun getAllCallsAsync(callback: (List<CallInfo>) -> Unit) {
        postOnCoreThread { linphoneCore ->
            val result = try {
                val allCalls = linphoneCore.calls
                allCalls.mapNotNull { call ->
                    if (call.state == Call.State.End ||
                        call.state == Call.State.Released ||
                        call.state == Call.State.Error) {
                        return@mapNotNull null
                    }

                    val remoteAddress = call.remoteAddress
                    val callId = call.callLog?.callId ?: ""
                    val rawNumber = remoteAddress.username ?: ""
                    val number = if (rawNumber.startsWith("0") && rawNumber.length > lineDigits + 1) {
                        rawNumber.substring(1)
                    } else {
                        rawNumber
                    }
                    val displayName = remoteAddress.displayName?.takeIf { it.isNotEmpty() }
                        ?: number
                        ?: LocalizedStrings.get(context, LocalizedStrings.UNKNOWN)
                    val duration = call.duration
                    val isInConference = call.conference != null
                    val avatarUrl = avatarUrlCache[remoteAddress.asStringUriOnly()]

                    val isActive = when (call.state) {
                        Call.State.StreamsRunning, Call.State.Connected,
                        Call.State.Resuming, Call.State.Updating -> true
                        else -> false
                    }

                    val stateStr = when {
                        isInConference -> LocalizedStrings.get(context, LocalizedStrings.IN_CONFERENCE)
                        call.state == Call.State.StreamsRunning || call.state == Call.State.Connected -> LocalizedStrings.get(context, LocalizedStrings.ACTIVE)
                        call.state == Call.State.Paused || call.state == Call.State.PausedByRemote -> LocalizedStrings.get(context, LocalizedStrings.PAUSED)
                        call.state == Call.State.Resuming -> LocalizedStrings.get(context, LocalizedStrings.RESUMING)
                        call.state == Call.State.Pausing -> LocalizedStrings.get(context, LocalizedStrings.ON_HOLD) + "..."
                        else -> call.state.name
                    }

                    CallInfo(
                        callId = callId,
                        remoteAddress = remoteAddress.asStringUriOnly(),
                        displayName = displayName,
                        number = number,
                        duration = duration,
                        isActive = isActive,
                        state = stateStr,
                        isInConference = isInConference,
                        avatarUrl = avatarUrl
                    )
                }
            } catch (e: Exception) {
                Log.e(TAG, " [getAllCallsAsync] Error: ${e.message}", e)
                emptyList()
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(result)
            }
        }
    }

    /**
     * DIRECT_READ: Check if there's an active conference
     * Reads directly from Core.
     * @deprecated Use hasActiveConferenceAsync() to avoid ANR
     * */
    // DEADLOCK_FIX: Made private - use hasActiveConferenceAsync() to safely access from any thread
    private fun hasActiveConference(): Boolean {
        val linphoneCore = core ?: return false
        return try {
            linphoneCore.calls.any { it.conference != null }
        } catch (e: Exception) {
            Log.e(TAG, " [hasActiveConference] Error: ${e.message}", e)
            false
        }
    }

    /**
     * ANR_FIX: Async version of hasActiveConference() that runs on Core thread.
     * Callback is invoked on main thread with the result.
     */
    fun hasActiveConferenceAsync(callback: (Boolean) -> Unit) {
        postOnCoreThread { linphoneCore ->
            val result = try {
                linphoneCore.calls.any { it.conference != null }
            } catch (e: Exception) {
                Log.e(TAG, " [hasActiveConferenceAsync] Error: ${e.message}", e)
                false
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(result)
            }
        }
    }

    /**
     * DIRECT_READ: Get count of current calls
     *
     * DEADLOCK_FIX: Now reads from cached value instead of accessing core.calls directly.
     * This avoids deadlock when main thread calls this while CoreThread holds lock.
     * Cache is updated by updateCachedCallState() in onCallStateChanged.
     */
    fun getCallsCount(): Int {
        // DEADLOCK_FIX: Read from cache - safe to call from any thread
        return cachedCallsCount
    }

    /**
     * ANR_FIX: Async version of getCallsCount() that runs on Core thread.
     * Callback is invoked on main thread with the result.
     */
    fun getCallsCountAsync(callback: (Int) -> Unit) {
        postOnCoreThread { linphoneCore ->
            val result = try {
                linphoneCore.calls.count { call ->
                    call.state != Call.State.End &&
                    call.state != Call.State.Released &&
                    call.state != Call.State.Error
                }
            } catch (e: Exception) {
                Log.e(TAG, " [getCallsCountAsync] Error: ${e.message}", e)
                0
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(result)
            }
        }
    }

    /**
     * RECORDING_MODE: Get recording mode for the current active call's line
     *
     * Reads directly from SecureStorage to get the recording mode for the current call's line.
     *
     * @return "disabled" | "auto" | "on_demand" *
     *
     */
    // DEAD_CODE: Sync version - unsafe Core access (currentAccount) from any thread.
    // Use getCurrentCallRecordingModeAsync() instead.
    private fun getCurrentCallRecordingMode(): String {
        try {
            val callUsername = currentAccount?.params?.identityAddress?.username

            // Read from SecureStorage (ANR_FIX: use cached instance)
            val credentialsJson = secureStorage.getCredentials()
            if (credentialsJson != null) {
                // Parse as JSONObject first, then get the phones array
                val credentialsObj = org.json.JSONObject(credentialsJson)
                val phones = credentialsObj.optJSONArray("phones")

                if (phones != null) {
                    for (i in 0 until phones.length()) {
                        val phone = phones.getJSONObject(i)
                        val phoneUsername = phone.optString("username", "")
                        val recordingMode = phone.optString("recordingMode", "on_demand")

                        // If we have a specific username, match it
                        if (callUsername != null && phoneUsername == callUsername) {
                            Log.d(TAG, " [getCurrentCallRecordingMode] Found: $callUsername -> $recordingMode")
                            return recordingMode
                        }
                    }

                    // If no match found but we have phones, return first one's recordingMode
                    if (phones.length() > 0) {
                        val firstPhone = phones.getJSONObject(0)
                        val recordingMode = firstPhone.optString("recordingMode", "on_demand")
                        Log.d(TAG, " [getCurrentCallRecordingMode] Using first: $recordingMode")
                        return recordingMode
                    }
                }
            }

            // Default to on_demand (show button, allow toggle) - backwards compatible behavior
            Log.d(TAG, " [getCurrentCallRecordingMode] No data found, returning on_demand")
            return "on_demand" } catch (e: Exception) {
            Log.e(TAG, " [getCurrentCallRecordingMode] Error: ${e.message}", e)
            return "on_demand" }
    }

    /**
     * ANR_FIX: Async version of getCurrentCallRecordingMode.
     * Accesses currentAccount on Core thread and returns result via callback on main thread.
     * OUTGOING_CALL_FIX: Use active call's account instead of currentAccount
     * to correctly get recording mode for outgoing calls
     */
    fun getCurrentCallRecordingModeAsync(callback: (String) -> Unit) {
        postOnCoreThread { linphoneCore ->
            val result = try {
                // OUTGOING_CALL_FIX: Get username from active call's account, not currentAccount
                // This ensures correct recording mode for outgoing calls
                val activeCall = linphoneCore.currentCall ?: linphoneCore.calls.firstOrNull()
                val callUsername = activeCall?.params?.account?.params?.identityAddress?.username
                    ?: currentAccount?.params?.identityAddress?.username

                Log.d(TAG, " [getCurrentCallRecordingModeAsync] callUsername=$callUsername")

                // Read from SecureStorage (ANR_FIX: use cached instance)
                val credentialsJson = secureStorage.getCredentials()
                if (credentialsJson != null) {
                    val credentialsObj = org.json.JSONObject(credentialsJson)
                    val phones = credentialsObj.optJSONArray("phones")

                    if (phones != null) {
                        var foundMode: String? = null
                        for (i in 0 until phones.length()) {
                            val phone = phones.getJSONObject(i)
                            val phoneUsername = phone.optString("username", "")
                            val recordingMode = phone.optString("recordingMode", "on_demand")

                            if (callUsername != null && phoneUsername == callUsername) {
                                foundMode = recordingMode
                                break
                            }
                        }
                        // If no match found, hide the button
                        foundMode ?: "disabled"
                    } else {
                        "disabled"
                    }
                } else {
                    "disabled"
                }
            } catch (e: Exception) {
                Log.e(TAG, " [getCurrentCallRecordingModeAsync] Error: ${e.message}", e)
                "disabled"
            }
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                callback(result)
            }
        }
    }

    // ============================================================================
    // LINPHONE_INTEGRATION: Broadcast eventi per MainActivity/Tauri
    // ============================================================================

    /**
     * Invia broadcast per cambio stato registrazione
     * MainActivity intercetta questo evento e lo inoltra al frontend Tauri
     */
    private fun sendRegistrationStateEvent(state: RegistrationState, message: String, account: Account) {
        try {
            val intent = Intent(ACTION_REGISTRATION_STATE).apply {
                setPackage(context.packageName)
                putExtra("state", state.name)
                putExtra("message", message)
                putExtra("identity", account.params.identityAddress?.asStringUriOnly() ?: "")
            }
            context.sendBroadcast(intent)
            Log.d(TAG, " Sent registration state broadcast: ${state.name}")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send registration state broadcast: ${e.message}", e)
        }
    }

    /**
     * Invia broadcast per cambio stato chiamata
     * MainActivity intercetta questo evento e lo inoltra al frontend Tauri
     */
    private fun sendCallStateEvent(call: Call, state: Call.State, message: String) {
        try {
            val intent = Intent(ACTION_CALL_STATE).apply {
                setPackage(context.packageName)
                putExtra("state", state.name)
                putExtra("message", message)
                putExtra("callId", call.callLog.callId ?: "")
                putExtra("remoteAddress", call.remoteAddress.asStringUriOnly())
                putExtra("remoteDisplayName", call.remoteAddress.displayName ?: "")
                putExtra("direction", if (call.dir == Call.Dir.Incoming) "incoming" else "outgoing")
            }
            context.sendBroadcast(intent)
            Log.d(TAG, " Sent call state broadcast: ${state.name}")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send call state broadcast: ${e.message}", e)
        }
    }

    /**
     * Invia broadcast per chiamata incoming
     * Viene chiamato quando arriva INVITE
     * @param call The Linphone Call object
     * @param resolvedCallerName The caller name (already resolved from device contacts if needed)
     */
    private fun sendIncomingCallEvent(call: Call, resolvedCallerName: String) {
        try {
            val remoteAddress = call.remoteAddress.asStringUriOnly()
            val cachedAvatarUrl = avatarUrlCache[remoteAddress]
            val callId = call.callLog.callId ?: ""

            Log.i(TAG, "INCOMING_BROADCAST: Sending broadcast for call $callId from $resolvedCallerName")

            val intent = Intent(ACTION_INCOMING_CALL).apply {
                setPackage(context.packageName)
                putExtra("callId", callId)
                putExtra("callerId", call.remoteAddress.username ?: "Unknown")
                putExtra("callerName", resolvedCallerName)
                putExtra("remoteAddress", remoteAddress)
                putExtra("avatarUrl", cachedAvatarUrl ?: "")
            }
            context.sendBroadcast(intent)
            Log.i(TAG, "INCOMING_BROADCAST: Broadcast sent successfully")
        } catch (e: Exception) {
            Log.e(TAG, "INCOMING_BROADCAST: Failed to send: ${e.message}", e)
        }
    }

    // ========================================================================
    // PROXIMITY SENSOR MANAGEMENT (like Linphone)
    // ========================================================================

    /**
     * Initialize proximity sensor WakeLock
     * Called once during SDK initialization
     */
    private fun initializeProximitySensor() {
        try {
            val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager

            if (!powerManager.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
                Log.w(TAG, "️ PROXIMITY_SCREEN_OFF_WAKE_LOCK isn't supported on this device!")
                return
            }

            proximityWakeLock = powerManager.newWakeLock(
                PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "${context.packageName};proximity_sensor" )
            Log.i(TAG, " Proximity sensor WakeLock initialized")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to initialize proximity sensor: ${e.message}", e)
        }
    }

    /**
     * Enable or disable proximity sensor
     * When enabled, screen turns off when phone is near face
     *
     * Rules (like Linphone):
     * - Enable: Audio-only call + Earpiece device
     * - Disable: Video call, Speaker, Bluetooth, or incoming call
     *
     */
    fun enableProximitySensor(enable: Boolean) {
        val wakeLock = proximityWakeLock ?: return

        try {
            if (enable) {
                // Acquire wake lock if not already held
                if (!wakeLock.isHeld) {
                    Log.i(TAG, " Acquiring proximity sensor wake lock for 2 hours")
                    wakeLock.acquire(7200 * 1000L) // 2 hours (like Linphone)
                }
            } else {
                // Release wake lock if held
                // ANR_FIX_10: Don't use RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY
                // That flag BLOCKS the calling thread until proximity sensor detects "no proximity"
                // If user has phone near ear during Activity transition, main thread blocks for 10-30s = ANR!
                // Simple release() turns screen on immediately without blocking.
                if (wakeLock.isHeld) {
                    Log.i(TAG, " Releasing proximity sensor wake lock (immediate, no wait)")
                    wakeLock.release()
                }
            }
        } catch (e: Exception) {
            val action = if (enable) "acquire" else "release"
            Log.e(TAG, " Failed to $action proximity sensor: ${e.message}", e)
        }
    }

    /**
     * Update proximity sensor based on call state and audio device
     * Called when call state changes or audio device changes
     */
    private fun updateProximitySensor(call: Call? = null) {
        val currentCall = call ?: core?.currentCall ?: core?.calls?.firstOrNull()

        if (currentCall == null) {
            enableProximitySensor(false)
            return
        }

        val callState = currentCall.state

        // Incoming call: proximity sensor OFF (user needs to see screen)
        if (callState == Call.State.IncomingReceived || callState == Call.State.IncomingEarlyMedia) {
            enableProximitySensor(false)
            return
        }

        // Outgoing call: ON if no video
        if (callState == Call.State.OutgoingInit || callState == Call.State.OutgoingProgress ||
            callState == Call.State.OutgoingRinging || callState == Call.State.OutgoingEarlyMedia) {
            val videoEnabled = currentCall.params?.isVideoEnabled ?: false
            enableProximitySensor(!videoEnabled)
            return
        }

        // Active call: ON only if NOT SENDING video + earpiece
        // VIDEO_PROXIMITY_FIX: Check videoDirection to see if we're SENDING video
        // isVideoEnabled is true even when only RECEIVING video - we want to keep proximity ON in that case
if (callState == Call.State.Connected || callState == Call.State.StreamsRunning ||
            callState == Call.State.Paused || callState == Call.State.PausedByRemote) {

            // Check if we're SENDING video (not just receiving)
            // videoDirection: SendRecv/SendOnly = sending, RecvOnly/Inactive = not sending
            val videoDirection = currentCall.currentParams?.videoDirection
            val isSendingVideo = videoDirection == org.linphone.core.MediaDirection.SendRecv ||
                                  videoDirection == org.linphone.core.MediaDirection.SendOnly

            Log.d(TAG, " [PROXIMITY] videoDirection=$videoDirection, isSendingVideo=$isSendingVideo")

            if (isSendingVideo) {
                Log.i(TAG, " [PROXIMITY] Sending video - disabling proximity sensor")
                enableProximitySensor(false)
                return
            }

            // TELECOM_MASTER: Check audio device type from Telecom (authoritative source)
            // With Telecom-first approach, Linphone's outputAudioDevice may not be synced yet
val telecomEndpoint = TelecomHelper.getCurrentAudioEndpoint()
            val isEarpiece = telecomEndpoint?.type == TelecomHelper.AudioEndpointInfo.TYPE_EARPIECE

            // Fallback to Linphone if Telecom not available
            val linphoneDevice = currentCall.outputAudioDevice ?: core?.outputAudioDevice
            val linphoneIsEarpiece = linphoneDevice?.type == org.linphone.core.AudioDevice.Type.Earpiece

            Log.d(TAG, " [PROXIMITY] Telecom endpoint=${telecomEndpoint?.name} (isEarpiece=$isEarpiece), Linphone=${linphoneDevice?.type?.name} (isEarpiece=$linphoneIsEarpiece)")

            // Use Telecom as source of truth, fallback to Linphone
            val shouldEnableProximity = if (telecomEndpoint != null) isEarpiece else linphoneIsEarpiece
            enableProximitySensor(shouldEnableProximity)
            return
        }

        // Call ending/ended: proximity sensor OFF
        enableProximitySensor(false)
    }

    /**
     * PROXIMITY_SENSOR: Configure CallListener to monitor audio device changes (like Linphone)
     * Called when call streams are running to attach a listener that updates proximity sensor
     * when audio device changes (headphones connected, speaker toggle, etc.)
     */
    private fun configureCallListener(call: Call) {
        // Remove listener from previous call if any
        currentCallListener?.let { listener ->
            currentCall?.removeListener(listener)
            Log.i(TAG, " Removed CallListener from previous call")
        }

        // Create new listener for this call
        val callListener = object : CallListenerStub() {
            override fun onAudioDeviceChanged(call: Call, audioDevice: org.linphone.core.AudioDevice) {
                Log.i(TAG, " [CallListener] Audio device changed: ${audioDevice.deviceName} (${audioDevice.type.name})")
                updateProximitySensor(call)
            }
        }

        // Add listener to call
        call.addListener(callListener)
        currentCall = call
        currentCallListener = callListener
        Log.i(TAG, " CallListener configured for call from ${call.remoteAddress.asStringUriOnly()}")

        // Initial proximity sensor update
        updateProximitySensor(call)
    }

    /**
     * PROXIMITY_SENSOR: Remove CallListener from current call (like Linphone)
     * Called when call ends or is released
     */
    private fun removeCallListener() {
        currentCallListener?.let { listener ->
            currentCall?.removeListener(listener)
            Log.i(TAG, " CallListener removed from call")
        }
        currentCall = null
        currentCallListener = null
    }

    // CACHE_CLEANUP: Removed shouldRouteToBluetoothWhenPossible() - not used (audio routing via Telecom)

    /**
     * CALL_INFO_AVATAR: Extract avatar URL from Call-Info header
     *
     * Parses SIP Call-Info header to extract avatar image URL when purpose=icon.
     *
     * Format: Call-Info: <https://example.com/avatar.jpg>;purpose=icon
     *
     * @param call The incoming call
     * @return Avatar URL if found, null otherwise
     *
     * */
    private fun extractAvatarUrlFromCallInfo(call: Call): String? {
        try {
            // AVATAR_CACHE: Use remote address as cache key
            val cacheKey = call.remoteAddress.asStringUriOnly()

            // Check cache first (avatar URL may be lost after hold/resume)
            val cachedUrl = avatarUrlCache[cacheKey]
            if (cachedUrl != null) {
                Log.d(TAG, " Using cached avatar URL for $cacheKey")
                return cachedUrl
            }

            // Get Call-Info header from remote params
            val callInfoHeader = call.remoteParams?.getCustomHeader("Call-Info")

            if (callInfoHeader.isNullOrEmpty()) {
                Log.d(TAG, "No Call-Info header found")
                return null
            }

            Log.i(TAG, " Call-Info header: $callInfoHeader")

            // Parse URL from: <https://example.com/avatar.jpg>;purpose=icon
            // Regex: <([^>]+)>;purpose=icon
            val regex = Regex("<([^>]+)>;purpose=icon", RegexOption.IGNORE_CASE)
            val matchResult = regex.find(callInfoHeader)

            if (matchResult != null) {
                val avatarUrl = matchResult.groupValues[1]
                Log.i(TAG, " Found avatar URL: $avatarUrl")

                // Validate HTTPS (for security)
                if (avatarUrl.startsWith("https://", ignoreCase = true)) {
                    // AVATAR_CACHE: Store in cache for later use (after hold/resume)
                    avatarUrlCache[cacheKey] = avatarUrl
                    Log.i(TAG, " Cached avatar URL for $cacheKey")
                    return avatarUrl
                } else {
                    Log.w(TAG, "️ Avatar URL is not HTTPS, ignoring for security: $avatarUrl")
                    return null
                }
            } else {
                Log.d(TAG, "Call-Info header doesn't contain purpose=icon")
                return null
            }
        } catch (e: Exception) {
            Log.e(TAG, " Failed to parse Call-Info header: ${e.message}", e)
            return null
        }
    }

    /**
     * TELECOM_LINPHONE_SYNC: Sync Linphone audio device with Telecom endpoint
     *
     * Linphone uses AAudio which bypasses Android's standard audio routing.
     * When Telecom changes endpoint (BT, earpiece, speaker), we need to tell
     * Linphone to use the same device.
     *
     * @param endpointType The Telecom endpoint type (CallEndpointCompat.TYPE_*)
     * @param endpointName The name of the endpoint for logging
     */
    fun syncAudioWithTelecom(endpointType: Int, endpointName: String) {
        // XIAOMI_SYNC_GUARD: When Telecom earpiece is broken, ignore Telecom speaker sync
        // to avoid overriding forceEarpieceDirect. But if the user explicitly selects a
        // non-earpiece device (Speaker, BT) from the menu, the flag should have been
        // cleared by resetTelecomEarpieceBroken() in requestAudioEndpointChange().
        if (telecomEarpieceBroken && endpointType == androidx.core.telecom.CallEndpointCompat.TYPE_SPEAKER) {
            Log.i(TAG, " [AUDIO_SYNC] Ignoring speaker sync - Telecom earpiece is broken, using direct control")
            return
        }

        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                // CONFERENCE_AUDIO_FIX: Check currentCall first, then conference calls
                var targetCall = linphoneCore.currentCall

                if (targetCall == null) {
                    // Look for any call that is part of a conference
                    targetCall = linphoneCore.calls.firstOrNull { it.conference != null }
                    if (targetCall != null) {
                        Log.d(TAG, " [AUDIO_SYNC] Using conference call for audio sync")
                    }
                }

                if (targetCall == null) {
                    Log.d(TAG, " [AUDIO_SYNC] No active call or conference, skipping sync")
                    return@postOnCoreThread
                }

                // Reload devices first so Linphone sees current state
                linphoneCore.reloadSoundDevices()

                // BLUETOOTH_SYNC_FIX: Use longer delay and retry for Bluetooth
                // Bluetooth SCO takes longer to become available after Telecom routes to it
val isBluetooth = endpointType == androidx.core.telecom.CallEndpointCompat.TYPE_BLUETOOTH
                val initialDelay = if (isBluetooth) 500L else 300L

                // Helper function to attempt sync
                fun attemptSync(coreDelayed: Core, attempt: Int) {
                    // CONFERENCE_AUDIO_FIX: Check currentCall first, then conference calls
                    var call = coreDelayed.currentCall
                    if (call == null) {
                        call = coreDelayed.calls.firstOrNull { it.conference != null }
                    }
                    if (call == null) {
                        Log.d(TAG, " [AUDIO_SYNC] No active call on attempt $attempt")
                        return
                    }

                    // Reload again on retry attempts
                    if (attempt > 1) {
                        coreDelayed.reloadSoundDevices()
                    }

                    val devices = coreDelayed.extendedAudioDevices

                    Log.i(TAG, " [AUDIO_SYNC] Attempt $attempt - Syncing to: $endpointName (type=$endpointType)")
                    Log.d(TAG, " [AUDIO_SYNC] Available devices (${devices.size}):")
                    devices.forEach { dev ->
                        Log.d(TAG, " - [${dev.type}] ${dev.deviceName} caps=[${if (dev.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityPlay)) "Play" else ""}${if (dev.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityRecord)) "Record" else ""}]")
                    }

                    // Map Telecom endpoint type to Linphone device type
                    val targetType = when (endpointType) {
                        androidx.core.telecom.CallEndpointCompat.TYPE_BLUETOOTH -> org.linphone.core.AudioDevice.Type.Bluetooth
                        androidx.core.telecom.CallEndpointCompat.TYPE_EARPIECE -> org.linphone.core.AudioDevice.Type.Earpiece
                        androidx.core.telecom.CallEndpointCompat.TYPE_SPEAKER -> org.linphone.core.AudioDevice.Type.Speaker
                        androidx.core.telecom.CallEndpointCompat.TYPE_WIRED_HEADSET -> org.linphone.core.AudioDevice.Type.Headphones
                        else -> {
                            Log.w(TAG, "️ [AUDIO_SYNC] Unknown endpoint type: $endpointType")
                            return
                        }
                    }

                    // Find output device
                    val outputDevice = devices.firstOrNull { device ->
                        device.type == targetType &&
                        device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityPlay)
                    }

                    // Find input device (for BT use same, for others use microphone)
                    val inputDevice = if (targetType == org.linphone.core.AudioDevice.Type.Bluetooth) {
                        devices.firstOrNull { device ->
                            device.type == targetType &&
                            device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityRecord)
                        }
                    } else {
                        devices.firstOrNull { device ->
                            device.type == org.linphone.core.AudioDevice.Type.Microphone &&
                            device.hasCapability(org.linphone.core.AudioDevice.Capabilities.CapabilityRecord)
                        }
                    }

                    if (outputDevice != null) {
                        Log.i(TAG, " [AUDIO_SYNC] Setting output to: ${outputDevice.deviceName}")

                        // CONFERENCE_AUDIO_FIX: For conference calls, set audio on Core (conference mixer)
                        // For regular calls, set on the call itself
                        val isInConference = call.conference != null
                        if (isInConference) {
                            Log.i(TAG, " [AUDIO_SYNC] Conference detected - setting output on Core")
                            coreDelayed.outputAudioDevice = outputDevice
                        } else {
                            call.outputAudioDevice = outputDevice
                        }

                        if (inputDevice != null) {
                            Log.i(TAG, " [AUDIO_SYNC] Setting input to: ${inputDevice.deviceName}")
                            if (isInConference) {
                                coreDelayed.inputAudioDevice = inputDevice
                            } else {
                                call.inputAudioDevice = inputDevice
                            }
                        }

                        Log.i(TAG, " [AUDIO_SYNC] Linphone synced to: $endpointName (conference=$isInConference)")
                    } else {
                        Log.w(TAG, "️ [AUDIO_SYNC] No output device found for type: $targetType (attempt $attempt)")

                        // BLUETOOTH_RETRY: Retry for Bluetooth up to 3 times with increasing delay
                        if (isBluetooth && attempt < 3) {
                            val retryDelay = 500L * attempt
                            Log.i(TAG, " [AUDIO_SYNC] Scheduling retry ${ attempt + 1} in ${retryDelay}ms for Bluetooth")
                            postOnCoreThreadDelayed({ core -> attemptSync(core, attempt + 1) }, retryDelay)
                        }
                    }
                }

                // Delay to let device list update - use postOnCoreThreadDelayed
                postOnCoreThreadDelayed({ coreDelayed: Core ->
                    attemptSync(coreDelayed, 1)
                }, initialDelay)

            } catch (e: Exception) {
                Log.e(TAG, " [AUDIO_SYNC] Failed to sync audio: ${e.message}", e)
            }
        }
    }

    // ========================================================================
    // VIDEO CALL SUPPORT
// ========================================================================

    // VIDEO_CALL: Track video window references
    private var remoteVideoWindow: Any? = null
    private var localPreviewWindow: Any? = null

    /**
     * VIDEO_CALL: Set the video display windows (TextureView/SurfaceView)
     *
     * Must be called from the Activity to bind video surfaces to Linphone Core.
     * Remote video shows what the other party sends.
     * Local preview shows what your camera captures.
     *
     * @param remoteWindow TextureView/SurfaceView for remote video (fullscreen)
     * @param previewWindow TextureView/SurfaceView for local camera preview (miniature)
     *
     *
     */
    fun setVideoWindows(remoteWindow: Any?, previewWindow: Any?) {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                Log.i(TAG, " [VIDEO] Setting video windows - remote: ${remoteWindow != null}, preview: ${previewWindow != null}")

                // Set remote video window (displays what remote party sends)
                remoteVideoWindow = remoteWindow
                linphoneCore.nativeVideoWindowId = remoteWindow

                // Set local preview window (displays what our camera captures)
                localPreviewWindow = previewWindow
                linphoneCore.nativePreviewWindowId = previewWindow

                Log.i(TAG, " [VIDEO] Video windows configured")

            } catch (e: Exception) {
                Log.e(TAG, " [VIDEO] Failed to set video windows: ${e.message}", e)
            }
        }
    }

    /**
     * VIDEO_CACHE_CLEANUP: Check if remote party is sending video to us
     *
     * MUST be called from Core thread (via postOnCoreThread) to safely access call params.
     *
     * @return true if remote party is sending video
     *
     *
     */
    private fun isReceivingVideo(): Boolean {
        val currentCall = core?.currentCall ?: return false
        return try {
            currentCall.remoteParams?.isVideoEnabled ?: false
        } catch (e: Exception) {
            Log.e(TAG, " [VIDEO] Error checking video receive state: ${e.message}")
            false
        }
    }

    /**
     * VIDEO_CACHE_CLEANUP: Check if we are sending video to remote party
     *
     * MUST be called from Core thread (via postOnCoreThread) to safely access call params.
     *
     * @return true if we are sending our camera video
     *
     *
     */
    private fun isSendingVideo(): Boolean {
        val currentCall = core?.currentCall ?: return false
        return try {
            val currentParams = currentCall.currentParams
            val direction = currentParams?.videoDirection
            currentParams?.isVideoEnabled == true &&
                (direction == org.linphone.core.MediaDirection.SendRecv ||
                 direction == org.linphone.core.MediaDirection.SendOnly)
        } catch (e: Exception) {
            Log.e(TAG, " [VIDEO] Error checking video send state: ${e.message}")
            false
        }
    }

    /**
     * VIDEO_CALL: Toggle sending video on/off
     *
     * If not sending, starts sending video (camera).
     * If sending, stops sending video.
     * Also enables video preview when sending.
     * LINPHONE_LIVEDATA_PATTERN: Updates isVideoSending and notifies observers.
     *
     *
     */
    fun toggleVideoSend() {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            val currentCall = linphoneCore.currentCall
            if (currentCall == null) {
                Log.w(TAG, "️ [VIDEO] No active call")
                return@postOnCoreThread
            }

            try {
                val currentlySending = isSendingVideo()
                val newSendingState = !currentlySending
                Log.i(TAG, " [VIDEO] Toggling video send: currently=${currentlySending} -> ${newSendingState}")

                // Create new call params
                val callParams = linphoneCore.createCallParams(currentCall)
                if (callParams == null) {
                    Log.e(TAG, " [VIDEO] Failed to create call params")
                    return@postOnCoreThread
                }

                if (currentlySending) {
                    // Stop sending video - switch to RecvOnly if receiving, or disable
                    if (isReceivingVideo()) {
                        callParams.isVideoEnabled = true
                        callParams.videoDirection = org.linphone.core.MediaDirection.RecvOnly
                        Log.i(TAG, " [VIDEO] Switching to RecvOnly (still receiving)")
                    } else {
                        callParams.isVideoEnabled = false
                        Log.i(TAG, " [VIDEO] Disabling video completely")
                    }

                    // Disable preview
                    linphoneCore.isVideoPreviewEnabled = false

                } else {
                    // Start sending video - switch to SendRecv if receiving, or SendOnly
                    callParams.isVideoEnabled = true
                    callParams.videoDirection = if (isReceivingVideo()) {
                        org.linphone.core.MediaDirection.SendRecv
                    } else {
                        org.linphone.core.MediaDirection.SendOnly
                    }
                    Log.i(TAG, " [VIDEO] Enabling video send: direction=${callParams.videoDirection}")

                    // Set front camera as default when starting video
                    setFrontCameraAsDefault(linphoneCore)

                    // Enable preview
                    linphoneCore.isVideoPreviewEnabled = true
                }

                // Apply changes
                currentCall.update(callParams)
                Log.i(TAG, " [VIDEO] Video send toggled successfully")

                // Note: Don't call updateProximitySensor or broadcastVideoStateChanged here.
                // currentCall.update() is ASYNC - the video state hasn't changed yet in currentParams.
                // The correct state will be broadcast when:
                // 1. Call state listener receives "Updating" state (which calls broadcastVideoStateChanged)
                // 2. CallActivity receives VIDEO_STATE_CHANGED and calls handleVideoProximityAndSpeaker()

            } catch (e: Exception) {
                Log.e(TAG, " [VIDEO] Failed to toggle video: ${e.message}", e)
            }
        }
    }

    /**
     * VIDEO_CALL: Set front camera as default
     * Should be called when starting video to ensure consistent experience
     *
     * */
    private fun setFrontCameraAsDefault(linphoneCore: Core) {
        try {
            val allDevices = linphoneCore.videoDevicesList
            val frontCamera = allDevices.find { it.contains("FrontFacingCamera", ignoreCase = true) }

            if (frontCamera != null && linphoneCore.videoDevice != frontCamera) {
                linphoneCore.videoDevice = frontCamera
                Log.i(TAG, " [VIDEO] Default camera set to front: $frontCamera")
            }
        } catch (e: Exception) {
            Log.w(TAG, "️ [VIDEO] Could not set front camera: ${e.message}")
        }
    }

    /**
     * VIDEO_CALL: Switch between front and back camera
     *
     *
     */
    fun switchCamera() {
        // CORE_THREAD_PATTERN: Post to Core thread like Linphone Android
        postOnCoreThread { linphoneCore ->
            try {
                val currentDevice = linphoneCore.videoDevice
                val allDevices = linphoneCore.videoDevicesList

                // Filter out StaticImage - only keep real cameras (Front/Back)
                val cameras = allDevices.filter { device ->
                    device.contains("FacingCamera", ignoreCase = true)
                }

                Log.i(TAG, " [VIDEO] Current camera: $currentDevice")
                Log.i(TAG, " [VIDEO] All devices: ${allDevices.toList()}")
                Log.i(TAG, " [VIDEO] Real cameras: $cameras")

                if (cameras.size < 2) {
                    Log.w(TAG, "️ [VIDEO] Only ${cameras.size} camera(s) available, cannot switch")
                    return@postOnCoreThread
                }

                // Find next camera (toggle between front/back)
                val currentIndex = cameras.indexOf(currentDevice)
                val nextIndex = if (currentIndex == -1) 0 else (currentIndex + 1) % cameras.size
                val nextDevice = cameras[nextIndex]

                linphoneCore.videoDevice = nextDevice
                Log.i(TAG, " [VIDEO] Switched camera to: $nextDevice")

            } catch (e: Exception) {
                Log.e(TAG, " [VIDEO] Failed to switch camera: ${e.message}", e)
            }
        }
    }

    /**
     * VIDEO_CALL: Enable video for incoming call (receive only)
     *
     * Called when answering an incoming video call.
     * Accepts video reception but does NOT send our camera.
     *
     * @param call The call to enable video on
     *
     * */
    // DEAD_CODE: Accesses core directly without CoreThread safety. Not called anywhere.
    private fun enableVideoReceiveOnly(call: Call): CallParams? {
        val linphoneCore = core ?: run {
            Log.e(TAG, " [VIDEO] Linphone not initialized")
            return null
        }

        try {
            val callParams = linphoneCore.createCallParams(call)
            if (callParams == null) {
                Log.e(TAG, " [VIDEO] Failed to create call params")
                return null
            }

            // Enable video but only receive (don't send our camera)
            callParams.isVideoEnabled = true
            callParams.videoDirection = org.linphone.core.MediaDirection.RecvOnly

            Log.i(TAG, " [VIDEO] Call params configured for RecvOnly video")
            return callParams

        } catch (e: Exception) {
            Log.e(TAG, " [VIDEO] Failed to create video params: ${e.message}", e)
            return null
        }
    }

    /**
     * VIDEO_CALL: Check if incoming call has video offer
     *
     * @param call The incoming call
     * @return true if remote party is offering video
     *
     * */
    fun isIncomingVideoCall(call: Call): Boolean {
        try {
            val remoteParams = call.remoteParams
            val hasVideo = remoteParams?.isVideoEnabled ?: false
            Log.d(TAG, " [VIDEO] Incoming call has video: $hasVideo")
            return hasVideo
        } catch (e: Exception) {
            Log.e(TAG, " [VIDEO] Error checking incoming video: ${e.message}", e)
            return false
        }
    }

    // VIDEO_CACHE_CLEANUP: Removed VideoStateInfo class and getVideoState() function
    // Video state is now broadcast directly via broadcastVideoStateChanged()
    /**
     * VIDEO_CACHE_CLEANUP: Public method to broadcast current video state
     * Reads actual state from current call and broadcasts it.
     * Can be called by CallActivity to request fresh video state.
     *
     * ANR_FIX: Uses postOnCoreThread to avoid deadlock when called from main thread.
     */
    fun broadcastVideoStateChanged() {
        postOnCoreThread { linphoneCore ->
            try {
                // Read actual state from current call
                val currentCall = linphoneCore.currentCall
                var actualReceiving = false
                var actualSending = false

                if (currentCall != null) {
                    try {
                        val currentParams = currentCall.currentParams
                        val remoteParams = currentCall.remoteParams

                        // Check if remote is sending video to us (we're receiving)
                        actualReceiving = remoteParams?.isVideoEnabled ?: false

                        // Check if we're sending video
                        val ourDirection = currentParams?.videoDirection
                        actualSending = currentParams?.isVideoEnabled == true &&
                                       (ourDirection == org.linphone.core.MediaDirection.SendRecv ||
                                        ourDirection == org.linphone.core.MediaDirection.SendOnly)

                        Log.d(TAG, " [VIDEO] Actual state from call: receiving=$actualReceiving, sending=$actualSending")
                    } catch (e: Exception) {
                        Log.e(TAG, " [VIDEO] Error reading call params: ${e.message}")
                    }
                }

                val videoIntent = android.content.Intent("it.duemilanet.visx.VIDEO_STATE_CHANGED")
                videoIntent.setPackage(context.packageName)
                videoIntent.putExtra("is_receiving_video", actualReceiving)
                videoIntent.putExtra("is_sending_video", actualSending)
                videoIntent.putExtra("has_video_call", actualReceiving || actualSending)
                context.sendBroadcast(videoIntent)
                Log.i(TAG, " [VIDEO] Broadcast VIDEO_STATE_CHANGED: receiving=$actualReceiving, sending=$actualSending")
            } catch (e: Exception) {
                Log.e(TAG, " [VIDEO] Failed to broadcast video state: ${e.message}", e)
            }
        }
    }

    // ==================================================================================
    // CORE_THREAD_PATTERN: postOnCoreThread implementation (like Linphone Android)
    // The HandlerThread is created in initialize() - see coreHandlerThread
    // ==================================================================================

    /**
     * CORE_THREAD_PATTERN: Post a lambda to be executed on the Core thread
     *
     * Use this function to safely execute Linphone API calls from any thread.
     * The lambda will be posted to LinphoneCoreThread where core.iterate() runs.
     *
     * This is the same pattern used by Linphone Android in CoreContext.postOnCoreThread()
     *
     * Usage:
     * ```kotlin
     * postOnCoreThread { core ->
     *     core.calls.forEach { it.terminate() }
     * }
     * ```
     *
     * @param lambda The code to execute on the Core thread. Receives the Core instance.
     * @return true if the operation was posted successfully, false if Core thread not ready
     */
    fun postOnCoreThread(lambda: (core: Core) -> Unit): Boolean {
        val handler = coreThreadHandler
        val linphoneCore = core

        if (handler == null) {
            Log.w(TAG, "️ [CORE_THREAD] Handler not initialized yet, cannot post operation")
            return false
        }

        // RACE_CONDITION_FIX: If Core is not ready yet, queue the operation for later
        // This happens when register_line is called immediately after init_core
if (linphoneCore == null) {
            synchronized(pendingOperationsLock) {
                Log.i(TAG, " [CORE_THREAD] Core not ready yet, queuing operation (${pendingCoreOperations.size + 1} in queue)")
                pendingCoreOperations.add(lambda)
            }
            return true  // Operation queued successfully
        }

        handler.post {
            try {
                lambda.invoke(linphoneCore)
            } catch (e: Exception) {
                Log.e(TAG, " [CORE_THREAD] Error executing operation: ${e.message}", e)
            }
        }
        return true
    }

    /**
     * CORE_THREAD_PATTERN: Post a lambda to be executed on the Core thread with delay
     *
     * Same as postOnCoreThread but with a delay in milliseconds.
     *
     * @param lambda The code to execute on the Core thread
     * @param delayMs Delay in milliseconds before executing
     * @return true if the operation was posted successfully, false if Core thread not ready
     */
    fun postOnCoreThreadDelayed(lambda: (core: Core) -> Unit, delayMs: Long): Boolean {
        val handler = coreThreadHandler
        val linphoneCore = core

        if (handler == null) {
            Log.w(TAG, "️ [CORE_THREAD] Handler not initialized yet, cannot post delayed operation")
            return false
        }

        if (linphoneCore == null) {
            Log.w(TAG, "️ [CORE_THREAD] Core not initialized yet, cannot post delayed operation")
            return false
        }

        handler.postDelayed({
            try {
                lambda.invoke(linphoneCore)
            } catch (e: Exception) {
                Log.e(TAG, " [CORE_THREAD] Error executing delayed operation: ${e.message}", e)
            }
        }, delayMs)
        return true
    }

    // CACHE_CLEANUP: Removed isOnCoreThread() - not used externally
}
