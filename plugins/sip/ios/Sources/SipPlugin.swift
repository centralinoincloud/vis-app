import SwiftRs
import Tauri
import UIKit
import WebKit

// MARK: - Response Types

class EmptyResponse: Encodable {}

class BoolResponse: Encodable {
    let success: Bool
    init(_ success: Bool) { self.success = success }
}

class StringResponse: Encodable {
    let value: String
    init(_ value: String) { self.value = value }
}

class BiometricLoginResponse: Encodable {
    let email: String
    let password: String

    init(email: String, password: String) {
        self.email = email
        self.password = password
    }
}

// MARK: - Secure Storage Bridge

/// iOS Secure Storage JavaScript Bridge
/// Handles messages from window.SecureStorage in WebView
class SecureStorageBridge: NSObject, WKScriptMessageHandler {

    weak var webView: WKWebView?

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let method = body["method"] as? String,
              let callbackId = body["callbackId"] as? String else {
            NSLog("[SecureStorageBridge] Invalid message format")
            return
        }

        let args = body["args"] as? [Any] ?? []
        NSLog("[SecureStorageBridge] Method called: \(method)")

        var result: Any = false

        switch method {
        case "saveTokens":
            if args.count >= 2,
               let jwt = args[0] as? String,
               let refresh = args[1] as? String {
                result = KeychainManager.shared.saveTokens(jwtToken: jwt, refreshToken: refresh)
            }

        case "saveCredentials":
            if args.count >= 5,
               let userId = args[0] as? Int,
               let username = args[1] as? String,
               let phonesJson = args[2] as? String,
               let theme = args[3] as? String,
               let language = args[4] as? String {
                result = KeychainManager.shared.saveCredentials(
                    userId: userId,
                    username: username,
                    phonesJson: phonesJson,
                    theme: theme,
                    language: language
                )
            }

        case "getCredentials":
            result = KeychainManager.shared.getCredentials()

        case "hasCredentials":
            result = KeychainManager.shared.hasCredentials()

        case "clearCredentials":
            result = KeychainManager.shared.clearCredentials()

        case "getJwtToken":
            result = KeychainManager.shared.getJwtToken()

        case "getRefreshToken":
            result = KeychainManager.shared.getRefreshToken()

        case "getTheme":
            result = KeychainManager.shared.getTheme()

        case "getLanguage":
            result = KeychainManager.shared.getLanguage()

        case "saveLanguage":
            if args.count >= 1, let language = args[0] as? String {
                result = KeychainManager.shared.saveLanguage(language)
            }

        case "saveLinphoneSettings":
            if args.count >= 1, let settingsJson = args[0] as? String {
                result = KeychainManager.shared.saveLinphoneSettings(settingsJson)
            }

        case "getLinphoneSettings":
            result = KeychainManager.shared.getLinphoneSettings()

        case "addCallToHistory":
            if args.count >= 1, let callJson = args[0] as? String {
                result = KeychainManager.shared.addCallToHistory(callJson)
            }

        case "updateCallInHistory":
            if args.count >= 2,
               let callId = args[0] as? String,
               let updateJson = args[1] as? String {
                result = KeychainManager.shared.updateCallInHistory(callId, updateJson: updateJson)
            }

        case "getCallHistory":
            result = KeychainManager.shared.getCallHistory()

        case "clearCallHistory":
            result = KeychainManager.shared.clearCallHistory()

        case "getAndClearCallHistory":
            result = KeychainManager.shared.getAndClearCallHistory()

        case "hasCallHistory":
            result = KeychainManager.shared.hasCallHistory()

        case "getDebugInfo":
            result = KeychainManager.shared.getDebugInfo()

        default:
            NSLog("[SecureStorageBridge] Unknown method: \(method)")
        }

        sendResult(callbackId: callbackId, result: result)
    }

    private func sendResult(callbackId: String, result: Any) {
        var jsResult: String

        if let boolResult = result as? Bool {
            jsResult = boolResult ? "true" : "false"
        } else if let stringResult = result as? String {
            let escaped = stringResult
                .replacingOccurrences(of: "\\", with: "\\\\")
                .replacingOccurrences(of: "'", with: "\\'")
                .replacingOccurrences(of: "\n", with: "\\n")
                .replacingOccurrences(of: "\r", with: "\\r")
            jsResult = "'\(escaped)'"
        } else {
            jsResult = "null"
        }

        let js = "window.__secureStorageCallbacks['\(callbackId)'](\(jsResult));"

        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(js) { _, error in
                if let error = error {
                    NSLog("[SecureStorageBridge] Error sending result: \(error)")
                }
            }
        }
    }
}

// MARK: - SIP Plugin (Stub)

/// SIP Plugin for iOS - stub implementation
/// Linphone SDK integration is handled by LinphoneBridge in the main Xcode project
/// This plugin provides SecureStorage bridge and routes commands to LinphoneBridge via NotificationCenter
class SipPlugin: Plugin {

    private var secureStorageBridge: SecureStorageBridge?
    private weak var webView: WKWebView?

    // MARK: - Plugin Lifecycle

    @objc override open func load(webview: WKWebView) {
        NSLog("[SipPlugin] WebView loaded, initializing...")

        self.webView = webview

        // Setup SecureStorage bridge
        setupSecureStorageBridge(webview: webview)

        // Setup notification observers for Linphone events
        setupNotificationObservers()

        // Notify LinphoneBridge that WebView is ready
        NotificationCenter.default.post(
            name: Notification.Name("SipPluginWebViewReady"),
            object: nil,
            userInfo: ["webView": webview]
        )

        NSLog("[SipPlugin] Initialization complete")
    }

    // MARK: - SecureStorage Bridge Setup

    private func setupSecureStorageBridge(webview: WKWebView) {
        secureStorageBridge = SecureStorageBridge()
        secureStorageBridge?.webView = webview

        webview.configuration.userContentController.add(secureStorageBridge!, name: "secureStorage")

        let bridgeScript = createSecureStorageBridgeScript()
        let userScript = WKUserScript(
            source: bridgeScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        webview.configuration.userContentController.addUserScript(userScript)

        NSLog("[SipPlugin] SecureStorage bridge injected")
    }

    private func createSecureStorageBridgeScript() -> String {
        return """
        (function() {
            'use strict';

            window.__secureStorageCallbacks = {};
            var callbackCounter = 0;

            var cachedData = {
                credentials: null,
                jwtToken: null,
                refreshToken: null,
                theme: 'light',
                language: 'it',
                linphoneSettings: null,
                callHistory: '[]',
                hasCredentials: false,
                hasCallHistory: false
            };

            function callNative(method, args) {
                var callbackId = 'cb_' + (++callbackCounter);
                return new Promise(function(resolve) {
                    window.__secureStorageCallbacks[callbackId] = function(result) {
                        delete window.__secureStorageCallbacks[callbackId];
                        resolve(result);
                    };
                    window.webkit.messageHandlers.secureStorage.postMessage({
                        method: method,
                        args: args || [],
                        callbackId: callbackId
                    });
                });
            }

            window.SecureStorage = {
                saveTokens: function(jwtToken, refreshToken) {
                    console.log('[iOS SecureStorage] saveTokens called');
                    cachedData.jwtToken = jwtToken;
                    cachedData.refreshToken = refreshToken;
                    callNative('saveTokens', [jwtToken, refreshToken]);
                    return true;
                },

                saveCredentials: function(userId, username, phonesJson, theme, language) {
                    console.log('[iOS SecureStorage] saveCredentials called for user:', username);
                    cachedData.hasCredentials = true;
                    cachedData.theme = theme || 'light';
                    cachedData.language = language || 'it';
                    callNative('saveCredentials', [userId, username, phonesJson, theme || 'light', language || 'it']);
                    return true;
                },

                getCredentials: function() {
                    return cachedData.credentials || '';
                },

                hasCredentials: function() {
                    return cachedData.hasCredentials;
                },

                clearCredentials: function() {
                    cachedData.credentials = null;
                    cachedData.hasCredentials = false;
                    cachedData.jwtToken = null;
                    cachedData.refreshToken = null;
                    callNative('clearCredentials', []);
                    return true;
                },

                getJwtToken: function() { return cachedData.jwtToken || ''; },
                getRefreshToken: function() { return cachedData.refreshToken || ''; },
                getTheme: function() { return cachedData.theme; },
                getLanguage: function() { return cachedData.language; },

                saveLanguage: function(language) {
                    cachedData.language = language;
                    callNative('saveLanguage', [language]);
                    return true;
                },

                saveLinphoneSettings: function(settingsJson) {
                    cachedData.linphoneSettings = settingsJson;
                    callNative('saveLinphoneSettings', [settingsJson]);
                    return true;
                },

                getLinphoneSettings: function() { return cachedData.linphoneSettings || ''; },

                addCallToHistory: function(callJson) {
                    cachedData.hasCallHistory = true;
                    callNative('addCallToHistory', [callJson]);
                    return true;
                },

                updateCallInHistory: function(callId, updateJson) {
                    callNative('updateCallInHistory', [callId, updateJson]);
                    return true;
                },

                getCallHistory: function() {
                    // Always get fresh data from native since native can add calls directly
                    var result = null;
                    callNative('getCallHistory', []).then(function(r) {
                        cachedData.callHistory = r || '[]';
                        cachedData.hasCallHistory = r && r !== '[]';
                    });
                    // Return cached value synchronously for compatibility
                    return cachedData.callHistory;
                },

                clearCallHistory: function() {
                    cachedData.callHistory = '[]';
                    cachedData.hasCallHistory = false;
                    callNative('clearCallHistory', []);
                    return true;
                },

                getAndClearCallHistory: function() {
                    console.log('[iOS SecureStorage] getAndClearCallHistory called');
                    var history = cachedData.callHistory;
                    cachedData.callHistory = '[]';
                    cachedData.hasCallHistory = false;
                    callNative('clearCallHistory', []);
                    return history;
                },

                hasCallHistory: function() {
                    return cachedData.hasCallHistory;
                },

                // SYNC_FIX: Called by native to directly update cache before event dispatch
                // This is necessary because iOS WKWebView doesn't support synchronous JS calls
                // Android doesn't need this because @JavascriptInterface is synchronous
                _updateCache: function(callHistoryJson, hasHistory) {
                    console.log('[iOS SecureStorage] _updateCache called, hasHistory:', hasHistory);
                    cachedData.callHistory = callHistoryJson || '[]';
                    cachedData.hasCallHistory = hasHistory;
                },
                getDebugInfo: function() { return '{}'; }
            };

            // Load initial data
            (function loadInitialData() {
                callNative('hasCredentials', []).then(function(result) {
                    cachedData.hasCredentials = result === true || result === 'true';
                });
                callNative('getCredentials', []).then(function(result) {
                    cachedData.credentials = result || '';
                });
                callNative('getTheme', []).then(function(result) {
                    cachedData.theme = result || 'light';
                });
                callNative('getLanguage', []).then(function(result) {
                    cachedData.language = result || 'it';
                });
                callNative('getJwtToken', []).then(function(result) {
                    cachedData.jwtToken = result || '';
                });
                callNative('getRefreshToken', []).then(function(result) {
                    cachedData.refreshToken = result || '';
                });
                callNative('getLinphoneSettings', []).then(function(result) {
                    cachedData.linphoneSettings = result || '';
                });
                callNative('getCallHistory', []).then(function(result) {
                    cachedData.callHistory = result || '[]';
                    cachedData.hasCallHistory = result && result !== '[]';
                });
            })();

            console.log('[iOS SecureStorage] window.SecureStorage bridge initialized');
        })();
        """
    }

    // MARK: - Notification Observers

    private func setupNotificationObservers() {
        // Listen for events from LinphoneBridge
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleLinphoneEvent(_:)),
            name: Notification.Name("LinphoneBridgeEvent"),
            object: nil
        )
    }

    @objc private func handleLinphoneEvent(_ notification: Notification) {
        NSLog("[SipPlugin] handleLinphoneEvent received")
        guard let userInfo = notification.userInfo,
              let eventName = userInfo["eventName"] as? String,
              let eventDetail = userInfo["detail"] as? [String: Any] else {
            NSLog("[SipPlugin] handleLinphoneEvent: invalid userInfo")
            return
        }

        NSLog("[SipPlugin] handleLinphoneEvent: \(eventName)")
        dispatchEvent(name: eventName, detail: eventDetail)
    }

    // MARK: - WebView Event Dispatch

    private func dispatchEvent(name: String, detail: [String: Any]) {
        NSLog("[SipPlugin] dispatchEvent: \(name)")
        guard let webView = webView else {
            NSLog("[SipPlugin] dispatchEvent: webView is nil")
            return
        }

        guard let jsonData = try? JSONSerialization.data(withJSONObject: detail),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            NSLog("[SipPlugin] dispatchEvent: JSON serialization failed")
            return
        }

        NSLog("[SipPlugin] dispatchEvent JSON: \(jsonString)")

        let escaped = jsonString
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")

        // SYNC_FIX: For callHistoryUpdated, inject call history data directly into cache
        // This ensures Angular sees the updated data when it handles the event
        // Android doesn't need this because @JavascriptInterface methods are synchronous
        var cacheUpdateCode = ""
        if name == "callHistoryUpdated" {
            // Read call history from Keychain and inject it into the JS cache
            let callHistory = KeychainManager.shared.getCallHistory()
            let escapedHistory = callHistory
                .replacingOccurrences(of: "\\", with: "\\\\")
                .replacingOccurrences(of: "'", with: "\\'")
                .replacingOccurrences(of: "\n", with: "\\n")
                .replacingOccurrences(of: "\r", with: "\\r")
            let hasHistory = !callHistory.isEmpty && callHistory != "[]"

            cacheUpdateCode = """
                if (window.SecureStorage && window.SecureStorage._updateCache) {
                    window.SecureStorage._updateCache('\(escapedHistory)', \(hasHistory));
                }
            """
            NSLog("[SipPlugin] Injecting call history into cache: hasHistory=\(hasHistory)")
        }

        let js = """
        (function() {
            try {
                var detail = JSON.parse('\(escaped)');
                \(cacheUpdateCode)
                window.dispatchEvent(new CustomEvent('\(name)', { detail: detail }));
                return 'OK: \(name) - identity=' + (detail.identity || 'none');
            } catch(e) {
                return 'ERROR: ' + e.message;
            }
        })();
        """

        DispatchQueue.main.async {
            webView.evaluateJavaScript(js) { result, error in
                if let error = error {
                    NSLog("[SipPlugin] Error dispatching event: \(error)")
                } else if let result = result as? String {
                    NSLog("[SipPlugin] JS result: \(result)")
                }
            }
        }
    }

    // MARK: - Helper to post commands to LinphoneBridge

    private func postLinphoneCommand(_ command: String, args: [String: Any]? = nil) {
        var userInfo: [String: Any] = ["command": command]
        if let args = args {
            userInfo["args"] = args
        }
        NotificationCenter.default.post(
            name: Notification.Name("SipPluginCommand"),
            object: nil,
            userInfo: userInfo
        )
    }

    // MARK: - Tauri Commands

    /// Initialize Linphone Core
    @objc public func initCore(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] initCore called")
        postLinphoneCommand("initCore")
        invoke.resolve(EmptyResponse())
    }

    /// Register SIP accounts from Keychain storage
    @objc public func registerFromStorage(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] registerFromStorage called")

        struct Args: Decodable {
            let serverOverride: String?
        }

        let args = try? invoke.parseArgs(Args.self)
        postLinphoneCommand("registerFromStorage", args: ["serverOverride": args?.serverOverride as Any])
        invoke.resolve(EmptyResponse())
    }

    /// Unregister all SIP accounts
    @objc public func unregisterAll(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] unregisterAll called")
        postLinphoneCommand("unregisterAll")
        invoke.resolve(EmptyResponse())
    }

    /// Register a single SIP line
    @objc public func registerLine(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] registerLine called")
        postLinphoneCommand("registerFromStorage")
        invoke.resolve(EmptyResponse())
    }

    /// Unregister a single SIP line
    @objc public func unregisterLine(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] unregisterLine called")
        postLinphoneCommand("unregisterAll")
        invoke.resolve(EmptyResponse())
    }

    /// Check and register a line
    @objc public func checkAndRegisterLine(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] checkAndRegisterLine called")
        postLinphoneCommand("checkAndRegisterLine")
        invoke.resolve(StringResponse("registering"))
    }

    /// Shutdown Linphone Core
    @objc public func shutdownCore(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] shutdownCore called")
        postLinphoneCommand("shutdownCore")
        invoke.resolve(EmptyResponse())
    }

    /// Make an outgoing call
    @objc public func makeCall(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] makeCall called")

        struct Args: Decodable {
            let number: String
            let lineUsername: String?
            let displayName: String?
            let withVideo: Bool?

            // Rust/serde sends snake_case by default
            enum CodingKeys: String, CodingKey {
                case number
                case lineUsername = "line_username"
                case displayName = "display_name"
                case withVideo = "with_video"
            }
        }

        let args = try invoke.parseArgs(Args.self)
        NSLog("[SipPlugin] makeCall args: number=\(args.number), lineUsername=\(args.lineUsername ?? "nil"), displayName=\(args.displayName ?? "nil")")
        postLinphoneCommand("makeCall", args: [
            "number": args.number,
            "lineUsername": args.lineUsername as Any,
            "displayName": args.displayName as Any,
            "withVideo": args.withVideo ?? false
        ])
        invoke.resolve(BoolResponse(true))
    }

    /// Accept incoming call
    @objc public func acceptCall(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] acceptCall called")

        struct Args: Decodable {
            let callId: String?
        }

        let args = try? invoke.parseArgs(Args.self)
        postLinphoneCommand("acceptCall", args: ["callId": args?.callId as Any])
        invoke.resolve(EmptyResponse())
    }

    /// Decline incoming call
    @objc public func declineCall(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] declineCall called")

        struct Args: Decodable {
            let callId: String?
        }

        let args = try? invoke.parseArgs(Args.self)
        postLinphoneCommand("declineCall", args: ["callId": args?.callId as Any])
        invoke.resolve(EmptyResponse())
    }

    /// Terminate current call
    @objc public func terminateCall(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] terminateCall called")

        struct Args: Decodable {
            let callId: String?
        }

        let args = try? invoke.parseArgs(Args.self)
        postLinphoneCommand("terminateCall", args: ["callId": args?.callId as Any])
        invoke.resolve(EmptyResponse())
    }

    /// Hold/pause call
    @objc public func holdCall(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] holdCall called")

        struct Args: Decodable {
            let callId: String?
        }

        let args = try? invoke.parseArgs(Args.self)
        postLinphoneCommand("holdCall", args: ["callId": args?.callId as Any])
        invoke.resolve(EmptyResponse())
    }

    /// Resume held call
    @objc public func resumeCall(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] resumeCall called")

        struct Args: Decodable {
            let callId: String?
        }

        let args = try? invoke.parseArgs(Args.self)
        postLinphoneCommand("resumeCall", args: ["callId": args?.callId as Any])
        invoke.resolve(EmptyResponse())
    }

    /// Send DTMF tone
    @objc public func sendDTMF(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] sendDTMF called")

        struct Args: Decodable {
            let digit: String
        }

        let args = try invoke.parseArgs(Args.self)
        postLinphoneCommand("sendDTMF", args: ["digit": args.digit])
        invoke.resolve(EmptyResponse())
    }

    /// Transfer call
    @objc public func transferCall(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] transferCall called")

        struct Args: Decodable {
            let number: String
            let callId: String?
        }

        let args = try invoke.parseArgs(Args.self)
        postLinphoneCommand("transferCall", args: ["number": args.number, "callId": args.callId as Any])
        invoke.resolve(EmptyResponse())
    }

    /// Toggle speaker
    @objc public func toggleSpeaker(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] toggleSpeaker called")

        struct Args: Decodable {
            let enabled: Bool
        }

        let args = try invoke.parseArgs(Args.self)
        postLinphoneCommand("toggleSpeaker", args: ["enabled": args.enabled])
        invoke.resolve(EmptyResponse())
    }

    /// Toggle mute
    @objc public func toggleMute(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] toggleMute called")

        struct Args: Decodable {
            let muted: Bool
        }

        let args = try invoke.parseArgs(Args.self)
        postLinphoneCommand("toggleMute", args: ["muted": args.muted])
        invoke.resolve(EmptyResponse())
    }

    /// Biometric login - authenticates with Face ID/Touch ID and returns stored credentials
    @objc public func biometricLogin(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] biometricLogin called")

        BiometricHelper.shared.authenticateAndGetCredentials { result in
            switch result {
            case .success(let credentials):
                NSLog("[SipPlugin] Biometric login successful for: \(credentials.email)")
                invoke.resolve(BiometricLoginResponse(email: credentials.email, password: credentials.password))

            case .failure(let error):
                NSLog("[SipPlugin] Biometric login failed: \(error.localizedDescription)")
                invoke.reject(error.localizedDescription)
            }
        }
    }

    /// Save biometric credentials for future biometric login
    @objc public func saveBiometricCredentials(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] saveBiometricCredentials called")

        struct Args: Decodable {
            let email: String
            let password: String
        }

        let args = try invoke.parseArgs(Args.self)
        let success = BiometricHelper.shared.saveCredentials(email: args.email, password: args.password)

        NSLog("[SipPlugin] saveBiometricCredentials result: \(success)")
        invoke.resolve(BoolResponse(success))
    }

    /// Check if biometric credentials exist and biometric is available
    @objc public func hasBiometricCredentials(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] hasBiometricCredentials called")
        let hasCredentials = BiometricHelper.shared.hasCredentials()
        NSLog("[SipPlugin] hasBiometricCredentials result: \(hasCredentials)")
        invoke.resolve(BoolResponse(hasCredentials))
    }

    /// Clear biometric credentials (used on logout or to reset biometric login)
    @objc public func clearBiometricCredentials(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] clearBiometricCredentials called")
        let success = BiometricHelper.shared.clearCredentials()
        NSLog("[SipPlugin] clearBiometricCredentials result: \(success)")
        invoke.resolve(BoolResponse(success))
    }

    /// Request current registration states
    @objc public func requestRegistrationStates(_ invoke: Invoke) throws {
        NSLog("[SipPlugin] requestRegistrationStates called")
        postLinphoneCommand("requestRegistrationStates")
        invoke.resolve(EmptyResponse())
    }

    /// Get device friendly name (UIDevice.current.name)
    @objc public func getDeviceName(_ invoke: Invoke) throws {
        let deviceName = UIDevice.current.name
        NSLog("[SipPlugin] getDeviceName: \(deviceName)")
        invoke.resolve(StringResponse(deviceName))
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }
}

// MARK: - Plugin Init

@_cdecl("init_plugin_sip")
func initPlugin() -> Plugin {
    NSLog("[SipPlugin] init_plugin_sip called")
    return SipPlugin()
}
