import Foundation
import PushKit
import UIKit

/// PushKit Manager for VoIP Push Notifications
/// Handles VoIP push registration and incoming call notifications
class PushKitManager: NSObject {

    // MARK: - Singleton

    static let shared = PushKitManager()

    // MARK: - PushKit

    private var voipRegistry: PKPushRegistry?
    private var pushToken: String?

    // MARK: - Callbacks

    weak var delegate: PushKitManagerDelegate? {
        didSet {
            // If we already have a token, notify the new delegate immediately
            if let token = pushToken, delegate != nil {
                print("[PushKitManager] Notifying new delegate of existing token")
                delegate?.pushKitManager(self, didReceiveToken: token)
            }
        }
    }

    // MARK: - Initialization

    private override init() {
        super.init()
    }

    /// Start VoIP push registration
    /// Must be called early in app lifecycle
    func registerForVoIPPush() {
        NSLog("[PushKitManager] Registering for VoIP push...")

        voipRegistry = PKPushRegistry(queue: .main)
        voipRegistry?.delegate = self
        voipRegistry?.desiredPushTypes = [.voIP]
    }

    /// Get current push token
    func getPushToken() -> String? {
        return pushToken
    }

    /// Check if registered for VoIP push
    func isRegistered() -> Bool {
        return pushToken != nil
    }
}

// MARK: - PKPushRegistryDelegate

extension PushKitManager: PKPushRegistryDelegate {

    /// Called when push token is updated
    func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        guard type == .voIP else { return }

        let token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        pushToken = token

        NSLog("[PushKitManager] VoIP push token received: \(token.prefix(20))...")

        delegate?.pushKitManager(self, didReceiveToken: token)
        UserDefaults.standard.set(token, forKey: "voip_push_token")
    }

    /// Called when push token becomes invalid
    func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        guard type == .voIP else { return }

        NSLog("[PushKitManager] VoIP push token invalidated")

        pushToken = nil
        UserDefaults.standard.removeObject(forKey: "voip_push_token")

        delegate?.pushKitManagerDidInvalidateToken(self)
    }

    /// Called when a VoIP push notification is received
    /// CRITICAL: Must report incoming call to CallKit immediately or app will be terminated
    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
        guard type == .voIP else {
            completion()
            return
        }

        NSLog("[PushKitManager] VoIP push received!")
        NSLog("[PushKitManager] Payload: \(payload.dictionaryPayload)")

        let callInfo = parseVoIPPayload(payload.dictionaryPayload)

        // CRITICAL: Must report to CallKit immediately
        NSLog("[PushKitManager] Reporting incoming call to CallKit...")
        reportIncomingCall(callInfo: callInfo) { success in
            if success {
                NSLog("[PushKitManager] Incoming call reported to CallKit successfully")
                self.registerSIPForIncomingCall(callId: callInfo.sipCallId, serverOverride: callInfo.registerServer)
            } else {
                NSLog("[PushKitManager] FAILED to report incoming call to CallKit!")
            }
            completion()
        }
    }

    // MARK: - Payload Parsing

    private func parseVoIPPayload(_ payload: [AnyHashable: Any]) -> VoIPCallInfo {
        var callerId = ""
        var callerName = ""
        var sipCallId = ""
        var callUUID = ""
        var registerServer: String? = nil

        // Try different key formats
        callerId = payload["from-uri"] as? String
            ?? payload["FromUri"] as? String
            ?? payload["from_uri"] as? String
            ?? ""

        callerName = payload["display-name"] as? String
            ?? payload["DisplayName"] as? String
            ?? payload["display_name"] as? String
            ?? ""

        sipCallId = payload["call-id"] as? String
            ?? payload["CallID"] as? String
            ?? payload["call_id"] as? String
            ?? UUID().uuidString

        callUUID = payload["uuid"] as? String
            ?? payload["Uuid"] as? String
            ?? UUID().uuidString

        // Parse custom-payload for registerServer
        // Try "custom-payload" as JSON string first
        if let customPayloadString = payload["custom-payload"] as? String,
           let customPayloadData = customPayloadString.data(using: .utf8),
           let customPayload = try? JSONSerialization.jsonObject(with: customPayloadData) as? [String: Any] {
            registerServer = customPayload["registerServer"] as? String
        }
        // Try "customPayload" as dictionary (camelCase variant)
        else if let customPayload = payload["customPayload"] as? [String: Any] {
            registerServer = customPayload["registerServer"] as? String
        }
        // Try "customPayload" as JSON string (camelCase variant)
        else if let customPayloadString = payload["customPayload"] as? String,
                let customPayloadData = customPayloadString.data(using: .utf8),
                let customPayload = try? JSONSerialization.jsonObject(with: customPayloadData) as? [String: Any] {
            registerServer = customPayload["registerServer"] as? String
        }

        // Check aps dictionary
        if let aps = payload["aps"] as? [String: Any] {
            if callerId.isEmpty {
                callerId = aps["from-uri"] as? String ?? ""
            }
            if callerName.isEmpty {
                callerName = aps["display-name"] as? String ?? ""
            }
        }

        let phoneNumber = extractPhoneNumber(from: callerId)

        NSLog("[PushKitManager] Parsed call info:")
        NSLog("[PushKitManager]   - Caller ID: \(callerId)")
        NSLog("[PushKitManager]   - Caller Name: \(callerName)")
        NSLog("[PushKitManager]   - SIP Call ID: \(sipCallId)")
        NSLog("[PushKitManager]   - Register Server: \(registerServer ?? "none")")

        return VoIPCallInfo(
            callerId: phoneNumber,
            callerName: callerName,
            sipCallId: sipCallId,
            callUUID: callUUID,
            registerServer: registerServer
        )
    }

    private func extractPhoneNumber(from sipUri: String) -> String {
        var uri = sipUri

        if uri.hasPrefix("sip:") {
            uri = String(uri.dropFirst(4))
        }

        if let atIndex = uri.firstIndex(of: "@") {
            uri = String(uri[..<atIndex])
        }

        return uri
    }

    // MARK: - CallKit Integration

    private func reportIncomingCall(callInfo: VoIPCallInfo, completion: @escaping (Bool) -> Void) {
        // PUSH_FLOW: Use reportIncomingCallFromPush which handles timeout
        // If INVITE doesn't arrive within 15s, CallKit will end the call
        CallKitManager.shared.reportIncomingCallFromPush(
            sipCallId: callInfo.sipCallId,
            remoteAddress: callInfo.callerId,
            displayName: callInfo.callerName,
            hasVideo: false,
            completion: completion
        )
    }

    // MARK: - SIP Registration

    private func registerSIPForIncomingCall(callId: String?, serverOverride: String?) {
        // Initialize Linphone if not already done
        if !LinphoneManager.shared.isInitialized {
            LinphoneManager.shared.initialize()
        }

        // SMART_REGISTRATION: Mark this call as push-initiated (like Android)
        // So we know to unregister after the call ends
        LinphoneManager.shared.markNextCallAsPushInitiated()

        // Skip registration if already registered (avoid unnecessary re-registration)
        if LinphoneManager.shared.registeredAccountsCount > 0 {
            NSLog("[PushKitManager] Already registered (\(LinphoneManager.shared.registeredAccountsCount) account(s)), skipping re-registration")
            // Still process push notification to wait for INVITE
            NSLog("[PushKitManager] Processing push notification with callId: \(callId ?? "nil")")
            LinphoneManager.shared.processPushNotification(callId: callId)
            return
        }

        // Extract hostname from server URL if needed
        // Example: wss://k1.centralinoincloud.it:443 -> k1.centralinoincloud.it
        var serverHostname = serverOverride
        if let server = serverOverride {
            if let match = server.range(of: "://([^:/]+)", options: .regularExpression) {
                let fullMatch = server[match]
                // Remove "://" prefix
                if let colonSlashSlash = fullMatch.range(of: "://") {
                    serverHostname = String(fullMatch[colonSlashSlash.upperBound...])
                }
            }
        }

        NSLog("[PushKitManager] Registering SIP with server override: \(serverHostname ?? "none")")
        LinphoneManager.shared.registerAllFromStorage(serverOverride: serverHostname)

        // Process the push notification to ensure Linphone waits for the INVITE
        NSLog("[PushKitManager] Processing push notification with callId: \(callId ?? "nil")")
        LinphoneManager.shared.processPushNotification(callId: callId)
    }
}

// MARK: - VoIP Call Info

struct VoIPCallInfo {
    let callerId: String
    let callerName: String
    let sipCallId: String
    let callUUID: String
    let registerServer: String?
}

// MARK: - Delegate Protocol

protocol PushKitManagerDelegate: AnyObject {
    func pushKitManager(_ manager: PushKitManager, didReceiveToken token: String)
    func pushKitManagerDidInvalidateToken(_ manager: PushKitManager)
    func pushKitManager(_ manager: PushKitManager, didReceiveIncomingCall callInfo: VoIPCallInfo)
}

// MARK: - Default Delegate Implementation

extension PushKitManagerDelegate {
    func pushKitManager(_ manager: PushKitManager, didReceiveToken token: String) {}
    func pushKitManagerDidInvalidateToken(_ manager: PushKitManager) {}
    func pushKitManager(_ manager: PushKitManager, didReceiveIncomingCall callInfo: VoIPCallInfo) {}
}
