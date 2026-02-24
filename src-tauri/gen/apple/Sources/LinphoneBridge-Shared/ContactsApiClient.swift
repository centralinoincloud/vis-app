import Foundation

/// API client for searching contacts from VIS backend
/// Equivalent to Android's ContactsApiClient.kt
class ContactsApiClient {

    // MARK: - Singleton

    static let shared = ContactsApiClient()

    // MARK: - Constants

    private let apiBaseUrl = "https://api.centralinoincloud.it"
    private let timeoutSeconds: TimeInterval = 10
    private let cacheDurationSeconds: TimeInterval = 60 // 1 minute cache

    // MARK: - Data Types

    struct ContactResult {
        let name: String
        let number: String
        let avatarUrl: String?
        let source: String  // "api", "device", "line", "department", "speeddial"
        let numberType: String  // "Interno", "Cellulare", "Telefono", "Linea", "Reparto", etc.

        init(name: String, number: String, avatarUrl: String? = nil, source: String = "api", numberType: String = "") {
            self.name = name
            self.number = number
            self.avatarUrl = avatarUrl
            self.source = source
            self.numberType = numberType
        }
    }

    // MARK: - Cache

    private var cachedContacts: [ContactResult]?
    private var lastFetchTime: Date?

    // MARK: - Initialization

    private init() {
        NSLog("[ContactsApiClient] Initialized")
    }

    // MARK: - Public Methods

    /// Search contacts by query string
    /// Results are delivered via callback on main thread
    /// Respects search settings from KeychainManager
    func searchContacts(query: String, completion: @escaping ([ContactResult]) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async { completion([]) }
                return
            }

            var allResults = [ContactResult]()

            // Get search settings from KeychainManager
            let searchContacts = KeychainManager.shared.getSearchContacts()
            let searchUsers = KeychainManager.shared.getSearchUsers()
            let searchLines = KeychainManager.shared.getSearchLines()
            let searchDepartments = KeychainManager.shared.getSearchDepartments()
            let searchSpeedDials = KeychainManager.shared.getSearchSpeedDials()
            let searchDevice = KeychainManager.shared.getSearchDevice()

            NSLog("[ContactsApiClient] Search settings: contacts=\(searchContacts), users=\(searchUsers), lines=\(searchLines), departments=\(searchDepartments), speedDials=\(searchSpeedDials), device=\(searchDevice)")

            let queryLower = query.lowercased()

            // Search API contacts (respects searchContacts and searchUsers)
            if searchContacts || searchUsers {
                let apiContacts = self.getOrFetchContacts(includeContacts: searchContacts, includeUsers: searchUsers)
                let apiResults = apiContacts.filter { contact in
                    contact.name.lowercased().contains(queryLower) ||
                    contact.number.lowercased().contains(queryLower)
                }
                allResults.append(contentsOf: apiResults)
                NSLog("[ContactsApiClient] Found \(apiResults.count) API contacts matching '\(query)'")
            }

            // Search lines (if enabled)
            if searchLines {
                let lines = self.fetchLines()
                let lineResults = lines.filter {
                    $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                }
                allResults.append(contentsOf: lineResults)
                NSLog("[ContactsApiClient] Found \(lineResults.count) lines matching '\(query)'")
            }

            // Search departments (if enabled)
            if searchDepartments {
                let departments = self.fetchDepartments()
                let deptResults = departments.filter {
                    $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                }
                allResults.append(contentsOf: deptResults)
                NSLog("[ContactsApiClient] Found \(deptResults.count) departments matching '\(query)'")
            }

            // Search speed dials (if enabled)
            if searchSpeedDials {
                let speedDials = self.fetchSpeedDials()
                let speedDialResults = speedDials.filter {
                    $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                }
                allResults.append(contentsOf: speedDialResults)
                NSLog("[ContactsApiClient] Found \(speedDialResults.count) speed dials matching '\(query)'")
            }

            // Search device contacts (if enabled)
            if searchDevice {
                let deviceContacts = DeviceContactsHelper.shared.searchContacts(query: query, limit: 50)
                let deviceResults = deviceContacts.map { contact in
                    ContactResult(
                        name: contact.name,
                        number: contact.number,
                        avatarUrl: contact.photoUri,
                        source: "device",
                        numberType: contact.numberType
                    )
                }
                allResults.append(contentsOf: deviceResults)
                NSLog("[ContactsApiClient] Found \(deviceResults.count) device contacts matching '\(query)'")
            } else {
                NSLog("[ContactsApiClient] Device contacts search disabled by settings")
            }

            // Remove duplicates by name+number and sort
            var seen = Set<String>()
            let uniqueResults = allResults.filter { contact in
                let key = "\(contact.name)|\(contact.number)"
                if seen.contains(key) {
                    return false
                }
                seen.insert(key)
                return true
            }

            let sortedResults = uniqueResults
                .sorted { $0.name.lowercased() < $1.name.lowercased() }
                .prefix(100)

            NSLog("[ContactsApiClient] Total: \(sortedResults.count) contacts matching '\(query)'")
            DispatchQueue.main.async { completion(Array(sortedResults)) }
        }
    }

    /// Search contacts with a specific filter
    /// - Parameters:
    ///   - query: Search query (can be empty for "users" and "internals" filters)
    ///   - filter: Filter type: "all", "mobile", "directory", "internals", "users"
    ///   - completion: Results callback on main thread
    func searchContactsWithFilter(query: String, filter: String, completion: @escaping ([ContactResult]) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async { completion([]) }
                return
            }

            var allResults = [ContactResult]()
            let queryLower = query.lowercased()

            switch filter {
            case "mobile":
                // Device contacts only
                let deviceContacts = DeviceContactsHelper.shared.searchContacts(query: query, limit: 100)
                allResults = deviceContacts.map { contact in
                    ContactResult(
                        name: contact.name,
                        number: contact.number,
                        avatarUrl: contact.photoUri,
                        source: "device",
                        numberType: contact.numberType
                    )
                }
                NSLog("[ContactsApiClient] Filter 'mobile': found \(allResults.count) device contacts")

            case "directory":
                // API contacts (Rubrica VIS) only
                let contacts = self.fetchContacts()
                if query.isEmpty {
                    allResults = contacts
                } else {
                    allResults = contacts.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    }
                }
                NSLog("[ContactsApiClient] Filter 'directory': found \(allResults.count) contacts")

            case "internals":
                // Lines + Departments (no search required, show all) - legacy, kept for compatibility
                var internals = [ContactResult]()
                internals.append(contentsOf: self.fetchLines())
                internals.append(contentsOf: self.fetchDepartments())
                if query.isEmpty {
                    allResults = internals
                } else {
                    allResults = internals.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    }
                }
                NSLog("[ContactsApiClient] Filter 'internals': found \(allResults.count) lines+departments")

            case "lines":
                // Lines only (no search required, show all)
                let lines = self.fetchLines()
                if query.isEmpty {
                    allResults = lines
                } else {
                    allResults = lines.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    }
                }
                NSLog("[ContactsApiClient] Filter 'lines': found \(allResults.count) lines")

            case "departments":
                // Departments only (no search required, show all)
                let departments = self.fetchDepartments()
                if query.isEmpty {
                    allResults = departments
                } else {
                    allResults = departments.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    }
                }
                NSLog("[ContactsApiClient] Filter 'departments': found \(allResults.count) departments")

            case "users":
                // Users only (no search required, show all)
                let users = self.fetchUsers()
                if query.isEmpty {
                    allResults = users
                } else {
                    allResults = users.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    }
                }
                NSLog("[ContactsApiClient] Filter 'users': found \(allResults.count) users")

            default: // "all"
                // Use existing searchContacts method
                self.searchContacts(query: query) { results in
                    completion(results)
                }
                return
            }

            // Sort and return
            let sortedResults = allResults
                .sorted { $0.name.lowercased() < $1.name.lowercased() }
                .prefix(200)

            DispatchQueue.main.async { completion(Array(sortedResults)) }
        }
    }

    /// Get all users (no search, returns full list)
    func getAllUsers(completion: @escaping ([ContactResult]) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async { completion([]) }
                return
            }

            let users = self.fetchUsers()
            let sorted = users.sorted { $0.name.lowercased() < $1.name.lowercased() }
            NSLog("[ContactsApiClient] getAllUsers: \(sorted.count) users")
            DispatchQueue.main.async { completion(sorted) }
        }
    }

    /// Get all internals (lines + departments, no search)
    func getAllInternals(completion: @escaping ([ContactResult]) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async { completion([]) }
                return
            }

            var internals = [ContactResult]()
            internals.append(contentsOf: self.fetchLines())
            internals.append(contentsOf: self.fetchDepartments())
            let sorted = internals.sorted { $0.name.lowercased() < $1.name.lowercased() }
            NSLog("[ContactsApiClient] getAllInternals: \(sorted.count) lines+departments")
            DispatchQueue.main.async { completion(sorted) }
        }
    }

    /// Check if API client is ready (has valid token)
    func isReady() -> Bool {
        let token = KeychainManager.shared.getJwtToken()
        return !token.isEmpty
    }

    /// Clear cache (call when user logs out)
    func clearCache() {
        cachedContacts = nil
        lastFetchTime = nil
        NSLog("[ContactsApiClient] Cache cleared")
    }

    // MARK: - Private Methods

    /// Get cached contacts or fetch from API
    /// - Parameters:
    ///   - includeContacts: Whether to include external contacts (Rubrica VIS)
    ///   - includeUsers: Whether to include internal users (Utenti)
    private func getOrFetchContacts(includeContacts: Bool = true, includeUsers: Bool = true) -> [ContactResult] {
        let now = Date()

        // Only use cache if both sources are enabled (to avoid filtering complexity)
        if includeContacts && includeUsers,
           let cached = cachedContacts,
           let lastFetch = lastFetchTime,
           now.timeIntervalSince(lastFetch) < cacheDurationSeconds {
            NSLog("[ContactsApiClient] Using cached contacts (\(cached.count) items)")
            return cached
        }

        // Fetch fresh data
        NSLog("[ContactsApiClient] Fetching contacts from API...")
        var contacts = [ContactResult]()

        // Fetch users (internal) - if enabled
        if includeUsers {
            let users = fetchUsers()
            contacts.append(contentsOf: users)
            NSLog("[ContactsApiClient] Fetched \(users.count) users")
        } else {
            NSLog("[ContactsApiClient] Skipping users (disabled by settings)")
        }

        // Fetch contacts (external) - if enabled
        if includeContacts {
            let externalContacts = fetchContacts()
            contacts.append(contentsOf: externalContacts)
            NSLog("[ContactsApiClient] Fetched \(externalContacts.count) contacts")
        } else {
            NSLog("[ContactsApiClient] Skipping contacts (disabled by settings)")
        }

        // Sort by name
        let sorted = contacts.sorted { $0.name.lowercased() < $1.name.lowercased() }

        // Update cache only when both sources are enabled
        if includeContacts && includeUsers {
            cachedContacts = sorted
            lastFetchTime = now
        }

        NSLog("[ContactsApiClient] Total contacts: \(sorted.count)")
        return sorted
    }

    /// Helper to get clean string (returns empty for "null")
    private func getCleanString(_ dict: [String: Any], key: String) -> String {
        if let value = dict[key] as? String, value != "null" {
            return value
        }
        return ""
    }

    /// Fetch users from API
    private func fetchUsers() -> [ContactResult] {
        var results = [ContactResult]()

        guard let json = apiGet(endpoint: "users/all") else { return results }

        do {
            guard let users = try JSONSerialization.jsonObject(with: json, options: []) as? [[String: Any]] else {
                return results
            }

            for user in users {
                let firstName = getCleanString(user, key: "firstName")
                let lastName = getCleanString(user, key: "lastName")
                let name = "\(firstName) \(lastName)".trimmingCharacters(in: .whitespaces)

                let imageUrl = getCleanString(user, key: "imageUrl")
                let avatarUrl = imageUrl.isEmpty ? nil : imageUrl

                // Main line number
                if let mainLineNumber = user["mainLineNumber"] as? Int, mainLineNumber > 0 {
                    results.append(ContactResult(
                        name: name,
                        number: String(mainLineNumber),
                        avatarUrl: avatarUrl,
                        source: "api",
                        numberType: "Interno"
                    ))
                }

                // Mobile phone
                let mobilePhone = getCleanString(user, key: "mobilePhone")
                if !mobilePhone.isEmpty {
                    results.append(ContactResult(
                        name: name,
                        number: mobilePhone,
                        avatarUrl: avatarUrl,
                        source: "api",
                        numberType: "Cellulare"
                    ))
                }
            }

        } catch {
            NSLog("[ContactsApiClient] Failed to parse users: \(error)")
        }

        return results
    }

    /// Fetch contacts from API
    private func fetchContacts() -> [ContactResult] {
        var results = [ContactResult]()

        guard let json = apiGet(endpoint: "contact/all") else { return results }

        do {
            guard let response = try JSONSerialization.jsonObject(with: json, options: []) as? [String: Any],
                  let contacts = response["element"] as? [[String: Any]] else {
                return results
            }

            for contact in contacts {
                let name = getCleanString(contact, key: "name")
                let displayName = name.isEmpty ? "Unknown" : name

                // Phone
                let phone = getCleanString(contact, key: "phone")
                if !phone.isEmpty {
                    results.append(ContactResult(
                        name: displayName,
                        number: phone,
                        avatarUrl: nil,
                        source: "api",
                        numberType: "Telefono"
                    ))
                }

                // Phone2
                let phone2 = getCleanString(contact, key: "phone2")
                if !phone2.isEmpty {
                    results.append(ContactResult(
                        name: displayName,
                        number: phone2,
                        avatarUrl: nil,
                        source: "api",
                        numberType: "Telefono 2"
                    ))
                }

                // Mobile
                let mobile = getCleanString(contact, key: "mobile")
                if !mobile.isEmpty {
                    results.append(ContactResult(
                        name: displayName,
                        number: mobile,
                        avatarUrl: nil,
                        source: "api",
                        numberType: "Cellulare"
                    ))
                }
            }

        } catch {
            NSLog("[ContactsApiClient] Failed to parse contacts: \(error)")
        }

        return results
    }

    /// Fetch lines from API
    /// Returns all lines that are not assigned to users
    private func fetchLines() -> [ContactResult] {
        var results = [ContactResult]()

        guard let json = apiGet(endpoint: "line/all") else { return results }

        do {
            guard let lines = try JSONSerialization.jsonObject(with: json, options: []) as? [[String: Any]] else {
                return results
            }

            for line in lines {
                let name = getCleanString(line, key: "name")
                let displayName = name.isEmpty ? "Linea" : name

                if let number = line["number"] as? Int, number > 0 {
                    results.append(ContactResult(
                        name: displayName,
                        number: String(number),
                        avatarUrl: nil,
                        source: "line",
                        numberType: "Linea"
                    ))
                }
            }

        } catch {
            NSLog("[ContactsApiClient] Failed to parse lines: \(error)")
        }

        return results
    }

    /// Fetch departments from API
    /// Only returns departments with answeringGroup=true and a valid answeringNumber
    private func fetchDepartments() -> [ContactResult] {
        var results = [ContactResult]()

        guard let json = apiGet(endpoint: "department/all") else { return results }

        do {
            guard let departments = try JSONSerialization.jsonObject(with: json, options: []) as? [[String: Any]] else {
                return results
            }

            for department in departments {
                let answeringGroup = department["answeringGroup"] as? Bool ?? false
                let answeringNumber = getCleanString(department, key: "answeringNumber")

                // Only include departments with answering group enabled and a number
                if answeringGroup && !answeringNumber.isEmpty {
                    let name = getCleanString(department, key: "name")
                    let displayName = name.isEmpty ? "Reparto" : name

                    results.append(ContactResult(
                        name: displayName,
                        number: answeringNumber,
                        avatarUrl: nil,
                        source: "department",
                        numberType: "Reparto"
                    ))
                }
            }

        } catch {
            NSLog("[ContactsApiClient] Failed to parse departments: \(error)")
        }

        return results
    }

    /// Fetch speed dials from API
    private func fetchSpeedDials() -> [ContactResult] {
        var results = [ContactResult]()

        guard let json = apiGet(endpoint: "speeddial/all") else { return results }

        do {
            guard let speedDials = try JSONSerialization.jsonObject(with: json, options: []) as? [[String: Any]] else {
                return results
            }

            for speedDial in speedDials {
                let position = speedDial["position"] as? Int ?? 0
                let number = getCleanString(speedDial, key: "number")
                let name = getCleanString(speedDial, key: "name")
                let displayName = name.isEmpty ? "Selezione rapida" : name

                if !number.isEmpty {
                    results.append(ContactResult(
                        name: "*\(position) - \(displayName)",
                        number: number,
                        avatarUrl: nil,
                        source: "speeddial",
                        numberType: "Selezione rapida"
                    ))
                }
            }

        } catch {
            NSLog("[ContactsApiClient] Failed to parse speed dials: \(error)")
        }

        return results
    }

    /// Make authenticated GET request to API
    private func apiGet(endpoint: String) -> Data? {
        let token = KeychainManager.shared.getJwtToken()
        if token.isEmpty {
            NSLog("[ContactsApiClient] No JWT token available")
            return nil
        }

        guard let url = URL(string: "\(apiBaseUrl)/\(endpoint)") else {
            NSLog("[ContactsApiClient] Invalid URL: \(apiBaseUrl)/\(endpoint)")
            return nil
        }

        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = timeoutSeconds

        let semaphore = DispatchSemaphore(value: 0)
        var responseData: Data?
        var responseError: Error?

        let task = URLSession.shared.dataTask(with: request) { data, response, error in
            if let error = error {
                responseError = error
            } else if let httpResponse = response as? HTTPURLResponse {
                if httpResponse.statusCode == 200 {
                    responseData = data
                } else {
                    NSLog("[ContactsApiClient] API error: \(httpResponse.statusCode) for \(endpoint)")
                }
            }
            semaphore.signal()
        }
        task.resume()

        _ = semaphore.wait(timeout: .now() + timeoutSeconds)

        if let error = responseError {
            NSLog("[ContactsApiClient] API request failed: \(error)")
        }

        return responseData
    }
}
