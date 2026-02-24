import UIKit

/// Calls list screen showing all active calls with their status
/// Equivalent to Android's CallsListActivity.kt
///
/// Features:
/// - Shows all calls (active and paused) with status indicator
/// - Tap on paused call to switch to it (current call goes on hold)
/// - Conference button appears when 2+ calls
/// - Transfer button on paused calls for attended transfer
class CallsListViewController: UIViewController {

    // MARK: - Callbacks

    var onCallSelected: ((String, String, String) -> Void)?  // callId, displayName, number
    var onConferenceStarted: ((Int) -> Void)?  // participant count
    var onDismiss: (() -> Void)?

    // MARK: - Localization

    private let strings = LocalizedStrings.shared

    // MARK: - UI Components

    // Header
    private let headerSection = UIView()
    private let headerCallerName = UILabel()
    private let headerCallStatus = UILabel()

    // Title bar
    private let titleBar = UIView()
    private let backButton = UIButton(type: .system)
    private let titleLabel = UILabel()
    private let conferenceButton = UIButton(type: .system)

    // Calls list
    private let callsTableView = UITableView()
    private let emptyMessage = UILabel()

    // MARK: - Data

    private var calls: [CallInfo] = []

    // MARK: - Data Types

    struct CallInfo {
        let callId: String
        let displayName: String
        let number: String
        let state: String
        let isActive: Bool
        let isInConference: Bool
        let avatarUrl: String?
    }

    // MARK: - Lifecycle

    override func viewDidLoad() {
        super.viewDidLoad()
        setupUI()
        setupConstraints()
        setupListeners()
        loadCalls()

        NSLog("[CallsListViewController] viewDidLoad")
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        applyTheme()
        loadCalls()
    }

    // MARK: - Theme

    private func applyTheme() {
        let colors = ThemeHelper.shared.getColors()
        let isDark = colors.isDark

        // Main background
        view.backgroundColor = colors.background

        // Title bar
        titleLabel.textColor = isDark ? .white : UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        backButton.tintColor = isDark ? .white : UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        conferenceButton.tintColor = isDark ? .white : UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)

        // Empty message
        emptyMessage.textColor = colors.textSecondary

        // Reload table to update cell colors
        callsTableView.reloadData()

        // Status bar style
        setNeedsStatusBarAppearanceUpdate()
    }

    // MARK: - Setup UI

    private func setupUI() {
        view.backgroundColor = UIColor(red: 18/255, green: 18/255, blue: 18/255, alpha: 1)  // #121212 dialer gray

        // Header section
        headerSection.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        view.addSubview(headerSection)

        headerCallerName.font = .systemFont(ofSize: 18, weight: .semibold)
        headerCallerName.textColor = .white
        headerSection.addSubview(headerCallerName)

        headerCallStatus.font = .systemFont(ofSize: 14)
        headerCallStatus.textColor = .white
        headerSection.addSubview(headerCallStatus)

        // Title bar
        view.addSubview(titleBar)

        backButton.setImage(UIImage(systemName: "chevron.left"), for: .normal)
        backButton.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        titleBar.addSubview(backButton)

        titleLabel.text = strings.get(.callsListTitle)
        titleLabel.font = .systemFont(ofSize: 24, weight: .semibold)
        titleLabel.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        titleBar.addSubview(titleLabel)

        conferenceButton.setImage(UIImage(systemName: "person.3.fill"), for: .normal)
        conferenceButton.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        conferenceButton.isHidden = true
        titleBar.addSubview(conferenceButton)

        // Calls table
        callsTableView.backgroundColor = .clear
        callsTableView.separatorStyle = .none
        callsTableView.delegate = self
        callsTableView.dataSource = self
        callsTableView.register(CallListCell.self, forCellReuseIdentifier: "CallListCell")
        view.addSubview(callsTableView)

        // Empty message
        emptyMessage.text = strings.get(.noActiveCall)
        emptyMessage.font = .systemFont(ofSize: 16)
        emptyMessage.textColor = .gray
        emptyMessage.textAlignment = .center
        emptyMessage.isHidden = true
        view.addSubview(emptyMessage)
    }

    private func setupConstraints() {
        [headerSection, headerCallerName, headerCallStatus, titleBar, backButton,
         titleLabel, conferenceButton, callsTableView, emptyMessage].forEach {
            $0.translatesAutoresizingMaskIntoConstraints = false
        }

        NSLayoutConstraint.activate([
            // Header section
            headerSection.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            headerSection.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            headerSection.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            headerSection.heightAnchor.constraint(equalToConstant: 60),

            headerCallerName.leadingAnchor.constraint(equalTo: headerSection.leadingAnchor, constant: 16),
            headerCallerName.topAnchor.constraint(equalTo: headerSection.topAnchor, constant: 12),

            headerCallStatus.leadingAnchor.constraint(equalTo: headerSection.leadingAnchor, constant: 16),
            headerCallStatus.topAnchor.constraint(equalTo: headerCallerName.bottomAnchor, constant: 4),

            // Title bar
            titleBar.topAnchor.constraint(equalTo: headerSection.bottomAnchor),
            titleBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            titleBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            titleBar.heightAnchor.constraint(equalToConstant: 56),

            backButton.leadingAnchor.constraint(equalTo: titleBar.leadingAnchor, constant: 8),
            backButton.centerYAnchor.constraint(equalTo: titleBar.centerYAnchor),
            backButton.widthAnchor.constraint(equalToConstant: 44),
            backButton.heightAnchor.constraint(equalToConstant: 44),

            titleLabel.leadingAnchor.constraint(equalTo: backButton.trailingAnchor, constant: 8),
            titleLabel.centerYAnchor.constraint(equalTo: titleBar.centerYAnchor),

            conferenceButton.trailingAnchor.constraint(equalTo: titleBar.trailingAnchor, constant: -16),
            conferenceButton.centerYAnchor.constraint(equalTo: titleBar.centerYAnchor),
            conferenceButton.widthAnchor.constraint(equalToConstant: 44),
            conferenceButton.heightAnchor.constraint(equalToConstant: 44),

            // Calls table
            callsTableView.topAnchor.constraint(equalTo: titleBar.bottomAnchor, constant: 8),
            callsTableView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            callsTableView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            callsTableView.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            // Empty message
            emptyMessage.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            emptyMessage.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    private func setupListeners() {
        backButton.addTarget(self, action: #selector(backTapped), for: .touchUpInside)
        conferenceButton.addTarget(self, action: #selector(conferenceTapped), for: .touchUpInside)
    }

    // MARK: - Load Calls

    private func loadCalls() {
        NSLog("[CallsListViewController] Loading calls...")

        calls = LinphoneManager.shared.getAllCalls().map { call in
            CallInfo(
                callId: call.callId,
                displayName: call.displayName,
                number: call.number,
                state: call.state,
                isActive: call.isActive,
                isInConference: call.isInConference,
                avatarUrl: call.avatarUrl
            )
        }

        let hasConference = LinphoneManager.shared.hasActiveConference()

        NSLog("[CallsListViewController] Loaded \(calls.count) calls, conference: \(hasConference)")

        // Update UI
        if calls.isEmpty {
            emptyMessage.isHidden = false
            callsTableView.isHidden = true
            conferenceButton.isHidden = true
            headerSection.isHidden = true
        } else {
            emptyMessage.isHidden = true
            callsTableView.isHidden = false

            // Show conference button if 2+ calls and not already in conference
            conferenceButton.isHidden = calls.count < 2 || hasConference

            // Update header
            if hasConference {
                headerSection.isHidden = false
                let callsInConference = calls.filter { $0.isInConference }.count
                headerCallerName.text = strings.get(.conference)
                headerCallStatus.text = "\(callsInConference) \(strings.get(.participants))"
            } else if let activeCall = calls.first(where: { $0.isActive }) {
                headerSection.isHidden = false
                headerCallerName.text = activeCall.displayName
                headerCallStatus.text = activeCall.state
            } else if let firstCall = calls.first {
                headerSection.isHidden = false
                headerCallerName.text = firstCall.displayName
                headerCallStatus.text = firstCall.state
            } else {
                headerSection.isHidden = true
            }
        }

        callsTableView.reloadData()
    }

    // MARK: - Actions

    @objc private func backTapped() {
        onDismiss?()
        dismiss(animated: true)
    }

    @objc private func conferenceTapped() {
        NSLog("[CallsListViewController] Starting conference...")

        // Get participant count before starting
        let participantCount = calls.count

        LinphoneManager.shared.startConference()
        CallErrorToast.show(message: strings.get(.conferenceStarted))

        // Notify callback and navigate back to call screen
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            self?.onConferenceStarted?(participantCount)
            self?.dismiss(animated: true)
        }
    }

    private func handleCallSelected(_ callInfo: CallInfo) {
        NSLog("[CallsListViewController] Call selected: \(callInfo.displayName) (\(callInfo.state))")

        // If already active or in conference, just go back to call screen
        if callInfo.isActive || callInfo.isInConference {
            onCallSelected?(callInfo.callId, callInfo.displayName, callInfo.number)
            dismiss(animated: true)
            return
        }

        // Switch to this call
        LinphoneManager.shared.switchToCall(callId: callInfo.callId)
        NSLog("[CallsListViewController] Switching to call: \(callInfo.displayName)")

        // Notify and navigate back to call screen
        onCallSelected?(callInfo.callId, callInfo.displayName, callInfo.number)
        dismiss(animated: true)
    }

    private func onTransferCall(_ callInfo: CallInfo) {
        NSLog("[CallsListViewController] Transfer requested for call: \(callInfo.displayName)")

        // Find active call
        guard let activeCall = calls.first(where: { $0.isActive && !$0.isInConference }) else {
            CallErrorToast.show(message: strings.get(.noActiveCallToTransfer))
            return
        }

        // Show confirmation
        let alert = UIAlertController(
            title: strings.get(.attendedTransfer),
            message: "\(strings.get(.transfer)) \(callInfo.displayName) (\(callInfo.number))?",
            preferredStyle: .alert
        )

        alert.addAction(UIAlertAction(title: strings.get(.transfer), style: .default) { [weak self] _ in
            self?.executeTransfer(from: activeCall, to: callInfo)
        })

        alert.addAction(UIAlertAction(title: strings.get(.cancel), style: .cancel))

        present(alert, animated: true)
    }

    private func executeTransfer(from activeCall: CallInfo, to pausedCall: CallInfo) {
        NSLog("[CallsListViewController] Transferring \(activeCall.displayName) to \(pausedCall.displayName)")

        LinphoneManager.shared.transferCallToCall(fromCallId: activeCall.callId, toCallId: pausedCall.callId)
        CallErrorToast.show(message: strings.get(.transferStarted))
        dismiss(animated: true)
    }
}

// MARK: - UITableViewDelegate & DataSource

extension CallsListViewController: UITableViewDelegate, UITableViewDataSource {

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        return calls.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "CallListCell", for: indexPath) as! CallListCell
        let callInfo = calls[indexPath.row]
        cell.configure(with: callInfo, showTransferButton: !callInfo.isActive && !callInfo.isInConference && calls.count > 1)
        cell.onTransferTapped = { [weak self] in
            self?.onTransferCall(callInfo)
        }
        return cell
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        let callInfo = calls[indexPath.row]
        handleCallSelected(callInfo)
    }

    func tableView(_ tableView: UITableView, heightForRowAt indexPath: IndexPath) -> CGFloat {
        return 72
    }
}

// MARK: - Call List Cell

class CallListCell: UITableViewCell {

    var onTransferTapped: (() -> Void)?

    private let avatarBackground = UIView()
    private let avatarInitials = UILabel()
    private let nameLabel = UILabel()
    private let statusLabel = UILabel()
    private let callIcon = UIImageView()
    private let transferButton = UIButton(type: .system)

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        setupUI()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    private func setupUI() {
        backgroundColor = .clear
        selectionStyle = .none

        avatarBackground.backgroundColor = UIColor(red: 15/255, green: 30/255, blue: 50/255, alpha: 1)
        avatarBackground.layer.cornerRadius = 24
        contentView.addSubview(avatarBackground)

        avatarInitials.font = .systemFont(ofSize: 16, weight: .semibold)
        avatarInitials.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        avatarInitials.textAlignment = .center
        avatarBackground.addSubview(avatarInitials)

        nameLabel.font = .systemFont(ofSize: 16, weight: .medium)
        nameLabel.textColor = .white
        contentView.addSubview(nameLabel)

        statusLabel.font = .systemFont(ofSize: 14)
        statusLabel.textColor = .gray
        contentView.addSubview(statusLabel)

        callIcon.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        contentView.addSubview(callIcon)

        transferButton.setImage(UIImage(systemName: "arrow.right.arrow.left"), for: .normal)
        transferButton.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        transferButton.addTarget(self, action: #selector(transferTapped), for: .touchUpInside)
        transferButton.isHidden = true
        contentView.addSubview(transferButton)

        // Constraints
        avatarBackground.translatesAutoresizingMaskIntoConstraints = false
        avatarInitials.translatesAutoresizingMaskIntoConstraints = false
        nameLabel.translatesAutoresizingMaskIntoConstraints = false
        statusLabel.translatesAutoresizingMaskIntoConstraints = false
        callIcon.translatesAutoresizingMaskIntoConstraints = false
        transferButton.translatesAutoresizingMaskIntoConstraints = false

        NSLayoutConstraint.activate([
            avatarBackground.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 16),
            avatarBackground.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            avatarBackground.widthAnchor.constraint(equalToConstant: 48),
            avatarBackground.heightAnchor.constraint(equalToConstant: 48),

            avatarInitials.centerXAnchor.constraint(equalTo: avatarBackground.centerXAnchor),
            avatarInitials.centerYAnchor.constraint(equalTo: avatarBackground.centerYAnchor),

            nameLabel.leadingAnchor.constraint(equalTo: avatarBackground.trailingAnchor, constant: 12),
            nameLabel.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 16),
            nameLabel.trailingAnchor.constraint(equalTo: callIcon.leadingAnchor, constant: -8),

            statusLabel.leadingAnchor.constraint(equalTo: avatarBackground.trailingAnchor, constant: 12),
            statusLabel.topAnchor.constraint(equalTo: nameLabel.bottomAnchor, constant: 4),

            callIcon.trailingAnchor.constraint(equalTo: transferButton.leadingAnchor, constant: -12),
            callIcon.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            callIcon.widthAnchor.constraint(equalToConstant: 24),
            callIcon.heightAnchor.constraint(equalToConstant: 24),

            transferButton.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16),
            transferButton.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            transferButton.widthAnchor.constraint(equalToConstant: 44),
            transferButton.heightAnchor.constraint(equalToConstant: 44),
        ])
    }

    @objc private func transferTapped() {
        onTransferTapped?()
    }

    func configure(with callInfo: CallsListViewController.CallInfo, showTransferButton: Bool) {
        // Apply theme colors
        let colors = ThemeHelper.shared.getColors()
        let isDark = colors.isDark

        nameLabel.text = callInfo.displayName
        nameLabel.textColor = colors.textPrimary

        avatarInitials.text = getInitials(callInfo.displayName)
        transferButton.isHidden = !showTransferButton

        // Avatar background - lighter in light mode
        let defaultAvatarBg = isDark
            ? UIColor(red: 15/255, green: 30/255, blue: 50/255, alpha: 1)
            : UIColor(red: 200/255, green: 215/255, blue: 235/255, alpha: 1)

        // Status and colors based on state
        if callInfo.isInConference {
            statusLabel.text = LocalizedStrings.shared.get(.conference)
            statusLabel.textColor = UIColor(red: 33/255, green: 150/255, blue: 243/255, alpha: 1) // Blue
            callIcon.image = UIImage(systemName: "person.3.fill")
            callIcon.tintColor = UIColor(red: 33/255, green: 150/255, blue: 243/255, alpha: 1)

            // Blue avatar for conference
            avatarBackground.backgroundColor = isDark
                ? UIColor(red: 0.1, green: 0.15, blue: 0.3, alpha: 1)
                : UIColor(red: 0.8, green: 0.85, blue: 0.95, alpha: 1)
            avatarInitials.textColor = UIColor(red: 100/255, green: 181/255, blue: 246/255, alpha: 1)
        } else if callInfo.isActive {
            statusLabel.text = LocalizedStrings.shared.get(.active)
            statusLabel.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1) // Green
            callIcon.image = UIImage(systemName: "phone.fill")
            callIcon.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)

            avatarBackground.backgroundColor = defaultAvatarBg
            avatarInitials.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        } else {
            statusLabel.text = LocalizedStrings.shared.get(.paused)
            statusLabel.textColor = colors.textSecondary
            callIcon.image = UIImage(systemName: "pause.fill")
            callIcon.tintColor = colors.textSecondary

            avatarBackground.backgroundColor = defaultAvatarBg
            avatarInitials.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        }
    }

    private func getInitials(_ name: String) -> String {
        let parts = name.trimmingCharacters(in: .whitespaces).split(separator: " ").filter { !$0.isEmpty }
        switch parts.count {
        case 0:
            return "?"
        case 1:
            return String(parts[0].prefix(2)).uppercased()
        default:
            let first = parts[0].first?.uppercased() ?? ""
            let second = parts[1].first?.uppercased() ?? ""
            return first + second
        }
    }
}
