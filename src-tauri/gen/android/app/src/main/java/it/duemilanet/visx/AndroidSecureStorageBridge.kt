package it.duemilanet.visx

import android.content.Context
import android.content.Intent
import android.util.Log
import android.webkit.JavascriptInterface

/**
 * ANDROID SECURE STORAGE BRIDGE: JavaScript Interface for WebView
 *
 * Exposes SecureStorageManager to JavaScript code running in WebView
 * as window.AndroidSecureStorage
 *
 * Usage from JavaScript:
 *
 * // Save tokens
 * window.AndroidSecureStorage.saveTokens(jwtToken, refreshToken);
 *
 * // Save credentials
 * window.AndroidSecureStorage.saveCredentials(userId, username, phonesJson);
 *
 * // Get credentials
 * const credsJson = window.AndroidSecureStorage.getCredentials();
 *
 * // Check if credentials exist
 * const hasData = window.AndroidSecureStorage.hasCredentials();
 *
 * // Clear all data
 * window.AndroidSecureStorage.clearCredentials();
 *
 * SECURITY NOTES:
 * - @JavascriptInterface is required for methods to be accessible from JavaScript
 * - Only expose necessary methods, never expose internal implementation
 * - All methods are called from WebView context (JavaScript thread)
 * - Return values must be JSON-serializable or primitive types
 *
 * CROSS_PROCESS_STORAGE: This bridge runs in main process but credentials
 * need to be accessible in :call process. We use broadcasts to sync data.
 */
class AndroidSecureStorageBridge(
    private val context: Context,
    private val storage: SecureStorageManager
) {

    companion object {
        private const val TAG = "SecureStorageBridge"

        // Broadcast actions for cross-process credential sync
        const val ACTION_SAVE_CREDENTIALS = "it.duemilanet.visx.ACTION_SAVE_CREDENTIALS"
        const val ACTION_SAVE_TOKENS = "it.duemilanet.visx.ACTION_SAVE_TOKENS"
        const val ACTION_SAVE_LANGUAGE = "it.duemilanet.visx.ACTION_SAVE_LANGUAGE"
        const val ACTION_SAVE_THEME = "it.duemilanet.visx.ACTION_SAVE_THEME"
        const val ACTION_CLEAR_CREDENTIALS = "it.duemilanet.visx.ACTION_CLEAR_CREDENTIALS"
        const val ACTION_SAVE_LINPHONE_SETTINGS = "it.duemilanet.visx.ACTION_SAVE_LINPHONE_SETTINGS"
    }

    /**
     * Save JWT and refresh tokens
     * Sends broadcast to :call process to save in its storage
     */
    @JavascriptInterface
    fun saveTokens(jwtToken: String, refreshToken: String): Boolean {
        Log.d(TAG, "saveTokens() called from JavaScript")

        // Save locally in main process
        val localResult = storage.saveTokens(jwtToken, refreshToken)

        // Send broadcast to :call process via startService
        try {
            val intent = Intent(context, VoIPRegistrationService::class.java).apply {
                action = ACTION_SAVE_TOKENS
                putExtra("jwt_token", jwtToken)
                putExtra("refresh_token", refreshToken)
            }
            context.startService(intent)
            Log.d(TAG, "Tokens broadcast sent to :call process via startService")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send tokens to :call process: ${e.message}")
        }

        return localResult
    }

    /**
     * Save user credentials and phones configuration
     * Sends broadcast to :call process to save in its storage
     */
    @JavascriptInterface
    fun saveCredentials(userId: Int, username: String, phonesJson: String, theme: String = "light", language: String = "it"): Boolean {
        Log.d(TAG, "saveCredentials() called from JavaScript for user: $username")

        // Save locally in main process
        val localResult = storage.saveCredentials(userId, username, phonesJson, theme, language)

        // Send to :call process via startService (broadcasts don't work cross-process)
        try {
            val intent = Intent(context, VoIPRegistrationService::class.java).apply {
                action = ACTION_SAVE_CREDENTIALS
                putExtra("user_id", userId)
                putExtra("username", username)
                putExtra("phones_json", phonesJson)
                putExtra("theme", theme)
                putExtra("language", language)
            }
            context.startService(intent)
            Log.d(TAG, "Credentials sent to :call process via startService")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send credentials to :call process: ${e.message}")
        }

        return localResult
    }

    /**
     * Get stored credentials as JSON string
     */
    @JavascriptInterface
    fun getCredentials(): String {
        Log.d(TAG, "getCredentials() called from JavaScript")
        return storage.getCredentials()
    }

    /**
     * Check if credentials are stored
     */
    @JavascriptInterface
    fun hasCredentials(): Boolean {
        val has = storage.hasCredentials()
        Log.d(TAG, "hasCredentials() called from JavaScript, result: $has")
        return has
    }

    /**
     * Clear all stored credentials and tokens
     * Sends to :call process to clear its storage as well
     */
    @JavascriptInterface
    fun clearCredentials(): Boolean {
        Log.d(TAG, "clearCredentials() called from JavaScript")

        // Clear locally in main process
        val localResult = storage.clearCredentials()

        // Send to :call process via startService
        try {
            val intent = Intent(context, VoIPRegistrationService::class.java).apply {
                action = ACTION_CLEAR_CREDENTIALS
            }
            context.startService(intent)
            Log.d(TAG, "Clear credentials sent to :call process via startService")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send clear credentials to :call process: ${e.message}")
        }

        return localResult
    }

    /**
     * Get JWT token
     */
    @JavascriptInterface
    fun getJwtToken(): String {
        Log.d(TAG, "getJwtToken() called from JavaScript")
        return storage.getJwtToken()
    }

    /**
     * Get refresh token
     */
    @JavascriptInterface
    fun getRefreshToken(): String {
        Log.d(TAG, "getRefreshToken() called from JavaScript")
        return storage.getRefreshToken()
    }

    /**
     * Get saved theme preference
     */
    @JavascriptInterface
    fun getTheme(): String {
        Log.d(TAG, "getTheme() called from JavaScript")
        return storage.getTheme()
    }

    /**
     * Get saved language preference
     */
    @JavascriptInterface
    fun getLanguage(): String {
        Log.d(TAG, "getLanguage() called from JavaScript")
        return storage.getLanguage()
    }

    /**
     * Save language preference only
     * Sends to :call process to update its storage
     */
    @JavascriptInterface
    fun saveLanguage(language: String): Boolean {
        Log.d(TAG, "saveLanguage() called from JavaScript with: $language")
        LocalizedStrings.clearCache()

        // Save locally in main process
        val localResult = storage.saveLanguage(language)

        // Send to :call process via startService
        try {
            val intent = Intent(context, VoIPRegistrationService::class.java).apply {
                action = ACTION_SAVE_LANGUAGE
                putExtra("language", language)
            }
            context.startService(intent)
            Log.d(TAG, "Language sent to :call process via startService")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send language to :call process: ${e.message}")
        }

        return localResult
    }

    /**
     * Save theme preference only
     * Sends to :call process to update its storage
     */
    @JavascriptInterface
    fun saveTheme(theme: String): Boolean {
        Log.d(TAG, "saveTheme() called from JavaScript with: $theme")

        // Save locally in main process
        val localResult = storage.saveTheme(theme)

        // Send to :call process via startService
        try {
            val intent = Intent(context, VoIPRegistrationService::class.java).apply {
                action = ACTION_SAVE_THEME
                putExtra("theme", theme)
            }
            context.startService(intent)
            Log.d(TAG, "Theme sent to :call process via startService")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send theme to :call process: ${e.message}")
        }

        return localResult
    }

    // ========================================================================
    // LINPHONE_SETTINGS: Linphone SDK configuration
    //
    // Stores all Linphone SDK configuration parameters as JSON.
    // Read by LinphoneManager.applyLinphoneSettings() during Core initialization.
    // ========================================================================

    /**
     * Save Linphone SDK settings
     * Settings are applied on next Core initialization or via reapplySettings
     * Syncs to :call process so LinphoneManager can read them
     */
    @JavascriptInterface
    fun saveLinphoneSettings(settingsJson: String): Boolean {
        Log.d(TAG, "saveLinphoneSettings() called from JavaScript")

        // Save locally in main process
        val localResult = storage.saveLinphoneSettings(settingsJson)

        // Sync to :call process via startService
        try {
            val intent = Intent(context, VoIPRegistrationService::class.java).apply {
                action = ACTION_SAVE_LINPHONE_SETTINGS
                putExtra("settings_json", settingsJson)
            }
            context.startService(intent)
            Log.d(TAG, "LinphoneSettings sent to :call process via startService")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send LinphoneSettings to :call process: ${e.message}")
        }

        return localResult
    }

    /**
     * Get Linphone SDK settings
     */
    @JavascriptInterface
    fun getLinphoneSettings(): String {
        Log.d(TAG, "getLinphoneSettings() called from JavaScript")
        return storage.getLinphoneSettings()
    }

    /**
     * Get debug info
     */
    @JavascriptInterface
    fun getDebugInfo(): String {
        Log.d(TAG, "getDebugInfo() called from JavaScript")
        return storage.getAllDataDebug()
    }

    // ========================================================================
    // CALL_HISTORY_SYNC: Native call history methods for WebView synchronization
    // SIMPLIFIED: Now just delegates to SecureStorageManager which uses a JSON file
    // The JSON file is shared between processes (main and :call)
    // ========================================================================

    /**
     * Add a call to the native call history
     */
    @JavascriptInterface
    fun addCallToHistory(callJson: String): Boolean {
        Log.d(TAG, "addCallToHistory() called from JavaScript")
        return storage.addCallToHistory(callJson)
    }

    /**
     * Update an existing call in the history
     */
    @JavascriptInterface
    fun updateCallInHistory(callId: String, updateJson: String): Boolean {
        Log.d(TAG, "updateCallInHistory() called from JavaScript for: $callId")
        return storage.updateCallInHistory(callId, updateJson)
    }

    /**
     * Get all calls from the native history
     */
    @JavascriptInterface
    fun getCallHistory(): String {
        Log.d(TAG, "getCallHistory() called from JavaScript")
        return storage.getCallHistory()
    }

    /**
     * Clear all calls from the native history
     */
    @JavascriptInterface
    fun clearCallHistory(): Boolean {
        Log.d(TAG, "clearCallHistory() called from JavaScript")
        return storage.clearCallHistory()
    }

    /**
     * Get and clear call history in one atomic operation
     * SIMPLIFIED: Just delegates to SecureStorageManager
     * The file is shared between processes, so this works correctly
     * Also clears missed call count and dismisses notification
     */
    @JavascriptInterface
    fun getAndClearCallHistory(): String {
        Log.d(TAG, "getAndClearCallHistory() called from JavaScript")
        val result = storage.getAndClearCallHistory()

        // Clear missed call count and dismiss notification
        storage.clearMissedCallCount()
        try {
            val intent = android.content.Intent(context, VoIPRegistrationService::class.java)
            intent.action = VISxApplication.ACTION_CLEAR_MISSED_CALLS
            context.startService(intent)
            Log.d(TAG, "Sent ACTION_CLEAR_MISSED_CALLS to dismiss notification")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to clear missed calls notification: ${e.message}")
        }

        return result
    }

    /**
     * Check if there are pending calls in the history
     */
    @JavascriptInterface
    fun hasCallHistory(): Boolean {
        val has = storage.hasCallHistory()
        Log.d(TAG, "hasCallHistory() called from JavaScript, result: $has")
        return has
    }

    // ========================================================================
    // SEARCH_SETTINGS: Search preferences for contact search
    //
    // Controls which contact sources are searched:
    // - searchContacts: Rubrica VIS (external API contacts)
    // - searchUsers: Utenti (internal users)
    // - searchDevice: Rubrica cellulare (device contacts, mobile only)
    // - searchLines: Linee
    // - searchDepartments: Reparti
    // - searchSpeedDials: Selezioni rapide
    // ========================================================================

    /**
     * Save search settings
     * Called when user changes search preferences in settings
     */
    @JavascriptInterface
    fun saveSearchSettings(
        searchContacts: Boolean,
        searchUsers: Boolean,
        searchDevice: Boolean,
        searchLines: Boolean,
        searchDepartments: Boolean,
        searchSpeedDials: Boolean
    ): Boolean {
        Log.d(TAG, "saveSearchSettings() called: contacts=$searchContacts, users=$searchUsers, device=$searchDevice, lines=$searchLines, departments=$searchDepartments, speedDials=$searchSpeedDials")
        return storage.saveSearchSettings(searchContacts, searchUsers, searchDevice, searchLines, searchDepartments, searchSpeedDials)
    }

    /**
     * Get search settings as JSON
     */
    @JavascriptInterface
    fun getSearchSettings(): String {
        Log.d(TAG, "getSearchSettings() called from JavaScript")
        return storage.getSearchSettings()
    }
}
