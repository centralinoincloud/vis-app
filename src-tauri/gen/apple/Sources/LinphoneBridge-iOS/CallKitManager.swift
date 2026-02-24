import Foundation
import CallKit
import AVFoundation
import UIKit

// PENDING_ACTION: Track user action before INVITE arrives
// Defined at file level so LinphoneManager can access it
enum PendingAction {
    case none
    case answer
    case decline
}

/// CallKit Manager for iOS
/// Handles system call UI, audio routing, and call management
class CallKitManager: NSObject {

    // MARK: - Singleton

    static let shared = CallKitManager()

    // MARK: - CallKit Components

    private let callController = CXCallController()
    private var provider: CXProvider?

    // MARK: - Call Tracking

    private var activeCallUUIDs: [String: UUID] = [:]  // sipCallId -> UUID
    private var pendingCallInfo: [UUID: CallInfo] = [:] // UUID -> call info

    // PUSH_INVITE_FIX: Track pending push call waiting for INVITE
    // When push arrives, we report to CallKit with a placeholder sipCallId
    // When real INVITE arrives, we update the mapping
    private var pendingPushUUID: UUID?
    private var pendingPushSipCallId: String?  // sipCallId from push (may differ from INVITE)
    private var pendingPushTimeout: Timer?
    private let pushTimeoutSeconds: TimeInterval = 5.0

    private var pendingAction: PendingAction = .none

    // DIDACTIVATE_FIX: Track calls waiting for didActivate before accepting
    // CallKit MUST call didActivate before we can accept the SIP call
    // Otherwise audio session is not active and call fails
    private var pendingAnswerCallId: String?

    struct CallInfo {
        let sipCallId: String
        let remoteAddress: String
        let displayName: String
        let isIncoming: Bool
        let hasVideo: Bool
    }

    // MARK: - Callbacks

    weak var delegate: CallKitManagerDelegate?

    // MARK: - Initialization

    private override init() {
        super.init()
        setupProvider()
        setupAudioRouteObserver()
    }

    // MARK: - Audio Route Observer

    private func setupAudioRouteObserver() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioRouteChange),
            name: AVAudioSession.routeChangeNotification,
            object: nil
        )
    }

    @objc private func handleAudioRouteChange(_ notification: Notification) {
        let session = AVAudioSession.sharedInstance()
        let currentRoute = session.currentRoute
        let isSpeaker = currentRoute.outputs.contains { $0.portType == .builtInSpeaker }
        NSLog("[CallKitManager] Audio route changed, speaker: \(isSpeaker)")

        // Notify delegate for any active call
        if let sipCallId = activeCallUUIDs.keys.first {
            delegate?.callKitManager(self, didChangeAudioRoute: isSpeaker, forCall: sipCallId)
        }
    }

    private func setupProvider() {
        let config = CXProviderConfiguration()
        // localizedName is read-only in iOS 14+, derived from app bundle name
        config.supportsVideo = true
        // MULTIPLE_CALLS: Allow multiple calls per group (hold + active + conference)
        // Setting to 1 caused CallKit to auto-end held calls when new call connected
        config.maximumCallsPerCallGroup = 10
        config.maximumCallGroups = 2
        config.supportedHandleTypes = [.phoneNumber, .generic]
        config.includesCallsInRecents = true
        // Use system default ringtone (ringtone.wav file doesn't exist in bundle)
        // config.ringtoneSound = "ringtone.wav"

        // Set app icon for CallKit UI button
        if let iconImage = loadCallKitIcon() {
            config.iconTemplateImageData = iconImage.pngData()
            NSLog("[CallKitManager] Icon template set for CallKit")
        }

        provider = CXProvider(configuration: config)
        provider?.setDelegate(self, queue: nil)

        NSLog("[CallKitManager] Provider configured - maximumCallsPerCallGroup=\(config.maximumCallsPerCallGroup), maximumCallGroups=\(config.maximumCallGroups)")
    }

    /// Load icon for CallKit UI (40x40pt template image)
    private func loadCallKitIcon() -> UIImage? {
        // Try to load CallKit-specific icon first (if exists in Assets)
        if let callkitIcon = UIImage(named: "CallKitIcon") {
            NSLog("[CallKitManager] Loaded CallKitIcon from assets")
            return callkitIcon
        }

        // Try standard app icon names
        let iconNames = ["AppIcon60x60", "AppIcon", "AppIcon40x40"]
        for name in iconNames {
            if let icon = UIImage(named: name) {
                NSLog("[CallKitManager] Loaded icon: \(name)")
                return icon
            }
        }

        // Try to load directly from bundle
        if let iconPath = Bundle.main.path(forResource: "AppIcon60x60@2x", ofType: "png"),
           let icon = UIImage(contentsOfFile: iconPath) {
            NSLog("[CallKitManager] Loaded AppIcon from bundle path")
            return icon
        }

        // Fallback: use SF Symbol as template
        let config = UIImage.SymbolConfiguration(pointSize: 40, weight: .regular)
        if let sfIcon = UIImage(systemName: "phone.fill", withConfiguration: config) {
            NSLog("[CallKitManager] Using SF Symbol fallback")
            return sfIcon
        }

        NSLog("[CallKitManager] No icon found for CallKit")
        return nil
    }

    // MARK: - Incoming Calls (from Push)

    /// Report an incoming call from VoIP push to CallKit
    /// This is called IMMEDIATELY when push arrives, before INVITE
    /// Starts a timeout - if INVITE doesn't arrive, call is ended
    func reportIncomingCallFromPush(
        sipCallId: String,
        remoteAddress: String,
        displayName: String,
        hasVideo: Bool = false,
        completion: @escaping (Bool) -> Void
    ) {
        let uuid = UUID()

        // Store as pending push call
        pendingPushUUID = uuid
        pendingPushSipCallId = sipCallId
        pendingAction = .none

        // Also store in active calls with push sipCallId (will be updated when INVITE arrives)
        activeCallUUIDs[sipCallId] = uuid
        trackCallAdded(sipCallId: sipCallId, uuid: uuid, context: "incoming push")

        pendingCallInfo[uuid] = CallInfo(
            sipCallId: sipCallId,
            remoteAddress: remoteAddress,
            displayName: displayName,
            isIncoming: true,
            hasVideo: hasVideo
        )

        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: remoteAddress)
        update.localizedCallerName = displayName.isEmpty ? remoteAddress : displayName
        update.hasVideo = hasVideo
        update.supportsHolding = true
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = true

        NSLog("[CallKitManager] [PUSH] Reporting incoming call from push: \(sipCallId)")

        provider?.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            guard let self = self else { return }

            if let error = error {
                NSLog("[CallKitManager] [PUSH] Failed to report incoming call: \(error)")
                self.activeCallUUIDs.removeValue(forKey: sipCallId)
                self.trackCallRemoved(sipCallId: sipCallId, context: "push report failed")
                self.pendingCallInfo.removeValue(forKey: uuid)
                self.clearPendingPush()
                completion(false)
            } else {
                NSLog("[CallKitManager] [PUSH] Incoming call reported, starting \(self.pushTimeoutSeconds)s timeout")
                self.startPushTimeout()
                completion(true)
            }
        }
    }

    /// Called when real INVITE arrives from Linphone
    /// Updates the sipCallId mapping and executes any pending action
    func handleInviteReceived(realSipCallId: String) -> PendingAction {
        NSLog("[CallKitManager] [INVITE] Real INVITE received: \(realSipCallId)")

        // Cancel timeout
        cancelPushTimeout()

        guard let uuid = pendingPushUUID else {
            NSLog("[CallKitManager] [INVITE] No pending push call, this is a direct incoming call")
            return .none
        }

        // Update mapping: remove old sipCallId, add new one
        if let oldSipCallId = pendingPushSipCallId {
            activeCallUUIDs.removeValue(forKey: oldSipCallId)
            trackCallRemoved(sipCallId: oldSipCallId, context: "invite replaced push")
        }

        activeCallUUIDs[realSipCallId] = uuid
        trackCallAdded(sipCallId: realSipCallId, uuid: uuid, context: "real invite")

        // Update pending call info with real sipCallId
        if let info = pendingCallInfo[uuid] {
            pendingCallInfo[uuid] = CallInfo(
                sipCallId: realSipCallId,
                remoteAddress: info.remoteAddress,
                displayName: info.displayName,
                isIncoming: info.isIncoming,
                hasVideo: info.hasVideo
            )
        }

        // Return pending action for LinphoneManager to execute
        let action = pendingAction
        NSLog("[CallKitManager] [INVITE] Pending action: \(action)")

        // Clear pending push state
        clearPendingPush()

        return action
    }

    /// Check if there's a pending push call waiting for INVITE
    func hasPendingPushCall() -> Bool {
        return pendingPushUUID != nil
    }

    // MARK: - Push Timeout

    private func startPushTimeout() {
        pendingPushTimeout?.invalidate()
        pendingPushTimeout = Timer.scheduledTimer(withTimeInterval: pushTimeoutSeconds, repeats: false) { [weak self] _ in
            self?.handlePushTimeout()
        }
    }

    private func cancelPushTimeout() {
        pendingPushTimeout?.invalidate()
        pendingPushTimeout = nil
    }

    private func handlePushTimeout() {
        NSLog("[CallKitManager] [TIMEOUT] Push timeout - no INVITE received in \(pushTimeoutSeconds)s")

        guard let uuid = pendingPushUUID, let sipCallId = pendingPushSipCallId else {
            return
        }

        // End the call with unanswered reason
        provider?.reportCall(with: uuid, endedAt: Date(), reason: .unanswered)
        activeCallUUIDs.removeValue(forKey: sipCallId)
        trackCallRemoved(sipCallId: sipCallId, context: "push timeout")
        pendingCallInfo.removeValue(forKey: uuid)

        clearPendingPush()

        NSLog("[CallKitManager] [TIMEOUT] Call ended due to timeout")
    }

    private func clearPendingPush() {
        pendingPushUUID = nil
        pendingPushSipCallId = nil
        pendingAction = .none
        cancelPushTimeout()
    }

    // MARK: - Incoming Calls (direct, no push)

    /// Report an incoming call to CallKit (direct INVITE, no push)
    func reportIncomingCall(
        sipCallId: String,
        remoteAddress: String,
        displayName: String,
        hasVideo: Bool = false,
        completion: @escaping (Bool) -> Void
    ) {
        let uuid = UUID()
        activeCallUUIDs[sipCallId] = uuid
        trackCallAdded(sipCallId: sipCallId, uuid: uuid, context: "direct incoming")

        pendingCallInfo[uuid] = CallInfo(
            sipCallId: sipCallId,
            remoteAddress: remoteAddress,
            displayName: displayName,
            isIncoming: true,
            hasVideo: hasVideo
        )

        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: remoteAddress)
        update.localizedCallerName = displayName.isEmpty ? remoteAddress : displayName
        update.hasVideo = hasVideo
        update.supportsHolding = true
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = true

        NSLog("[CallKitManager] Reporting incoming call: \(sipCallId)")

        provider?.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            if let error = error {
                NSLog("[CallKitManager] Failed to report incoming call: \(error)")
                self?.activeCallUUIDs.removeValue(forKey: sipCallId)
                self?.trackCallRemoved(sipCallId: sipCallId, context: "direct incoming report failed")
                self?.pendingCallInfo.removeValue(forKey: uuid)
                completion(false)
            } else {
                NSLog("[CallKitManager] Incoming call reported successfully")
                completion(true)
            }
        }
    }

    // MARK: - Outgoing Calls

    /// Report an outgoing call to CallKit
    func reportOutgoingCall(
        sipCallId: String,
        remoteAddress: String,
        displayName: String,
        hasVideo: Bool = false
    ) {
        // CLEANUP: Clear any stale calls before starting new outgoing call
        clearStaleCallsIfNeeded()

        let uuid = UUID()
        activeCallUUIDs[sipCallId] = uuid
        trackCallAdded(sipCallId: sipCallId, uuid: uuid, context: "outgoing")

        pendingCallInfo[uuid] = CallInfo(
            sipCallId: sipCallId,
            remoteAddress: remoteAddress,
            displayName: displayName,
            isIncoming: false,
            hasVideo: hasVideo
        )

        let handle = CXHandle(type: .generic, value: remoteAddress)
        let startCallAction = CXStartCallAction(call: uuid, handle: handle)
        startCallAction.isVideo = hasVideo
        startCallAction.contactIdentifier = displayName

        let transaction = CXTransaction(action: startCallAction)

        NSLog("[CallKitManager] Starting outgoing call. Active calls count: \(activeCallUUIDs.count)")
        callController.request(transaction) { [weak self] error in
            if let error = error {
                NSLog("[CallKitManager] Failed to start outgoing call: \(error)")
                self?.activeCallUUIDs.removeValue(forKey: sipCallId)
                self?.trackCallRemoved(sipCallId: sipCallId, context: "outgoing start failed")
                self?.pendingCallInfo.removeValue(forKey: uuid)
            } else {
                NSLog("[CallKitManager] Outgoing call started: \(sipCallId), total active: \(self?.activeCallUUIDs.count ?? 0)")
            }
        }
    }

    // MARK: - Call State Updates

    /// Report that the call is connecting
    func reportOutgoingCallConnecting(sipCallId: String) {
        guard let uuid = activeCallUUIDs[sipCallId] else { return }
        provider?.reportOutgoingCall(with: uuid, startedConnectingAt: Date())
        NSLog("[CallKitManager] Call connecting: \(sipCallId)")
    }

    /// Report that the call is now connected
    func reportCallConnected(sipCallId: String) {
        guard let uuid = activeCallUUIDs[sipCallId] else { return }
        provider?.reportOutgoingCall(with: uuid, connectedAt: Date())
        NSLog("[CallKitManager] Call connected: \(sipCallId), total active calls: \(activeCallUUIDs.count)")
    }

    /// Report that the call has ended
    func reportCallEnded(sipCallId: String, reason: CXCallEndedReason = .remoteEnded) {
        guard let uuid = activeCallUUIDs[sipCallId] else {
            NSLog("[CallKitManager] reportCallEnded: No UUID found for \(sipCallId)")
            logActiveCallsState("reportCallEnded - UUID not found")
            return
        }

        provider?.reportCall(with: uuid, endedAt: Date(), reason: reason)
        activeCallUUIDs.removeValue(forKey: sipCallId)
        trackCallRemoved(sipCallId: sipCallId, context: "reportCallEnded reason=\(reason.rawValue)")
        pendingCallInfo.removeValue(forKey: uuid)

        NSLog("[CallKitManager] Call ended: \(sipCallId)")
    }

    /// Update call info
    func updateCall(sipCallId: String, displayName: String? = nil, hasVideo: Bool? = nil) {
        guard let uuid = activeCallUUIDs[sipCallId] else { return }

        let update = CXCallUpdate()
        if let displayName = displayName {
            update.localizedCallerName = displayName
        }
        if let hasVideo = hasVideo {
            update.hasVideo = hasVideo
        }

        provider?.reportCall(with: uuid, updated: update)
        NSLog("[CallKitManager] Call updated: \(sipCallId), hasVideo: \(hasVideo ?? false)")
    }

    /// Report that a call is on hold (notifies CallKit of hold state change from Linphone)
    /// This is called when Linphone auto-holds a call (e.g., when starting a second call)
    func reportCallOnHold(sipCallId: String, onHold: Bool) {
        guard let uuid = activeCallUUIDs[sipCallId] else {
            NSLog("[CallKitManager] reportCallOnHold: UUID not found for \(sipCallId)")
            return
        }

        // Use CXSetHeldCallAction to notify CallKit of hold state
        // This syncs CallKit's view of the call with Linphone's actual state
        let holdAction = CXSetHeldCallAction(call: uuid, onHold: onHold)
        let transaction = CXTransaction(action: holdAction)

        NSLog("[CallKitManager] Reporting call on hold: \(sipCallId), onHold=\(onHold)")
        callController.request(transaction) { error in
            if let error = error {
                // Error is expected if CallKit already knows the state
                NSLog("[CallKitManager] reportCallOnHold completed with: \(error.localizedDescription)")
            } else {
                NSLog("[CallKitManager] reportCallOnHold succeeded for \(sipCallId)")
            }
        }
    }

    // MARK: - Call Actions

    /// Update sipCallId mapping when Linphone server changes callId during call setup
    func updateCallId(from oldCallId: String, to newCallId: String) {
        guard oldCallId != newCallId else { return }
        guard let uuid = activeCallUUIDs[oldCallId] else {
            NSLog("[CallKitManager] updateCallId: No UUID found for old callId \(oldCallId)")
            return
        }

        activeCallUUIDs.removeValue(forKey: oldCallId)
        activeCallUUIDs[newCallId] = uuid
        NSLog("[CallKitManager] updateCallId: \(oldCallId) -> \(newCallId) (UUID: \(uuid.uuidString))")
    }

    /// End a call programmatically
    func endCall(sipCallId: String) {
        guard let uuid = activeCallUUIDs[sipCallId] else {
            NSLog("[CallKitManager] endCall: No UUID found for \(sipCallId)")
            return
        }

        NSLog("[CallKitManager] endCall: Requesting end for \(sipCallId) (UUID: \(uuid.uuidString))")
        let endAction = CXEndCallAction(call: uuid)
        let transaction = CXTransaction(action: endAction)

        callController.request(transaction) { error in
            if let error = error {
                NSLog("[CallKitManager] Failed to end call: \(error)")
            }
        }
    }

    /// Hold/unhold a call
    func setHeld(sipCallId: String, held: Bool) {
        guard let uuid = activeCallUUIDs[sipCallId] else { return }

        let holdAction = CXSetHeldCallAction(call: uuid, onHold: held)
        let transaction = CXTransaction(action: holdAction)

        callController.request(transaction) { error in
            if let error = error {
                NSLog("[CallKitManager] Failed to set hold: \(error)")
            }
        }
    }

    /// Group calls for conference
    /// This tells CallKit that multiple calls are now part of the same conference group
    func groupCallsForConference(sipCallIds: [String]) {
        guard sipCallIds.count >= 2 else {
            NSLog("[CallKitManager] groupCallsForConference: Need at least 2 calls")
            return
        }

        // Get UUIDs for all calls
        var uuids: [UUID] = []
        for sipCallId in sipCallIds {
            if let uuid = activeCallUUIDs[sipCallId] {
                uuids.append(uuid)
            }
        }

        guard uuids.count >= 2 else {
            NSLog("[CallKitManager] groupCallsForConference: Not enough UUIDs found")
            return
        }

        // Group all calls with the first call's UUID
        let groupUUID = uuids[0]
        let transaction = CXTransaction()

        for i in 1..<uuids.count {
            let groupAction = CXSetGroupCallAction(call: uuids[i], callUUIDToGroupWith: groupUUID)
            transaction.addAction(groupAction)
        }

        NSLog("[CallKitManager] Grouping \(uuids.count) calls for conference")
        callController.request(transaction) { error in
            if let error = error {
                NSLog("[CallKitManager] Failed to group calls: \(error)")
            } else {
                NSLog("[CallKitManager] Calls grouped successfully for conference")
            }
        }
    }

    /// Mute/unmute a call
    func setMuted(sipCallId: String, muted: Bool) {
        guard let uuid = activeCallUUIDs[sipCallId] else { return }

        let muteAction = CXSetMutedCallAction(call: uuid, muted: muted)
        let transaction = CXTransaction(action: muteAction)

        callController.request(transaction) { error in
            if let error = error {
                NSLog("[CallKitManager] Failed to set mute: \(error)")
            }
        }
    }

    /// Send DTMF
    func sendDTMF(sipCallId: String, digit: String) {
        guard let uuid = activeCallUUIDs[sipCallId] else { return }

        let dtmfAction = CXPlayDTMFCallAction(call: uuid, digits: digit, type: .singleTone)
        let transaction = CXTransaction(action: dtmfAction)

        callController.request(transaction) { error in
            if let error = error {
                NSLog("[CallKitManager] Failed to send DTMF: \(error)")
            }
        }
    }

    // MARK: - Helpers

    func getUUID(forSipCallId sipCallId: String) -> UUID? {
        return activeCallUUIDs[sipCallId]
    }

    func getSipCallId(forUUID uuid: UUID) -> String? {
        return activeCallUUIDs.first { $0.value == uuid }?.key
    }

    func hasActiveCall() -> Bool {
        return !activeCallUUIDs.isEmpty
    }

    // MARK: - Call Tracking Logging

    /// Log the current state of activeCallUUIDs for debugging
    private func logActiveCallsState(_ context: String) {
        NSLog("[CallKitManager] [TRACKING] \(context) - activeCallUUIDs count: \(activeCallUUIDs.count)")
        for (sipCallId, uuid) in activeCallUUIDs {
            NSLog("[CallKitManager] [TRACKING]   - sipCallId: \(sipCallId), UUID: \(uuid.uuidString.prefix(8))...")
        }
    }

    /// Track when a call is added to activeCallUUIDs
    private func trackCallAdded(sipCallId: String, uuid: UUID, context: String) {
        NSLog("[CallKitManager] [TRACKING] ADD: \(sipCallId) -> \(uuid.uuidString.prefix(8))... (\(context))")
        logActiveCallsState("After ADD")
    }

    /// Track when a call is removed from activeCallUUIDs
    private func trackCallRemoved(sipCallId: String, context: String) {
        NSLog("[CallKitManager] [TRACKING] REMOVE: \(sipCallId) (\(context))")
        logActiveCallsState("After REMOVE")
    }

    // MARK: - Stale Call Cleanup

    /// Clear any stale calls that may be left over from previous sessions
    /// Call this before starting a new outgoing call to prevent phantom call issues
    func clearStaleCallsIfNeeded() {
        guard !activeCallUUIDs.isEmpty else { return }

        NSLog("[CallKitManager] [CLEANUP] Checking for stale calls, current count: \(activeCallUUIDs.count)")
        logActiveCallsState("Before cleanup check")

        // Check with Linphone if any of these calls are actually active
        var staleCalls: [String] = []
        for sipCallId in activeCallUUIDs.keys {
            // If Linphone doesn't know about this call, it's stale
            if !LinphoneManager.shared.hasCallWithId(sipCallId) {
                staleCalls.append(sipCallId)
                NSLog("[CallKitManager] [CLEANUP] Found stale call: \(sipCallId)")
            }
        }

        // Remove stale calls
        for sipCallId in staleCalls {
            if let uuid = activeCallUUIDs[sipCallId] {
                // Report ended to CallKit
                provider?.reportCall(with: uuid, endedAt: Date(), reason: .failed)
                pendingCallInfo.removeValue(forKey: uuid)
            }
            activeCallUUIDs.removeValue(forKey: sipCallId)
            trackCallRemoved(sipCallId: sipCallId, context: "stale cleanup")
        }

        if !staleCalls.isEmpty {
            NSLog("[CallKitManager] [CLEANUP] Cleaned up \(staleCalls.count) stale calls")
        }
    }
}

// MARK: - CXProviderDelegate

extension CallKitManager: CXProviderDelegate {

    func providerDidReset(_ provider: CXProvider) {
        NSLog("[CallKitManager] Provider did reset")
        logActiveCallsState("Before providerDidReset")
        // NOTE: Do NOT unregister SIP accounts on CallKit reset
        // CallKit reset happens after calls end, but SIP accounts should stay registered
        // to continue receiving incoming calls
        let previousCount = activeCallUUIDs.count
        activeCallUUIDs.removeAll()
        pendingCallInfo.removeAll()
        NSLog("[CallKitManager] [TRACKING] providerDidReset cleared \(previousCount) calls")
    }

    func providerDidBegin(_ provider: CXProvider) {
        NSLog("[CallKitManager] Provider did begin")
    }

    // MARK: - Answer Call

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        let uuid = action.callUUID
        NSLog("[CallKitManager] [ANSWER] Received CXAnswerCallAction for UUID: \(uuid.uuidString)")

        // PENDING_ACTION: Check if this is a pending push call (INVITE not yet arrived)
        if uuid == pendingPushUUID {
            NSLog("[CallKitManager] [ANSWER] User answered before INVITE arrived, saving pending action")
            pendingAction = .answer
            configureAudioSession()
            LinphoneManager.shared.configureAudioSessionForCall()
            action.fulfill()
            return
        }

        guard let sipCallId = getSipCallId(forUUID: uuid) else {
            NSLog("[CallKitManager] [ANSWER] ERROR: No sipCallId found for UUID: \(uuid.uuidString), activeCallUUIDs: \(activeCallUUIDs)")
            action.fail()
            return
        }
        NSLog("[CallKitManager] [ANSWER] Found sipCallId: \(sipCallId) for UUID: \(uuid.uuidString)")

        // Configure audio sessions BEFORE accepting call
        configureAudioSession()
        LinphoneManager.shared.configureAudioSessionForCall()

        // IMPORTANT: Show call UI BEFORE accepting video call
        // This ensures the native video window is ready before Linphone starts receiving video
        delegate?.callKitManager(self, didAnswerCall: sipCallId)

        // DIDACTIVATE_FIX: Do NOT accept call here!
        // Save callId and wait for didActivate callback from CallKit
        // If we accept before didActivate, audio session is not active and call fails
        pendingAnswerCallId = sipCallId
        NSLog("[CallKitManager] [ANSWER] Waiting for didActivate before accepting SIP call")

        action.fulfill()
    }

    // MARK: - End Call

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        let uuid = action.callUUID
        NSLog("[CallKitManager] [END_ACTION] Received CXEndCallAction for UUID: \(uuid.uuidString)")

        // PENDING_ACTION: Check if this is a pending push call (INVITE not yet arrived)
        if uuid == pendingPushUUID {
            NSLog("[CallKitManager] [DECLINE] User declined before INVITE arrived, saving pending action")
            pendingAction = .decline
            // Cancel timeout since user already declined
            cancelPushTimeout()
            action.fulfill()
            return
        }

        guard let sipCallId = getSipCallId(forUUID: uuid) else {
            action.fail()
            return
        }

        // Use endCall which automatically chooses between decline and terminate
        // based on call state (decline if not answered, terminate if active)
        LinphoneManager.shared.endCall(callId: sipCallId)

        delegate?.callKitManager(self, didEndCall: sipCallId)

        activeCallUUIDs.removeValue(forKey: sipCallId)
        trackCallRemoved(sipCallId: sipCallId, context: "CXEndCallAction")
        pendingCallInfo.removeValue(forKey: uuid)

        action.fulfill()
    }

    // MARK: - Start Call

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        let uuid = action.callUUID

        guard let sipCallId = getSipCallId(forUUID: uuid) else {
            action.fail()
            return
        }

        // Configure audio sessions BEFORE starting call
        // This tells Linphone to wait for CallKit's didActivate callback
        configureAudioSession()
        LinphoneManager.shared.configureAudioSessionForCall()
        delegate?.callKitManager(self, didStartCall: sipCallId)
        provider.reportOutgoingCall(with: uuid, startedConnectingAt: Date())
        action.fulfill()
    }

    // MARK: - Hold

    func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
        let uuid = action.callUUID

        guard let sipCallId = getSipCallId(forUUID: uuid) else {
            action.fail()
            return
        }

        if action.isOnHold {
            LinphoneManager.shared.pauseCallById(callId: sipCallId)
        } else {
            LinphoneManager.shared.resumeCallById(callId: sipCallId)
        }

        delegate?.callKitManager(self, didSetHeld: action.isOnHold, forCall: sipCallId)
        action.fulfill()
    }

    // MARK: - Mute

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        let uuid = action.callUUID

        guard let sipCallId = getSipCallId(forUUID: uuid) else {
            action.fail()
            return
        }

        LinphoneManager.shared.toggleMute(muted: action.isMuted)
        delegate?.callKitManager(self, didSetMuted: action.isMuted, forCall: sipCallId)
        action.fulfill()
    }

    // MARK: - DTMF

    func provider(_ provider: CXProvider, perform action: CXPlayDTMFCallAction) {
        LinphoneManager.shared.sendDtmf(action.digits)
        action.fulfill()
    }

    // MARK: - Audio Session

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        NSLog("[CallKitManager] Audio session activated by CallKit")
        // Let CallKit manage audio routing - don't force bluetooth selection
        LinphoneManager.shared.activateAudioSession()

        // DIDACTIVATE_FIX: Now that audio is active, accept any pending call
        // IMPORTANT: Call immediately - no delay! FaceID can block main thread
        // and cause INVITE timeout before acceptCall runs
        if let sipCallId = pendingAnswerCallId {
            pendingAnswerCallId = nil
            NSLog("[CallKitManager] [DIDACTIVATE] Accepting pending call NOW: \(sipCallId)")
            LinphoneManager.shared.acceptCall(callId: sipCallId)
        }
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        NSLog("[CallKitManager] Audio session deactivated by CallKit")
        LinphoneManager.shared.deactivateAudioSession()
    }

    // MARK: - Audio Configuration

    private func configureAudioSession() {
        // IMPORTANT: Do NOT call setCategory here - it will reset the audio route!
        // CallKit manages audio session configuration and will preserve bluetooth route
        // This function is intentionally empty - left for future reference
        NSLog("[CallKitManager] Audio session - letting CallKit manage configuration")
    }
}

// MARK: - Delegate Protocol

protocol CallKitManagerDelegate: AnyObject {
    func callKitManager(_ manager: CallKitManager, didAnswerCall sipCallId: String)
    func callKitManager(_ manager: CallKitManager, didEndCall sipCallId: String)
    func callKitManager(_ manager: CallKitManager, didStartCall sipCallId: String)
    func callKitManager(_ manager: CallKitManager, didSetHeld held: Bool, forCall sipCallId: String)
    func callKitManager(_ manager: CallKitManager, didSetMuted muted: Bool, forCall sipCallId: String)
    func callKitManager(_ manager: CallKitManager, didChangeAudioRoute isSpeaker: Bool, forCall sipCallId: String)
}

// MARK: - Default Delegate Implementation

extension CallKitManagerDelegate {
    func callKitManager(_ manager: CallKitManager, didAnswerCall sipCallId: String) {}
    func callKitManager(_ manager: CallKitManager, didEndCall sipCallId: String) {}
    func callKitManager(_ manager: CallKitManager, didStartCall sipCallId: String) {}
    func callKitManager(_ manager: CallKitManager, didSetHeld held: Bool, forCall sipCallId: String) {}
    func callKitManager(_ manager: CallKitManager, didSetMuted muted: Bool, forCall sipCallId: String) {}
    func callKitManager(_ manager: CallKitManager, didChangeAudioRoute isSpeaker: Bool, forCall sipCallId: String) {}
}
