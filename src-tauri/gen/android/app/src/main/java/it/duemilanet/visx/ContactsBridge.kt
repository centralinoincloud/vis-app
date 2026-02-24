package it.duemilanet.visx

import android.content.Context
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * JavaScript bridge for device contact search.
 *
 * Exposes device contact search to Angular WebView via window.DeviceContacts.
 *
 * Usage from Angular:
 * ```javascript
 * // Check if available
 * if (window.DeviceContacts) {
 *     // Check permission
 *     const hasPermission = window.DeviceContacts.hasPermission();
 *
 *     // Search contacts (returns JSON string)
 *     const resultsJson = window.DeviceContacts.searchContacts("Mario", 50);
 *     const results = JSON.parse(resultsJson);
 *     // results = [{ name: "Mario Rossi", number: "+39123456", photoUri: "content://...", source: "device" }]
 * }
 * ```
 */
class ContactsBridge(private val context: Context) {

    companion object {
        private const val TAG = "ContactsBridge"
    }

    /**
     * Check if READ_CONTACTS permission is granted.
     *
     * @return true if permission is granted
     */
    @JavascriptInterface
    fun hasPermission(): Boolean {
        val result = DeviceContactsHelper.hasContactsPermission(context)
        Log.d(TAG, "hasPermission() = $result")
        return result
    }

    /**
     * Search device contacts by query.
     *
     * @param query Search string (min 2 characters)
     * @param limit Maximum results (default 50)
     * @return JSON array string of contacts: [{ name, number, photoUri, source }]
     */
    @JavascriptInterface
    fun searchContacts(query: String, limit: Int = 50): String {
        Log.i(TAG, "searchContacts('$query', limit=$limit)")

        try {
            val contacts = DeviceContactsHelper.searchContacts(context, query, limit)

            val jsonArray = JSONArray()
            for (contact in contacts) {
                val jsonObject = JSONObject().apply {
                    put("name", contact.name)
                    put("number", contact.number)
                    put("photoUri", contact.photoUri ?: JSONObject.NULL)
                    put("source", contact.source)
                    put("numberType", contact.numberType.ifEmpty { JSONObject.NULL })
                }
                jsonArray.put(jsonObject)
            }

            val result = jsonArray.toString()
            Log.i(TAG, "Returning ${contacts.size} contacts")
            return result

        } catch (e: Exception) {
            Log.e(TAG, "Error in searchContacts: ${e.message}", e)
            return "[]"
        }
    }

    /**
     * Request READ_CONTACTS permission.
     * This will trigger the system permission dialog.
     *
     * Note: The actual request must be done from an Activity.
     * This method returns false if permission is not already granted,
     * and the Activity should handle the permission request.
     *
     * @return true if permission already granted, false if needs to be requested
     */
    @JavascriptInterface
    fun requestPermission(): Boolean {
        val hasPermission = DeviceContactsHelper.hasContactsPermission(context)
        if (!hasPermission) {
            Log.i(TAG, "Permission not granted - Activity should request it")
            // Send broadcast to MainActivity to request permission
            try {
                val intent = android.content.Intent("it.duemilanet.visx.REQUEST_CONTACTS_PERMISSION")
                context.sendBroadcast(intent)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to send permission request broadcast: ${e.message}")
            }
        }
        return hasPermission
    }
}
