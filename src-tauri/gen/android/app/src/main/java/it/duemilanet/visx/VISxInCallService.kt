package it.duemilanet.visx

import android.os.Build
import android.telecom.Call
import android.telecom.InCallService
import android.util.Log
import androidx.annotation.RequiresApi

/**
 * ANDROID_AUTO: InCallService implementation for Android Auto integration
 *
 * This service receives call notifications from the Telecom framework
 * and is required for Android Auto to display incoming/outgoing calls.
 *
 * The service is bound by Android Auto when connected and receives
 * callbacks for call state changes.
 */
@RequiresApi(Build.VERSION_CODES.M)
class VISxInCallService : InCallService() {

    companion object {
        private const val TAG = "VISxInCallService"
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        Log.i(TAG, " [ANDROID_AUTO] onCallAdded: ${call.details?.handle}")
        Log.i(TAG, " [ANDROID_AUTO] Call state: ${callStateToString(call.state)}")
        Log.i(TAG, " [ANDROID_AUTO] Call direction: ${if (call.details?.callDirection == Call.Details.DIRECTION_INCOMING) "INCOMING" else "OUTGOING"}")
    }

    override fun onCallRemoved(call: Call) {
        super.onCallRemoved(call)
        Log.i(TAG, " [ANDROID_AUTO] onCallRemoved: ${call.details?.handle}")
    }

    override fun onBringToForeground(showDialpad: Boolean) {
        super.onBringToForeground(showDialpad)
        Log.i(TAG, " [ANDROID_AUTO] onBringToForeground: showDialpad=$showDialpad")
    }

    override fun onCallAudioStateChanged(state: android.telecom.CallAudioState?) {
        super.onCallAudioStateChanged(state)
        Log.i(TAG, " [ANDROID_AUTO] onCallAudioStateChanged: route=${state?.route}, supportedRouteMask=${state?.supportedRouteMask}")
    }

    private fun callStateToString(state: Int): String {
        return when (state) {
            Call.STATE_NEW -> "NEW"
            Call.STATE_DIALING -> "DIALING"
            Call.STATE_RINGING -> "RINGING"
            Call.STATE_HOLDING -> "HOLDING"
            Call.STATE_ACTIVE -> "ACTIVE"
            Call.STATE_DISCONNECTED -> "DISCONNECTED"
            Call.STATE_CONNECTING -> "CONNECTING"
            Call.STATE_DISCONNECTING -> "DISCONNECTING"
            Call.STATE_SELECT_PHONE_ACCOUNT -> "SELECT_PHONE_ACCOUNT"
            Call.STATE_SIMULATED_RINGING -> "SIMULATED_RINGING"
            Call.STATE_AUDIO_PROCESSING -> "AUDIO_PROCESSING"
            else -> "UNKNOWN($state)"
        }
    }
}
