import UIKit
import AVFoundation
import AVKit

/// Call screen matching Android's CallActivity layout exactly
/// Note: Call screen is ALWAYS dark, regardless of theme setting (like Android)
class CallViewController: UIViewController, UIGestureRecognizerDelegate {

    // MARK: - Properties

    private(set) var callId: String?
    private var remoteAddress: String = ""
    private var remoteName: String = ""
    private var isIncoming: Bool = false
    private var isVideoCall: Bool = false
    private var isExternalCall: Bool = false  // External calls (PSTN) don't support video
    private var avatarUrl: String?
    private var callStartTime: Date?
    private var callTimer: Timer?

    // UI State
    private var isMuted: Bool = false
    private var isSpeaker: Bool = false
    private var isHeld: Bool = false
    private var isVideoEnabled: Bool = false
    private var isMenuExpanded: Bool = false
    private var isKeypadVisible: Bool = false
    private var isRecording: Bool = false
    private var recordingMode: String = "on_demand"  // "disabled" | "auto" | "on_demand"
    private var isCallConnected: Bool = false  // Buttons disabled until call connects
    private var isInConference: Bool = false  // New call and transfer disabled in conference

    // Menu auto-hide timer (same as Android MENU_AUTO_HIDE_DELAY = 4 seconds)
    private let menuAutoHideDelay: TimeInterval = 4.0
    private var menuAutoHideTimer: Timer?

    // MARK: - UI Components

    // Main content
    private let avatarImageView = UIImageView()
    private let nameLabel = UILabel()
    private let numberLabel = UILabel()
    private let statusLabel = UILabel()

    // Dark menu container at bottom (always dark like Android's bottom sheet)
    private let menuContainer = UIView()

    // Handle (chevron when collapsed, line when expanded - like Android)
    private let handleView = UIView()  // Container for tap area
    private let handleLine = UIView()  // The horizontal line (visible when expanded)
    private let handleChevron = UIImageView()  // Chevron arrow (visible when collapsed)

    // Row 1: Hold, Transfer, New, Speakerphone
    private let holdButton = UIButton(type: .system)
    private let holdLabel = UILabel()
    private let transferButton = UIButton(type: .system)
    private let transferLabel = UILabel()
    private let newCallButton = UIButton(type: .system)
    private let newCallLabel = UILabel()
    private let speakerButton = UIButton(type: .system)
    private let speakerLabel = UILabel()

    // Row 2: Mute, Hangup, Keypad
    private let muteButton = UIButton(type: .system)
    private let muteLabel = UILabel()
    private let hangupButton = UIButton(type: .system)
    private let hangupLabel = UILabel()
    private let keypadButton = UIButton(type: .system)
    private let keypadLabel = UILabel()

    // Row 3 (expandable): Video, Calls, Record
    private let row3Container = UIView()
    private let videoButton = UIButton(type: .system)
    private let videoLabel = UILabel()
    private let callsButton = UIButton(type: .system)
    private let callsLabel = UILabel()
    private let recordButton = UIButton(type: .system)
    private let recordLabel = UILabel()

    // Incoming call buttons
    private let incomingActionsView = UIView()
    private let declineButton = UIButton(type: .system)
    private let acceptButton = UIButton(type: .system)

    // DTMF Keypad overlay
    private let keypadOverlay = UIView()

    // Video UI components
    private let remoteVideoView = UIView()       // Fullscreen remote video
    private let localPreviewView = UIView()      // Small preview of our camera
    private let switchCameraButton = UIButton(type: .system)  // Top-right camera switch

    // Video state tracking
    private(set) var isVideoMode: Bool = false       // True when receiving video (readable for rotation control)
    private var isSendingVideo: Bool = false         // True when sending our video
    private var isMenuVisible: Bool = true           // Menu visibility for video mode
    private var previousIsSendingVideo: Bool = false // For proximity sensor logic
    private var videoWindowsConfigured: Bool = false // Track if video windows set on LinphoneManager

    // Constraints for video layout
    private var localPreviewPortraitConstraints: [NSLayoutConstraint] = []
    private var localPreviewLandscapeConstraints: [NSLayoutConstraint] = []

    // Constraints for label position (normal vs video mode)
    private var nameLabelNormalTopConstraint: NSLayoutConstraint!
    private var nameLabelVideoTopConstraint: NSLayoutConstraint!
    private var nameLabelLandscapeTopConstraint: NSLayoutConstraint!

    // Constraints for menu container (portrait vs landscape)
    private var menuLeadingConstraint: NSLayoutConstraint!
    private var menuTrailingConstraint: NSLayoutConstraint!
    private var menuWidthConstraint: NSLayoutConstraint!
    private var menuCenterXConstraint: NSLayoutConstraint!

    // Constraints
    private var row3HeightConstraint: NSLayoutConstraint!

    // Constants (matching Android's call_button_gray.xml exactly)
    // Android: 55dp buttons (from call_button_gray.xml), 72x56dp hangup
    private let buttonSize: CGFloat = 55
    private let buttonCornerRadius: CGFloat = 27.5
    private let hangupWidth: CGFloat = 72
    private let hangupHeight: CGFloat = 55
    private let hangupCornerRadius: CGFloat = 27.5  // Rounded rectangle, not oval
    private let redButtonColor = UIColor(red: 0.90, green: 0.26, blue: 0.26, alpha: 1.0)  // #E54242
    private let greenButtonColor = UIColor(red: 0.2, green: 0.75, blue: 0.3, alpha: 1.0)
    private let activeButtonColor = UIColor(red: 74/255, green: 144/255, blue: 226/255, alpha: 1.0)  // #4a90e2 VIS blue

    // Theme colors - follows user preference
    private var themeColors: ThemeHelper.ThemeColors { ThemeHelper.shared.getColors() }

    // Button area is ALWAYS DARK (like Android's CallActivity bottom sheet)
    // Colors from Android's call_button_gray.xml and drawable icons
    private let menuBackgroundColor = UIColor(red: 0.12, green: 0.13, blue: 0.14, alpha: 1.0)  // #1F2123
    private let buttonColor = UIColor(red: 0.42, green: 0.45, blue: 0.50, alpha: 1.0)          // #6b7280 from call_button_gray.xml
    private let iconColor = UIColor(red: 0.85, green: 0.87, blue: 0.89, alpha: 1.0)            // #D9DEE3 light gray matching Android screenshot
    private let labelColor = UIColor(red: 0.60, green: 0.63, blue: 0.65, alpha: 1.0)           // #99A1A6 label gray
    private let handleColor = UIColor(red: 0.50, green: 0.53, blue: 0.55, alpha: 1.0)          // handle color

    // Localized strings from Keychain (SecureStorage) - matching Android's LocalizedStrings
    private var strings: LocalizedStrings { LocalizedStrings.shared }

    // MARK: - Initialization

    init(callId: String?, remoteAddress: String, remoteName: String, isIncoming: Bool, isVideo: Bool = false, avatarUrl: String? = nil, isExternalCall: Bool = false) {
        super.init(nibName: nil, bundle: nil)
        self.callId = callId
        self.remoteAddress = remoteAddress
        self.remoteName = remoteName.isEmpty ? remoteAddress : remoteName
        self.isIncoming = isIncoming
        self.isVideoCall = isVideo
        self.avatarUrl = avatarUrl
        self.isExternalCall = isExternalCall
        self.modalPresentationStyle = .fullScreen
        print("[CallViewController] Initialized with callId=\(callId ?? "nil"), remoteName=\(self.remoteName), avatarUrl=\(avatarUrl ?? "nil"), isExternal=\(isExternalCall)")
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    /// Update UI for a different call (used when switching between calls)
    func updateForCall(callId: String, displayName: String, phoneNumber: String) {
        NSLog("[CallViewController] updateForCall: \(displayName) (\(phoneNumber))")
        self.callId = callId
        self.remoteAddress = phoneNumber
        self.remoteName = displayName.isEmpty ? phoneNumber : displayName

        // Update UI on main thread
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.nameLabel.text = self.remoteName
            self.numberLabel.text = self.remoteAddress
            self.statusLabel.text = self.strings.get(.active)

            // When switching to a call, check if it's connected and enable buttons
            if let call = LinphoneManager.shared.findCall(byId: callId) {
                let state = call.state
                // Call is connected if it's StreamsRunning, Paused, PausedByRemote, or Resuming
                let connected = state == .StreamsRunning || state == .Paused ||
                               state == .PausedByRemote || state == .Resuming ||
                               state == .Connected
                if connected && !self.isCallConnected {
                    NSLog("[CallViewController] updateForCall: Call is connected, enabling buttons")
                    self.isCallConnected = true
                }
            }

            self.updateUIForCallState()
            self.updateButtonsEnabledState()  // Enable/disable buttons based on isCallConnected
            self.setupRecordButton()

            // Update hold state based on actual call state
            // Call may be on hold if we're switching back to it after another call ended
            if let call = LinphoneManager.shared.findCall(byId: callId) {
                let state = call.state
                let onHold = state == .Paused || state == .PausedByRemote
                self.isHeld = onHold
                self.setButtonActive(self.holdButton, active: onHold)
                if onHold {
                    self.statusLabel.text = self.strings.get(.onHold)
                    NSLog("[CallViewController] updateForCall: Call is on hold, updating UI")
                }
            } else {
                self.isHeld = false
                self.setButtonActive(self.holdButton, active: false)
            }

            // Exit conference mode when switching to a single call
            if self.isInConference {
                self.isInConference = false
                self.updateConferenceButtonsState()
            }

            // Sync mute state (global - same across all calls)
            self.syncMuteState()
        }
    }

    /// Sync mute button state with actual Linphone microphone state
    /// Mute is global (not per-call), so it persists across call switches
    private func syncMuteState() {
        let micMuted = LinphoneManager.shared.isMicrophoneMuted()
        if isMuted != micMuted {
            NSLog("[CallViewController] syncMuteState: Mute state mismatch, updating UI: \(isMuted) -> \(micMuted)")
            isMuted = micMuted
            setButtonActive(muteButton, active: isMuted)
            let iconName = isMuted ? "microphone_slash" : "microphone"
            muteButton.setImage(getAndroidIcon(iconName), for: .normal)
        }
    }

    /// Update UI for conference mode (matches Android CallActivity behavior)
    func updateForConference(participantCount: Int) {
        NSLog("[CallViewController] updateForConference: \(participantCount) participants")

        // Update UI on main thread
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.isInConference = true
            self.nameLabel.text = self.strings.get(.conference)
            self.numberLabel.text = "\(participantCount) \(self.strings.get(.participants))"
            self.statusLabel.text = self.strings.get(.active)

            // Disable new call and transfer buttons in conference mode
            self.updateConferenceButtonsState()
        }
    }

    /// Update button states for conference mode - disable video, new call and transfer
    private func updateConferenceButtonsState() {
        let shouldDisable = isInConference

        // Video button
        videoButton.isEnabled = !shouldDisable
        videoButton.alpha = shouldDisable ? 0.4 : 1.0
        videoLabel.alpha = shouldDisable ? 0.4 : 1.0

        // New call button
        newCallButton.isEnabled = !shouldDisable
        newCallButton.alpha = shouldDisable ? 0.4 : 1.0
        newCallLabel.alpha = shouldDisable ? 0.4 : 1.0

        // Transfer button
        transferButton.isEnabled = !shouldDisable
        transferButton.alpha = shouldDisable ? 0.4 : 1.0
        transferLabel.alpha = shouldDisable ? 0.4 : 1.0

        if shouldDisable {
            NSLog("[CallViewController] Conference mode: video, new call and transfer buttons disabled")
        }
    }

    // MARK: - Lifecycle

    override func viewDidLoad() {
        super.viewDidLoad()
        view.isUserInteractionEnabled = true
        setupUI()
        updateUIForCallState()
        setupRecordButton()

        // Disable buttons until call is connected (only hangup and speaker work during connecting)
        updateButtonsEnabledState()

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleCallStateChange(_:)),
            name: Notification.Name("LinphoneBridgeEvent"),
            object: nil
        )

        // AUDIO_ROUTING_UI: Listen for audio route changes (like Android)
        // This ensures the icon updates when user changes audio route from CallKit or Control Center
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification,
            object: nil
        )

        // Update layout for current orientation
        updateLocalPreviewConstraintsForOrientation()

        NSLog("[CallViewController] viewDidLoad completed, nameLabel.text=\(nameLabel.text ?? "nil"), remoteName=\(remoteName)")
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true

        // Force refresh labels to ensure they display correctly
        nameLabel.text = remoteName
        numberLabel.text = remoteAddress
        NSLog("[CallViewController] viewWillAppear - name=\(remoteName), number=\(remoteAddress), nameLabel.alpha=\(nameLabel.alpha), nameLabel.isHidden=\(nameLabel.isHidden), nameLabel.frame=\(nameLabel.frame)")

        // AUDIO_ROUTING_UI: Don't update audio button here - before CallKit configures audio,
        // the route may show Speaker (system default) but will change to Receiver once connected.
        // The routeChangeNotification will update the button when the actual route is set.
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
        callTimer?.invalidate()
        cancelMenuAutoHide()

        // Clear video windows on LinphoneManager when call UI is dismissed
        // This prevents stale references and ensures proper cleanup
        if videoWindowsConfigured {
            LinphoneManager.shared.setVideoWindows(remoteView: nil, previewView: nil)
            videoWindowsConfigured = false
            NSLog("[CallViewController] [VIDEO] Cleared video windows on dismiss")
        }

        // Reset call state for next call
        // This ensures buttons start disabled when view is reused
        isCallConnected = false
        isInConference = false
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        // Status bar follows theme: light text on dark background, dark text on light background
        return ThemeHelper.shared.isDarkTheme() ? .lightContent : .darkContent
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        cancelMenuAutoHide()
    }

    // MARK: - Public Methods

    /// Update remote name and number (called when 200 OK arrives with contact info)
    func updateCallInfo(displayName: String?, number: String?) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            if let name = displayName, !name.isEmpty {
                self.remoteName = name
                self.nameLabel.text = name
                print("[CallViewController] Updated displayName: \(name)")
            }

            if let num = number, !num.isEmpty, num != self.remoteAddress {
                self.remoteAddress = num
                self.numberLabel.text = num
                print("[CallViewController] Updated number: \(num)")
            }
        }
    }

    /// Update callId when SIP server assigns a new one during call setup
    /// This is needed because the callId may change between OutgoingInit and Connected
    func updateCallId(_ newCallId: String) {
        guard newCallId != self.callId else { return }
        NSLog("[CallViewController] Updating callId: \(self.callId ?? "nil") -> \(newCallId)")
        self.callId = newCallId
    }

    // MARK: - CallKit Sync (bidirectional state synchronization)

    /// Set mute state from CallKit (called when user toggles mute from CallKit UI)
    func setMuteState(_ muted: Bool, fromCallKit: Bool = false) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            guard self.isMuted != muted else { return }  // No change needed

            self.isMuted = muted
            self.setButtonActive(self.muteButton, active: muted)
            let iconName = muted ? "microphone_slash" : "microphone"
            self.muteButton.setImage(self.getAndroidIcon(iconName), for: .normal)
            NSLog("[CallViewController] Mute state synced: \(muted), fromCallKit: \(fromCallKit)")
        }
    }

    /// Set hold state from CallKit (called when user toggles hold from CallKit UI)
    func setHoldState(_ held: Bool, fromCallKit: Bool = false) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            guard self.isHeld != held else { return }  // No change needed

            self.isHeld = held
            self.setButtonActive(self.holdButton, active: held)
            self.statusLabel.text = held ? self.strings.get(.onHold) : self.strings.get(.active)
            NSLog("[CallViewController] Hold state synced: \(held), fromCallKit: \(fromCallKit)")
        }
    }

    /// Set speaker state (called when audio route changes)
    func setSpeakerState(_ enabled: Bool) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            // Update audio button based on current route (like Android)
            self.updateAudioButtonForCurrentRoute()
        }
    }

    /// AUDIO_ROUTING_UI: Update audio button icon/label based on current audio route (like Android)
    private func updateAudioButtonForCurrentRoute() {
        let audioSession = AVAudioSession.sharedInstance()
        let currentRoute = audioSession.currentRoute
        let outputPort = currentRoute.outputs.first?.portType

        NSLog("[CallViewController] Updating audio button for route: \(outputPort?.rawValue ?? "nil")")

        switch outputPort {
        case .builtInSpeaker:
            isSpeaker = true
            setButtonActive(speakerButton, active: true)
            speakerButton.setImage(getAndroidIcon("speaker_high"), for: .normal)
            speakerLabel.text = strings.get(.speakerphone)
            NSLog("[CallViewController] Audio button: Speaker")

        case .bluetoothHFP, .bluetoothA2DP, .bluetoothLE:
            isSpeaker = false
            setButtonActive(speakerButton, active: true)
            speakerButton.setImage(getAndroidIcon("bluetooth"), for: .normal)
            speakerLabel.text = "BT"
            NSLog("[CallViewController] Audio button: Bluetooth")

        case .headphones, .headsetMic:
            isSpeaker = false
            setButtonActive(speakerButton, active: true)
            speakerButton.setImage(getAndroidIcon("headset"), for: .normal)
            speakerLabel.text = strings.get(.speakerphone)
            NSLog("[CallViewController] Audio button: Headset")

        default:  // .builtInReceiver (earpiece) or unknown
            isSpeaker = false
            setButtonActive(speakerButton, active: false)
            speakerButton.setImage(getAndroidIcon("speaker_slash"), for: .normal)
            speakerLabel.text = strings.get(.speakerphone)
            NSLog("[CallViewController] Audio button: Earpiece/default")
        }
    }

    /// Show call ended reason before dismissing (same as Android - 2 seconds)
    func showCallEnded(reason: String, completion: @escaping () -> Void) {
        NSLog("[CallViewController] showCallEnded called with reason: \(reason)")
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                NSLog("[CallViewController] showCallEnded: self is nil, calling completion")
                completion()
                return
            }

            // Stop the timer
            self.callTimer?.invalidate()

            // Update status label with reason
            NSLog("[CallViewController] Setting statusLabel.text = '\(reason)'")
            self.statusLabel.text = reason

            // Always use red color for call ended message (same as errors)
            self.statusLabel.textColor = UIColor(red: 0.96, green: 0.26, blue: 0.21, alpha: 1.0)  // #F44336
            NSLog("[CallViewController] Using RED color for: \(reason)")

            NSLog("[CallViewController] Call ended displayed: '\(reason)', waiting 2 seconds...")

            // Wait 2 seconds then dismiss (same as Android)
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                NSLog("[CallViewController] 2 seconds elapsed, calling completion")
                completion()
            }
        }
    }

    // MARK: - UI Setup

    private func setupUI() {
        // Top area follows theme
        view.backgroundColor = themeColors.background

        setupVideoUI()  // Must be first - behind everything
        setupMainContent()
        setupCallButtons()
        setupIncomingActions()
        setupKeypadOverlay()
        setupGestures()
        setupVideoStateObserver()
    }

    /// Setup video UI components (remote video fullscreen, local preview, switch camera button)
    private func setupVideoUI() {
        // Remote video view - fullscreen behind everything
        remoteVideoView.translatesAutoresizingMaskIntoConstraints = false
        remoteVideoView.backgroundColor = .black
        remoteVideoView.isHidden = true  // Hidden until receiving video
        view.addSubview(remoteVideoView)

        NSLayoutConstraint.activate([
            remoteVideoView.topAnchor.constraint(equalTo: view.topAnchor),
            remoteVideoView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            remoteVideoView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            remoteVideoView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        // Local preview view - small thumbnail
        localPreviewView.translatesAutoresizingMaskIntoConstraints = false
        localPreviewView.backgroundColor = UIColor.darkGray
        localPreviewView.layer.cornerRadius = 8
        localPreviewView.layer.borderWidth = 2
        localPreviewView.layer.borderColor = UIColor.white.withAlphaComponent(0.5).cgColor
        localPreviewView.clipsToBounds = true
        localPreviewView.isHidden = true  // Hidden until sending video
        view.addSubview(localPreviewView)

        // Portrait constraints (top-left like Android vertical screenshot)
        localPreviewPortraitConstraints = [
            localPreviewView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
            localPreviewView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            localPreviewView.widthAnchor.constraint(equalToConstant: 120),
            localPreviewView.heightAnchor.constraint(equalToConstant: 160)
        ]

        // Landscape constraints (bottom-right like Android landscape screenshot)
        localPreviewLandscapeConstraints = [
            localPreviewView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -16),
            localPreviewView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            localPreviewView.widthAnchor.constraint(equalToConstant: 160),
            localPreviewView.heightAnchor.constraint(equalToConstant: 120)
        ]

        // Activate portrait constraints by default
        NSLayoutConstraint.activate(localPreviewPortraitConstraints)

        // Switch camera button - top right (matching Android)
        switchCameraButton.translatesAutoresizingMaskIntoConstraints = false
        switchCameraButton.setImage(UIImage(systemName: "camera.rotate"), for: .normal)
        switchCameraButton.tintColor = .white
        switchCameraButton.backgroundColor = UIColor.gray.withAlphaComponent(0.6)
        switchCameraButton.layer.cornerRadius = 25
        switchCameraButton.isHidden = true  // Hidden until sending video
        switchCameraButton.addTarget(self, action: #selector(switchCameraTapped), for: .touchUpInside)
        view.addSubview(switchCameraButton)

        NSLayoutConstraint.activate([
            switchCameraButton.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
            switchCameraButton.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            switchCameraButton.widthAnchor.constraint(equalToConstant: 50),
            switchCameraButton.heightAnchor.constraint(equalToConstant: 50)
        ])

        // Set video windows on LinphoneManager BEFORE call is accepted
        // The "Unable to find video control interface" warning may appear because video stream
        // doesn't exist yet, but the SDK stores the window IDs and uses them when video starts.
        // NOT setting them causes SIGABRT crash when SDK tries to render to nil windows.
        LinphoneManager.shared.setVideoWindows(remoteView: remoteVideoView, previewView: localPreviewView)
        videoWindowsConfigured = true
        NSLog("[CallViewController] [VIDEO] Video windows set in setupVideoUI")

        // Add tap gesture to remote video for showing menu
        let tapGesture = UITapGestureRecognizer(target: self, action: #selector(videoViewTapped))
        remoteVideoView.addGestureRecognizer(tapGesture)
        remoteVideoView.isUserInteractionEnabled = true

        NSLog("[CallViewController] Video UI setup complete")
    }

    /// Setup observer for video state changes
    private func setupVideoStateObserver() {
        LinphoneManager.shared.onVideoStateChanged = { [weak self] isReceiving, isSending in
            self?.updateVideoUI(isReceiving: isReceiving, isSending: isSending)
        }
    }

    /// Update video UI based on current video state
    private func updateVideoUI(isReceiving: Bool, isSending: Bool) {
        NSLog("[CallViewController] updateVideoUI: receiving=\(isReceiving), sending=\(isSending)")

        let wasVideoMode = isVideoMode
        isVideoMode = isReceiving
        isSendingVideo = isSending

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            // Set video windows on LinphoneManager when video becomes active (StreamsRunning state)
            // This must happen AFTER the call connects, not before acceptance
            if (isReceiving || isSending) && !self.videoWindowsConfigured {
                NSLog("[CallViewController] [VIDEO] Setting video windows now (StreamsRunning reached)")
                LinphoneManager.shared.setVideoWindows(remoteView: self.remoteVideoView, previewView: self.localPreviewView)
                self.videoWindowsConfigured = true
            }

            // Remote video view
            self.remoteVideoView.isHidden = !isReceiving
            self.avatarImageView.isHidden = isReceiving  // Hide avatar when video is showing

            // Local preview and switch camera button
            self.localPreviewView.isHidden = !isSending
            self.switchCameraButton.isHidden = !isSending

            // Update video button appearance
            if isSending {
                self.videoButton.backgroundColor = self.activeButtonColor
            } else {
                self.videoButton.backgroundColor = self.buttonColor
            }

            // Update text colors and position for video mode
            if isReceiving {
                // Video mode: white text, positioned at top
                self.nameLabel.textColor = .white
                self.numberLabel.textColor = UIColor(white: 0.7, alpha: 1.0)  // Light gray
                self.statusLabel.textColor = .white
                // Move labels to top - use landscape or portrait constraint based on orientation
                self.nameLabelNormalTopConstraint.isActive = false
                let isLandscape = UIDevice.current.orientation.isLandscape
                if isLandscape {
                    self.nameLabelVideoTopConstraint.isActive = false
                    self.nameLabelLandscapeTopConstraint.isActive = true
                } else {
                    self.nameLabelLandscapeTopConstraint.isActive = false
                    self.nameLabelVideoTopConstraint.isActive = true
                }
            } else {
                // Normal mode: theme colors, positioned below avatar
                self.nameLabel.textColor = self.themeColors.textPrimary
                self.numberLabel.textColor = self.themeColors.textSecondary
                self.statusLabel.textColor = self.themeColors.textPrimary
                // Move labels back below avatar
                self.nameLabelVideoTopConstraint.isActive = false
                self.nameLabelLandscapeTopConstraint.isActive = false
                self.nameLabelNormalTopConstraint.isActive = true
            }

            // Handle screen rotation (iPhone only - iPad always allows rotation)
            if UIDevice.current.userInterfaceIdiom != .pad {
                if isReceiving && !wasVideoMode {
                    // Entering video mode - unlock rotation
                    self.unlockOrientation()
                    self.scheduleMenuHide()
                    NSLog("[CallViewController] Screen rotation UNLOCKED for video")
                } else if !isReceiving && wasVideoMode {
                    // Leaving video mode - lock to portrait
                    self.lockOrientationToPortrait()
                    self.cancelMenuHide()
                    self.showMenu()
                    NSLog("[CallViewController] Screen rotation LOCKED to portrait")
                }
            } else {
                // iPad: just handle menu visibility
                if isReceiving && !wasVideoMode {
                    self.scheduleMenuHide()
                } else if !isReceiving && wasVideoMode {
                    self.cancelMenuHide()
                    self.showMenu()
                }
            }

            // Handle proximity sensor based on sending video state
            self.handleVideoProximityAndSpeaker()
        }
    }

    /// Handle proximity sensor and speaker based on video sending state (like Android)
    private func handleVideoProximityAndSpeaker() {
        let startedSendingVideo = isSendingVideo && !previousIsSendingVideo
        let stoppedSendingVideo = !isSendingVideo && previousIsSendingVideo

        if startedSendingVideo {
            // User started sending video - disable proximity sensor
            NSLog("[CallViewController] Started sending video - disabling proximity sensor")
            UIDevice.current.isProximityMonitoringEnabled = false

            // Enable speaker if not already
            if !isSpeaker {
                isSpeaker = true
                LinphoneManager.shared.toggleSpeaker(enabled: true)
                speakerButton.backgroundColor = activeButtonColor
            }
        } else if stoppedSendingVideo {
            // User stopped sending video - re-enable proximity sensor
            NSLog("[CallViewController] Stopped sending video - re-enabling proximity sensor")
            UIDevice.current.isProximityMonitoringEnabled = true
        }

        previousIsSendingVideo = isSendingVideo
    }

    // MARK: - Menu Auto-Hide (for video mode)

    private func scheduleMenuHide() {
        // Auto-hide disabled - menu stays open until user closes it
        // guard isVideoMode else { return }
        // cancelMenuHide()
        // menuAutoHideTimer = Timer.scheduledTimer(withTimeInterval: menuAutoHideDelay, repeats: false) { [weak self] _ in
        //     self?.hideMenu()
        // }
    }

    private func cancelMenuHide() {
        menuAutoHideTimer?.invalidate()
        menuAutoHideTimer = nil
    }

    private func hideMenu() {
        guard isVideoMode && isMenuVisible else { return }

        UIView.animate(withDuration: 0.3) { [weak self] in
            guard let self = self else { return }
            self.menuContainer.alpha = 0
            self.nameLabel.alpha = 0
            self.numberLabel.alpha = 0
            self.statusLabel.alpha = 0
            self.avatarImageView.alpha = 0
        } completion: { [weak self] _ in
            self?.isMenuVisible = false
        }
    }

    private func showMenu() {
        guard !isMenuVisible else { return }

        UIView.animate(withDuration: 0.3) { [weak self] in
            guard let self = self else { return }
            self.menuContainer.alpha = 1
            self.nameLabel.alpha = 1
            self.numberLabel.alpha = 1
            self.statusLabel.alpha = 1
            if !self.isVideoMode {
                self.avatarImageView.alpha = 1
            }
        } completion: { [weak self] _ in
            self?.isMenuVisible = true
            if self?.isVideoMode == true {
                self?.scheduleMenuHide()
            }
        }
    }

    @objc private func videoViewTapped() {
        if isMenuVisible {
            hideMenu()
        } else {
            showMenu()
        }
    }

    @objc private func switchCameraTapped() {
        NSLog("[CallViewController] Switch camera tapped")
        LinphoneManager.shared.switchCamera()
    }

    // MARK: - Orientation Handling

    /// Unlock rotation - allow all orientations (like 3dcadb9e)
    private func unlockOrientation() {
        if #available(iOS 16.0, *) {
            if let windowScene = view.window?.windowScene {
                let geometryPreferences = UIWindowScene.GeometryPreferences.iOS(interfaceOrientations: .all)
                windowScene.requestGeometryUpdate(geometryPreferences) { error in
                    NSLog("[CallViewController] Orientation unlock error: \(error)")
                }
            }
        } else {
            NSLog("[CallViewController] Orientation unlock requested (iOS < 16)")
        }
    }

    /// Force iOS to re-evaluate supportedInterfaceOrientations
    private func updateOrientationSupport() {
        NSLog("[CallViewController] [ROTATION] updateOrientationSupport called, isVideoMode=\(isVideoMode)")

        if #available(iOS 16.0, *) {
            setNeedsUpdateOfSupportedInterfaceOrientations()

            // Also request geometry update for immediate effect
            if let windowScene = view.window?.windowScene {
                let orientations: UIInterfaceOrientationMask = isVideoMode ? .all : .portrait
                NSLog("[CallViewController] [ROTATION] Requesting geometry update: \(isVideoMode ? "ALL" : "portrait")")
                let geometryPreferences = UIWindowScene.GeometryPreferences.iOS(interfaceOrientations: orientations)
                windowScene.requestGeometryUpdate(geometryPreferences) { error in
                    if let error = error as NSError? {
                        NSLog("[CallViewController] [ROTATION] requestGeometryUpdate result: code=\(error.code), domain=\(error.domain)")
                    } else {
                        NSLog("[CallViewController] [ROTATION] requestGeometryUpdate SUCCESS")
                    }
                }
            } else {
                NSLog("[CallViewController] [ROTATION] ERROR: windowScene is nil!")
            }
        } else {
            UIViewController.attemptRotationToDeviceOrientation()
        }
        NSLog("[CallViewController] Orientation support updated, videoMode=\(isVideoMode)")
    }

    private func lockOrientationToPortrait() {
        if #available(iOS 16.0, *) {
            if let windowScene = view.window?.windowScene {
                let geometryPreferences = UIWindowScene.GeometryPreferences.iOS(interfaceOrientations: .portrait)
                windowScene.requestGeometryUpdate(geometryPreferences) { error in
                    NSLog("[CallViewController] Orientation lock error: \(error)")
                }
            }
        }
        // Force rotation to portrait if currently in landscape
        UIDevice.current.setValue(UIInterfaceOrientation.portrait.rawValue, forKey: "orientation")
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)

        coordinator.animate { [weak self] _ in
            self?.updateLocalPreviewConstraintsForOrientation()
            self?.updateVideoRotation()
        }
    }

    /// Update video rotation to match device orientation
    private func updateVideoRotation() {
        let orientation = UIDevice.current.orientation
        let degrees: Int

        switch orientation {
        case .portrait:
            degrees = 0
        case .portraitUpsideDown:
            degrees = 180
        case .landscapeLeft:
            degrees = 270
        case .landscapeRight:
            degrees = 90
        default:
            return  // Unknown orientation, don't change
        }

        LinphoneManager.shared.setDeviceRotation(degrees: degrees)
    }

    private func updateLocalPreviewConstraintsForOrientation() {
        // Use view size to determine orientation (more reliable than UIDevice.current.orientation)
        let isLandscape = view.bounds.width > view.bounds.height

        NSLog("[CallViewController] updateLocalPreviewConstraintsForOrientation: isLandscape=\(isLandscape), bounds=\(view.bounds)")

        if isLandscape {
            // Local preview: bottom-right in landscape
            NSLayoutConstraint.deactivate(localPreviewPortraitConstraints)
            NSLayoutConstraint.activate(localPreviewLandscapeConstraints)

            // Menu: small margins in landscape
            menuLeadingConstraint.isActive = false
            menuTrailingConstraint.isActive = false
            menuWidthConstraint.isActive = true
            menuCenterXConstraint.isActive = true

            // Labels: use landscape constraint in video mode
            if isVideoMode {
                nameLabelVideoTopConstraint.isActive = false
                nameLabelLandscapeTopConstraint.isActive = true
            }

            NSLog("[CallViewController] Switched to LANDSCAPE layout - menu margins active")
        } else {
            // Local preview: top-left in portrait
            NSLayoutConstraint.deactivate(localPreviewLandscapeConstraints)
            NSLayoutConstraint.activate(localPreviewPortraitConstraints)

            // Menu: full width in portrait
            menuWidthConstraint.isActive = false
            menuCenterXConstraint.isActive = false
            menuLeadingConstraint.isActive = true
            menuTrailingConstraint.isActive = true

            // Labels: use portrait video constraint in video mode
            if isVideoMode {
                nameLabelLandscapeTopConstraint.isActive = false
                nameLabelVideoTopConstraint.isActive = true
            }

            NSLog("[CallViewController] Switched to PORTRAIT layout - full width")
        }

        view.layoutIfNeeded()
    }

    private func setupMainContent() {
        // Avatar (large, centered at top)
        avatarImageView.translatesAutoresizingMaskIntoConstraints = false
        avatarImageView.contentMode = .scaleAspectFill
        avatarImageView.clipsToBounds = true
        avatarImageView.layer.cornerRadius = 90
        avatarImageView.backgroundColor = themeColors.backgroundSecondary

        // Set default app icon first, then try to load avatar from URL
        setDefaultAvatar()

        // Load avatar from URL if available (like Android)
        if let urlString = avatarUrl, let url = URL(string: urlString) {
            loadAvatarFromUrl(url)
        }

        view.addSubview(avatarImageView)

        // Name - uses theme colors
        nameLabel.translatesAutoresizingMaskIntoConstraints = false
        nameLabel.text = remoteName
        nameLabel.textColor = themeColors.textPrimary
        nameLabel.font = .systemFont(ofSize: 28, weight: .semibold)
        nameLabel.textAlignment = .center
        view.addSubview(nameLabel)

        // Number - uses theme colors
        numberLabel.translatesAutoresizingMaskIntoConstraints = false
        numberLabel.text = remoteAddress
        numberLabel.textColor = themeColors.textSecondary
        numberLabel.font = .systemFont(ofSize: 16)
        numberLabel.textAlignment = .center
        view.addSubview(numberLabel)

        // Status - uses theme colors
        statusLabel.translatesAutoresizingMaskIntoConstraints = false
        statusLabel.text = isIncoming ? strings.get(.incomingCall) : strings.get(.connecting)
        statusLabel.textColor = themeColors.textPrimary
        statusLabel.font = .systemFont(ofSize: 18)
        statusLabel.textAlignment = .center
        view.addSubview(statusLabel)

        // Create switchable constraints for nameLabel position
        nameLabelNormalTopConstraint = nameLabel.topAnchor.constraint(equalTo: avatarImageView.bottomAnchor, constant: 20)
        nameLabelVideoTopConstraint = nameLabel.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 50)
        // Landscape video mode: closer to top since screen is shorter
        nameLabelLandscapeTopConstraint = nameLabel.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8)

        NSLayoutConstraint.activate([
            avatarImageView.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            avatarImageView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 60),
            avatarImageView.widthAnchor.constraint(equalToConstant: 180),
            avatarImageView.heightAnchor.constraint(equalToConstant: 180),

            nameLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            nameLabelNormalTopConstraint,  // Default: below avatar
            nameLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            nameLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),

            numberLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            numberLabel.topAnchor.constraint(equalTo: nameLabel.bottomAnchor, constant: 6),

            statusLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            statusLabel.topAnchor.constraint(equalTo: numberLabel.bottomAnchor, constant: 16)
        ])
    }

    private func setupCallButtons() {
        // Dark menu container at bottom (always dark like Android's bottom sheet)
        menuContainer.translatesAutoresizingMaskIntoConstraints = false
        menuContainer.backgroundColor = menuBackgroundColor
        menuContainer.layer.cornerRadius = 24
        menuContainer.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]  // Round top corners only
        menuContainer.isUserInteractionEnabled = true
        view.addSubview(menuContainer)

        // Handle area (tappable container with horizontal line)
        handleView.translatesAutoresizingMaskIntoConstraints = false
        handleView.isUserInteractionEnabled = true
        menuContainer.addSubview(handleView)

        // Handle chevron (visible when collapsed - arrow pointing up)
        handleChevron.translatesAutoresizingMaskIntoConstraints = false
        handleChevron.image = UIImage(systemName: "chevron.up")?.withConfiguration(UIImage.SymbolConfiguration(pointSize: 14, weight: .semibold))
        handleChevron.tintColor = handleColor
        handleChevron.contentMode = .scaleAspectFit
        handleChevron.isHidden = false  // Visible when collapsed
        handleView.addSubview(handleChevron)

        // Handle line (visible when expanded - horizontal bar)
        handleLine.translatesAutoresizingMaskIntoConstraints = false
        handleLine.backgroundColor = handleColor
        handleLine.layer.cornerRadius = 2
        handleLine.isHidden = true  // Hidden when collapsed
        handleView.addSubview(handleLine)

        // Row 1 - Hold, Transfer, New, Speakerphone
        // Using EXACT Android icons from drawable/*.xml converted to iOS
        let row1 = createButtonRow([
            (holdButton, holdLabel, "pause", strings.get(.hold)),
            (transferButton, transferLabel, "phone_transfer", strings.get(.transfer)),
            (newCallButton, newCallLabel, "phone_plus", strings.get(.newCall)),
            (speakerButton, speakerLabel, "speaker_slash", strings.get(.speakerphone))
        ])
        row1.translatesAutoresizingMaskIntoConstraints = false
        menuContainer.addSubview(row1)

        // Row 2
        let row2 = createRow2()
        row2.translatesAutoresizingMaskIntoConstraints = false
        menuContainer.addSubview(row2)

        // Row 3 (expandable)
        row3Container.translatesAutoresizingMaskIntoConstraints = false
        row3Container.clipsToBounds = true
        menuContainer.addSubview(row3Container)

        // Row 3 - Video, Calls, Record (expandable)
        // Using EXACT Android icons from drawable/*.xml converted to iOS
        let row3 = createButtonRow([
            (videoButton, videoLabel, "video_camera_slash", strings.get(.video)),
            (callsButton, callsLabel, "phone_list", strings.get(.callsList)),
            (recordButton, recordLabel, "record_fill", strings.get(.record))
        ])
        row3.translatesAutoresizingMaskIntoConstraints = false
        row3Container.addSubview(row3)

        // Button targets
        videoButton.addTarget(self, action: #selector(videoTapped), for: .touchUpInside)
        newCallButton.addTarget(self, action: #selector(newCallTapped), for: .touchUpInside)
        speakerButton.addTarget(self, action: #selector(speakerTapped), for: .touchUpInside)
        muteButton.addTarget(self, action: #selector(muteTapped), for: .touchUpInside)
        hangupButton.addTarget(self, action: #selector(hangupTapped), for: .touchUpInside)
        keypadButton.addTarget(self, action: #selector(keypadTapped), for: .touchUpInside)
        transferButton.addTarget(self, action: #selector(transferTapped), for: .touchUpInside)
        holdButton.addTarget(self, action: #selector(holdTapped), for: .touchUpInside)
        callsButton.addTarget(self, action: #selector(callsTapped), for: .touchUpInside)
        recordButton.addTarget(self, action: #selector(recordTapped), for: .touchUpInside)

        row3HeightConstraint = row3Container.heightAnchor.constraint(equalToConstant: 0)

        // Menu constraints - portrait uses full width, landscape uses fixed width centered
        menuLeadingConstraint = menuContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor)
        menuTrailingConstraint = menuContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        // Landscape: 400pt width centered
        menuWidthConstraint = menuContainer.widthAnchor.constraint(equalToConstant: 400)
        menuCenterXConstraint = menuContainer.centerXAnchor.constraint(equalTo: view.centerXAnchor)

        NSLayoutConstraint.activate([
            // Menu container - bottom anchor always active
            menuContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            // Portrait constraints (default)
            menuLeadingConstraint,
            menuTrailingConstraint,

            // Handle area (larger tap target)
            handleView.centerXAnchor.constraint(equalTo: menuContainer.centerXAnchor),
            handleView.topAnchor.constraint(equalTo: menuContainer.topAnchor, constant: 8),
            handleView.widthAnchor.constraint(equalToConstant: 100),
            handleView.heightAnchor.constraint(equalToConstant: 30),

            // Handle chevron (centered in handleView)
            handleChevron.centerXAnchor.constraint(equalTo: handleView.centerXAnchor),
            handleChevron.centerYAnchor.constraint(equalTo: handleView.centerYAnchor),
            handleChevron.widthAnchor.constraint(equalToConstant: 20),
            handleChevron.heightAnchor.constraint(equalToConstant: 14),

            // Handle line (centered in handleView)
            handleLine.centerXAnchor.constraint(equalTo: handleView.centerXAnchor),
            handleLine.centerYAnchor.constraint(equalTo: handleView.centerYAnchor),
            handleLine.widthAnchor.constraint(equalToConstant: 40),
            handleLine.heightAnchor.constraint(equalToConstant: 4),

            // Row 1 - full width with padding (like Android)
            row1.leadingAnchor.constraint(equalTo: menuContainer.leadingAnchor, constant: 16),
            row1.trailingAnchor.constraint(equalTo: menuContainer.trailingAnchor, constant: -16),
            row1.topAnchor.constraint(equalTo: handleView.bottomAnchor, constant: 8),

            // Row 2 - full width with padding
            row2.leadingAnchor.constraint(equalTo: menuContainer.leadingAnchor, constant: 16),
            row2.trailingAnchor.constraint(equalTo: menuContainer.trailingAnchor, constant: -16),
            row2.topAnchor.constraint(equalTo: row1.bottomAnchor, constant: 12),

            // Row 3 - full width with padding
            row3Container.leadingAnchor.constraint(equalTo: menuContainer.leadingAnchor, constant: 16),
            row3Container.trailingAnchor.constraint(equalTo: menuContainer.trailingAnchor, constant: -16),
            row3Container.topAnchor.constraint(equalTo: row2.bottomAnchor, constant: 12),
            row3Container.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -20),
            row3HeightConstraint,

            row3.topAnchor.constraint(equalTo: row3Container.topAnchor),
            row3.leadingAnchor.constraint(equalTo: row3Container.leadingAnchor),
            row3.trailingAnchor.constraint(equalTo: row3Container.trailingAnchor)
        ])
    }

    private func createButtonRow(_ buttons: [(UIButton, UILabel, String, String)]) -> UIStackView {
        var views: [UIView] = []

        for (button, label, icon, text) in buttons {
            let container = UIView()
            container.translatesAutoresizingMaskIntoConstraints = false

            button.translatesAutoresizingMaskIntoConstraints = false
            // Use SF Symbols for iOS native appearance
            let image = getAndroidIcon(icon)
            button.setImage(image, for: .normal)
            button.tintColor = iconColor
            button.imageView?.tintColor = iconColor
            button.backgroundColor = buttonColor
            button.layer.cornerRadius = buttonCornerRadius
            container.addSubview(button)

            label.translatesAutoresizingMaskIntoConstraints = false
            label.text = text
            label.font = .systemFont(ofSize: 12)
            label.textColor = labelColor
            label.textAlignment = .center
            container.addSubview(label)

            NSLayoutConstraint.activate([
                button.topAnchor.constraint(equalTo: container.topAnchor),
                button.centerXAnchor.constraint(equalTo: container.centerXAnchor),
                button.widthAnchor.constraint(equalToConstant: buttonSize),
                button.heightAnchor.constraint(equalToConstant: buttonSize),

                label.topAnchor.constraint(equalTo: button.bottomAnchor, constant: 4),
                label.centerXAnchor.constraint(equalTo: container.centerXAnchor),
                label.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                label.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                label.bottomAnchor.constraint(equalTo: container.bottomAnchor)
            ])

            views.append(container)
        }

        let stack = UIStackView(arrangedSubviews: views)
        stack.axis = .horizontal
        stack.distribution = .fillEqually  // Distribute across full width like Android's layout_weight
        stack.alignment = .top
        return stack
    }

    private func createRow2() -> UIStackView {
        var views: [UIView] = []

        // Mute button
        let muteContainer = UIView()
        muteContainer.translatesAutoresizingMaskIntoConstraints = false

        muteButton.translatesAutoresizingMaskIntoConstraints = false
        muteButton.setImage(getAndroidIcon("microphone"), for: .normal)
        muteButton.tintColor = iconColor
        muteButton.imageView?.tintColor = iconColor
        muteButton.backgroundColor = buttonColor
        muteButton.layer.cornerRadius = buttonCornerRadius
        muteContainer.addSubview(muteButton)

        muteLabel.translatesAutoresizingMaskIntoConstraints = false
        muteLabel.text = strings.get(.mute)
        muteLabel.font = .systemFont(ofSize: 12)
        muteLabel.textColor = labelColor
        muteLabel.textAlignment = .center
        muteContainer.addSubview(muteLabel)

        NSLayoutConstraint.activate([
            muteButton.topAnchor.constraint(equalTo: muteContainer.topAnchor),
            muteButton.centerXAnchor.constraint(equalTo: muteContainer.centerXAnchor),
            muteButton.widthAnchor.constraint(equalToConstant: buttonSize),
            muteButton.heightAnchor.constraint(equalToConstant: buttonSize),
            muteLabel.topAnchor.constraint(equalTo: muteButton.bottomAnchor, constant: 4),
            muteLabel.centerXAnchor.constraint(equalTo: muteContainer.centerXAnchor),
            muteLabel.leadingAnchor.constraint(equalTo: muteContainer.leadingAnchor),
            muteLabel.trailingAnchor.constraint(equalTo: muteContainer.trailingAnchor),
            muteLabel.bottomAnchor.constraint(equalTo: muteContainer.bottomAnchor)
        ])
        views.append(muteContainer)

        // Hangup button (rounded rectangle like Android)
        let hangupContainer = UIView()
        hangupContainer.translatesAutoresizingMaskIntoConstraints = false

        hangupButton.translatesAutoresizingMaskIntoConstraints = false
        hangupButton.setImage(getAndroidIcon("phone_disconnect"), for: .normal)
        hangupButton.tintColor = .white
        hangupButton.imageView?.tintColor = .white
        hangupButton.backgroundColor = redButtonColor
        hangupButton.layer.cornerRadius = hangupCornerRadius  // Rounded rectangle, not oval
        hangupContainer.addSubview(hangupButton)

        hangupLabel.translatesAutoresizingMaskIntoConstraints = false
        hangupLabel.text = strings.get(.hangup)
        hangupLabel.font = .systemFont(ofSize: 12)
        hangupLabel.textColor = labelColor
        hangupLabel.textAlignment = .center
        hangupContainer.addSubview(hangupLabel)

        NSLayoutConstraint.activate([
            hangupButton.topAnchor.constraint(equalTo: hangupContainer.topAnchor),
            hangupButton.centerXAnchor.constraint(equalTo: hangupContainer.centerXAnchor),
            hangupButton.widthAnchor.constraint(equalToConstant: hangupWidth),
            hangupButton.heightAnchor.constraint(equalToConstant: hangupHeight),
            hangupLabel.topAnchor.constraint(equalTo: hangupButton.bottomAnchor, constant: 4),
            hangupLabel.centerXAnchor.constraint(equalTo: hangupContainer.centerXAnchor),
            hangupLabel.leadingAnchor.constraint(equalTo: hangupContainer.leadingAnchor),
            hangupLabel.trailingAnchor.constraint(equalTo: hangupContainer.trailingAnchor),
            hangupLabel.bottomAnchor.constraint(equalTo: hangupContainer.bottomAnchor)
        ])
        views.append(hangupContainer)

        // Keypad button
        let keypadContainer = UIView()
        keypadContainer.translatesAutoresizingMaskIntoConstraints = false

        keypadButton.translatesAutoresizingMaskIntoConstraints = false
        keypadButton.setImage(getAndroidIcon("numpad"), for: .normal)
        keypadButton.tintColor = iconColor
        keypadButton.imageView?.tintColor = iconColor
        keypadButton.backgroundColor = buttonColor
        keypadButton.layer.cornerRadius = buttonCornerRadius
        keypadContainer.addSubview(keypadButton)

        keypadLabel.translatesAutoresizingMaskIntoConstraints = false
        keypadLabel.text = strings.get(.keypad)
        keypadLabel.font = .systemFont(ofSize: 12)
        keypadLabel.textColor = labelColor
        keypadLabel.textAlignment = .center
        keypadContainer.addSubview(keypadLabel)

        NSLayoutConstraint.activate([
            keypadButton.topAnchor.constraint(equalTo: keypadContainer.topAnchor),
            keypadButton.centerXAnchor.constraint(equalTo: keypadContainer.centerXAnchor),
            keypadButton.widthAnchor.constraint(equalToConstant: buttonSize),
            keypadButton.heightAnchor.constraint(equalToConstant: buttonSize),
            keypadLabel.topAnchor.constraint(equalTo: keypadButton.bottomAnchor, constant: 4),
            keypadLabel.centerXAnchor.constraint(equalTo: keypadContainer.centerXAnchor),
            keypadLabel.leadingAnchor.constraint(equalTo: keypadContainer.leadingAnchor),
            keypadLabel.trailingAnchor.constraint(equalTo: keypadContainer.trailingAnchor),
            keypadLabel.bottomAnchor.constraint(equalTo: keypadContainer.bottomAnchor)
        ])
        views.append(keypadContainer)

        let stack = UIStackView(arrangedSubviews: views)
        stack.axis = .horizontal
        stack.distribution = .fillEqually  // Full width like Android
        stack.alignment = .top
        return stack
    }

    private func setupIncomingActions() {
        incomingActionsView.translatesAutoresizingMaskIntoConstraints = false
        incomingActionsView.isHidden = true
        view.addSubview(incomingActionsView)

        // Decline (red)
        declineButton.translatesAutoresizingMaskIntoConstraints = false
        declineButton.setImage(UIImage(systemName: "phone.down.fill")?.withConfiguration(UIImage.SymbolConfiguration(pointSize: 24)), for: .normal)
        declineButton.tintColor = .white
        declineButton.backgroundColor = redButtonColor
        declineButton.layer.cornerRadius = 36
        declineButton.addTarget(self, action: #selector(declineTapped), for: .touchUpInside)
        incomingActionsView.addSubview(declineButton)

        // Accept (green)
        acceptButton.translatesAutoresizingMaskIntoConstraints = false
        acceptButton.setImage(UIImage(systemName: "phone.fill")?.withConfiguration(UIImage.SymbolConfiguration(pointSize: 24)), for: .normal)
        acceptButton.tintColor = .white
        acceptButton.backgroundColor = greenButtonColor
        acceptButton.layer.cornerRadius = 36
        acceptButton.addTarget(self, action: #selector(acceptTapped), for: .touchUpInside)
        incomingActionsView.addSubview(acceptButton)

        NSLayoutConstraint.activate([
            incomingActionsView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            incomingActionsView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            incomingActionsView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -40),
            incomingActionsView.heightAnchor.constraint(equalToConstant: 80),

            declineButton.centerYAnchor.constraint(equalTo: incomingActionsView.centerYAnchor),
            declineButton.trailingAnchor.constraint(equalTo: incomingActionsView.centerXAnchor, constant: -50),
            declineButton.widthAnchor.constraint(equalToConstant: 72),
            declineButton.heightAnchor.constraint(equalToConstant: 72),

            acceptButton.centerYAnchor.constraint(equalTo: incomingActionsView.centerYAnchor),
            acceptButton.leadingAnchor.constraint(equalTo: incomingActionsView.centerXAnchor, constant: 50),
            acceptButton.widthAnchor.constraint(equalToConstant: 72),
            acceptButton.heightAnchor.constraint(equalToConstant: 72)
        ])
    }

    private func setupKeypadOverlay() {
        keypadOverlay.translatesAutoresizingMaskIntoConstraints = false
        keypadOverlay.backgroundColor = menuBackgroundColor
        keypadOverlay.isHidden = true
        view.addSubview(keypadOverlay)

        // Close button
        let closeButton = UIButton(type: .system)
        closeButton.translatesAutoresizingMaskIntoConstraints = false
        closeButton.setImage(UIImage(systemName: "chevron.down"), for: .normal)
        closeButton.tintColor = labelColor
        closeButton.addTarget(self, action: #selector(hideKeypad), for: .touchUpInside)
        keypadOverlay.addSubview(closeButton)

        // Keypad grid
        let keypad = createKeypadGrid()
        keypad.translatesAutoresizingMaskIntoConstraints = false
        keypadOverlay.addSubview(keypad)

        NSLayoutConstraint.activate([
            keypadOverlay.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            keypadOverlay.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            keypadOverlay.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            keypadOverlay.heightAnchor.constraint(equalToConstant: 420),

            closeButton.centerXAnchor.constraint(equalTo: keypadOverlay.centerXAnchor),
            closeButton.topAnchor.constraint(equalTo: keypadOverlay.topAnchor, constant: 8),
            closeButton.widthAnchor.constraint(equalToConstant: 44),
            closeButton.heightAnchor.constraint(equalToConstant: 30),

            keypad.topAnchor.constraint(equalTo: closeButton.bottomAnchor, constant: 10),
            keypad.centerXAnchor.constraint(equalTo: keypadOverlay.centerXAnchor),
            keypad.widthAnchor.constraint(equalToConstant: 280)
        ])
    }

    private func createKeypadGrid() -> UIStackView {
        let keys = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["*", "0", "#"]]
        let subs = [["", "ABC", "DEF"], ["GHI", "JKL", "MNO"], ["PQRS", "TUV", "WXYZ"], ["", "+", ""]]

        var rows: [UIStackView] = []

        for (ri, row) in keys.enumerated() {
            var buttons: [UIView] = []
            for (ci, key) in row.enumerated() {
                let container = UIView()
                container.translatesAutoresizingMaskIntoConstraints = false

                let btn = UIButton(type: .system)
                btn.setTitle(key, for: .normal)
                btn.titleLabel?.font = .systemFont(ofSize: 28)
                btn.setTitleColor(.white, for: .normal)
                btn.backgroundColor = buttonColor
                btn.layer.cornerRadius = 35
                btn.translatesAutoresizingMaskIntoConstraints = false
                btn.addTarget(self, action: #selector(dtmfTapped(_:)), for: .touchUpInside)
                container.addSubview(btn)

                let sub = UILabel()
                sub.text = subs[ri][ci]
                sub.font = .systemFont(ofSize: 10)
                sub.textColor = labelColor
                sub.textAlignment = .center
                sub.translatesAutoresizingMaskIntoConstraints = false
                container.addSubview(sub)

                NSLayoutConstraint.activate([
                    btn.topAnchor.constraint(equalTo: container.topAnchor),
                    btn.centerXAnchor.constraint(equalTo: container.centerXAnchor),
                    btn.widthAnchor.constraint(equalToConstant: 70),
                    btn.heightAnchor.constraint(equalToConstant: 70),
                    sub.topAnchor.constraint(equalTo: btn.bottomAnchor, constant: 2),
                    sub.centerXAnchor.constraint(equalTo: container.centerXAnchor),
                    sub.bottomAnchor.constraint(equalTo: container.bottomAnchor),
                    container.widthAnchor.constraint(equalToConstant: 85),
                    container.heightAnchor.constraint(equalToConstant: 90)
                ])

                buttons.append(container)
            }

            let rowStack = UIStackView(arrangedSubviews: buttons)
            rowStack.axis = .horizontal
            rowStack.distribution = .equalSpacing
            rows.append(rowStack)
        }

        let grid = UIStackView(arrangedSubviews: rows)
        grid.axis = .vertical
        grid.spacing = 5
        return grid
    }

    private func setupGestures() {
        print("[CallViewController] Setting up gestures")

        // Tap on handle to toggle menu
        let tapGesture = UITapGestureRecognizer(target: self, action: #selector(handleTap))
        tapGesture.numberOfTapsRequired = 1
        tapGesture.cancelsTouchesInView = false
        handleView.addGestureRecognizer(tapGesture)
        print("[CallViewController] Added tap gesture to handleView")

        // ALSO add tap on the entire view but only recognize in handle area
        let viewTapGesture = UITapGestureRecognizer(target: self, action: #selector(handleViewTap(_:)))
        viewTapGesture.cancelsTouchesInView = false
        viewTapGesture.delegate = self
        view.addGestureRecognizer(viewTapGesture)
        print("[CallViewController] Added tap gesture to view")

        // Swipe up to expand (on entire view)
        let swipeUp = UISwipeGestureRecognizer(target: self, action: #selector(handleSwipeUp))
        swipeUp.direction = .up
        swipeUp.delegate = self
        view.addGestureRecognizer(swipeUp)
        print("[CallViewController] Added swipe up gesture")

        // Swipe down to collapse (on entire view)
        let swipeDown = UISwipeGestureRecognizer(target: self, action: #selector(handleSwipeDown))
        swipeDown.direction = .down
        swipeDown.delegate = self
        view.addGestureRecognizer(swipeDown)
        print("[CallViewController] Added swipe down gesture")

        // Pan gesture for smoother drag on handle area
        let panGesture = UIPanGestureRecognizer(target: self, action: #selector(handlePan(_:)))
        panGesture.delegate = self
        handleView.addGestureRecognizer(panGesture)
        print("[CallViewController] Added pan gesture to handleView")
    }

    @objc private func handleViewTap(_ gesture: UITapGestureRecognizer) {
        let location = gesture.location(in: view)
        // Convert handleView frame to view's coordinate system
        let handleFrameInView = menuContainer.convert(handleView.frame, to: view)
        let extendedFrame = handleFrameInView.insetBy(dx: -50, dy: -20)  // Larger tap area

        print("[CallViewController] VIEW TAP at location=\(location), handleFrameInView=\(handleFrameInView), extendedFrame=\(extendedFrame)")

        if extendedFrame.contains(location) {
            print("[CallViewController] VIEW TAP in handle area! Toggling menu")
            toggleMenu()
        }
    }

    @objc private func handleTap() {
        print("[CallViewController] TAP detected on handle! isMenuExpanded=\(isMenuExpanded)")
        toggleMenu()
    }

    @objc private func handleSwipeUp() {
        print("[CallViewController] SWIPE UP detected!")
        expandMenu()
    }

    @objc private func handleSwipeDown() {
        print("[CallViewController] SWIPE DOWN detected!")
        collapseMenu()
    }

    // MARK: - UIGestureRecognizerDelegate

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        return true
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        // Don't recognize gestures on buttons
        let touchedView = touch.view
        print("[CallViewController] shouldReceive touch on view: \(String(describing: touchedView)), isButton: \(touchedView is UIButton)")
        if let view = touchedView, view is UIButton {
            return false
        }
        return true
    }

    @objc private func handlePan(_ gesture: UIPanGestureRecognizer) {
        let velocity = gesture.velocity(in: view)
        print("[CallViewController] PAN gesture state=\(gesture.state.rawValue), velocity.y=\(velocity.y)")

        // Cancel auto-hide timer while user is interacting
        if gesture.state == .began || gesture.state == .changed {
            cancelMenuAutoHide()
        }

        if gesture.state == .ended {
            if velocity.y < -200 {
                // Swipe up - expand
                print("[CallViewController] PAN up - expanding menu")
                animateMenu(expanded: true)
            } else if velocity.y > 200 {
                // Swipe down - collapse
                print("[CallViewController] PAN down - collapsing menu")
                animateMenu(expanded: false)
            } else if isMenuExpanded {
                // User released without clear direction, reschedule auto-hide
                scheduleMenuAutoHide()
            }
        }
    }

    // MARK: - Menu Actions

    @objc private func toggleMenu() {
        animateMenu(expanded: !isMenuExpanded)
    }

    @objc private func expandMenu() {
        animateMenu(expanded: true)
    }

    @objc private func collapseMenu() {
        if isKeypadVisible {
            hideKeypad()
        } else {
            animateMenu(expanded: false)
        }
    }

    private func animateMenu(expanded: Bool) {
        isMenuExpanded = expanded
        print("[CallViewController] Menu \(expanded ? "expanded" : "collapsed")")

        // Schedule or cancel auto-hide timer
        if expanded {
            scheduleMenuAutoHide()
        } else {
            cancelMenuAutoHide()
        }

        UIView.animate(withDuration: 0.3, delay: 0, usingSpringWithDamping: 0.8, initialSpringVelocity: 0.5) {
            self.row3HeightConstraint.constant = expanded ? 100 : 0
            // Toggle handle appearance: chevron when collapsed, line when expanded
            self.handleChevron.isHidden = expanded
            self.handleLine.isHidden = !expanded
            self.view.layoutIfNeeded()
        }
    }

    /// Schedule menu auto-hide after delay (same as Android)
    private func scheduleMenuAutoHide() {
        // Auto-hide disabled - menu stays open until user closes it
        // cancelMenuAutoHide()
        // menuAutoHideTimer = Timer.scheduledTimer(withTimeInterval: menuAutoHideDelay, repeats: false) { [weak self] _ in
        //     guard let self = self else { return }
        //     print("[CallViewController] Menu auto-hide timer fired")
        //     self.collapseMenu()
        // }
        // print("[CallViewController] Menu auto-hide scheduled in \(menuAutoHideDelay)s")
    }

    /// Cancel scheduled menu auto-hide
    private func cancelMenuAutoHide() {
        menuAutoHideTimer?.invalidate()
        menuAutoHideTimer = nil
    }

    @objc private func hideKeypad() {
        isKeypadVisible = false
        UIView.animate(withDuration: 0.25) {
            self.keypadOverlay.isHidden = true
        }
    }

    // MARK: - UI State

    /// Setup record button based on recordingMode from LinphoneManager
    /// - "disabled": hide button + label completely (INVISIBLE)
    /// - "auto": show button active (orange), not clickable (VISIBLE ACTIVE, always recording)
    /// - "on_demand": show button inactive (gray), clickable, sends *0 DTMF (VISIBLE INACTIVE)
    private func setupRecordButton() {
        // Reset recording state for new call
        isRecording = false

        recordingMode = LinphoneManager.shared.getCurrentCallRecordingMode()
        NSLog("[CallViewController] setupRecordButton: mode=\(recordingMode), isCallConnected=\(isCallConnected)")

        // Get the record button container (superview of recordButton)
        guard let recordContainer = recordButton.superview else {
            NSLog("[CallViewController] setupRecordButton: No container found")
            return
        }

        switch recordingMode {
        case "disabled":
            // INVISIBLE: Hide entire container (button + label)
            recordContainer.isHidden = true
            recordButton.isEnabled = false
            NSLog("[CallViewController] Record button HIDDEN (disabled mode)")

        case "auto":
            // VISIBLE ACTIVE: Show as always active (orange), NOT clickable
            recordContainer.isHidden = false
            recordButton.isEnabled = false
            // Gray out if not connected yet
            recordButton.alpha = isCallConnected ? 1.0 : 0.4
            recordLabel.alpha = isCallConnected ? 1.0 : 0.4
            setButtonActive(recordButton, active: isCallConnected)  // Only show orange when connected
            isRecording = isCallConnected  // Only recording when connected
            NSLog("[CallViewController] Record button ACTIVE (auto mode - always recording)")

        case "on_demand":
            // VISIBLE INACTIVE: Show clickable button, sends *0 DTMF to toggle
            recordContainer.isHidden = false
            // Only enable when call is connected
            recordButton.isEnabled = isCallConnected
            recordButton.alpha = isCallConnected ? 1.0 : 0.4
            recordLabel.alpha = isCallConnected ? 1.0 : 0.4
            setButtonActive(recordButton, active: false)
            // isRecording already reset to false above
            NSLog("[CallViewController] Record button CLICKABLE (on_demand mode), enabled=\(isCallConnected)")

        default:
            // Default to disabled for safety (hide container)
            recordContainer.isHidden = true
            recordButton.isEnabled = false
            NSLog("[CallViewController] Record button HIDDEN (unknown mode: \(recordingMode))")
        }
    }

    private func updateUIForCallState() {
        if isIncoming {
            handleView.isHidden = true
            videoButton.superview?.isHidden = true  // Hide video button container only
            muteButton.superview?.isHidden = true
            row3Container.isHidden = true
            incomingActionsView.isHidden = false
        } else {
            handleView.isHidden = false
            // Hide video button and label for external calls (PSTN doesn't support video)
            videoButton.superview?.isHidden = isExternalCall
            videoLabel.isHidden = isExternalCall
            muteButton.superview?.isHidden = false
            row3Container.isHidden = false
            incomingActionsView.isHidden = true
        }
    }

    func updateCallConnected() {
        isIncoming = false
        isCallConnected = true
        isHeld = false
        setButtonActive(holdButton, active: false)
        statusLabel.text = strings.get(.active)

        UIView.animate(withDuration: 0.3) {
            self.handleView.isHidden = false
            // Hide video button and label for external calls (PSTN doesn't support video)
            self.videoButton.superview?.isHidden = self.isExternalCall
            self.videoLabel.isHidden = self.isExternalCall
            self.muteButton.superview?.isHidden = false
            self.row3Container.isHidden = false
            self.incomingActionsView.isHidden = true
        }

        // Enable all buttons now that call is connected
        updateButtonsEnabledState()

        // Update record button state for the active call's line
        setupRecordButton()

        // Only start timer if not already running (don't reset on resume from hold)
        if callTimer == nil {
            callStartTime = Date()
            callTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
                self?.updateCallDuration()
            }
        }
    }

    private func updateCallDuration() {
        guard let startTime = callStartTime else { return }
        // Don't update duration when call is on hold - keep showing "In attesa"
        guard !isHeld else { return }
        let duration = Int(Date().timeIntervalSince(startTime))
        statusLabel.text = String(format: "%02d:%02d", duration / 60, duration % 60)
    }

    private func setButtonActive(_ button: UIButton, active: Bool, isToggle: Bool = true) {
        UIView.animate(withDuration: 0.2) {
            button.backgroundColor = active ? self.activeButtonColor : self.buttonColor
        }
    }

    /// Enable or disable buttons based on call connection state
    /// When connecting: only hangup and speaker are enabled
    /// When connected: all buttons are enabled
    /// Note: recordButton is handled by setupRecordButton() which checks isCallConnected
    private func updateButtonsEnabledState() {
        let enabled = isCallConnected

        // Buttons that require connection (excluding recordButton - handled by setupRecordButton)
        let connectionRequiredButtons = [
            videoButton, newCallButton, muteButton, keypadButton,
            transferButton, holdButton, callsButton
        ]

        let connectionRequiredLabels = [
            videoLabel, newCallLabel, muteLabel, keypadLabel,
            transferLabel, holdLabel, callsLabel
        ]

        for button in connectionRequiredButtons {
            button.isEnabled = enabled
            button.alpha = enabled ? 1.0 : 0.4
        }

        for label in connectionRequiredLabels {
            label.alpha = enabled ? 1.0 : 0.4
        }

        // Record button is handled by setupRecordButton() which respects isCallConnected

        // Speaker and hangup are always enabled
        speakerButton.isEnabled = true
        speakerButton.alpha = 1.0
        speakerLabel.alpha = 1.0

        hangupButton.isEnabled = true
        hangupButton.alpha = 1.0
        hangupLabel.alpha = 1.0
    }

    // MARK: - Button Actions

    @objc private func videoTapped() {
        NSLog("[CallViewController] Video button tapped")
        // Toggle video send - state will be updated via onVideoStateChanged callback
        LinphoneManager.shared.toggleVideoSend()
        // Update icon immediately based on current state
        let willBeSending = !isSendingVideo
        let iconName = willBeSending ? "video_camera" : "video_camera_slash"
        videoButton.setImage(getAndroidIcon(iconName), for: .normal)
    }

    @objc private func newCallTapped() {
        NSLog("[CallViewController] New call tapped - showing dialer in call mode")

        // Put current call on hold before starting new call
        if !isHeld {
            LinphoneManager.shared.pauseCallById(callId: callId)
        }

        // Get current call's line username to use for the new call
        let currentLineUsername = LinphoneManager.shared.getCurrentCallLineUsername()
        NSLog("[CallViewController] newCallTapped: using lineUsername=\(currentLineUsername ?? "nil")")

        // Present DialerViewController in call mode
        let dialerVC = DialerViewController(mode: .call)
        dialerVC.lineUsername = currentLineUsername  // Use same line as current call
        dialerVC.modalPresentationStyle = .fullScreen
        dialerVC.onCallStarted = { [weak self] in
            // Dismiss dialer and refresh call state
            self?.dismiss(animated: true)
        }
        dialerVC.onDismiss = { [weak self] in
            // Resume call if it was paused for new call
            guard let self = self else { return }
            if !self.isHeld {
                LinphoneManager.shared.resumeCallById(callId: self.callId)
            }
        }
        present(dialerVC, animated: true)
    }

    @objc private func speakerTapped() {
        // AUDIO_ROUTING_UI: Check if bluetooth is available (like Android)
        let audioSession = AVAudioSession.sharedInstance()

        // NOTE: Do NOT change category during a call - it can cause AudioUnit to stall and crash
        // The BT devices should be visible in availableInputs if BT is connected

        let availableInputs = audioSession.availableInputs ?? []
        let hasBluetooth = availableInputs.contains { $0.portType == .bluetoothHFP || $0.portType == .bluetoothA2DP || $0.portType == .bluetoothLE }

        if hasBluetooth {
            // BT available - show audio devices menu (like Android)
            NSLog("[CallViewController] Audio button clicked - BT available, showing device menu")
            showAudioDevicesMenu()
        } else {
            // No BT - simple speaker toggle (like Android)
            NSLog("[CallViewController] Audio button clicked - no BT, toggling speaker")
            isSpeaker.toggle()
            setButtonActive(speakerButton, active: isSpeaker)
            let iconName = isSpeaker ? "speaker_high" : "speaker_slash"
            speakerButton.setImage(getAndroidIcon(iconName), for: .normal)
            LinphoneManager.shared.toggleSpeaker(enabled: isSpeaker)
        }
    }

    // AUDIO_ROUTING_UI: Show audio devices menu (like Android's showAudioDevicesMenu)
    private func showAudioDevicesMenu() {
        let audioSession = AVAudioSession.sharedInstance()
        let currentRoute = audioSession.currentRoute
        let currentOutputPort = currentRoute.outputs.first?.portType
        let currentInputPort = currentRoute.inputs.first?.portType

        // Get available inputs (bluetooth devices)
        let availableInputs = audioSession.availableInputs ?? []

        // Create custom menu view
        let menuVC = UIViewController()
        menuVC.modalPresentationStyle = .pageSheet

        if #available(iOS 16.0, *) {
            if let sheet = menuVC.sheetPresentationController {
                // Custom height based on number of items (earpiece + speaker + BT devices)
                let itemCount = 2 + availableInputs.filter { $0.portType == .bluetoothHFP || $0.portType == .bluetoothA2DP || $0.portType == .bluetoothLE }.count
                let height: CGFloat = CGFloat(60 + (itemCount * 56))  // 60 header + 56 per item
                sheet.detents = [.custom { _ in height }]
                sheet.prefersGrabberVisible = true
            }
        } else if #available(iOS 15.0, *) {
            if let sheet = menuVC.sheetPresentationController {
                sheet.detents = [.medium()]
                sheet.prefersGrabberVisible = true
            }
        }

        let containerView = UIView()
        containerView.backgroundColor = .white
        menuVC.view = containerView

        let stackView = UIStackView()
        stackView.axis = .vertical
        stackView.spacing = 0
        stackView.translatesAutoresizingMaskIntoConstraints = false
        containerView.addSubview(stackView)

        NSLayoutConstraint.activate([
            stackView.topAnchor.constraint(equalTo: containerView.safeAreaLayoutGuide.topAnchor, constant: 20),
            stackView.leadingAnchor.constraint(equalTo: containerView.leadingAnchor),
            stackView.trailingAnchor.constraint(equalTo: containerView.trailingAnchor)
        ])

        // Helper to create menu item
        func createMenuItem(title: String, icon: String, isActive: Bool, action: @escaping () -> Void) -> UIView {
            let button = UIButton(type: .system)
            button.backgroundColor = isActive ? UIColor(white: 0.95, alpha: 1.0) : .white

            let hStack = UIStackView()
            hStack.axis = .horizontal
            hStack.spacing = 16
            hStack.alignment = .center
            hStack.isUserInteractionEnabled = false
            hStack.translatesAutoresizingMaskIntoConstraints = false

            let iconView = UIImageView()
            iconView.image = UIImage(systemName: icon)
            iconView.tintColor = .darkGray
            iconView.contentMode = .scaleAspectFit
            iconView.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                iconView.widthAnchor.constraint(equalToConstant: 24),
                iconView.heightAnchor.constraint(equalToConstant: 24)
            ])

            let label = UILabel()
            label.text = title
            label.textColor = .black
            label.font = .systemFont(ofSize: 17)

            let checkmark = UIImageView()
            checkmark.image = UIImage(systemName: "checkmark")
            checkmark.tintColor = UIColor(red: 0.3, green: 0.69, blue: 0.31, alpha: 1.0) // Green
            checkmark.isHidden = !isActive
            checkmark.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                checkmark.widthAnchor.constraint(equalToConstant: 24),
                checkmark.heightAnchor.constraint(equalToConstant: 24)
            ])

            hStack.addArrangedSubview(iconView)
            hStack.addArrangedSubview(label)
            hStack.addArrangedSubview(checkmark)

            button.addSubview(hStack)
            NSLayoutConstraint.activate([
                hStack.leadingAnchor.constraint(equalTo: button.leadingAnchor, constant: 20),
                hStack.trailingAnchor.constraint(equalTo: button.trailingAnchor, constant: -20),
                hStack.topAnchor.constraint(equalTo: button.topAnchor, constant: 16),
                hStack.bottomAnchor.constraint(equalTo: button.bottomAnchor, constant: -16)
            ])

            button.addAction(UIAction { [weak self, weak menuVC] _ in
                menuVC?.dismiss(animated: true)
                action()
            }, for: .touchUpInside)

            return button
        }

        // Add Earpiece
        let earpieceItem = createMenuItem(
            title: strings.get(.audioEarpiece),
            icon: "ear",
            isActive: currentOutputPort == .builtInReceiver
        ) { [weak self] in
            self?.selectAudioDevice(type: .earpiece)
        }
        stackView.addArrangedSubview(earpieceItem)

        // Add Speaker
        let speakerItem = createMenuItem(
            title: strings.get(.speakerphone),
            icon: "speaker.wave.3",
            isActive: currentOutputPort == .builtInSpeaker
        ) { [weak self] in
            self?.selectAudioDevice(type: .speaker)
        }
        stackView.addArrangedSubview(speakerItem)

        // Add Bluetooth devices
        for input in availableInputs {
            if input.portType == .bluetoothHFP || input.portType == .bluetoothA2DP || input.portType == .bluetoothLE {
                let isActive = currentInputPort == input.portType
                let btItem = createMenuItem(
                    title: input.portName,
                    icon: "headphones",
                    isActive: isActive
                ) { [weak self] in
                    self?.selectBluetoothDevice(input)
                }
                stackView.addArrangedSubview(btItem)
            }
        }

        present(menuVC, animated: true)
        NSLog("[CallViewController] Audio devices menu shown")
    }

    // AUDIO_ROUTING_UI: Device type enum
    private enum AudioDeviceType {
        case earpiece
        case speaker
        case bluetooth
    }

    // AUDIO_ROUTING_UI: Select audio device
    private func selectAudioDevice(type: AudioDeviceType) {
        let audioSession = AVAudioSession.sharedInstance()

        do {
            switch type {
            case .earpiece:
                // To switch from bluetooth to earpiece:
                // 1. Find built-in mic and set as preferred input (forces earpiece)
                // 2. Override output to none (not speaker)
                if let builtInMic = audioSession.availableInputs?.first(where: { $0.portType == .builtInMic }) {
                    try audioSession.setPreferredInput(builtInMic)
                    NSLog("[CallViewController] Set preferred input to builtInMic")
                } else {
                    try audioSession.setPreferredInput(nil)
                    NSLog("[CallViewController] No builtInMic found, cleared preferred input")
                }
                try audioSession.overrideOutputAudioPort(.none)

                isSpeaker = false
                setButtonActive(speakerButton, active: false)
                speakerButton.setImage(getAndroidIcon("speaker_slash"), for: .normal)
                speakerLabel.text = strings.get(.speakerphone)
                LinphoneManager.shared.toggleSpeaker(enabled: false)
                NSLog("[CallViewController] Selected earpiece")

            case .speaker:
                // To switch to speaker:
                // 1. Clear preferred input (removes bluetooth preference)
                // 2. Override output to speaker
                try audioSession.setPreferredInput(nil)
                try audioSession.overrideOutputAudioPort(.speaker)
                isSpeaker = true
                setButtonActive(speakerButton, active: true)
                speakerButton.setImage(getAndroidIcon("speaker_high"), for: .normal)
                speakerLabel.text = strings.get(.speakerphone)
                LinphoneManager.shared.toggleSpeaker(enabled: true)
                NSLog("[CallViewController] Selected speaker")

            case .bluetooth:
                // Handled by selectBluetoothDevice
                break
            }
        } catch {
            NSLog("[CallViewController] Failed to change audio route: \(error)")
        }
    }

    // AUDIO_ROUTING_UI: Select bluetooth device
    private func selectBluetoothDevice(_ input: AVAudioSessionPortDescription) {
        let audioSession = AVAudioSession.sharedInstance()

        do {
            // NOTE: Do NOT change category during a call - it can cause AudioUnit to stall and crash
            // Just set preferred input to the bluetooth device
            try audioSession.overrideOutputAudioPort(.none)  // Remove speaker override
            try audioSession.setPreferredInput(input)
            isSpeaker = false  // BT is not speaker
            setButtonActive(speakerButton, active: true)  // Active because audio is routed
            speakerButton.setImage(getAndroidIcon("bluetooth"), for: .normal)
            speakerLabel.text = "BT"
            NSLog("[CallViewController] Selected bluetooth: \(input.portName)")
        } catch {
            NSLog("[CallViewController] Failed to select bluetooth device: \(error)")
        }
    }

    @objc private func muteTapped() {
        isMuted.toggle()
        setButtonActive(muteButton, active: isMuted)
        // When muted, show slash icon; when unmuted show mic icon (matching Android)
        let iconName = isMuted ? "microphone_slash" : "microphone"
        muteButton.setImage(getAndroidIcon(iconName), for: .normal)
        LinphoneManager.shared.toggleMute(muted: isMuted)

        // Sync with CallKit (bidirectional sync)
        if let currentCallId = callId {
            CallKitManager.shared.setMuted(sipCallId: currentCallId, muted: isMuted)
        }
    }

    @objc private func hangupTapped() {
        if isInConference {
            // Terminate all calls in conference
            NSLog("[CallViewController] Hangup in conference mode - terminating all calls")
            LinphoneManager.shared.terminateAllCalls()
        } else if let currentCallId = callId {
            // Request CallKit to end the call - this will trigger CXEndCallAction
            // which then calls LinphoneManager.endCall and closes CallKit UI
            NSLog("[CallViewController] Hangup - requesting CallKit to end call: \(currentCallId)")
            CallKitManager.shared.endCall(sipCallId: currentCallId)
        } else {
            // Fallback: no callId, try to end current call directly
            NSLog("[CallViewController] Hangup - no callId, ending current call directly")
            LinphoneManager.shared.endCall(callId: nil)
        }
        LinphoneManager.shared.hideCallUI()
    }

    @objc private func keypadTapped() {
        isKeypadVisible = true
        keypadOverlay.isHidden = false
    }

    @objc private func transferTapped() {
        NSLog("[CallViewController] Transfer tapped - showing dialer in transfer mode")

        // Present DialerViewController in transfer mode
        let dialerVC = DialerViewController(mode: .transfer)
        dialerVC.modalPresentationStyle = .fullScreen
        dialerVC.currentCallId = callId
        dialerVC.onTransferComplete = { [weak self] in
            // Dismiss dialer after transfer completed
            self?.dismiss(animated: true)
        }
        dialerVC.onDismiss = {
            // Nothing specific to do on dismiss
        }
        present(dialerVC, animated: true)
    }

    @objc private func holdTapped() {
        isHeld.toggle()
        setButtonActive(holdButton, active: isHeld)

        if isHeld {
            LinphoneManager.shared.pauseCallById(callId: callId)
            statusLabel.text = strings.get(.onHold)
        } else {
            LinphoneManager.shared.resumeCallById(callId: callId)
            statusLabel.text = strings.get(.active)
        }

        // Sync with CallKit (bidirectional sync)
        if let currentCallId = callId {
            CallKitManager.shared.setHeld(sipCallId: currentCallId, held: isHeld)
        }
    }

    @objc private func callsTapped() {
        NSLog("[CallViewController] Calls list tapped - showing calls list")

        // Present CallsListViewController
        let callsListVC = CallsListViewController()
        callsListVC.modalPresentationStyle = .fullScreen
        callsListVC.onCallSelected = { [weak self] selectedCallId, displayName, number in
            // CallsListViewController already called switchToCall and dismiss
            // Update our UI to show the selected call
            NSLog("[CallViewController] Call selected from list: \(displayName) (\(number))")
            self?.updateForCall(callId: selectedCallId, displayName: displayName, phoneNumber: number)
        }
        callsListVC.onConferenceStarted = { [weak self] participantCount in
            // Update UI for conference mode (like Android)
            self?.updateForConference(participantCount: participantCount)
        }
        callsListVC.onDismiss = {
            // Nothing specific on dismiss
        }
        present(callsListVC, animated: true)
    }

    @objc private func recordTapped() {
        // recordingMode = "auto" means always recording, button is not clickable
        // recordingMode = "on_demand" means user can toggle with *0 DTMF
        // recordingMode = "disabled" means button is hidden (handled in setupRecordButton)
        guard recordingMode == "on_demand" else {
            NSLog("[CallViewController] Record tapped but mode is \(recordingMode)")
            return
        }

        NSLog("[CallViewController] Record tapped (on_demand) - sending *0 DTMF")

        // Send *0 DTMF to toggle recording (silent=true to not play local tones)
        LinphoneManager.shared.sendDtmfString("*0", silent: true)

        // Toggle recording state optimistically
        isRecording.toggle()
        setButtonActive(recordButton, active: isRecording)

        // Show toast feedback
        let message = isRecording
            ? strings.get(.recordingStarted)
            : strings.get(.recordingStopped)

        // Show toast (using CallErrorToast for simplicity)
        CallErrorToast.show(message: message)

        NSLog("[CallViewController] Recording \(isRecording ? "started" : "stopped")")
    }

    @objc private func declineTapped() {
        LinphoneManager.shared.declineCall(callId: callId)
        LinphoneManager.shared.hideCallUI()
    }

    @objc private func acceptTapped() {
        LinphoneManager.shared.acceptCall(callId: callId)
        updateCallConnected()
    }

    @objc private func dtmfTapped(_ sender: UIButton) {
        guard let digit = sender.titleLabel?.text else { return }
        LinphoneManager.shared.sendDtmf(digit)

        UIView.animate(withDuration: 0.1, animations: {
            sender.transform = CGAffineTransform(scaleX: 0.95, y: 0.95)
        }) { _ in
            UIView.animate(withDuration: 0.1) {
                sender.transform = .identity
            }
        }
    }

    // MARK: - Notifications

    /// AUDIO_ROUTING_UI: Handle audio route changes (from CallKit, Control Center, bluetooth connect/disconnect)
    @objc private func handleAudioRouteChange(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let reasonValue = userInfo[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: reasonValue) else {
            return
        }

        NSLog("[CallViewController] Audio route changed, reason: \(reason.rawValue)")

        // Update button on main thread
        DispatchQueue.main.async { [weak self] in
            self?.updateAudioButtonForCurrentRoute()
        }
    }

    @objc private func handleCallStateChange(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let eventName = userInfo["eventName"] as? String,
              let detail = userInfo["detail"] as? [String: Any] else { return }

        DispatchQueue.main.async { [weak self] in
            switch eventName {
            case "callConnected":
                self?.updateCallConnected()
            case "callEnded":
                // Don't hide UI immediately - let showCallEnded handle the 2 second delay
                // LinphoneManager will call showCallEnded which waits 2 seconds before hiding
                NSLog("[CallViewController] Received callEnded notification - UI will be hidden after delay")
                break
            case "callError":
                if let message = detail["message"] as? String {
                    self?.showError(message)
                }
            case "callFailed":
                if let error = detail["error"] as? String {
                    self?.showError(error)
                }
            case "callState":
                if let state = detail["state"] as? String {
                    self?.handleState(state)
                }
            default:
                break
            }
        }
    }

    private func showError(_ message: String) {
        CallErrorToast.show(message: message)
        LinphoneManager.shared.hideCallUI()
    }

    private func handleState(_ state: String) {
        switch state {
        case "Connected", "StreamsRunning":
            updateCallConnected()
        case "Paused", "PausedByRemote":
            isHeld = true
            setButtonActive(holdButton, active: true)
            statusLabel.text = strings.get(.onHold)
        case "Resuming":
            isHeld = false
            setButtonActive(holdButton, active: false)
            statusLabel.text = strings.get(.resuming)
        case "Error":
            if let pendingError = LinphoneManager.shared.getPendingCallError() {
                showError(pendingError.message)
            } else {
                showError(strings.get(.callError))
            }
        case "End", "Released":
            // Don't hide UI here - LinphoneManager handles the delay via showCallEnded
            NSLog("[CallViewController] handleState: \(state) - UI will be hidden by LinphoneManager after delay")
            break
        default:
            break
        }
    }

    // MARK: - Avatar Loading

    /// Set default avatar (app icon or person placeholder)
    private func setDefaultAvatar() {
        if let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any],
           let primaryIcon = icons["CFBundlePrimaryIcon"] as? [String: Any],
           let iconFiles = primaryIcon["CFBundleIconFiles"] as? [String],
           let lastIcon = iconFiles.last,
           let appIcon = UIImage(named: lastIcon) {
            avatarImageView.image = appIcon
        } else {
            avatarImageView.image = UIImage(systemName: "person.fill")
            avatarImageView.tintColor = themeColors.textSecondary
        }
    }

    /// Load avatar from URL string (convenience method)
    func loadAvatarFromUrl(_ urlString: String) {
        guard let url = URL(string: urlString) else {
            NSLog("[CallViewController] Invalid avatar URL string: \(urlString)")
            return
        }
        loadAvatarFromUrl(url)
    }

    /// Load avatar from URL asynchronously (like Android)
    func loadAvatarFromUrl(_ url: URL) {
        NSLog("[CallViewController] Loading avatar from URL: \(url)")

        URLSession.shared.dataTask(with: url) { [weak self] data, response, error in
            guard let self = self else { return }

            if let error = error {
                NSLog("[CallViewController] Failed to load avatar: \(error.localizedDescription)")
                return
            }

            guard let httpResponse = response as? HTTPURLResponse,
                  httpResponse.statusCode == 200 else {
                NSLog("[CallViewController] Avatar URL returned non-200 status")
                return
            }

            guard let data = data, let image = UIImage(data: data) else {
                NSLog("[CallViewController] Failed to create image from avatar data")
                return
            }

            DispatchQueue.main.async {
                NSLog("[CallViewController] Avatar loaded successfully")
                self.avatarImageView.image = image
            }
        }.resume()
    }

    // MARK: - SF Symbols Helper

    /// Gets an SF Symbol icon by Android name
    /// Maps Android icon names to equivalent SF Symbols
    private func getAndroidIcon(_ name: String) -> UIImage? {
        let sfSymbolName: String
        switch name {
        case "video_camera": sfSymbolName = "video"
        case "video_camera_slash": sfSymbolName = "video.slash"
        case "phone_plus": sfSymbolName = "phone.badge.plus"
        case "speaker_high": sfSymbolName = "speaker.wave.3"
        case "speaker_slash": sfSymbolName = "speaker.slash"
        case "bluetooth": sfSymbolName = "headphones"  // SF Symbols doesn't have bluetooth icon, use headphones
        case "headset": sfSymbolName = "headphones"
        case "microphone": sfSymbolName = "mic"
        case "microphone_slash": sfSymbolName = "mic.slash"
        case "numpad": sfSymbolName = "circle.grid.3x3"
        case "phone_transfer": sfSymbolName = "phone.arrow.right"
        case "pause": sfSymbolName = "pause"
        case "phone_list": sfSymbolName = "phone"
        case "record_fill": sfSymbolName = "record.circle"
        case "phone_disconnect": sfSymbolName = "phone.down"
        case "caret_up": sfSymbolName = "chevron.up"
        default: return nil
        }
        let config = UIImage.SymbolConfiguration(pointSize: 24, weight: .medium)
        return UIImage(systemName: sfSymbolName, withConfiguration: config)?.withTintColor(iconColor, renderingMode: .alwaysOriginal)
    }
}


// MARK: - Navigation Controller for Rotation Support

/// Custom UINavigationController that delegates rotation to its topViewController
class CallNavigationController: UINavigationController {
    override var shouldAutorotate: Bool {
        return topViewController?.shouldAutorotate ?? true
    }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        return topViewController?.supportedInterfaceOrientations ?? .all
    }

    override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation {
        return topViewController?.preferredInterfaceOrientationForPresentation ?? .portrait
    }
}
