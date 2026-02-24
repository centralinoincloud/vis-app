import Foundation
import AppKit
import WebKit

/// LinphoneBridge for macOS
/// This is a placeholder for future macOS implementation.
///
/// Key differences from iOS:
/// - Uses AppKit instead of UIKit
/// - No CallKit (must implement custom call UI)
/// - No PushKit (use regular push notifications)
/// - Different window management
///
/// TODO: Implement when ready for macOS support
class LinphoneBridgeMacOS: NSObject {

    static let shared = LinphoneBridgeMacOS()

    private override init() {
        super.init()
        NSLog("[LinphoneBridge-macOS] Placeholder initialized")
    }

    // MARK: - WebView Integration

    func setupBridge(webView: WKWebView) {
        NSLog("[LinphoneBridge-macOS] TODO: Setup WebView bridge")
        // TODO: Implement WebView message handlers for macOS
    }

    // MARK: - Call Management (without CallKit)

    func startCall(number: String, isVideo: Bool = false) {
        NSLog("[LinphoneBridge-macOS] TODO: Start call to \(number)")
        // TODO: Implement call without CallKit
        // - Show custom call window
        // - Use LinphoneManager for SIP
    }

    func handleIncomingCall(callId: String, callerName: String) {
        NSLog("[LinphoneBridge-macOS] TODO: Handle incoming call from \(callerName)")
        // TODO: Implement incoming call handling
        // - Show notification
        // - Show custom incoming call window
    }

    // MARK: - Notifications (without PushKit)

    func registerForNotifications() {
        NSLog("[LinphoneBridge-macOS] TODO: Register for push notifications")
        // TODO: Use UNUserNotificationCenter for macOS
        // Note: VoIP push (PushKit) is not available on macOS
    }
}
