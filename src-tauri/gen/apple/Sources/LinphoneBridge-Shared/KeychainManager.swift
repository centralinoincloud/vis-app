import Foundation
import Security

/// iOS Keychain manager for secure credential storage
/// Equivalent to Android's SecureStorageManager using EncryptedSharedPreferences
class KeychainManager {

    static let shared = KeychainManager()

    // Keychain service identifier
    private let service = "it.duemilanet.visx.securestorage"

    // Shared keychain access group for app and extensions
    // Format: TeamID.bundleID - allows sharing between main app and SiriIntents extension
    private let accessGroup = "4NW9EYV9FX.it.duemilanet.visx"

    // Keys for storage (matching Android SecureStorageManager)
    private enum Keys {
        static let jwtToken = "jwt_token"
        static let refreshToken = "refresh_token"
        static let userId = "user_id"
        static let username = "username"
        static let phonesJson = "phones_json"
        static let theme = "theme"
        static let language = "language"
        static let linphoneSettings = "linphone_settings"
        static let callHistory = "call_history"
        static let searchContacts = "search_contacts"
        static let searchUsers = "search_users"
        static let searchDevice = "search_device"
        static let searchLines = "search_lines"
        static let searchDepartments = "search_departments"
        static let searchSpeedDials = "search_speed_dials"
        static let contactsFilter = "contacts_filter"  // Selected filter: all, mobile, directory, internals, users
        static let missedCallCount = "missed_call_count"  // Counter for missed calls badge
    }

    private init() {}

    // MARK: - Generic Keychain Operations

    private func save(_ data: Data, forKey key: String) -> Bool {
        // Delete existing item first
        delete(forKey: key)

        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecAttrAccessGroup as String: accessGroup,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock
        ]

        let status = SecItemAdd(query as CFDictionary, nil)

        if status == errSecSuccess {
            print("[KeychainManager] Saved \(key) successfully")
            return true
        } else {
            print("[KeychainManager] Failed to save \(key): \(status)")
            return false
        }
    }

    private func load(forKey key: String) -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecAttrAccessGroup as String: accessGroup,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]

        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)

        if status == errSecSuccess {
            return result as? Data
        } else {
            return nil
        }
    }

    @discardableResult
    private func delete(forKey key: String) -> Bool {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecAttrAccessGroup as String: accessGroup
        ]

        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }

    // MARK: - String Helpers

    private func saveString(_ string: String, forKey key: String) -> Bool {
        guard let data = string.data(using: .utf8) else { return false }
        return save(data, forKey: key)
    }

    private func loadString(forKey key: String) -> String {
        guard let data = load(forKey: key),
              let string = String(data: data, encoding: .utf8) else {
            return ""
        }
        return string
    }

    private func saveInt(_ value: Int, forKey key: String) -> Bool {
        return saveString(String(value), forKey: key)
    }

    private func loadInt(forKey key: String) -> Int {
        return Int(loadString(forKey: key)) ?? -1
    }

    // MARK: - Token Methods

    func saveTokens(jwtToken: String, refreshToken: String) -> Bool {
        print("[KeychainManager] saveTokens() called")
        let jwtSaved = saveString(jwtToken, forKey: Keys.jwtToken)
        let refreshSaved = saveString(refreshToken, forKey: Keys.refreshToken)
        return jwtSaved && refreshSaved
    }

    func getJwtToken() -> String {
        return loadString(forKey: Keys.jwtToken)
    }

    func getRefreshToken() -> String {
        return loadString(forKey: Keys.refreshToken)
    }

    // MARK: - Credentials Methods

    func saveCredentials(userId: Int, username: String, phonesJson: String, theme: String, language: String) -> Bool {
        print("[KeychainManager] saveCredentials() called for user: \(username)")

        // Validate JSON before saving
        guard let _ = try? JSONSerialization.jsonObject(with: phonesJson.data(using: .utf8) ?? Data()) else {
            print("[KeychainManager] Invalid phones JSON format")
            return false
        }

        let userIdSaved = saveInt(userId, forKey: Keys.userId)
        let usernameSaved = saveString(username, forKey: Keys.username)
        let phonesSaved = saveString(phonesJson, forKey: Keys.phonesJson)
        let themeSaved = saveString(theme, forKey: Keys.theme)
        let languageSaved = saveString(language, forKey: Keys.language)

        let success = userIdSaved && usernameSaved && phonesSaved && themeSaved && languageSaved
        print("[KeychainManager] Credentials saved: \(success)")
        return success
    }

    func getCredentials() -> String {
        let userId = loadInt(forKey: Keys.userId)
        let username = loadString(forKey: Keys.username)
        let phonesJson = loadString(forKey: Keys.phonesJson)

        if userId == -1 || username.isEmpty || phonesJson.isEmpty {
            print("[KeychainManager] No credentials found")
            return ""
        }

        // Parse phones JSON and build response
        guard let phonesData = phonesJson.data(using: .utf8),
              let phones = try? JSONSerialization.jsonObject(with: phonesData) else {
            print("[KeychainManager] Failed to parse phones JSON")
            return ""
        }

        let response: [String: Any] = [
            "userId": userId,
            "username": username,
            "phones": phones
        ]

        guard let responseData = try? JSONSerialization.data(withJSONObject: response),
              let responseString = String(data: responseData, encoding: .utf8) else {
            return ""
        }

        print("[KeychainManager] Retrieved credentials for user: \(username)")
        return responseString
    }

    func hasCredentials() -> Bool {
        let userId = loadInt(forKey: Keys.userId)
        let username = loadString(forKey: Keys.username)
        let phonesJson = loadString(forKey: Keys.phonesJson)
        return userId != -1 && !username.isEmpty && !phonesJson.isEmpty
    }

    func clearCredentials() -> Bool {
        print("[KeychainManager] clearCredentials() called")
        delete(forKey: Keys.jwtToken)
        delete(forKey: Keys.refreshToken)
        delete(forKey: Keys.userId)
        delete(forKey: Keys.username)
        delete(forKey: Keys.phonesJson)
        delete(forKey: Keys.theme)
        delete(forKey: Keys.language)
        return true
    }

    // MARK: - Theme & Language

    func getTheme() -> String {
        let theme = loadString(forKey: Keys.theme)
        return theme.isEmpty ? "light" : theme
    }

    func getLanguage() -> String {
        let language = loadString(forKey: Keys.language)
        return language.isEmpty ? "it" : language
    }

    func saveLanguage(_ language: String) -> Bool {
        print("[KeychainManager] saveLanguage() called: \(language)")
        return saveString(language, forKey: Keys.language)
    }

    func saveTheme(_ theme: String) -> Bool {
        print("[KeychainManager] saveTheme() called: \(theme)")
        return saveString(theme, forKey: Keys.theme)
    }

    // MARK: - Linphone Settings

    func saveLinphoneSettings(_ settingsJson: String) -> Bool {
        print("[KeychainManager] saveLinphoneSettings() called")

        // Validate JSON before saving
        guard let _ = try? JSONSerialization.jsonObject(with: settingsJson.data(using: .utf8) ?? Data()) else {
            print("[KeychainManager] Invalid LinphoneSettings JSON format")
            return false
        }

        return saveString(settingsJson, forKey: Keys.linphoneSettings)
    }

    func getLinphoneSettings() -> String {
        return loadString(forKey: Keys.linphoneSettings)
    }

    // MARK: - Call History

    func addCallToHistory(_ callJson: String) -> Bool {
        print("[KeychainManager] addCallToHistory() called")

        guard let newCallData = callJson.data(using: .utf8),
              let newCall = try? JSONSerialization.jsonObject(with: newCallData) as? [String: Any],
              let callId = newCall["id"] as? String else {
            print("[KeychainManager] Invalid call JSON")
            return false
        }

        var history = getCallHistoryArray()

        // Check for duplicates
        for existingCall in history {
            if let existingId = existingCall["id"] as? String, existingId == callId {
                print("[KeychainManager] Duplicate call detected, skipping: \(callId)")
                return true
            }
        }

        history.append(newCall)
        return saveCallHistoryArray(history)
    }

    func updateCallInHistory(_ callId: String, updateJson: String) -> Bool {
        print("[KeychainManager] updateCallInHistory() called for: \(callId)")

        guard let updateData = updateJson.data(using: .utf8),
              let updates = try? JSONSerialization.jsonObject(with: updateData) as? [String: Any] else {
            print("[KeychainManager] Invalid update JSON")
            return false
        }

        var history = getCallHistoryArray()
        var found = false

        for i in 0..<history.count {
            if let existingId = history[i]["id"] as? String, existingId == callId {
                var call = history[i]
                for (key, value) in updates {
                    call[key] = value
                }
                history[i] = call
                found = true
                break
            }
        }

        if !found {
            print("[KeychainManager] Call not found: \(callId)")
            return false
        }

        return saveCallHistoryArray(history)
    }

    func getCallHistory() -> String {
        let history = getCallHistoryArray()
        guard let data = try? JSONSerialization.data(withJSONObject: history),
              let string = String(data: data, encoding: .utf8) else {
            return "[]"
        }
        return string
    }

    func clearCallHistory() -> Bool {
        print("[KeychainManager] clearCallHistory() called")
        return saveString("[]", forKey: Keys.callHistory)
    }

    func getAndClearCallHistory() -> String {
        let history = getCallHistory()
        clearCallHistory()
        return history
    }

    func hasCallHistory() -> Bool {
        let history = getCallHistoryArray()
        return !history.isEmpty
    }

    // Helper methods for call history array
    private func getCallHistoryArray() -> [[String: Any]] {
        let historyJson = loadString(forKey: Keys.callHistory)
        if historyJson.isEmpty {
            return []
        }

        guard let data = historyJson.data(using: .utf8),
              let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return array
    }

    private func saveCallHistoryArray(_ history: [[String: Any]]) -> Bool {
        guard let data = try? JSONSerialization.data(withJSONObject: history),
              let string = String(data: data, encoding: .utf8) else {
            return false
        }
        return saveString(string, forKey: Keys.callHistory)
    }

    // MARK: - Missed Calls Counter

    /// Get the current missed call count
    func getMissedCallCount() -> Int {
        let countStr = loadString(forKey: Keys.missedCallCount)
        return Int(countStr) ?? 0
    }

    /// Increment missed call count and return new value
    func incrementMissedCallCount() -> Int {
        let currentCount = getMissedCallCount()
        let newCount = currentCount + 1
        _ = saveString(String(newCount), forKey: Keys.missedCallCount)
        print("[KeychainManager] Missed call count incremented: \(currentCount) -> \(newCount)")
        return newCount
    }

    /// Clear the missed call count (when user opens app or views history)
    func clearMissedCallCount() -> Bool {
        let previousCount = getMissedCallCount()
        let success = saveString("0", forKey: Keys.missedCallCount)
        print("[KeychainManager] Missed call count cleared (was: \(previousCount))")
        return success
    }

    // MARK: - Search Settings

    func saveSearchSettings(
        searchContacts: Bool,
        searchUsers: Bool,
        searchDevice: Bool,
        searchLines: Bool,
        searchDepartments: Bool,
        searchSpeedDials: Bool
    ) -> Bool {
        print("[KeychainManager] saveSearchSettings() called: contacts=\(searchContacts), users=\(searchUsers), device=\(searchDevice), lines=\(searchLines), departments=\(searchDepartments), speedDials=\(searchSpeedDials)")
        let contactsSaved = saveString(searchContacts ? "true" : "false", forKey: Keys.searchContacts)
        let usersSaved = saveString(searchUsers ? "true" : "false", forKey: Keys.searchUsers)
        let deviceSaved = saveString(searchDevice ? "true" : "false", forKey: Keys.searchDevice)
        let linesSaved = saveString(searchLines ? "true" : "false", forKey: Keys.searchLines)
        let departmentsSaved = saveString(searchDepartments ? "true" : "false", forKey: Keys.searchDepartments)
        let speedDialsSaved = saveString(searchSpeedDials ? "true" : "false", forKey: Keys.searchSpeedDials)
        return contactsSaved && usersSaved && deviceSaved && linesSaved && departmentsSaved && speedDialsSaved
    }

    func getSearchContacts() -> Bool {
        let value = loadString(forKey: Keys.searchContacts)
        let result = value.isEmpty || value == "true"  // Default true
        NSLog("[KeychainManager] getSearchContacts: stored='\(value)' -> \(result)")
        return result
    }

    func getSearchUsers() -> Bool {
        let value = loadString(forKey: Keys.searchUsers)
        let result = value.isEmpty || value == "true"  // Default true
        NSLog("[KeychainManager] getSearchUsers: stored='\(value)' -> \(result)")
        return result
    }

    func getSearchDevice() -> Bool {
        let value = loadString(forKey: Keys.searchDevice)
        let result = value.isEmpty || value == "true"  // Default true
        NSLog("[KeychainManager] getSearchDevice: stored='\(value)' -> \(result)")
        return result
    }

    func getSearchLines() -> Bool {
        let value = loadString(forKey: Keys.searchLines)
        let result = value.isEmpty || value == "true"  // Default true
        NSLog("[KeychainManager] getSearchLines: stored='\(value)' -> \(result)")
        return result
    }

    func getSearchDepartments() -> Bool {
        let value = loadString(forKey: Keys.searchDepartments)
        let result = value.isEmpty || value == "true"  // Default true
        NSLog("[KeychainManager] getSearchDepartments: stored='\(value)' -> \(result)")
        return result
    }

    func getSearchSpeedDials() -> Bool {
        let value = loadString(forKey: Keys.searchSpeedDials)
        let result = value.isEmpty || value == "true"  // Default true
        NSLog("[KeychainManager] getSearchSpeedDials: stored='\(value)' -> \(result)")
        return result
    }

    func getSearchSettings() -> String {
        let settings: [String: Any] = [
            "searchContacts": getSearchContacts(),
            "searchUsers": getSearchUsers(),
            "searchDevice": getSearchDevice(),
            "searchLines": getSearchLines(),
            "searchDepartments": getSearchDepartments(),
            "searchSpeedDials": getSearchSpeedDials()
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: settings),
              let string = String(data: data, encoding: .utf8) else {
            return "{\"searchContacts\":true,\"searchUsers\":true,\"searchDevice\":true,\"searchLines\":true,\"searchDepartments\":true,\"searchSpeedDials\":true}"
        }
        return string
    }

    // MARK: - Contacts Filter

    /// Save selected contacts filter
    /// - Parameter filter: Filter value: "all", "mobile", "directory", "internals", "users"
    func saveContactsFilter(_ filter: String) -> Bool {
        let result = saveString(filter, forKey: Keys.contactsFilter)
        NSLog("[KeychainManager] saveContactsFilter: \(filter) -> \(result)")
        return result
    }

    /// Get selected contacts filter
    /// - Returns: Filter value, defaults to "all"
    func getContactsFilter() -> String {
        let value = loadString(forKey: Keys.contactsFilter)
        let result = value.isEmpty ? "all" : value
        NSLog("[KeychainManager] getContactsFilter: stored='\(value)' -> \(result)")
        return result
    }

    // MARK: - Debug

    func getDebugInfo() -> String {
        let info: [String: Any] = [
            "hasTokens": !getJwtToken().isEmpty,
            "hasCredentials": hasCredentials(),
            "userId": loadInt(forKey: Keys.userId),
            "username": loadString(forKey: Keys.username),
            "phonesCount": getCallHistoryArray().count
        ]

        guard let data = try? JSONSerialization.data(withJSONObject: info),
              let string = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return string
    }
}
