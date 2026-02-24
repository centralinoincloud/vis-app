import Foundation
import LocalAuthentication
import Security

/// BIOMETRIC_LOGIN: Helper for biometric authentication (Face ID / Touch ID) and credential storage
///
/// This class provides:
/// 1. Storage for login credentials (email + password) in Keychain
/// 2. Biometric authentication using LocalAuthentication framework
/// 3. Retrieval of credentials after successful biometric authentication
///
/// Flow:
/// 1. User logs in manually → Angular calls saveCredentials(email, password)
/// 2. Next time user opens app → Angular checks hasCredentials()
/// 3. If true, show "Login with biometrics" button
/// 4. User taps button → Angular calls biometric_login (Rust → Swift)
/// 5. Swift shows LAContext biometric prompt
/// 6. If authenticated, return credentials to Angular
/// 7. Angular does auto-login with credentials
class BiometricHelper {

    // MARK: - Singleton

    static let shared = BiometricHelper()

    private init() {
        NSLog("[BiometricHelper] Initialized")
    }

    // MARK: - Keychain Keys

    private let keychainServiceBiometric = "it.duemilanet.visx.biometric"
    private let keyLoginEmail = "biometric_login_email"
    private let keyLoginPassword = "biometric_login_password"

    // MARK: - Biometric Availability

    /// Check if biometric authentication is available on this device
    /// Returns true if Face ID or Touch ID is available and enrolled
    func isBiometricAvailable() -> Bool {
        let context = LAContext()
        var error: NSError?

        let canEvaluate = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)

        if let error = error {
            NSLog("[BiometricHelper] Biometric not available: \(error.localizedDescription)")
        }

        let biometryType: String
        switch context.biometryType {
        case .faceID:
            biometryType = "Face ID"
        case .touchID:
            biometryType = "Touch ID"
        case .opticID:
            biometryType = "Optic ID"
        case .none:
            biometryType = "None"
        @unknown default:
            biometryType = "Unknown"
        }

        NSLog("[BiometricHelper] Biometric available: \(canEvaluate), type: \(biometryType)")
        return canEvaluate
    }

    /// Get the biometric type string for UI display
    func getBiometryTypeString() -> String {
        let context = LAContext()
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)

        switch context.biometryType {
        case .faceID:
            return "Face ID"
        case .touchID:
            return "Touch ID"
        case .opticID:
            return "Optic ID"
        default:
            return "Biometric"
        }
    }

    // MARK: - Credential Storage (Keychain)

    /// Save login credentials (email + password) for biometric authentication
    /// Called after successful manual login
    func saveCredentials(email: String, password: String) -> Bool {
        NSLog("[BiometricHelper] Saving credentials for: \(email)")

        // Save email
        let emailSaved = saveToKeychain(key: keyLoginEmail, value: email)

        // Save password
        let passwordSaved = saveToKeychain(key: keyLoginPassword, value: password)

        let success = emailSaved && passwordSaved
        NSLog("[BiometricHelper] Credentials saved: \(success)")
        return success
    }

    /// Check if login credentials are stored and biometric is available
    func hasCredentials() -> Bool {
        let hasEmail = getFromKeychain(key: keyLoginEmail) != nil
        let hasPassword = getFromKeychain(key: keyLoginPassword) != nil
        let hasBiometric = isBiometricAvailable()

        NSLog("[BiometricHelper] hasCredentials: email=\(hasEmail), password=\(hasPassword), biometric=\(hasBiometric)")
        return hasEmail && hasPassword && hasBiometric
    }

    /// Clear stored login credentials
    /// Called on logout or when user wants to disable biometric login
    func clearCredentials() -> Bool {
        NSLog("[BiometricHelper] Clearing credentials")

        let emailCleared = deleteFromKeychain(key: keyLoginEmail)
        let passwordCleared = deleteFromKeychain(key: keyLoginPassword)

        let success = emailCleared && passwordCleared
        NSLog("[BiometricHelper] Credentials cleared: \(success)")
        return success
    }

    // MARK: - Biometric Authentication

    /// Authenticate with biometrics and return credentials
    /// Shows Face ID/Touch ID prompt and retrieves stored credentials on success
    func authenticateAndGetCredentials(completion: @escaping (Result<(email: String, password: String), Error>) -> Void) {
        NSLog("[BiometricHelper] Starting biometric authentication")

        // Check if credentials exist first
        guard let email = getFromKeychain(key: keyLoginEmail),
              let password = getFromKeychain(key: keyLoginPassword) else {
            NSLog("[BiometricHelper] No credentials stored")
            completion(.failure(BiometricError.noCredentials))
            return
        }

        NSLog("[BiometricHelper] Found credentials for email: \(email), password length: \(password.count)")

        let context = LAContext()
        context.localizedCancelTitle = getLocalizedCancel()

        // Get localized reason for biometric prompt
        let reason = getLocalizedBiometricReason()
        NSLog("[BiometricHelper] Showing biometric prompt with reason: \(reason)")

        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { success, error in
            NSLog("[BiometricHelper] evaluatePolicy callback - success: \(success), error: \(String(describing: error))")

            // Call completion directly without dispatching to main queue
            // The Tauri plugin system will handle thread safety
            if success {
                NSLog("[BiometricHelper] Biometric authentication succeeded, returning credentials")
                completion(.success((email: email, password: password)))
            } else {
                if let error = error as? LAError {
                    NSLog("[BiometricHelper] Biometric authentication failed: \(error.localizedDescription) (code: \(error.code.rawValue))")

                    switch error.code {
                    case .userCancel:
                        completion(.failure(BiometricError.userCancelled))
                    case .userFallback:
                        completion(.failure(BiometricError.userFallback))
                    case .biometryNotAvailable:
                        completion(.failure(BiometricError.notAvailable))
                    case .biometryNotEnrolled:
                        completion(.failure(BiometricError.notEnrolled))
                    case .biometryLockout:
                        completion(.failure(BiometricError.lockout))
                    default:
                        // Check for TCC denial error (-1018)
                        if error.code.rawValue == -1018 {
                            NSLog("[BiometricHelper] App denied biometric permission (TCC)")
                            completion(.failure(BiometricError.appDenied))
                        } else {
                            completion(.failure(BiometricError.authenticationFailed))
                        }
                    }
                } else if let nsError = error as NSError?, nsError.code == -1018 {
                    // TCC denial can also come as NSError
                    NSLog("[BiometricHelper] App denied biometric permission (TCC via NSError)")
                    completion(.failure(BiometricError.appDenied))
                } else {
                    NSLog("[BiometricHelper] Biometric authentication failed: unknown error")
                    completion(.failure(BiometricError.authenticationFailed))
                }
            }
        }
    }

    // MARK: - Localization Helpers

    /// Get language from Keychain (same key used by KeychainManager)
    private func getLanguage() -> String {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "it.duemilanet.visx.secure",
            kSecAttrAccount as String: "language",
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]

        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)

        if status == errSecSuccess, let data = result as? Data,
           let language = String(data: data, encoding: .utf8) {
            return language
        }

        return "it" // Default to Italian
    }

    private func getLocalizedCancel() -> String {
        return getLanguage() == "en" ? "Cancel" : "Annulla"
    }

    private func getLocalizedBiometricReason() -> String {
        return getLanguage() == "en"
            ? "Use fingerprint or face recognition"
            : "Usa impronta digitale o riconoscimento facciale"
    }

    // MARK: - Keychain Helpers

    private func saveToKeychain(key: String, value: String) -> Bool {
        guard let data = value.data(using: .utf8) else { return false }

        // Delete existing item first
        let deleteQuery: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainServiceBiometric,
            kSecAttrAccount as String: key
        ]
        SecItemDelete(deleteQuery as CFDictionary)

        // Add new item
        let addQuery: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainServiceBiometric,
            kSecAttrAccount as String: key,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]

        let status = SecItemAdd(addQuery as CFDictionary, nil)

        if status != errSecSuccess {
            NSLog("[BiometricHelper] Keychain save failed: \(status)")
        }

        return status == errSecSuccess
    }

    private func getFromKeychain(key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainServiceBiometric,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]

        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)

        if status == errSecSuccess, let data = result as? Data {
            return String(data: data, encoding: .utf8)
        }

        return nil
    }

    private func deleteFromKeychain(key: String) -> Bool {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainServiceBiometric,
            kSecAttrAccount as String: key
        ]

        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}

// MARK: - Biometric Errors

enum BiometricError: Error, LocalizedError {
    case noCredentials
    case userCancelled
    case userFallback
    case notAvailable
    case notEnrolled
    case lockout
    case authenticationFailed
    case appDenied

    var errorDescription: String? {
        switch self {
        case .noCredentials:
            return "No credentials stored for biometric login"
        case .appDenied:
            return "Biometric access denied for this app"
        case .userCancelled:
            return "User cancelled biometric authentication"
        case .userFallback:
            return "User chose to use password instead"
        case .notAvailable:
            return "Biometric authentication not available"
        case .notEnrolled:
            return "No biometric data enrolled"
        case .lockout:
            return "Biometric authentication locked out"
        case .authenticationFailed:
            return "Biometric authentication failed"
        }
    }
}
