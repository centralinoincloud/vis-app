import Foundation
import UIKit
import AVFoundation
import UserNotifications
import Contacts

/// Linphone SDK Manager
/// Core VoIP functionality using Linphone Swift SDK
class LinphoneManager: NSObject {

    // MARK: - Singleton

    static let shared = LinphoneManager()

    // MARK: - Linphone Core

    private var core: Core?
    private var coreDelegate: CoreDelegateStub?

    // MARK: - Localization

    private let strings = LocalizedStrings.shared

    // MARK: - State

    private(set) var isInitialized = false
    var registeredAccountsCount = 0
    var hasActiveCall = false

    // MARK: - Push Notifications

    private var voipPushToken: String?

    // MARK: - SMART_REGISTRATION (same as Android)
    // Track app state to decide when to register/unregister
    // When app is in foreground: stay registered for instant call setup
    // When app goes to background: unregister to receive push notifications instead

    private var isAppInForeground = true
    private(set) var isPushInitiatedCall = false

    // MARK: - Call History Tracking (same as Android)

    private var activeCallsForHistory: [String: ActiveCallInfo] = [:]

    // MARK: - CallId Tracking for Multi-Call Scenarios
    // Maps call pointer hash -> original sipCallId registered with CallKit
    // Used to correctly update CallKit when SIP server changes callId during call setup
    private var originalCallIds: [Int: String] = [:]

    /// Get a unique identifier for a Linphone Call object using its pointer address
    private func getCallHash(_ call: Call) -> Int {
        if let ptr = call.getCobject {
            return Int(bitPattern: ptr)
        }
        return 0
    }
    private var pendingOriginalNumber: String?
    private var pendingDisplayName: String?
    private var lineDigits: Int = 2  // Default, loaded from credentials
    private var currentLineNumber: String = "Unknown"
    private var currentLineName: String = "Linea"

    struct ActiveCallInfo {
        let id: String
        let callId: String
        var number: String
        let startTime: Int64
        let type: String  // "incoming" or "outgoing"
        let lineName: String
        let lineNumber: String
        var displayName: String
        var wasConnected: Bool = false
    }

    // MARK: - Pending Call Error (same as Android)

    struct PendingCallError {
        let message: String
        let errorCode: Int
        let errorReason: String
        let timestamp: Int64
    }

    private var pendingCallError: PendingCallError?
    private var callWindow: UIWindow?
    private(set) var currentCallViewController: CallViewController?


    // MARK: - Delegate

    weak var delegate: LinphoneManagerDelegate?

    // MARK: - Initialization

    private override init() {
        super.init()
    }

    /// Initialize Linphone Core
    func initialize() {
        guard !isInitialized else {
            NSLog("[LinphoneManager] Already initialized")
            return
        }

        NSLog("[LinphoneManager] Initializing...")

        do {
            // Enable log collection for debugging
            Factory.Instance.enableLogCollection(state: .Enabled)
            NSLog("[LinphoneManager] Log collection enabled")

            // Copy linphonerc_factory from bundle to filesystem (same as Android)
            // Linphone SDK can only load config files from filesystem, not from bundle
            let factoryConfigPath = copyAssetToFilesystem(assetFilename: "linphonerc_factory", outputFilename: "linphonerc_factory")
            NSLog("[LinphoneManager] Factory config copied to: \(factoryConfigPath ?? "nil")")

            // Create core with factory config (same as Android)
            core = try Factory.Instance.createCore(configPath: nil, factoryConfigPath: factoryConfigPath, systemContext: nil)

            guard let core = core else {
                NSLog("[LinphoneManager] Failed to create core")
                return
            }

            // Setup delegate with closures
            // NOTE: CoreDelegateStub is a final class, cannot be subclassed
            // Using closure-based approach with strong reference to self in closures
            // NOTE: onPushNotificationReceived is NOT used because we disabled core.pushNotificationEnabled
            // Our PushKitManager handles VoIP push and reports to CallKit directly
            let delegateStub = CoreDelegateStub(
                onRegistrationStateChanged: { [weak self] (core, proxyConfig, state, message) in
                    NSLog("[LinphoneManager] [CoreDelegateStub] onRegistrationStateChanged: \(state) - \(message)")
                    self?.handleRegistrationStateChanged(proxyConfig: proxyConfig, state: state, message: message)
                },
                onCallStateChanged: { [weak self] (core, call, state, message) in
                    NSLog("[LinphoneManager] [CoreDelegateStub] onCallStateChanged: \(state) - \(message)")
                    self?.handleCallStateChanged(call: call, state: state, message: message)
                }
            )
            coreDelegate = delegateStub
            core.addDelegate(delegate: delegateStub)
            NSLog("[LinphoneManager] CoreDelegateStub added successfully")

            // Configure core
            configureCore()

            // Apply Linphone settings from SecureStorage (BEFORE start())
            applyLinphoneSettings(core)
            NSLog("[LinphoneManager] Settings applied, mediaEncryption: \(core.mediaEncryption)")

            // Configure audio (same as Android)
            core.useFiles = false
            NSLog("[LinphoneManager] Audio configured (useFiles=false)")

            // iOS: DISABLE Linphone's internal push handling
            // With pushNotificationEnabled = true, Linphone intercepts PushKit callbacks
            // but our delegate callback (PushIncomingReceived) arrives too late - not in same run loop
            // iOS requires CallKit reportNewIncomingCall in same run loop as PushKit callback
            //
            // Solution: Disable Linphone's push handling, use our own PushKitManager
            // We manually add pn-prid to Contact URI via contactUriParameters
            core.pushNotificationEnabled = false
            NSLog("[LinphoneManager] Push notification handling disabled (we use our own PushKitManager)")

            // CRITICAL: Inform Linphone that we use CallKit
            // This is required for proper audio handling with CallKit
            core.callkitEnabled = true
            NSLog("[LinphoneManager] CallKit enabled on Core")

            // Start core
            try core.start()

            // Enable native ringing (same as Android)
            // Uses iOS system ringtone instead of Linphone internal player
            core.nativeRingingEnabled = true
            NSLog("[LinphoneManager] Native ringing enabled (using iOS device ringtone)")

            // AUTO_ITERATE: Enable auto iterate like Android does
            // Linphone SDK will call iterate() automatically on its internal thread
            core.autoIterateEnabled = true
            NSLog("[LinphoneManager] Auto iterate enabled (same as Android)")

            isInitialized = true
            NSLog("[LinphoneManager] Initialized successfully")

        } catch {
            NSLog("[LinphoneManager] Initialization failed: \(error)")
        }
    }

    private func configureCore() {
        guard let core = core else { return }

        // Set user agent with dynamic version from Bundle
        let appVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "unknown"
        core.setUserAgent(name: "VISx-iOS", version: appVersion)
        NSLog("[LinphoneManager] User-Agent set: VISx-iOS/\(appVersion)")

        // SRTP_CRYPTO_SUITES: Set crypto suites compatible with rtpengine kernel module
        // Same as Android linphonerc_factory - avoid AEAD/GCM ciphers
        core.srtpCryptoSuites = "AES_CM_128_HMAC_SHA1_80,AES_256_CM_HMAC_SHA1_80,AES_CM_128_HMAC_SHA1_32,AES_256_CM_HMAC_SHA1_32"
        NSLog("[LinphoneManager] SRTP crypto suites set: \(core.srtpCryptoSuites)")

        // MULTIPLE_CALLS: Allow multiple simultaneous calls (hold + new call)
        // Default is 1, which terminates paused calls when new call becomes active
        core.maxCalls = 10
        NSLog("[LinphoneManager] maxCalls set to: \(core.maxCalls)")

        // Note: IPv6 and codecs settings now come from:
        // 1. linphonerc_factory (default values)
        // 2. applyLinphoneSettings() (override from SecureStorage - set by Angular)

        // VIDEO: Let SDK use defaults (same as Android - doesn't set these explicitly)
        // core.videoCaptureEnabled and core.videoDisplayEnabled use SDK defaults

        NSLog("[LinphoneManager] Core configured")
    }

    // ========================================================================
    // LINPHONE_SETTINGS: Apply settings from SecureStorage
    //
    // Only IPv6, echo cancellation, and codecs are configurable from Angular.
    // All other settings come from linphonerc_factory.
    // ========================================================================

    /// Apply settings from SecureStorage to Core (same as Android)
    /// Only IPv6, echo cancellation, and codecs are configurable from Angular.
    /// All other settings come from linphonerc_factory.
    /// Public method to re-apply LinphoneSettings from SecureStorage
    /// Called when settings are updated from Angular
    func applyLinphoneSettings() {
        guard let core = core else {
            NSLog("[LinphoneManager] [SETTINGS] Cannot apply settings - Core not initialized")
            return
        }
        applyLinphoneSettings(core)
    }

    private func applyLinphoneSettings(_ linphoneCore: Core) {
        let settingsJson = KeychainManager.shared.getLinphoneSettings()
        if settingsJson.isEmpty {
            NSLog("[LinphoneManager] [SETTINGS] No LinphoneSettings found, using linphonerc_factory defaults")
            return
        }

        NSLog("[LinphoneManager] [SETTINGS] Applying LinphoneSettings from SecureStorage...")

        guard let settingsData = settingsJson.data(using: .utf8),
              let settings = try? JSONSerialization.jsonObject(with: settingsData) as? [String: Any] else {
            NSLog("[LinphoneManager] [SETTINGS] Failed to parse settings JSON")
            return
        }

        // ═══════════════════════════════════════════════════════════════
        // IPv6 (only network setting from Angular)
        // ═══════════════════════════════════════════════════════════════
        if let network = settings["network"] as? [String: Any] {
            linphoneCore.ipv6Enabled = network["ipv6Enabled"] as? Bool ?? true
            NSLog("[LinphoneManager] [SETTINGS] IPv6=\(linphoneCore.ipv6Enabled)")
        }

        // ═══════════════════════════════════════════════════════════════
        // ECHO CANCELLATION
        // ═══════════════════════════════════════════════════════════════
        if let audio = settings["audio"] as? [String: Any] {
            linphoneCore.echoCancellationEnabled = audio["echoCancellation"] as? Bool ?? true
            NSLog("[LinphoneManager] [SETTINGS] Echo cancellation=\(linphoneCore.echoCancellationEnabled)")
        }

        // ═══════════════════════════════════════════════════════════════
        // CODECS (audio and video)
        // IMPORTANT: Only modify codecs if array is NOT empty!
        // Empty array would disable ALL codecs causing silence.
        // ═══════════════════════════════════════════════════════════════
        if let codecs = settings["codecs"] as? [String: Any] {
            NSLog("[LinphoneManager] [SETTINGS] Codecs from SecureStorage: \(codecs)")
            // Audio codecs - only process if array has entries
            if let audioCodecs = codecs["audio"] as? [[String: Any]], !audioCodecs.isEmpty {
                // Build ordered list of PayloadTypes based on config order
                var orderedPayloadTypes: [PayloadType] = []
                let allPayloadTypes = linphoneCore.audioPayloadTypes

                // First, add enabled codecs in the order specified in config
                for codecConfig in audioCodecs {
                    let mime = codecConfig["mime"] as? String ?? ""
                    let enabled = codecConfig["enabled"] as? Bool ?? false

                    for pt in allPayloadTypes {
                        if pt.mimeType.lowercased() == mime.lowercased() {
                            _ = pt.enable(enabled: enabled)
                            // G729: Set annexb=no for compatibility with servers that don't support annexb
                            if pt.mimeType.lowercased() == "g729" {
                                pt.sendFmtp = "annexb=no"
                                pt.recvFmtp = "annexb=no"
                                NSLog("[LinphoneManager] [SETTINGS] G729: Set annexb=no for SDP compatibility")
                            }
                            orderedPayloadTypes.append(pt)
                            NSLog("[LinphoneManager] [SETTINGS] Audio codec \(pt.mimeType): enabled=\(enabled), priority=\(orderedPayloadTypes.count)")
                        }
                    }
                }

                // Add any remaining codecs not in config (disabled, at the end)
                for pt in allPayloadTypes {
                    if !orderedPayloadTypes.contains(where: { $0.mimeType == pt.mimeType && $0.clockRate == pt.clockRate }) {
                        _ = pt.enable(enabled: false)
                        orderedPayloadTypes.append(pt)
                    }
                }

                // Set the ordered list to establish priority
                linphoneCore.audioPayloadTypes = orderedPayloadTypes
                NSLog("[LinphoneManager] [SETTINGS] Audio codecs configured with priority order")
            } else {
                NSLog("[LinphoneManager] [SETTINGS] Audio codecs array empty, using linphonerc_factory defaults")
            }

            // Video codecs - only process if array has entries
            if let videoCodecs = codecs["video"] as? [[String: Any]], !videoCodecs.isEmpty {
                for pt in linphoneCore.videoPayloadTypes {
                    _ = pt.enable(enabled: false)
                }

                for codecConfig in videoCodecs {
                    let mime = codecConfig["mime"] as? String ?? ""
                    let enabled = codecConfig["enabled"] as? Bool ?? false

                    for pt in linphoneCore.videoPayloadTypes {
                        if pt.mimeType.lowercased() == mime.lowercased() {
                            _ = pt.enable(enabled: enabled)
                        }
                    }
                }
            } else {
                NSLog("[LinphoneManager] [SETTINGS] Video codecs array empty, using linphonerc_factory defaults")
            }

            // Log final video codec status
            let enabledVideoCodecs = linphoneCore.videoPayloadTypes.filter { $0.enabled() }
            if enabledVideoCodecs.isEmpty {
                NSLog("[LinphoneManager] [SETTINGS] WARNING: No video codecs enabled! Video calls will be accepted as audio only")
            } else {
                for pt in enabledVideoCodecs {
                    NSLog("[LinphoneManager] [SETTINGS] Video codec enabled: \(pt.mimeType)")
                }
            }
        }

        NSLog("[LinphoneManager] [SETTINGS] LinphoneSettings applied (IPv6 + echo cancellation + codecs)")

        // Debug: Log all available audio codecs and their status
        NSLog("[LinphoneManager] [SETTINGS] === Available Audio Codecs ===")
        for pt in linphoneCore.audioPayloadTypes {
            let fmtp = pt.sendFmtp ?? "none"
            NSLog("[LinphoneManager] [SETTINGS]   \(pt.mimeType)/\(pt.clockRate) - enabled: \(pt.enabled()), number: \(pt.number), fmtp: \(fmtp)")
        }
    }

    // MARK: - Registration

    /// Register all accounts from Keychain storage (follows Android logic)
    func registerAllFromStorage(serverOverride: String? = nil) {
        guard let core = core else {
            NSLog("[LinphoneManager] Core not initialized")
            return
        }

        // CALL_PROTECTION: Don't clear/re-register accounts during active call
        // This would interrupt the SIP connection and lose call state events
        let callsCount = core.callsNb
        if callsCount > 0 {
            NSLog("[LinphoneManager] SKIPPING re-registration - \(callsCount) active call(s)")
            return
        }

        NSLog("[LinphoneManager] Registering all lines from Keychain...")
        if let override = serverOverride {
            NSLog("[LinphoneManager] Server override: \(override)")
        }

        // CRITICAL: Configure push on Core BEFORE creating accounts
        // This ensures PRID is included in REGISTER Contact header
        configurePushNotifications(on: core)

        // Get credentials from Keychain (same as Android: secureStorage.getCredentials())
        let credentialsJson = KeychainManager.shared.getCredentials()
        guard !credentialsJson.isEmpty,
              let data = credentialsJson.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            NSLog("[LinphoneManager] No credentials found in Keychain")
            return
        }

        // Parse phones array (same format as Android)
        guard let phonesArray = json["phones"] as? [[String: Any]], !phonesArray.isEmpty else {
            NSLog("[LinphoneManager] No phones found in credentials")
            return
        }

        // Load lineDigits, lineNumber, lineName from first phone (same as Android)
        if let firstPhone = phonesArray.first {
            if let digits = firstPhone["lineDigits"] as? Int, digits > 0 {
                lineDigits = digits
                NSLog("[LinphoneManager] Loaded lineDigits from phone config: \(lineDigits)")
            }
            if let lineNum = firstPhone["lineNumber"] as? String, !lineNum.isEmpty {
                currentLineNumber = lineNum
                if let lineName = firstPhone["lineName"] as? String, !lineName.isEmpty {
                    currentLineName = lineName
                } else {
                    currentLineName = "Linea \(lineNum)"
                }
                NSLog("[LinphoneManager] Loaded line info: \(currentLineName) (\(currentLineNumber))")
            }
        }

        NSLog("[LinphoneManager] Found \(phonesArray.count) phone(s) to register")

        // Always clear existing accounts before registering (same as Android)
        // This ensures we don't have duplicates when serverOverride is used
        let existingAccounts = core.accountList
        if !existingAccounts.isEmpty {
            NSLog("[LinphoneManager] Clearing \(existingAccounts.count) existing account(s)...")
            for account in existingAccounts {
                let identity = account.params?.identityAddress?.asStringUriOnly() ?? "unknown"
                NSLog("[LinphoneManager] Removing: \(identity)")
                core.removeAccount(account: account)
            }
            core.clearAllAuthInfo()
            NSLog("[LinphoneManager] All accounts cleared")
        }

        // Register each phone (following Android logic)
        for phone in phonesArray {
            guard let username = phone["username"] as? String, !username.isEmpty,
                  let password = phone["password"] as? String, !password.isEmpty else {
                NSLog("[LinphoneManager] Skipping phone with missing credentials")
                continue
            }

            let domain = (phone["domain"] as? String) ?? "centralinoincloud.it"
            let transport = (phone["transport"] as? String) ?? "tcp"
            let sipPort = (phone["sipPort"] as? String) ?? "5060"
            let sipServer = (phone["sipServer"] as? String) ?? domain
            // Parse registerExpires - can be Int or NSNumber from JSON
            var registerExpires = 3600
            if let expiresInt = phone["registerExpires"] as? Int {
                registerExpires = expiresInt
            } else if let expiresNumber = phone["registerExpires"] as? NSNumber {
                registerExpires = expiresNumber.intValue
            }
            NSLog("[LinphoneManager] Parsed registerExpires: \(registerExpires) from \(String(describing: phone["registerExpires"]))")

            // Build server address (following Android format)
            let server = serverOverride ?? sipServer
            let serverUri = "sip:\(server):\(sipPort);transport=\(transport)"

            NSLog("[LinphoneManager] Registering \(username)@\(domain) via \(serverUri)")

            do {
                // Create auth info
                let authInfo = try Factory.Instance.createAuthInfo(
                    username: username,
                    userid: nil,
                    passwd: password,
                    ha1: nil,
                    realm: nil,
                    domain: domain
                )
                core.addAuthInfo(info: authInfo)

                // Create account params
                let params = try core.createAccountParams()

                // Set identity
                let identity = "sip:\(username)@\(domain)"
                let identityAddress = try Factory.Instance.createAddress(addr: identity)
                try params.setIdentityaddress(newValue: identityAddress)

                // Set server address
                let serverAddress = try Factory.Instance.createAddress(addr: serverUri)
                try params.setServeraddress(newValue: serverAddress)

                // Enable registration
                params.registerEnabled = true
                params.expires = registerExpires
                NSLog("[LinphoneManager] Registration expires: \(registerExpires)s")

                // Enable push notifications if token available
                // Since we use our own PushKitManager (core.pushNotificationEnabled = false),
                // we manually add pn-prid to Contact URI parameters
                if let token = voipPushToken, !token.isEmpty {
                    // Build pn-* parameters for Contact URI
                    // Format: pn-prid=<token>:voip;pn-param=<bundleId>.voip;pn-provider=apns
                    let bundleId = Bundle.main.bundleIdentifier ?? "it.duemilanet.visx"
                    let pnParams = "pn-prid=\(token):voip;pn-param=\(bundleId).voip;pn-provider=apns"
                    params.contactUriParameters = pnParams
                    NSLog("[LinphoneManager] Contact URI params set: pn-prid=\(token.prefix(20))..., bundleId=\(bundleId)")

                    // Also set pushNotificationAllowed for any other push-related logic
                    params.pushNotificationAllowed = true
                    params.remotePushNotificationAllowed = true
                    NSLog("[LinphoneManager] Push enabled for new account: \(username)")
                }

                // Create and add account
                let account = try core.createAccount(params: params)
                try core.addAccount(account: account)

                // Set first account as default
                if core.defaultAccount == nil {
                    core.defaultAccount = account
                }

                NSLog("[LinphoneManager] Account added: \(username)@\(domain)")

            } catch {
                NSLog("[LinphoneManager] Registration failed for \(username): \(error)")
            }
        }

        NSLog("[LinphoneManager] Registration complete, \(core.accountList.count) account(s) added")
    }

    // MARK: - Push Notification Configuration

    /// Set VoIP push token and configure on Core
    func setVoIPPushToken(_ token: String) {
        voipPushToken = token
        NSLog("[LinphoneManager] VoIP push token set: \(token.prefix(20))...")

        guard let core = core else {
            NSLog("[LinphoneManager] Core not initialized, will configure push later")
            return
        }

        configurePushNotifications(on: core)
    }

    /// Configure push notifications on existing accounts using contactUriParameters
    /// Since we disable core.pushNotificationEnabled, we manually add pn-* params to Contact URI
    /// Note: PRID is sent in every REGISTER, no need to detect token changes
    private func configurePushNotifications(on core: Core) {
        guard let token = voipPushToken, !token.isEmpty else {
            NSLog("[LinphoneManager] No VoIP push token available")
            return
        }

        let bundleId = Bundle.main.bundleIdentifier ?? "it.duemilanet.visx"
        let pnParams = "pn-prid=\(token):voip;pn-param=\(bundleId).voip;pn-provider=apns"

        // Update existing accounts to add push parameters to Contact URI
        for account in core.accountList {
            if let params = account.params?.clone() {
                params.contactUriParameters = pnParams
                params.pushNotificationAllowed = true
                params.remotePushNotificationAllowed = true
                account.params = params
                NSLog("[LinphoneManager] Push params set for account: \(account.params?.identityAddress?.asString() ?? "unknown")")
            }
        }

        NSLog("[LinphoneManager] Push configured on \(core.accountList.count) account(s), pn-prid=\(token.prefix(20))...")
    }

    /// Called by PushKitManager when a push is received
    /// This ensures Linphone registers to receive the INVITE
    func processPushNotification(callId: String?) {
        guard let core = core else {
            NSLog("[LinphoneManager] processPushNotification: Core not initialized")
            return
        }
        NSLog("[LinphoneManager] Processing push notification, callId: \(callId ?? "nil")")
        core.processPushNotification(callId: callId)
    }

    /// Unregister all accounts
    func unregisterAll() {
        guard let core = core else { return }

        // SMART_REGISTRATION: Don't unregister if there are active calls (like Android)
        if !core.calls.isEmpty {
            NSLog("[LinphoneManager] [SMART_REG] \(core.calls.count) active call(s), NOT unregistering")
            return
        }

        for account in core.accountList {
            let params = account.params?.clone()
            params?.registerEnabled = false
            account.params = params
        }

        // Force immediate processing to send REGISTER Expires=0
        core.iterate()

        registeredAccountsCount = 0
        NSLog("[LinphoneManager] All accounts unregistered (REGISTER Expires=0 sent to server)")
    }

    /// Re-register all accounts (enable registration on existing accounts)
    func registerAll() {
        guard let core = core else { return }

        for account in core.accountList {
            if let params = account.params?.clone() {
                if !params.registerEnabled {
                    params.registerEnabled = true
                    account.params = params
                    NSLog("[LinphoneManager] [SMART_REG] Re-enabled registration for \(account.params?.identityAddress?.asString() ?? "unknown")")
                }
            }
        }
    }

    // MARK: - SMART_REGISTRATION App Lifecycle (like Android)

    /// Called when app enters background (like Android onWebViewPaused + onScreenOff)
    func onAppDidEnterBackground() {
        NSLog("[LinphoneManager] [SMART_REG] App entered background")
        isAppInForeground = false

        // If no active calls, unregister to receive push notifications (like Android onScreenOff)
        guard let core = core else { return }

        if core.calls.isEmpty {
            NSLog("[LinphoneManager] [SMART_REG] No active calls, unregistering...")
            unregisterAll()
        } else {
            NSLog("[LinphoneManager] [SMART_REG] Active call in progress, staying registered")
        }
    }

    /// Called when app enters foreground (like Android onScreenOn)
    func onAppWillEnterForeground() {
        NSLog("[LinphoneManager] [SMART_REG] App will enter foreground")
        isAppInForeground = true

        // Reset push flag when user brings app to foreground (like Android)
        if isPushInitiatedCall {
            NSLog("[LinphoneManager] [SMART_REG] User brought app to foreground - resetting push flag")
            isPushInitiatedCall = false
        }

        // FIX: Ensure callWindow is on the foreground active scene
        // When user answers from CallKit in background, the window may be created
        // with a background scene. Moving to foreground requires updating the scene.
        if let window = callWindow {
            if let activeScene = UIApplication.shared.connectedScenes
                .compactMap({ $0 as? UIWindowScene })
                .first(where: { $0.activationState == .foregroundActive }) {
                if window.windowScene != activeScene {
                    NSLog("[LinphoneManager] [FOREGROUND] Updating callWindow to active scene")
                    window.windowScene = activeScene
                    window.makeKeyAndVisible()
                }
            }
        }

        // Re-register when app comes to foreground (like Android onScreenOn)
        NSLog("[LinphoneManager] [SMART_REG] Registering...")
        registerAll()
    }

    /// Update callWindow to use the active foreground scene
    /// Called when app becomes active (handles both resume and cold start from push)
    func updateCallWindowScene() {
        guard let window = callWindow else {
            return
        }

        if let activeScene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }) {
            if window.windowScene != activeScene {
                NSLog("[LinphoneManager] [CALL_WINDOW] Updating callWindow to foregroundActive scene")
                window.windowScene = activeScene
                window.makeKeyAndVisible()
            }
        }
    }

    /// Mark the current/next incoming call as push-initiated (like Android)
    func markNextCallAsPushInitiated() {
        NSLog("[LinphoneManager] [SMART_REG] Next call marked as push-initiated")
        isPushInitiatedCall = true
    }

    /// Called when app is about to terminate (swipe up to close)
    func onAppWillTerminate() {
        NSLog("[LinphoneManager] [SMART_REG] App will terminate")

        // Request background time to send REGISTER Expires=0
        var backgroundTask: UIBackgroundTaskIdentifier = .invalid
        backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "UnregisterOnTerminate") {
            // Cleanup if time expires
            NSLog("[LinphoneManager] [SMART_REG] Background task expired")
            UIApplication.shared.endBackgroundTask(backgroundTask)
            backgroundTask = .invalid
        }

        NSLog("[LinphoneManager] [SMART_REG] Background task started, remaining time: \(UIApplication.shared.backgroundTimeRemaining)s")

        // Force unregister immediately - don't check for active calls
        // App is being killed, need to send REGISTER Expires=0 ASAP
        guard let core = core else {
            UIApplication.shared.endBackgroundTask(backgroundTask)
            return
        }

        for account in core.accountList {
            let params = account.params?.clone()
            params?.registerEnabled = false
            account.params = params
        }

        // Force immediate processing to send REGISTER Expires=0
        core.iterate()

        registeredAccountsCount = 0
        NSLog("[LinphoneManager] [SMART_REG] All accounts unregistered on terminate")

        // Give Linphone time to send REGISTER Expires=0
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
            NSLog("[LinphoneManager] [SMART_REG] Ending background task")
            UIApplication.shared.endBackgroundTask(backgroundTask)
        }
    }

    /// Called when a call ends - check if should unregister (like Android)
    func onCallEnded() {
        guard let core = core else { return }

        // If this was a push-initiated call and no more calls, unregister immediately (like Android)
        if isPushInitiatedCall && core.calls.isEmpty {
            NSLog("[LinphoneManager] [SMART_REG] Push call ended, no more calls - unregistering to receive push")
            isPushInitiatedCall = false
            unregisterAll()
        } else if core.calls.isEmpty {
            NSLog("[LinphoneManager] [SMART_REG] Call ended, staying registered (deregister on background)")
        }
    }

    /// Broadcast registration state for all accounts
    func broadcastAllRegistrationStates() {
        guard let core = core else {
            NSLog("[LinphoneManager] broadcastAllRegistrationStates: Core not initialized")
            return
        }

        NSLog("[LinphoneManager] Broadcasting registration states for \(core.accountList.count) account(s)")

        for account in core.accountList {
            let state = account.state
            let stateString: String
            switch state {
            case .None: stateString = "None"
            case .Progress: stateString = "Progress"
            case .Ok: stateString = "Ok"
            case .Cleared: stateString = "Cleared"
            case .Failed: stateString = "Failed"
            case .Refreshing: stateString = "Refreshing"
            }

            let identity = account.params?.identityAddress?.asString() ?? ""
            NSLog("[LinphoneManager] Broadcasting state \(stateString) for \(identity)")

            delegate?.linphoneManager(
                self,
                didChangeRegistrationState: stateString,
                forLine: identity,
                message: ""
            )
        }
    }

    /// Shutdown core
    func shutdown() {
        if let core = core {
            core.stop()
        }
        core = nil
        isInitialized = false

        NSLog("[LinphoneManager] Shutdown complete")
    }

    // MARK: - Call Handling

    /// Check if any account is registered
    /// - Returns: true if at least one account has state .Ok
    func hasRegisteredAccount() -> Bool {
        guard let core = core else {
            NSLog("[LinphoneManager] hasRegisteredAccount: Core not initialized")
            return false
        }

        let hasRegistered = core.accountList.contains { $0.state == .Ok }
        NSLog("[LinphoneManager] hasRegisteredAccount: \(hasRegistered) (accounts: \(core.accountList.count))")
        return hasRegistered
    }

    /// Make outgoing call using specific line
    /// - Parameters:
    ///   - number: Number to call
    ///   - lineUsername: SIP line username (e.g. "tenant-phoneId-lineNumber") to select account
    ///   - displayName: Display name for callee
    ///   - withVideo: Enable video call
    func makeCall(number: String, lineUsername: String? = nil, displayName: String? = nil, withVideo: Bool = false) -> Bool {
        guard let core = core else { return false }

        // Find the account matching lineUsername (same as Android)
        var accountToUse: Account? = nil
        if let lineUsername = lineUsername {
            accountToUse = core.accountList.first { account in
                let accountUsername = account.params?.identityAddress?.username
                NSLog("[LinphoneManager] [makeCall] Checking account: \(accountUsername ?? "nil") vs \(lineUsername)")
                return accountUsername == lineUsername
            }

            if accountToUse == nil {
                NSLog("[LinphoneManager] [makeCall] No account found for lineUsername: \(lineUsername)")
                NSLog("[LinphoneManager] Available accounts: \(core.accountList.compactMap { $0.params?.identityAddress?.username })")

                // Fallback: use first registered account
                accountToUse = core.accountList.first { $0.state == .Ok }
                if let fallback = accountToUse {
                    NSLog("[LinphoneManager] [makeCall] Using fallback account: \(fallback.params?.identityAddress?.username ?? "nil")")
                }
            }
        } else {
            // No lineUsername provided, use default account
            accountToUse = core.defaultAccount
            NSLog("[LinphoneManager] [makeCall] No lineUsername provided, using defaultAccount")
        }

        guard let account = accountToUse else {
            NSLog("[LinphoneManager] [makeCall] No account available to make call")
            return false
        }

        NSLog("[LinphoneManager] [makeCall] Using account: \(account.params?.identityAddress?.asStringUriOnly() ?? "nil")")

        // LINEDIGITS: Apply prefix "0" logic for external numbers (same as Android)
        var processedNumber = number
        if number.count > lineDigits &&
           !number.hasPrefix("*") &&
           !number.hasPrefix("+") &&
           !number.contains("@") {
            processedNumber = "0\(number)"
            NSLog("[LinphoneManager] [makeCall] Adding '0' prefix (number length \(number.count) > lineDigits \(lineDigits))")
        }
        NSLog("[LinphoneManager] [makeCall] Processed number: \(processedNumber) (original: \(number))")

        // PRESERVE_ORIGINAL_NUMBER: Always save original number for call history
        // The SIP server may return a different/normalized number in the response
        pendingOriginalNumber = number
        pendingDisplayName = displayName
        NSLog("[LinphoneManager] [makeCall] Saved pending original number: \(number), displayName: \(displayName ?? "nil")")

        // NOTE: core.configureAudioSession() was removed - it was causing SIGABRT crashes
        // CallKit manages the audio session
        NSLog("[LinphoneManager] makeCall: Starting outgoing call")

        do {
            let params = try core.createCallParams(call: nil)
            params.videoEnabled = withVideo

            // Set front camera as default for video calls (same as Android)
            if withVideo {
                setFrontCameraAsDefault()
            }

            // SRTP_ENCRYPTION: Enable SRTP for outgoing calls (same as Android)
            // This is required by many SIP servers for security
            params.mediaEncryption = .SRTP

            // SET ACCOUNT: Use the selected account for this call (same as Android callParams.account = accountToUse)
            params.account = account
            NSLog("[LinphoneManager] [makeCall] SRTP enabled, account set to: \(account.params?.identityAddress?.username ?? "nil")")

            guard let call = core.inviteWithParams(url: processedNumber, params: params) else {
                NSLog("[LinphoneManager] Failed to create call to: \(processedNumber)")
                return false
            }

            // Report to CallKit
            let callId = call.callLog?.callId ?? UUID().uuidString
            CallKitManager.shared.reportOutgoingCall(
                sipCallId: callId,
                remoteAddress: number,  // Use original number (without "0" prefix) for call history
                displayName: displayName ?? number,
                hasVideo: withVideo
            )

            // Track original callId for this call (used for CallKit updateCallId in Connected)
            // This is critical because SIP server may change callId during call setup
            let callHash = getCallHash(call)
            originalCallIds[callHash] = callId
            NSLog("[LinphoneManager] [CALLID_TRACK] makeCall: Saved original callId for call \(callHash): \(callId)")

            // Show call UI (same as Android):
            // - remoteName (top): original number or display name
            // - remoteAddress (bottom): processed number with "0" prefix
            // - isExternalCall: true for external/PSTN calls (no video support)
            //   External if: length > lineDigits, OR starts with "+", OR starts with "*67#"
            //   Exception: "**" prefix = internal service call (never external)
            let isServiceCall = number.hasPrefix("**")
            let isExternalCall = !isServiceCall && (number.count > lineDigits || number.hasPrefix("+") || number.hasPrefix("*67#"))
            showCallUI(
                callId: callId,
                remoteAddress: processedNumber,  // Processed number shown below
                remoteName: displayName ?? number,  // Original number shown above (as "name")
                isIncoming: false,
                isVideo: withVideo,
                isExternalCall: isExternalCall
            )

            hasActiveCall = true
            NSLog("[LinphoneManager] Call started: \(callId)")
            return true

        } catch {
            NSLog("[LinphoneManager] makeCall failed: \(error)")
            return false
        }
    }

    /// Accept incoming call (same as Android - acceptWithParams for video)
    func acceptCall(callId: String? = nil) {
        NSLog("[LinphoneManager] acceptCall called with callId: \(callId ?? "nil")")

        guard let core = core else {
            NSLog("[LinphoneManager] acceptCall: ERROR - core is nil!")
            return
        }

        let call: Call?
        if let callId = callId {
            call = findCall(byId: callId)
            if call == nil {
                NSLog("[LinphoneManager] acceptCall: ERROR - call NOT FOUND for id: \(callId)")
                let availableCalls = core.calls.map { $0.callLog?.callId ?? "unknown" }
                NSLog("[LinphoneManager] acceptCall: Available calls (\(core.callsNb)): \(availableCalls)")
            }
        } else {
            call = core.currentCall
        }

        guard let call = call else {
            NSLog("[LinphoneManager] acceptCall: ERROR - no call to accept!")
            return
        }

        let hasVideo = call.remoteParams?.videoEnabled ?? false
        NSLog("[LinphoneManager] acceptCall: FOUND call, hasVideo=\(hasVideo)")

        do {
            if hasVideo {
                // Video call - accept with video params (same as Android)
                NSLog("[LinphoneManager] acceptCall: Creating CallParams for video...")

                // Enable video display on core before accepting video call
                core.videoDisplayEnabled = true
                core.videoCaptureEnabled = true
                NSLog("[LinphoneManager] acceptCall: Video display/capture enabled on core")

                // Set front camera as default (same as Android)
                setFrontCameraAsDefault()

                let params = try core.createCallParams(call: call)
                NSLog("[LinphoneManager] acceptCall: CallParams created, setting video params...")
                params.videoEnabled = true
                params.videoDirection = .RecvOnly
                NSLog("[LinphoneManager] acceptCall: Calling acceptWithParams...")
                try call.acceptWithParams(params: params)
                NSLog("[LinphoneManager] acceptCall: SUCCESS - Call accepted with video (RecvOnly)")
            } else {
                // Audio-only call
                NSLog("[LinphoneManager] acceptCall: Calling accept() for audio-only...")
                try call.accept()
                NSLog("[LinphoneManager] acceptCall: SUCCESS - Call accepted (audio-only)")
            }
        } catch let error as NSError {
            NSLog("[LinphoneManager] acceptCall EXCEPTION: \(error.localizedDescription), domain: \(error.domain), code: \(error.code)")
        } catch {
            NSLog("[LinphoneManager] acceptCall FAILED: \(error)")
        }
    }

    /// Decline incoming call
    func declineCall(callId: String? = nil) {
        guard let core = core else { return }

        let call: Call?
        if let callId = callId {
            call = findCall(byId: callId)
        } else {
            call = core.currentCall
        }

        guard let call = call else { return }

        do {
            try call.decline(reason: .Declined)
            NSLog("[LinphoneManager] Call declined")
        } catch {
            NSLog("[LinphoneManager] declineCall failed: \(error)")
        }
    }

    /// End call - automatically chooses between decline (if not answered) and terminate (if active)
    /// Use this from CallKit and native UI to properly end calls in any state
    func endCall(callId: String? = nil) {
        guard let core = core else { return }

        let call: Call?
        if let callId = callId {
            call = findCall(byId: callId)
        } else {
            call = core.currentCall
        }

        guard let call = call else {
            NSLog("[LinphoneManager] endCall: No call found")
            return
        }

        let state = call.state
        NSLog("[LinphoneManager] endCall: state=\(state)")

        // If call is not yet active (incoming ringing or early), use decline
        // Otherwise use terminate to send BYE
        if state == .IncomingReceived || state == .IncomingEarlyMedia {
            declineCall(callId: callId)
        } else {
            terminateCall(callId: callId)
        }
    }

    /// Terminate call (or all calls if in conference - matching Android behavior)
    /// This is called from UI when user presses hangup
    func terminateCall(callId: String? = nil) {
        guard let core = core else { return }

        // Check if there's an active conference (matching Android terminateCall)
        // Only terminate all when called without specific callId (user hangup from UI)
        if callId == nil {
            let hasConference = core.calls.contains { $0.conference != nil }
            if hasConference {
                // Terminate all calls in conference (like Android)
                NSLog("[LinphoneManager] Terminating conference - ending all calls")
                do {
                    try core.terminateAllCalls()
                    NSLog("[LinphoneManager] All calls terminated")
                } catch {
                    NSLog("[LinphoneManager] terminateAllCalls failed: \(error)")
                }
                return
            }
        }

        // Terminate specific call (or current call if no callId)
        let call: Call?
        if let callId = callId {
            call = findCall(byId: callId)
        } else {
            call = core.currentCall
        }

        guard let call = call else { return }

        // Log if call is in conference
        if call.conference != nil {
            NSLog("[LinphoneManager] Terminating single call from conference")
        }

        do {
            try call.terminate()
            NSLog("[LinphoneManager] Call terminated: \(callId ?? "current")")
        } catch {
            NSLog("[LinphoneManager] terminateCall failed: \(error)")
        }
    }

    /// Terminate all active calls (used when ending conference)
    func terminateAllCalls() {
        guard let core = core else { return }
        NSLog("[LinphoneManager] terminateAllCalls called - ending all \(core.callsNb) calls")
        do {
            try core.terminateAllCalls()
            NSLog("[LinphoneManager] All calls terminated successfully")
        } catch {
            NSLog("[LinphoneManager] terminateAllCalls failed: \(error)")
        }
    }

    /// Pause call by ID
    func pauseCallById(callId: String? = nil) {
        guard let core = core else { return }

        let call: Call?
        if let callId = callId {
            call = findCall(byId: callId)
        } else {
            call = core.currentCall
        }

        guard let call = call else { return }

        // Check if call is already paused or pausing - avoid double pause
        let state = call.state
        guard state != .Paused && state != .Pausing && state != .PausedByRemote else {
            NSLog("[LinphoneManager] pauseCallById: Call already paused (state=\(state)), skipping")
            return
        }

        do {
            try call.pause()
            NSLog("[LinphoneManager] Call paused")
        } catch {
            NSLog("[LinphoneManager] pauseCallById failed: \(error)")
        }
    }

    /// Resume call by ID
    func resumeCallById(callId: String? = nil) {
        guard let core = core else { return }

        let call: Call?
        if let callId = callId {
            call = findCall(byId: callId)
        } else {
            call = core.currentCall
        }

        guard let call = call else { return }

        // Check if call is in a state where resume makes sense
        // Only resume if call is Paused - not if already Resuming, StreamsRunning, etc.
        let state = call.state
        guard state == .Paused || state == .PausedByRemote else {
            NSLog("[LinphoneManager] resumeCallById: Call not paused (state=\(state)), skipping resume")
            return
        }

        do {
            try call.resume()
            NSLog("[LinphoneManager] Resumed call: \(call.callLog?.callId ?? "unknown")")
        } catch {
            NSLog("[LinphoneManager] Failed to resume call: \(error)")
        }
    }

    /// Send DTMF
    func sendDtmf(_ digit: String) {
        guard let core = core,
              let call = core.currentCall,
              let char = digit.first,
              let ascii = char.asciiValue else { return }

        do {
            try call.sendDtmf(dtmf: CChar(ascii))
            NSLog("[LinphoneManager] DTMF sent: \(digit)")
        } catch {
            NSLog("[LinphoneManager] sendDtmf failed: \(error)")
        }
    }

    /// Send DTMF string (multiple digits with delay)
    /// Used for recording toggle (*0)
    func sendDtmfString(_ digits: String, silent: Bool = false) {
        guard let core = core,
              let call = core.currentCall else {
            NSLog("[LinphoneManager] sendDtmfString: No active call")
            return
        }

        NSLog("[LinphoneManager] sendDtmfString: Sending \(digits) (silent=\(silent))")

        // Send each digit with delay (same as Android: 150ms)
        DispatchQueue.global(qos: .userInitiated).async {
            for (index, char) in digits.enumerated() {
                guard let ascii = char.asciiValue else { continue }

                do {
                    try call.sendDtmf(dtmf: CChar(ascii))
                    if !silent {
                        core.playDtmf(dtmf: CChar(ascii), durationMs: 100)
                    }
                    NSLog("[LinphoneManager] DTMF sent: \(char)")
                } catch {
                    NSLog("[LinphoneManager] sendDtmfString failed at char \(char): \(error)")
                }

                // Wait 150ms between digits (except after last)
                if index < digits.count - 1 {
                    Thread.sleep(forTimeInterval: 0.15)
                }
            }
        }
    }

    /// Transfer call (blind transfer)
    func transferCall(to number: String, callId: String? = nil) {
        guard let core = core else {
            NSLog("[LinphoneManager] transferCall: Core not initialized")
            return
        }

        let call: Call?
        if let callId = callId {
            call = findCall(byId: callId)
        } else {
            call = core.currentCall
        }

        guard let call = call else {
            NSLog("[LinphoneManager] transferCall: No call found")
            return
        }

        NSLog("[LinphoneManager] transferCall: Initiating blind transfer to: \(number)")

        // Apply lineDigits prefix logic (same as makeCall and Android)
        var processedNumber = number
        if number.count > lineDigits &&
           !number.hasPrefix("*") &&
           !number.hasPrefix("+") &&
           !number.contains("@") {
            processedNumber = "0\(number)"
            NSLog("[LinphoneManager] transferCall: Adding '0' prefix (number length \(number.count) > lineDigits \(lineDigits))")
        }
        NSLog("[LinphoneManager] transferCall: Processed number: \(processedNumber)")

        // Build full SIP address (same as Android)
        let fullAddress: String
        if processedNumber.contains("@") {
            fullAddress = processedNumber.hasPrefix("sip:") ? processedNumber : "sip:\(processedNumber)"
        } else {
            // Get domain from current account
            let domain = core.defaultAccount?.params?.identityAddress?.domain ?? "centralinoincloud.it"
            fullAddress = "sip:\(processedNumber)@\(domain)"
        }
        NSLog("[LinphoneManager] transferCall: Full transfer address: \(fullAddress)")

        do {
            // Create Address object and use transferTo (not the deprecated transfer method)
            let targetAddress = try core.createAddress(address: fullAddress)
            try call.transferTo(referTo: targetAddress)
            NSLog("[LinphoneManager] transferCall: Blind transfer initiated successfully")
        } catch {
            NSLog("[LinphoneManager] transferCall failed: \(error)")
        }
    }

    // MARK: - Recording Mode

    /// Get recording mode for the current call's line
    /// Returns: "disabled" | "auto" | "on_demand"
    func getCurrentCallRecordingMode() -> String {
        // Get username from current call's account (not defaultAccount!)
        // This ensures we get the recordingMode for the actual line being used
        let callUsername = core?.currentCall?.params?.account?.params?.identityAddress?.username
            ?? core?.defaultAccount?.params?.identityAddress?.username

        NSLog("[LinphoneManager] getCurrentCallRecordingMode: Looking for username=\(callUsername ?? "nil")")

        // Read credentials from KeychainManager
        let credentialsJson = KeychainManager.shared.getCredentials()
        guard !credentialsJson.isEmpty,
              let credentialsData = credentialsJson.data(using: .utf8),
              let credentials = try? JSONSerialization.jsonObject(with: credentialsData) as? [String: Any],
              let phones = credentials["phones"] as? [[String: Any]] else {
            NSLog("[LinphoneManager] getCurrentCallRecordingMode: No credentials, returning on_demand")
            return "on_demand"
        }

        // Find matching phone by username
        for phone in phones {
            let phoneUsername = phone["username"] as? String ?? ""
            let recordingMode = phone["recordingMode"] as? String ?? "on_demand"

            if let callUsername = callUsername, phoneUsername == callUsername {
                NSLog("[LinphoneManager] getCurrentCallRecordingMode: Found \(callUsername) -> \(recordingMode)")
                return recordingMode
            }
        }

        // If no match, use first phone's recordingMode
        if let firstPhone = phones.first {
            let recordingMode = firstPhone["recordingMode"] as? String ?? "on_demand"
            NSLog("[LinphoneManager] getCurrentCallRecordingMode: Using first phone -> \(recordingMode)")
            return recordingMode
        }

        NSLog("[LinphoneManager] getCurrentCallRecordingMode: No phones found, returning on_demand")
        return "on_demand"
    }

    /// Get the line username of the current active call
    /// Returns the account username (e.g. "tenant-phoneId-lineNumber") of the current call
    func getCurrentCallLineUsername() -> String? {
        // Try to get from current call first
        if let lineUsername = core?.currentCall?.params?.account?.params?.identityAddress?.username {
            NSLog("[LinphoneManager] getCurrentCallLineUsername: from currentCall = \(lineUsername)")
            return lineUsername
        }

        // If no current call, check all active calls
        if let calls = core?.calls {
            for call in calls {
                let state = call.state
                if state != .End && state != .Released && state != .Error {
                    if let lineUsername = call.params?.account?.params?.identityAddress?.username {
                        NSLog("[LinphoneManager] getCurrentCallLineUsername: from active call = \(lineUsername)")
                        return lineUsername
                    }
                }
            }
        }

        NSLog("[LinphoneManager] getCurrentCallLineUsername: no active call found")
        return nil
    }

    // MARK: - Multi-Call Support

    /// Data class for call info (matches Android's CallInfo)
    struct CallInfo {
        let callId: String
        let displayName: String
        let number: String
        let state: String
        let isActive: Bool
        let isInConference: Bool
        let avatarUrl: String?
    }

    /// Data class for held calls (matches Android's HeldCallInfo)
    struct HeldCallInfo {
        let callId: String
        let displayName: String
        let number: String
        let duration: Int
    }

    /// Get all active calls
    func getAllCalls() -> [CallInfo] {
        guard let core = core else { return [] }

        var callInfos: [CallInfo] = []

        for call in core.calls {
            let callId = call.callLog?.callId ?? ""
            let remoteAddress = call.remoteAddress
            let number = remoteAddress?.username ?? ""

            // Get displayName from activeCallsForHistory (where P-Asserted-Identity updates are stored)
            var displayName: String
            if let callInfo = activeCallsForHistory[callId], !callInfo.displayName.isEmpty {
                displayName = callInfo.displayName
            } else {
                displayName = remoteAddress?.displayName ?? remoteAddress?.username ?? ""
            }
            let isActive = call.state == .StreamsRunning || call.state == .Connected
            let isInConference = call.conference != nil

            let stateString: String
            switch call.state {
            case .StreamsRunning, .Connected:
                stateString = strings.get(.active)
            case .Paused, .Pausing:
                stateString = strings.get(.paused)
            case .OutgoingRinging:
                stateString = strings.get(.ringing)
            case .IncomingReceived:
                stateString = strings.get(.incomingCall)
            default:
                stateString = "Unknown"
            }

            callInfos.append(CallInfo(
                callId: callId,
                displayName: displayName.isEmpty ? number : displayName,
                number: number,
                state: stateString,
                isActive: isActive,
                isInConference: isInConference,
                avatarUrl: nil
            ))
        }

        return callInfos
    }

    /// Get calls on hold
    func getHeldCalls() -> [HeldCallInfo] {
        guard let core = core else { return [] }

        var heldCalls: [HeldCallInfo] = []

        for call in core.calls {
            if call.state == .Paused || call.state == .Pausing {
                let callId = call.callLog?.callId ?? ""
                let remoteAddress = call.remoteAddress
                let displayName = remoteAddress?.displayName ?? remoteAddress?.username ?? ""
                let number = remoteAddress?.username ?? ""
                let duration = Int(call.duration)

                heldCalls.append(HeldCallInfo(
                    callId: callId,
                    displayName: displayName.isEmpty ? number : displayName,
                    number: number,
                    duration: duration
                ))
            }
        }

        return heldCalls
    }

    /// Check if there's an active conference
    func hasActiveConference() -> Bool {
        guard let core = core else { return false }
        // Check if any call is in conference
        for call in core.calls {
            if call.conference != nil {
                return true
            }
        }
        return false
    }

    /// Start a conference with all calls
    func startConference() {
        guard let core = core else {
            NSLog("[LinphoneManager] startConference: Core not initialized")
            return
        }

        do {
            let conferenceParams = try core.createConferenceParams(conference: nil)
            conferenceParams.videoEnabled = false

            let conference = try core.createConferenceWithParams(params: conferenceParams)

            // Add all calls to conference and collect their IDs for CallKit grouping
            var participantCount = 0
            var conferenceCallIds: [String] = []

            for call in core.calls {
                do {
                    try conference.addParticipant(call: call)
                    participantCount += 1
                    if let callId = call.callLog?.callId {
                        conferenceCallIds.append(callId)
                    }
                    NSLog("[LinphoneManager] Added call to conference: \(call.remoteAddress?.username ?? "unknown")")
                } catch {
                    NSLog("[LinphoneManager] Failed to add call to conference: \(error)")
                }
            }

            NSLog("[LinphoneManager] Conference started with \(participantCount) participants")

            // Tell CallKit to group these calls
            // This prevents CallKit from treating them as separate calls that might conflict
            if conferenceCallIds.count >= 2 {
                CallKitManager.shared.groupCallsForConference(sipCallIds: conferenceCallIds)
            }
        } catch {
            NSLog("[LinphoneManager] Failed to create conference: \(error)")
        }
    }

    /// Switch to a specific call (put others on hold)
    /// Fire-and-forget pattern matching Android - returns immediately, operation runs async
    func switchToCall(callId: String) {
        guard core != nil else { return }
        guard let targetCall = findCall(byId: callId) else {
            NSLog("[LinphoneManager] switchToCall: Call not found: \(callId)")
            return
        }

        let targetState = targetCall.state
        NSLog("[LinphoneManager] switchToCall: target call state = \(targetState)")

        // If target is already active, nothing to do
        if targetState == .StreamsRunning || targetState == .Connected {
            NSLog("[LinphoneManager] switchToCall: Call is already active")
            return
        }

        // Resume target call only if it's paused
        // Linphone SDK automatically pauses other calls when you resume one (like Android)
        // Run async to avoid blocking UI (fire-and-forget pattern)
        if targetState == .Paused || targetState == .PausedByRemote {
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    try targetCall.resume()
                    NSLog("[LinphoneManager] switchToCall: Resumed call \(callId)")
                } catch {
                    NSLog("[LinphoneManager] switchToCall: Failed to resume call: \(error)")
                }
            }
        } else {
            NSLog("[LinphoneManager] switchToCall: Target call not paused (state=\(targetState)), skipping")
        }
    }

    /// Transfer call to another call (attended transfer)
    func transferCallToCall(fromCallId: String, toCallId: String) {
        guard let fromCall = findCall(byId: fromCallId),
              let toCall = findCall(byId: toCallId) else {
            NSLog("[LinphoneManager] transferCallToCall: Call not found")
            return
        }

        do {
            try fromCall.transferToAnother(dest: toCall)
            NSLog("[LinphoneManager] Attended transfer initiated from \(fromCallId) to \(toCallId)")
        } catch {
            NSLog("[LinphoneManager] Attended transfer failed: \(error)")
        }
    }

    /// Attended transfer to held call
    func attendedTransfer(toCallId: String) {
        guard let core = core,
              let currentCall = core.currentCall,
              let targetCall = findCall(byId: toCallId) else {
            NSLog("[LinphoneManager] attendedTransfer: Missing calls")
            return
        }

        do {
            try currentCall.transferToAnother(dest: targetCall)
            NSLog("[LinphoneManager] Attended transfer initiated to \(toCallId)")
        } catch {
            NSLog("[LinphoneManager] Attended transfer failed: \(error)")
        }
    }

    /// Get calls count
    func getCallsCount() -> Int {
        return core?.callsNb ?? 0
    }

    // MARK: - Video Control

    /// Video windows for displaying video streams
    private var remoteVideoView: UIView?
    private var localPreviewView: UIView?

    /// Video state tracking
    private(set) var currentIsReceivingVideo: Bool = false
    private(set) var currentIsSendingVideo: Bool = false

    /// Video state change callback
    var onVideoStateChanged: ((Bool, Bool) -> Void)?  // (isReceiving, isSending)

    /// Set video windows for displaying remote video and local preview
    func setVideoWindows(remoteView: UIView?, previewView: UIView?) {
        guard let core = core else { return }

        NSLog("[LinphoneManager] [VIDEO] Setting video windows - remote: \(remoteView != nil), preview: \(previewView != nil)")

        self.remoteVideoView = remoteView
        self.localPreviewView = previewView

        // Set native video window IDs - Linphone SDK requires UnsafeMutableRawPointer
        if let remote = remoteView {
            core.nativeVideoWindowId = UnsafeMutableRawPointer(Unmanaged.passUnretained(remote).toOpaque())
        } else {
            core.nativeVideoWindowId = nil
        }

        if let preview = previewView {
            core.nativePreviewWindowId = UnsafeMutableRawPointer(Unmanaged.passUnretained(preview).toOpaque())
        } else {
            core.nativePreviewWindowId = nil
        }

        NSLog("[LinphoneManager] [VIDEO] Video windows configured")
    }

    /// Check if remote party is sending video to us
    func isReceivingVideo() -> Bool {
        guard let call = core?.currentCall else { return false }
        return call.remoteParams?.videoEnabled ?? false
    }

    /// Check if we are sending video to remote party
    func isSendingVideo() -> Bool {
        guard let call = core?.currentCall else { return false }
        guard let currentParams = call.currentParams else { return false }

        let direction = currentParams.videoDirection
        return currentParams.videoEnabled &&
               (direction == .SendRecv || direction == .SendOnly)
    }

    /// Toggle sending video on/off (matching Android behavior)
    func toggleVideoSend() {
        guard let core = core,
              let call = core.currentCall else {
            NSLog("[LinphoneManager] [VIDEO] toggleVideoSend: No active call")
            return
        }

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }

            do {
                // Debug: Log available video devices
                let videoDevices = core.videoDevicesList
                NSLog("[LinphoneManager] [VIDEO] Available video devices: \(videoDevices)")
                NSLog("[LinphoneManager] [VIDEO] Current video device: \(core.videoDevice)")

                let currentlySending = self.isSendingVideo()
                let newSendingState = !currentlySending
                NSLog("[LinphoneManager] [VIDEO] Toggling video send: currently=\(currentlySending) -> \(newSendingState)")

                let params = try core.createCallParams(call: call)

                if currentlySending {
                    // Stop sending video - switch to RecvOnly if receiving, or disable
                    if self.isReceivingVideo() {
                        params.videoEnabled = true
                        params.videoDirection = .RecvOnly
                        NSLog("[LinphoneManager] [VIDEO] Switching to RecvOnly (still receiving)")
                    } else {
                        params.videoEnabled = false
                        NSLog("[LinphoneManager] [VIDEO] Disabling video completely")
                    }
                    core.videoPreviewEnabled = false
                } else {
                    // Start sending video - switch to SendRecv if receiving, or SendOnly
                    params.videoEnabled = true
                    params.videoDirection = self.isReceivingVideo() ? .SendRecv : .SendOnly
                    NSLog("[LinphoneManager] [VIDEO] Enabling video send: direction=\(params.videoDirection)")

                    // Set front camera as default
                    self.setFrontCameraAsDefault()
                    core.videoPreviewEnabled = true
                }

                NSLog("[LinphoneManager] [VIDEO] Calling update with params: videoEnabled=\(params.videoEnabled), direction=\(params.videoDirection)")
                try call.update(params: params)
                NSLog("[LinphoneManager] [VIDEO] Video send toggled successfully")

                // Broadcast state change after short delay (update is async)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                    self.broadcastVideoStateChanged()
                }

            } catch {
                NSLog("[LinphoneManager] [VIDEO] Failed to toggle video: \(error)")
            }
        }
    }

    /// Set front camera as default when starting video
    func setFrontCameraAsDefault() {
        guard let core = core else { return }

        let devices = core.videoDevicesList
        NSLog("[LinphoneManager] [VIDEO] Available cameras: \(devices)")
        NSLog("[LinphoneManager] [VIDEO] Current camera: \(core.videoDevice)")

        // On iOS, camera names are like "AV Capture: ...built-in_video:0" and "...built-in_video:1"
        // :0 = back camera, :1 = front camera
        // Look for device ending with :1 (front camera)
        if let frontCamera = devices.first(where: { $0.hasSuffix(":1") }) {
            if core.videoDevice != frontCamera {
                do {
                    try core.setVideodevice(newValue: frontCamera)
                    NSLog("[LinphoneManager] [VIDEO] Set front camera (:1): \(frontCamera)")
                } catch {
                    NSLog("[LinphoneManager] [VIDEO] Could not set front camera: \(error)")
                }
            }
            return
        }

        // Fallback: try pattern matching for front camera names
        let frontPatterns = ["front", "facetime", "truedepth"]
        if let frontCamera = devices.first(where: { device in
            let lowered = device.lowercased()
            return frontPatterns.contains(where: { lowered.contains($0) })
        }) {
            if core.videoDevice != frontCamera {
                do {
                    try core.setVideodevice(newValue: frontCamera)
                    NSLog("[LinphoneManager] [VIDEO] Set front camera (pattern): \(frontCamera)")
                } catch {
                    NSLog("[LinphoneManager] [VIDEO] Could not set front camera: \(error)")
                }
            }
        }
    }

    /// Update device rotation for video preview (call when device orientation changes)
    func setDeviceRotation(degrees: Int) {
        guard let core = core else { return }
        core.deviceRotation = degrees
        NSLog("[LinphoneManager] [VIDEO] Device rotation set to \(degrees) degrees")
    }

    /// Toggle video for current call (legacy method for compatibility)
    func toggleVideo(enabled: Bool) {
        guard let core = core,
              let call = core.currentCall else {
            NSLog("[LinphoneManager] toggleVideo: No active call")
            return
        }

        do {
            let params = try core.createCallParams(call: call)
            params.videoEnabled = enabled
            try call.update(params: params)
            NSLog("[LinphoneManager] Video \(enabled ? "enabled" : "disabled")")

            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                self?.broadcastVideoStateChanged()
            }
        } catch {
            NSLog("[LinphoneManager] toggleVideo failed: \(error)")
        }
    }

    /// Check if video is enabled for current call
    func isVideoEnabled() -> Bool {
        guard let call = core?.currentCall else { return false }
        return call.currentParams?.videoEnabled ?? false
    }

    /// Check if incoming call has video offer
    func isIncomingVideoCall(_ call: Call) -> Bool {
        let hasVideo = call.remoteParams?.videoEnabled ?? false
        NSLog("[LinphoneManager] [VIDEO] Incoming call has video: \(hasVideo)")
        return hasVideo
    }

    /// Create call params for accepting incoming video call with RecvOnly (receive but don't send)
    func createVideoReceiveOnlyParams(for call: Call) -> CallParams? {
        guard let core = core else { return nil }

        // Check if we have any video codecs enabled
        let enabledVideoCodecs = core.videoPayloadTypes.filter { $0.enabled() }
        if enabledVideoCodecs.isEmpty {
            return nil
        }

        do {
            let params = try core.createCallParams(call: call)
            params.videoEnabled = true
            params.videoDirection = .RecvOnly
            return params
        } catch {
            NSLog("[LinphoneManager] [VIDEO] Failed to create video params: \(error)")
            return nil
        }
    }

    /// Broadcast current video state to observers
    func broadcastVideoStateChanged() {
        NSLog("[LinphoneManager] [VIDEO] broadcastVideoStateChanged: START")

        let receiving = isReceivingVideo()
        NSLog("[LinphoneManager] [VIDEO] broadcastVideoStateChanged: receiving=\(receiving)")

        let sending = isSendingVideo()
        NSLog("[LinphoneManager] [VIDEO] broadcastVideoStateChanged: sending=\(sending)")

        // Update local state
        currentIsReceivingVideo = receiving
        currentIsSendingVideo = sending

        NSLog("[LinphoneManager] [VIDEO] Broadcasting state: receiving=\(receiving), sending=\(sending)")

        // Notify callback
        DispatchQueue.main.async { [weak self] in
            NSLog("[LinphoneManager] [VIDEO] Calling onVideoStateChanged callback...")
            self?.onVideoStateChanged?(receiving, sending)
            NSLog("[LinphoneManager] [VIDEO] onVideoStateChanged callback DONE")
        }
    }

    // MARK: - Audio Control

    /// Configure audio session before accepting/starting a call
    /// Must be called in CallKit's CXAnswerCallAction and CXStartCallAction handlers
    /// BEFORE accepting/starting the call
    func configureAudioSessionForCall() {
        guard let core = core else {
            NSLog("[LinphoneManager] configureAudioSessionForCall: Core not initialized")
            return
        }
        // Required by Linphone SDK for CallKit integration
        // Must be called before acceptWithParams/accept
        core.configureAudioSession()
        NSLog("[LinphoneManager] configureAudioSessionForCall: Audio session configured")
    }

    /// Called when CallKit activates audio session (from didActivate callback)
    func activateAudioSession() {
        guard let core = core else {
            NSLog("[LinphoneManager] activateAudioSession: Core not initialized")
            return
        }
        NSLog("[LinphoneManager] Audio session activated - enabling audio in Linphone")
        core.activateAudioSession(activated: true)
    }

    /// Called when CallKit deactivates audio session
    func deactivateAudioSession() {
        guard let core = core else {
            NSLog("[LinphoneManager] deactivateAudioSession: Core not initialized")
            return
        }
        NSLog("[LinphoneManager] Audio session deactivated - disabling audio in Linphone")
        core.activateAudioSession(activated: false)
    }

    /// Toggle speaker
    func toggleSpeaker(enabled: Bool) {
        guard let core = core else { return }

        // Log available audio devices for debugging
        let devices = core.audioDevices
        NSLog("[LinphoneManager] Available audio devices:")
        for device in devices {
            NSLog("[LinphoneManager]   - [\(device.deviceName)] (type: \(device.type))")
        }

        // Change Linphone audio device
        // NOTE: Only set Linphone device for Speaker and Earpiece types
        // Do NOT set Microphone as output device - it causes crashes
        // When switching to phone and Earpiece is not available (BT connected),
        // let AVAudioSession handle the routing via setPreferredInput
        if enabled {
            // Speaker requested
            if let speakerDevice = devices.first(where: { $0.type == .Speaker }) {
                core.outputAudioDevice = speakerDevice
                NSLog("[LinphoneManager] Set output device to: \(speakerDevice.deviceName)")
            }
        } else {
            // Earpiece/Phone requested - only set if Earpiece is available
            if let earpieceDevice = devices.first(where: { $0.type == .Earpiece }) {
                core.outputAudioDevice = earpieceDevice
                NSLog("[LinphoneManager] Set output device to: \(earpieceDevice.deviceName)")
            } else {
                // Earpiece not available (BT connected) - let AVAudioSession handle routing
                // Do NOT set Microphone as outputAudioDevice - it's not a valid output
                NSLog("[LinphoneManager] Earpiece not available, relying on AVAudioSession routing")
            }
        }

        // Also change AVAudioSession to sync with CallKit
        // NOTE: Do NOT change category during a call - it can cause AudioUnit to stall and crash
        // Only use setPreferredInput and overrideOutputAudioPort
        do {
            let audioSession = AVAudioSession.sharedInstance()

            if enabled {
                // Speaker mode
                try audioSession.setPreferredInput(nil)  // Clear any preferred input
                try audioSession.overrideOutputAudioPort(.speaker)
                NSLog("[LinphoneManager] Speaker enabled")
            } else {
                // Phone/Earpiece mode: use setPreferredInput to route to built-in
                try audioSession.overrideOutputAudioPort(.none)  // Clear speaker override first

                // Set preferred input to built-in mic - this forces audio to earpiece
                if let builtInMic = audioSession.availableInputs?.first(where: { $0.portType == .builtInMic }) {
                    try audioSession.setPreferredInput(builtInMic)
                    NSLog("[LinphoneManager] Set preferred input to builtInMic: \(builtInMic.portName)")
                }
                NSLog("[LinphoneManager] Phone/Earpiece enabled")
            }
            NSLog("[LinphoneManager] Speaker: \(enabled) (AVAudioSession synced)")
        } catch {
            NSLog("[LinphoneManager] Failed to change audio route: \(error)")
        }
    }

    /// Toggle mute
    func toggleMute(muted: Bool) {
        guard let core = core else { return }
        core.micEnabled = !muted
        NSLog("[LinphoneManager] Mute: \(muted)")
    }

    /// Switch camera (front/back)
    func switchCamera() {
        guard let core = core else { return }

        let currentDevice = core.videoDevice
        let devices = core.videoDevicesList

        // Find another camera
        for device in devices {
            if device != currentDevice && !device.contains("Static") {
                do {
                    try core.setVideodevice(newValue: device)
                    NSLog("[LinphoneManager] Switched camera to: \(device)")
                } catch {
                    NSLog("[LinphoneManager] switchCamera failed: \(error)")
                }
                break
            }
        }
    }

    // MARK: - Call Info for UI

    /// Basic information about a call for UI presentation
    struct CallUIInfo {
        let remoteAddress: String
        let remoteName: String
        let hasVideo: Bool
        let avatarUrl: String?
    }

    /// Cache for avatar URLs by remote address (like Android)
    private var avatarUrlCache: [String: String] = [:]

    /// Get information about a call by its ID for UI presentation
    func getCallInfo(callId: String) -> CallUIInfo? {
        guard let core = core else { return nil }

        for call in core.calls {
            if call.callLog?.callId == callId {
                let remote = call.remoteAddress
                let address = remote?.username ?? remote?.asStringUriOnly() ?? ""
                var name = remote?.displayName ?? address

                // First check activeCallsForHistory for already-resolved name
                if let trackedInfo = activeCallsForHistory[callId], !trackedInfo.displayName.isEmpty {
                    name = trackedInfo.displayName
                    NSLog("[LinphoneManager] getCallInfo: Using tracked displayName: \(name)")
                } else if name.hasPrefix("+") {
                    // CONTACT_LOOKUP: If displayName starts with "+", try device contacts
                    name = resolveDisplayName(name, forNumber: address)
                }

                let hasVideo = call.currentParams?.videoEnabled ?? false
                let avatarUrl = extractAvatarUrlFromCallInfo(call: call)
                return CallUIInfo(remoteAddress: address, remoteName: name, hasVideo: hasVideo, avatarUrl: avatarUrl)
            }
        }

        return nil
    }

    /// Extract avatar URL from Call-Info header (like Android)
    /// Format: Call-Info: <https://example.com/avatar.jpg>;purpose=icon
    private func extractAvatarUrlFromCallInfo(call: Call) -> String? {
        guard let remoteAddress = call.remoteAddress?.asStringUriOnly() else { return nil }

        // Check cache first (avatar URL may be lost after hold/resume)
        if let cachedUrl = avatarUrlCache[remoteAddress] {
            NSLog("[LinphoneManager] Using cached avatar URL for \(remoteAddress)")
            return cachedUrl
        }

        // Get Call-Info header from remote params
        guard let callInfoHeader = call.remoteParams?.getCustomHeader(headerName: "Call-Info"),
              !callInfoHeader.isEmpty else {
            return nil
        }

        NSLog("[LinphoneManager] Call-Info header: \(callInfoHeader)")

        // Parse URL from: <https://example.com/avatar.jpg>;purpose=icon
        let pattern = "<([^>]+)>;purpose=icon"
        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive),
              let match = regex.firstMatch(in: callInfoHeader, range: NSRange(location: 0, length: callInfoHeader.utf16.count)),
              match.range(at: 1).location != NSNotFound else {
            return nil
        }

        // Extract URL using NSString (more reliable than Range conversion)
        let nsString = callInfoHeader as NSString
        let avatarUrl = nsString.substring(with: match.range(at: 1))
        NSLog("[LinphoneManager] Found avatar URL: \(avatarUrl)")

        // Validate HTTPS (for security)
        guard avatarUrl.lowercased().hasPrefix("https://") else {
            NSLog("[LinphoneManager] Avatar URL is not HTTPS, ignoring: \(avatarUrl)")
            return nil
        }

        // Cache for later use
        avatarUrlCache[remoteAddress] = avatarUrl
        NSLog("[LinphoneManager] Cached avatar URL for \(remoteAddress)")

        return avatarUrl
    }

    /// Clear avatar cache for a call (when call ends)
    private func clearAvatarCache(for remoteAddress: String) {
        avatarUrlCache.removeValue(forKey: remoteAddress)
    }

    // MARK: - Call UI Presentation

    /// Show call UI
    /// - isExternalCall: If nil, automatically determined by checking if remoteAddress starts with "0"
    func showCallUI(callId: String?, remoteAddress: String, remoteName: String, isIncoming: Bool, isVideo: Bool = false, avatarUrl: String? = nil, isExternalCall: Bool? = nil) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            // Find the foreground active scene, or fall back to any connected scene
            guard let windowScene = (UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .first { $0.activationState == .foregroundActive } ??
                UIApplication.shared.connectedScenes.first as? UIWindowScene) else {
                NSLog("[LinphoneManager] Cannot find window scene")
                return
            }
            NSLog("[LinphoneManager] showCallUI: Using windowScene with activationState=\(windowScene.activationState.rawValue)")

            // Determine if external call:
            // - Outgoing: explicit value passed (true when "0" prefix added)
            // - Incoming: check if number starts with "+" (international/external)
            let isExternal = isExternalCall ?? remoteAddress.hasPrefix("+")
            NSLog("[LinphoneManager] showCallUI: remoteName=\(remoteName), remoteAddress=\(remoteAddress), isExternalCall=\(isExternal)")

            let callVC = CallViewController(
                callId: callId,
                remoteAddress: remoteAddress,
                remoteName: remoteName,
                isIncoming: isIncoming,
                isVideo: isVideo,
                avatarUrl: avatarUrl,
                isExternalCall: isExternal
            )

            // Hide existing call window if any (iOS windows don't auto-hide when reference is lost)
            if let existingWindow = self.callWindow {
                NSLog("[LinphoneManager] showCallUI: Hiding existing call window")
                existingWindow.isHidden = true
            }

            // Create a separate window for the call UI to avoid Tauri's touch interception
            // Use CallViewController directly (like 3dcadb9e) - NOT wrapped in NavigationController
            let window = UIWindow(windowScene: windowScene)
            window.windowLevel = .alert + 1  // Above everything
            window.rootViewController = callVC
            window.makeKeyAndVisible()

            self.callWindow = window
            self.currentCallViewController = callVC
            NSLog("[LinphoneManager] Call UI presented in separate window")
        }
    }

    /// Hide call UI window
    func hideCallUI() {
        // Log stack trace to find who is calling this
        let symbols = Thread.callStackSymbols
        NSLog("[LinphoneManager] hideCallUI called from: \(symbols.prefix(5).joined(separator: "\n"))")

        // Check if there are other active calls before hiding UI
        let activeCalls = core?.calls.filter { call in
            let state = call.state
            return state != .End && state != .Released && state != .Error
        } ?? []

        if !activeCalls.isEmpty {
            NSLog("[LinphoneManager] hideCallUI: Still \(activeCalls.count) active call(s), not hiding UI")
            // Update UI to show the remaining call instead
            if let remainingCall = activeCalls.first {
                let callId = remainingCall.callLog?.callId ?? ""
                let remoteNumber = remainingCall.remoteAddress?.username ?? ""

                // Get displayName from our call history (where P-Asserted-Identity updates are stored)
                // Fall back to remoteAddress.displayName or username if not found
                var remoteName: String
                if let callInfo = activeCallsForHistory[callId], !callInfo.displayName.isEmpty {
                    remoteName = callInfo.displayName
                } else {
                    remoteName = remainingCall.remoteAddress?.displayName ?? remainingCall.remoteAddress?.username ?? "Unknown"
                }
                NSLog("[LinphoneManager] hideCallUI: Switching to remaining call: \(remoteName) (\(remoteNumber))")

                // Don't auto-resume held call - let user decide when to resume
                // The UI will show the held call status and user can tap to resume

                DispatchQueue.main.async { [weak self] in
                    self?.currentCallViewController?.updateForCall(
                        callId: callId,
                        displayName: remoteName,
                        phoneNumber: remoteNumber
                    )
                }
            }
            return
        }

        DispatchQueue.main.async { [weak self] in
            self?.callWindow?.isHidden = true
            self?.callWindow = nil
            self?.currentCallViewController = nil
            NSLog("[LinphoneManager] Call UI window dismissed")
        }
    }

    // MARK: - Helpers

    /// Look up contact name from device address book by phone number
    /// Used when server doesn't resolve the caller name (displayName starts with "+")
    private func lookupContactName(forNumber phoneNumber: String) -> String? {
        let store = CNContactStore()

        // Check authorization status
        let status = CNContactStore.authorizationStatus(for: .contacts)
        guard status == .authorized else {
            NSLog("[LinphoneManager] [CONTACT_LOOKUP] Contacts not authorized (status: \(status.rawValue))")
            return nil
        }

        // Normalize the phone number for comparison (remove spaces, dashes, etc.)
        let normalizedInput = phoneNumber.components(separatedBy: CharacterSet.decimalDigits.inverted).joined()

        let keysToFetch: [CNKeyDescriptor] = [
            CNContactGivenNameKey as CNKeyDescriptor,
            CNContactFamilyNameKey as CNKeyDescriptor,
            CNContactOrganizationNameKey as CNKeyDescriptor,
            CNContactPhoneNumbersKey as CNKeyDescriptor
        ]

        do {
            // Fetch all contacts with phone numbers
            let request = CNContactFetchRequest(keysToFetch: keysToFetch)
            var foundName: String?

            try store.enumerateContacts(with: request) { contact, stop in
                for phoneNumberValue in contact.phoneNumbers {
                    let contactNumber = phoneNumberValue.value.stringValue
                    let normalizedContact = contactNumber.components(separatedBy: CharacterSet.decimalDigits.inverted).joined()

                    // Check if numbers match (compare last 9 digits to handle country code differences)
                    let inputSuffix = String(normalizedInput.suffix(9))
                    let contactSuffix = String(normalizedContact.suffix(9))

                    if inputSuffix == contactSuffix && inputSuffix.count >= 6 {
                        // Build display name
                        let fullName = "\(contact.givenName) \(contact.familyName)".trimmingCharacters(in: .whitespaces)
                        if !fullName.isEmpty {
                            foundName = fullName
                        } else if !contact.organizationName.isEmpty {
                            foundName = contact.organizationName
                        }

                        if foundName != nil {
                            NSLog("[LinphoneManager] [CONTACT_LOOKUP] Found contact: '\(foundName!)' for number: \(phoneNumber)")
                            stop.pointee = true
                            return
                        }
                    }
                }
            }

            return foundName
        } catch {
            NSLog("[LinphoneManager] [CONTACT_LOOKUP] Error fetching contacts: \(error)")
            return nil
        }
    }

    /// Resolve display name - if it starts with "+" (unresolved by server), try device contacts
    private func resolveDisplayName(_ displayName: String, forNumber phoneNumber: String) -> String {
        // If displayName starts with "+", server didn't resolve the name - try device contacts
        if displayName.hasPrefix("+") || displayName.isEmpty || displayName == phoneNumber {
            if let contactName = lookupContactName(forNumber: phoneNumber.isEmpty ? displayName : phoneNumber) {
                return contactName
            }
        }
        return displayName
    }

    /// Copy file from bundle assets to filesystem (same as Android copyAssetToFilesystem)
    /// Required because Linphone SDK can only load config files from filesystem, not from bundle
    private func copyAssetToFilesystem(assetFilename: String, outputFilename: String) -> String? {
        let fileManager = FileManager.default

        // Get documents directory for output
        guard let documentsPath = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first else {
            NSLog("[LinphoneManager] Failed to get documents directory")
            return nil
        }

        let outputPath = documentsPath.appendingPathComponent(outputFilename)

        // Find asset in bundle (check assets folder first, then root)
        var assetURL: URL?
        if let assetsFolder = Bundle.main.url(forResource: "assets", withExtension: nil) {
            let assetInFolder = assetsFolder.appendingPathComponent(assetFilename)
            if fileManager.fileExists(atPath: assetInFolder.path) {
                assetURL = assetInFolder
            }
        }
        if assetURL == nil {
            assetURL = Bundle.main.url(forResource: assetFilename, withExtension: nil)
        }

        guard let sourceURL = assetURL else {
            NSLog("[LinphoneManager] Asset '\(assetFilename)' not found in bundle")
            return nil
        }

        do {
            // Always overwrite to ensure latest config is used (same as Android)
            if fileManager.fileExists(atPath: outputPath.path) {
                try fileManager.removeItem(at: outputPath)
            }
            try fileManager.copyItem(at: sourceURL, to: outputPath)
            NSLog("[LinphoneManager] Copied asset '\(assetFilename)' to '\(outputPath.path)'")
            return outputPath.path
        } catch {
            NSLog("[LinphoneManager] Failed to copy asset '\(assetFilename)': \(error)")
            return nil
        }
    }

    func findCall(byId callId: String) -> Call? {
        guard let core = core else { return nil }

        for call in core.calls {
            if call.callLog?.callId == callId {
                return call
            }
        }
        return nil
    }

    /// Check if Linphone has a call with the given sipCallId
    /// Used by CallKitManager to detect stale calls in activeCallUUIDs
    /// Also checks originalCallIds because SIP server may change callId during call setup
    func hasCallWithId(_ callId: String) -> Bool {
        // First check if we can find the call directly
        if findCall(byId: callId) != nil {
            return true
        }
        // Also check if this callId is in our originalCallIds tracking
        // This handles the case where CallKit has the original callId but Linphone changed it
        return originalCallIds.values.contains(callId)
    }

    /// Check if a specific call is on hold (paused)
    func isCallOnHold(callId: String) -> Bool {
        guard let call = findCall(byId: callId) else { return false }
        let state = call.state
        return state == .Paused || state == .PausedByRemote
    }

    /// Check if microphone is muted (global setting, not per-call)
    func isMicrophoneMuted() -> Bool {
        guard let core = core else { return false }
        return !core.micEnabled
    }

    // MARK: - Call History (same as Android)

    /// Track call for history when call starts (IncomingReceived or OutgoingRinging)
    private func trackCallForHistory(call: Call, callType: String, resolvedDisplayName: String? = nil) {
        guard let sipCallId = call.callLog?.callId, !sipCallId.isEmpty else {
            NSLog("[LinphoneManager] [HISTORY] Cannot track call: no callId")
            return
        }

        let remoteAddress = call.remoteAddress
        var remoteNumber = remoteAddress?.username ?? "Unknown"
        var displayName = resolvedDisplayName ?? remoteAddress?.displayName ?? ""

        // PRESERVE_ORIGINAL: For outgoing calls, use saved original number and displayName
        // NOTE: Don't clear pendingOriginalNumber/pendingDisplayName here - Linphone may create
        // multiple callIds during call setup, and we need the original values for all of them
        if callType == "outgoing" {
            if let originalNumber = pendingOriginalNumber {
                NSLog("[LinphoneManager] [HISTORY] Using original number: \(originalNumber) (instead of processed: \(remoteNumber))")
                remoteNumber = originalNumber
                // Don't clear - will be cleared in saveCallToHistory
            }

            // Use saved displayName from makeCall (contact name from address book or Siri)
            if let savedDisplayName = pendingDisplayName, !savedDisplayName.isEmpty {
                NSLog("[LinphoneManager] [HISTORY] Using saved displayName: \(savedDisplayName)")
                displayName = savedDisplayName
                // Don't clear - will be cleared in saveCallToHistory
            } else {
                // OUTGOING_DISPLAYNAME_FIX: For outgoing calls, only keep displayName if it's different
                // from the dialed number. If displayName equals the number, clear it - Angular will resolve it locally
                if !displayName.isEmpty && displayName == remoteNumber {
                    NSLog("[LinphoneManager] [HISTORY] Clearing displayName (same as number: \(displayName))")
                    displayName = ""
                }
            }
        } else if callType == "incoming" {
            // CONTACT_LOOKUP: For incoming calls, try device contacts if displayName starts with "+"
            if displayName.hasPrefix("+") || displayName.isEmpty {
                displayName = resolveDisplayName(displayName, forNumber: remoteNumber)
            }
        }

        // Use current line info (loaded from credentials, same as Android)
        let lineName = currentLineName
        let lineNumber = currentLineNumber

        let callInfo = ActiveCallInfo(
            id: UUID().uuidString,
            callId: sipCallId,
            number: remoteNumber,
            startTime: Int64(Date().timeIntervalSince1970),
            type: callType,
            lineName: lineName,
            lineNumber: lineNumber,
            displayName: displayName.isEmpty ? remoteNumber : displayName,
            wasConnected: false
        )

        activeCallsForHistory[sipCallId] = callInfo
        NSLog("[LinphoneManager] [HISTORY] Tracking \(callType) call: \(sipCallId) from \(remoteNumber)")
    }

    /// Save call to history when call ends
    private func saveCallToHistory(call: Call, errorCode: Int) {
        guard let sipCallId = call.callLog?.callId, !sipCallId.isEmpty else {
            NSLog("[LinphoneManager] [HISTORY] Cannot save call: no callId")
            return
        }

        guard var callInfo = activeCallsForHistory.removeValue(forKey: sipCallId) else {
            NSLog("[LinphoneManager] [HISTORY] No tracked call found for: \(sipCallId)")
            return
        }

        // Calculate duration (only if call was connected)
        let endTime = Int64(Date().timeIntervalSince1970)
        let duration: Int? = callInfo.wasConnected ? Int(endTime - callInfo.startTime) : nil

        // Determine outcome based on call state and error code (same as Android)
        var outcome: String? = nil
        if !callInfo.wasConnected {
            switch errorCode {
            case 486:
                outcome = "busy"
            case 603:
                outcome = "rejected"
            case 487:
                outcome = callInfo.type == "incoming" ? "missed" : nil  // Caller gave up
            case 480, 408:
                outcome = "not_answered"
            default:
                outcome = callInfo.type == "incoming" ? "missed" : "not_answered"
            }
        }

        // Build JSON for the call
        var callJson: [String: Any] = [
            "id": callInfo.id,
            "callId": callInfo.callId,
            "number": callInfo.number,
            "time": callInfo.startTime,
            "type": callInfo.type,
            "lineName": callInfo.lineName,
            "lineNumber": callInfo.lineNumber,
            "displayName": callInfo.displayName
        ]

        if let duration = duration {
            callJson["duration"] = duration
        }
        if let outcome = outcome {
            callJson["outcome"] = outcome
        }

        // Save to Keychain
        if let jsonData = try? JSONSerialization.data(withJSONObject: callJson),
           let jsonString = String(data: jsonData, encoding: .utf8) {
            let saved = KeychainManager.shared.addCallToHistory(jsonString)
            if saved {
                NSLog("[LinphoneManager] [HISTORY] Call saved: \(callInfo.id) (\(callInfo.type), duration: \(duration ?? 0)s, outcome: \(outcome ?? "none"))")

                // Show missed call notification
                if outcome == "missed" {
                    showMissedCallNotification(callerName: callInfo.displayName, callerNumber: callInfo.number)
                }

                // Send event for call history updated
                delegate?.linphoneManager(self, didSaveCallToHistory: callJson)
            }
        }

        // Clear pending values after outgoing call ends
        if callInfo.type == "outgoing" {
            pendingOriginalNumber = nil
            pendingDisplayName = nil
        }
    }

    /// Show missed call notification and update app badge
    private func showMissedCallNotification(callerName: String, callerNumber: String) {
        // Increment the missed call count and get new total
        let missedCount = KeychainManager.shared.incrementMissedCallCount()

        NSLog("[LinphoneManager] [MISSED] Showing notification: count=\(missedCount), caller=\(callerName) (\(callerNumber))")

        // Update app badge
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(missedCount) { error in
                    if let error = error {
                        NSLog("[LinphoneManager] [MISSED] Failed to set badge: \(error.localizedDescription)")
                    }
                }
            } else {
                UIApplication.shared.applicationIconBadgeNumber = missedCount
            }
        }

        // Build notification content
        let content = UNMutableNotificationContent()

        let strings = LocalizedStrings.shared
        if missedCount == 1 {
            // Single missed call
            content.title = strings.get(.missedCallsSingle)
        } else {
            // Multiple missed calls: "X chiamate perse"
            content.title = "\(missedCount) \(strings.get(.missedCallsMultiple))"
        }

        // Show caller info
        if !callerName.isEmpty && callerName != callerNumber {
            content.body = "\(callerName) (\(callerNumber))"
        } else {
            content.body = callerNumber
        }

        content.sound = .default
        content.badge = NSNumber(value: missedCount)

        // Create request with unique identifier (using timestamp to allow multiple)
        let request = UNNotificationRequest(
            identifier: "missed_call_\(Int(Date().timeIntervalSince1970))",
            content: content,
            trigger: nil  // Deliver immediately
        )

        // Show the notification
        UNUserNotificationCenter.current().add(request) { error in
            if let error = error {
                NSLog("[LinphoneManager] [MISSED] Failed to show notification: \(error.localizedDescription)")
            } else {
                NSLog("[LinphoneManager] [MISSED] Notification shown: \(content.title) - \(content.body)")
            }
        }
    }

    /// Notify call error (same as Android)
    private func notifyCallError(message: String, errorCode: Int, errorReason: String) {
        NSLog("[LinphoneManager] Broadcasting call error: \(message) (code: \(errorCode))")

        // Store pending error for late receivers
        pendingCallError = PendingCallError(
            message: message,
            errorCode: errorCode,
            errorReason: errorReason,
            timestamp: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Notify delegate
        delegate?.linphoneManager(self, didReceiveCallError: message, errorCode: errorCode)
    }

    /// Get pending call error (for CallViewController to check)
    func getPendingCallError() -> (message: String, errorCode: Int)? {
        guard let error = pendingCallError else { return nil }
        pendingCallError = nil

        // Only return if error is recent (within 5 seconds)
        let age = Int64(Date().timeIntervalSince1970 * 1000) - error.timestamp
        if age > 5000 {
            NSLog("[LinphoneManager] Pending error too old (\(age)ms), discarding")
            return nil
        }

        NSLog("[LinphoneManager] Returning pending call error: \(error.message) (age: \(age)ms)")
        return (error.message, error.errorCode)
    }

    /// Get user-friendly error message for SIP error code (same as Android)
    private func getErrorMessage(forCode code: Int) -> String {
        let strings = LocalizedStrings.shared
        switch code {
        case 486: return strings.get(.userBusy)
        case 480: return strings.get(.userUnavailable)
        case 487: return strings.get(.callCancelled)
        case 603: return strings.get(.callRejected)
        case 404: return strings.get(.numberNotFound)
        case 408: return strings.get(.noAnswer)
        case 503: return strings.get(.serviceUnavailable)
        case 401, 407: return strings.get(.authError)
        case 403: return strings.get(.callNotAuthorized)
        case 488: return strings.get(.codecNotCompatible)
        default: return "\(strings.get(.errorPrefix)) (\(code))"
        }
    }

    // MARK: - State Handlers

    private func handleRegistrationStateChanged(proxyConfig: ProxyConfig, state: RegistrationState, message: String) {
        let stateString: String
        switch state {
        case .None: stateString = "None"
        case .Progress: stateString = "Progress"
        case .Ok: stateString = "Ok"
        case .Cleared: stateString = "Cleared"
        case .Failed: stateString = "Failed"
        case .Refreshing: stateString = "Refreshing"
        }

        let identity = proxyConfig.identityAddress?.asString() ?? ""

        NSLog("[LinphoneManager] Registration: \(stateString) - \(message)")

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            if state == .Ok {
                self.registeredAccountsCount += 1
            } else if state == .Cleared {
                self.registeredAccountsCount = max(0, self.registeredAccountsCount - 1)
            }

            self.delegate?.linphoneManager(
                self,
                didChangeRegistrationState: stateString,
                forLine: identity,
                message: message
            )
        }
    }

    private func handleCallStateChanged(call: Call, state: Call.State, message: String) {
        let callId = call.callLog?.callId ?? ""
        let remoteAddress = call.remoteAddress
        // Use original number: first from activeCallsForHistory, then pendingOriginalNumber, then Linphone
        let linphoneAddress = remoteAddress?.username ?? remoteAddress?.asStringUriOnly() ?? ""
        let address = activeCallsForHistory[callId]?.number ?? pendingOriginalNumber ?? linphoneAddress
        let displayName = remoteAddress?.displayName ?? ""

        let stateString: String
        switch state {
        case .Idle: stateString = "Idle"
        case .PushIncomingReceived: stateString = "PushIncomingReceived"
        case .IncomingReceived: stateString = "IncomingReceived"
        case .OutgoingInit: stateString = "OutgoingInit"
        case .OutgoingProgress: stateString = "OutgoingProgress"
        case .OutgoingRinging: stateString = "OutgoingRinging"
        case .OutgoingEarlyMedia: stateString = "OutgoingEarlyMedia"
        case .Connected: stateString = "Connected"
        case .StreamsRunning: stateString = "StreamsRunning"
        case .Pausing: stateString = "Pausing"
        case .Paused: stateString = "Paused"
        case .Resuming: stateString = "Resuming"
        case .End: stateString = "End"
        case .Error: stateString = "Error"
        case .Released: stateString = "Released"
        default: stateString = "Unknown"
        }

        NSLog("[LinphoneManager] Call state: \(stateString) for \(callId)")

        // Get error info for SIP errors
        let errorInfo = call.errorInfo
        let errorCode = errorInfo?.protocolCode ?? 0
        let errorReason = errorInfo?.reason.rawValue ?? 0

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            // Make displayName mutable for updates in StreamsRunning
            var updatedDisplayName = displayName

            switch state {
            case .PushIncomingReceived:
                // PUSH_FLOW: Linphone SDK received push notification internally
                // This happens when core.pushNotificationEnabled = true
                // We MUST report to CallKit immediately in same run loop or iOS will kill the app
                NSLog("[LinphoneManager] [PUSH] PushIncomingReceived - reporting to CallKit IMMEDIATELY")
                self.hasActiveCall = true

                // Report to CallKit right away with whatever info we have
                // The real call info will come in IncomingReceived state
                let pushCallId = callId.isEmpty ? UUID().uuidString : callId
                let callerAddress = address.isEmpty ? "Unknown" : address

                // CONTACT_LOOKUP: If displayName starts with "+", server didn't resolve - try device contacts
                var callerName = displayName.isEmpty ? callerAddress : displayName
                if callerName.hasPrefix("+") {
                    callerName = self.resolveDisplayName(callerName, forNumber: callerAddress)
                }

                CallKitManager.shared.reportIncomingCallFromPush(
                    sipCallId: pushCallId,
                    remoteAddress: callerAddress,
                    displayName: callerName,
                    hasVideo: false
                ) { success in
                    NSLog("[LinphoneManager] [PUSH] CallKit report result: \(success)")
                }

                // Mark this as push-initiated for smart registration
                self.markNextCallAsPushInitiated()

            case .IncomingReceived:
                self.hasActiveCall = true

                // CONTACT_LOOKUP: If displayName starts with "+", server didn't resolve - try device contacts
                let resolvedDisplayName = displayName.hasPrefix("+") ?
                    self.resolveDisplayName(displayName, forNumber: address) : displayName

                // Track call for history (pass resolved name)
                self.trackCallForHistory(call: call, callType: "incoming", resolvedDisplayName: resolvedDisplayName)

                // PUSH_FLOW: Check if this INVITE came from a push notification
                // If so, check for pending user action (answer/decline before INVITE arrived)
                if CallKitManager.shared.hasPendingPushCall() {
                    let pendingAction = CallKitManager.shared.handleInviteReceived(realSipCallId: callId)
                    NSLog("[LinphoneManager] [INVITE] Push call INVITE received, pending action: \(pendingAction)")

                    switch pendingAction {
                    case .answer:
                        // User already pressed Answer - accept call automatically
                        NSLog("[LinphoneManager] [INVITE] Auto-accepting call (user pressed Answer before INVITE)")
                        self.acceptCall(callId: callId)
                        // Extract avatar URL from Call-Info header
                        let avatarUrl = self.extractAvatarUrlFromCallInfo(call: call)
                        // Show call UI
                        self.showCallUI(
                            callId: callId,
                            remoteAddress: address,
                            remoteName: resolvedDisplayName.isEmpty ? address : resolvedDisplayName,
                            isIncoming: false,  // Show as connected, not incoming
                            isVideo: false,
                            avatarUrl: avatarUrl
                        )
                    case .decline:
                        // User already pressed Decline - decline call automatically
                        NSLog("[LinphoneManager] [INVITE] Auto-declining call (user pressed Decline before INVITE)")
                        self.declineCall(callId: callId)
                    case .none:
                        // User hasn't acted yet - just update mapping, CallKit is already showing UI
                        let callHasVideo = self.isIncomingVideoCall(call)
                        NSLog("[LinphoneManager] [INVITE] No pending action, CallKit already showing incoming call UI, hasVideo: \(callHasVideo)")

                        // Update CallKit with real info from INVITE (push data might be incomplete)
                        CallKitManager.shared.updateCall(
                            sipCallId: callId,
                            displayName: resolvedDisplayName.isEmpty ? nil : resolvedDisplayName,
                            hasVideo: callHasVideo
                        )
                    }
                } else {
                    // Direct incoming call (no push) - report to CallKit
                    let callHasVideo = self.isIncomingVideoCall(call)
                    NSLog("[LinphoneManager] [INVITE] Direct incoming call (no push), hasVideo: \(callHasVideo)")
                    CallKitManager.shared.reportIncomingCall(
                        sipCallId: callId,
                        remoteAddress: address,
                        displayName: resolvedDisplayName,
                        hasVideo: callHasVideo
                    ) { _ in }
                }

                self.delegate?.linphoneManager(self, didReceiveIncomingCall: callId, from: address, displayName: resolvedDisplayName)

            case .OutgoingInit, .OutgoingProgress:
                // Track outgoing call for history as soon as it starts (before it can fail)
                if self.activeCallsForHistory[callId] == nil {
                    self.trackCallForHistory(call: call, callType: "outgoing")
                }
                // CALLID_SYNC: Check if callId changed from what we registered with CallKit
                // This happens when SIP server assigns a different callId during call setup
                // We must update CallKit immediately so hangup works even before Connected
                if !callId.isEmpty {
                    let callHash = self.getCallHash(call)
                    let originalCallId = self.originalCallIds[callHash]
                    NSLog("[LinphoneManager] [CALLID_SYNC] OutgoingProgress: callHash=\(callHash), currentCallId=\(callId), originalCallId=\(originalCallId ?? "nil")")
                    if let originalCallId = originalCallId, !originalCallId.isEmpty, originalCallId != callId {
                        NSLog("[LinphoneManager] [CALLID_SYNC] OutgoingProgress: callId changed from \(originalCallId) to \(callId)")
                        CallKitManager.shared.updateCallId(from: originalCallId, to: callId)
                        // Update tracking with new callId
                        self.originalCallIds[callHash] = callId
                        // Update CallViewController if it's showing this call
                        if self.currentCallViewController?.callId == originalCallId {
                            self.currentCallViewController?.updateCallId(callId)
                            NSLog("[LinphoneManager] [CALLID_SYNC] Updated CallViewController callId to \(callId)")
                        }
                    }
                }

            case .OutgoingRinging:
                // Call is ringing - already tracked
                break

            case .Connected:
                NSLog("[LinphoneManager] [CONNECTED] Step 1: reportCallConnected...")
                CallKitManager.shared.reportCallConnected(sipCallId: callId)
                NSLog("[LinphoneManager] [CONNECTED] Step 2: delegate callback...")
                self.delegate?.linphoneManager(self, didConnectCall: callId)
                NSLog("[LinphoneManager] [CONNECTED] Step 3: broadcastVideoStateChanged...")

                // VIDEO_FIX: Also broadcast video state on Connected
                // Some calls may have video enabled at Connected before StreamsRunning
                self.broadcastVideoStateChanged()

                // CALLID_SYNC: Update CallKit with current callId if it changed
                // SIP server may change callId during call setup (between OutgoingInit and Connected)
                // Use the original callId we tracked for THIS call, not the CallViewController's callId
                let callHash = self.getCallHash(call)
                if let originalCallId = self.originalCallIds[callHash], originalCallId != callId {
                    NSLog("[LinphoneManager] [CALLID_SYNC] Call \(callHash): callId changed from \(originalCallId) to \(callId)")
                    CallKitManager.shared.updateCallId(from: originalCallId, to: callId)
                    // Update tracking
                    self.originalCallIds[callHash] = callId
                    // Update CallViewController only if it's showing this call
                    if self.currentCallViewController?.callId == originalCallId {
                        self.currentCallViewController?.updateCallId(callId)
                    }
                }

                NSLog("[LinphoneManager] [CONNECTED] Step 4: DONE")

            case .Paused:
                // MULTIPLE_CALLS: Notify CallKit that this call is now on hold
                // Skip if call is in a conference - conference handles its own audio mixing
                if call.conference == nil {
                    NSLog("[LinphoneManager] [PAUSED] Call on hold: \(callId)")
                    CallKitManager.shared.reportCallOnHold(sipCallId: callId, onHold: true)
                } else {
                    NSLog("[LinphoneManager] [PAUSED] Skipping reportCallOnHold - call is in conference")
                }

            case .Resuming:
                // MULTIPLE_CALLS: Notify CallKit that this call is being resumed
                // Skip if call is in a conference - conference handles its own audio mixing
                if call.conference == nil {
                    NSLog("[LinphoneManager] [RESUMING] Call resuming: \(callId)")
                    CallKitManager.shared.reportCallOnHold(sipCallId: callId, onHold: false)
                } else {
                    NSLog("[LinphoneManager] [RESUMING] Skipping reportCallOnHold - call is in conference")
                }

            case .StreamsRunning:
                // OUTGOING_CONTACT_NAME_FIX: For outgoing calls, update displayName from 200 OK
                // Same logic as Android - check P-Asserted-Identity, Remote-Party-ID, or remoteContactAddress
                NSLog("[LinphoneManager] [DEBUG] StreamsRunning for callId: \(callId)")
                // Debug video state on StreamsRunning
                let curParams = call.currentParams
                NSLog("[LinphoneManager] [VIDEO] StreamsRunning - currentParams.videoEnabled=\(curParams?.videoEnabled ?? false), direction=\(String(describing: curParams?.videoDirection))")

                // VIDEO_FIX: Broadcast video state when call connects
                // This triggers CallViewController to set video windows (must be done AFTER call connected)
                self.broadcastVideoStateChanged()

                if var callInfo = self.activeCallsForHistory[callId] {
                    NSLog("[LinphoneManager] [DEBUG] callInfo found - type: \(callInfo.type), number: \(callInfo.number), displayName: \(callInfo.displayName)")
                    callInfo.wasConnected = true

                    // Always try to get server-resolved name for outgoing calls
                    // Server name (P-Asserted-Identity) is more reliable than local name
                    if callInfo.type == "outgoing" {
                        NSLog("[LinphoneManager] [DEBUG] Outgoing call - checking server name")
                        var contactDisplayName: String? = nil

                        // Try P-Asserted-Identity or Remote-Party-ID headers
                        if let remoteParams = call.remoteParams {
                            let pAssertedIdentity = remoteParams.getCustomHeader(headerName: "P-Asserted-Identity")
                            let remotePartyId = remoteParams.getCustomHeader(headerName: "Remote-Party-ID")

                            NSLog("[LinphoneManager] [DEBUG] P-Asserted-Identity: \(pAssertedIdentity)")
                            NSLog("[LinphoneManager] [DEBUG] Remote-Party-ID: \(remotePartyId)")

                            // Parse display name from header: "Name" <sip:...>
                            let headerToParse = pAssertedIdentity.isEmpty ? remotePartyId : pAssertedIdentity
                            if !headerToParse.isEmpty {
                                if let match = headerToParse.range(of: "\"([^\"]+)\"", options: .regularExpression) {
                                    let quoted = headerToParse[match]
                                    contactDisplayName = String(quoted.dropFirst().dropLast())
                                    NSLog("[LinphoneManager] [DEBUG] Extracted displayName from header: '\(contactDisplayName ?? "")'")
                                }
                            }
                        }

                        // Fallback to remoteContactAddress or remoteAddress
                        if contactDisplayName == nil || contactDisplayName!.isEmpty {
                            contactDisplayName = call.remoteContactAddress?.displayName ?? call.remoteAddress?.displayName
                            NSLog("[LinphoneManager] [DEBUG] Fallback displayName: '\(contactDisplayName ?? "")'")
                        }

                        // Update if we got a valid name different from the number
                        if let name = contactDisplayName, !name.isEmpty, name != callInfo.number {
                            NSLog("[LinphoneManager] [HISTORY] Updated displayName from server: '\(name)' for \(callInfo.number)")
                            callInfo.displayName = name
                            updatedDisplayName = name

                            // Update CallViewController UI
                            self.currentCallViewController?.updateCallInfo(displayName: name, number: nil)

                            // Update CallKit with new display name
                            CallKitManager.shared.updateCall(sipCallId: callId, displayName: name)
                        }

                        // Extract avatar URL from Call-Info header for outgoing calls
                        if let avatarUrl = self.extractAvatarUrlFromCallInfo(call: call) {
                            NSLog("[LinphoneManager] [AVATAR] Outgoing call avatar found: \(avatarUrl)")
                            self.currentCallViewController?.loadAvatarFromUrl(avatarUrl)
                        }
                    }

                    self.activeCallsForHistory[callId] = callInfo
                } else {
                    NSLog("[LinphoneManager] [DEBUG] No callInfo found for callId: \(callId)")
                }
                CallKitManager.shared.reportCallConnected(sipCallId: callId)
                self.delegate?.linphoneManager(self, didConnectCall: callId)

            case .End:
                NSLog("[LinphoneManager] [END] errorCode: \(errorCode), errorReason: \(errorReason), message: \(message)")

                // Save call to history with error code
                self.saveCallToHistory(call: call, errorCode: errorCode)

                // Calculate end reason (same as Android)
                let endReason: String
                let isError = errorCode >= 400
                if isError {
                    endReason = self.getErrorMessage(forCode: errorCode)
                    self.notifyCallError(message: endReason, errorCode: errorCode, errorReason: String(errorReason))
                } else {
                    endReason = LocalizedStrings.shared.get(.callEnded)
                }

                // Show toast and close UI immediately (same as Android with errors)
                NSLog("[LinphoneManager] [END] Showing toast: \(endReason)")
                CallErrorToast.show(message: endReason)
                self.hideCallUI()

                CallKitManager.shared.reportCallEnded(sipCallId: callId)
                // Only set hasActiveCall to false if no remaining calls
                let remainingCalls = self.core?.callsNb ?? 0
                self.hasActiveCall = remainingCalls > 0
                NSLog("[LinphoneManager] [END] remainingCalls: \(remainingCalls), hasActiveCall: \(self.hasActiveCall)")
                let duration = Int(call.duration)
                self.delegate?.linphoneManager(self, didEndCall: callId, duration: duration, reason: "normal")

                // SMART_REGISTRATION: Check if should unregister after call ends (like Android)
                self.onCallEnded()

            case .Error:
                NSLog("[LinphoneManager] [ERROR] errorCode: \(errorCode), errorReason: \(errorReason), message: \(message)")

                // Debug: Log call params and codec info for SDP issues
                if let params = call.currentParams {
                    NSLog("[LinphoneManager] [ERROR] Call params - audioEnabled: \(params.audioEnabled), videoEnabled: \(params.videoEnabled)")
                    NSLog("[LinphoneManager] [ERROR] Call params - mediaEncryption: \(params.mediaEncryption)")
                    if let usedCodec = params.usedAudioPayloadType {
                        NSLog("[LinphoneManager] [ERROR] Used audio codec: \(usedCodec.mimeType)/\(usedCodec.clockRate)")
                    } else {
                        NSLog("[LinphoneManager] [ERROR] No audio codec selected")
                    }
                }
                // Log error info details
                if let errInfo = call.errorInfo {
                    NSLog("[LinphoneManager] [ERROR] ErrorInfo phrase: \(errInfo.phrase ?? "nil")")
                    NSLog("[LinphoneManager] [ERROR] ErrorInfo warnings: \(errInfo.warnings ?? "nil")")
                }

                // Save call to history with error
                self.saveCallToHistory(call: call, errorCode: errorCode)

                // Calculate error message
                let errorMessage: String
                if errorCode >= 400 {
                    errorMessage = self.getErrorMessage(forCode: errorCode)
                    self.notifyCallError(message: errorMessage, errorCode: errorCode, errorReason: String(errorReason))
                } else {
                    errorMessage = message.isEmpty ? "Errore chiamata" : message
                }

                // Show toast and close UI immediately (same as Android)
                NSLog("[LinphoneManager] [ERROR] Showing toast: \(errorMessage)")
                CallErrorToast.show(message: errorMessage)
                self.hideCallUI()

                CallKitManager.shared.reportCallEnded(sipCallId: callId, reason: .failed)
                // Only set hasActiveCall to false if no remaining calls
                let remainingCalls = self.core?.callsNb ?? 0
                self.hasActiveCall = remainingCalls > 0
                NSLog("[LinphoneManager] [ERROR] remainingCalls: \(remainingCalls), hasActiveCall: \(self.hasActiveCall)")
                self.delegate?.linphoneManager(self, didFailCall: callId, error: message)

                // SMART_REGISTRATION: Check if should unregister after call ends (like Android)
                self.onCallEnded()

            case .Released:
                NSLog("[LinphoneManager] [RELEASED] callId: \(callId), errorCode: \(errorCode)")

                // Clean up originalCallIds tracking
                let callHash = self.getCallHash(call)
                if self.originalCallIds.removeValue(forKey: callHash) != nil {
                    NSLog("[LinphoneManager] [CALLID_TRACK] Removed tracking for call \(callHash)")
                }

                // Save call to history if not already saved in End/Error
                let wasInHistory = self.activeCallsForHistory[callId] != nil
                if wasInHistory {
                    self.saveCallToHistory(call: call, errorCode: errorCode)
                }

                // Show toast if we still have the call UI visible
                // This handles the case where Linphone skips End state and goes directly to Released
                if self.currentCallViewController != nil {
                    let endReason = LocalizedStrings.shared.get(.callEnded)
                    NSLog("[LinphoneManager] [RELEASED] Showing toast: \(endReason)")
                    CallErrorToast.show(message: endReason)
                    self.hideCallUI()
                }

                CallKitManager.shared.reportCallEnded(sipCallId: callId)
                // Only set hasActiveCall to false if no remaining calls
                let remainingCalls = self.core?.callsNb ?? 0
                self.hasActiveCall = remainingCalls > 0
                NSLog("[LinphoneManager] [RELEASED] remainingCalls: \(remainingCalls), hasActiveCall: \(self.hasActiveCall)")

            default:
                break
            }

            self.delegate?.linphoneManager(self, didChangeCallState: stateString, callId: callId, remoteAddress: address, remoteName: updatedDisplayName)
        }
    }
}

// MARK: - Delegate Protocol

protocol LinphoneManagerDelegate: AnyObject {
    func linphoneManager(_ manager: LinphoneManager, didChangeRegistrationState state: String, forLine lineNumber: String, message: String)
    func linphoneManager(_ manager: LinphoneManager, didFailRegistration error: String)
    func linphoneManager(_ manager: LinphoneManager, didReceiveIncomingCall callId: String, from address: String, displayName: String)
    func linphoneManager(_ manager: LinphoneManager, didConnectCall callId: String)
    func linphoneManager(_ manager: LinphoneManager, didEndCall callId: String, duration: Int, reason: String)
    func linphoneManager(_ manager: LinphoneManager, didFailCall callId: String, error: String)
    func linphoneManager(_ manager: LinphoneManager, didChangeCallState state: String, callId: String, remoteAddress: String, remoteName: String)
    func linphoneManager(_ manager: LinphoneManager, didUpdateAudioDevices devices: [String])
    func linphoneManager(_ manager: LinphoneManager, didReceiveCallError message: String, errorCode: Int)
    func linphoneManager(_ manager: LinphoneManager, didSaveCallToHistory callData: [String: Any])
}

// MARK: - Default Delegate Implementation

extension LinphoneManagerDelegate {
    func linphoneManager(_ manager: LinphoneManager, didChangeRegistrationState state: String, forLine lineNumber: String, message: String) {}
    func linphoneManager(_ manager: LinphoneManager, didFailRegistration error: String) {}
    func linphoneManager(_ manager: LinphoneManager, didReceiveIncomingCall callId: String, from address: String, displayName: String) {}
    func linphoneManager(_ manager: LinphoneManager, didConnectCall callId: String) {}
    func linphoneManager(_ manager: LinphoneManager, didEndCall callId: String, duration: Int, reason: String) {}
    func linphoneManager(_ manager: LinphoneManager, didFailCall callId: String, error: String) {}
    func linphoneManager(_ manager: LinphoneManager, didChangeCallState state: String, callId: String, remoteAddress: String, remoteName: String) {}
    func linphoneManager(_ manager: LinphoneManager, didUpdateAudioDevices devices: [String]) {}
    func linphoneManager(_ manager: LinphoneManager, didReceiveCallError message: String, errorCode: Int) {}
    func linphoneManager(_ manager: LinphoneManager, didSaveCallToHistory callData: [String: Any]) {}
}

