import UIKit
import Social
import MobileCoreServices
import UniformTypeIdentifiers

/// Share Extension to receive shared phone numbers and open them in VIS X app.
/// This allows users to share a phone number from any app (e.g., notes, messages)
/// and quickly call it using VIS X.
class ShareViewController: UIViewController {

    // MARK: - UI Elements

    private let containerView: UIView = {
        let view = UIView()
        view.backgroundColor = UIColor.systemBackground
        view.layer.cornerRadius = 16
        view.layer.masksToBounds = true
        view.translatesAutoresizingMaskIntoConstraints = false
        return view
    }()

    private let titleLabel: UILabel = {
        let label = UILabel()
        label.text = "VIS X"
        label.font = UIFont.boldSystemFont(ofSize: 18)
        label.textAlignment = .center
        label.translatesAutoresizingMaskIntoConstraints = false
        return label
    }()

    private let phoneNumberLabel: UILabel = {
        let label = UILabel()
        label.font = UIFont.systemFont(ofSize: 24, weight: .medium)
        label.textAlignment = .center
        label.textColor = .label
        label.translatesAutoresizingMaskIntoConstraints = false
        return label
    }()

    private let callButton: UIButton = {
        let button = UIButton(type: .system)
        button.titleLabel?.font = UIFont.boldSystemFont(ofSize: 17)
        button.backgroundColor = UIColor(red: 0.2, green: 0.6, blue: 0.86, alpha: 1.0)
        button.setTitleColor(.white, for: .normal)
        button.layer.cornerRadius = 12
        button.translatesAutoresizingMaskIntoConstraints = false
        return button
    }()

    private let cancelButton: UIButton = {
        let button = UIButton(type: .system)
        button.titleLabel?.font = UIFont.systemFont(ofSize: 17)
        button.setTitleColor(.secondaryLabel, for: .normal)
        button.translatesAutoresizingMaskIntoConstraints = false
        return button
    }()

    private let activityIndicator: UIActivityIndicatorView = {
        let indicator = UIActivityIndicatorView(style: .medium)
        indicator.hidesWhenStopped = true
        indicator.translatesAutoresizingMaskIntoConstraints = false
        return indicator
    }()

    private let noNumberLabel: UILabel = {
        let label = UILabel()
        label.font = UIFont.systemFont(ofSize: 16)
        label.textAlignment = .center
        label.textColor = .secondaryLabel
        label.isHidden = true
        label.translatesAutoresizingMaskIntoConstraints = false
        return label
    }()

    // MARK: - Properties

    private var extractedPhoneNumber: String?

    // MARK: - Localization Helper

    /// Get localized string from extension bundle
    private func localizedString(_ key: String) -> String {
        return NSLocalizedString(key, bundle: Bundle(for: type(of: self)), comment: "")
    }

    // MARK: - Lifecycle

    override func viewDidLoad() {
        super.viewDidLoad()
        setupLocalizedStrings()
        setupUI()
        extractPhoneNumber()
    }

    private func setupLocalizedStrings() {
        callButton.setTitle(localizedString("Call"), for: .normal)
        cancelButton.setTitle(localizedString("Cancel"), for: .normal)
        noNumberLabel.text = localizedString("No phone number found")
    }

    // MARK: - UI Setup

    private func setupUI() {
        // Semi-transparent background
        view.backgroundColor = UIColor.black.withAlphaComponent(0.4)

        // Add tap gesture to dismiss when tapping outside
        let tapGesture = UITapGestureRecognizer(target: self, action: #selector(backgroundTapped))
        tapGesture.delegate = self
        view.addGestureRecognizer(tapGesture)

        // Add container
        view.addSubview(containerView)
        containerView.addSubview(titleLabel)
        containerView.addSubview(phoneNumberLabel)
        containerView.addSubview(callButton)
        containerView.addSubview(cancelButton)
        containerView.addSubview(activityIndicator)
        containerView.addSubview(noNumberLabel)

        // Setup constraints
        NSLayoutConstraint.activate([
            // Container - centered with padding
            containerView.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            containerView.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            containerView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 32),
            containerView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -32),

            // Title
            titleLabel.topAnchor.constraint(equalTo: containerView.topAnchor, constant: 20),
            titleLabel.leadingAnchor.constraint(equalTo: containerView.leadingAnchor, constant: 16),
            titleLabel.trailingAnchor.constraint(equalTo: containerView.trailingAnchor, constant: -16),

            // Phone number
            phoneNumberLabel.topAnchor.constraint(equalTo: titleLabel.bottomAnchor, constant: 24),
            phoneNumberLabel.leadingAnchor.constraint(equalTo: containerView.leadingAnchor, constant: 16),
            phoneNumberLabel.trailingAnchor.constraint(equalTo: containerView.trailingAnchor, constant: -16),

            // No number label (same position as phone number)
            noNumberLabel.topAnchor.constraint(equalTo: titleLabel.bottomAnchor, constant: 24),
            noNumberLabel.leadingAnchor.constraint(equalTo: containerView.leadingAnchor, constant: 16),
            noNumberLabel.trailingAnchor.constraint(equalTo: containerView.trailingAnchor, constant: -16),

            // Activity indicator
            activityIndicator.centerXAnchor.constraint(equalTo: containerView.centerXAnchor),
            activityIndicator.topAnchor.constraint(equalTo: titleLabel.bottomAnchor, constant: 24),

            // Call button
            callButton.topAnchor.constraint(equalTo: phoneNumberLabel.bottomAnchor, constant: 24),
            callButton.leadingAnchor.constraint(equalTo: containerView.leadingAnchor, constant: 16),
            callButton.trailingAnchor.constraint(equalTo: containerView.trailingAnchor, constant: -16),
            callButton.heightAnchor.constraint(equalToConstant: 50),

            // Cancel button
            cancelButton.topAnchor.constraint(equalTo: callButton.bottomAnchor, constant: 12),
            cancelButton.leadingAnchor.constraint(equalTo: containerView.leadingAnchor, constant: 16),
            cancelButton.trailingAnchor.constraint(equalTo: containerView.trailingAnchor, constant: -16),
            cancelButton.heightAnchor.constraint(equalToConstant: 44),
            cancelButton.bottomAnchor.constraint(equalTo: containerView.bottomAnchor, constant: -16)
        ])

        // Button actions
        callButton.addTarget(self, action: #selector(callButtonTapped), for: .touchUpInside)
        cancelButton.addTarget(self, action: #selector(cancelButtonTapped), for: .touchUpInside)

        // Initially hide call button and show loading
        callButton.isHidden = true
        activityIndicator.startAnimating()
    }

    // MARK: - Phone Number Extraction

    private func extractPhoneNumber() {
        guard let extensionItems = extensionContext?.inputItems as? [NSExtensionItem] else {
            showNoNumberFound()
            return
        }

        for extensionItem in extensionItems {
            guard let attachments = extensionItem.attachments else { continue }

            for attachment in attachments {
                // Handle plain text
                if attachment.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                    attachment.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { [weak self] (item, error) in
                        DispatchQueue.main.async {
                            if let text = item as? String {
                                self?.processText(text)
                            } else {
                                self?.showNoNumberFound()
                            }
                        }
                    }
                    return
                }

                // Handle URL (tel: links)
                if attachment.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                    attachment.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { [weak self] (item, error) in
                        DispatchQueue.main.async {
                            if let url = item as? URL {
                                if url.scheme == "tel" {
                                    // Extract number from tel: URL
                                    let number = url.absoluteString.replacingOccurrences(of: "tel:", with: "")
                                    self?.foundPhoneNumber(number)
                                } else {
                                    // Try to extract from URL string
                                    self?.processText(url.absoluteString)
                                }
                            } else {
                                self?.showNoNumberFound()
                            }
                        }
                    }
                    return
                }
            }
        }

        // No suitable content found
        showNoNumberFound()
    }

    /// Process text to extract phone numbers using regex
    private func processText(_ text: String) {
        NSLog("[ShareExtension] Processing text: \(text)")

        // First, check if the entire text (trimmed) is just a number
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanedDirect = cleanPhoneNumber(trimmed)

        // If after cleaning we have only digits and +, and at least 2 chars, use it directly
        let onlyDigitsAndPlus = cleanedDirect.allSatisfy { $0.isNumber || $0 == "+" }
        if onlyDigitsAndPlus && cleanedDirect.count >= 2 {
            NSLog("[ShareExtension] Direct match found: \(cleanedDirect)")
            foundPhoneNumber(cleanedDirect)
            return
        }

        // Regex patterns for phone numbers embedded in text
        let patterns = [
            // International format: +39 123 456 7890 or +1-234-567-8901
            "\\+?[0-9][0-9\\s\\-\\.\\(\\)]{2,}[0-9]",
            // Simple digits only (at least 3)
            "\\d{3,}"
        ]

        for pattern in patterns {
            if let regex = try? NSRegularExpression(pattern: pattern, options: []) {
                let range = NSRange(text.startIndex..., in: text)
                if let match = regex.firstMatch(in: text, options: [], range: range) {
                    if let matchRange = Range(match.range, in: text) {
                        let matchedNumber = String(text[matchRange])
                        // Clean the number (remove spaces, dashes, dots, parentheses)
                        let cleanNumber = cleanPhoneNumber(matchedNumber)
                        if cleanNumber.count >= 2 {
                            NSLog("[ShareExtension] Regex match found: \(cleanNumber)")
                            foundPhoneNumber(cleanNumber)
                            return
                        }
                    }
                }
            }
        }

        NSLog("[ShareExtension] No phone number found in text")
        showNoNumberFound()
    }

    /// Clean phone number by removing formatting characters
    /// Keeps only digits and + (only at the beginning)
    private func cleanPhoneNumber(_ number: String) -> String {
        // First decode URL encoded characters (e.g., %20 for space)
        let decoded = number.removingPercentEncoding ?? number

        // Keep only digits and + at the start
        var result = ""
        for (index, char) in decoded.enumerated() {
            if char.isNumber {
                result.append(char)
            } else if char == "+" && index == 0 {
                result.append(char)
            }
        }
        return result
    }

    /// Called when a valid phone number is found
    private func foundPhoneNumber(_ number: String) {
        extractedPhoneNumber = number
        activityIndicator.stopAnimating()
        phoneNumberLabel.text = formatPhoneNumberForDisplay(number)
        phoneNumberLabel.isHidden = false
        callButton.isHidden = false
        noNumberLabel.isHidden = true
    }

    /// Format phone number for better display
    private func formatPhoneNumberForDisplay(_ number: String) -> String {
        // If it starts with +, keep it as-is
        // Otherwise just return the number
        return number
    }

    /// Called when no phone number is found
    private func showNoNumberFound() {
        activityIndicator.stopAnimating()
        phoneNumberLabel.isHidden = true
        callButton.isHidden = true
        noNumberLabel.isHidden = false
    }

    // MARK: - Actions

    @objc private func callButtonTapped() {
        guard let number = extractedPhoneNumber else {
            cancel()
            return
        }

        // Build URL scheme: visx://call?number=XXXXX
        let encodedNumber = number.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? number
        guard let url = URL(string: "visx://call?number=\(encodedNumber)") else {
            NSLog("[ShareExtension] Failed to create URL for number: \(number)")
            cancel()
            return
        }

        NSLog("[ShareExtension] Opening URL: \(url.absoluteString)")

        // Open URL using UIApplication workaround for Share Extensions
        openContainingApp(url: url)
    }

    /// Open URL from Share Extension using UIApplication selector workaround
    private func openContainingApp(url: URL) {
        // Method 1: Try using extensionContext.open (iOS 8.0+)
        if let context = extensionContext {
            context.open(url) { [weak self] success in
                NSLog("[ShareExtension] extensionContext.open result: \(success)")
                if success {
                    self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
                } else {
                    // Method 2: Fallback to UIApplication via selector
                    self?.openURLViaSelector(url)
                }
            }
        } else {
            openURLViaSelector(url)
        }
    }

    /// Fallback method using UIApplication selector
    private func openURLViaSelector(_ url: URL) {
        NSLog("[ShareExtension] Trying selector method for URL: \(url.absoluteString)")

        // Access UIApplication via selector (works in extensions)
        guard let application = UIApplication.value(forKeyPath: #keyPath(UIApplication.shared)) as? UIApplication else {
            NSLog("[ShareExtension] Failed to get UIApplication.shared")
            extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
            return
        }

        // Use open(_:options:completionHandler:)
        application.open(url, options: [:]) { [weak self] success in
            NSLog("[ShareExtension] UIApplication.open result: \(success)")
            self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
        }
    }

    @objc private func cancelButtonTapped() {
        cancel()
    }

    @objc private func backgroundTapped() {
        cancel()
    }

    private func cancel() {
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }
}

// MARK: - UIGestureRecognizerDelegate

extension ShareViewController: UIGestureRecognizerDelegate {
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        // Only handle taps outside the container
        return !containerView.frame.contains(touch.location(in: view))
    }
}
