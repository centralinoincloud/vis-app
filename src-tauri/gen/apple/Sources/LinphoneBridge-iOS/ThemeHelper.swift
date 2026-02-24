import UIKit

/// iOS Theme manager for native UI
/// Reads theme preference from Keychain (SecureStorage) and applies colors consistently
/// Equivalent to Android's ThemeHelper
class ThemeHelper {

    static let shared = ThemeHelper()

    // Theme colors structure matching Android
    struct ThemeColors {
        let background: UIColor
        let backgroundSecondary: UIColor
        let textPrimary: UIColor
        let textSecondary: UIColor
        let iconTint: UIColor
        let inputBackground: UIColor
        let inputText: UIColor
        let inputHint: UIColor
        let isDark: Bool
    }

    // Light theme colors (matching Android ThemeHelper)
    private let lightTheme = ThemeColors(
        background: UIColor(red: 247/255, green: 249/255, blue: 252/255, alpha: 1.0),  // #f7f9fc - same as Android
        backgroundSecondary: UIColor(red: 238/255, green: 243/255, blue: 249/255, alpha: 1.0), // #eef3f9
        textPrimary: UIColor(red: 0.0, green: 0.0, blue: 0.0, alpha: 1.0),           // #000000
        textSecondary: UIColor(red: 0.4, green: 0.4, blue: 0.4, alpha: 1.0),         // #666666
        iconTint: UIColor(red: 0.0, green: 0.0, blue: 0.0, alpha: 1.0),              // #000000
        inputBackground: UIColor(red: 0.93, green: 0.93, blue: 0.93, alpha: 1.0),    // #EEEEEE
        inputText: UIColor(red: 0.0, green: 0.0, blue: 0.0, alpha: 1.0),             // #000000
        inputHint: UIColor(red: 0.6, green: 0.6, blue: 0.6, alpha: 1.0),             // #999999
        isDark: false
    )

    // Dark theme colors (matching Android ThemeHelper)
    private let darkTheme = ThemeColors(
        background: UIColor(red: 18/255, green: 18/255, blue: 18/255, alpha: 1.0),   // #121212 - same as Android
        backgroundSecondary: UIColor(red: 30/255, green: 30/255, blue: 30/255, alpha: 1.0), // #1E1E1E
        textPrimary: UIColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0),           // #FFFFFF
        textSecondary: UIColor(red: 0.6, green: 0.6, blue: 0.6, alpha: 1.0),         // #999999
        iconTint: UIColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0),              // #FFFFFF
        inputBackground: UIColor(red: 26/255, green: 39/255, blue: 54/255, alpha: 1.0), // #1a2736
        inputText: UIColor(red: 1.0, green: 1.0, blue: 1.0, alpha: 1.0),             // #FFFFFF
        inputHint: UIColor(red: 0.4, green: 0.4, blue: 0.4, alpha: 1.0),             // #666666
        isDark: true
    )

    private init() {}

    /// Get current theme from Keychain (SecureStorage)
    func getCurrentTheme() -> String {
        let theme = KeychainManager.shared.getTheme()
        print("[ThemeHelper] Current theme from Keychain: \(theme)")
        return theme
    }

    /// Get theme colors based on current theme setting
    func getColors() -> ThemeColors {
        return getCurrentTheme() == "light" ? lightTheme : darkTheme
    }

    /// Check if current theme is dark
    func isDarkTheme() -> Bool {
        return getCurrentTheme() == "dark"
    }

    /// Get dark theme colors (always returns dark colors, regardless of user preference)
    /// Used for screens that should always be dark (e.g., call screen)
    func getDarkColors() -> ThemeColors {
        return darkTheme
    }

    /// Apply theme to status bar
    func applyToStatusBar(_ viewController: UIViewController) {
        let colors = getColors()

        // Set status bar style
        if colors.isDark {
            viewController.overrideUserInterfaceStyle = .dark
        } else {
            viewController.overrideUserInterfaceStyle = .light
        }

        print("[ThemeHelper] Applied theme to status bar: isDark=\(colors.isDark)")
    }

    // Color type enum matching Android
    enum ColorType {
        case background
        case backgroundSecondary
        case textPrimary
        case textSecondary
        case iconTint
        case inputBackground
        case inputText
        case inputHint
    }

    /// Get specific color by type
    func getColor(_ colorType: ColorType) -> UIColor {
        let colors = getColors()
        switch colorType {
        case .background: return colors.background
        case .backgroundSecondary: return colors.backgroundSecondary
        case .textPrimary: return colors.textPrimary
        case .textSecondary: return colors.textSecondary
        case .iconTint: return colors.iconTint
        case .inputBackground: return colors.inputBackground
        case .inputText: return colors.inputText
        case .inputHint: return colors.inputHint
        }
    }
}
