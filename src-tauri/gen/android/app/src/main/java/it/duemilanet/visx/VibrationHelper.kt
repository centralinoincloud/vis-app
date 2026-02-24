package it.duemilanet.visx

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

/**
 * Helper for managing vibration during incoming calls.
 *
 * Handles loop vibration that continues until the call is answered/rejected.
 * Respects ringer mode (vibrates only in VIBRATE mode or NORMAL with vibration enabled).
 */
object VibrationHelper {
    private const val TAG = "VibrationHelper"

    private var vibrator: Vibrator? = null
    private var isVibrating = false

    // Vibration pattern: pause 0ms, vibrate 1000ms, pause 500ms, vibrate 1000ms
    private val vibrationPattern = longArrayOf(0, 1000, 500, 1000)

    /**
     * Start loop vibration for incoming call.
     * Only vibrates if phone is in vibration mode or normal mode with vibration enabled.
     */
    fun startVibration(context: Context) {
        if (isVibrating) {
            Log.d(TAG, "Already vibrating, skipping")
            return
        }

        try {
            val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val ringerMode = audioManager.ringerMode

            Log.i(TAG, "Ringer mode: ${ringerModeToString(ringerMode)}")

            // Check if we should vibrate based on ringer mode
            val shouldVibrate = when (ringerMode) {
                AudioManager.RINGER_MODE_VIBRATE -> true
                AudioManager.RINGER_MODE_NORMAL -> {
                    // In normal mode, check if vibration is enabled for ringtone
                    @Suppress("DEPRECATION")
                    audioManager.shouldVibrate(AudioManager.VIBRATE_TYPE_RINGER)
                }
                AudioManager.RINGER_MODE_SILENT -> false
                else -> false
            }

            if (!shouldVibrate) {
                Log.i(TAG, "Not vibrating - ringer mode doesn't allow it")
                return
            }

            // Get vibrator service
            vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vibratorManager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                vibratorManager.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }

            if (vibrator?.hasVibrator() != true) {
                Log.w(TAG, "Device doesn't have vibrator")
                return
            }

            // AudioAttributes with USAGE_NOTIFICATION_RINGTONE tell Android this is
            // an incoming call vibration. Without this, Android classifies it as
            // USAGE_UNKNOWN and blocks it in VIBRATE ringer mode (IGNORED_FOR_SETTINGS).
            val audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()

            // Start vibration with loop (repeat from index 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createWaveform(vibrationPattern, 0), audioAttributes)
            } else {
                @Suppress("DEPRECATION")
                vibrator?.vibrate(vibrationPattern, 0, audioAttributes)
            }

            isVibrating = true
            Log.i(TAG, "Started loop vibration for incoming call")

        } catch (e: Exception) {
            Log.e(TAG, "Failed to start vibration: ${e.message}", e)
        }
    }

    /**
     * Stop vibration.
     * Called when call is answered, rejected, or ended.
     */
    fun stopVibration() {
        if (!isVibrating) {
            return
        }

        try {
            vibrator?.cancel()
            vibrator = null
            isVibrating = false
            Log.i(TAG, "Stopped vibration")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to stop vibration: ${e.message}", e)
        }
    }

    private fun ringerModeToString(mode: Int): String {
        return when (mode) {
            AudioManager.RINGER_MODE_NORMAL -> "NORMAL"
            AudioManager.RINGER_MODE_VIBRATE -> "VIBRATE"
            AudioManager.RINGER_MODE_SILENT -> "SILENT"
            else -> "UNKNOWN($mode)"
        }
    }
}
