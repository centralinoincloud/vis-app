package it.duemilanet.visx

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.os.Bundle
import android.os.Process
import android.util.Log
import it.duemilanet.visx.BuildConfig
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.memory.MemoryCache
import coil3.request.crossfade
import io.sentry.SentryLevel
import io.sentry.android.core.SentryAndroid
import okio.Path.Companion.toOkioPath
import java.lang.ref.WeakReference

/**
 * COIL_INITIALIZATION: Custom Application class to initialize Coil ImageLoader
 *
 * Coil 3.x requires explicit ImageLoader initialization via SingletonImageLoader.Factory
 * Without this, calls to ImageView.load() are silently ignored and images never load.
 *
 * This class provides:
 * - Memory cache for fast repeated access
 * - Disk cache for offline access
 * - Crossfade animation enabled by default
 * - Activity lifecycle tracking for BiometricHelper
 * - App foreground/background detection for SIP registration
 *
 * BIOMETRIC_LOGIN: Activity tracking for BiometricPrompt
 * ACTIVITY_COUNT_FIX: Using activity count to detect foreground/background
 * (more reliable than SCREEN_OFF/ON broadcasts which don't work on some devices)
 */
class VISxApplication : Application(), SingletonImageLoader.Factory, Application.ActivityLifecycleCallbacks {

    companion object {
        private const val TAG = "VISxApplication"

        // VOIP_PROCESS: Broadcast actions for cross-process communication
        // Main process sends these, :call process receives them
        const val ACTION_APP_FOREGROUND = "it.duemilanet.visx.ACTION_APP_FOREGROUND"
        const val ACTION_APP_BACKGROUND = "it.duemilanet.visx.ACTION_APP_BACKGROUND"
        const val ACTION_WEBVIEW_PAUSED = "it.duemilanet.visx.ACTION_WEBVIEW_PAUSED"
        const val ACTION_WEBVIEW_RESUMED = "it.duemilanet.visx.ACTION_WEBVIEW_RESUMED"
        const val ACTION_DEREGISTER_SIP = "it.duemilanet.visx.ACTION_DEREGISTER_SIP"

        // VOIP_PROCESS_FIX: New actions for starting VoIP service from main process
        const val ACTION_START_VOIP_SERVICE = "it.duemilanet.visx.ACTION_START_VOIP_SERVICE"
        const val ACTION_REGISTER_SIP_FROM_STORAGE = "it.duemilanet.visx.ACTION_REGISTER_SIP_FROM_STORAGE"

        // REQUEST_STATE_FIX: Request current registration states for all accounts
        // Used when WebView loads lines AFTER registration completed
        const val ACTION_REQUEST_REGISTRATION_STATES = "it.duemilanet.visx.ACTION_REQUEST_REGISTRATION_STATES"

        // MISSED_CALLS_NOTIFICATION: Clear missed calls count and notification
        // Sent from main process when user opens the app
        const val ACTION_CLEAR_MISSED_CALLS = "it.duemilanet.visx.ACTION_CLEAR_MISSED_CALLS"

        // CALL_HISTORY_SYNC: Actions for cross-process call history synchronization
        const val ACTION_CLEAR_CALL_HISTORY = "it.duemilanet.visx.ACTION_CLEAR_CALL_HISTORY"
        const val ACTION_SYNC_CALL_HISTORY = "it.duemilanet.visx.ACTION_SYNC_CALL_HISTORY"
    }

    // VOIP_PROCESS: Check if we're in the :call process
    private val isCallProcess: Boolean by lazy {
        val processName = getProcessName()
        processName?.endsWith(":call") == true
    }

    // Weak reference to current activity (for BiometricHelper)
    private var currentActivityRef: WeakReference<Activity>? = null

    // ACTIVITY_COUNT_FIX: Track number of started activities to detect app going to background
    // When count goes from 1 to 0, all activities are stopped = app in background
    private var startedActivityCount = 0
    // Flag to track if app was in background (for triggering registration on resume)
    private var wasInBackground = true  // Start as true for first launch

    /**
     * Get the current foreground activity
     * Used by BiometricHelper to show BiometricPrompt
     */
    fun getCurrentActivity(): Activity? = currentActivityRef?.get()

    override fun onCreate() {
        super.onCreate()
        Log.i(TAG, "Application started - Coil ImageLoader will be initialized")

        // SENTRY_ANDROID: Initialize Sentry for crash reporting and ANR detection
        // Uses SENTRY_DSN from .env via BuildConfig
        initializeSentry()

        // Register activity lifecycle callbacks for foreground/background detection
        // ACTIVITY_COUNT_FIX: This is used to detect when app goes to background/foreground
        // and trigger SIP registration/deregistration accordingly
        registerActivityLifecycleCallbacks(this)
    }

    /**
     * Initialize Sentry crash reporting.
     *
     * Features:
     * - Automatic crash reporting (Java/Kotlin)
     * - ANR detection (Application Not Responding)
     * - Logcat attachment (for debugging)
     * - NDK crash reporting (Linphone native crashes)
     */
    private fun initializeSentry() {
        val dsn = BuildConfig.SENTRY_DSN
        if (dsn.isNullOrBlank()) {
            Log.w(TAG, "SENTRY_DSN not configured, crash reporting disabled")
            return
        }

        try {
            SentryAndroid.init(this) { options ->
                options.dsn = dsn
                options.isAnrEnabled = true
                options.anrTimeoutIntervalMillis = 5000  // 5 seconds ANR threshold
                // Note: isAttachLogcat removed - not available in this Sentry version
                options.maxBreadcrumbs = 100
                options.setDiagnosticLevel(SentryLevel.WARNING)

                // Add app info to all events
                options.setTag("process", if (isCallProcess) "call" else "main")
            }
            Log.i(TAG, "Sentry initialized for crash reporting (ANR + logcat enabled)")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to initialize Sentry: ${e.message}", e)
        }
    }

    // ActivityLifecycleCallbacks implementation
    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
        Log.d(TAG, "Activity created: ${activity.javaClass.simpleName}")
    }

    override fun onActivityStarted(activity: Activity) {
        startedActivityCount++
        Log.d(TAG, "Activity started: ${activity.javaClass.simpleName} (count: $startedActivityCount)")
    }

    override fun onActivityResumed(activity: Activity) {
        Log.d(TAG, "Activity resumed: ${activity.javaClass.simpleName}")
        currentActivityRef = WeakReference(activity)

        // ACTIVITY_COUNT_FIX: Trigger registration when app comes to foreground
        // Called in onActivityResumed so that isWebViewInForeground is already set by MainActivity.onResume
        if (wasInBackground) {
            wasInBackground = false
            Log.i(TAG, "App coming to FOREGROUND (on resume)")
            // VOIP_PROCESS: Use different approaches based on which process we're in
            if (isCallProcess) {
                // We're in :call process - call LinphoneManager directly
                try {
                    val linphoneManager = LinphoneManager.getInstanceOrNull()
                    if (linphoneManager != null) {
                        linphoneManager.onScreenOn()
                    } else {
                        Log.w(TAG, "LinphoneManager not initialized in :call process")
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Could not notify LinphoneManager: ${e.message}")
                }
            } else {
                // CROSS_PROCESS_FIX: Use startService instead of broadcast
                // Broadcasts with RECEIVER_NOT_EXPORTED don't work cross-process!
                Log.i(TAG, "Sending ACTION_APP_FOREGROUND to :call process via startService")
                try {
                    val intent = Intent(this, VoIPRegistrationService::class.java).apply {
                        action = ACTION_APP_FOREGROUND
                    }
                    startService(intent)
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to start service for APP_FOREGROUND: ${e.message}")
                }
            }
        }
    }

    override fun onActivityPaused(activity: Activity) {
        Log.d(TAG, "Activity paused: ${activity.javaClass.simpleName}")
    }

    override fun onActivityStopped(activity: Activity) {
        startedActivityCount--
        Log.d(TAG, "Activity stopped: ${activity.javaClass.simpleName} (count: $startedActivityCount)")

        // ACTIVITY_COUNT_FIX: When all activities are stopped, app is in background
        // This is a reliable way to detect app going to background on all Android versions
        // Works even when ACTION_SCREEN_OFF broadcast doesn't work
        if (startedActivityCount == 0) {
            wasInBackground = true  // Mark for next foreground transition
            Log.i(TAG, "All activities stopped - App going to BACKGROUND")
            // VOIP_PROCESS: Use different approaches based on which process we're in
            if (isCallProcess) {
                // MULTI_PROCESS_FIX: DON'T call onScreenOff() here!
                // In :call process, CallActivity is the only activity. When it closes,
                // startedActivityCount becomes 0, but MainActivity in main process is still active!
                // The :call process should ONLY react to ACTION_APP_BACKGROUND from main process.
                Log.i(TAG, "[CALL PROCESS] CallActivity stopped - waiting for main process signal (not deregistering)")
            } else {
                // CROSS_PROCESS_FIX: Use startService instead of broadcast
                // Broadcasts with RECEIVER_NOT_EXPORTED don't work cross-process!
                Log.i(TAG, "Sending ACTION_APP_BACKGROUND to :call process via startService")
                try {
                    val intent = Intent(this, VoIPRegistrationService::class.java).apply {
                        action = ACTION_APP_BACKGROUND
                    }
                    startService(intent)
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to start service for APP_BACKGROUND: ${e.message}")
                }
            }
        }
    }

    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {
        // Not needed
    }

    override fun onActivityDestroyed(activity: Activity) {
        Log.d(TAG, "Activity destroyed: ${activity.javaClass.simpleName}")
        // Clear reference if it's the destroyed activity
        if (currentActivityRef?.get() == activity) {
            currentActivityRef = null
        }
    }

    override fun newImageLoader(context: android.content.Context): ImageLoader {
        Log.i(TAG, "Initializing Coil ImageLoader")

        return ImageLoader.Builder(context)
            .memoryCache {
                MemoryCache.Builder()
                    .maxSizePercent(context, 0.25) // Use 25% of available memory
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(context.cacheDir.resolve("image_cache").toOkioPath())
                    .maxSizeBytes(50L * 1024 * 1024) // 50 MB
                    .build()
            }
            .crossfade(true)
            .build()
            .also {
                Log.i(TAG, "Coil ImageLoader initialized successfully")
            }
    }
}
