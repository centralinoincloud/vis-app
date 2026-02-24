package it.duemilanet.visx

import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.WindowManager
import android.webkit.WebView
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray

/**
 * ANDROID_VIS_APP: Custom MainActivity with SIP lifecycle + VoIP push handling
 *
 * Features:
 * - onPause(): Deregisters SIP when app goes to background or screen locks
 * - onResume(): Re-registers SIP when app comes to foreground
 * - VoIP Push: Handles incoming calls via FCM push notifications
 * - Headless Mode: Launches in background to register SIP for incoming calls
 * - ACCEPT_CALL Receiver: Handles call acceptance from CallActivity (iOS-style)
 *
 * Based on va1/MainActivity.kt implementation
 */
class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  // SCREEN_STATE_FIX: screenStateReceiver moved to VISxApplication for reliability
  private var voipPushReceiver: BroadcastReceiver? = null
  private var acceptCallReceiver: BroadcastReceiver? = null
  private var transferSearchReceiver: BroadcastReceiver? = null
  private var registrationStateReceiver: BroadcastReceiver? = null
  // CALL_HISTORY_CROSS_PROCESS_FIX: Receiver for call history updates from :call process
private var callHistoryReceiver: BroadcastReceiver? = null

  // ANDROID SECURE STORAGE: Manager and bridge for encrypted credential storage
  private var secureStorage: SecureStorageManager? = null
  private var secureStorageBridge: AndroidSecureStorageBridge? = null

  companion object {
    private const val TAG = "MainActivity"

    // CALL_HISTORY_NOTIFY: Weak reference to current MainActivity instance
    // Used to notify WebView when call history is updated
    private var instanceRef: java.lang.ref.WeakReference<MainActivity>? = null

    /**
     * CALL_HISTORY_NOTIFY: Notify WebView that call history has been updated
     * Called from LinphoneManager after saving a call to SecureStorage
     * Dispatches a custom JavaScript event that Angular can listen to
     */
    @JvmStatic
    fun notifyCallHistoryUpdated() {
      val instance = instanceRef?.get()
      if (instance == null) {
        Log.w(TAG, "️ notifyCallHistoryUpdated: No MainActivity instance available")
        return
      }

      instance.webView?.let { webView ->
        // Run on UI thread since evaluateJavascript must be called from UI thread
        instance.runOnUiThread {
          try {
            // Dispatch custom event that Angular can listen to
            val js = """ (function() {
                console.log('[Native] Dispatching callHistoryUpdated event');
                window.dispatchEvent(new CustomEvent('callHistoryUpdated'));
              })(); """.trimIndent()

            webView.evaluateJavascript(js) { result ->
              Log.i(TAG, " callHistoryUpdated event dispatched to WebView")
            }
          } catch (e: Exception) {
            Log.e(TAG, " Failed to notify WebView of call history update", e)
          }
        }
      } ?: run {
        Log.w(TAG, "️ notifyCallHistoryUpdated: WebView not available")
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // CALL_HISTORY_NOTIFY: Store weak reference to this instance for WebView notifications
    instanceRef = java.lang.ref.WeakReference(this)

    // LINPHONE_INTEGRATION: Rimosso headless mode - non serve più con Linphone SDK nativo
    // SIP registration avviene nativamente in VoIPRegistrationService via LinphoneManager
    val isVoipPush = intent?.getBooleanExtra("voip_push_received", false) ?: false

    // ANDROID_VIS_APP: Check if launched with active call (from CallActivity)
    val activeCallId = intent?.getStringExtra("active_call_id")
    val activeCallUuid = intent?.getStringExtra("active_call_uuid")

    // ANDROID_VIS_APP: Setup lockscreen flags if handling active call
    if (activeCallId != null) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        Log.i("MainActivity", " Lockscreen flags set - showing over lockscreen for active call")
      } else {
        window.addFlags(
          WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
          WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        )
        Log.i("MainActivity", " Window flags set - showing over lockscreen for active call (API <27)")
      }
    }

    // AUDIO_FIX: Set volume control stream to MUSIC (Linphone uses MUSIC stream)
    // CRITICAL: Must be set BEFORE super.onCreate() to work properly
volumeControlStream = AudioManager.STREAM_MUSIC
    Log.i("MainActivity", " Volume control set to STREAM_MUSIC BEFORE super.onCreate()")

    // SYSTEM_BARS_THEME: Apply solid colors matching the Angular app theme
    super.onCreate(savedInstanceState)

    // Apply theme colors to status bar and navigation bar immediately
    applySystemBarsTheme()

    // Lock rotation to portrait on phones, allow on tablets (>=600dp)
    val isTablet = resources.configuration.smallestScreenWidthDp >= 600
    if (!isTablet) {
      requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    }

    Log.i("MainActivity", "MainActivity created")
    if (activeCallId != null) {
      Log.i("MainActivity", " Active call detected - CallID: $activeCallId, UUID: $activeCallUuid")
    }

    // ANDROID SECURE STORAGE: Initialize encrypted storage manager
    // CROSS_PROCESS_STORAGE: Pass context so Bridge can send intents to :call process
    try {
      secureStorage = SecureStorageManager(this)
      secureStorageBridge = AndroidSecureStorageBridge(this, secureStorage!!)
      Log.i("MainActivity", " SecureStorage initialized successfully")
    } catch (e: Exception) {
      Log.e("MainActivity", " Failed to initialize SecureStorage", e)
    }

    // ANDROID_VIS_APP: Check and request MANAGE_OWN_CALLS permission
    // Required for androidx.core.telecom to work
    checkAndRequestTelecomPermission()

    // ANDROID_VIS_APP: Request runtime permissions (audio/video/notifications)
    // Required for VoIP calls with Linphone SDK
checkAndRequestPermissions()

    // BATTERY_OPTIMIZATION: Disabled - FCM high-priority push should work without it
    // checkAndRequestBatteryOptimizationExemption()

    // ANDROID_VIS_APP: Register app with Telecom Framework (androidx.core.telecom)
    // This enables Android Auto, Bluetooth integration, and audio routing
    try {
      val registered = TelecomHelper.registerAppWithTelecom(this)
      if (registered) {
        Log.i("MainActivity", " Telecom Framework registered successfully")
      } else {
        Log.w("MainActivity", "️ Telecom Framework registration returned false")
      }
    } catch (e: Exception) {
      Log.e("MainActivity", " Failed to register Telecom: ${e.message}", e)
    }

    // ANDROID_VIS_APP: Register receivers
    // Note: Screen state receiver is registered in VISxApplication for reliability
    registerVoipPushReceiver()
    registerAcceptCallReceiver()
    registerTransferSearchReceiver()
    registerRegistrationStateReceiver()
    // CALL_HISTORY_CROSS_PROCESS_FIX: Register receiver for call history updates from :call process
    registerCallHistoryReceiver()

    // VOIP_PROCESS_FIX: Start VoIPRegistrationService so LinphoneManager lives in :call process
    // This ensures all VoIP operations happen in one process, preventing crashes on swipe
startVoIPService()

    // ANDROID_VIS_APP: Handle VoIP push if present
    if (isVoipPush) {
      handleVoipPushIntent(intent)
    }

    // TEL_INTENT: Handle tel: URI if app was launched with one
    handleTelIntent(intent)
  }

  /**
   * TEL_INTENT: Handle new intent when app is already running
   * Called when user clicks a tel: link while app is in foreground/background
   */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleTelIntent(intent)
  }

  /**
   * TEL_INTENT: Extract phone number from tel: URI or shared text and send to WebView
   * Supports ACTION_DIAL, ACTION_VIEW with tel: scheme, and ACTION_SEND with text
   */
  private fun handleTelIntent(intent: Intent?) {
    if (intent == null) return

    val action = intent.action
    val data = intent.data

    // Check if this is a tel: intent
    if ((action == Intent.ACTION_DIAL || action == Intent.ACTION_VIEW) && data?.scheme == "tel") {
      val phoneNumber = data.schemeSpecificPart
      if (!phoneNumber.isNullOrBlank()) {
        Log.i("MainActivity", " [TEL_INTENT] Received phone number: $phoneNumber")

        // Send to WebView after a delay to ensure it's ready
        window.decorView.postDelayed({
          sendPhoneNumberToWebView(phoneNumber)
        }, 500)
      }
    }
    // SHARE_INTENT: Handle shared text from other apps
    else if (action == Intent.ACTION_SEND && intent.type == "text/plain") {
      val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)
      if (!sharedText.isNullOrBlank()) {
        Log.i("MainActivity", " [SHARE_INTENT] Received shared text: $sharedText")
        val phoneNumber = extractPhoneNumber(sharedText)
        if (phoneNumber != null) {
          Log.i("MainActivity", " [SHARE_INTENT] Extracted phone number: $phoneNumber")
          window.decorView.postDelayed({
            sendPhoneNumberToWebView(phoneNumber)
          }, 500)
        } else {
          Log.w("MainActivity", " [SHARE_INTENT] No phone number found in shared text")
        }
      }
    }
    // APP_ACTIONS: Handle Google Assistant "Call [contact] with VIS X" command
    else if (action == Intent.ACTION_VIEW && intent.hasExtra("contactName")) {
      val contactName = intent.getStringExtra("contactName")
      if (!contactName.isNullOrBlank()) {
        Log.i("MainActivity", " [APP_ACTIONS] Received contact name from Google Assistant: $contactName")
        window.decorView.postDelayed({
          sendContactSearchToWebView(contactName)
        }, 500)
      }
    }
  }

  /**
   * APP_ACTIONS: Send contact name to WebView for search and call
   * Used when Google Assistant sends a "Call [contact] with VIS X" command
   */
  private fun sendContactSearchToWebView(contactName: String, retryCount: Int = 0) {
    val wv = webView
    if (wv == null) {
      Log.w("MainActivity", " [APP_ACTIONS] WebView not ready, retrying in 1s...")
      window.decorView.postDelayed({ sendContactSearchToWebView(contactName, retryCount) }, 1000)
      return
    }

    // Check if PhoneService is ready before dispatching
    val checkReadyJs = "(window.__phoneServiceReady === true)"
    wv.evaluateJavascript(checkReadyJs) { result ->
      val isReady = result == "true"
      Log.i("MainActivity", " [APP_ACTIONS] PhoneService ready: $isReady (retry $retryCount)")

      if (!isReady && retryCount < 30) {
        Log.w("MainActivity", " [APP_ACTIONS] PhoneService not ready, retrying...")
        window.decorView.postDelayed({ sendContactSearchToWebView(contactName, retryCount + 1) }, 500)
        return@evaluateJavascript
      }

      if (!isReady) {
        Log.e("MainActivity", " [APP_ACTIONS] PhoneService not ready after 30 retries, giving up")
        return@evaluateJavascript
      }

      // PhoneService is ready, dispatch the event
      val escapedName = contactName.replace("'", "\\'")
      val jsCode = """ (function() {
          try {
            console.log('[Native] Received contact search from Google Assistant: $escapedName');
            window.dispatchEvent(new CustomEvent('assistantCall', {
              detail: { contactName: '$escapedName' }
            }));
            return 'assistantCall event dispatched';
          } catch (error) {
            console.error('[Native] Error dispatching assistantCall:', error);
            return 'Error: ' + error.message;
          }
        })(); """.trimIndent()

      wv.evaluateJavascript(jsCode) { dispatchResult ->
        Log.i("MainActivity", " [APP_ACTIONS] Event sent to WebView: $dispatchResult")
      }
    }
  }

  /**
   * SHARE_INTENT: Extract phone number from shared text
   * Uses same logic as iOS ShareExtension for consistency
   */
  private fun extractPhoneNumber(text: String): String? {
    val trimmed = text.trim()

    // First try: clean the entire text and check if it's a valid number
    val cleanedDirect = cleanPhoneNumber(trimmed)
    val onlyDigitsAndPlus = cleanedDirect.all { it.isDigit() || it == '+' }
    if (onlyDigitsAndPlus && cleanedDirect.length >= 2) {
      Log.i("MainActivity", " [SHARE_INTENT] Direct match found: $cleanedDirect")
      return cleanedDirect
    }

    // Second try: use regex to find phone numbers in text
    val patterns = listOf(
      // International format: +39 123 456 7890 or +1-234-567-8901
      """\+?[0-9][0-9\s\-\.\(\)]{2,}[0-9]""",
      // Simple digits only (at least 3)
      """\d{3,}"""
    )

    for (pattern in patterns) {
      val regex = Regex(pattern)
      val match = regex.find(text)
      if (match != null) {
        val cleanNumber = cleanPhoneNumber(match.value)
        if (cleanNumber.length >= 2) {
          Log.i("MainActivity", " [SHARE_INTENT] Regex match found: $cleanNumber")
          return cleanNumber
        }
      }
    }

    return null
  }

  /**
   * SHARE_INTENT: Clean phone number by removing formatting characters
   * Keeps only digits and + (only at the beginning)
   * Same logic as iOS ShareExtension.cleanPhoneNumber()
   */
  private fun cleanPhoneNumber(number: String): String {
    // First decode URL encoded characters (e.g., %20 for space)
    val decoded = try {
      java.net.URLDecoder.decode(number, "UTF-8")
    } catch (e: Exception) {
      number
    }

    // Keep only digits and + at the start
    val result = StringBuilder()
    for ((index, char) in decoded.withIndex()) {
      if (char.isDigit()) {
        result.append(char)
      } else if (char == '+' && index == 0) {
        result.append(char)
      }
    }
    return result.toString()
  }

  /**
   * TEL_INTENT: Send phone number to WebView via JavaScript event
   * Angular app should listen for 'telIntent' event
   * Waits for PhoneService to be ready before dispatching
   */
  private fun sendPhoneNumberToWebView(phoneNumber: String, retryCount: Int = 0) {
    val wv = webView
    if (wv == null) {
      Log.w("MainActivity", " [TEL_INTENT] WebView not ready, retrying in 1s...")
      window.decorView.postDelayed({ sendPhoneNumberToWebView(phoneNumber, retryCount) }, 1000)
      return
    }

    // Check if PhoneService is ready before dispatching
    val checkReadyJs = "(window.__phoneServiceReady === true)"
    wv.evaluateJavascript(checkReadyJs) { result ->
      val isReady = result == "true"
      Log.i("MainActivity", " [TEL_INTENT] PhoneService ready: $isReady (retry $retryCount)")

      if (!isReady && retryCount < 30) {
        // PhoneService not ready, retry in 500ms (max 30 retries = 15 seconds)
        Log.w("MainActivity", " [TEL_INTENT] PhoneService not ready, retrying...")
        window.decorView.postDelayed({ sendPhoneNumberToWebView(phoneNumber, retryCount + 1) }, 500)
        return@evaluateJavascript
      }

      if (!isReady) {
        Log.e("MainActivity", " [TEL_INTENT] PhoneService not ready after 30 retries, giving up")
        return@evaluateJavascript
      }

      // PhoneService is ready, dispatch the event
      val jsCode = """ (function() {
          try {
            console.log('[Native] Received tel: intent with number: $phoneNumber');
            window.dispatchEvent(new CustomEvent('telIntent', {
              detail: { phoneNumber: '$phoneNumber' }
            }));
            return 'telIntent event dispatched';
          } catch (error) {
            console.error('[Native] Error dispatching telIntent:', error);
            return 'Error: ' + error.message;
          }
        })(); """.trimIndent()

      wv.evaluateJavascript(jsCode) { dispatchResult ->
        Log.i("MainActivity", " [TEL_INTENT] Event sent to WebView: $dispatchResult")
      }
    }
  }

  /**
   * VOIP_PROCESS_FIX: Start VoIPRegistrationService in :call process
   * This ensures LinphoneManager is initialized in the :call process
   * where CallActivity also runs, preventing process isolation issues
   */
  private fun startVoIPService() {
Log.i("MainActivity", "[VOIP_PROCESS] Starting VoIPRegistrationService")
try {
      val serviceIntent = Intent(this, VoIPRegistrationService::class.java).apply {
        action = VISxApplication.ACTION_START_VOIP_SERVICE
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        startForegroundService(serviceIntent)
      } else {
        startService(serviceIntent)
      }

      Log.i("MainActivity", " VoIPRegistrationService started in :call process")
    } catch (e: Exception) {
      Log.e("MainActivity", " Failed to start VoIPRegistrationService: ${e.message}", e)
    }
  }

  /**
   * ANDROID_VIS_APP: Handle VoIP push intent received from FCM/VoIPRegistrationService
   */
  private fun handleVoipPushIntent(intent: Intent?) {
    val callId = intent?.getStringExtra("voip_call_id")
    val callerName = intent?.getStringExtra("voip_caller_name")
    val callerNumber = intent?.getStringExtra("voip_caller_number")
    val registerServer = intent?.getStringExtra("voip_register_server")
Log.i("MainActivity", "[VoIP PUSH] Handling incoming call")
    Log.i("MainActivity", "Call ID: $callId")
    Log.i("MainActivity", "Caller: $callerName ($callerNumber)")
    Log.i("MainActivity", "Server: $registerServer")
// WebView will auto-register to the specified server when it receives this data
    // JavaScript will handle the registration and wait for INVITE
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView

    Log.i("MainActivity", "WebView initialized and stored")

    // SYSTEM_BARS_THEME: Reapply after WebView init (Tauri may override)
    applySystemBarsTheme()

    // ZOOM_DISABLE: Disable pinch-to-zoom in WebView
    // This prevents accidental zoom when user touches screen with two fingers
webView.settings.apply {
      setSupportZoom(false)
      builtInZoomControls = false
      displayZoomControls = false
    }
    Log.i("MainActivity", " WebView zoom disabled")

    // Secure Storage: Add JavaScript bridge to WebView
    // This exposes window.SecureStorage to JavaScript code
    if (secureStorageBridge != null) {
      try {
        webView.addJavascriptInterface(secureStorageBridge!!, "SecureStorage")
        Log.i("MainActivity", " SecureStorage bridge registered - available as window.SecureStorage")
      } catch (e: Exception) {
        Log.e("MainActivity", " Failed to register SecureStorage bridge", e)
      }
    } else {
      Log.w("MainActivity", "️ SecureStorageBridge is null, bridge not registered")
    }

    // DEVICE_CONTACTS: Add JavaScript bridge for device contact search
    // This exposes window.DeviceContacts to JavaScript code
    try {
      val contactsBridge = ContactsBridge(this)
      webView.addJavascriptInterface(contactsBridge, "DeviceContacts")
      Log.i("MainActivity", " DeviceContacts bridge registered - available as window.DeviceContacts")
    } catch (e: Exception) {
      Log.e("MainActivity", " Failed to register DeviceContacts bridge", e)
    }

    // CALL_TRANSFER: ContactSearchBridge now uses native API calls (no WebView needed)
    // TransferActivity initializes ContactSearchBridge itself with Context
// Removed WebView dependency
  }

  override fun onPause() {
    super.onPause()
Log.i("MainActivity", "App going to background (onPause)")
// VOIP_PROCESS: Send broadcast to :call process instead of calling LinphoneManager directly
    // LinphoneManager now lives in :call process, not in main process
Log.i("MainActivity", " Sending WEBVIEW_PAUSED broadcast to :call process")
    sendBroadcast(Intent(VISxApplication.ACTION_WEBVIEW_PAUSED).setPackage(packageName))
  }

  override fun onResume() {
    super.onResume()
Log.i("MainActivity", "App returning to foreground (onResume)")
// VOIP_PROCESS: Send broadcast to :call process instead of calling LinphoneManager directly
    // LinphoneManager now lives in :call process, not in main process
Log.i("MainActivity", " Sending WEBVIEW_RESUMED broadcast to :call process")
    sendBroadcast(Intent(VISxApplication.ACTION_WEBVIEW_RESUMED).setPackage(packageName))

    // SYSTEM_BARS_THEME: Reapply theme colors after delays
    // Multiple delays to ensure colors are applied after Tauri/WebView initialization
    window.decorView.postDelayed({ applySystemBarsTheme() }, 100)
    window.decorView.postDelayed({ applySystemBarsTheme() }, 500)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      // SYSTEM_BARS_THEME: Reapply when window gets focus
      applySystemBarsTheme()
    }
  }

  /**
   * SYSTEM_BARS_THEME: Apply theme colors to system bars
   * Uses WindowInsetsControllerCompat for reliable icon color control
   */
  private fun applySystemBarsTheme() {
    try {
      val themeHelper = ThemeHelper(this)
      val colors = themeHelper.getColors()

      // Sync Android night mode with app theme
      // This ensures themes.xml (values vs values-night) matches our theme
      val nightMode = if (colors.isDark) {
        AppCompatDelegate.MODE_NIGHT_YES
      } else {
        AppCompatDelegate.MODE_NIGHT_NO
      }
      if (AppCompatDelegate.getDefaultNightMode() != nightMode) {
        AppCompatDelegate.setDefaultNightMode(nightMode)
      }

      // CRITICAL: Disable edge-to-edge mode to allow solid bar colors
      WindowCompat.setDecorFitsSystemWindows(window, true)

      // Set system bar colors
      window.statusBarColor = colors.background
      window.navigationBarColor = colors.menuBackground

      // Android 10+: Disable automatic contrast adjustment for navigation bar
      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
        window.isNavigationBarContrastEnforced = false
      }

      // Use WindowInsetsControllerCompat for reliable icon appearance
      val controller = WindowInsetsControllerCompat(window, window.decorView)

      // Light appearance = dark icons (for light backgrounds)
      // Dark appearance = light icons (for dark backgrounds)
      controller.isAppearanceLightStatusBars = !colors.isDark
      controller.isAppearanceLightNavigationBars = !colors.isDark

      Log.i("MainActivity", " System bars theme applied: isDark=${colors.isDark}, nightMode=$nightMode, status=#${Integer.toHexString(colors.background)}, nav=#${Integer.toHexString(colors.menuBackground)}")
    } catch (e: Exception) {
      Log.e("MainActivity", " Failed to apply system bars theme: ${e.message}")
    }
  }

  // SCREEN_STATE_FIX: Screen state receiver moved to VISxApplication for reliability
  // The Application class lives longer than Activity and won't miss SCREEN_OFF broadcasts
  // when Activity is in background or destroyed. See VISxApplication.kt
/**
   * ANDROID_VIS_APP: Register VoIP push receiver
   * Listens for broadcasts from VoIPRegistrationService
   */
  private fun registerVoipPushReceiver() {
    if (voipPushReceiver != null) return

    voipPushReceiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        when (intent?.action) { "it.duemilanet.visx.VOIP_PUSH_RECEIVED" -> {
Log.i("MainActivity", "[VoIP PUSH BROADCAST] Received from VoIPRegistrationService")
// Extract call data and trigger SIP registration in WebView
            val callId = intent.getStringExtra("voip_call_id")
            val callerName = intent.getStringExtra("voip_caller_name")
            val callerNumber = intent.getStringExtra("voip_caller_number")
            val registerServer = intent.getStringExtra("voip_register_server")

            Log.i("MainActivity", "Call ID: $callId")
            Log.i("MainActivity", "Caller: $callerName ($callerNumber)")
            Log.i("MainActivity", "Server: $registerServer")

            // Notify JavaScript to register SIP
            val wv = webView
            if (wv != null) {
              val jsCode = """ window.dispatchEvent(new CustomEvent('voip-push-received', {
                  detail: {
                    callId: '$callId',
                    callerName: '$callerName',
                    callerNumber: '$callerNumber',
                    registerServer: '$registerServer'
                  }
                })); """.trimIndent()

              wv.evaluateJavascript(jsCode) { result ->
                Log.i("MainActivity", "VoIP push event sent to JavaScript: $result")
              }
            } else {
              Log.w("MainActivity", "WebView not ready for VoIP push event")
            }
          }
        }
      }
    }

    val filter = IntentFilter("it.duemilanet.visx.VOIP_PUSH_RECEIVED")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(voipPushReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(voipPushReceiver, filter)
    }
    Log.i("MainActivity", "Registered VOIP_PUSH_RECEIVED broadcast receiver")
  }

  /**
   * ANDROID_VIS_APP: Register ACCEPT_CALL receiver
   * Handles call acceptance from CallActivity (iOS-style background acceptance)
   *
   * LINPHONE_INTEGRATION TODO: This receiver might be obsolete with Linphone SDK
   * CallActivity could call directly LinphoneManager.acceptCall()
   * Kept temporarily for backward compatibility
   */
  private fun registerAcceptCallReceiver() {
    if (acceptCallReceiver != null) return

    acceptCallReceiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        when (intent?.action) { "it.duemilanet.visx.ACCEPT_CALL" -> {
Log.i("MainActivity", "[ACCEPT CALL] Broadcast received from CallActivity")
            Log.i("MainActivity", "User accepted call - sending to JavaScript")
val callId = intent.getStringExtra("callId")
            val name = intent.getStringExtra("name")
            val number = intent.getStringExtra("number")
            val registerServer = intent.getStringExtra("registerServer")

            Log.i("MainActivity", "Call ID: $callId")
            Log.i("MainActivity", "Caller: $name ($number)")

            // Notify JavaScript that call was accepted
            val wv = webView
            if (wv != null) {
              val jsCode = """ (function() {
                  try {
                    // Dispatch CallAnswered event
                    window.dispatchEvent(new CustomEvent('CallAnswered', {
                      detail: {
                        sipCallId: '$callId',
                        callerName: '$name',
                        callerNumber: '$number',
                        registerServer: '$registerServer'
                      }
                    }));
                    return 'CallAnswered event dispatched';
                  } catch (error) {
                    console.error('[MainActivity] Error dispatching CallAnswered:', error);
                    return 'Error: ' + error.message;
                  }
                })(); """.trimIndent()

              wv.evaluateJavascript(jsCode) { result ->
                Log.i("MainActivity", " CallAnswered event sent to JavaScript: $result")
              }
            } else {
              Log.w("MainActivity", " WebView not ready, cannot send accept event")
            }
          }
        }
      }
    }

    val filter = IntentFilter("it.duemilanet.visx.ACCEPT_CALL")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(acceptCallReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(acceptCallReceiver, filter)
    }
    Log.i("MainActivity", "Registered ACCEPT_CALL broadcast receiver")
  }

  /**
   * ANDROID_VIS_APP: Unregister VoIP push receiver
   */
  private fun unregisterVoipPushReceiver() {
    voipPushReceiver?.let {
      try {
        unregisterReceiver(it)
        Log.i("MainActivity", "Unregistered VOIP_PUSH_RECEIVED receiver")
      } catch (e: Exception) {
        Log.w("MainActivity", "Failed to unregister VoIP push receiver: ${e.message}")
      }
      voipPushReceiver = null
    }
  }

  /**
   * ANDROID_VIS_APP: Unregister accept call receiver
   */
  private fun unregisterAcceptCallReceiver() {
    acceptCallReceiver?.let {
      try {
        unregisterReceiver(it)
        Log.i("MainActivity", "Unregistered ACCEPT_CALL receiver")
      } catch (e: Exception) {
        Log.w("MainActivity", "Failed to unregister ACCEPT_CALL receiver: ${e.message}")
      }
      acceptCallReceiver = null
    }
  }

  /**
   * CALL_TRANSFER: Register receiver for contact search from TransferActivity
   * Listens for search requests and queries WebView for contacts
   */
  private fun registerTransferSearchReceiver() {
    if (transferSearchReceiver != null) return

    transferSearchReceiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        when (intent?.action) {
          "it.duemilanet.visx.TRANSFER_SEARCH_CONTACTS" -> {
            val query = intent.getStringExtra("query") ?: ""
            Log.i("MainActivity", " [TRANSFER SEARCH] Query received: $query")
            searchContactsInWebView(query)
          }
        }
      }
    }

    val filter = IntentFilter("it.duemilanet.visx.TRANSFER_SEARCH_CONTACTS")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(transferSearchReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(transferSearchReceiver, filter)
    }
    Log.i("MainActivity", " Registered TRANSFER_SEARCH_CONTACTS broadcast receiver")
  }

  /**
   * CALL_TRANSFER: Query WebView for contact search results
   * Uses window.__contactSearchItems exposed by Angular app
   */
  private fun searchContactsInWebView(query: String) {
    val wv = webView
    if (wv == null) {
      Log.w("MainActivity", "️ WebView not ready for contact search")
      sendContactResults("[]")
      return
    }

    val jsCode = """ (function() {
        try {
          var contacts = window.__contactSearchItems || [];
          console.log('[MainActivity] __contactSearchItems count:', contacts.length);
          var query = '$query'.toLowerCase();
          var results = contacts.filter(function(c) {
            var name = (c.name || '').toLowerCase();
            var number = (c.number || '').toLowerCase();
            var searchString = (c.searchString || '').toLowerCase();
            return name.indexOf(query) >= 0 || number.indexOf(query) >= 0 || searchString.indexOf(query) >= 0;
          }).slice(0, 20).map(function(c) {
            return {
              name: c.name || 'Unknown',
              number: c.number || '',
              avatarUrl: c.imageUrl || null
            };
          });
          console.log('[MainActivity] Search results count:', results.length);
          return JSON.stringify(results);
        } catch (e) {
          console.error('[MainActivity] Contact search error:', e);
          return '[]';
        }
      })(); """.trimIndent()

    wv.evaluateJavascript(jsCode) { result ->
      // Result comes as a JSON string from evaluateJavascript
      // JavaScript strings are wrapped in quotes and escaped
      val rawResult = result ?: "null"
      Log.i("MainActivity", " [TRANSFER SEARCH] Raw JS result: ${rawResult.take(200)}...")

      // evaluateJavascript returns:
      // - "null" if JavaScript returns null/undefined
      // - ""[{...}]"" if JavaScript returns a JSON string (double-quoted and escaped)
      // We need to unescape and parse it
      try {
        if (rawResult == "null" || rawResult.isEmpty()) {
          Log.i("MainActivity", " [TRANSFER SEARCH] Empty result from WebView")
          sendContactResults("[]")
          return@evaluateJavascript
        }

        // Remove outer quotes: ""..."" -> "..."
        var jsonString = rawResult
        if (jsonString.startsWith("\"") && jsonString.endsWith("\"")) {
          jsonString = jsonString.substring(1, jsonString.length - 1)
        }

        // Unescape the JSON string (\" -> ", \\ -> \)
        jsonString = jsonString
          .replace("\\\"", "\"")
          .replace("\\\\", "\\")

        Log.i("MainActivity", " [TRANSFER SEARCH] Parsed JSON: ${jsonString.take(200)}...")

        // Validate it's a valid JSON array
        val parsed = org.json.JSONArray(jsonString)
        Log.i("MainActivity", " [TRANSFER SEARCH] Found ${parsed.length()} contacts")
        sendContactResults(parsed.toString())
      } catch (e: Exception) {
        Log.e("MainActivity", " [TRANSFER SEARCH] Parse error: ${e.message}")
        // Fallback: send empty array
        sendContactResults("[]")
      }
    }
  }

  /**
   * CALL_TRANSFER: Send contact search results back to TransferActivity
   */
  private fun sendContactResults(jsonResults: String) {
    val intent = Intent("it.duemilanet.visx.TRANSFER_CONTACT_RESULTS").apply {
      setPackage(packageName)
      putExtra("results", jsonResults)
    }
    sendBroadcast(intent)
    Log.i("MainActivity", " [TRANSFER SEARCH] Results sent to TransferActivity")
  }

  /**
   * CALL_TRANSFER: Unregister transfer search receiver
   */
  private fun unregisterTransferSearchReceiver() {
    transferSearchReceiver?.let {
      try {
        unregisterReceiver(it)
        Log.i("MainActivity", "Unregistered TRANSFER_SEARCH_CONTACTS receiver")
      } catch (e: Exception) {
        Log.w("MainActivity", "Failed to unregister transfer search receiver: ${e.message}")
      }
      transferSearchReceiver = null
    }
  }

  /**
   * REGISTRATION_STATE_NOTIFY: Register receiver for Linphone registration state changes
   * Receives broadcasts from LinphoneManager and notifies WebView
   */
  private fun registerRegistrationStateReceiver() {
    if (registrationStateReceiver != null) return

    registrationStateReceiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        when (intent?.action) {
          "it.duemilanet.visx.LINPHONE_REGISTRATION_STATE" -> {
            val state = intent.getStringExtra("state") ?: "Unknown"
            val message = intent.getStringExtra("message") ?: ""
            val identity = intent.getStringExtra("identity") ?: ""
            Log.i("MainActivity", " [REGISTRATION STATE] Received: state=$state, identity=$identity")

            // Forward to WebView
            val wv = webView
            if (wv != null) {
              val jsCode = """ (function() {
                  try {
                    console.log('[Native] Registration state: $state for $identity');
                    window.dispatchEvent(new CustomEvent('sipRegistrationState', {
                      detail: {
                        state: '$state',
                        message: '$message',
                        identity: '$identity'
                      }
                    }));
                    return 'sipRegistrationState event dispatched';
                  } catch (error) {
                    console.error('[Native] Error dispatching registration state:', error);
                    return 'Error: ' + error.message;
                  }
                })(); """.trimIndent()

              wv.evaluateJavascript(jsCode) { result ->
                Log.i("MainActivity", " sipRegistrationState event sent to WebView: $result")
              }
            } else {
              Log.w("MainActivity", "️ WebView not ready for registration state event")
            }
          }
        }
      }
    }

    val filter = IntentFilter("it.duemilanet.visx.LINPHONE_REGISTRATION_STATE")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(registrationStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(registrationStateReceiver, filter)
    }
    Log.i("MainActivity", " Registered LINPHONE_REGISTRATION_STATE broadcast receiver")
  }

  /**
   * REGISTRATION_STATE_NOTIFY: Unregister registration state receiver
   */
  private fun unregisterRegistrationStateReceiver() {
    registrationStateReceiver?.let {
      try {
        unregisterReceiver(it)
        Log.i("MainActivity", "Unregistered LINPHONE_REGISTRATION_STATE receiver")
      } catch (e: Exception) {
        Log.w("MainActivity", "Failed to unregister registration state receiver: ${e.message}")
      }
      registrationStateReceiver = null
    }
  }

  /**
   * Register receiver for call history updates from :call process.
   *
   * LinphoneManager in :call process saves calls to its SecureStorage, but main process
   * can't see them due to EncryptedSharedPreferences being process-isolated.
   *
   * Solution: LinphoneManager sends the full call JSON in the broadcast.
   * MainActivity receives it, saves it to main process SecureStorage, then notifies Angular.
   */
  private fun registerCallHistoryReceiver() {
    if (callHistoryReceiver != null) return

    callHistoryReceiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        when (intent?.action) {
          "it.duemilanet.visx.CALL_HISTORY_UPDATED" -> {
            val callJson = intent.getStringExtra("callJson") ?: ""
            val callId = intent.getStringExtra("callId") ?: ""
            val callType = intent.getStringExtra("callType") ?: ""
            val callerNumber = intent.getStringExtra("callerNumber") ?: ""
            val callerName = intent.getStringExtra("callerName") ?: ""
Log.i("MainActivity", " [CALL HISTORY] Received update from :call process")
            Log.i("MainActivity", " CallId: $callId")
            Log.i("MainActivity", " Type: $callType, Number: $callerNumber, Name: $callerName")
            Log.i("MainActivity", " CallJson length: ${callJson.length}")
// CROSS_PROCESS_SAVE: Save the call to main process SecureStorage
            // This is necessary because :call process SecureStorage is not accessible from main process
            if (callJson.isNotEmpty() && secureStorage != null) {
              try {
                val saved = secureStorage!!.addCallToHistory(callJson)
                if (saved) {
                  Log.i("MainActivity", " [CALL HISTORY] Saved call to main process SecureStorage")
                } else {
                  Log.w("MainActivity", "️ [CALL HISTORY] Failed to save call to main process SecureStorage")
                }
              } catch (e: Exception) {
                Log.e("MainActivity", " [CALL HISTORY] Error saving call: ${e.message}")
              }
            } else {
              Log.w("MainActivity", "️ [CALL HISTORY] No callJson or secureStorage not initialized")
            }

            // Dispatch event to WebView so Angular can sync call history
            val wv = webView
            if (wv != null) {
              val jsCode = """ (function() {
                  try {
                    console.log('[Native] Dispatching callHistoryUpdated event from :call process');
                    window.dispatchEvent(new CustomEvent('callHistoryUpdated', {
                      detail: {
                        callId: '$callId',
                        callType: '$callType',
                        callerNumber: '$callerNumber',
                        callerName: '$callerName'
                      }
                    }));
                    return 'callHistoryUpdated event dispatched';
                  } catch (error) {
                    console.error('[Native] Error dispatching callHistoryUpdated:', error);
                    return 'Error: ' + error.message;
                  }
                })(); """.trimIndent()

              wv.evaluateJavascript(jsCode) { result ->
                Log.i("MainActivity", " callHistoryUpdated event sent to WebView: $result")
              }
            } else {
              Log.w("MainActivity", "️ WebView not ready for callHistoryUpdated event")
            }
          }
        }
      }
    }

    val filter = IntentFilter("it.duemilanet.visx.CALL_HISTORY_UPDATED")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(callHistoryReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(callHistoryReceiver, filter)
    }
    Log.i("MainActivity", " Registered CALL_HISTORY_UPDATED broadcast receiver")
  }

  /**
   * Unregister call history receiver.
   */
  private fun unregisterCallHistoryReceiver() {
    callHistoryReceiver?.let {
      try {
        unregisterReceiver(it)
        Log.i("MainActivity", "Unregistered CALL_HISTORY_UPDATED receiver")
      } catch (e: Exception) {
        Log.w("MainActivity", "Failed to unregister call history receiver: ${e.message}")
      }
      callHistoryReceiver = null
    }
  }

  /**
   * ANDROID_VIS_APP: Check and request MANAGE_OWN_CALLS permission
   * Required for androidx.core.telecom to function properly
     */
  private fun checkAndRequestTelecomPermission() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      Log.i("MainActivity", "Telecom not supported on API < 26")
      return
    }

    val hasPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      checkSelfPermission(android.Manifest.permission.MANAGE_OWN_CALLS) ==
        android.content.pm.PackageManager.PERMISSION_GRANTED
    } else {
      true
    }

    if (!hasPermission) {
      Log.w("MainActivity", "️ MANAGE_OWN_CALLS permission not granted")
      Log.i("MainActivity", " Opening app settings to enable Phone permission...")

      // Show dialog explaining why permission is needed
      // LOCALIZATION: Use LocalizedStrings for dialog text
      val builder = androidx.appcompat.app.AlertDialog.Builder(this)
      builder.setTitle(LocalizedStrings.get(this, LocalizedStrings.PHONE_PERMISSION_REQUIRED))
      builder.setMessage(LocalizedStrings.get(this, LocalizedStrings.PHONE_PERMISSION_MESSAGE))
      builder.setPositiveButton(LocalizedStrings.get(this, LocalizedStrings.OPEN_SETTINGS)) { _, _ ->
        try {
          val intent = android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
          intent.data = android.net.Uri.parse("package:$packageName")
          startActivity(intent)
          Log.i("MainActivity", " Opened app settings for user to grant permission")
        } catch (e: Exception) {
          Log.e("MainActivity", " Failed to open settings: ${e.message}", e)
        }
      }
      builder.setNegativeButton(LocalizedStrings.get(this, LocalizedStrings.CANCEL)) { dialog, _ ->
        dialog.dismiss()
        Log.w("MainActivity", "User cancelled permission request")
      }
      builder.setCancelable(false)
      builder.show()
    } else {
      Log.i("MainActivity", " MANAGE_OWN_CALLS permission already granted")
    }
  }

  /**
   * ANDROID_VIS_APP: Request runtime permissions for VoIP app
   * Requests CAMERA, RECORD_AUDIO, and POST_NOTIFICATIONS together
     */
  private fun checkAndRequestPermissions() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      Log.i("MainActivity", "Runtime permissions not required on API < 23")
      return
    }

    val permissionsToRequest = mutableListOf<String>()

    // Audio permission (required for VoIP calls)
    if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) !=
        android.content.pm.PackageManager.PERMISSION_GRANTED) {
      permissionsToRequest.add(android.Manifest.permission.RECORD_AUDIO)
    }

    // Camera permission (required for video calls)
    if (checkSelfPermission(android.Manifest.permission.CAMERA) !=
        android.content.pm.PackageManager.PERMISSION_GRANTED) {
      permissionsToRequest.add(android.Manifest.permission.CAMERA)
    }

    // Notification permission (Android 13+, required for push notifications)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
          android.content.pm.PackageManager.PERMISSION_GRANTED) {
        permissionsToRequest.add(android.Manifest.permission.POST_NOTIFICATIONS)
      }
    }

    // Contacts permission (for device contact search)
    if (checkSelfPermission(android.Manifest.permission.READ_CONTACTS) !=
        android.content.pm.PackageManager.PERMISSION_GRANTED) {
      permissionsToRequest.add(android.Manifest.permission.READ_CONTACTS)
    }

    if (permissionsToRequest.isNotEmpty()) {
      Log.i("MainActivity", " Requesting permissions: ${permissionsToRequest.joinToString()}")
      requestPermissions(permissionsToRequest.toTypedArray(), 1001)
    } else {
      Log.i("MainActivity", " All permissions already granted (audio/video/notifications)")
    }
  }

  /**
   * Check if app is excluded from battery optimization.
   *
   * Samsung and other OEMs aggressively kill background processes, which prevents
   * FCM push notifications from being delivered when the app is in background.
   * This prompts the user to exclude the app from battery optimization.
   */
  private fun checkAndRequestBatteryOptimizationExemption() {
    // Only needed on Android 6.0+ (API 23+)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      Log.i(TAG, "Battery optimization exemption not needed on API < 23")
      return
    }

    try {
      val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
      val packageName = packageName

      if (powerManager.isIgnoringBatteryOptimizations(packageName)) {
        Log.i(TAG, " App is already excluded from battery optimization")
        return
      }

      Log.w(TAG, " App is NOT excluded from battery optimization")
      Log.w(TAG, " This may prevent push notifications from being received")

      // Check if we've already asked the user (don't ask every time)
      val prefs = getSharedPreferences("app_prefs", Context.MODE_PRIVATE)
      val lastAskedTime = prefs.getLong("battery_optimization_asked", 0)
      val currentTime = System.currentTimeMillis()
      val oneWeekMs = 7 * 24 * 60 * 60 * 1000L // 7 days

      if (lastAskedTime > 0 && (currentTime - lastAskedTime) < oneWeekMs) {
        Log.i(TAG, " Battery optimization prompt shown recently, skipping")
        return
      }

      // Show dialog explaining why we need this
      AlertDialog.Builder(this)
        .setTitle(LocalizedStrings.get(this, LocalizedStrings.PERMISSION_REQUIRED))
        .setMessage(LocalizedStrings.get(this, LocalizedStrings.BATTERY_OPTIMIZATION_MESSAGE))
        .setPositiveButton(LocalizedStrings.get(this, LocalizedStrings.OPEN_SETTINGS)) { dialog, _ ->
          dialog.dismiss()
          try {
            // Open system settings to disable battery optimization for this app
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
              data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
            Log.i(TAG, " Opened battery optimization settings")
          } catch (e: Exception) {
            Log.e(TAG, " Failed to open battery optimization settings: ${e.message}", e)
            // Fallback: open general battery settings
            try {
              startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (e2: Exception) {
              Log.e(TAG, " Fallback also failed: ${e2.message}", e2)
            }
          }
        }
        .setNegativeButton(LocalizedStrings.get(this, LocalizedStrings.CANCEL)) { dialog, _ ->
          dialog.dismiss()
          Log.w(TAG, " User cancelled battery optimization request")
        }
        .setCancelable(true)
        .show()

      // Remember that we asked
      prefs.edit().putLong("battery_optimization_asked", currentTime).apply()

    } catch (e: Exception) {
      Log.e(TAG, " Failed to check battery optimization: ${e.message}", e)
    }
  }

  /**
   * ANDROID_VIS_APP: Deregister SIP helper method
   * VOIP_PROCESS: Now sends broadcast to :call process instead of calling LinphoneManager directly
     */
  private fun deregisterSip(reason: String) {
    Log.i("MainActivity", " Deregistering SIP - reason: $reason")
    Log.i("MainActivity", " Sending DEREGISTER_SIP broadcast to :call process")
    sendBroadcast(Intent(VISxApplication.ACTION_DEREGISTER_SIP).setPackage(packageName))
  }

  override fun onDestroy() {
    Log.i("MainActivity", "App is being destroyed (onDestroy)")
    // ANDROID_VIS_APP: Deregister SIP before app terminates
    deregisterSip("app terminating")

    // ANDROID_VIS_APP: Unregister all receivers
    // Note: Screen state receiver lives in VISxApplication, no need to unregister here
    unregisterVoipPushReceiver()
    unregisterAcceptCallReceiver()
    unregisterTransferSearchReceiver()
    unregisterRegistrationStateReceiver()
    // CALL_HISTORY_CROSS_PROCESS_FIX: Unregister call history receiver
    unregisterCallHistoryReceiver()

    // CALL_TRANSFER: ContactSearchBridge no longer needs cleanup (uses native API)
    super.onDestroy()
  }
}
