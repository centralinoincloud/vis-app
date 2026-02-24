import UIKit

/// Toast overlay for call errors - matches Android's toast style
/// Shows a rounded pill with icon and message at the bottom of the screen
/// Automatically dismisses after 2 seconds
class CallErrorToast {

    private static var currentToast: UIView?

    /// Show a toast message on the main window
    /// The toast will remain visible even after the presenting view controller is dismissed
    static func show(message: String, duration: TimeInterval = 2.0) {
        DispatchQueue.main.async {
            // Remove any existing toast
            currentToast?.removeFromSuperview()

            guard let windowScene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
                  let window = windowScene.windows.first else {
                NSLog("[CallErrorToast] Cannot find window")
                return
            }

            // Create toast container
            let toastView = UIView()
            toastView.backgroundColor = UIColor(red: 0.3, green: 0.3, blue: 0.3, alpha: 0.95)
            toastView.layer.cornerRadius = 24
            toastView.translatesAutoresizingMaskIntoConstraints = false

            // Add shadow
            toastView.layer.shadowColor = UIColor.black.cgColor
            toastView.layer.shadowOffset = CGSize(width: 0, height: 2)
            toastView.layer.shadowRadius = 8
            toastView.layer.shadowOpacity = 0.3

            // Create icon (app icon)
            let iconView = UIImageView()
            iconView.translatesAutoresizingMaskIntoConstraints = false
            iconView.contentMode = .scaleAspectFill
            iconView.layer.cornerRadius = 6
            iconView.clipsToBounds = true

            // Load app icon from bundle
            if let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any],
               let primaryIcon = icons["CFBundlePrimaryIcon"] as? [String: Any],
               let iconFiles = primaryIcon["CFBundleIconFiles"] as? [String],
               let lastIcon = iconFiles.last,
               let appIcon = UIImage(named: lastIcon) {
                iconView.image = appIcon
            } else if let appIcon = UIImage(named: "AppIcon60x60") {
                iconView.image = appIcon
            } else {
                // Fallback to system icon
                iconView.image = UIImage(systemName: "phone.fill")
                iconView.tintColor = .white
            }

            // Create message label
            let messageLabel = UILabel()
            messageLabel.text = message
            messageLabel.textColor = .white
            messageLabel.font = UIFont.systemFont(ofSize: 15, weight: .medium)
            messageLabel.translatesAutoresizingMaskIntoConstraints = false

            // Add subviews
            toastView.addSubview(iconView)
            toastView.addSubview(messageLabel)

            // Add to window
            window.addSubview(toastView)

            // Layout constraints
            NSLayoutConstraint.activate([
                // Toast position (bottom center with safe area)
                toastView.centerXAnchor.constraint(equalTo: window.centerXAnchor),
                toastView.bottomAnchor.constraint(equalTo: window.safeAreaLayoutGuide.bottomAnchor, constant: -80),
                toastView.heightAnchor.constraint(equalToConstant: 48),

                // Icon
                iconView.leadingAnchor.constraint(equalTo: toastView.leadingAnchor, constant: 12),
                iconView.centerYAnchor.constraint(equalTo: toastView.centerYAnchor),
                iconView.widthAnchor.constraint(equalToConstant: 24),
                iconView.heightAnchor.constraint(equalToConstant: 24),

                // Message
                messageLabel.leadingAnchor.constraint(equalTo: iconView.trailingAnchor, constant: 10),
                messageLabel.trailingAnchor.constraint(equalTo: toastView.trailingAnchor, constant: -16),
                messageLabel.centerYAnchor.constraint(equalTo: toastView.centerYAnchor)
            ])

            currentToast = toastView

            // Animate in
            toastView.alpha = 0
            toastView.transform = CGAffineTransform(translationX: 0, y: 20)

            UIView.animate(withDuration: 0.3) {
                toastView.alpha = 1
                toastView.transform = .identity
            }

            // Dismiss after duration
            DispatchQueue.main.asyncAfter(deadline: .now() + duration) {
                UIView.animate(withDuration: 0.3, animations: {
                    toastView.alpha = 0
                    toastView.transform = CGAffineTransform(translationX: 0, y: 20)
                }) { _ in
                    toastView.removeFromSuperview()
                    if currentToast === toastView {
                        currentToast = nil
                    }
                }
            }

            NSLog("[CallErrorToast] Showing toast: \(message)")
        }
    }
}
