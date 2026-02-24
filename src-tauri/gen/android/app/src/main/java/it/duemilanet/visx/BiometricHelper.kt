package it.duemilanet.visx

import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * BIOMETRIC_LOGIN: Helper for biometric authentication and credential storage
 *
 * This class provides:
 * 1. Storage for login credentials (email + password) in EncryptedSharedPreferences
 * 2. Biometric authentication using BiometricPrompt
 * 3. Retrieval of credentials after successful biometric authentication
 *
 * Flow:
 * 1. User logs in manually → Angular calls saveCredentials(email, password)
 * 2. Next time user opens app → Angular checks hasCredentials()
 * 3. If true, show "Login with biometrics" button
 * 4. User taps button → Angular calls biometric_login (Rust → Kotlin)
 * 5. Kotlin shows BiometricPrompt
 * 6. If authenticated, return credentials to Angular
 * 7. Angular does auto-login with credentials
 */
class BiometricHelper private constructor(private val context: Context) {

    companion object {
        private const val TAG = "BiometricHelper"
        private const val PREFS_FILENAME = "visphone_biometric_prefs"
        // Keys for storage
        private const val KEY_LOGIN_EMAIL = "login_email"
        private const val KEY_LOGIN_PASSWORD = "login_password"
        @Volatile
        private var instance: BiometricHelper? = null

        @JvmStatic
        fun getInstance(context: Context): BiometricHelper {
            return instance ?: synchronized(this) {
                instance ?: BiometricHelper(context.applicationContext).also { instance = it }
            }
        }
    }

    private val prefs: SharedPreferences

    init {
        try {
            // Create or retrieve master key from Android Keystore
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()

            // Create EncryptedSharedPreferences (separate from SIP credentials)
            prefs = EncryptedSharedPreferences.create(
                context,
                PREFS_FILENAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )

            Log.i(TAG, "BiometricHelper initialized successfully")

        } catch (e: Exception) {
            Log.e(TAG, "Failed to initialize BiometricHelper", e)
            throw e
        }
    }

    /**
     * Check if biometric authentication is available on this device
     *
     * @return true if biometric is available and enrolled, false otherwise
     */
    fun isBiometricAvailable(): Boolean {
        val biometricManager = BiometricManager.from(context)
        return when (biometricManager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)) {
            BiometricManager.BIOMETRIC_SUCCESS -> {
                Log.i(TAG, "Biometric is available")
                true
            }
            BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> {
                Log.w(TAG, "No biometric hardware")
                false
            }
            BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> {
                Log.w(TAG, "Biometric hardware unavailable")
                false
            }
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> {
                Log.w(TAG, "No biometric enrolled")
                false
            }
            else -> {
                Log.w(TAG, "Biometric not available (unknown reason)")
                false
            }
        }
    }

    /**
     * Save login credentials (email + password) for biometric authentication
     * Called after successful manual login
     *
     * @param email User's email address
     * @param password User's password
     * @return true if saved successfully, false otherwise
     */
    fun saveCredentials(email: String, password: String): Boolean {
        return try {
            prefs.edit().apply {
                putString(KEY_LOGIN_EMAIL, email)
                putString(KEY_LOGIN_PASSWORD, password)
                apply()
            }
            Log.i(TAG, "Login credentials saved for: $email")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to save login credentials", e)
            false
        }
    }

    /**
     * Check if login credentials are stored
     *
     * @return true if both email and password are stored, false otherwise
     */
    fun hasCredentials(): Boolean {
        val hasEmail = prefs.contains(KEY_LOGIN_EMAIL) && !prefs.getString(KEY_LOGIN_EMAIL, "").isNullOrEmpty()
        val hasPassword = prefs.contains(KEY_LOGIN_PASSWORD) && !prefs.getString(KEY_LOGIN_PASSWORD, "").isNullOrEmpty()
        val hasBiometric = isBiometricAvailable()

        Log.i(TAG, "hasCredentials: email=$hasEmail, password=$hasPassword, biometric=$hasBiometric")
        return hasEmail && hasPassword && hasBiometric
    }

    /**
     * Clear stored login credentials
     * Called on logout or when user wants to disable biometric login
     *
     * @return true if cleared successfully, false otherwise
     */
    fun clearCredentials(): Boolean {
        return try {
            prefs.edit().apply {
                remove(KEY_LOGIN_EMAIL)
                remove(KEY_LOGIN_PASSWORD)
                apply()
            }
            Log.i(TAG, "Login credentials cleared")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to clear login credentials", e)
            false
        }
    }

    /**
     * Authenticate with biometrics and return credentials (SYNCHRONOUS VERSION)
     *
     * This method blocks until biometric authentication completes.
     * Called from Rust via JNI.
     *
     * IMPORTANT: BiometricPrompt must be shown on the main thread and requires a FragmentActivity.
     * We use the current activity from the application context.
     *
     * @return JSON string with email and password if authenticated, null if failed/cancelled
     */
    fun authenticateAndGetCredentialsSync(): String? {
        Log.i(TAG, " authenticateAndGetCredentialsSync called")

        // Check if credentials exist
        if (!hasCredentials()) {
            Log.w(TAG, "No credentials stored for biometric login")
            return null
        }

        // Get the current activity
        val activity = getCurrentActivity()
        if (activity == null) {
            Log.e(TAG, "No activity available for BiometricPrompt")
            return null
        }

        // Use CountDownLatch to wait for async result
        val latch = CountDownLatch(1)
        val resultRef = AtomicReference<String?>(null)

        // BiometricPrompt must be created on main thread
        Handler(Looper.getMainLooper()).post {
            try {
                val executor = ContextCompat.getMainExecutor(context)

                val callback = object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        Log.i(TAG, " Biometric authentication succeeded")

                        // Get credentials and return as JSON
                        val email = prefs.getString(KEY_LOGIN_EMAIL, null)
                        val password = prefs.getString(KEY_LOGIN_PASSWORD, null)

                        if (email != null && password != null) {
                            val json = JSONObject().apply {
                                put("email", email)
                                put("password", password)
                            }
                            resultRef.set(json.toString())
                        }

                        latch.countDown()
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        Log.w(TAG, " Biometric authentication error: $errorCode - $errString")
                        resultRef.set(null)
                        latch.countDown()
                    }

                    override fun onAuthenticationFailed() {
                        Log.w(TAG, "️ Biometric authentication failed (retry available)")
                        // Don't countdown here - user can retry
                    }
                }

                val promptInfo = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(LocalizedStrings.get(context, LocalizedStrings.BIOMETRIC_ACCESS))
                    .setSubtitle(LocalizedStrings.get(context, LocalizedStrings.BIOMETRIC_SUBTITLE))
                    .setNegativeButtonText(LocalizedStrings.get(context, LocalizedStrings.CANCEL))
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .build()

                val biometricPrompt = BiometricPrompt(activity, executor, callback)
                biometricPrompt.authenticate(promptInfo)

            } catch (e: Exception) {
                Log.e(TAG, "Failed to show BiometricPrompt", e)
                resultRef.set(null)
                latch.countDown()
            }
        }

        // Wait for result (max 60 seconds)
        try {
            val completed = latch.await(60, TimeUnit.SECONDS)
            if (!completed) {
                Log.w(TAG, "Biometric authentication timed out")
                return null
            }
        } catch (e: InterruptedException) {
            Log.e(TAG, "Biometric authentication interrupted", e)
            return null
        }

        return resultRef.get()
    }

    /**
     * Get the current FragmentActivity
     *
     * This tries to get the activity from VISxApplication
     */
    private fun getCurrentActivity(): FragmentActivity? {
        return try {
            // Try to get from VISxApplication
            val app = context.applicationContext as? VISxApplication
            val activity = app?.getCurrentActivity()

            if (activity is FragmentActivity) {
                Log.i(TAG, "Got FragmentActivity: ${activity.javaClass.simpleName}")
                activity
            } else {
                Log.w(TAG, "Current activity is not a FragmentActivity: ${activity?.javaClass?.simpleName}")
                null
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to get current activity", e)
            null
        }
    }
}
