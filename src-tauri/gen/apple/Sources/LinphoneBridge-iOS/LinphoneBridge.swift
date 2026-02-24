import Foundation
import UIKit
import WebKit
import AVFoundation
import Intents
import UserNotifications

/// Bridge between SipPlugin (compiled by swift-rs) and Linphone SDK (in Xcode project)
/// Receives commands via NotificationCenter and sends events back
/// Note: @objc(LinphoneBridge) exposes this class to ObjC without module prefix
@objc(LinphoneBridge) class LinphoneBridge: NSObject {

    // MARK: - Singleton

    static let shared = LinphoneBridge()

    /// Objective-C accessible method to get shared instance
    @objc class func sharedInstance() -> LinphoneBridge {
        return shared
    }

    // MARK: - Static Initializer (runs when class is first referenced)

    /// This static block ensures LinphoneBridge is initialized early
    /// It registers for app launch notification before the singleton is created
    private static let _staticInit: Void = {
        NSLog("[LinphoneBridge] Static initializer running")
        NotificationCenter.default.addObserver(
            forName: UIApplication.didFinishLaunchingNotification,
            object: nil,
            queue: .main
        ) { _ in
            NSLog("[LinphoneBridge] App finished launching, ensuring shared instance exists")
            _ = LinphoneBridge.shared

            // Setup rotation control IMMEDIATELY (highest priority)
            LinphoneBridge.setupAppDelegateRotationSwizzling()

            // Setup Siri integration IMMEDIATELY (no delay)
            // When app is launched by Siri, userActivity is delivered right after didFinishLaunching
            // Any delay would cause us to miss it
            LinphoneBridge.setupSiriIntegration()
        }
    }()

    /// Call this to force static initialization
    @objc static func ensureInitialized() {
        NSLog("[LinphoneBridge] ensureInitialized called")
        _ = _staticInit
        _ = shared
        NSLog("[LinphoneBridge] ensureInitialized complete")
    }

    // MARK: - Properties

    private weak var webView: WKWebView?

    /// Pending Siri call info (waiting for registration)
    private var pendingSiriCall: (number: String, displayName: String?, isVideo: Bool)?

    /// Pending URL scheme call info (waiting for WebView)
    private var pendingUrlSchemeCall: String?

    // MARK: - Initialization

    private override init() {
        super.init()
        setupNotificationObservers()
        NSLog("[LinphoneBridge] Initialized and notification observers set up")

        // CRITICAL: Initialize CallKitManager FIRST, before PushKitManager
        // CallKit provider must be ready to receive reportNewIncomingCall
        _ = CallKitManager.shared
        NSLog("[LinphoneBridge] CallKitManager initialized")

        // CRITICAL: Register for VoIP push AFTER CallKit is ready
        // iOS requires reportNewIncomingCall within ~5 seconds of receiving push
        // If we wait for WebView, app gets killed before we can report the call
        PushKitManager.shared.delegate = self
        PushKitManager.shared.registerForVoIPPush()
        NSLog("[LinphoneBridge] PushKit registered immediately at init")

        // Request microphone and camera permissions at startup
        requestMediaPermissions()

        // Setup orientation observer to force portrait on webview (causes brief flash but only option for Tauri)
        LinphoneBridge.setupOrientationObserver()
    }

    // MARK: - Permissions

    private func requestMediaPermissions() {
        // Request microphone permission
        AVAudioSession.sharedInstance().requestRecordPermission { granted in
            NSLog("[LinphoneBridge] Microphone permission: \(granted ? "granted" : "denied")")
        }

        // Request camera permission
        AVCaptureDevice.requestAccess(for: .video) { granted in
            NSLog("[LinphoneBridge] Camera permission: \(granted ? "granted" : "denied")")
        }

        // Request contacts permission (for device contacts search)
        DeviceContactsHelper.shared.requestContactsPermission { granted in
            NSLog("[LinphoneBridge] Contacts permission: \(granted ? "granted" : "denied")")
        }

        // Request notification permission (for missed calls)
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
            if let error = error {
                NSLog("[LinphoneBridge] Notification permission error: \(error.localizedDescription)")
            } else {
                NSLog("[LinphoneBridge] Notification permission: \(granted ? "granted" : "denied")")
            }
        }
    }

    // MARK: - Notification Observers

    private func setupNotificationObservers() {
        // Listen for WebView ready notification (legacy, from swift-rs SipPlugin)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleWebViewReady(_:)),
            name: Notification.Name("SipPluginWebViewReady"),
            object: nil
        )

        // Listen for commands from SipPlugin
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleSipPluginCommand(_:)),
            name: Notification.Name("SipPluginCommand"),
            object: nil
        )

        // Also observe app did become active to find WebView (for iOS native flow)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(findAndSetupWebView),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )

        // CALL_WINDOW_FIX: Update callWindow scene when app becomes active
        // This handles the case when app is launched from push notification (cold start)
        // where willEnterForegroundNotification is never called
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )

        // SMART_REGISTRATION: Observe app background/foreground (like Android)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppDidEnterBackground),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )

        // SMART_REGISTRATION: Also observe app termination (swipe up to close)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppWillTerminate),
            name: UIApplication.willTerminateNotification,
            object: nil
        )
    }

    // MARK: - SMART_REGISTRATION (like Android)

    @objc private func handleAppDidEnterBackground() {
        NSLog("[LinphoneBridge] [SMART_REG] App entered background")
        LinphoneManager.shared.onAppDidEnterBackground()
    }

    @objc private func handleAppWillEnterForeground() {
        NSLog("[LinphoneBridge] [SMART_REG] App will enter foreground")
        LinphoneManager.shared.onAppWillEnterForeground()
    }

    @objc private func handleAppDidBecomeActive() {
        NSLog("[LinphoneBridge] [CALL_WINDOW] App did become active - updating callWindow scene")
        LinphoneManager.shared.updateCallWindowScene()
    }

    @objc private func handleAppWillTerminate() {
        NSLog("[LinphoneBridge] [SMART_REG] App will terminate (swipe up)")
        LinphoneManager.shared.onAppWillTerminate()
    }

    @objc private func findAndSetupWebView() {
        // Only run once
        guard webView == nil else { return }

        // Delay to allow Tauri to create the WebView
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            guard let self = self, self.webView == nil else { return }

            if let wv = self.findWebView() {
                NSLog("[LinphoneBridge] Found WebView via search, setting up")
                self.webView = wv

                // Set webview and window background colors for safe area
                self.setupSafeAreaBackgrounds(webView: wv)

                // Setup JavaScript bridges
                self.setupSecureStorageBridge(webView: wv)
                self.setupDeviceContactsBridge(webView: wv)

                // Initialize Linphone Core and managers
                // Note: PushKit is already registered in init() for immediate push handling
                LinphoneManager.shared.initialize()
                LinphoneManager.shared.delegate = self
                CallKitManager.shared.delegate = self
                NSLog("[LinphoneBridge] Linphone managers initialized")

                // Dispatch pending URL scheme call if any (from Share Extension)
                self.dispatchPendingUrlSchemeCallIfNeeded()
            } else {
                NSLog("[LinphoneBridge] WebView not found yet, will retry")
                // Retry after another delay
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                    self?.findAndSetupWebView()
                }
            }
        }
    }

    // Safe area background views
    private var statusBarBackground: UIView?
    private var homeIndicatorBackground: UIView?

    /// Setup safe area background colors (status bar and home indicator area)
    private func setupSafeAreaBackgrounds(webView: WKWebView) {
        guard let window = webView.window else { return }

        // Create status bar background (top safe area)
        let statusBar = UIView()
        statusBar.translatesAutoresizingMaskIntoConstraints = false
        window.addSubview(statusBar)
        NSLayoutConstraint.activate([
            statusBar.topAnchor.constraint(equalTo: window.topAnchor),
            statusBar.leadingAnchor.constraint(equalTo: window.leadingAnchor),
            statusBar.trailingAnchor.constraint(equalTo: window.trailingAnchor),
            statusBar.bottomAnchor.constraint(equalTo: window.safeAreaLayoutGuide.topAnchor)
        ])
        self.statusBarBackground = statusBar

        // Create home indicator background (bottom safe area)
        let homeIndicator = UIView()
        homeIndicator.translatesAutoresizingMaskIntoConstraints = false
        window.addSubview(homeIndicator)
        NSLayoutConstraint.activate([
            homeIndicator.topAnchor.constraint(equalTo: window.safeAreaLayoutGuide.bottomAnchor),
            homeIndicator.leadingAnchor.constraint(equalTo: window.leadingAnchor),
            homeIndicator.trailingAnchor.constraint(equalTo: window.trailingAnchor),
            homeIndicator.bottomAnchor.constraint(equalTo: window.bottomAnchor)
        ])
        self.homeIndicatorBackground = homeIndicator

        // Set initial colors
        updateSafeAreaColors()

        // Listen for theme changes
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleThemeChange),
            name: NSNotification.Name("ThemeChanged"),
            object: nil
        )
    }

    @objc private func handleThemeChange() {
        updateSafeAreaColors()
    }

    private func updateSafeAreaColors() {
        let theme = KeychainManager.shared.getTheme()
        let isDarkMode = theme == "dark"

        NSLog("[LinphoneBridge] updateSafeAreaColors - theme from KeychainManager: '\(theme)', isDarkMode: \(isDarkMode)")

        // Status bar (top): Bootstrap bg-body color
        // Light: #f7f9fc (blue-50), Dark: #212529 (Bootstrap dark body)
        let bodyColor = isDarkMode
            ? UIColor(red: 33/255, green: 37/255, blue: 41/255, alpha: 1)   // #212529 Bootstrap dark
            : UIColor(red: 247/255, green: 249/255, blue: 252/255, alpha: 1) // #f7f9fc blue-50

        // Home indicator (bottom): menu color
        // Light: #eef3f9 (blue-100), Dark: #1a2736 (navy-800)
        let menuColor = isDarkMode
            ? UIColor(red: 26/255, green: 39/255, blue: 54/255, alpha: 1)   // #1a2736 navy-800
            : UIColor(red: 238/255, green: 243/255, blue: 249/255, alpha: 1) // #eef3f9 blue-100

        statusBarBackground?.backgroundColor = bodyColor
        homeIndicatorBackground?.backgroundColor = menuColor

        NSLog("[LinphoneBridge] Safe area colors updated for \(isDarkMode ? "dark" : "light") mode - statusBar exists: \(statusBarBackground != nil), homeIndicator exists: \(homeIndicatorBackground != nil)")
    }

    private func findWebView() -> WKWebView? {
        guard let window = UIApplication.shared.windows.first(where: { $0.isKeyWindow }) else {
            return nil
        }
        return findWebViewInView(window)
    }

    private func findWebViewInView(_ view: UIView) -> WKWebView? {
        if let webView = view as? WKWebView {
            return webView
        }
        for subview in view.subviews {
            if let found = findWebViewInView(subview) {
                return found
            }
        }
        return nil
    }

    // MARK: - DeviceContacts JavaScript Bridge

    /// Setup the SecureStorage JavaScript bridge
    private func setupSecureStorageBridge(webView: WKWebView) {
        NSLog("[LinphoneBridge] [STORAGE] Setting up SecureStorage bridge")

        // Add message handler for SecureStorage
        webView.configuration.userContentController.add(self, name: "SecureStorage")

        // Inject JavaScript to extend window.SecureStorage with search settings methods
        // Note: SipPlugin creates window.SecureStorage first, we extend it with additional methods
        let script = """
        (function() {
            var callbackId = 0;
            var callbacks = {};

            // Wait for SecureStorage to be available (SipPlugin creates it)
            function extendSecureStorage() {
                if (!window.SecureStorage) {
                    console.log('[SecureStorage] Not yet available, retrying...');
                    setTimeout(extendSecureStorage, 100);
                    return;
                }

                // Check if already extended
                if (window.SecureStorage._linphoneBridgeExtended) {
                    console.log('[SecureStorage] Already extended by LinphoneBridge');
                    return;
                }

                console.log('[SecureStorage] Extending with LinphoneBridge methods...');

                window.SecureStorage._linphoneBridgeExtended = true;
                window.SecureStorage._lbCallbacks = callbacks;
                window.SecureStorage._lbCallbackId = callbackId;

                window.SecureStorage.saveSearchSettings = function(contacts, users, device, lines, departments, speedDials) {
                    console.log('[SecureStorage] saveSearchSettings called:', contacts, users, device, lines, departments, speedDials);
                    return new Promise(function(resolve) {
                        var id = 'lb_' + (++window.SecureStorage._lbCallbackId);
                        window.SecureStorage._lbCallbacks[id] = resolve;
                        window.webkit.messageHandlers.SecureStorage.postMessage({
                            action: 'saveSearchSettings',
                            callbackId: id,
                            searchContacts: contacts,
                            searchUsers: users,
                            searchDevice: device,
                            searchLines: lines,
                            searchDepartments: departments,
                            searchSpeedDials: speedDials
                        });
                    });
                };

                window.SecureStorage.getSearchSettings = function() {
                    return new Promise(function(resolve) {
                        var id = 'lb_' + (++window.SecureStorage._lbCallbackId);
                        window.SecureStorage._lbCallbacks[id] = resolve;
                        window.webkit.messageHandlers.SecureStorage.postMessage({
                            action: 'getSearchSettings',
                            callbackId: id
                        });
                    });
                };

                // Internal: resolve callback for LinphoneBridge methods
                window.SecureStorage._resolveCallback = function(callbackId, result) {
                    if (window.SecureStorage._lbCallbacks[callbackId]) {
                        window.SecureStorage._lbCallbacks[callbackId](result);
                        delete window.SecureStorage._lbCallbacks[callbackId];
                    }
                };

                // Override saveLanguage to sync with native iOS LocalizedStrings
                var originalSaveLanguage = window.SecureStorage.saveLanguage;
                window.SecureStorage.saveLanguage = function(language) {
                    console.log('[SecureStorage] saveLanguage intercepted:', language);
                    // Call native handler to update iOS LocalizedStrings cache
                    var id = 'lb_' + (++window.SecureStorage._lbCallbackId);
                    window.SecureStorage._lbCallbacks[id] = function() {};
                    window.webkit.messageHandlers.SecureStorage.postMessage({
                        action: 'saveLanguage',
                        callbackId: id,
                        language: language
                    });
                    // Also call original implementation (Tauri SecureStorage)
                    if (originalSaveLanguage) {
                        return originalSaveLanguage.call(window.SecureStorage, language);
                    }
                    return true;
                };

                // Override saveTheme to sync with native iOS ThemeHelper
                var originalSaveTheme = window.SecureStorage.saveTheme;
                window.SecureStorage.saveTheme = function(theme) {
                    console.log('[SecureStorage] saveTheme intercepted:', theme);
                    // Call native handler to update iOS theme
                    var id = 'lb_' + (++window.SecureStorage._lbCallbackId);
                    window.SecureStorage._lbCallbacks[id] = function() {};
                    window.webkit.messageHandlers.SecureStorage.postMessage({
                        action: 'saveTheme',
                        callbackId: id,
                        theme: theme
                    });
                    // Also call original implementation (Tauri SecureStorage)
                    if (originalSaveTheme) {
                        return originalSaveTheme.call(window.SecureStorage, theme);
                    }
                    return true;
                };

                // Override getAndClearCallHistory to also clear missed calls badge
                var originalGetAndClearCallHistory = window.SecureStorage.getAndClearCallHistory;
                window.SecureStorage.getAndClearCallHistory = function() {
                    console.log('[SecureStorage] getAndClearCallHistory intercepted');
                    // Clear missed calls badge on native side
                    var id = 'lb_' + (++window.SecureStorage._lbCallbackId);
                    window.SecureStorage._lbCallbacks[id] = function() {};
                    window.webkit.messageHandlers.SecureStorage.postMessage({
                        action: 'clearMissedCalls',
                        callbackId: id
                    });
                    // Call original implementation
                    if (originalGetAndClearCallHistory) {
                        return originalGetAndClearCallHistory.call(window.SecureStorage);
                    }
                    return '[]';
                };

                // Override saveLinphoneSettings to save codec settings to iOS Keychain
                var originalSaveLinphoneSettings = window.SecureStorage.saveLinphoneSettings;
                window.SecureStorage.saveLinphoneSettings = function(settingsJson) {
                    console.log('[SecureStorage] saveLinphoneSettings intercepted');
                    // Save to iOS Keychain via native bridge
                    var id = 'lb_' + (++window.SecureStorage._lbCallbackId);
                    window.SecureStorage._lbCallbacks[id] = function() {};
                    window.webkit.messageHandlers.SecureStorage.postMessage({
                        action: 'saveLinphoneSettings',
                        callbackId: id,
                        settingsJson: settingsJson
                    });
                    // Also call original implementation (Tauri SecureStorage)
                    if (originalSaveLinphoneSettings) {
                        return originalSaveLinphoneSettings.call(window.SecureStorage, settingsJson);
                    }
                    return true;
                };

                console.log('[SecureStorage] LinphoneBridge extension complete');
            }

            extendSecureStorage();
        })();
        """

        let userScript = WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        webView.configuration.userContentController.addUserScript(userScript)

        NSLog("[LinphoneBridge] [STORAGE] SecureStorage bridge setup complete")
    }

    /// Setup the DeviceContacts JavaScript bridge for contact search
    private func setupDeviceContactsBridge(webView: WKWebView) {
        NSLog("[LinphoneBridge] [CONTACTS] Setting up DeviceContacts bridge")

        // Add message handler for DeviceContacts
        webView.configuration.userContentController.add(self, name: "DeviceContacts")

        // Inject JavaScript to create window.DeviceContacts
        let script = """
        (function() {
            if (window.DeviceContacts) {
                console.log('[DeviceContacts] Already initialized');
                return;
            }

            var callbackId = 0;
            var callbacks = {};

            window.DeviceContacts = {
                hasPermission: function() {
                    console.log('[DeviceContacts] hasPermission() called');
                    return new Promise(function(resolve) {
                        var id = 'cb_' + (++callbackId);
                        callbacks[id] = resolve;
                        window.webkit.messageHandlers.DeviceContacts.postMessage({
                            action: 'hasPermission',
                            callbackId: id
                        });
                    });
                },

                requestPermission: function() {
                    console.log('[DeviceContacts] requestPermission() called');
                    return new Promise(function(resolve) {
                        var id = 'cb_' + (++callbackId);
                        callbacks[id] = resolve;
                        window.webkit.messageHandlers.DeviceContacts.postMessage({
                            action: 'requestPermission',
                            callbackId: id
                        });
                    });
                },

                searchContacts: function(query, limit) {
                    console.log('[DeviceContacts] searchContacts() called - query:', query, 'limit:', limit);
                    return new Promise(function(resolve) {
                        var id = 'cb_' + (++callbackId);
                        callbacks[id] = function(result) {
                            console.log('[DeviceContacts] searchContacts result:', result ? result.length : 0, 'contacts');
                            resolve(result);
                        };
                        window.webkit.messageHandlers.DeviceContacts.postMessage({
                            action: 'searchContacts',
                            callbackId: id,
                            query: query || '',
                            limit: limit || 50
                        });
                    });
                },

                // Synchronous version for compatibility with Android
                // Returns JSON string directly (blocking call via sync XHR not possible, returns cached or empty)
                searchContactsSync: function(query, limit) {
                    console.warn('[DeviceContacts] searchContactsSync not supported on iOS, use searchContacts() Promise instead');
                    return '[]';
                },

                // Internal: resolve callback
                _resolveCallback: function(callbackId, result) {
                    console.log('[DeviceContacts] _resolveCallback:', callbackId, 'result type:', typeof result);
                    if (callbacks[callbackId]) {
                        callbacks[callbackId](result);
                        delete callbacks[callbackId];
                    } else {
                        console.warn('[DeviceContacts] No callback found for:', callbackId);
                    }
                }
            };

            console.log('[DeviceContacts] Bridge initialized - window.DeviceContacts:', typeof window.DeviceContacts);
        })();
        """

        let userScript = WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        webView.configuration.userContentController.addUserScript(userScript)

        NSLog("[LinphoneBridge] [CONTACTS] DeviceContacts bridge setup complete")
    }

    @objc private func handleWebViewReady(_ notification: Notification) {
        guard let webView = notification.userInfo?["webView"] as? WKWebView else {
            NSLog("[LinphoneBridge] handleWebViewReady: no webView in notification")
            return
        }
        self.webView = webView
        NSLog("[LinphoneBridge] WebView reference received, initializing Linphone")

        // Set webview and window background colors for safe area
        setupSafeAreaBackgrounds(webView: webView)

        // Setup JavaScript bridges
        setupSecureStorageBridge(webView: webView)
        setupDeviceContactsBridge(webView: webView)

        // Initialize Linphone Core and managers
        // Note: PushKit is already registered in init() for immediate push handling
        LinphoneManager.shared.initialize()
        LinphoneManager.shared.delegate = self
        CallKitManager.shared.delegate = self
        NSLog("[LinphoneBridge] Linphone managers initialized")

        // Dispatch pending URL scheme call if any (from Share Extension)
        dispatchPendingUrlSchemeCallIfNeeded()
    }

    @objc private func handleSipPluginCommand(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let command = userInfo["command"] as? String else {
            NSLog("[LinphoneBridge] handleSipPluginCommand: invalid notification")
            return
        }

        let args = userInfo["args"] as? [String: Any]

        NSLog("[LinphoneBridge] Command received: %@", command)

        switch command {
        case "initCore":
            LinphoneManager.shared.initialize()

        case "registerFromStorage":
            let serverOverride = args?["serverOverride"] as? String
            LinphoneManager.shared.registerAllFromStorage(serverOverride: serverOverride)

        case "unregisterAll":
            LinphoneManager.shared.unregisterAll()

        case "checkAndRegisterLine":
            if LinphoneManager.shared.registeredAccountsCount == 0 {
                LinphoneManager.shared.registerAllFromStorage()
            }

        case "shutdownCore":
            LinphoneManager.shared.shutdown()

        case "makeCall":
            if let number = args?["number"] as? String {
                // Note: SipPlugin converts snake_case from Rust to camelCase
                let lineUsername = args?["lineUsername"] as? String
                let displayName = args?["displayName"] as? String
                let withVideo = args?["withVideo"] as? Bool ?? false
                NSLog("[LinphoneBridge] makeCall: number=\(number), lineUsername=\(lineUsername ?? "nil"), displayName=\(displayName ?? "nil")")
                _ = LinphoneManager.shared.makeCall(number: number, lineUsername: lineUsername, displayName: displayName, withVideo: withVideo)
            }

        case "acceptCall":
            let callId = args?["callId"] as? String
            LinphoneManager.shared.acceptCall(callId: callId)

        case "declineCall":
            let callId = args?["callId"] as? String
            LinphoneManager.shared.declineCall(callId: callId)

        case "terminateCall":
            let callId = args?["callId"] as? String
            LinphoneManager.shared.terminateCall(callId: callId)

        case "pauseCallById":
            let callId = args?["callId"] as? String
            LinphoneManager.shared.pauseCallById(callId: callId)

        case "resumeCallById":
            let callId = args?["callId"] as? String
            LinphoneManager.shared.resumeCallById(callId: callId)

        case "sendDtmf":
            if let digit = args?["digit"] as? String {
                LinphoneManager.shared.sendDtmf(digit)
            }

        case "transferCall":
            if let number = args?["number"] as? String {
                let callId = args?["callId"] as? String
                LinphoneManager.shared.transferCall(to: number, callId: callId)
            }

        case "toggleSpeaker":
            if let enabled = args?["enabled"] as? Bool {
                LinphoneManager.shared.toggleSpeaker(enabled: enabled)
            }

        case "toggleMute":
            if let muted = args?["muted"] as? Bool {
                LinphoneManager.shared.toggleMute(muted: muted)
            }

        case "requestRegistrationStates":
            LinphoneManager.shared.broadcastAllRegistrationStates()

        default:
            print("[LinphoneBridge] Unknown command: \(command)")
        }
    }

    // MARK: - Event Dispatch

    private func dispatchEvent(name: String, detail: [String: Any]) {
        NSLog("[LinphoneBridge] dispatchEvent: \(name)")
        // Send to SipPlugin via NotificationCenter
        NotificationCenter.default.post(
            name: Notification.Name("LinphoneBridgeEvent"),
            object: nil,
            userInfo: [
                "eventName": name,
                "detail": detail
            ]
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }
}

// MARK: - LinphoneManagerDelegate

extension LinphoneBridge: LinphoneManagerDelegate {

    func linphoneManager(_ manager: LinphoneManager, didChangeRegistrationState state: String, forLine lineNumber: String, message: String) {
        NSLog("[LinphoneBridge] Registration state changed: \(state) for \(lineNumber)")
        dispatchEvent(name: "sipRegistrationState", detail: [
            "state": state,
            "message": message,
            "identity": lineNumber
        ])

        // Check for pending calls when registration succeeds
        if state == "Ok" || state == "RegistrationOk" {
            executePendingSiriCallIfNeeded()
            executePendingUrlSchemeCallIfNeeded()
        }
    }

    /// Execute pending Siri call if one exists and accounts are registered
    private func executePendingSiriCallIfNeeded() {
        guard let pending = pendingSiriCall else { return }

        NSLog("[LinphoneBridge] [SIRI] Executing pending call to: \(pending.number)")
        pendingSiriCall = nil

        DispatchQueue.main.async {
            _ = LinphoneManager.shared.makeCall(number: pending.number, displayName: pending.displayName, withVideo: pending.isVideo)
        }
    }

    func linphoneManager(_ manager: LinphoneManager, didFailRegistration error: String) {
        print("[LinphoneBridge] Registration failed: \(error)")
        dispatchEvent(name: "sipRegistrationState", detail: [
            "state": "RegistrationFailed",
            "message": error,
            "identity": ""
        ])
    }

    func linphoneManager(_ manager: LinphoneManager, didReceiveIncomingCall callId: String, from address: String, displayName: String) {
        print("[LinphoneBridge] Incoming call: \(callId)")
        dispatchEvent(name: "incomingCall", detail: [
            "callId": callId,
            "number": address,
            "displayName": displayName
        ])
    }

    func linphoneManager(_ manager: LinphoneManager, didConnectCall callId: String) {
        print("[LinphoneBridge] Call connected: \(callId)")
        dispatchEvent(name: "callConnected", detail: ["callId": callId])
    }

    func linphoneManager(_ manager: LinphoneManager, didEndCall callId: String, duration: Int, reason: String) {
        print("[LinphoneBridge] Call ended: \(callId)")
        dispatchEvent(name: "callEnded", detail: [
            "callId": callId,
            "duration": duration,
            "reason": reason
        ])
        dispatchEvent(name: "callHistoryUpdated", detail: [:])
    }

    func linphoneManager(_ manager: LinphoneManager, didFailCall callId: String, error: String) {
        print("[LinphoneBridge] Call failed: \(callId)")
        dispatchEvent(name: "callFailed", detail: [
            "callId": callId,
            "error": error
        ])
    }

    func linphoneManager(_ manager: LinphoneManager, didChangeCallState state: String, callId: String, remoteAddress: String, remoteName: String) {
        print("[LinphoneBridge] Call state: \(state)")
        dispatchEvent(name: "callState", detail: [
            "state": state,
            "callId": callId,
            "remoteAddress": remoteAddress,
            "remoteName": remoteName
        ])
    }

    func linphoneManager(_ manager: LinphoneManager, didUpdateAudioDevices devices: [String]) {
        dispatchEvent(name: "audioDevicesUpdated", detail: ["devices": devices])
    }

    func linphoneManager(_ manager: LinphoneManager, didReceiveCallError message: String, errorCode: Int) {
        print("[LinphoneBridge] Call error: \(message) (code: \(errorCode))")
        dispatchEvent(name: "callError", detail: [
            "message": message,
            "errorCode": errorCode
        ])
    }

    func linphoneManager(_ manager: LinphoneManager, didSaveCallToHistory callData: [String: Any]) {
        print("[LinphoneBridge] Call saved to history")
        dispatchEvent(name: "callHistoryUpdated", detail: callData)
    }
}

// MARK: - CallKitManagerDelegate

extension LinphoneBridge: CallKitManagerDelegate {

    func callKitManager(_ manager: CallKitManager, didAnswerCall sipCallId: String) {
        NSLog("[LinphoneBridge] didAnswerCall: \(sipCallId) - showing native call UI")

        // Get call info from LinphoneManager (includes avatar URL from Call-Info header)
        // isIncoming: false because call was already answered from CallKit
        if let callInfo = LinphoneManager.shared.getCallInfo(callId: sipCallId) {
            LinphoneManager.shared.showCallUI(
                callId: sipCallId,
                remoteAddress: callInfo.remoteAddress,
                remoteName: callInfo.remoteName,
                isIncoming: false,  // Already answered from CallKit
                isVideo: callInfo.hasVideo,
                avatarUrl: callInfo.avatarUrl
            )
        } else {
            // Fallback: show UI with minimal info
            LinphoneManager.shared.showCallUI(
                callId: sipCallId,
                remoteAddress: sipCallId,
                remoteName: "Unknown",
                isIncoming: false,  // Already answered from CallKit
                isVideo: false,
                avatarUrl: nil
            )
        }

        dispatchEvent(name: "CallAnswered", detail: ["sipCallId": sipCallId])
    }

    func callKitManager(_ manager: CallKitManager, didEndCall sipCallId: String) {
        dispatchEvent(name: "CallEnded", detail: ["sipCallId": sipCallId])
    }

    func callKitManager(_ manager: CallKitManager, didStartCall sipCallId: String) {
        // No event needed
    }

    func callKitManager(_ manager: CallKitManager, didSetHeld held: Bool, forCall sipCallId: String) {
        // Sync CallViewController state (bidirectional)
        LinphoneManager.shared.currentCallViewController?.setHoldState(held, fromCallKit: true)

        dispatchEvent(name: "callHoldChanged", detail: [
            "callId": sipCallId,
            "held": held
        ])
    }

    func callKitManager(_ manager: CallKitManager, didSetMuted muted: Bool, forCall sipCallId: String) {
        NSLog("[LinphoneBridge] didSetMuted: \(muted), callVC: \(LinphoneManager.shared.currentCallViewController != nil)")

        // Sync CallViewController state (bidirectional)
        if let callVC = LinphoneManager.shared.currentCallViewController {
            callVC.setMuteState(muted, fromCallKit: true)
        } else {
            NSLog("[LinphoneBridge] WARNING: currentCallViewController is nil, cannot sync mute state")
        }

        dispatchEvent(name: "callMuteChanged", detail: [
            "callId": sipCallId,
            "muted": muted
        ])
    }

    func callKitManager(_ manager: CallKitManager, didChangeAudioRoute isSpeaker: Bool, forCall sipCallId: String) {
        // Sync CallViewController speaker state (bidirectional)
        LinphoneManager.shared.currentCallViewController?.setSpeakerState(isSpeaker)

        dispatchEvent(name: "audioRouteChanged", detail: [
            "callId": sipCallId,
            "speaker": isSpeaker
        ])
    }
}

// MARK: - PushKitManagerDelegate

extension LinphoneBridge: PushKitManagerDelegate {

    func pushKitManager(_ manager: PushKitManager, didReceiveToken token: String) {
        NSLog("[LinphoneBridge] Received VoIP push token, configuring on LinphoneManager")
        LinphoneManager.shared.setVoIPPushToken(token)
    }

    func pushKitManagerDidInvalidateToken(_ manager: PushKitManager) {
        NSLog("[LinphoneBridge] VoIP push token invalidated")
    }

    func pushKitManager(_ manager: PushKitManager, didReceiveIncomingCall callInfo: VoIPCallInfo) {
        NSLog("[LinphoneBridge] Incoming VoIP push call from: \(callInfo.callerName)")
        // CallKit is already notified by PushKitManager
        // LinphoneManager will handle the SIP INVITE when it arrives
    }
}

// MARK: - Rotation Control

extension LinphoneBridge {

    /// Setup AppDelegate rotation swizzling immediately (highest priority)
    /// Called as soon as AppDelegate is available to prevent any rotation flash
    static func setupAppDelegateRotationSwizzling() {
        guard let appDelegate = UIApplication.shared.delegate,
              let appDelegateClass = object_getClass(appDelegate) else {
            NSLog("[LinphoneBridge] [ROTATION] Could not get AppDelegate class for rotation swizzling")
            return
        }

        swizzleAppDelegateOrientations(appDelegateClass: appDelegateClass)
        NSLog("[LinphoneBridge] [ROTATION] AppDelegate rotation swizzling complete")
    }
}

// MARK: - Siri Integration

extension LinphoneBridge {

    /// Setup Siri integration by swizzling AppDelegate methods
    static func setupSiriIntegration() {
        NSLog("[LinphoneBridge] [SIRI] Setting up Siri integration")
        swizzleAppDelegateMethods()
    }

    /// Swizzle UIApplicationDelegate methods to intercept userActivity from Siri
    private static func swizzleAppDelegateMethods() {
        guard let appDelegate = UIApplication.shared.delegate,
              let appDelegateClass = object_getClass(appDelegate) else {
            NSLog("[LinphoneBridge] [SIRI] Could not get AppDelegate class")
            return
        }

        // Swizzle application(_:continue:restorationHandler:) for Siri
        let originalSelector = #selector(UIApplicationDelegate.application(_:continue:restorationHandler:))
        let swizzledSelector = #selector(LinphoneBridge.swizzled_application(_:continue:restorationHandler:))

        // Check if original method exists
        if let originalMethod = class_getInstanceMethod(appDelegateClass, originalSelector) {
            // Original exists, exchange implementations
            if let swizzledMethod = class_getInstanceMethod(LinphoneBridge.self, swizzledSelector) {
                method_exchangeImplementations(originalMethod, swizzledMethod)
                NSLog("[LinphoneBridge] [SIRI] Swizzled existing continueUserActivity method")
            }
        } else {
            // Original doesn't exist, add our method
            if let swizzledMethod = class_getInstanceMethod(LinphoneBridge.self, swizzledSelector) {
                let types = method_getTypeEncoding(swizzledMethod)
                class_addMethod(appDelegateClass, originalSelector, method_getImplementation(swizzledMethod), types)
                NSLog("[LinphoneBridge] [SIRI] Added continueUserActivity method to AppDelegate")
            }
        }
    }

    /// Track if AppDelegate orientation swizzling is done
    private static var appDelegateOrientationSwizzled = false

    /// Swizzle AppDelegate's supportedInterfaceOrientationsFor method
    /// This has the highest priority according to Apple docs
    private static func swizzleAppDelegateOrientations(appDelegateClass: AnyClass) {
        guard !appDelegateOrientationSwizzled else {
            NSLog("[LinphoneBridge] [ROTATION] AppDelegate orientation already swizzled, skipping")
            return
        }
        appDelegateOrientationSwizzled = true

        let selector = #selector(UIApplicationDelegate.application(_:supportedInterfaceOrientationsFor:))

        // Create implementation block - LOG ALWAYS to verify it's being called
        let block: @convention(block) (AnyObject, UIApplication, UIWindow?) -> UIInterfaceOrientationMask = { _, application, window in
            NSLog("[LinphoneBridge] [ROTATION] ***** AppDelegate orientation check *****")

            // iPad: always allow all orientations
            if UIDevice.current.userInterfaceIdiom == .pad {
                NSLog("[LinphoneBridge] [ROTATION] iPad -> ALL")
                return .all
            }

            // iPhone: check if video call is active
            let callVC = LinphoneManager.shared.currentCallViewController
            let isVideoCall = callVC?.isVideoMode == true

            NSLog("[LinphoneBridge] [ROTATION] iPhone: videoMode=\(isVideoCall) -> returning \(isVideoCall ? "ALL" : "PORTRAIT")")

            return isVideoCall ? .all : .portrait
        }
        let imp = imp_implementationWithBlock(block)
        let types = "Q@:@@"  // UIInterfaceOrientationMask, self, _cmd, UIApplication, UIWindow?

        // Check if method exists
        if let originalMethod = class_getInstanceMethod(appDelegateClass, selector) {
            method_setImplementation(originalMethod, imp)
            NSLog("[LinphoneBridge] [ROTATION] Replaced AppDelegate supportedInterfaceOrientationsFor")
        } else {
            let added = class_addMethod(appDelegateClass, selector, imp, types)
            NSLog("[LinphoneBridge] [ROTATION] Added AppDelegate supportedInterfaceOrientationsFor: \(added)")
        }
    }

    /// Swizzle UIViewController rotation methods to control rotation
    private static var orientationSwizzled = false

    private static func swizzleViewControllerOrientations() {
        guard !orientationSwizzled else { return }
        orientationSwizzled = true

        // Swizzle supportedInterfaceOrientations
        let orientationSelector = #selector(getter: UIViewController.supportedInterfaceOrientations)
        let orientationBlock: @convention(block) (UIViewController) -> UIInterfaceOrientationMask = { viewController in
            return LinphoneBridge.getSupportedOrientations(for: viewController)
        }
        if let originalMethod = class_getInstanceMethod(UIViewController.self, orientationSelector) {
            method_setImplementation(originalMethod, imp_implementationWithBlock(orientationBlock))
            NSLog("[LinphoneBridge] [ROTATION] Swizzled supportedInterfaceOrientations")
        }

        // Swizzle shouldAutorotate
        let autorotateSelector = #selector(getter: UIViewController.shouldAutorotate)
        let autorotateBlock: @convention(block) (UIViewController) -> Bool = { viewController in
            return LinphoneBridge.shouldAutorotate(for: viewController)
        }
        if let originalMethod = class_getInstanceMethod(UIViewController.self, autorotateSelector) {
            method_setImplementation(originalMethod, imp_implementationWithBlock(autorotateBlock))
            NSLog("[LinphoneBridge] [ROTATION] Swizzled shouldAutorotate")
        }

        NSLog("[LinphoneBridge] [ROTATION] Rotation swizzling complete")
    }

    /// Check if autorotation should be allowed
    static func shouldAutorotate(for viewController: UIViewController) -> Bool {
        // CallViewController in video mode allows autorotate
        if let callVC = viewController as? CallViewController {
            return callVC.isVideoMode
        }

        // CallNavigationController delegates to its child
        if viewController is CallNavigationController {
            let isVideoCall = LinphoneManager.shared.currentCallViewController?.isVideoMode == true
            return isVideoCall
        }

        // iPad: always allow
        if UIDevice.current.userInterfaceIdiom == .pad {
            return true
        }

        // iPhone: block rotation for everything else
        return false
    }

    /// Get supported orientations based on device type and video call state
    static func getSupportedOrientations(for viewController: UIViewController) -> UIInterfaceOrientationMask {
        // CallViewController in video mode allows all orientations
        if let callVC = viewController as? CallViewController {
            return callVC.isVideoMode ? .all : .portrait
        }

        // CallNavigationController delegates to its child
        if viewController is CallNavigationController {
            let isVideoCall = LinphoneManager.shared.currentCallViewController?.isVideoMode == true
            return isVideoCall ? .all : .portrait
        }

        // iPad: always allow all orientations
        if UIDevice.current.userInterfaceIdiom == .pad {
            return .all
        }

        // iPhone: portrait only for everything else (webview, etc)
        return .portrait
    }

    /// Setup orientation change observer to force portrait on webview
    private static var orientationObserverSetup = false

    static func setupOrientationObserver() {
        guard !orientationObserverSetup else { return }
        orientationObserverSetup = true

        NotificationCenter.default.addObserver(
            forName: UIDevice.orientationDidChangeNotification,
            object: nil,
            queue: .main
        ) { _ in
            // iPad: don't interfere
            guard UIDevice.current.userInterfaceIdiom != .pad else { return }

            let callVC = LinphoneManager.shared.currentCallViewController
            let isVideoCall = callVC?.isVideoMode == true

            // If video call is active, allow rotation
            if isVideoCall {
                NSLog("[LinphoneBridge] [ROTATION] Observer: video mode active, allowing rotation")
                return
            }

            // Force portrait for webview
            let orientation = UIDevice.current.orientation
            if orientation.isLandscape {
                NSLog("[LinphoneBridge] [ROTATION] Observer: forcing portrait (callVC=\(callVC != nil), isVideoMode=\(callVC?.isVideoMode ?? false))")
                // Force back to portrait
                if #available(iOS 16.0, *) {
                    guard let windowScene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { return }
                    let geometryPreferences = UIWindowScene.GeometryPreferences.iOS(interfaceOrientations: .portrait)
                    windowScene.requestGeometryUpdate(geometryPreferences) { error in
                        // Ignore errors
                    }
                } else {
                    UIDevice.current.setValue(UIInterfaceOrientation.portrait.rawValue, forKey: "orientation")
                }
            }
        }
        NSLog("[LinphoneBridge] [ROTATION] Orientation observer setup")
    }

    /// Swizzled method to handle userActivity from Siri
    @objc dynamic func swizzled_application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        NSLog("[LinphoneBridge] [SIRI] Received userActivity: \(userActivity.activityType)")

        // Handle our Siri call intent
        if userActivity.activityType == "it.duemilanet.visx.startCall" {
            return LinphoneBridge.shared.handleSiriCallIntent(userActivity: userActivity)
        }

        // Handle INStartCallIntent directly (iOS may pass it this way)
        if userActivity.activityType == "INStartCallIntent" {
            return LinphoneBridge.shared.handleSiriCallIntent(userActivity: userActivity)
        }

        // Handle search call history intent
        if userActivity.activityType == "it.duemilanet.visx.searchCallHistory" {
            return LinphoneBridge.shared.handleSearchCallHistoryIntent(userActivity: userActivity)
        }

        // Handle INSearchCallHistoryIntent directly
        if userActivity.activityType == "INSearchCallHistoryIntent" {
            return LinphoneBridge.shared.handleSearchCallHistoryIntent(userActivity: userActivity)
        }

        // Handle hang up call intent
        if userActivity.activityType == "it.duemilanet.visx.hangUpCall" {
            return LinphoneBridge.shared.handleHangUpCallIntent()
        }

        // Handle INHangUpCallIntent directly
        if userActivity.activityType == "INHangUpCallIntent" {
            return LinphoneBridge.shared.handleHangUpCallIntent()
        }

        // Call original implementation if this was swizzled (not added)
        // Since we exchanged implementations, calling self calls the original
        return self.swizzled_application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

    /// Handle the Siri call intent and start the call
    @objc func handleSiriCallIntentWithUserActivity(_ userActivity: NSUserActivity) -> Bool {
        return handleSiriCallIntent(userActivity: userActivity)
    }

    /// Handle the Siri call intent and start the call (internal)
    private func handleSiriCallIntent(userActivity: NSUserActivity) -> Bool {
        NSLog("[LinphoneBridge] [SIRI] Handling call intent")

        guard let userInfo = userActivity.userInfo else {
            NSLog("[LinphoneBridge] [SIRI] No userInfo in activity")
            return false
        }

        // Extract phone number and contact info
        var phoneNumber: String?
        var contactName: String?
        var isVideo = false

        if let number = userInfo["phoneNumber"] as? String {
            phoneNumber = number
            isVideo = userInfo["isVideo"] as? Bool ?? false
            contactName = userInfo["contactName"] as? String
            NSLog("[LinphoneBridge] [SIRI] From userInfo - number: \(number), isVideo: \(isVideo), name: \(contactName ?? "nil")")
        }

        // Try to extract from INStartCallIntent interaction
        if phoneNumber == nil, let interaction = userActivity.interaction,
           let intent = interaction.intent as? INStartCallIntent {
            if let contact = intent.contacts?.first,
               let handle = contact.personHandle?.value {
                phoneNumber = handle
                isVideo = intent.callCapability == .videoCall
                contactName = contact.displayName
                NSLog("[LinphoneBridge] [SIRI] From INStartCallIntent - number: \(handle), isVideo: \(isVideo), name: \(contactName ?? "nil")")
            }
        }

        guard let number = phoneNumber, !number.isEmpty else {
            NSLog("[LinphoneBridge] [SIRI] Could not extract phone number")
            return false
        }

        // Clean phone number (remove formatting characters, keep + only at start)
        let cleanedNumber = cleanPhoneNumber(number)
        NSLog("[LinphoneBridge] [SIRI] Cleaned number: \(number) -> \(cleanedNumber)")

        guard !cleanedNumber.isEmpty else {
            NSLog("[LinphoneBridge] [SIRI] Cleaned number is empty")
            return false
        }

        // Check if any account is registered
        let hasRegisteredAccount = LinphoneManager.shared.hasRegisteredAccount()

        if hasRegisteredAccount {
            // Start the call immediately
            NSLog("[LinphoneBridge] [SIRI] Starting \(isVideo ? "video" : "audio") call to: \(cleanedNumber)")

            DispatchQueue.main.async {
                _ = LinphoneManager.shared.makeCall(number: cleanedNumber, displayName: contactName, withVideo: isVideo)
            }
        } else {
            // Queue the call for when registration completes
            NSLog("[LinphoneBridge] [SIRI] No registered account, queuing call to: \(cleanedNumber)")
            pendingSiriCall = (number: cleanedNumber, displayName: contactName, isVideo: isVideo)
        }

        return true
    }

    /// Handle the Siri hang up call intent
    func handleHangUpCallIntent() -> Bool {
        NSLog("[LinphoneBridge] [SIRI] Handling hang up call intent")

        DispatchQueue.main.async {
            // End the current active call
            LinphoneManager.shared.terminateCall()
            NSLog("[LinphoneBridge] [SIRI] Call terminated via Siri")
        }

        return true
    }

    /// Handle the Siri search call history intent
    func handleSearchCallHistoryIntent(userActivity: NSUserActivity) -> Bool {
        NSLog("[LinphoneBridge] [SIRI] Handling search call history intent")

        let userInfo = userActivity.userInfo ?? [:]

        // Extract search parameters
        let callType = userInfo["callType"] as? String ?? "all"
        let recipient = userInfo["recipient"] as? String
        let startDate = userInfo["startDate"] as? TimeInterval
        let endDate = userInfo["endDate"] as? TimeInterval

        NSLog("[LinphoneBridge] [SIRI] Search params - type: \(callType), recipient: \(recipient ?? "any")")

        // Send event to frontend to show call history with filters
        DispatchQueue.main.async {
            var params: [String: Any] = ["callType": callType]
            if let recipient = recipient {
                params["recipient"] = recipient
            }
            if let startDate = startDate {
                params["startDate"] = startDate
            }
            if let endDate = endDate {
                params["endDate"] = endDate
            }

            // Broadcast to frontend to navigate to call history
            self.broadcastToFrontend(
                event: "siri_search_call_history",
                data: params
            )
        }

        return true
    }

    /// Broadcast event to frontend via JavaScript
    func broadcastToFrontend(event: String, data: [String: Any]) {
        guard let webView = webView else {
            NSLog("[LinphoneBridge] broadcastToFrontend: WebView not available")
            return
        }

        do {
            let jsonData = try JSONSerialization.data(withJSONObject: data, options: [])
            let jsonString = String(data: jsonData, encoding: .utf8) ?? "{}"

            let script = "window.dispatchEvent(new CustomEvent('\(event)', { detail: \(jsonString) }));"

            DispatchQueue.main.async {
                webView.evaluateJavaScript(script) { _, error in
                    if let error = error {
                        NSLog("[LinphoneBridge] broadcastToFrontend error: \(error)")
                    }
                }
            }
        } catch {
            NSLog("[LinphoneBridge] broadcastToFrontend JSON error: \(error)")
        }
    }

    // MARK: - Phone Number Cleaning

    /// Clean phone number by removing formatting characters
    /// Keeps only digits and + (only at the beginning)
    private func cleanPhoneNumber(_ number: String) -> String {
        var result = ""

        // First decode URL encoded characters (e.g., %20 for space)
        let decoded = number.removingPercentEncoding ?? number
        let trimmed = decoded.trimmingCharacters(in: .whitespacesAndNewlines)

        for (index, char) in trimmed.enumerated() {
            if char.isNumber {
                result.append(char)
            } else if char == "+" && index == 0 {
                result.append(char)
            }
            // Skip spaces, dashes, dots, parentheses, slashes, etc.
        }

        return result
    }

    // MARK: - URL Scheme Handler (Share Extension)

    /// Handle URL scheme from Share Extension
    /// Format: visx://call?number=XXXXX
    @objc func handleOpenURL(_ url: URL) -> Bool {
        NSLog("[LinphoneBridge] [URL_SCHEME] Received URL: \(url.absoluteString)")

        guard url.scheme == "visx" else {
            NSLog("[LinphoneBridge] [URL_SCHEME] Unknown scheme: \(url.scheme ?? "nil")")
            return false
        }

        guard url.host == "call" else {
            NSLog("[LinphoneBridge] [URL_SCHEME] Unknown host: \(url.host ?? "nil")")
            return false
        }

        // Extract phone number from query string
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let queryItems = components.queryItems,
              let numberItem = queryItems.first(where: { $0.name == "number" }),
              let rawNumber = numberItem.value,
              !rawNumber.isEmpty else {
            NSLog("[LinphoneBridge] [URL_SCHEME] No phone number in URL")
            return false
        }

        // Clean phone number (remove formatting characters, keep + only at start)
        let phoneNumber = cleanPhoneNumber(rawNumber)
        NSLog("[LinphoneBridge] [URL_SCHEME] Phone number cleaned: \(rawNumber) -> \(phoneNumber)")

        guard !phoneNumber.isEmpty else {
            NSLog("[LinphoneBridge] [URL_SCHEME] Cleaned number is empty")
            return false
        }

        // Save the phone number as pending
        pendingUrlSchemeCall = phoneNumber

        // Check if we can execute immediately (WebView ready + SIP registered)
        let isRegistered = LinphoneManager.shared.hasRegisteredAccount()
        NSLog("[LinphoneBridge] [URL_SCHEME] WebView ready: \(webView != nil), SIP registered: \(isRegistered)")

        if webView != nil && isRegistered {
            // Ready to call immediately
            executePendingUrlSchemeCallIfNeeded()
        } else {
            NSLog("[LinphoneBridge] [URL_SCHEME] Waiting for WebView and/or SIP registration")
        }

        return true
    }

    /// Send telIntent event to WebView (matching Android behavior)
    private func sendTelIntentToWebView(_ phoneNumber: String) {
        NSLog("[LinphoneBridge] [URL_SCHEME] Sending telIntent to WebView: \(phoneNumber)")
        broadcastToFrontend(event: "telIntent", data: ["phoneNumber": phoneNumber])
    }

    /// Execute pending URL scheme call if WebView is ready
    private func executePendingUrlSchemeCallIfNeeded() {
        guard let phoneNumber = pendingUrlSchemeCall else { return }
        guard webView != nil else {
            NSLog("[LinphoneBridge] [URL_SCHEME] Cannot execute pending call - WebView not ready")
            return
        }

        pendingUrlSchemeCall = nil
        NSLog("[LinphoneBridge] [URL_SCHEME] Executing pending call: \(phoneNumber)")
        sendTelIntentToWebView(phoneNumber)
    }

    /// Called when WebView becomes available to dispatch pending URL scheme call
    func dispatchPendingUrlSchemeCallIfNeeded() {
        guard pendingUrlSchemeCall != nil else { return }
        let isRegistered = LinphoneManager.shared.hasRegisteredAccount()
        NSLog("[LinphoneBridge] [URL_SCHEME] WebView ready, SIP registered: \(isRegistered)")
        if isRegistered {
            executePendingUrlSchemeCallIfNeeded()
        }
    }
}

// MARK: - WKScriptMessageHandler (DeviceContacts Bridge)

extension LinphoneBridge: WKScriptMessageHandler {

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Handle SecureStorage messages
        if message.name == "SecureStorage" {
            handleSecureStorageMessage(message)
            return
        }

        // Handle DeviceContacts messages
        guard message.name == "DeviceContacts" else { return }

        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String,
              let callbackId = body["callbackId"] as? String else {
            NSLog("[LinphoneBridge] [CONTACTS] Invalid message format")
            return
        }

        NSLog("[LinphoneBridge] [CONTACTS] Received action: \(action), callbackId: \(callbackId)")

        switch action {
        case "hasPermission":
            let hasPermission = DeviceContactsHelper.shared.hasContactsPermission()
            resolveCallback(callbackId: callbackId, result: hasPermission)

        case "requestPermission":
            DeviceContactsHelper.shared.requestContactsPermission { [weak self] granted in
                self?.resolveCallback(callbackId: callbackId, result: granted)
            }

        case "searchContacts":
            let query = body["query"] as? String ?? ""
            let limit = body["limit"] as? Int ?? 50
            NSLog("[LinphoneBridge] [CONTACTS] searchContacts: query='\(query)', limit=\(limit)")

            // Check permission and request if needed, then search
            let hasPermission = DeviceContactsHelper.shared.hasContactsPermission()
            NSLog("[LinphoneBridge] [CONTACTS] hasPermission=\(hasPermission)")

            if hasPermission {
                // Permission granted, search directly
                DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                    let results = DeviceContactsHelper.shared.searchContacts(query: query, limit: limit)
                    NSLog("[LinphoneBridge] [CONTACTS] Search completed: \(results.count) results")
                    let dictArray = results.map { $0.toDictionary() }
                    DispatchQueue.main.async {
                        NSLog("[LinphoneBridge] [CONTACTS] Resolving callback \(callbackId) with \(dictArray.count) results")
                        self?.resolveCallback(callbackId: callbackId, result: dictArray)
                    }
                }
            } else {
                // Request permission first, then search
                NSLog("[LinphoneBridge] [CONTACTS] Requesting permission before search")
                DeviceContactsHelper.shared.requestContactsPermission { [weak self] granted in
                    NSLog("[LinphoneBridge] [CONTACTS] Permission request result: \(granted)")
                    if granted {
                        DispatchQueue.global(qos: .userInitiated).async {
                            let results = DeviceContactsHelper.shared.searchContacts(query: query, limit: limit)
                            NSLog("[LinphoneBridge] [CONTACTS] Search completed: \(results.count) results")
                            let dictArray = results.map { $0.toDictionary() }
                            DispatchQueue.main.async {
                                NSLog("[LinphoneBridge] [CONTACTS] Resolving callback \(callbackId) with \(dictArray.count) results")
                                self?.resolveCallback(callbackId: callbackId, result: dictArray)
                            }
                        }
                    } else {
                        NSLog("[LinphoneBridge] [CONTACTS] Permission denied, returning empty array")
                        self?.resolveCallback(callbackId: callbackId, result: [])
                    }
                }
            }

        default:
            NSLog("[LinphoneBridge] [CONTACTS] Unknown action: \(action)")
            resolveCallback(callbackId: callbackId, result: nil)
        }
    }

    /// Resolve JavaScript callback with result (DeviceContacts)
    private func resolveCallback(callbackId: String, result: Any?) {
        guard let webView = webView else { return }

        var jsResult: String
        if let result = result {
            do {
                if let boolResult = result as? Bool {
                    jsResult = boolResult ? "true" : "false"
                } else {
                    let jsonData = try JSONSerialization.data(withJSONObject: result, options: [])
                    jsResult = String(data: jsonData, encoding: .utf8) ?? "null"
                }
            } catch {
                jsResult = "null"
            }
        } else {
            jsResult = "null"
        }

        let script = "window.DeviceContacts._resolveCallback('\(callbackId)', \(jsResult));"

        DispatchQueue.main.async {
            webView.evaluateJavaScript(script) { _, error in
                if let error = error {
                    NSLog("[LinphoneBridge] [CONTACTS] Callback error: \(error)")
                }
            }
        }
    }

    // MARK: - SecureStorage Message Handler

    private func handleSecureStorageMessage(_ message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String,
              let callbackId = body["callbackId"] as? String else {
            NSLog("[LinphoneBridge] [STORAGE] Invalid message format")
            return
        }

        NSLog("[LinphoneBridge] [STORAGE] Received action: \(action), callbackId: \(callbackId)")

        switch action {
        case "saveSearchSettings":
            let searchContacts = body["searchContacts"] as? Bool ?? true
            let searchUsers = body["searchUsers"] as? Bool ?? true
            let searchDevice = body["searchDevice"] as? Bool ?? true
            let searchLines = body["searchLines"] as? Bool ?? true
            let searchDepartments = body["searchDepartments"] as? Bool ?? true
            let searchSpeedDials = body["searchSpeedDials"] as? Bool ?? true

            let success = KeychainManager.shared.saveSearchSettings(
                searchContacts: searchContacts,
                searchUsers: searchUsers,
                searchDevice: searchDevice,
                searchLines: searchLines,
                searchDepartments: searchDepartments,
                searchSpeedDials: searchSpeedDials
            )
            resolveSecureStorageCallback(callbackId: callbackId, result: success)

        case "getSearchSettings":
            let settingsJson = KeychainManager.shared.getSearchSettings()
            // Parse JSON to return as object
            if let data = settingsJson.data(using: .utf8),
               let settings = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                resolveSecureStorageCallback(callbackId: callbackId, result: settings)
            } else {
                resolveSecureStorageCallback(callbackId: callbackId, result: nil)
            }

        case "saveLinphoneSettings":
            let settingsJson = body["settingsJson"] as? String ?? ""
            let success = KeychainManager.shared.saveLinphoneSettings(settingsJson)
            if success {
                // Apply settings to Linphone Core immediately
                LinphoneManager.shared.applyLinphoneSettings()
            }
            resolveSecureStorageCallback(callbackId: callbackId, result: success)

        case "saveLanguage":
            let language = body["language"] as? String ?? "it"
            NSLog("[LinphoneBridge] [STORAGE] Saving language: \(language)")
            let success = KeychainManager.shared.saveLanguage(language)
            if success {
                // Clear LocalizedStrings cache so it picks up the new language
                LocalizedStrings.shared.clearCache()
            }
            resolveSecureStorageCallback(callbackId: callbackId, result: success)

        case "saveTheme":
            let theme = body["theme"] as? String ?? "dark"
            NSLog("[LinphoneBridge] [STORAGE] Saving theme: \(theme)")
            let success = KeychainManager.shared.saveTheme(theme)
            // ThemeHelper reads from KeychainManager on each getColors() call, so no cache to clear
            // Notify to update window background color for safe areas
            NotificationCenter.default.post(name: NSNotification.Name("ThemeChanged"), object: nil)
            resolveSecureStorageCallback(callbackId: callbackId, result: success)

        case "clearMissedCalls":
            NSLog("[LinphoneBridge] [STORAGE] Clearing missed calls badge")
            _ = KeychainManager.shared.clearMissedCallCount()
            // Clear app badge
            DispatchQueue.main.async {
                if #available(iOS 16.0, *) {
                    UNUserNotificationCenter.current().setBadgeCount(0) { error in
                        if let error = error {
                            NSLog("[LinphoneBridge] [STORAGE] Failed to clear badge: \(error.localizedDescription)")
                        }
                    }
                } else {
                    UIApplication.shared.applicationIconBadgeNumber = 0
                }
                // Also remove any pending missed call notifications
                UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [])
            }
            resolveSecureStorageCallback(callbackId: callbackId, result: true)

        default:
            NSLog("[LinphoneBridge] [STORAGE] Unknown action: \(action)")
            resolveSecureStorageCallback(callbackId: callbackId, result: nil)
        }
    }

    /// Resolve JavaScript callback with result (SecureStorage)
    private func resolveSecureStorageCallback(callbackId: String, result: Any?) {
        guard let webView = webView else { return }

        var jsResult: String
        if let result = result {
            if let boolResult = result as? Bool {
                jsResult = boolResult ? "true" : "false"
            } else if let dictResult = result as? [String: Any] {
                if let jsonData = try? JSONSerialization.data(withJSONObject: dictResult),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    jsResult = jsonString
                } else {
                    jsResult = "null"
                }
            } else {
                jsResult = "null"
            }
        } else {
            jsResult = "null"
        }

        let script = "window.SecureStorage._resolveCallback('\(callbackId)', \(jsResult));"

        DispatchQueue.main.async {
            webView.evaluateJavaScript(script) { _, error in
                if let error = error {
                    NSLog("[LinphoneBridge] [STORAGE] Callback error: \(error)")
                }
            }
        }
    }
}
