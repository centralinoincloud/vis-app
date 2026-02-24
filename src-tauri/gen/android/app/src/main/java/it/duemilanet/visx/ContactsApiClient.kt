package it.duemilanet.visx

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * CALL_TRANSFER: Native API client for contact search
 *
 * Calls the VIS API directly from native code, using JWT token from SecureStorage.
 * This eliminates dependency on WebView for contact search during call transfer.
 *
 * API Endpoints:
 * - GET /users/all - Returns list of internal users (colleagues)
 * - GET /contact/all - Returns list of external contacts
 *
 * */
class ContactsApiClient(private val context: Context) {

    companion object {
        private const val TAG = "ContactsApiClient"
        private const val API_BASE_URL = "https://api.centralinoincloud.it"
        private const val TIMEOUT_MS = 10000
    }

    private val executor = Executors.newSingleThreadExecutor()
    private var secureStorage: SecureStorageManager? = null

    // Cached contacts list
    private var cachedContacts: List<ContactResult>? = null
    private var lastFetchTime: Long = 0
    private val CACHE_DURATION_MS = 60000L // 1 minute cache

    data class ContactResult(
        val name: String,
        val number: String,
        val avatarUrl: String?,
        val source: String = "api",  // "api" for server contacts, "device" for phone contacts
        val numberType: String = ""  // "Mobile", "Home", "Work", "Main", etc.
    )

    init {
        try {
            secureStorage = SecureStorageManager(context)
            Log.i(TAG, " ContactsApiClient initialized")
        } catch (e: Exception) {
            Log.e(TAG, " Failed to initialize SecureStorage: ${e.message}", e)
        }
    }

    /**
     * Search contacts by query string (uses saved source filter)
     * Results are delivered via callback on main thread
     */
    fun searchContacts(query: String, callback: (List<ContactResult>) -> Unit) {
        val sourceFilter = secureStorage?.getSearchSource() ?: "all"
        searchContactsWithSource(query, sourceFilter, callback)
    }

    /**
     * Search contacts by query string with specific source filter
     * @param source: "all", "device", "contacts", "users", "extensions", "lines", "departments"
     * Results are delivered via callback on main thread
     */
    fun searchContactsWithSource(query: String, source: String, callback: (List<ContactResult>) -> Unit) {
        executor.execute {
            try {
                val allResults = mutableListOf<ContactResult>()
                val queryLower = query.lowercase()

                Log.i(TAG, " Searching with source filter: $source, query: '$query'")

                when (source) {
                    "device" -> {
                        // Only device contacts
                        try {
                            val deviceContacts = DeviceContactsHelper.searchContacts(context, query, 100)
                            val deviceResults = deviceContacts.map { contact ->
                                ContactResult(
                                    name = contact.name,
                                    number = contact.number,
                                    avatarUrl = contact.photoUri,
                                    source = "device",
                                    numberType = contact.numberType
                                )
                            }
                            allResults.addAll(deviceResults)
                            Log.i(TAG, " Found ${deviceResults.size} device contacts matching '$query'")
                        } catch (e: Exception) {
                            Log.w(TAG, " Device contacts search failed: ${e.message}")
                        }
                    }
                    "contacts" -> {
                        // Only VIS contacts (Rubrica)
                        val contacts = fetchContacts()
                        val filtered = contacts.filter { it.name.lowercase().contains(queryLower) || it.number.contains(queryLower) }
                        allResults.addAll(filtered)
                        Log.i(TAG, " Found ${filtered.size} VIS contacts matching '$query'")
                    }
                    "lines" -> {
                        // Interni - solo linee del centralino (show all if query is empty)
                        val lines = fetchLines()
                        val filtered = if (query.isEmpty()) {
                            lines
                        } else {
                            lines.filter { it.name.lowercase().contains(queryLower) || it.number.contains(queryLower) }
                        }
                        allResults.addAll(filtered)
                        Log.i(TAG, " Found ${filtered.size} lines matching '$query'")
                    }
                    "departments" -> {
                        // Reparti - solo reparti (show all if query is empty)
                        val departments = fetchDepartments()
                        val filtered = if (query.isEmpty()) {
                            departments
                        } else {
                            departments.filter { it.name.lowercase().contains(queryLower) || it.number.contains(queryLower) }
                        }
                        allResults.addAll(filtered)
                        Log.i(TAG, " Found ${filtered.size} departments matching '$query'")
                    }
                    "users" -> {
                        // Utenti - persone/colleghi (show all if query is empty)
                        val users = fetchUsers()
                        val filtered = if (query.isEmpty()) {
                            users
                        } else {
                            users.filter { it.name.lowercase().contains(queryLower) || it.number.contains(queryLower) }
                        }
                        allResults.addAll(filtered)
                        Log.i(TAG, " Found ${filtered.size} users matching '$query'")
                    }
                    else -> {
                        // "all" - search all sources respecting settings
                        val searchContacts = secureStorage?.getSearchContacts() ?: true
                        val searchUsers = secureStorage?.getSearchUsers() ?: true
                        val searchLines = secureStorage?.getSearchLines() ?: true
                        val searchDepartments = secureStorage?.getSearchDepartments() ?: true
                        val searchSpeedDials = secureStorage?.getSearchSpeedDials() ?: true
                        val searchDevice = secureStorage?.getSearchDevice() ?: true

                        // Search API contacts
                        if (searchContacts || searchUsers) {
                            val apiContacts = getOrFetchContacts(searchContacts, searchUsers)
                            if (apiContacts.isNotEmpty()) {
                                val apiResults = apiContacts.filter { contact ->
                                    contact.name.lowercase().contains(queryLower) ||
                                    contact.number.lowercase().contains(queryLower)
                                }
                                allResults.addAll(apiResults)
                                Log.i(TAG, " Found ${apiResults.size} API contacts matching '$query'")
                            }
                        }

                        // Search lines
                        if (searchLines) {
                            val lines = fetchLines()
                            val lineResults = lines.filter { it.name.lowercase().contains(queryLower) || it.number.contains(queryLower) }
                            allResults.addAll(lineResults)
                            Log.i(TAG, " Found ${lineResults.size} lines matching '$query'")
                        }

                        // Search departments
                        if (searchDepartments) {
                            val departments = fetchDepartments()
                            val deptResults = departments.filter { it.name.lowercase().contains(queryLower) || it.number.contains(queryLower) }
                            allResults.addAll(deptResults)
                            Log.i(TAG, " Found ${deptResults.size} departments matching '$query'")
                        }

                        // Search speed dials
                        if (searchSpeedDials) {
                            val speedDials = fetchSpeedDials()
                            val speedDialResults = speedDials.filter { it.name.lowercase().contains(queryLower) || it.number.contains(queryLower) }
                            allResults.addAll(speedDialResults)
                            Log.i(TAG, " Found ${speedDialResults.size} speed dials matching '$query'")
                        }

                        // Search device contacts
                        if (searchDevice) {
                            try {
                                val deviceContacts = DeviceContactsHelper.searchContacts(context, query, 50)
                                val deviceResults = deviceContacts.map { contact ->
                                    ContactResult(
                                        name = contact.name,
                                        number = contact.number,
                                        avatarUrl = contact.photoUri,
                                        source = "device",
                                        numberType = contact.numberType
                                    )
                                }
                                allResults.addAll(deviceResults)
                                Log.i(TAG, " Found ${deviceResults.size} device contacts matching '$query'")
                            } catch (e: Exception) {
                                Log.w(TAG, " Device contacts search failed: ${e.message}")
                            }
                        }
                    }
                }

                // Sort by name and limit results
                val sortedResults = allResults
                    .distinctBy { "${it.name}|${it.number}" }
                    .sortedBy { it.name }
                    .take(100)

                Log.i(TAG, " Total: ${sortedResults.size} contacts matching '$query' (source: $source)")
                callback(sortedResults)

            } catch (e: Exception) {
                Log.e(TAG, " Search failed: ${e.message}", e)
                callback(emptyList())
            }
        }
    }

    /**
     * Check if API client is ready (has valid token)
     */
    fun isReady(): Boolean {
        val token = secureStorage?.getJwtToken()
        return !token.isNullOrEmpty()
    }

    /**
     * Get cached contacts or fetch from API
     * @param includeContacts Whether to include external contacts (Rubrica VIS)
     * @param includeUsers Whether to include internal users (Utenti)
     */
    private fun getOrFetchContacts(includeContacts: Boolean = true, includeUsers: Boolean = true): List<ContactResult> {
        val now = System.currentTimeMillis()

        // Only use cache if both sources are enabled (to avoid filtering complexity)
        if (includeContacts && includeUsers && cachedContacts != null && (now - lastFetchTime) < CACHE_DURATION_MS) {
            Log.i(TAG, " Using cached contacts (${cachedContacts!!.size} items)")
            return cachedContacts!!
        }

        // Fetch fresh data
        Log.i(TAG, " Fetching contacts from API...")
        val contacts = mutableListOf<ContactResult>()

        // Fetch users (internal) - if enabled
        if (includeUsers) {
            val users = fetchUsers()
            contacts.addAll(users)
            Log.i(TAG, " Fetched ${users.size} users")
        } else {
            Log.i(TAG, " Skipping users (disabled by settings)")
        }

        // Fetch contacts (external) - if enabled
        if (includeContacts) {
            val externalContacts = fetchContacts()
            contacts.addAll(externalContacts)
            Log.i(TAG, " Fetched ${externalContacts.size} contacts")
        } else {
            Log.i(TAG, " Skipping contacts (disabled by settings)")
        }

        // Sort by name
        val sorted = contacts.sortedBy { it.name }

        // Update cache only when both sources are enabled
        if (includeContacts && includeUsers) {
            cachedContacts = sorted
            lastFetchTime = now
        }

        Log.i(TAG, " Total contacts: ${sorted.size}")
        return sorted
    }

    /**
     * Helper to check if a string is valid (not null, empty, or literal "null")
     */
    private fun isValidString(value: String?): Boolean {
        return !value.isNullOrEmpty() && value != "null"
    }

    /**
     * Helper to get clean string from JSON (returns empty string for null values)
     */
    private fun getCleanString(obj: JSONObject, key: String): String {
        val value = obj.optString(key, "")
        return if (value == "null") "" else value
    }

    /**
     * Fetch users from API
     */
    private fun fetchUsers(): List<ContactResult> {
        val results = mutableListOf<ContactResult>()

        try {
            val json = apiGet("users/all")
            if (json == null) return results

            val users = JSONArray(json)

            for (i in 0 until users.length()) {
                val user = users.getJSONObject(i)

                val firstName = getCleanString(user, "firstName")
                val lastName = getCleanString(user, "lastName")
                val name = "$firstName $lastName".trim()
                val imageUrl = getCleanString(user, "imageUrl").ifEmpty { null }

                // Main line number
                val mainLineNumber = user.optInt("mainLineNumber", 0)
                if (mainLineNumber > 0) {
                    results.add(ContactResult(
                        name = name,
                        number = mainLineNumber.toString(),
                        avatarUrl = imageUrl,
                        numberType = "Interno"
                    ))
                }

                // Mobile phone
                val mobilePhone = getCleanString(user, "mobilePhone")
                if (mobilePhone.isNotEmpty()) {
                    results.add(ContactResult(
                        name = name,
                        number = mobilePhone,
                        avatarUrl = imageUrl,
                        numberType = "Cellulare"
                    ))
                }
            }

        } catch (e: Exception) {
            Log.e(TAG, " Failed to fetch users: ${e.message}", e)
        }

        return results
    }

    /**
     * Fetch contacts from API
     */
    private fun fetchContacts(): List<ContactResult> {
        val results = mutableListOf<ContactResult>()

        try {
            val json = apiGet("contact/all")
            if (json == null) return results

            val response = JSONObject(json)
            val contacts = response.optJSONArray("element") ?: return results

            for (i in 0 until contacts.length()) {
                val contact = contacts.getJSONObject(i)
                val name = getCleanString(contact, "name").ifEmpty { "Unknown" }

                // Phone
                val phone = getCleanString(contact, "phone")
                if (phone.isNotEmpty()) {
                    results.add(ContactResult(name = name, number = phone, avatarUrl = null, numberType = "Telefono"))
                }

                // Phone2
                val phone2 = getCleanString(contact, "phone2")
                if (phone2.isNotEmpty()) {
                    results.add(ContactResult(name = name, number = phone2, avatarUrl = null, numberType = "Telefono 2"))
                }

                // Mobile
                val mobile = getCleanString(contact, "mobile")
                if (mobile.isNotEmpty()) {
                    results.add(ContactResult(name = name, number = mobile, avatarUrl = null, numberType = "Cellulare"))
                }
            }

        } catch (e: Exception) {
            Log.e(TAG, " Failed to fetch contacts: ${e.message}", e)
        }

        return results
    }

    /**
     * Fetch lines from API
     * Returns all lines that are not assigned to users
     */
    private fun fetchLines(): List<ContactResult> {
        val results = mutableListOf<ContactResult>()

        try {
            val json = apiGet("line/all")
            if (json == null) return results

            val lines = org.json.JSONArray(json)

            for (i in 0 until lines.length()) {
                val line = lines.getJSONObject(i)
                val name = getCleanString(line, "name").ifEmpty { "Linea" }
                val number = line.optInt("number", 0)

                if (number > 0) {
                    results.add(ContactResult(
                        name = name,
                        number = number.toString(),
                        avatarUrl = null,
                        source = "line",
                        numberType = "Linea"
                    ))
                }
            }

        } catch (e: Exception) {
            Log.e(TAG, " Failed to fetch lines: ${e.message}", e)
        }

        return results
    }

    /**
     * Fetch departments from API
     * Only returns departments with answeringGroup=true and a valid answeringNumber
     */
    private fun fetchDepartments(): List<ContactResult> {
        val results = mutableListOf<ContactResult>()

        try {
            val json = apiGet("department/all")
            if (json == null) return results

            val departments = org.json.JSONArray(json)

            for (i in 0 until departments.length()) {
                val department = departments.getJSONObject(i)
                val answeringGroup = department.optBoolean("answeringGroup", false)
                val answeringNumber = getCleanString(department, "answeringNumber")

                // Only include departments with answering group enabled and a number
                if (answeringGroup && answeringNumber.isNotEmpty()) {
                    val name = getCleanString(department, "name").ifEmpty { "Reparto" }
                    results.add(ContactResult(
                        name = name,
                        number = answeringNumber,
                        avatarUrl = null,
                        source = "department",
                        numberType = "Reparto"
                    ))
                }
            }

        } catch (e: Exception) {
            Log.e(TAG, " Failed to fetch departments: ${e.message}", e)
        }

        return results
    }

    /**
     * Fetch speed dials from API
     */
    private fun fetchSpeedDials(): List<ContactResult> {
        val results = mutableListOf<ContactResult>()

        try {
            val json = apiGet("speeddial/all")
            if (json == null) return results

            val speedDials = org.json.JSONArray(json)

            for (i in 0 until speedDials.length()) {
                val speedDial = speedDials.getJSONObject(i)
                val position = speedDial.optInt("position", 0)
                val number = getCleanString(speedDial, "number")
                val name = getCleanString(speedDial, "name").ifEmpty { "Selezione rapida" }

                if (number.isNotEmpty()) {
                    results.add(ContactResult(
                        name = "*$position - $name",
                        number = number,
                        avatarUrl = null,
                        source = "speeddial",
                        numberType = "Selezione rapida"
                    ))
                }
            }

        } catch (e: Exception) {
            Log.e(TAG, " Failed to fetch speed dials: ${e.message}", e)
        }

        return results
    }

    /**
     * Make authenticated GET request to API
     */
    private fun apiGet(endpoint: String): String? {
        val token = secureStorage?.getJwtToken()
        if (token.isNullOrEmpty()) {
            Log.e(TAG, " No JWT token available")
            return null
        }

        var connection: HttpURLConnection? = null

        try {
            val url = URL("$API_BASE_URL/$endpoint")
            connection = url.openConnection() as HttpURLConnection

            connection.requestMethod = "GET"
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("Content-Type", "application/json")
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS

            val responseCode = connection.responseCode

            if (responseCode == HttpURLConnection.HTTP_OK) {
                val reader = BufferedReader(InputStreamReader(connection.inputStream))
                val response = reader.readText()
                reader.close()
                return response
            } else {
                Log.e(TAG, " API error: $responseCode for $endpoint")
                return null
            }

        } catch (e: Exception) {
            Log.e(TAG, " API request failed: ${e.message}", e)
            return null
        } finally {
            connection?.disconnect()
        }
    }

    /**
     * Clear cache (call when user logs out)
     */
    fun clearCache() {
        cachedContacts = null
        lastFetchTime = 0
        Log.i(TAG, " Cache cleared")
    }
}
