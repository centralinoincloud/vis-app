package it.duemilanet.visx

import android.content.Context
import android.database.Cursor
import android.provider.ContactsContract
import android.util.Log

/**
 * Helper class for searching contacts on the device.
 *
 * Searches the device's contact book using ContentResolver.
 * Results include a "source" field to distinguish from API contacts.
 */
object DeviceContactsHelper {

    private const val TAG = "DeviceContactsHelper"

    data class DeviceContact(
        val name: String,
        val number: String,
        val photoUri: String?,
        val source: String = "device",
        val numberType: String = ""  // "Mobile", "Home", "Work", etc.
    )

    /**
     * Search device contacts by query string.
     * Searches both display name and phone number.
     * If query is empty, returns all contacts.
     *
     * @param context Android context
     * @param query Search query (empty to get all contacts)
     * @param limit Maximum number of results (default 50)
     * @return List of matching contacts
     */
    fun searchContacts(context: Context, query: String, limit: Int = 50): List<DeviceContact> {
        val results = mutableListOf<DeviceContact>()

        // Query must be empty (get all) or at least 2 chars (search)
        if (query.isNotEmpty() && query.length < 2) {
            Log.d(TAG, "Query too short (min 2 chars): '$query'")
            return results
        }

        try {
            // Check if we have permission
            if (!hasContactsPermission(context)) {
                Log.w(TAG, "READ_CONTACTS permission not granted")
                return results
            }

            val contentResolver = context.contentResolver

            // Search in phone numbers with contact info and phone type
            val projection = arrayOf(
                ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER,
                ContactsContract.CommonDataKinds.Phone.PHOTO_URI,
                ContactsContract.CommonDataKinds.Phone.TYPE,
                ContactsContract.CommonDataKinds.Phone.LABEL
            )

            // If query is empty, get all contacts; otherwise search by name OR number
            val selection: String?
            val selectionArgs: Array<String>?

            if (query.isEmpty()) {
                Log.d(TAG, "Fetching all contacts (limit: $limit)")
                selection = null
                selectionArgs = null
            } else {
                selection = "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ? OR ${ContactsContract.CommonDataKinds.Phone.NUMBER} LIKE ?"
                selectionArgs = arrayOf("%$query%", "%$query%")
            }

            val cursor: Cursor? = contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                projection,
                selection,
                selectionArgs,
                "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
            )

            cursor?.use {
                val nameIndex = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val numberIndex = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                val photoIndex = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.PHOTO_URI)
                val typeIndex = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE)
                val labelIndex = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LABEL)

                val seenNumbers = mutableSetOf<String>()

                while (it.moveToNext() && results.size < limit) {
                    val name = it.getString(nameIndex) ?: continue
                    val number = it.getString(numberIndex) ?: continue
                    val photoUri = it.getString(photoIndex)
                    val phoneType = it.getInt(typeIndex)
                    val customLabel = it.getString(labelIndex)

                    // Normalize number for deduplication
                    val normalizedNumber = normalizePhoneNumber(number)
                    if (seenNumbers.contains(normalizedNumber)) {
                        continue
                    }
                    seenNumbers.add(normalizedNumber)

                    // Get readable phone type
                    val typeLabel = getPhoneTypeLabel(context, phoneType, customLabel)

                    results.add(DeviceContact(
                        name = name,
                        number = number,
                        photoUri = photoUri,
                        numberType = typeLabel
                    ))
                }
            }

            Log.i(TAG, "Found ${results.size} device contacts for query '$query'")

        } catch (e: Exception) {
            Log.e(TAG, "Error searching device contacts: ${e.message}", e)
        }

        return results
    }

    /**
     * Convert phone type constant to readable label
     */
    private fun getPhoneTypeLabel(context: Context, type: Int, customLabel: String?): String {
        return when (type) {
            ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE -> "Cellulare"
            ContactsContract.CommonDataKinds.Phone.TYPE_HOME -> "Casa"
            ContactsContract.CommonDataKinds.Phone.TYPE_WORK -> "Lavoro"
            ContactsContract.CommonDataKinds.Phone.TYPE_WORK_MOBILE -> "Lavoro Mobile"
            ContactsContract.CommonDataKinds.Phone.TYPE_MAIN -> "Principale"
            ContactsContract.CommonDataKinds.Phone.TYPE_FAX_WORK -> "Fax Lavoro"
            ContactsContract.CommonDataKinds.Phone.TYPE_FAX_HOME -> "Fax Casa"
            ContactsContract.CommonDataKinds.Phone.TYPE_OTHER -> "Altro"
            ContactsContract.CommonDataKinds.Phone.TYPE_CUSTOM -> customLabel ?: "Altro"
            else -> "Telefono"
        }
    }

    /**
     * Check if READ_CONTACTS permission is granted.
     */
    fun hasContactsPermission(context: Context): Boolean {
        return context.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
    }

    /**
     * Normalize phone number for comparison (remove spaces, dashes, etc.)
     */
    private fun normalizePhoneNumber(number: String): String {
        return number.replace(Regex("[^0-9+]"), "")
    }

    /**
     * Lookup contact name by phone number.
     * Compares last 9 digits of phone numbers (like iOS implementation).
     *
     * @param context Android context
     * @param phoneNumber Phone number to search for
     * @return Contact name if found, null otherwise
     */
    fun lookupContactName(context: Context, phoneNumber: String): String? {
        if (phoneNumber.isBlank()) {
            return null
        }

        try {
            if (!hasContactsPermission(context)) {
                Log.d(TAG, "lookupContactName: READ_CONTACTS permission not granted")
                return null
            }

            val contentResolver = context.contentResolver

            // Normalize input number - keep only digits
            val normalizedInput = phoneNumber.replace(Regex("[^0-9]"), "")
            if (normalizedInput.length < 6) {
                Log.d(TAG, "lookupContactName: Number too short: $phoneNumber")
                return null
            }

            // Get last 9 digits for comparison (like iOS)
            val inputSuffix = normalizedInput.takeLast(9)

            val projection = arrayOf(
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
            )

            val cursor = contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                projection,
                null,
                null,
                null
            )

            cursor?.use {
                val nameIndex = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val numberIndex = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)

                while (it.moveToNext()) {
                    val contactNumber = it.getString(numberIndex) ?: continue
                    val contactName = it.getString(nameIndex) ?: continue

                    // Normalize contact number
                    val normalizedContact = contactNumber.replace(Regex("[^0-9]"), "")
                    if (normalizedContact.length < 6) continue

                    // Compare last 9 digits
                    val contactSuffix = normalizedContact.takeLast(9)

                    if (inputSuffix == contactSuffix) {
                        Log.i(TAG, "lookupContactName: Found '$contactName' for number '$phoneNumber'")
                        return contactName
                    }
                }
            }

            Log.d(TAG, "lookupContactName: No contact found for '$phoneNumber'")

        } catch (e: Exception) {
            Log.e(TAG, "lookupContactName: Error searching contacts: ${e.message}", e)
        }

        return null
    }
}
