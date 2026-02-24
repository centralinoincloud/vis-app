package it.duemilanet.visx

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.appcompat.app.AppCompatActivity

/**
 * CALL_TRANSFER: Legacy wrapper that redirects to DialerActivity in transfer mode.
 *
 * This maintains backward compatibility with existing code that launches TransferActivity.
 * All actual UI and logic is now handled by DialerActivity with MODE_TRANSFER.
 *
 * WHITE_SCREEN_FIX: finish() is called AFTER startActivity() to remove from backstack.
 * Without finish(), pressing back after transfer shows white screen (no layout in this activity).
 */
class TransferActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "TransferActivity"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        Log.i(TAG, "TransferActivity - redirecting to DialerActivity")

        // Get caller info from intent (if provided)
        val callerName = intent.getStringExtra("caller_name")
            ?: intent.getStringExtra("name")
            ?: LocalizedStrings.get(this, LocalizedStrings.CALL)
        val callerNumber = intent.getStringExtra("caller_number")
            ?: intent.getStringExtra("number")
            ?: ""

        // Launch DialerActivity in transfer mode
        val dialerIntent = Intent(this, DialerActivity::class.java).apply {
            putExtra(DialerActivity.EXTRA_MODE, DialerActivity.MODE_TRANSFER)
            putExtra(DialerActivity.EXTRA_CALLER_NAME, callerName)
            putExtra(DialerActivity.EXTRA_CALLER_NUMBER, callerNumber)
            // ANR_FIX_2: Use FLAG_ACTIVITY_CLEAR_TOP to handle backstack
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }

        startActivity(dialerIntent)
        // WHITE_SCREEN_FIX: Call finish() AFTER startActivity to remove TransferActivity from backstack
        // Without this, pressing back after transfer shows a white screen (TransferActivity has no layout)
        finish()

        Log.i(TAG, "Redirected to DialerActivity with caller: $callerName ($callerNumber)")
    }
}
