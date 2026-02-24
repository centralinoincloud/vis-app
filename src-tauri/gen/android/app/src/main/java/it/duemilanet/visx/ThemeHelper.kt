package it.duemilanet.visx

import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.util.Log
import android.view.View
import android.view.Window
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * THEME_HELPER: Centralizes theme management for native Android Activities
 *
 * Reads theme preference from SecureStorage and applies colors consistently
 * across CallActivity, TransferActivity, and any other native UI.
 *
 * Usage:
 *   val themeHelper = ThemeHelper(this)
 *   themeHelper.applyTheme(rootView)
 *
 * */
class ThemeHelper(private val context: Context) {

    companion object {
        private const val TAG = "ThemeHelper" }

    // Theme colors
    data class ThemeColors(
        val background: Int,
        val backgroundSecondary: Int,
        val menuBackground: Int,  // Color for bottom menu / navigation bar
        val textPrimary: Int,
        val textSecondary: Int,
        val iconTint: Int,
        val inputBackground: Int,
        val inputText: Int,
        val inputHint: Int,
        val isDark: Boolean
    )

    // Light theme colors - matching Angular app colors from _variables.scss
    private val lightTheme = ThemeColors(
        background = Color.parseColor("#f7f9fc"),        // $blue-50 - page background
        backgroundSecondary = Color.parseColor("#eef3f9"), // $blue-100
        menuBackground = Color.parseColor("#eef3f9"),    // $blue-100 - .menu background
        textPrimary = Color.parseColor("#000000"),
        textSecondary = Color.parseColor("#666666"),
        iconTint = Color.parseColor("#000000"),
        inputBackground = Color.parseColor("#EEEEEE"),
        inputText = Color.parseColor("#000000"),
        inputHint = Color.parseColor("#999999"),
        isDark = false
    )

    // Dark theme colors - same as dialer dark theme
    private val darkTheme = ThemeColors(
        background = Color.parseColor("#121212"),        // dialer_bg_dark
        backgroundSecondary = Color.parseColor("#1E1E1E"), // dialer_bg_secondary_dark
        menuBackground = Color.parseColor("#1a2736"),    // $navy-800 - .menu background
        textPrimary = Color.parseColor("#FFFFFF"),
        textSecondary = Color.parseColor("#999999"),
        iconTint = Color.parseColor("#FFFFFF"),
        inputBackground = Color.parseColor("#1a2736"),
        inputText = Color.parseColor("#FFFFFF"),
        inputHint = Color.parseColor("#666666"),
        isDark = true
    )

    /**
     * Get current theme from SecureStorage
     */
    fun getCurrentTheme(): String {
        return try {
            val secureStorage = SecureStorageManager(context)
            val theme = secureStorage.getTheme()
            Log.i(TAG, "Current theme from SecureStorage: $theme")
            theme
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get theme, defaulting to dark: ${e.message}")
            "dark"
        }
    }

    /**
     * Get theme colors based on current theme setting
     */
    fun getColors(): ThemeColors {
        return if (getCurrentTheme() == "light") lightTheme else darkTheme
    }

    /**
     * Check if current theme is dark
     */
    fun isDarkTheme(): Boolean {
        return getCurrentTheme() == "dark" }

    /**
     * Apply theme to system bars (status bar, navigation bar)
     * Status bar uses page background color, navigation bar uses menu background color
     */
    fun applyToSystemBars(activity: Activity) {
        val colors = getColors()
        val window = activity.window

        try {
            // Status bar = page background, Navigation bar = menu background
            window.statusBarColor = colors.background
            window.navigationBarColor = colors.menuBackground

            // Set light/dark icons in status bar based on theme
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = !colors.isDark
            controller.isAppearanceLightNavigationBars = !colors.isDark

            Log.i(TAG, "Applied theme to system bars: isDark=${colors.isDark}, statusBar=#${Integer.toHexString(colors.background)}, navBar=#${Integer.toHexString(colors.menuBackground)}")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to apply theme to system bars: ${e.message}")
        }
    }

    /**
     * Apply theme colors to a root view and its children
     */
    fun applyToView(view: View) {
        val colors = getColors()

        when (view) {
            is TextView -> {
                // Check if it's a primary or secondary text based on current color or tag
                val tag = view.tag?.toString() ?: ""
                if (tag.contains("secondary") || view.currentTextColor == Color.parseColor("#999999") || view.currentTextColor == Color.parseColor("#666666")) {
                    view.setTextColor(colors.textSecondary)
                } else {
                    view.setTextColor(colors.textPrimary)
                }
            }
            is EditText -> {
                view.setTextColor(colors.inputText)
                view.setHintTextColor(colors.inputHint)
            }
            is ImageView -> {
                // Apply tint to icons (except avatars which have tag "no_tint")
                val tag = view.tag?.toString() ?: ""
                if (!tag.contains("no_tint") && !tag.contains("avatar")) {
                    view.setColorFilter(colors.iconTint)
                }
            }
            is Button -> {
                // Buttons keep their own styling
            }
        }
    }

    /**
     * Apply theme to a ViewGroup and all its children recursively
     */
    fun applyToViewGroup(viewGroup: android.view.ViewGroup) {
        val colors = getColors()

        // Apply background to root
        viewGroup.setBackgroundColor(colors.background)

        // Apply to all children
        for (i in 0 until viewGroup.childCount) {
            val child = viewGroup.getChildAt(i)
            if (child is android.view.ViewGroup) {
                // Don't change background of child ViewGroups unless they have a specific tag
                val tag = child.tag?.toString() ?: ""
                if (tag.contains("secondary_bg")) {
                    child.setBackgroundColor(colors.backgroundSecondary)
                }
                applyToViewGroup(child)
            } else {
                applyToView(child)
            }
        }
    }

    /**
     * Quick method to apply theme to entire activity
     */
    fun applyToActivity(activity: Activity, rootViewId: Int) {
        applyToSystemBars(activity)

        val rootView = activity.findViewById<View>(rootViewId)
        if (rootView is android.view.ViewGroup) {
            applyToViewGroup(rootView)
        }

        Log.i(TAG, "Theme applied to activity: ${activity.localClassName}")
    }

    /**
     * Get color resource based on theme
     * Useful for getting specific colors
     */
    fun getColor(colorType: ColorType): Int {
        val colors = getColors()
        return when (colorType) {
            ColorType.BACKGROUND -> colors.background
            ColorType.BACKGROUND_SECONDARY -> colors.backgroundSecondary
            ColorType.MENU_BACKGROUND -> colors.menuBackground
            ColorType.TEXT_PRIMARY -> colors.textPrimary
            ColorType.TEXT_SECONDARY -> colors.textSecondary
            ColorType.ICON_TINT -> colors.iconTint
            ColorType.INPUT_BACKGROUND -> colors.inputBackground
            ColorType.INPUT_TEXT -> colors.inputText
            ColorType.INPUT_HINT -> colors.inputHint
        }
    }

    enum class ColorType {
        BACKGROUND,
        BACKGROUND_SECONDARY,
        MENU_BACKGROUND,
        TEXT_PRIMARY,
        TEXT_SECONDARY,
        ICON_TINT,
        INPUT_BACKGROUND,
        INPUT_TEXT,
        INPUT_HINT
    }
}
