package it.duemilanet.visx

import android.content.Context
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.core.telecom.CallAttributesCompat
import androidx.core.telecom.CallControlScope
import androidx.core.telecom.CallEndpointCompat
import androidx.core.telecom.CallsManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.ConcurrentHashMap

/**
 * ANDROID_VIS_APP: Android Telecom Integration using androidx.core.telecom
 *
 * Modern Telecom API wrapper that provides:
 * - Native call UI integration (Android Auto, Bluetooth devices)
 * - Audio routing management (earpiece, speaker, Bluetooth)
 * - System call history integration
 *
 * Based on Linphone official implementation using CallsManager.
 * Uses Kotlin coroutines for async call management.
 *
     */
@RequiresApi(Build.VERSION_CODES.O)
object TelecomHelper {
    private const val TAG = "TelecomHelper" // Map: Call UUID -> LinphoneManager SIP Call ID
    private val callMappings = ConcurrentHashMap<String, String>()

    // Map: Call UUID -> CallControlScope (for audio routing and call control)
    // ANDROID_VIS_APP: Store CallControlScope to manage audio routing
private val callControlScopes = ConcurrentHashMap<String, CallControlScope>()

    // Map: Call UUID -> Coroutine Job (to keep coroutine alive during call)
    private val callJobs = ConcurrentHashMap<String, Job>()

    // Coroutine scope for Telecom operations
    // Use IO dispatcher like Linphone official implementation
    private val telecomScope = CoroutineScope(Dispatchers.IO)

    // AUDIO_ROUTING_UI: Track available and current audio endpoints for UI
    // These are updated by the flows in CallControlScope and exposed to CallActivity
@Volatile
    private var availableAudioEndpoints: List<CallEndpointCompat> = emptyList()
    @Volatile
    private var currentAudioEndpoint: CallEndpointCompat? = null

    // PRESERVE_AUDIO_DEVICE: Save endpoint to restore after new call
    // When making a new call, Telecom resets to earpiece by default.
    // We save the current endpoint type and restore it after the new call connects.
@Volatile
    private var pendingEndpointRestore: Int? = null

    // Listener interface for audio endpoint changes
    interface AudioEndpointListener {
        fun onAvailableEndpointsChanged(endpoints: List<AudioEndpointInfo>)
        fun onCurrentEndpointChanged(endpoint: AudioEndpointInfo?)
    }

    // Simple data class to expose endpoint info without Telecom dependencies
    data class AudioEndpointInfo(
        val name: String,
        val type: Int,
        val identifier: String
    ) {
        companion object {
            const val TYPE_EARPIECE = CallEndpointCompat.TYPE_EARPIECE
            const val TYPE_SPEAKER = CallEndpointCompat.TYPE_SPEAKER
            const val TYPE_BLUETOOTH = CallEndpointCompat.TYPE_BLUETOOTH
            const val TYPE_WIRED_HEADSET = CallEndpointCompat.TYPE_WIRED_HEADSET
        }
    }

    private var audioEndpointListener: AudioEndpointListener? = null

    fun setAudioEndpointListener(listener: AudioEndpointListener?) {
        audioEndpointListener = listener
        // Immediately notify with current state if listener is set
        if (listener != null) {
            val currentEndpoints = availableAudioEndpoints.map {
                AudioEndpointInfo(it.name.toString(), it.type, it.identifier.toString())
            }
            listener.onAvailableEndpointsChanged(currentEndpoints)
            currentAudioEndpoint?.let {
                listener.onCurrentEndpointChanged(AudioEndpointInfo(it.name.toString(), it.type, it.identifier.toString()))
            }
        }
    }

    /**
     * STREAMS_RUNNING_AUDIO_SYNC: Get current audio endpoint for immediate sync
     * Called by LinphoneManager when a new call's streams start running.
     * Returns the current Telecom audio endpoint so Linphone can sync immediately.
     */
    fun getCurrentAudioEndpoint(): AudioEndpointInfo? {
        return currentAudioEndpoint?.let {
            AudioEndpointInfo(it.name.toString(), it.type, it.identifier.toString())
        }
    }

    /**
     * ANDROID_VIS_APP: Register app with Telecom framework
     * Should be called once at app startup
     */
    fun registerAppWithTelecom(context: Context): Boolean {
        Log.i(TAG, " registerAppWithTelecom() called")

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            Log.w(TAG, "Telecom not supported below Android O (API 26)")
            return false
        }

        Log.i(TAG, " API level check passed: ${Build.VERSION.SDK_INT}")

        return try {
            Log.i(TAG, " Checking android.software.telecom feature...")
            val hasTelecomFeature = context.packageManager.hasSystemFeature("android.software.telecom")
            Log.i(TAG, " android.software.telecom feature: ${if (hasTelecomFeature) "available" else "not available"}")

            Log.i(TAG, " Creating CallsManager...")
            val callsManager = CallsManager(context)
            Log.i(TAG, " CallsManager created, registering app...")

            callsManager.registerAppWithTelecom(
                CallsManager.CAPABILITY_BASELINE or
                CallsManager.CAPABILITY_SUPPORTS_VIDEO_CALLING
            )

            Log.i(TAG, " App registered with Telecom (androidx.core.telecom)")
            true
        } catch (e: Exception) {
            Log.e(TAG, " Failed to register with Telecom: ${e.message}", e)
            e.printStackTrace()
            false
        }
    }

    /**
     * ANDROID_VIS_APP: Report incoming call to Telecom framework
     *
     * This shows the call in system UI, Android Auto, Bluetooth devices
     */
    fun reportIncomingCall(
        context: Context,
        callUUID: String,
        sipCallId: String,
        callerName: String,
        callerId: String
    ) {
        Log.i(TAG, " reportIncomingCall() CALLED - START")
        Log.i(TAG, " UUID: $callUUID")
        Log.i(TAG, " SIP ID: $sipCallId")
        Log.i(TAG, " Caller: $callerName ($callerId)")

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            Log.w(TAG, "Cannot report call - API level too low")
            return
        }

        // DUPLICATE_CALL_FIX: Check if this call is already registered to avoid CallException(code=5)
        // Multiple components (FCMService, LinphoneManager, VoIPRegistrationService) may call this
        // for the same incoming call, causing duplicate registration attempts
if (callMappings.containsKey(callUUID)) {
            Log.w(TAG, "️ Call UUID already registered in Telecom, skipping duplicate: $callUUID")
            return
        }
        if (callMappings.values.contains(sipCallId)) {
            Log.w(TAG, "️ SIP Call ID already registered in Telecom, skipping duplicate: $sipCallId")
            return
        }
Log.i(TAG, "[INCOMING CALL] Reporting to Telecom")
        Log.i(TAG, "UUID: $callUUID")
        Log.i(TAG, "SIP ID: $sipCallId")
        Log.i(TAG, "Caller: $callerName ($callerId)")
// Map UUID to SIP Call ID
        callMappings[callUUID] = sipCallId

        // Launch coroutine for Telecom addCall (requires suspend)
        // Save the job to keep track of active calls
        val job = telecomScope.launch {
            try {
                val callsManager = CallsManager(context)

                // Build call attributes
                // ANDROID_AUTO_FIX: Add STREAM capabilities for Android Auto compatibility
val callAttributes = CallAttributesCompat(
                    displayName = callerName,
                    address = Uri.parse("tel:$callerId"),  // Use tel: URI for better compatibility
                    direction = CallAttributesCompat.DIRECTION_INCOMING,
                    callType = CallAttributesCompat.CALL_TYPE_AUDIO_CALL,
                    callCapabilities = CallAttributesCompat.SUPPORTS_SET_INACTIVE or
                                      CallAttributesCompat.SUPPORTS_TRANSFER or
                                      CallAttributesCompat.SUPPORTS_STREAM
                )

                // Add call with suspend callbacks
                // STALE_SIPID_FIX: All callbacks read current sipCallId from callMappings
                // instead of using the closure-captured value. Linphone SDK changes the
                // sipCallId during SDP renegotiation, so the original value becomes stale.
                callsManager.addCall(
                    callAttributes,
                    // onAnswer
                    onAnswer = { callType ->
                        val currentSipId = callMappings[callUUID] ?: sipCallId
                        Log.i(TAG, " [ANSWER] User answered call (UUID: $callUUID, type: $callType)")
                        handleAnswer(context, callUUID, currentSipId)
                    },
                    // onDisconnect
                    onDisconnect = { disconnectCause ->
                        val currentSipId = callMappings[callUUID] ?: sipCallId
                        Log.i(TAG, " [DISCONNECT] User ended call (UUID: $callUUID, cause: $disconnectCause)")
                        handleDisconnect(context, callUUID, currentSipId)
                    },
                    // onSetActive (resume)
                    onSetActive = {
                        val currentSipId = callMappings[callUUID] ?: sipCallId
                        Log.i(TAG, "▶️ [RESUME] Call resumed (UUID: $callUUID)")
                        handleResume(context, currentSipId)
                    },
                    // onSetInactive (pause/hold)
                    onSetInactive = {
                        val currentSipId = callMappings[callUUID] ?: sipCallId
                        Log.i(TAG, "️ [PAUSE] Call paused (UUID: $callUUID)")
                        handlePause(context, currentSipId)
                    }
                ) {
                    // ANDROID_VIS_APP: CallControlScope - Monitor Telecom audio endpoint changes
callControlScopes[callUUID] = this
                    Log.i(TAG, " CallControlScope active for UUID: $callUUID")

                    // TELECOM_AUDIO: Monitor available audio endpoints
                    // Track endpoints for UI and let Telecom handle routing
this.availableEndpoints.onEach { list ->
                        Log.i(TAG, " [TELECOM] Available audio endpoints (${list.size} devices)")
                        for (endpoint in list) {
                            Log.d(TAG, " - [${endpoint.name}] type=${endpointTypeToString(endpoint.type)}")
                        }
                        // Update tracked endpoints and notify listener
                        availableAudioEndpoints = list
                        audioEndpointListener?.onAvailableEndpointsChanged(
                            list.map { AudioEndpointInfo(it.name.toString(), it.type, it.identifier.toString()) }
                        )
                    }.launchIn(telecomScope)

                    // TELECOM_AUDIO: Monitor current endpoint and sync Linphone
                    // Telecom handles routing decisions, but Linphone/AAudio needs to be told
                    // which device to use because it bypasses Android's audio routing
this.currentCallEndpoint.onEach { endpoint ->
                        Log.i(TAG, " [TELECOM] Current endpoint: [${endpoint.name}] type=${endpointTypeToString(endpoint.type)}")

                        // Update tracked endpoint and notify listener
                        currentAudioEndpoint = endpoint
                        audioEndpointListener?.onCurrentEndpointChanged(
                            AudioEndpointInfo(endpoint.name.toString(), endpoint.type, endpoint.identifier.toString())
                        )

                        // ANR_FIX: Linphone Core is NOT thread-safe. Must call from main thread.
                        // This flow runs on telecomScope (Dispatchers.IO), so we need withContext.
                        withContext(Dispatchers.Main) {
                            try {
                                val linphoneManager = LinphoneManager.getInstanceOrNull()
                                linphoneManager?.syncAudioWithTelecom(endpoint.type, endpoint.name.toString())
                            } catch (e: Exception) {
                                Log.e(TAG, " [TELECOM] Failed to sync Linphone: ${e.message}")
                            }
                        }
                    }.launchIn(telecomScope)
                }

                Log.i(TAG, " Incoming call reported to Telecom")

            } catch (e: Exception) {
                Log.e(TAG, " Failed to report incoming call: ${e.message}", e)
            }
        }

        // Save job for cleanup
        callJobs[callUUID] = job
    }

    /**
     * ANDROID_VIS_APP: Report outgoing call to Telecom framework
     */
    fun reportOutgoingCall(
        context: Context,
        callUUID: String,
        sipCallId: String,
        calleeName: String,
        calleeId: String
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            Log.w(TAG, "Cannot report call - API level too low")
            return
        }
Log.i(TAG, "[OUTGOING CALL] Reporting to Telecom")
        Log.i(TAG, "UUID: $callUUID")
        Log.i(TAG, "SIP ID: $sipCallId")
        Log.i(TAG, "Callee: $calleeName ($calleeId)")

        // DUPLICATE_CALL_FIX: Check if this call is already registered to avoid duplicate Telecom entries
        // Linphone SDK can cycle OutgoingProgress → OutgoingInit → OutgoingProgress during SDP renegotiation
        if (callMappings.containsKey(callUUID)) {
            Log.w(TAG, "️ Call UUID already registered in Telecom, skipping duplicate: $callUUID")
            return
        }
        if (callMappings.values.contains(sipCallId)) {
            Log.w(TAG, "️ SIP Call ID already registered in Telecom, skipping duplicate: $sipCallId")
            return
        }

        // PRESERVE_AUDIO_DEVICE: Save current endpoint to restore after new call
        // Telecom will reset to earpiece, but we want to keep speaker/bluetooth if active
val currentEndpointType = currentAudioEndpoint?.type
        if (currentEndpointType != null && currentEndpointType != CallEndpointCompat.TYPE_EARPIECE) {
            pendingEndpointRestore = currentEndpointType
            Log.i(TAG, " [PRESERVE_AUDIO] Saved endpoint to restore: ${endpointTypeToString(currentEndpointType)}")
        } else {
            pendingEndpointRestore = null
        }

        // Map UUID to SIP Call ID
        callMappings[callUUID] = sipCallId

        // Launch coroutine for Telecom addCall
        // Save job to keep track of active calls (same as incoming calls)
        val job = telecomScope.launch {
            try {
                val callsManager = CallsManager(context)

                // Build call attributes
                val callAttributes = CallAttributesCompat(
                    displayName = calleeName,
                    address = Uri.parse("sip:$calleeId"),
                    direction = CallAttributesCompat.DIRECTION_OUTGOING,
                    callType = CallAttributesCompat.CALL_TYPE_AUDIO_CALL,
                    callCapabilities = CallAttributesCompat.SUPPORTS_SET_INACTIVE or
                                      CallAttributesCompat.SUPPORTS_TRANSFER or
                                      CallAttributesCompat.SUPPORTS_STREAM
                )

                // Add call with suspend callbacks
                // STALE_SIPID_FIX: Read current sipCallId from callMappings in each callback
                callsManager.addCall(
                    callAttributes,
                    // onAnswer (not really used for outgoing)
                    onAnswer = { callType ->
                        Log.i(TAG, " [ANSWER] Outgoing call answered remotely (type: $callType)")
                    },
                    // onDisconnect
                    onDisconnect = { disconnectCause ->
                        val currentSipId = callMappings[callUUID] ?: sipCallId
                        Log.i(TAG, " [DISCONNECT] User ended call (UUID: $callUUID, cause: $disconnectCause)")
                        handleDisconnect(context, callUUID, currentSipId)
                    },
                    // onSetActive (resume)
                    onSetActive = {
                        val currentSipId = callMappings[callUUID] ?: sipCallId
                        Log.i(TAG, "▶️ [RESUME] Call resumed (UUID: $callUUID)")
                        handleResume(context, currentSipId)
                    },
                    // onSetInactive (pause/hold)
                    onSetInactive = {
                        val currentSipId = callMappings[callUUID] ?: sipCallId
                        Log.i(TAG, "️ [PAUSE] Call paused (UUID: $callUUID)")
                        handlePause(context, currentSipId)
                    }
                ) {
                    // ANDROID_VIS_APP: CallControlScope - Monitor Telecom audio endpoint changes
                    // Same flows as incoming calls - audio routing works the same way
callControlScopes[callUUID] = this
                    Log.i(TAG, " CallControlScope active for UUID: $callUUID")

                    // TELECOM_AUDIO: Monitor available audio endpoints
                    // Track endpoints for UI and let Telecom handle routing
this.availableEndpoints.onEach { list ->
                        Log.i(TAG, " [TELECOM - OUTGOING] Available endpoints (${list.size} devices)")
                        for (endpoint in list) {
                            Log.d(TAG, " - [${endpoint.name}] type=${endpointTypeToString(endpoint.type)}")
                        }
                        // Update tracked endpoints and notify listener
                        availableAudioEndpoints = list
                        audioEndpointListener?.onAvailableEndpointsChanged(
                            list.map { AudioEndpointInfo(it.name.toString(), it.type, it.identifier.toString()) }
                        )
                    }.launchIn(telecomScope)

                    // TELECOM_AUDIO: Monitor current endpoint and sync Linphone
                    // Telecom handles routing decisions, but Linphone/AAudio needs to be told
                    // which device to use because it bypasses Android's audio routing
this.currentCallEndpoint.onEach { endpoint ->
                        Log.i(TAG, " [TELECOM - OUTGOING] Current endpoint: [${endpoint.name}] type=${endpointTypeToString(endpoint.type)}")

                        // Update tracked endpoint and notify listener
                        currentAudioEndpoint = endpoint
                        audioEndpointListener?.onCurrentEndpointChanged(
                            AudioEndpointInfo(endpoint.name.toString(), endpoint.type, endpoint.identifier.toString())
                        )

                        // ANR_FIX: Linphone Core is NOT thread-safe. Must call from main thread.
                        // This flow runs on telecomScope (Dispatchers.IO), so we need withContext.
                        withContext(Dispatchers.Main) {
                            try {
                                val linphoneManager = LinphoneManager.getInstanceOrNull()
                                linphoneManager?.syncAudioWithTelecom(endpoint.type, endpoint.name.toString())
                            } catch (e: Exception) {
                                Log.e(TAG, " [TELECOM - OUTGOING] Failed to sync Linphone: ${e.message}")
                            }
                        }

                        // PRESERVE_AUDIO_DEVICE: Restore saved endpoint after new call
                        // Telecom defaults to EARPIECE, but if user was on SPEAKER/BLUETOOTH
                        // before making new call, we want to restore that setting
val savedEndpointType = pendingEndpointRestore
                        if (savedEndpointType != null && endpoint.type != savedEndpointType) {
                            Log.i(TAG, " [PRESERVE_AUDIO] Restoring endpoint: ${endpointTypeToString(savedEndpointType)}")
                            // Find the endpoint with the saved type
                            val targetEndpoint = availableAudioEndpoints.find { it.type == savedEndpointType }
                            if (targetEndpoint != null) {
                                try {
                                    this@addCall.requestEndpointChange(targetEndpoint)
                                    Log.i(TAG, " [PRESERVE_AUDIO] Requested endpoint restore to: ${targetEndpoint.name}")
                                } catch (e: Exception) {
                                    Log.e(TAG, " [PRESERVE_AUDIO] Failed to restore endpoint: ${e.message}")
                                }
                            } else {
                                Log.w(TAG, "️ [PRESERVE_AUDIO] Target endpoint type ${endpointTypeToString(savedEndpointType)} not available")
                            }
                            // Clear pending restore (one-shot)
                            pendingEndpointRestore = null
                        } else if (savedEndpointType != null && endpoint.type == savedEndpointType) {
                            // Already at the right endpoint, clear pending
                            Log.i(TAG, " [PRESERVE_AUDIO] Endpoint already at saved type, clearing pending")
                            pendingEndpointRestore = null
                        }
                    }.launchIn(telecomScope)
                }

                Log.i(TAG, " Outgoing call reported to Telecom")

            } catch (e: Exception) {
                Log.e(TAG, " Failed to report outgoing call: ${e.message}", e)
            }
        }

        // Save job for cleanup
        callJobs[callUUID] = job
    }

    /**
     * ANDROID_VIS_APP: Handle call answer
     * Accepts the call via LinphoneManager
     *
     * ANR_FIX: Linphone Core is NOT thread-safe. Must call from main thread.
     * This is called from Telecom callbacks which run on telecomScope (Dispatchers.IO).
     */
    private suspend fun handleAnswer(context: Context, callUUID: String, sipCallId: String) {
        withContext(Dispatchers.Main) {
            try {
                val linphoneManager = LinphoneManager.getInstance(context)
                linphoneManager.acceptCall(sipCallId)
                Log.i(TAG, " Call accepted via LinphoneManager")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to accept call: ${e.message}", e)
            }
        }
    }

    /**
     * ANDROID_VIS_APP: Handle call disconnect
     * Declines/ends the call via LinphoneManager
     *
     * ANR_FIX: Linphone Core is NOT thread-safe. Must call from main thread.
     * This is called from Telecom callbacks which run on telecomScope (Dispatchers.IO).
     */
    private suspend fun handleDisconnect(context: Context, callUUID: String, sipCallId: String) {
        // RACE_FIX: Notify Telecom of disconnect FIRST via scope, then cleanup.
        // This prevents the race where LinphoneManager.End also calls setCallDisconnected()
        // but can't find the mapping because we already removed it.
        val scope = callControlScopes[callUUID]
        if (scope != null) {
            try {
                scope.disconnect(android.telecom.DisconnectCause(android.telecom.DisconnectCause.LOCAL))
                Log.i(TAG, " [handleDisconnect] Telecom notified of disconnect for UUID: $callUUID")
            } catch (e: Exception) {
                Log.e(TAG, " [handleDisconnect] Failed to disconnect in Telecom: ${e.message}", e)
            }
        }

        // End call in Linphone
        withContext(Dispatchers.Main) {
            try {
                val linphoneManager = LinphoneManager.getInstance(context)
                linphoneManager.endCallById(sipCallId)
                Log.i(TAG, " Call ended via LinphoneManager")
            } catch (e: Exception) {
                Log.e(TAG, " Failed to end call: ${e.message}", e)
            }
        }

        // Cleanup call resources
        if (activeCallUUID == callUUID) {
            activeCallUUID = null
        }
        callMappings.remove(callUUID)
        callControlScopes.remove(callUUID)
        callJobs[callUUID]?.cancel()
        callJobs.remove(callUUID)
        Log.i(TAG, " Cleaned up call resources for UUID: $callUUID")
    }

    /**
     * ANDROID_VIS_APP: Handle call resume (un-hold)
     *
     * DEADLOCK_FIX: Uses resumeCallById() which runs on CoreThread via postOnCoreThread.
     * Previous implementation used withContext(Dispatchers.Main) and accessed core.calls
     * directly, causing deadlock when CoreThread held the Core lock (e.g., during conference).
     */
    private fun handleResume(context: Context, sipCallId: String) {
        try {
            val linphoneManager = LinphoneManager.getInstance(context)
            linphoneManager.resumeCallById(sipCallId)
            Log.i(TAG, " Call resume requested via CoreThread")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to resume call: ${e.message}", e)
        }
    }

    /**
     * ANDROID_VIS_APP: Handle call pause (hold)
     *
     * DEADLOCK_FIX: Uses pauseCallById() which runs on CoreThread via postOnCoreThread.
     * Previous implementation used withContext(Dispatchers.Main) and accessed core.calls
     * directly, causing deadlock when CoreThread held the Core lock (e.g., during conference).
     */
    private fun handlePause(context: Context, sipCallId: String) {
        try {
            val linphoneManager = LinphoneManager.getInstance(context)
            linphoneManager.pauseCallById(sipCallId)
            Log.i(TAG, " Call pause requested via CoreThread")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to pause call: ${e.message}", e)
        }
    }

    /**
     * CRITICAL FIX: Notify Telecom that call is now ACTIVE (answered)
     *
     * When user accepts call (via notification or CallActivity), Linphone accepts it
     * but Telecom still thinks it's ringing. We must call setActive() to notify Telecom.
     *
     * Without this, Telecom keeps ringing in Bluetooth headset even during active call!
     *
     * @param sipCallId SIP Call ID from Linphone
     *
     * */
    fun setCallActive(sipCallId: String?) {
        if (sipCallId == null) {
            Log.w(TAG, "️ Cannot set call active - null SIP call ID")
            return
        }

        // RACE_CONDITION_FIX: Launch coroutine to wait for CallControlScope
        // CallControlScope may not be ready immediately after reportIncomingCall
        // We retry for up to 5 seconds to handle this race condition
telecomScope.launch {
            try {
                // Find UUID from SIP Call ID
                val callUUID = callMappings.entries.find { it.value == sipCallId }?.key
                if (callUUID == null) {
                    Log.w(TAG, "️ Cannot find Telecom UUID for SIP call ID: $sipCallId")
                    return@launch
                }

                // Retry for max 5 seconds (50 attempts * 100ms) waiting for CallControlScope
                var scope: CallControlScope? = null
                var attempts = 0
                while (scope == null && attempts < 50) {
                    scope = callControlScopes[callUUID]
                    if (scope == null) {
                        if (attempts == 0) {
                            Log.i(TAG, " Waiting for CallControlScope for UUID: $callUUID")
                        }
                        delay(100)  // Wait 100ms before retry
                        attempts++
                    }
                }

                if (scope == null) {
                    Log.e(TAG, " CallControlScope not ready after 5s for UUID: $callUUID")
                    return@launch
                }

                // Notify Telecom that call is active
                Log.i(TAG, " Setting call ACTIVE in Telecom (UUID: $callUUID, SIP: $sipCallId, waited ${attempts * 100}ms)")
                try {
                    scope.setActive()
                    activeCallUUID = callUUID
                    Log.i(TAG, " Call set to ACTIVE in Telecom - Watch/BT audio should work correctly now")
                } catch (e: Exception) {
                    Log.e(TAG, " Failed to set call active: ${e.message}", e)
                }
            } catch (e: Exception) {
                Log.e(TAG, " Error in setCallActive: ${e.message}", e)
            }
        }
    }

    /**
     * Update the SIP Call ID for an existing Telecom mapping.
     *
     * Linphone SDK changes the sipCallId during SDP renegotiation
     * (OutgoingProgress → OutgoingInit → OutgoingProgress cycle).
     * The Telecom UUID stays the same but the SIP Call ID changes.
     * Without this update, setCallActive() can't find the call and
     * Telecom keeps the call in CONNECTING state forever.
     */
    fun updateSipCallId(oldSipCallId: String, newSipCallId: String) {
        if (oldSipCallId == newSipCallId) return

        val callUUID = callMappings.entries.find { it.value == oldSipCallId }?.key
        if (callUUID != null) {
            callMappings[callUUID] = newSipCallId
            Log.i(TAG, " [UPDATE_SIP_ID] Updated mapping: UUID=$callUUID, old=$oldSipCallId → new=$newSipCallId")
        } else {
            Log.w(TAG, "️ [UPDATE_SIP_ID] No mapping found for old SIP ID: $oldSipCallId")
        }
    }

    /**
     * Notify Telecom that call is now INACTIVE (on hold).
     *
     * Must be called when Linphone transitions to Paused/PausedByRemote.
     * Without this, Telecom thinks the call is still active:
     * - Android Auto shows call as active during hold
     * - Smartwatch shows wrong call state
     * - Volume keys control wrong audio stream
     * - Making a second call while first is "active" triggers warnings
     */
    fun setCallInactive(sipCallId: String?) {
        if (sipCallId == null) {
            Log.w(TAG, " Cannot set call inactive - null SIP call ID")
            return
        }

        telecomScope.launch {
            try {
                val callUUID = callMappings.entries.find { it.value == sipCallId }?.key
                if (callUUID == null) {
                    Log.w(TAG, " Cannot find Telecom UUID for SIP call ID: $sipCallId")
                    return@launch
                }

                val scope = callControlScopes[callUUID]
                if (scope == null) {
                    Log.w(TAG, " No CallControlScope for UUID: $callUUID")
                    return@launch
                }

                Log.i(TAG, " Setting call INACTIVE in Telecom (UUID: $callUUID, SIP: $sipCallId)")
                try {
                    scope.setInactive()
                    // Clear active UUID if this was the active call
                    if (activeCallUUID == callUUID) {
                        activeCallUUID = null
                    }
                    Log.i(TAG, " Call set to INACTIVE in Telecom (on hold)")
                } catch (e: Exception) {
                    Log.e(TAG, " Failed to set call inactive: ${e.message}", e)
                }
            } catch (e: Exception) {
                Log.e(TAG, " Error in setCallInactive: ${e.message}", e)
            }
        }
    }

    /**
     * WATCH_FIX: Notify Telecom that call has been disconnected
     *
     * When call ends from Linphone side (user hangs up or remote party ends call),
     * we must notify Telecom so that:
     * - Samsung Watch stops showing the call as active
     * - Bluetooth headset gets proper disconnect signal
     * - Call history is properly updated
     *
     * Without this, Telecom thinks call is still active!
     *
     * @param sipCallId SIP Call ID from Linphone
     * @param cause The reason for disconnection (default: LOCAL for user hangup)
     *
     * */
    fun setCallDisconnected(sipCallId: String?, cause: Int = android.telecom.DisconnectCause.LOCAL) {
        if (sipCallId == null) {
            Log.w(TAG, " Cannot disconnect call - null SIP call ID")
            return
        }

        telecomScope.launch {
            try {
                // Find UUID from SIP Call ID
                var callUUID = callMappings.entries.find { it.value == sipCallId }?.key

                // SIPID_MISMATCH_FIX: If not found by sipCallId, the ID may have changed
                // during SDP renegotiation. Try to find by any remaining mapping.
                // This prevents ghost calls in Android Auto / smartwatch.
                if (callUUID == null && callMappings.size == 1) {
                    // Only one call left - it must be this one
                    callUUID = callMappings.keys.firstOrNull()
                    if (callUUID != null) {
                        Log.w(TAG, " SIP ID mismatch, using last remaining mapping: UUID=$callUUID")
                    }
                }

                if (callUUID == null) {
                    Log.w(TAG, " Cannot find Telecom UUID for SIP call ID: $sipCallId (may already be cleaned up)")
                    return@launch
                }

                // Get CallControlScope
                val scope = callControlScopes[callUUID]
                if (scope == null) {
                    Log.w(TAG, " No CallControlScope for UUID: $callUUID (cleaning up mappings)")
                    // Clean up orphaned mappings
                    callMappings.remove(callUUID)
                    callJobs[callUUID]?.cancel()
                    callJobs.remove(callUUID)
                    return@launch
                }

                // Notify Telecom that call is disconnected
                Log.i(TAG, " Notifying Telecom: call DISCONNECTED (UUID: $callUUID, SIP: $sipCallId, cause: $cause)")
                try {
                    scope.disconnect(android.telecom.DisconnectCause(cause))
                    Log.i(TAG, " Telecom notified of call disconnect - Watch should stop showing call")
                } catch (e: Exception) {
                    Log.e(TAG, " Failed to disconnect call in Telecom: ${e.message}", e)
                }

                // Clean up all resources
                if (activeCallUUID == callUUID) {
                    activeCallUUID = null
                }
                callMappings.remove(callUUID)
                callControlScopes.remove(callUUID)
                callJobs[callUUID]?.cancel()
                callJobs.remove(callUUID)
                Log.i(TAG, " Cleaned up Telecom resources for UUID: $callUUID")

            } catch (e: Exception) {
                Log.e(TAG, " Error in setCallDisconnected: ${e.message}", e)
            }
        }
    }

    // Track which UUID is currently the active (foreground) call
    // Updated by setCallActive/setCallInactive to always point to the right scope
    @Volatile
    private var activeCallUUID: String? = null

    /**
     * Get the CallControlScope for the active (foreground) call.
     * In multi-call scenarios, returns the scope of the active call, not the held one.
     * Falls back to the last scope if activeCallUUID is not set.
     */
    private fun getActiveCallScope(): CallControlScope? {
        val activeUUID = activeCallUUID
        if (activeUUID != null) {
            val scope = callControlScopes[activeUUID]
            if (scope != null) return scope
        }
        // Fallback: return last added scope (most recent call)
        return callControlScopes.values.lastOrNull()
    }

    /**
     * TELECOM_AUDIO: Helper to convert Telecom endpoint type to string for logging
     *
     * Maps CallEndpointCompat type constants to human-readable strings
     * for better debugging logs
     *
     * */
    private fun endpointTypeToString(type: Int): String {
        return when (type) {
            CallEndpointCompat.TYPE_UNKNOWN -> "UNKNOWN"
            CallEndpointCompat.TYPE_EARPIECE -> "EARPIECE"
            CallEndpointCompat.TYPE_BLUETOOTH -> "BLUETOOTH"
            CallEndpointCompat.TYPE_WIRED_HEADSET -> "WIRED_HEADSET"
            CallEndpointCompat.TYPE_SPEAKER -> "SPEAKER"
            CallEndpointCompat.TYPE_STREAMING -> "STREAMING"
            else -> "UNEXPECTED: $type"
        }
    }

    /**
     * AUDIO_ROUTING_UI: Request endpoint change via Telecom
     *
     * Called from CallActivity when user selects an audio device from the menu.
     * Uses CallControlScope.requestEndpointChange() to ask Telecom to switch.
     *
     * @param endpointIdentifier The identifier of the endpoint to switch to
     *
     * */
    fun requestAudioEndpointChange(endpointIdentifier: String) {
        val endpoint = availableAudioEndpoints.find { it.identifier.toString() == endpointIdentifier }
        if (endpoint == null) {
            Log.w(TAG, " Endpoint not found: $endpointIdentifier")
            return
        }

        // TELECOM_RESET: User explicitly selected a device from the menu.
        // Clear the telecomEarpieceBroken flag so Telecom sync works normally.
        LinphoneManager.getInstanceOrNull()?.resetTelecomEarpieceBroken()

        // MULTI_CALL_AUDIO: Use the most recently added scope (active call)
        // In multi-call, the last entry is the active one, earlier entries are on hold
        val scope = getActiveCallScope()
        if (scope == null) {
            Log.w(TAG, " No active CallControlScope to request endpoint change")
            return
        }

        telecomScope.launch {
            try {
                Log.i(TAG, " Requesting endpoint change to: ${endpoint.name} (${endpointTypeToString(endpoint.type)})")
                scope.requestEndpointChange(endpoint)
                Log.i(TAG, " Endpoint change requested successfully")

                // SPEAKER_TO_BT_FIX: When switching from Speaker to Bluetooth, Xiaomi/MIUI
                // Telecom has a race condition: clearCommunicationDevice(speaker) generates
                // async onCommunicationDeviceChanged callbacks that bounce the audio back.
                // On some devices this happens multiple times (BT→SPEAKER→BT→EARPIECE→SPEAKER).
                // Retry up to 3 times with increasing delays to let the routing stabilize.
                if (endpoint.type == CallEndpointCompat.TYPE_BLUETOOTH) {
                    for (attempt in 1..3) {
                        val waitMs = if (attempt == 1) 200L else 500L
                        delay(waitMs)
                        val currentType = currentAudioEndpoint?.type
                        if (currentType == CallEndpointCompat.TYPE_BLUETOOTH) {
                            Log.i(TAG, " BT endpoint stable after attempt $attempt")
                            break
                        }
                        Log.w(TAG, " Endpoint bounced back to ${endpointTypeToString(currentType ?: -1)} after BT request (attempt $attempt/3), retrying")
                        scope.requestEndpointChange(endpoint)
                        Log.i(TAG, " BT endpoint retry #$attempt requested")
                    }
                }

                // XIAOMI_EARPIECE_MENU_FIX: When user selects Earpiece from the audio menu,
                // Xiaomi/MIUI silently rejects the switch (EndpointChangeTransaction code=1).
                // requestEndpointChange() is a suspend function that waits for completion,
                // so when it returns the endpoint is in its final state. If still not on
                // earpiece, use the same forceEarpieceDirect fallback as toggleSpeaker.
                if (endpoint.type == CallEndpointCompat.TYPE_EARPIECE) {
                    delay(100)
                    val currentType = currentAudioEndpoint?.type
                    if (currentType != CallEndpointCompat.TYPE_EARPIECE) {
                        Log.w(TAG, " Earpiece switch failed (current: ${endpointTypeToString(currentType ?: -1)}), using forceEarpieceDirect fallback")
                        val linphoneManager = LinphoneManager.getInstanceOrNull()
                        if (linphoneManager != null) {
                            linphoneManager.markTelecomEarpieceBroken()
                            withContext(Dispatchers.Main) {
                                linphoneManager.forceEarpieceDirect()
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, " Failed to request endpoint change: ${e.message}", e)
            }
        }
    }

    /**
     * AUDIO_ROUTING_UI: Get current available endpoints for UI
     *
     * Returns list of available audio endpoints that can be shown in a menu.
     * Called synchronously from UI thread.
     *
     * */
    fun getAvailableAudioEndpoints(): List<AudioEndpointInfo> {
        return availableAudioEndpoints.map {
            AudioEndpointInfo(it.name.toString(), it.type, it.identifier.toString())
        }
    }

    /**
     * AUDIO_ROUTING_UI: Check if Bluetooth endpoint is available
     *
     * Quick check for UI to know if BT button should be shown.
     *
     * */
    fun isBluetoothAvailable(): Boolean {
        return availableAudioEndpoints.any { it.type == CallEndpointCompat.TYPE_BLUETOOTH }
    }

    /**
     * VIDEO_AUTO_SPEAKER: Request speaker endpoint via Telecom
     *
     * Called by LinphoneManager.enableSpeaker() to sync Telecom with Linphone.
     * Finds the speaker endpoint and requests a change to it.
     *
     * */
    fun requestSpeaker() {
        val speakerEndpoint = availableAudioEndpoints.find { it.type == CallEndpointCompat.TYPE_SPEAKER }
        if (speakerEndpoint == null) {
            Log.w(TAG, " [requestSpeaker] No speaker endpoint available")
            return
        }

        val scope = getActiveCallScope()
        if (scope == null) {
            Log.w(TAG, " [requestSpeaker] No active CallControlScope")
            return
        }

        telecomScope.launch {
            try {
                Log.i(TAG, " [requestSpeaker] Requesting speaker endpoint via Telecom")
                scope.requestEndpointChange(speakerEndpoint)
                Log.i(TAG, " [requestSpeaker] Speaker endpoint requested successfully")
            } catch (e: Exception) {
                Log.e(TAG, " [requestSpeaker] Failed: ${e.message}", e)
            }
        }
    }

    /**
     * TOGGLE_SPEAKER_FIX: Request earpiece endpoint via Telecom
     *
     * Called by LinphoneManager.toggleSpeaker() to sync Telecom with Linphone
     * when switching from speaker to earpiece.
     *
     * XIAOMI_EARPIECE_FIX: Xiaomi/MIUI Telecom accepts earpiece request without
     * throwing exceptions, but silently fails (EndpointChangeTransaction code=1).
     * We verify the endpoint actually changed after a timeout and invoke the
     * fallback callback if it didn't.
     *
     * @param onFallback Called if Telecom fails to switch within timeout
     */
    fun requestEarpiece(onFallback: (() -> Unit)? = null) {
        val earpieceEndpoint = availableAudioEndpoints.find { it.type == CallEndpointCompat.TYPE_EARPIECE }
        if (earpieceEndpoint == null) {
            Log.w(TAG, " [requestEarpiece] No earpiece endpoint available")
            return
        }

        val scope = getActiveCallScope()
        if (scope == null) {
            Log.w(TAG, " [requestEarpiece] No active CallControlScope")
            return
        }

        telecomScope.launch {
            try {
                Log.i(TAG, " [requestEarpiece] Requesting earpiece endpoint via Telecom")
                scope.requestEndpointChange(earpieceEndpoint)
                Log.i(TAG, " [requestEarpiece] Earpiece endpoint requested successfully")

                // XIAOMI_EARPIECE_FIX: Verify the endpoint actually changed
                // Xiaomi Telecom silently fails (code=1) without throwing exceptions.
                // requestEndpointChange() is a suspend function that returns AFTER the
                // Telecom transaction completes (~2s on Xiaomi), so the endpoint is already
                // in its final state. A short delay allows the onCurrentEndpointChanged
                // callback to propagate before we check.
                if (onFallback != null) {
                    delay(100)
                    val currentType = currentAudioEndpoint?.type
                    if (currentType != CallEndpointCompat.TYPE_EARPIECE) {
                        Log.w(TAG, " [requestEarpiece] Endpoint still ${endpointTypeToString(currentType ?: -1)} after verification, using fallback")
                        withContext(Dispatchers.Main) {
                            onFallback()
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, " [requestEarpiece] Failed: ${e.message}", e)
                // Also use fallback on exception
                if (onFallback != null) {
                    withContext(Dispatchers.Main) {
                        onFallback()
                    }
                }
            }
        }
    }

    /**
     * AUDIO_ROUTING_UI: Check if current endpoint is Bluetooth
     *
     * Quick check for UI to know if BT is currently active.
     *
     * */
    fun isBluetoothActive(): Boolean {
        return currentAudioEndpoint?.type == CallEndpointCompat.TYPE_BLUETOOTH
    }

    /**
     * VIDEO_AUTO_SPEAKER: Check if wired headset is available
     *
     * Used to determine if we should auto-enable speaker when video is activated.
     *
     * */
    fun isWiredHeadsetAvailable(): Boolean {
        return availableAudioEndpoints.any { it.type == CallEndpointCompat.TYPE_WIRED_HEADSET }
    }

    /**
     * VIDEO_AUTO_SPEAKER: Check if any external audio device (BT, wired headset, car) is available
     *
     * If an external audio device is connected, we should not auto-switch to speaker for video.
     * This includes: Bluetooth headset, wired headset, Android Auto, etc.
     *
     * */
    fun isExternalAudioDeviceAvailable(): Boolean {
        return availableAudioEndpoints.any {
            it.type == CallEndpointCompat.TYPE_BLUETOOTH ||
            it.type == CallEndpointCompat.TYPE_WIRED_HEADSET ||
            it.type == CallEndpointCompat.TYPE_STREAMING  // Android Auto, etc.
        }
    }

    /**
     * MIUI_FALLBACK: Check if Telecom audio routing is available
     *
     * On some devices (like Xiaomi/Redmi with MIUI), the CallControlScope
     * never gets activated and availableAudioEndpoints stays empty.
     * This check allows LinphoneManager to fall back to AudioManager.
     *
     * */
    fun isTelecomAudioAvailable(): Boolean {
        return availableAudioEndpoints.isNotEmpty() && callControlScopes.isNotEmpty()
    }
}
