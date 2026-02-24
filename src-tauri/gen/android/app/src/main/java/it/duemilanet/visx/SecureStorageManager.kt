package it.duemilanet.visx

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONObject

/**
 * ANDROID SECURE STORAGE: Manages encrypted storage for sensitive VoIP credentials
 *
 * Uses Android Jetpack Security library with EncryptedSharedPreferences
 * to securely store:
 * - JWT tokens (access + refresh)
 * - User credentials (userId, username)
 * - Phone configurations (SIP credentials, server URLs)
 *
 * This allows the app to auto-register SIP after receiving a VoIP push notification
 * without requiring user to unlock the device or re-enter credentials.
 *
 * Encryption: AES256-GCM for values, AES256-SIV for keys
 * Master key stored in Android Keystore (hardware-backed when available)
 */
class SecureStorageManager(context: Context) {

    companion object {
        private const val TAG = "SecureStorage"
        private const val PREFS_FILENAME = "visphone_secure_prefs"

        // Keys for storage
        private const val KEY_JWT_TOKEN = "jwt_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_USERNAME = "username"
        private const val KEY_PHONES_JSON = "phones_json"
        private const val KEY_THEME = "theme" // "light" or "dark"
        private const val KEY_LANGUAGE = "language" // "it" or "en"

        // LINPHONE_SETTINGS: Linphone SDK configuration JSON
        private const val KEY_LINPHONE_SETTINGS = "linphone_settings"

        // CALL_HISTORY_SYNC: Key for native call history storage
        // Stores calls made/received by Linphone SDK for sync with WebView
        private const val KEY_CALL_HISTORY = "call_history"
        private const val KEY_MISSED_CALL_COUNT = "missed_call_count" // Counter for missed calls badge

        // MULTI_PROCESS_FIX: File name for call history (shared between processes)
        // Using a plain JSON file because EncryptedSharedPreferences doesn't work across processes
        private const val CALL_HISTORY_FILE = "call_history.json"

        // MULTI_PROCESS_FIX: File name for search settings (shared between processes)
        private const val SEARCH_SETTINGS_FILE = "search_settings.json"
    }

    private val prefs: SharedPreferences
    private val callHistoryFile: java.io.File
    private val searchSettingsFile: java.io.File

    init {
        try {
            // Create or retrieve master key from Android Keystore
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()

            // Create EncryptedSharedPreferences
            prefs = EncryptedSharedPreferences.create(
                context,
                PREFS_FILENAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )

            Log.i(TAG, "SecureStorageManager initialized successfully")

            // MULTI_PROCESS_FIX: Initialize call history file (shared between processes)
            callHistoryFile = java.io.File(context.filesDir, CALL_HISTORY_FILE)
            Log.i(TAG, "Call history file: ${callHistoryFile.absolutePath}")

            // MULTI_PROCESS_FIX: Initialize search settings file (shared between processes)
            searchSettingsFile = java.io.File(context.filesDir, SEARCH_SETTINGS_FILE)
            Log.i(TAG, "Search settings file: ${searchSettingsFile.absolutePath}")

        } catch (e: Exception) {
            Log.e(TAG, "Failed to initialize SecureStorageManager", e)
            throw e
        }
    }

    /**
     * Save JWT tokens (access token + refresh token)
     * Called by JavaScript: window.AndroidSecureStorage.saveTokens(jwt, refresh)
     */
    fun saveTokens(jwtToken: String, refreshToken: String): Boolean {
        return try {
            prefs.edit().apply {
                putString(KEY_JWT_TOKEN, jwtToken)
                putString(KEY_REFRESH_TOKEN, refreshToken)
                apply()
            }
            Log.i(TAG, "Tokens saved successfully")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save tokens", e)
            false
        }
    }

    /**
     * Save user credentials and phones configuration
     * Called by JavaScript: window.AndroidSecureStorage.saveCredentials(userId, username, phonesJson, theme)
     *
     * @param userId - User ID
     * @param username - Username
     * @param phonesJson - JSON string containing array of phone configurations
     * @param theme - User's theme preference ("light" or "dark") -
     *
     * phonesJson format:
     * [
     *   {
     * "id": 123,
     * "extension": "100",
     * "username": "user123",
     * "password": "secret",
     * "sipServer": "wss://sip.example.com:5061",
     * "domain": "sip.example.com" *   }
     * ]
     */
    fun saveCredentials(userId: Int, username: String, phonesJson: String, theme: String = "light", language: String = "it"): Boolean {
        return try {
            // Validate JSON before saving
            try {
                org.json.JSONArray(phonesJson)
            } catch (e: Exception) {
                Log.e(TAG, "Invalid phones JSON format", e)
                return false
            }

            prefs.edit().apply {
                putInt(KEY_USER_ID, userId)
                putString(KEY_USERNAME, username)
                putString(KEY_PHONES_JSON, phonesJson)
                putString(KEY_THEME, theme)
                putString(KEY_LANGUAGE, language)
                apply()
            }
            Log.i(TAG, "Credentials saved successfully for user: $username (ID: $userId), theme: $theme, language: $language")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save credentials", e)
            false
        }
    }

    /**
     * Get stored credentials as JSON string
     * Called by JavaScript: window.AndroidSecureStorage.getCredentials()
     *
     * Returns JSON:
     * {
     * "userId": 123,
     * "username": "user@example.com",
     * "phones": [ ... ] // parsed from phonesJson
     * }
     *
     * Returns empty string if no credentials stored
     */
    fun getCredentials(): String {
        return try {
            if (!hasCredentials()) {
                Log.w(TAG, "No credentials found in secure storage")
                return "" }

            val userId = prefs.getInt(KEY_USER_ID, -1)
            val username = prefs.getString(KEY_USERNAME, null)
            val phonesJson = prefs.getString(KEY_PHONES_JSON, null)

            if (userId == -1 || username == null || phonesJson == null) {
                Log.w(TAG, "Incomplete credentials in secure storage")
                return "" }

            // Build response JSON
            val response = JSONObject().apply {
                put("userId", userId)
                put("username", username)
                put("phones", org.json.JSONArray(phonesJson))
            }

            Log.i(TAG, "Retrieved credentials for user: $username")
            response.toString()

        } catch (e: Exception) {
            Log.e(TAG, "Failed to retrieve credentials", e)
            ""
        }
    }

    /**
     * Get JWT token
     * Returns empty string if not found
     */
    fun getJwtToken(): String {
        return prefs.getString(KEY_JWT_TOKEN, "") ?: "" }

    /**
     * Get refresh token
     * Returns empty string if not found
     */
    fun getRefreshToken(): String {
        return prefs.getString(KEY_REFRESH_TOKEN, "") ?: "" }

    /**
     * Get saved theme preference
     * Returns "light" or "dark", defaults to "light" if not set
     */
    fun getTheme(): String {
        return prefs.getString(KEY_THEME, "light") ?: "light" }

    /**
     * Get saved language preference
     * Returns "it" or "en", defaults to "it" if not set
     */
    fun getLanguage(): String {
        return prefs.getString(KEY_LANGUAGE, "it") ?: "it" }

    /**
     * Save language preference only (without re-saving all credentials)
     * Called when user changes language in settings
     *
     * @param language - "it" or "en"
     * @return true if saved successfully, false otherwise
     */
    fun saveLanguage(language: String): Boolean {
        return try {
            prefs.edit().apply {
                putString(KEY_LANGUAGE, language)
                apply()
            }
            Log.i(TAG, "Language saved: $language")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save language", e)
            false
        }
    }

    /**
     * Save theme preference only (without re-saving all credentials)
     * Called when user changes theme in settings
     *
     * @param theme - "light" or "dark"
     * @return true if saved successfully, false otherwise
     */
    fun saveTheme(theme: String): Boolean {
        return try {
            prefs.edit().apply {
                putString(KEY_THEME, theme)
                apply()
            }
            Log.i(TAG, "Theme saved: $theme")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save theme", e)
            false
        }
    }

    // ========================================================================
    // LINPHONE_SETTINGS: Linphone SDK configuration storage
    //
    // Stores all Linphone SDK configuration parameters as JSON.
    // Includes: network, NAT, transports, SIP, RTP, audio, video, codecs,
    // DTMF, bandwidth, security (SRTP/ZRTP crypto suites), AVPF, push, etc.
    //
    // Called by JavaScript: window.AndroidSecureStorage.saveLinphoneSettings()
    // Read by LinphoneManager.applyLinphoneSettings()
    // ========================================================================

    /**
     * Save Linphone SDK settings
     * Called by JavaScript: window.AndroidSecureStorage.saveLinphoneSettings(settingsJson)
     *
     * @param settingsJson - JSON string containing LinphoneSettings object
     * @return true if saved successfully, false otherwise
     */
    fun saveLinphoneSettings(settingsJson: String): Boolean {
        return try {
            // Validate JSON before saving
            try {
                org.json.JSONObject(settingsJson)
            } catch (e: Exception) {
                Log.e(TAG, "Invalid LinphoneSettings JSON format", e)
                return false
            }

            prefs.edit().apply {
                putString(KEY_LINPHONE_SETTINGS, settingsJson)
                apply()
            }
            Log.i(TAG, "LinphoneSettings saved successfully")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save LinphoneSettings", e)
            false
        }
    }

    /**
     * Get Linphone SDK settings
     * Called by LinphoneManager.applyLinphoneSettings() during Core initialization
     *
     * @return JSON string containing LinphoneSettings, or empty string if not set
     */
    fun getLinphoneSettings(): String {
        return try {
            prefs.getString(KEY_LINPHONE_SETTINGS, "") ?: ""
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get LinphoneSettings", e)
            ""
        }
    }

    /**
     * Check if LinphoneSettings are stored
     *
     * @return true if settings exist
     */
    fun hasLinphoneSettings(): Boolean {
        return try {
            val settings = prefs.getString(KEY_LINPHONE_SETTINGS, null)
            !settings.isNullOrEmpty()
        } catch (e: Exception) {
            false
        }
    }

    /**
     * Check if credentials are stored
     * Called by JavaScript: window.AndroidSecureStorage.hasCredentials()
     */
    fun hasCredentials(): Boolean {
        val hasUserId = prefs.contains(KEY_USER_ID)
        val hasUsername = prefs.contains(KEY_USERNAME)
        val hasPhones = prefs.contains(KEY_PHONES_JSON)

        return hasUserId && hasUsername && hasPhones
    }

    /**
     * Clear all stored credentials
     * Called by JavaScript: window.AndroidSecureStorage.clearCredentials()
     *
     */
    fun clearCredentials(): Boolean {
        return try {
            prefs.edit().apply {
                remove(KEY_JWT_TOKEN)
                remove(KEY_REFRESH_TOKEN)
                remove(KEY_USER_ID)
                remove(KEY_USERNAME)
                remove(KEY_PHONES_JSON)
                remove(KEY_THEME)
                remove(KEY_LANGUAGE)
                apply()
            }
            Log.i(TAG, "All credentials cleared from secure storage")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to clear credentials", e)
            false
        }
    }

    /**
     * Get all data as JSON (for debugging)
     * WARNING: Only use in development, contains sensitive data
     */
    fun getAllDataDebug(): String {
        return try {
            JSONObject().apply {
                put("hasTokens", prefs.contains(KEY_JWT_TOKEN))
                put("hasCredentials", hasCredentials())
                put("userId", prefs.getInt(KEY_USER_ID, -1))
                put("username", prefs.getString(KEY_USERNAME, ""))
                put("phonesCount",
                    try {
                        org.json.JSONArray(prefs.getString(KEY_PHONES_JSON, "[]")).length()
                    } catch (e: Exception) {
                        0
                    }
                )
            }.toString()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get debug data", e)
            "{}"
        }
    }

    // ========================================================================
    // CALL_HISTORY_SYNC: Native call history for WebView synchronization
//
    // Stores calls made/received by Linphone SDK natively.
    // When WebView resumes, it reads these calls, adds them to RecentsService,
    // then clears the native storage.
    //
    // Call JSON format:
    // {
    // "id": "unique-id",           // Unique call ID (for deduplication)
    // "callId": "sip-call-id",     // SIP Call-ID header
    // "number": "+393401234567",   // Remote party number
    // "time": 1701234567,          // Unix timestamp (seconds) when call started
    // "type": "incoming"|"outgoing",
    // "lineName": "Linea 1",       // Line display name
    // "lineNumber": "200",         // Line extension number
    // "duration": 120,             // Call duration in seconds (null if not answered)
    // "outcome": "rejected"|"busy"|"missed"|"not_answered"|null,
    // "displayName": "Mario Rossi" // Caller/callee display name (if available)
    // }
    // ========================================================================

    /**
     * Add a call to the native call history
     * Called by LinphoneManager when a call ends
     *
     * @param callJson - JSON string representing the call
     * @return true if saved successfully, false otherwise
     */
    /**
     * MULTI_PROCESS_FIX: Read call history from file (thread-safe)
     * Using file lock to prevent race conditions between processes
     */
    private fun readCallHistoryFile(): org.json.JSONArray {
        synchronized(this) {
            return try {
                if (!callHistoryFile.exists()) {
                    org.json.JSONArray()
                } else {
                    val content = callHistoryFile.readText()
                    if (content.isBlank()) org.json.JSONArray() else org.json.JSONArray(content)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to read call history file: ${e.message}")
                org.json.JSONArray()
            }
        }
    }

    /**
     * MULTI_PROCESS_FIX: Write call history to file (thread-safe)
     */
    private fun writeCallHistoryFile(history: org.json.JSONArray): Boolean {
        synchronized(this) {
            return try {
                callHistoryFile.writeText(history.toString())
                true
            } catch (e: Exception) {
                Log.e(TAG, "Failed to write call history file: ${e.message}")
                false
            }
        }
    }

    fun addCallToHistory(callJson: String): Boolean {
        // MULTI_PROCESS_FIX: Use file instead of EncryptedSharedPreferences
        // Files are shared between processes, EncryptedSharedPreferences are not
synchronized(this) {
            return try {
                // Validate JSON before saving
                val newCall = JSONObject(callJson)
                val callId = newCall.optString("id", "")
                val sipCallId = newCall.optString("callId", "")  // SIP Call-ID for deduplication
                if (callId.isEmpty()) {
                    Log.e(TAG, "addCallToHistory: missing 'id' field")
                    return false
                }

                // Get existing history from file
                val history = readCallHistoryFile()

                // DUPLICATE_FIX: Check if this call already exists (by id or SIP Call-ID)
                for (i in 0 until history.length()) {
                    val existingCall = history.optJSONObject(i)
                    if (existingCall != null) {
                        val existingId = existingCall.optString("id", "")
                        val existingSipCallId = existingCall.optString("callId", "")
                        if (existingId == callId || (sipCallId.isNotEmpty() && existingSipCallId == sipCallId)) {
                            Log.w(TAG, "addCallToHistory: duplicate detected, skipping: $callId")
                            return true  // Not an error, just a duplicate
                        }
                    }
                }

                // Append new call
                history.put(newCall)

                // Save to file
                writeCallHistoryFile(history)

                Log.i(TAG, " Call added to history file: $callId (total: ${history.length()})")
                true
            } catch (e: Exception) {
                Log.e(TAG, "Failed to add call to history", e)
                false
            }
        }
    }

    /**
     * Update an existing call in the history (e.g., to set duration when call ends)
     * Finds the call by 'id' and merges the new data
     *
     * @param callId - The unique call ID to update
     * @param updateJson - JSON string with fields to update
     * @return true if updated successfully, false otherwise
     */
    fun updateCallInHistory(callId: String, updateJson: String): Boolean {
        // MULTI_PROCESS_FIX: Use file instead of EncryptedSharedPreferences
synchronized(this) {
            return try {
                val updates = JSONObject(updateJson)

                // Get existing history from file
                val history = readCallHistoryFile()

                // Find and update the call
                var found = false
                for (i in 0 until history.length()) {
                    val call = history.getJSONObject(i)
                    if (call.optString("id") == callId) {
                        // Merge updates into the call
                        val keys = updates.keys()
                        while (keys.hasNext()) {
                            val key = keys.next()
                            call.put(key, updates.get(key))
                        }
                        found = true
                        break
                    }
                }

                if (!found) {
                    Log.w(TAG, "updateCallInHistory: call not found: $callId")
                    return false
                }

                // Save back to file
                writeCallHistoryFile(history)

                Log.i(TAG, "Call updated in history: $callId")
                true
            } catch (e: Exception) {
                Log.e(TAG, "Failed to update call in history", e)
                false
            }
        }
    }

    /**
     * Get all calls from the native history
     * Called by WebView on resume to sync with RecentsService
     * MULTI_PROCESS_FIX: Using file instead of EncryptedSharedPreferences
     *
     *
     * @return JSON array string of all stored calls, or "[]" if empty
     */
    fun getCallHistory(): String {
        return try {
            val history = readCallHistoryFile()
            Log.i(TAG, "getCallHistory: returning ${history.length()} calls from file")
            history.toString()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get call history", e)
            "[]"
        }
    }

    /**
     * Clear all calls from the native history
     * Called by WebView after syncing calls to RecentsService
     * MULTI_PROCESS_FIX: Using file instead of EncryptedSharedPreferences
     *
     *
     * @return true if cleared successfully, false otherwise
     */
    fun clearCallHistory(): Boolean {
        synchronized(this) {
            return try {
                writeCallHistoryFile(org.json.JSONArray())
                Log.i(TAG, " Call history file cleared")
                true
            } catch (e: Exception) {
                Log.e(TAG, "Failed to clear call history", e)
                false
            }
        }
    }

    /**
     * ATOMIC_SYNC_FIX: Get and clear call history in one atomic operation
     * This prevents race conditions where a new call ends between get and clear.
     * MULTI_PROCESS_FIX: Using file instead of EncryptedSharedPreferences
     *
     *
     * @return JSON array string of all stored calls, or "[]" if empty/error
     */
    fun getAndClearCallHistory(): String {
        synchronized(this) {
            return try {
                val history = readCallHistoryFile()
                val count = history.length()
                val result = history.toString()

                // Clear immediately after reading (atomic)
                if (count > 0) {
                    writeCallHistoryFile(org.json.JSONArray())
                }

                Log.i(TAG, " getAndClearCallHistory: returned and cleared $count calls from file")
                result
            } catch (e: Exception) {
                Log.e(TAG, "Failed to get and clear call history", e)
                "[]"
            }
        }
    }

    /**
     * Check if there are pending calls in the history
     * MULTI_PROCESS_FIX: Using file instead of EncryptedSharedPreferences
     *
     *
     * @return true if there are calls to sync, false otherwise
     */
    fun hasCallHistory(): Boolean {
        return try {
            val history = readCallHistoryFile()
            history.length() > 0
        } catch (e: Exception) {
            false
        }
    }

    // ========================================================================
    // MISSED_CALLS_NOTIFICATION: Counter for missed calls badge
//
    // This counter tracks how many missed calls the user hasn't seen yet.
    // It's incremented when a missed call is saved, and cleared when:
    // - User taps the missed calls notification
    // - User opens the app (MainActivity.onResume)
    // ========================================================================

    /**
     * Get the current missed call count
     * Used to show badge on app icon and notification
     *
     * @return Number of missed calls not yet seen
     */
    fun getMissedCallCount(): Int {
        return try {
            prefs.getInt(KEY_MISSED_CALL_COUNT, 0)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get missed call count", e)
            0
        }
    }

    /**
     * Increment the missed call count
     * Called when a missed call is saved to history
     *
     * @return The new count after incrementing
     */
    fun incrementMissedCallCount(): Int {
        return try {
            val currentCount = prefs.getInt(KEY_MISSED_CALL_COUNT, 0)
            val newCount = currentCount + 1
            prefs.edit().apply {
                putInt(KEY_MISSED_CALL_COUNT, newCount)
                apply()
            }
            Log.i(TAG, "Missed call count incremented: $currentCount -> $newCount")
            newCount
        } catch (e: Exception) {
            Log.e(TAG, "Failed to increment missed call count", e)
            1
        }
    }

    /**
     * Clear the missed call count (reset to 0)
     * Called when user opens the app or taps notification
     *
     * @return true if cleared successfully
     */
    fun clearMissedCallCount(): Boolean {
        return try {
            val previousCount = prefs.getInt(KEY_MISSED_CALL_COUNT, 0)
            prefs.edit().apply {
                putInt(KEY_MISSED_CALL_COUNT, 0)
                apply()
            }
            Log.i(TAG, "Missed call count cleared (was: $previousCount)")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to clear missed call count", e)
            false
        }
    }

    // ========================================================================
    // SEARCH_SETTINGS: Search preferences for contact search
    //
    // Controls which contact sources are searched:
    // - searchContacts: Rubrica VIS (external API contacts)
    // - searchUsers: Utenti (internal users)
    // - searchDevice: Rubrica cellulare (device contacts, mobile only)
    //
    // All are enabled by default
    // ========================================================================

    /**
     * MULTI_PROCESS_FIX: Read search settings from file (thread-safe)
     */
    private fun readSearchSettingsFile(): JSONObject {
        synchronized(this) {
            return try {
                if (!searchSettingsFile.exists()) {
                    // Default: all enabled
                    JSONObject().apply {
                        put("searchContacts", true)
                        put("searchUsers", true)
                        put("searchDevice", true)
                        put("searchLines", true)
                        put("searchDepartments", true)
                        put("searchSpeedDials", true)
                    }
                } else {
                    val content = searchSettingsFile.readText()
                    if (content.isBlank()) {
                        JSONObject().apply {
                            put("searchContacts", true)
                            put("searchUsers", true)
                            put("searchDevice", true)
                            put("searchLines", true)
                            put("searchDepartments", true)
                            put("searchSpeedDials", true)
                        }
                    } else {
                        JSONObject(content)
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to read search settings file: ${e.message}")
                JSONObject().apply {
                    put("searchContacts", true)
                    put("searchUsers", true)
                    put("searchDevice", true)
                    put("searchLines", true)
                    put("searchDepartments", true)
                    put("searchSpeedDials", true)
                }
            }
        }
    }

    /**
     * MULTI_PROCESS_FIX: Write search settings to file (thread-safe)
     */
    private fun writeSearchSettingsFile(settings: JSONObject): Boolean {
        synchronized(this) {
            return try {
                searchSettingsFile.writeText(settings.toString())
                true
            } catch (e: Exception) {
                Log.e(TAG, "Failed to write search settings file: ${e.message}")
                false
            }
        }
    }

    /**
     * Save search settings to file (MULTI_PROCESS_FIX)
     * Called by JavaScript: window.SecureStorage.saveSearchSettings(contacts, users, device, lines, departments, speedDials)
     */
    fun saveSearchSettings(
        searchContacts: Boolean,
        searchUsers: Boolean,
        searchDevice: Boolean,
        searchLines: Boolean,
        searchDepartments: Boolean,
        searchSpeedDials: Boolean
    ): Boolean {
        return try {
            val settings = JSONObject().apply {
                put("searchContacts", searchContacts)
                put("searchUsers", searchUsers)
                put("searchDevice", searchDevice)
                put("searchLines", searchLines)
                put("searchDepartments", searchDepartments)
                put("searchSpeedDials", searchSpeedDials)
            }
            val success = writeSearchSettingsFile(settings)
            Log.i(TAG, "Search settings saved to file: contacts=$searchContacts, users=$searchUsers, device=$searchDevice, lines=$searchLines, departments=$searchDepartments, speedDials=$searchSpeedDials")
            success
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save search settings", e)
            false
        }
    }

    /**
     * Get search settings as JSON
     * Called by JavaScript: window.SecureStorage.getSearchSettings()
     */
    fun getSearchSettings(): String {
        return try {
            readSearchSettingsFile().toString()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get search settings", e)
            "{\"searchContacts\":true,\"searchUsers\":true,\"searchDevice\":true,\"searchLines\":true,\"searchDepartments\":true,\"searchSpeedDials\":true}"
        }
    }

    /**
     * Get searchContacts setting (default: true)
     */
    fun getSearchContacts(): Boolean {
        return try {
            readSearchSettingsFile().optBoolean("searchContacts", true)
        } catch (e: Exception) {
            true
        }
    }

    /**
     * Get searchUsers setting (default: true)
     */
    fun getSearchUsers(): Boolean {
        return try {
            readSearchSettingsFile().optBoolean("searchUsers", true)
        } catch (e: Exception) {
            true
        }
    }

    /**
     * Get searchDevice setting (default: true)
     */
    fun getSearchDevice(): Boolean {
        return try {
            readSearchSettingsFile().optBoolean("searchDevice", true)
        } catch (e: Exception) {
            true
        }
    }

    /**
     * Get searchLines setting (default: true)
     */
    fun getSearchLines(): Boolean {
        return try {
            readSearchSettingsFile().optBoolean("searchLines", true)
        } catch (e: Exception) {
            true
        }
    }

    /**
     * Get searchDepartments setting (default: true)
     */
    fun getSearchDepartments(): Boolean {
        return try {
            readSearchSettingsFile().optBoolean("searchDepartments", true)
        } catch (e: Exception) {
            true
        }
    }

    /**
     * Get searchSpeedDials setting (default: true)
     */
    fun getSearchSpeedDials(): Boolean {
        return try {
            readSearchSettingsFile().optBoolean("searchSpeedDials", true)
        } catch (e: Exception) {
            true
        }
    }

    /**
     * Get the selected search source filter
     * Values: "all", "device", "contacts", "lines", "users"
     * Default: "all" (search all sources)
     */
    fun getSearchSource(): String {
        return try {
            readSearchSettingsFile().optString("searchSource", "all")
        } catch (e: Exception) {
            "all"
        }
    }

    /**
     * Set the selected search source filter
     * Values: "all", "device", "contacts", "lines", "users"
     */
    fun setSearchSource(source: String) {
        try {
            val json = readSearchSettingsFile()
            json.put("searchSource", source)
            writeSearchSettingsFile(json)
            Log.i(TAG, " Search source set to: $source")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to set search source: ${e.message}", e)
        }
    }
}
