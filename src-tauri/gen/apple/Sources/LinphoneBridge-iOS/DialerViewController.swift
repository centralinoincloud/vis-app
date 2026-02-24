import UIKit

/// Dialer screen for making new calls and transferring calls
/// Equivalent to Android's DialerActivity.kt
///
/// Features:
/// - Search contacts or enter number directly
/// - Numpad overlay for manual number entry
/// - Letter-indexed contact list with avatar initials
/// - Device contact badge (mobile icon) for phone book contacts
/// - Grouped contacts with multiple numbers support
/// - Two modes: call (new call) and transfer (blind transfer)
class DialerViewController: UIViewController {

    // MARK: - Mode

    enum Mode {
        case call      // New call mode
        case transfer  // Transfer mode (shows active call header)
    }

    // MARK: - Properties

    var mode: Mode = .call
    var callerName: String?
    var callerNumber: String?
    var currentCallId: String?  // Current call ID (for transfer mode)
    var lineUsername: String?   // Line to use for new calls (preserves line from current call)

    // Callbacks
    var onCallStarted: (() -> Void)?
    var onTransferComplete: (() -> Void)?
    var onDismiss: (() -> Void)?

    // MARK: - Localization

    private let strings = LocalizedStrings.shared

    // MARK: - UI Components

    // Header (transfer mode only)
    private let activeCallHeader = UIView()
    private let headerCallerName = UILabel()
    private let headerCallStatus = UILabel()

    // Title bar
    private let titleBar = UIView()
    private let backButton = UIButton(type: .system)
    private let titleLabel = UILabel()

    // Current calls section (transfer mode only)
    private let currentCallsSection = UIView()
    private let currentCallsLabel = UILabel()
    private let currentCallsStatus = UILabel()
    private let heldCallsTableView = UITableView()

    // Search
    private let searchContainer = UIView()
    private let searchIcon = UIImageView()
    private let searchInput = UITextField()
    private let clearButton = UIButton(type: .system)

    // Filter tabs (Tutti, Mobile, Rubrica, Interni, Utenti)
    private let filterScrollView = UIScrollView()
    private let filterStackView = UIStackView()
    private var filterButtons: [UIButton] = []
    private var selectedFilter: String = "all"  // all, mobile, directory, internals, users
    private let filterOptions: [(id: String, label: String)] = [
        ("all", "Tutti"),
        ("mobile", "Mobile"),
        ("directory", "Rubrica"),
        ("internals", "Interni"),
        ("users", "Utenti")
    ]

    // Sub-tabs for Interni (visible only when Interni is selected)
    private let subtabsContainer = UIView()
    private let subtabLines = UIButton(type: .system)
    private let subtabDepartments = UIButton(type: .system)
    private var selectedSubtab: String = "lines"  // "lines" or "departments"

    // Contacts
    private let loadingIndicator = UIActivityIndicatorView(style: .medium)
    private let emptyMessage = UILabel()
    private let contactsTableView = UITableView()

    // Numpad overlay
    private let numpadOverlay = UIView()
    private let numpadBackdrop = UIView()
    private let numpadContainer = UIView()
    private let numpadDisplay = UITextField()
    private let numpadBackspace = UIButton(type: .system)
    private let numpadCallButton = UIButton(type: .system)
    private var numpadButtons: [UIButton] = []

    // FAB
    private let fabNumpad = UIButton(type: .system)

    // Dynamic constraints
    private var currentCallsSectionHeightConstraint: NSLayoutConstraint?

    // MARK: - Data

    private var groupedContacts: [GroupedContact] = []
    private var heldCalls: [HeldCallInfo] = []

    // MARK: - Data Types

    /// Phone number with type description
    struct PhoneNumber {
        let number: String
        let numberType: String  // "Cellulare", "Interno", "Lavoro", etc.
    }

    /// Grouped contact with multiple phone numbers
    struct GroupedContact {
        let name: String
        let initials: String
        let numbers: [PhoneNumber]
        let isDeviceContact: Bool  // true = from phone book (shows mobile badge)
        let showLetterIndex: Bool
        let letterIndex: String
    }

    struct HeldCallInfo {
        let callId: String
        let displayName: String
        let number: String
        let duration: Int
    }

    // MARK: - Initialization

    init(mode: Mode) {
        self.mode = mode
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    // MARK: - Lifecycle

    override func viewDidLoad() {
        super.viewDidLoad()
        setupUI()
        setupConstraints()
        setupListeners()
        configureForMode()

        NSLog("[DialerViewController] viewDidLoad - mode: \(mode)")
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        applyTheme()

        if mode == .transfer {
            loadHeldCalls()
        }

        // For "users" and "internals" filters, load all data immediately
        if selectedFilter == "users" || selectedFilter == "internals" {
            loadFilterData()
        }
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

        // Search container
        searchContainer.backgroundColor = colors.inputBackground
        searchInput.textColor = colors.textPrimary
        searchInput.attributedPlaceholder = NSAttributedString(
            string: strings.get(.searchContactsOrNumber),
            attributes: [.foregroundColor: colors.inputHint]
        )
        searchIcon.tintColor = colors.textSecondary
        clearButton.tintColor = colors.textSecondary

        // Contact labels
        currentCallsLabel.textColor = colors.textPrimary
        currentCallsStatus.textColor = colors.textSecondary

        // Numpad overlay
        numpadContainer.backgroundColor = isDark
            ? UIColor(red: 50/255, green: 50/255, blue: 50/255, alpha: 1)
            : UIColor(red: 240/255, green: 240/255, blue: 240/255, alpha: 1)

        // Numpad display text (dialed number)
        numpadDisplay.textColor = colors.textPrimary
        numpadBackspace.tintColor = colors.textPrimary

        // Update filter buttons
        for (index, button) in filterButtons.enumerated() {
            let isSelected = filterOptions[index].id == selectedFilter
            if isSelected {
                button.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1) // Teal
                button.setTitleColor(.white, for: .normal)
            } else {
                button.backgroundColor = isDark
                    ? UIColor(red: 60/255, green: 60/255, blue: 60/255, alpha: 1)
                    : UIColor(red: 200/255, green: 200/255, blue: 200/255, alpha: 1)
                button.setTitleColor(isDark ? .lightGray : .darkGray, for: .normal)
            }
        }

        // Update numpad buttons
        for button in numpadButtons {
            button.backgroundColor = isDark
                ? UIColor(red: 80/255, green: 80/255, blue: 80/255, alpha: 1)
                : UIColor(red: 220/255, green: 220/255, blue: 220/255, alpha: 1)
            button.setTitleColor(colors.textPrimary, for: .normal)
        }

        // Reload table to update cell colors
        contactsTableView.reloadData()
        heldCallsTableView.reloadData()

        // Status bar style
        setNeedsStatusBarAppearanceUpdate()
    }

    // MARK: - Setup UI

    private func setupUI() {
        view.backgroundColor = UIColor(red: 18/255, green: 18/255, blue: 18/255, alpha: 1)  // #121212 dialer gray

        // Active call header (transfer mode)
        activeCallHeader.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1) // Teal
        view.addSubview(activeCallHeader)

        headerCallerName.font = .systemFont(ofSize: 18, weight: .semibold)
        headerCallerName.textColor = .white
        activeCallHeader.addSubview(headerCallerName)

        headerCallStatus.font = .systemFont(ofSize: 14)
        headerCallStatus.textColor = .white
        activeCallHeader.addSubview(headerCallStatus)

        // Title bar
        view.addSubview(titleBar)

        backButton.setImage(UIImage(systemName: "chevron.left"), for: .normal)
        backButton.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        titleBar.addSubview(backButton)

        titleLabel.font = .systemFont(ofSize: 24, weight: .semibold)
        titleLabel.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        titleBar.addSubview(titleLabel)

        // Current calls section (transfer mode)
        view.addSubview(currentCallsSection)

        currentCallsLabel.font = .systemFont(ofSize: 14, weight: .medium)
        currentCallsLabel.textColor = .white
        currentCallsLabel.text = strings.get(.currentCalls)
        currentCallsSection.addSubview(currentCallsLabel)

        currentCallsStatus.font = .systemFont(ofSize: 14)
        currentCallsStatus.textColor = .gray
        currentCallsStatus.text = strings.get(.noCallsOnHold)
        currentCallsSection.addSubview(currentCallsStatus)

        heldCallsTableView.backgroundColor = .clear
        heldCallsTableView.separatorStyle = .none
        heldCallsTableView.delegate = self
        heldCallsTableView.dataSource = self
        heldCallsTableView.register(HeldCallCell.self, forCellReuseIdentifier: "HeldCallCell")
        currentCallsSection.addSubview(heldCallsTableView)

        // Search container
        searchContainer.backgroundColor = UIColor(white: 0.15, alpha: 1)
        searchContainer.layer.cornerRadius = 25
        searchContainer.layer.borderWidth = 1
        searchContainer.layer.borderColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1).cgColor
        view.addSubview(searchContainer)

        searchIcon.image = UIImage(systemName: "magnifyingglass")
        searchIcon.tintColor = .gray
        searchContainer.addSubview(searchIcon)

        searchInput.placeholder = strings.get(.searchContactsOrNumber)
        searchInput.textColor = .white
        searchInput.attributedPlaceholder = NSAttributedString(
            string: strings.get(.searchContactsOrNumber),
            attributes: [.foregroundColor: UIColor.gray]
        )
        searchInput.returnKeyType = .search
        searchInput.delegate = self
        searchContainer.addSubview(searchInput)

        clearButton.setImage(UIImage(systemName: "xmark.circle.fill"), for: .normal)
        clearButton.tintColor = .gray
        clearButton.isHidden = true
        searchContainer.addSubview(clearButton)

        // Filter tabs
        filterScrollView.showsHorizontalScrollIndicator = false
        filterScrollView.showsVerticalScrollIndicator = false
        view.addSubview(filterScrollView)

        filterStackView.axis = .horizontal
        filterStackView.spacing = 8
        filterStackView.alignment = .center
        filterScrollView.addSubview(filterStackView)

        // Load saved filter from KeychainManager
        let savedFilter = KeychainManager.shared.getContactsFilter()

        // Handle backward compatibility: convert old "lines"/"departments" to "internals" with subtab
        if savedFilter == "lines" {
            selectedFilter = "internals"
            selectedSubtab = "lines"
        } else if savedFilter == "departments" {
            selectedFilter = "internals"
            selectedSubtab = "departments"
        } else {
            selectedFilter = savedFilter
        }

        // Create filter buttons
        for option in filterOptions {
            let button = UIButton(type: .system)
            button.setTitle(option.label, for: .normal)
            button.titleLabel?.font = .systemFont(ofSize: 14, weight: .medium)
            button.layer.cornerRadius = 16
            button.contentEdgeInsets = UIEdgeInsets(top: 8, left: 16, bottom: 8, right: 16)
            button.tag = filterOptions.firstIndex(where: { $0.id == option.id }) ?? 0
            button.addTarget(self, action: #selector(filterTapped(_:)), for: .touchUpInside)

            // Style based on selection
            if option.id == selectedFilter {
                button.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
                button.setTitleColor(.white, for: .normal)
            } else {
                button.backgroundColor = UIColor(red: 60/255, green: 60/255, blue: 60/255, alpha: 1)
                button.setTitleColor(.lightGray, for: .normal)
            }

            filterButtons.append(button)
            filterStackView.addArrangedSubview(button)
        }

        // Sub-tabs for Interni (visible only when "internals" is selected)
        subtabsContainer.isHidden = (selectedFilter != "internals")
        view.addSubview(subtabsContainer)

        // Subtab: Interni (lines)
        subtabLines.setTitle("Interni", for: .normal)
        subtabLines.titleLabel?.font = .systemFont(ofSize: 14, weight: .medium)
        subtabLines.layer.cornerRadius = 8
        subtabLines.addTarget(self, action: #selector(subtabTapped(_:)), for: .touchUpInside)
        subtabLines.tag = 0
        subtabsContainer.addSubview(subtabLines)

        // Subtab: Reparti (departments)
        subtabDepartments.setTitle("Reparti", for: .normal)
        subtabDepartments.titleLabel?.font = .systemFont(ofSize: 14, weight: .medium)
        subtabDepartments.layer.cornerRadius = 8
        subtabDepartments.addTarget(self, action: #selector(subtabTapped(_:)), for: .touchUpInside)
        subtabDepartments.tag = 1
        subtabsContainer.addSubview(subtabDepartments)

        updateSubtabSelection()

        // Loading indicator
        loadingIndicator.color = .white
        loadingIndicator.hidesWhenStopped = true
        view.addSubview(loadingIndicator)

        // Empty message
        emptyMessage.font = .systemFont(ofSize: 16)
        emptyMessage.textColor = .gray
        emptyMessage.textAlignment = .center
        emptyMessage.text = strings.get(.typeToSearch)
        view.addSubview(emptyMessage)

        // Contacts table
        contactsTableView.backgroundColor = .clear
        contactsTableView.separatorStyle = .none
        contactsTableView.delegate = self
        contactsTableView.dataSource = self
        contactsTableView.register(GroupedContactCell.self, forCellReuseIdentifier: "GroupedContactCell")
        contactsTableView.isHidden = true
        view.addSubview(contactsTableView)

        // Numpad overlay
        numpadOverlay.backgroundColor = .clear
        numpadOverlay.isHidden = true
        view.addSubview(numpadOverlay)

        numpadBackdrop.backgroundColor = UIColor.black.withAlphaComponent(0.5)
        numpadOverlay.addSubview(numpadBackdrop)

        numpadContainer.backgroundColor = UIColor(red: 50/255, green: 50/255, blue: 50/255, alpha: 1)
        numpadContainer.layer.cornerRadius = 20
        numpadOverlay.addSubview(numpadContainer)

        numpadDisplay.font = .systemFont(ofSize: 28, weight: .medium)
        numpadDisplay.textColor = .white
        numpadDisplay.textAlignment = .center
        numpadDisplay.placeholder = strings.get(.enterNumber)
        numpadDisplay.attributedPlaceholder = NSAttributedString(
            string: strings.get(.enterNumber),
            attributes: [.foregroundColor: UIColor.gray]
        )
        numpadContainer.addSubview(numpadDisplay)

        numpadBackspace.setImage(UIImage(systemName: "delete.left"), for: .normal)
        numpadBackspace.tintColor = .white
        numpadContainer.addSubview(numpadBackspace)

        // Setup numpad buttons
        setupNumpadButtons()

        numpadCallButton.setImage(UIImage(systemName: "phone.fill"), for: .normal)
        numpadCallButton.tintColor = .white
        numpadCallButton.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1) // Green
        numpadCallButton.layer.cornerRadius = 30
        numpadContainer.addSubview(numpadCallButton)

        // FAB numpad button
        fabNumpad.setImage(UIImage(systemName: "number"), for: .normal)
        fabNumpad.tintColor = .white
        fabNumpad.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        fabNumpad.layer.cornerRadius = 28
        fabNumpad.layer.shadowColor = UIColor.black.cgColor
        fabNumpad.layer.shadowOffset = CGSize(width: 0, height: 2)
        fabNumpad.layer.shadowRadius = 4
        fabNumpad.layer.shadowOpacity = 0.3
        view.addSubview(fabNumpad)
    }

    private func setupNumpadButtons() {
        let digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"]

        for digit in digits {
            let button = UIButton(type: .system)
            button.setTitle(digit, for: .normal)
            button.titleLabel?.font = .systemFont(ofSize: 28, weight: .medium)
            button.setTitleColor(.white, for: .normal)
            button.backgroundColor = UIColor(red: 80/255, green: 80/255, blue: 80/255, alpha: 1)
            button.layer.cornerRadius = 35
            button.tag = digits.firstIndex(of: digit) ?? 0
            button.addTarget(self, action: #selector(numpadDigitTapped(_:)), for: .touchUpInside)
            numpadButtons.append(button)
            numpadContainer.addSubview(button)
        }
    }

    private func setupConstraints() {
        // Disable autoresizing masks
        [activeCallHeader, headerCallerName, headerCallStatus, titleBar, backButton, titleLabel,
         currentCallsSection, currentCallsLabel, currentCallsStatus, heldCallsTableView,
         searchContainer, searchIcon, searchInput, clearButton, filterScrollView, filterStackView,
         subtabsContainer, subtabLines, subtabDepartments,
         loadingIndicator, emptyMessage, contactsTableView, numpadOverlay, numpadBackdrop,
         numpadContainer, numpadDisplay, numpadBackspace, numpadCallButton, fabNumpad].forEach {
            $0.translatesAutoresizingMaskIntoConstraints = false
        }
        numpadButtons.forEach { $0.translatesAutoresizingMaskIntoConstraints = false }
        filterButtons.forEach { $0.translatesAutoresizingMaskIntoConstraints = false }

        NSLayoutConstraint.activate([
            // Active call header
            activeCallHeader.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            activeCallHeader.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            activeCallHeader.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            activeCallHeader.heightAnchor.constraint(equalToConstant: 60),

            headerCallerName.leadingAnchor.constraint(equalTo: activeCallHeader.leadingAnchor, constant: 16),
            headerCallerName.topAnchor.constraint(equalTo: activeCallHeader.topAnchor, constant: 12),

            headerCallStatus.leadingAnchor.constraint(equalTo: activeCallHeader.leadingAnchor, constant: 16),
            headerCallStatus.topAnchor.constraint(equalTo: headerCallerName.bottomAnchor, constant: 4),

            // Title bar
            titleBar.topAnchor.constraint(equalTo: activeCallHeader.bottomAnchor),
            titleBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            titleBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            titleBar.heightAnchor.constraint(equalToConstant: 56),

            backButton.leadingAnchor.constraint(equalTo: titleBar.leadingAnchor, constant: 8),
            backButton.centerYAnchor.constraint(equalTo: titleBar.centerYAnchor),
            backButton.widthAnchor.constraint(equalToConstant: 44),
            backButton.heightAnchor.constraint(equalToConstant: 44),

            titleLabel.leadingAnchor.constraint(equalTo: backButton.trailingAnchor, constant: 8),
            titleLabel.centerYAnchor.constraint(equalTo: titleBar.centerYAnchor),

            // Current calls section
            currentCallsSection.topAnchor.constraint(equalTo: titleBar.bottomAnchor),
            currentCallsSection.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            currentCallsSection.trailingAnchor.constraint(equalTo: view.trailingAnchor),

            currentCallsLabel.topAnchor.constraint(equalTo: currentCallsSection.topAnchor, constant: 12),
            currentCallsLabel.leadingAnchor.constraint(equalTo: currentCallsSection.leadingAnchor, constant: 16),

            currentCallsStatus.topAnchor.constraint(equalTo: currentCallsLabel.bottomAnchor, constant: 4),
            currentCallsStatus.leadingAnchor.constraint(equalTo: currentCallsSection.leadingAnchor, constant: 16),

            heldCallsTableView.topAnchor.constraint(equalTo: currentCallsLabel.bottomAnchor, constant: 8),
            heldCallsTableView.leadingAnchor.constraint(equalTo: currentCallsSection.leadingAnchor),
            heldCallsTableView.trailingAnchor.constraint(equalTo: currentCallsSection.trailingAnchor),
            heldCallsTableView.bottomAnchor.constraint(equalTo: currentCallsSection.bottomAnchor),

            // Search container
            searchContainer.topAnchor.constraint(equalTo: currentCallsSection.bottomAnchor, constant: 16),
            searchContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            searchContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            searchContainer.heightAnchor.constraint(equalToConstant: 50),

            searchIcon.leadingAnchor.constraint(equalTo: searchContainer.leadingAnchor, constant: 16),
            searchIcon.centerYAnchor.constraint(equalTo: searchContainer.centerYAnchor),
            searchIcon.widthAnchor.constraint(equalToConstant: 20),
            searchIcon.heightAnchor.constraint(equalToConstant: 20),

            searchInput.leadingAnchor.constraint(equalTo: searchIcon.trailingAnchor, constant: 12),
            searchInput.trailingAnchor.constraint(equalTo: clearButton.leadingAnchor, constant: -8),
            searchInput.centerYAnchor.constraint(equalTo: searchContainer.centerYAnchor),

            clearButton.trailingAnchor.constraint(equalTo: searchContainer.trailingAnchor, constant: -12),
            clearButton.centerYAnchor.constraint(equalTo: searchContainer.centerYAnchor),
            clearButton.widthAnchor.constraint(equalToConstant: 24),
            clearButton.heightAnchor.constraint(equalToConstant: 24),

            // Filter tabs scroll view
            filterScrollView.topAnchor.constraint(equalTo: searchContainer.bottomAnchor, constant: 12),
            filterScrollView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            filterScrollView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            filterScrollView.heightAnchor.constraint(equalToConstant: 40),

            // Filter stack view inside scroll view
            filterStackView.topAnchor.constraint(equalTo: filterScrollView.topAnchor),
            filterStackView.leadingAnchor.constraint(equalTo: filterScrollView.leadingAnchor),
            filterStackView.trailingAnchor.constraint(equalTo: filterScrollView.trailingAnchor),
            filterStackView.bottomAnchor.constraint(equalTo: filterScrollView.bottomAnchor),
            filterStackView.heightAnchor.constraint(equalTo: filterScrollView.heightAnchor),

            // Sub-tabs container (for Interni: Interni/Reparti)
            subtabsContainer.topAnchor.constraint(equalTo: filterScrollView.bottomAnchor, constant: 8),
            subtabsContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            subtabsContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            subtabsContainer.heightAnchor.constraint(equalToConstant: 44),

            // Sub-tab buttons (50% width each)
            subtabLines.topAnchor.constraint(equalTo: subtabsContainer.topAnchor),
            subtabLines.leadingAnchor.constraint(equalTo: subtabsContainer.leadingAnchor),
            subtabLines.bottomAnchor.constraint(equalTo: subtabsContainer.bottomAnchor),
            subtabLines.widthAnchor.constraint(equalTo: subtabsContainer.widthAnchor, multiplier: 0.5, constant: -4),

            subtabDepartments.topAnchor.constraint(equalTo: subtabsContainer.topAnchor),
            subtabDepartments.trailingAnchor.constraint(equalTo: subtabsContainer.trailingAnchor),
            subtabDepartments.bottomAnchor.constraint(equalTo: subtabsContainer.bottomAnchor),
            subtabDepartments.widthAnchor.constraint(equalTo: subtabsContainer.widthAnchor, multiplier: 0.5, constant: -4),

            // Loading indicator
            loadingIndicator.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            loadingIndicator.topAnchor.constraint(equalTo: subtabsContainer.bottomAnchor, constant: 40),

            // Empty message
            emptyMessage.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            emptyMessage.topAnchor.constraint(equalTo: subtabsContainer.bottomAnchor, constant: 40),
            emptyMessage.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            emptyMessage.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),

            // Contacts table
            contactsTableView.topAnchor.constraint(equalTo: subtabsContainer.bottomAnchor, constant: 8),
            contactsTableView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            contactsTableView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            contactsTableView.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            // Numpad overlay
            numpadOverlay.topAnchor.constraint(equalTo: view.topAnchor),
            numpadOverlay.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            numpadOverlay.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            numpadOverlay.bottomAnchor.constraint(equalTo: view.bottomAnchor),

            numpadBackdrop.topAnchor.constraint(equalTo: numpadOverlay.topAnchor),
            numpadBackdrop.leadingAnchor.constraint(equalTo: numpadOverlay.leadingAnchor),
            numpadBackdrop.trailingAnchor.constraint(equalTo: numpadOverlay.trailingAnchor),
            numpadBackdrop.bottomAnchor.constraint(equalTo: numpadOverlay.bottomAnchor),

            numpadContainer.leadingAnchor.constraint(equalTo: numpadOverlay.leadingAnchor, constant: 16),
            numpadContainer.trailingAnchor.constraint(equalTo: numpadOverlay.trailingAnchor, constant: -16),
            numpadContainer.bottomAnchor.constraint(equalTo: numpadOverlay.safeAreaLayoutGuide.bottomAnchor, constant: -20),
            numpadContainer.heightAnchor.constraint(equalToConstant: 520),

            numpadDisplay.topAnchor.constraint(equalTo: numpadContainer.topAnchor, constant: 16),
            numpadDisplay.leadingAnchor.constraint(equalTo: numpadContainer.leadingAnchor, constant: 16),
            numpadDisplay.trailingAnchor.constraint(equalTo: numpadBackspace.leadingAnchor, constant: -8),
            numpadDisplay.heightAnchor.constraint(equalToConstant: 44),

            numpadBackspace.trailingAnchor.constraint(equalTo: numpadContainer.trailingAnchor, constant: -16),
            numpadBackspace.centerYAnchor.constraint(equalTo: numpadDisplay.centerYAnchor),
            numpadBackspace.widthAnchor.constraint(equalToConstant: 44),
            numpadBackspace.heightAnchor.constraint(equalToConstant: 44),

            numpadCallButton.bottomAnchor.constraint(equalTo: numpadContainer.bottomAnchor, constant: -16),
            numpadCallButton.centerXAnchor.constraint(equalTo: numpadContainer.centerXAnchor),
            numpadCallButton.widthAnchor.constraint(equalToConstant: 60),
            numpadCallButton.heightAnchor.constraint(equalToConstant: 60),

            // FAB
            fabNumpad.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),
            fabNumpad.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -20),
            fabNumpad.widthAnchor.constraint(equalToConstant: 56),
            fabNumpad.heightAnchor.constraint(equalToConstant: 56),
        ])

        // Dynamic height constraint for current calls section
        currentCallsSectionHeightConstraint = currentCallsSection.heightAnchor.constraint(equalToConstant: 60)
        currentCallsSectionHeightConstraint?.isActive = true

        // Layout numpad buttons in a 4x3 grid
        layoutNumpadButtons()
    }

    private func layoutNumpadButtons() {
        let buttonSize: CGFloat = 70
        let horizontalSpacing: CGFloat = 20
        let verticalSpacing: CGFloat = 12
        let startY: CGFloat = 76

        // Calculate total width needed: 3 buttons + 2 spacings
        let totalWidth = buttonSize * 3 + horizontalSpacing * 2

        for (index, button) in numpadButtons.enumerated() {
            let row = index / 3
            let col = index % 3

            // Center the grid horizontally
            let startX = (UIScreen.main.bounds.width - 32 - totalWidth) / 2
            let x = startX + CGFloat(col) * (buttonSize + horizontalSpacing)
            let y = startY + CGFloat(row) * (buttonSize + verticalSpacing)

            NSLayoutConstraint.activate([
                button.leadingAnchor.constraint(equalTo: numpadContainer.leadingAnchor, constant: x),
                button.topAnchor.constraint(equalTo: numpadContainer.topAnchor, constant: y),
                button.widthAnchor.constraint(equalToConstant: buttonSize),
                button.heightAnchor.constraint(equalToConstant: buttonSize),
            ])
        }
    }

    private func setupListeners() {
        backButton.addTarget(self, action: #selector(backTapped), for: .touchUpInside)
        clearButton.addTarget(self, action: #selector(clearTapped), for: .touchUpInside)
        fabNumpad.addTarget(self, action: #selector(showNumpad), for: .touchUpInside)
        numpadBackspace.addTarget(self, action: #selector(backspaceTapped), for: .touchUpInside)
        numpadCallButton.addTarget(self, action: #selector(numpadCallTapped), for: .touchUpInside)

        let backdropTap = UITapGestureRecognizer(target: self, action: #selector(hideNumpad))
        numpadBackdrop.addGestureRecognizer(backdropTap)

        // Long press on backspace clears all
        let longPress = UILongPressGestureRecognizer(target: self, action: #selector(backspaceLongPressed))
        numpadBackspace.addGestureRecognizer(longPress)

        // Search text changes
        searchInput.addTarget(self, action: #selector(searchTextChanged), for: .editingChanged)
    }

    private func configureForMode() {
        switch mode {
        case .call:
            activeCallHeader.isHidden = true
            currentCallsSection.isHidden = true
            titleLabel.text = strings.get(.dial)

            // Adjust constraints for call mode
            titleBar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor).isActive = true
            searchContainer.topAnchor.constraint(equalTo: titleBar.bottomAnchor, constant: 16).isActive = true

        case .transfer:
            activeCallHeader.isHidden = false
            currentCallsSection.isHidden = false
            titleLabel.text = strings.get(.transferTo)
            headerCallerName.text = callerName ?? strings.get(.call)
            headerCallStatus.text = strings.get(.active)
        }
    }

    // MARK: - Actions

    @objc private func backTapped() {
        if !numpadOverlay.isHidden {
            hideNumpad()
        } else {
            onDismiss?()
            dismiss(animated: true)
        }
    }

    @objc private func clearTapped() {
        searchInput.text = ""
        clearButton.isHidden = true

        // For "users" and "internals", reload all data
        if selectedFilter == "users" || selectedFilter == "internals" {
            loadFilterData()
        } else {
            groupedContacts.removeAll()
            contactsTableView.reloadData()
            contactsTableView.isHidden = true
            emptyMessage.isHidden = false
            emptyMessage.text = strings.get(.typeToSearch)
        }
    }

    @objc private func showNumpad() {
        numpadOverlay.isHidden = false
        fabNumpad.isHidden = true
        numpadDisplay.becomeFirstResponder()
        view.endEditing(true)
    }

    @objc private func hideNumpad() {
        numpadOverlay.isHidden = true
        fabNumpad.isHidden = false
    }

    @objc private func numpadDigitTapped(_ sender: UIButton) {
        let digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"]
        let digit = digits[sender.tag]
        numpadDisplay.text = (numpadDisplay.text ?? "") + digit
    }

    @objc private func backspaceTapped() {
        guard let text = numpadDisplay.text, !text.isEmpty else { return }
        numpadDisplay.text = String(text.dropLast())
    }

    @objc private func backspaceLongPressed(_ gesture: UILongPressGestureRecognizer) {
        if gesture.state == .began {
            numpadDisplay.text = ""
        }
    }

    @objc private func numpadCallTapped() {
        guard let number = numpadDisplay.text?.trimmingCharacters(in: .whitespaces), !number.isEmpty else { return }

        if mode == .transfer {
            confirmAndTransfer(name: number, number: number)
        } else {
            executeCall(name: number, number: number)
        }
    }

    @objc private func searchTextChanged() {
        let query = searchInput.text ?? ""
        clearButton.isHidden = query.isEmpty

        // For "users" and "internals", search is optional (filter on existing data)
        if selectedFilter == "users" || selectedFilter == "internals" {
            if query.isEmpty {
                // Reload all data for this filter
                loadFilterData()
            } else {
                // Filter existing data locally
                performSearch(query: query)
            }
        } else if query.count >= 2 {
            performSearch(query: query)
        } else {
            groupedContacts.removeAll()
            contactsTableView.reloadData()
            contactsTableView.isHidden = true
            emptyMessage.isHidden = false
            emptyMessage.text = strings.get(.typeToSearch)
        }
    }

    @objc private func filterTapped(_ sender: UIButton) {
        let tappedFilter = filterOptions[sender.tag].id

        // Skip if already selected
        guard tappedFilter != selectedFilter else { return }

        NSLog("[DialerViewController] Filter changed: \(selectedFilter) -> \(tappedFilter)")

        // Update selection
        selectedFilter = tappedFilter

        // Save to KeychainManager
        _ = KeychainManager.shared.saveContactsFilter(tappedFilter)

        // Update button styles (theme-aware)
        let isDark = ThemeHelper.shared.isDarkTheme()
        for (index, button) in filterButtons.enumerated() {
            let isSelected = filterOptions[index].id == selectedFilter
            UIView.animate(withDuration: 0.2) {
                if isSelected {
                    button.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1) // Teal
                    button.setTitleColor(.white, for: .normal)
                } else {
                    button.backgroundColor = isDark
                        ? UIColor(red: 60/255, green: 60/255, blue: 60/255, alpha: 1)
                        : UIColor(red: 200/255, green: 200/255, blue: 200/255, alpha: 1)
                    button.setTitleColor(isDark ? .lightGray : .darkGray, for: .normal)
                }
            }
        }

        // Show/hide sub-tabs based on filter
        UIView.animate(withDuration: 0.2) {
            self.subtabsContainer.isHidden = (tappedFilter != "internals")
        }

        // Reset subtab to "lines" when selecting Interni
        if tappedFilter == "internals" {
            selectedSubtab = "lines"
            updateSubtabSelection()
        }

        // Keep search query and reload with new filter
        loadFilterData()
    }

    @objc private func subtabTapped(_ sender: UIButton) {
        let tappedSubtab = sender.tag == 0 ? "lines" : "departments"

        // Skip if already selected
        guard tappedSubtab != selectedSubtab else { return }

        NSLog("[DialerViewController] Subtab changed: \(selectedSubtab) -> \(tappedSubtab)")

        selectedSubtab = tappedSubtab
        updateSubtabSelection()

        // Reload data with new subtab
        loadFilterData()
    }

    private func updateSubtabSelection() {
        let tealColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        let grayColor = UIColor(red: 60/255, green: 60/255, blue: 60/255, alpha: 1)

        if selectedSubtab == "lines" {
            subtabLines.backgroundColor = tealColor
            subtabLines.setTitleColor(.white, for: .normal)
            subtabDepartments.backgroundColor = grayColor
            subtabDepartments.setTitleColor(.lightGray, for: .normal)
        } else {
            subtabDepartments.backgroundColor = tealColor
            subtabDepartments.setTitleColor(.white, for: .normal)
            subtabLines.backgroundColor = grayColor
            subtabLines.setTitleColor(.lightGray, for: .normal)
        }
    }

    /// Load data based on current filter
    private func loadFilterData() {
        loadingIndicator.startAnimating()
        emptyMessage.isHidden = true
        contactsTableView.isHidden = true

        let query = searchInput.text ?? ""

        switch selectedFilter {
        case "users":
            // Load all users (no search required)
            ContactsApiClient.shared.searchContactsWithFilter(query: query, filter: "users") { [weak self] results in
                self?.displaySearchResults(results)
            }

        case "internals":
            // Use subtab to determine which to load (lines or departments)
            let actualFilter = selectedSubtab  // "lines" or "departments"
            ContactsApiClient.shared.searchContactsWithFilter(query: query, filter: actualFilter) { [weak self] results in
                self?.displaySearchResults(results)
            }

        case "mobile", "directory":
            // These require search query
            if query.count >= 2 {
                ContactsApiClient.shared.searchContactsWithFilter(query: query, filter: selectedFilter) { [weak self] results in
                    self?.displaySearchResults(results)
                }
            } else {
                groupedContacts.removeAll()
                contactsTableView.reloadData()
                loadingIndicator.stopAnimating()
                emptyMessage.text = strings.get(.typeToSearch)
                emptyMessage.isHidden = false
            }

        default: // "all"
            if query.count >= 2 {
                ContactsApiClient.shared.searchContacts(query: query) { [weak self] results in
                    self?.displaySearchResults(results)
                }
            } else {
                groupedContacts.removeAll()
                contactsTableView.reloadData()
                loadingIndicator.stopAnimating()
                emptyMessage.text = strings.get(.typeToSearch)
                emptyMessage.isHidden = false
            }
        }
    }

    // MARK: - Search

    private func performSearch(query: String) {
        NSLog("[DialerViewController] Searching for: \(query) with filter: \(selectedFilter)")

        loadingIndicator.startAnimating()
        emptyMessage.isHidden = true

        // Use filter-aware search
        ContactsApiClient.shared.searchContactsWithFilter(query: query, filter: selectedFilter) { [weak self] results in
            DispatchQueue.main.async {
                self?.displaySearchResults(results)
            }
        }
    }

    private func displaySearchResults(_ results: [ContactsApiClient.ContactResult]) {
        NSLog("[DialerViewController] Displaying \(results.count) results")

        groupedContacts.removeAll()

        // Group contacts by name + source
        // Key = "name|source" to keep API and device contacts separate
        var groupMap: [String: [ContactsApiClient.ContactResult]] = [:]

        for result in results {
            // Filter out empty or "null" numbers
            if !result.number.isEmpty && result.number != "null" {
                let key = "\(result.name)|\(result.source)"
                if groupMap[key] == nil {
                    groupMap[key] = []
                }
                groupMap[key]!.append(result)
            }
        }

        // Convert groups to GroupedContact list
        var groupedList = groupMap.map { (key, contacts) -> GroupedContact in
            let name = String(key.split(separator: "|").first ?? "")
            let source = String(key.split(separator: "|").last ?? "")
            let isDevice = source == "device"
            let numbers = contacts.map { PhoneNumber(number: $0.number, numberType: $0.numberType) }
            NSLog("[DialerViewController] Group: name='\(name)', source='\(source)', isDevice=\(isDevice), numbers=\(numbers.count)")

            return GroupedContact(
                name: name,
                initials: getInitials(name),
                numbers: numbers,
                isDeviceContact: isDevice,
                showLetterIndex: false,  // Set below
                letterIndex: ""
            )
        }.sorted { $0.name.lowercased() < $1.name.lowercased() }

        // Set letter indexes
        var lastLetter = ""
        for i in 0..<groupedList.count {
            let firstLetter = groupedList[i].name.first?.uppercased() ?? "#"
            let showLetter = firstLetter != lastLetter
            lastLetter = firstLetter

            groupedList[i] = GroupedContact(
                name: groupedList[i].name,
                initials: groupedList[i].initials,
                numbers: groupedList[i].numbers,
                isDeviceContact: groupedList[i].isDeviceContact,
                showLetterIndex: showLetter,
                letterIndex: firstLetter
            )
        }

        groupedContacts = groupedList

        loadingIndicator.stopAnimating()

        if groupedContacts.isEmpty {
            emptyMessage.text = strings.get(.noContactsFound)
            emptyMessage.isHidden = false
            contactsTableView.isHidden = true
        } else {
            emptyMessage.isHidden = true
            contactsTableView.isHidden = false
        }

        contactsTableView.reloadData()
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

    // MARK: - Held Calls (Transfer Mode)

    private func loadHeldCalls() {
        NSLog("[DialerViewController] Loading held calls...")

        heldCalls = LinphoneManager.shared.getHeldCalls().map { call in
            HeldCallInfo(
                callId: call.callId,
                displayName: call.displayName,
                number: call.number,
                duration: call.duration
            )
        }

        if heldCalls.isEmpty {
            currentCallsStatus.isHidden = false
            currentCallsStatus.text = strings.get(.noCallsOnHold)
            heldCallsTableView.isHidden = true
            currentCallsSectionHeightConstraint?.constant = 60
        } else {
            currentCallsStatus.isHidden = true
            heldCallsTableView.isHidden = false
            let rowHeight: CGFloat = 60
            let expandedHeight = 12 + 17 + 8 + (CGFloat(heldCalls.count) * rowHeight) + 12
            currentCallsSectionHeightConstraint?.constant = min(expandedHeight, 240)
        }

        heldCallsTableView.reloadData()

        UIView.animate(withDuration: 0.2) {
            self.view.layoutIfNeeded()
        }
    }

    // MARK: - Contact Selection

    private func onGroupedContactSelected(_ contact: GroupedContact) {
        NSLog("[DialerViewController] Grouped contact selected: \(contact.name) with \(contact.numbers.count) numbers")

        if contact.numbers.count == 1 {
            // Single number - call directly
            let number = contact.numbers[0].number
            if mode == .transfer {
                confirmAndTransfer(name: contact.name, number: number)
            } else {
                executeCall(name: contact.name, number: number)
            }
        } else {
            // Multiple numbers - show dialog
            showNumbersDialog(contact)
        }
    }

    /// Show dialog with list of phone numbers for a contact
    private func showNumbersDialog(_ contact: GroupedContact) {
        let alert = UIAlertController(title: contact.name, message: nil, preferredStyle: .actionSheet)

        for phoneNumber in contact.numbers {
            let title = phoneNumber.numberType.isEmpty
                ? phoneNumber.number
                : "\(phoneNumber.number) (\(phoneNumber.numberType))"

            alert.addAction(UIAlertAction(title: title, style: .default) { [weak self] _ in
                guard let self = self else { return }
                if self.mode == .transfer {
                    self.confirmAndTransfer(name: contact.name, number: phoneNumber.number)
                } else {
                    self.executeCall(name: contact.name, number: phoneNumber.number)
                }
            })
        }

        alert.addAction(UIAlertAction(title: strings.get(.cancel), style: .cancel))

        // iPad support
        if let popover = alert.popoverPresentationController {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }

        present(alert, animated: true)
    }

    private func onHeldCallSelected(_ heldCall: HeldCallInfo) {
        NSLog("[DialerViewController] Held call selected for attended transfer: \(heldCall.displayName)")

        let alert = UIAlertController(
            title: strings.get(.attendedTransfer),
            message: "\(strings.get(.transfer)) \(heldCall.displayName) (\(heldCall.number))?",
            preferredStyle: .alert
        )

        alert.addAction(UIAlertAction(title: strings.get(.transfer), style: .default) { [weak self] _ in
            self?.executeAttendedTransfer(heldCall)
        })

        alert.addAction(UIAlertAction(title: strings.get(.cancel), style: .cancel))

        present(alert, animated: true)
    }

    private func confirmAndTransfer(name: String, number: String) {
        let alert = UIAlertController(
            title: strings.get(.transferCall),
            message: "\(strings.get(.transfer)) \(name) (\(number))?",
            preferredStyle: .alert
        )

        alert.addAction(UIAlertAction(title: strings.get(.transfer), style: .default) { [weak self] _ in
            self?.executeAction(name: name, number: number)
        })

        alert.addAction(UIAlertAction(title: strings.get(.cancel), style: .cancel))

        present(alert, animated: true)
    }

    private func executeAction(name: String, number: String) {
        if mode == .transfer {
            executeTransfer(targetNumber: number)
        } else {
            executeCall(name: name, number: number)
        }
    }

    private func executeCall(name: String, number: String) {
        NSLog("[DialerViewController] Calling: \(name) (\(number)) with lineUsername: \(lineUsername ?? "nil")")

        let success = LinphoneManager.shared.makeCall(number: number, lineUsername: lineUsername)
        if success {
            onCallStarted?()
            dismiss(animated: true)
        } else {
            CallErrorToast.show(message: strings.get(.callError))
        }
    }

    private func executeTransfer(targetNumber: String) {
        NSLog("[DialerViewController] Transferring to: \(targetNumber)")

        LinphoneManager.shared.transferCall(to: targetNumber)
        CallErrorToast.show(message: strings.get(.transferStarted))
        onTransferComplete?()
        dismiss(animated: true)
    }

    private func executeAttendedTransfer(_ heldCall: HeldCallInfo) {
        NSLog("[DialerViewController] Executing attended transfer to: \(heldCall.callId)")

        LinphoneManager.shared.attendedTransfer(toCallId: heldCall.callId)
        CallErrorToast.show(message: strings.get(.transferStarted))
        onTransferComplete?()
        dismiss(animated: true)
    }
}

// MARK: - UITableViewDelegate & DataSource

extension DialerViewController: UITableViewDelegate, UITableViewDataSource {

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        if tableView == contactsTableView {
            return groupedContacts.count
        } else {
            return heldCalls.count
        }
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        if tableView == contactsTableView {
            let cell = tableView.dequeueReusableCell(withIdentifier: "GroupedContactCell", for: indexPath) as! GroupedContactCell
            let contact = groupedContacts[indexPath.row]
            cell.configure(with: contact)
            return cell
        } else {
            let cell = tableView.dequeueReusableCell(withIdentifier: "HeldCallCell", for: indexPath) as! HeldCallCell
            let heldCall = heldCalls[indexPath.row]
            cell.configure(with: heldCall)
            return cell
        }
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)

        if tableView == contactsTableView {
            let contact = groupedContacts[indexPath.row]
            onGroupedContactSelected(contact)
        } else {
            let heldCall = heldCalls[indexPath.row]
            onHeldCallSelected(heldCall)
        }
    }

    func tableView(_ tableView: UITableView, heightForRowAt indexPath: IndexPath) -> CGFloat {
        return 60
    }
}

// MARK: - UITextFieldDelegate

extension DialerViewController: UITextFieldDelegate {

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        if textField == searchInput {
            let query = textField.text ?? ""
            if !query.isEmpty {
                performSearch(query: query)
            }
            textField.resignFirstResponder()
        }
        return true
    }
}

// MARK: - Grouped Contact Cell

class GroupedContactCell: UITableViewCell {

    private let letterIndexLabel = UILabel()
    private let avatarContainer = UIView()
    private let avatarBackground = UIView()
    private let avatarInitials = UILabel()
    private let deviceBadge = UIImageView()  // Mobile phone icon badge
    private let nameLabel = UILabel()
    private let numberLabel = UILabel()  // Phone number (single) or hidden (multiple)
    private let numberCountBadge = UILabel()  // Count badge for multiple numbers
    private let arrowIndicator = UIImageView()  // Chevron for multiple numbers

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

        // Letter index
        letterIndexLabel.font = .systemFont(ofSize: 14, weight: .medium)
        letterIndexLabel.textColor = UIColor(white: 0.4, alpha: 1)
        letterIndexLabel.textAlignment = .center
        contentView.addSubview(letterIndexLabel)

        // Avatar container (for positioning badge)
        contentView.addSubview(avatarContainer)

        // Avatar background
        avatarBackground.backgroundColor = UIColor(red: 15/255, green: 30/255, blue: 50/255, alpha: 1)
        avatarBackground.layer.cornerRadius = 22
        avatarContainer.addSubview(avatarBackground)

        // Avatar initials
        avatarInitials.font = .systemFont(ofSize: 14, weight: .semibold)
        avatarInitials.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        avatarInitials.textAlignment = .center
        avatarBackground.addSubview(avatarInitials)

        // Device badge (mobile phone icon in bottom-right)
        deviceBadge.image = UIImage(systemName: "iphone")?.withConfiguration(UIImage.SymbolConfiguration(pointSize: 10, weight: .medium))
        deviceBadge.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        deviceBadge.backgroundColor = UIColor(red: 0.15, green: 0.15, blue: 0.15, alpha: 1)
        deviceBadge.layer.cornerRadius = 9
        deviceBadge.clipsToBounds = true
        deviceBadge.contentMode = .center
        deviceBadge.isHidden = true
        avatarContainer.addSubview(deviceBadge)

        // Name label
        nameLabel.font = .systemFont(ofSize: 16)
        nameLabel.textColor = .white
        contentView.addSubview(nameLabel)

        // Number label (for single number contacts)
        numberLabel.font = .systemFont(ofSize: 13)
        numberLabel.textColor = UIColor(white: 0.5, alpha: 1)
        numberLabel.isHidden = true
        contentView.addSubview(numberLabel)

        // Number count badge (for multiple numbers)
        numberCountBadge.font = .systemFont(ofSize: 12)
        numberCountBadge.textColor = UIColor(white: 0.5, alpha: 1)
        numberCountBadge.backgroundColor = UIColor(white: 0.2, alpha: 1)
        numberCountBadge.layer.cornerRadius = 10
        numberCountBadge.clipsToBounds = true
        numberCountBadge.textAlignment = .center
        numberCountBadge.isHidden = true
        contentView.addSubview(numberCountBadge)

        // Arrow indicator
        arrowIndicator.image = UIImage(systemName: "chevron.right")
        arrowIndicator.tintColor = UIColor(white: 0.4, alpha: 1)
        arrowIndicator.isHidden = true
        contentView.addSubview(arrowIndicator)

        setupConstraints()
    }

    private func setupConstraints() {
        letterIndexLabel.translatesAutoresizingMaskIntoConstraints = false
        avatarContainer.translatesAutoresizingMaskIntoConstraints = false
        avatarBackground.translatesAutoresizingMaskIntoConstraints = false
        avatarInitials.translatesAutoresizingMaskIntoConstraints = false
        deviceBadge.translatesAutoresizingMaskIntoConstraints = false
        nameLabel.translatesAutoresizingMaskIntoConstraints = false
        numberLabel.translatesAutoresizingMaskIntoConstraints = false
        numberCountBadge.translatesAutoresizingMaskIntoConstraints = false
        arrowIndicator.translatesAutoresizingMaskIntoConstraints = false

        NSLayoutConstraint.activate([
            // Letter index
            letterIndexLabel.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 8),
            letterIndexLabel.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            letterIndexLabel.widthAnchor.constraint(equalToConstant: 24),

            // Avatar container
            avatarContainer.leadingAnchor.constraint(equalTo: letterIndexLabel.trailingAnchor, constant: 8),
            avatarContainer.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            avatarContainer.widthAnchor.constraint(equalToConstant: 48),
            avatarContainer.heightAnchor.constraint(equalToConstant: 48),

            // Avatar background
            avatarBackground.topAnchor.constraint(equalTo: avatarContainer.topAnchor),
            avatarBackground.leadingAnchor.constraint(equalTo: avatarContainer.leadingAnchor),
            avatarBackground.widthAnchor.constraint(equalToConstant: 44),
            avatarBackground.heightAnchor.constraint(equalToConstant: 44),

            // Avatar initials
            avatarInitials.centerXAnchor.constraint(equalTo: avatarBackground.centerXAnchor),
            avatarInitials.centerYAnchor.constraint(equalTo: avatarBackground.centerYAnchor),

            // Device badge (bottom-right of avatar)
            deviceBadge.trailingAnchor.constraint(equalTo: avatarContainer.trailingAnchor),
            deviceBadge.bottomAnchor.constraint(equalTo: avatarContainer.bottomAnchor),
            deviceBadge.widthAnchor.constraint(equalToConstant: 18),
            deviceBadge.heightAnchor.constraint(equalToConstant: 18),

            // Name label
            nameLabel.leadingAnchor.constraint(equalTo: avatarContainer.trailingAnchor, constant: 12),
            nameLabel.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 12),
            nameLabel.trailingAnchor.constraint(equalTo: numberCountBadge.leadingAnchor, constant: -8),

            // Number label (below name)
            numberLabel.leadingAnchor.constraint(equalTo: nameLabel.leadingAnchor),
            numberLabel.topAnchor.constraint(equalTo: nameLabel.bottomAnchor, constant: 2),
            numberLabel.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16),

            // Number count badge (fixed width for 1-2 digits)
            numberCountBadge.trailingAnchor.constraint(equalTo: arrowIndicator.leadingAnchor, constant: -8),
            numberCountBadge.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            numberCountBadge.widthAnchor.constraint(equalToConstant: 28),
            numberCountBadge.heightAnchor.constraint(equalToConstant: 20),

            // Arrow indicator
            arrowIndicator.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16),
            arrowIndicator.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            arrowIndicator.widthAnchor.constraint(equalToConstant: 12),
            arrowIndicator.heightAnchor.constraint(equalToConstant: 16),
        ])
    }

    func configure(with contact: DialerViewController.GroupedContact) {
        // Apply theme colors
        applyTheme()

        letterIndexLabel.text = contact.showLetterIndex ? contact.letterIndex : ""
        avatarInitials.text = contact.initials
        nameLabel.text = contact.name

        // Device contact badge
        deviceBadge.isHidden = !contact.isDeviceContact

        if contact.numbers.count == 1 {
            // Single number - show number, hide count/arrow
            let phoneNumber = contact.numbers[0]
            if phoneNumber.numberType.isEmpty {
                numberLabel.text = phoneNumber.number
            } else {
                numberLabel.text = "\(phoneNumber.number) • \(phoneNumber.numberType)"
            }
            numberLabel.isHidden = false
            numberCountBadge.isHidden = true
            arrowIndicator.isHidden = true
        } else {
            // Multiple numbers - show count badge and arrow
            numberLabel.isHidden = true
            numberCountBadge.text = "\(contact.numbers.count)"
            numberCountBadge.isHidden = false
            arrowIndicator.isHidden = false
        }
    }

    private func applyTheme() {
        let colors = ThemeHelper.shared.getColors()
        let isDark = colors.isDark

        nameLabel.textColor = colors.textPrimary
        numberLabel.textColor = colors.textSecondary
        letterIndexLabel.textColor = colors.textSecondary
        arrowIndicator.tintColor = colors.textSecondary

        // Avatar background - lighter in light mode
        avatarBackground.backgroundColor = isDark
            ? UIColor(red: 15/255, green: 30/255, blue: 50/255, alpha: 1)
            : UIColor(red: 200/255, green: 215/255, blue: 235/255, alpha: 1)

        // Device badge background
        deviceBadge.backgroundColor = isDark
            ? UIColor(red: 0.15, green: 0.15, blue: 0.15, alpha: 1)
            : UIColor(red: 0.9, green: 0.9, blue: 0.9, alpha: 1)

        // Number count badge
        numberCountBadge.textColor = colors.textSecondary
        numberCountBadge.backgroundColor = isDark
            ? UIColor(white: 0.2, alpha: 1)
            : UIColor(white: 0.85, alpha: 1)
    }
}

// MARK: - Held Call Cell

class HeldCallCell: UITableViewCell {

    private let iconView = UIImageView()
    private let nameLabel = UILabel()
    private let numberLabel = UILabel()
    private let statusLabel = UILabel()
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

        iconView.image = UIImage(systemName: "pause.circle.fill")
        iconView.tintColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        contentView.addSubview(iconView)

        nameLabel.font = .systemFont(ofSize: 16, weight: .medium)
        nameLabel.textColor = .white
        contentView.addSubview(nameLabel)

        numberLabel.font = .systemFont(ofSize: 14)
        numberLabel.textColor = .gray
        contentView.addSubview(numberLabel)

        statusLabel.font = .systemFont(ofSize: 12)
        statusLabel.textColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        contentView.addSubview(statusLabel)

        transferButton.setImage(UIImage(systemName: "arrow.right.arrow.left"), for: .normal)
        transferButton.tintColor = .white
        transferButton.backgroundColor = UIColor(red: 25/255, green: 55/255, blue: 96/255, alpha: 1)
        transferButton.layer.cornerRadius = 20
        transferButton.isUserInteractionEnabled = false  // Let tap pass through to cell
        contentView.addSubview(transferButton)

        // Constraints
        iconView.translatesAutoresizingMaskIntoConstraints = false
        nameLabel.translatesAutoresizingMaskIntoConstraints = false
        numberLabel.translatesAutoresizingMaskIntoConstraints = false
        statusLabel.translatesAutoresizingMaskIntoConstraints = false
        transferButton.translatesAutoresizingMaskIntoConstraints = false

        NSLayoutConstraint.activate([
            iconView.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 16),
            iconView.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            iconView.widthAnchor.constraint(equalToConstant: 40),
            iconView.heightAnchor.constraint(equalToConstant: 40),

            nameLabel.leadingAnchor.constraint(equalTo: iconView.trailingAnchor, constant: 12),
            nameLabel.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 8),

            numberLabel.leadingAnchor.constraint(equalTo: iconView.trailingAnchor, constant: 12),
            numberLabel.topAnchor.constraint(equalTo: nameLabel.bottomAnchor, constant: 2),

            statusLabel.leadingAnchor.constraint(equalTo: numberLabel.trailingAnchor, constant: 8),
            statusLabel.centerYAnchor.constraint(equalTo: numberLabel.centerYAnchor),

            transferButton.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16),
            transferButton.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            transferButton.widthAnchor.constraint(equalToConstant: 40),
            transferButton.heightAnchor.constraint(equalToConstant: 40),
        ])
    }

    func configure(with heldCall: DialerViewController.HeldCallInfo) {
        // Apply theme colors
        applyTheme()

        nameLabel.text = heldCall.displayName
        numberLabel.text = heldCall.number

        let minutes = heldCall.duration / 60
        let seconds = heldCall.duration % 60
        statusLabel.text = String(format: "%@ - %02d:%02d",
                                  LocalizedStrings.shared.get(.onHold),
                                  minutes, seconds)
    }

    private func applyTheme() {
        let colors = ThemeHelper.shared.getColors()

        nameLabel.textColor = colors.textPrimary
        numberLabel.textColor = colors.textSecondary
    }
}
