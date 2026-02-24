import Intents
import Contacts
import Security

// MARK: - Contact Search Helper

/// Contact search helper for Siri Intent Extension
/// Searches in all directories: API (users, contacts, lines, departments, speed dials) and device contacts
/// Respects user's search settings from shared Keychain
private class SiriContactsHelper {

    static let shared = SiriContactsHelper()

    struct ContactResult {
        let name: String
        let number: String
        let source: String
        let numberType: String
    }

    private let keychainService = "it.duemilanet.visx.securestorage"
    private let keychainAccessGroup = "4NW9EYV9FX.it.duemilanet.visx"
    private let apiBaseUrl = "https://api.centralinoincloud.it"
    private let timeoutSeconds: TimeInterval = 10

    private init() {}

    func searchContacts(query: String, completion: @escaping ([ContactResult]) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async { completion([]) }
                return
            }

            var allResults = [ContactResult]()
            let queryLower = query.lowercased()

            // Get search settings from shared Keychain
            let searchContacts = self.getKeychainBool(key: "search_contacts", defaultValue: true)
            let searchUsers = self.getKeychainBool(key: "search_users", defaultValue: true)
            let searchLines = self.getKeychainBool(key: "search_lines", defaultValue: true)
            let searchDepartments = self.getKeychainBool(key: "search_departments", defaultValue: true)
            let searchSpeedDials = self.getKeychainBool(key: "search_speed_dials", defaultValue: true)
            let searchDevice = self.getKeychainBool(key: "search_device", defaultValue: true)

            NSLog("[SiriContactsHelper] Search settings: contacts=\(searchContacts), users=\(searchUsers), lines=\(searchLines), depts=\(searchDepartments), speedDials=\(searchSpeedDials), device=\(searchDevice)")

            let jwtToken = self.getKeychainString(key: "jwt_token")

            if !jwtToken.isEmpty {
                if searchContacts {
                    let contacts = self.fetchContacts(token: jwtToken)
                    allResults.append(contentsOf: contacts.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    })
                }
                if searchUsers {
                    let users = self.fetchUsers(token: jwtToken)
                    allResults.append(contentsOf: users.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    })
                }
                if searchLines {
                    let lines = self.fetchLines(token: jwtToken)
                    allResults.append(contentsOf: lines.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    })
                }
                if searchDepartments {
                    let depts = self.fetchDepartments(token: jwtToken)
                    allResults.append(contentsOf: depts.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    })
                }
                if searchSpeedDials {
                    let speedDials = self.fetchSpeedDials(token: jwtToken)
                    allResults.append(contentsOf: speedDials.filter {
                        $0.name.lowercased().contains(queryLower) || $0.number.contains(queryLower)
                    })
                }
            } else {
                NSLog("[SiriContactsHelper] No JWT token, skipping API searches")
            }

            if searchDevice {
                allResults.append(contentsOf: self.searchDeviceContacts(query: query))
            }

            // Remove duplicates and sort
            var seen = Set<String>()
            let unique = allResults.filter { c in
                let key = "\(c.name)|\(c.number)"
                if seen.contains(key) { return false }
                seen.insert(key)
                return true
            }

            let sorted = Array(unique.sorted { $0.name.lowercased() < $1.name.lowercased() }.prefix(50))
            NSLog("[SiriContactsHelper] Found \(sorted.count) contacts for '\(query)'")
            DispatchQueue.main.async { completion(sorted) }
        }
    }

    // MARK: - Keychain

    private func getKeychainString(key: String) -> String {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: key,
            kSecAttrAccessGroup as String: keychainAccessGroup,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        if SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
           let data = result as? Data, let str = String(data: data, encoding: .utf8) {
            return str
        }
        return ""
    }

    private func getKeychainBool(key: String, defaultValue: Bool) -> Bool {
        let val = getKeychainString(key: key)
        return val.isEmpty ? defaultValue : val == "true"
    }

    // MARK: - API

    private func apiGet(endpoint: String, token: String) -> Data? {
        guard let url = URL(string: "\(apiBaseUrl)/\(endpoint)") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = timeoutSeconds

        let sem = DispatchSemaphore(value: 0)
        var responseData: Data?
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            if let http = resp as? HTTPURLResponse, http.statusCode == 200 { responseData = data }
            sem.signal()
        }.resume()
        _ = sem.wait(timeout: .now() + timeoutSeconds)
        return responseData
    }

    private func fetchUsers(token: String) -> [ContactResult] {
        guard let data = apiGet(endpoint: "users/all", token: token),
              let users = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        var results = [ContactResult]()
        for user in users {
            let name = "\((user["firstName"] as? String) ?? "") \((user["lastName"] as? String) ?? "")".trimmingCharacters(in: .whitespaces)
            if name.isEmpty { continue }
            if let mainLine = user["mainLineNumber"] as? Int, mainLine > 0 {
                results.append(ContactResult(name: name, number: String(mainLine), source: "api", numberType: "Interno"))
            }
            if let mobile = user["mobilePhone"] as? String, !mobile.isEmpty, mobile != "null" {
                results.append(ContactResult(name: name, number: mobile, source: "api", numberType: "Cellulare"))
            }
        }
        return results
    }

    private func fetchContacts(token: String) -> [ContactResult] {
        guard let data = apiGet(endpoint: "contact/all", token: token),
              let resp = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let contacts = resp["element"] as? [[String: Any]] else { return [] }
        var results = [ContactResult]()
        for c in contacts {
            let name = (c["name"] as? String) ?? ""
            if name.isEmpty || name == "null" { continue }
            if let phone = c["phone"] as? String, !phone.isEmpty, phone != "null" {
                results.append(ContactResult(name: name, number: phone, source: "api", numberType: "Telefono"))
            }
            if let phone2 = c["phone2"] as? String, !phone2.isEmpty, phone2 != "null" {
                results.append(ContactResult(name: name, number: phone2, source: "api", numberType: "Telefono 2"))
            }
            if let mobile = c["mobile"] as? String, !mobile.isEmpty, mobile != "null" {
                results.append(ContactResult(name: name, number: mobile, source: "api", numberType: "Cellulare"))
            }
        }
        return results
    }

    private func fetchLines(token: String) -> [ContactResult] {
        guard let data = apiGet(endpoint: "lines/all", token: token),
              let lines = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return lines.compactMap { line in
            guard let num = line["lineNumber"] as? Int else { return nil }
            return ContactResult(name: (line["name"] as? String) ?? "Linea", number: String(num), source: "line", numberType: "Linea")
        }
    }

    private func fetchDepartments(token: String) -> [ContactResult] {
        guard let data = apiGet(endpoint: "department/all", token: token),
              let depts = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return depts.compactMap { dept in
            guard let num = dept["lineNumber"] as? Int else { return nil }
            return ContactResult(name: (dept["name"] as? String) ?? "Reparto", number: String(num), source: "department", numberType: "Reparto")
        }
    }

    private func fetchSpeedDials(token: String) -> [ContactResult] {
        guard let data = apiGet(endpoint: "speeddial/all", token: token),
              let sds = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return sds.compactMap { sd in
            guard let num = sd["phoneNumber"] as? String, !num.isEmpty else { return nil }
            let name = (sd["name"] as? String) ?? "Selezione rapida"
            let pos = (sd["position"] as? Int) ?? 0
            return ContactResult(name: "*\(pos) - \(name)", number: num, source: "speeddial", numberType: "Sel. rapida")
        }
    }

    // MARK: - Device Contacts

    private func searchDeviceContacts(query: String) -> [ContactResult] {
        let store = CNContactStore()
        let keys: [CNKeyDescriptor] = [
            CNContactGivenNameKey as CNKeyDescriptor,
            CNContactFamilyNameKey as CNKeyDescriptor,
            CNContactOrganizationNameKey as CNKeyDescriptor,
            CNContactPhoneNumbersKey as CNKeyDescriptor
        ]
        guard let contacts = try? store.unifiedContacts(matching: CNContact.predicateForContacts(matchingName: query), keysToFetch: keys) else { return [] }
        var results = [ContactResult]()
        let queryLower = query.lowercased()
        for contact in contacts {
            let personalName = "\(contact.givenName) \(contact.familyName)".trimmingCharacters(in: .whitespaces)
            let orgName = contact.organizationName.trimmingCharacters(in: .whitespaces)

            // Only include if personal name matches the query (not just organization name)
            let personalNameMatches = !personalName.isEmpty && personalName.lowercased().contains(queryLower)

            // Skip if this contact was found only via organization name match
            if !personalNameMatches && !orgName.isEmpty && orgName.lowercased().contains(queryLower) {
                NSLog("[SiriContactsHelper] Skipping device contact: org '\(orgName)' matched but personal name '\(personalName)' did not")
                continue
            }

            // Use personal name, fallback to org name only if personal is empty
            let name = personalName.isEmpty ? orgName : personalName
            if name.isEmpty { continue }

            for phone in contact.phoneNumbers {
                let label = CNLabeledValue<CNPhoneNumber>.localizedString(forLabel: phone.label ?? "")
                results.append(ContactResult(name: name, number: phone.value.stringValue, source: "device", numberType: label.isEmpty ? "Telefono" : label))
            }
        }
        return results
    }
}

// MARK: - Intent Handler

/// Handles Siri intents for making calls from the app
class IntentHandler: INExtension {

    override func handler(for intent: INIntent) -> Any {
        if intent is INStartCallIntent {
            return StartCallIntentHandler()
        }
        return self
    }
}

// MARK: - Start Call Intent Handler

/// Handler for INStartCallIntent (voice and video calls via Siri)
class StartCallIntentHandler: NSObject, INStartCallIntentHandling {

    func resolveContacts(for intent: INStartCallIntent, with completion: @escaping ([INStartCallContactResolutionResult]) -> Void) {
        guard let contacts = intent.contacts, !contacts.isEmpty, let contact = contacts.first else {
            NSLog("[SiriIntents] resolveContacts: no contacts provided")
            completion([.needsValue()])
            return
        }

        let displayName = contact.displayName
        NSLog("[SiriIntents] resolveContacts: displayName=\(displayName)")

        if let handle = contact.personHandle {
            NSLog("[SiriIntents] resolveContacts: handle.value=\(handle.value ?? "nil"), type=\(handle.type.rawValue)")
        } else {
            NSLog("[SiriIntents] resolveContacts: personHandle is nil")
        }

        // Case 1: Valid phone number in handle
        if let handle = contact.personHandle, let value = handle.value, !value.isEmpty {
            NSLog("[SiriIntents] resolveContacts: valid handle found")
            completion([.success(with: contact)])
            return
        }

        // Case 2: Search in all directories first
        if !displayName.isEmpty {
            NSLog("[SiriIntents] resolveContacts: searching directories for '\(displayName)'")

            SiriContactsHelper.shared.searchContacts(query: displayName) { results in
                if !results.isEmpty {
                    let exact = results.filter { $0.name.lowercased() == displayName.lowercased() }
                    let matches = exact.isEmpty ? results : exact

                    NSLog("[SiriIntents] resolveContacts: \(results.count) results, \(exact.count) exact")

                    if matches.count == 1 {
                        let m = matches[0]
                        NSLog("[SiriIntents] resolveContacts: single match: \(m.name) -> \(m.number)")
                        let handle = INPersonHandle(value: m.number, type: .phoneNumber, label: INPersonHandleLabel(rawValue: m.numberType))

                        // Create nameComponents to help Siri pronounce the name
                        var nameComponents = PersonNameComponents()
                        let nameParts = m.name.split(separator: " ", maxSplits: 1)
                        if nameParts.count >= 1 {
                            nameComponents.givenName = String(nameParts[0])
                        }
                        if nameParts.count >= 2 {
                            nameComponents.familyName = String(nameParts[1])
                        }

                        let resolved = INPerson(personHandle: handle, nameComponents: nameComponents, displayName: m.name, image: nil, contactIdentifier: nil, customIdentifier: nil)
                        completion([.success(with: resolved)])
                    } else {
                        // Check if all matches are for the same person (same contact with multiple numbers)
                        let uniqueNames = Set(matches.map { $0.name.lowercased() })
                        let isSamePerson = uniqueNames.count == 1

                        NSLog("[SiriIntents] resolveContacts: \(matches.count) matches, uniqueNames=\(uniqueNames.count), isSamePerson=\(isSamePerson)")
                        for (i, r) in matches.prefix(5).enumerated() {
                            NSLog("[SiriIntents] resolveContacts: match[\(i)]: name='\(r.name)', number='\(r.number)', type='\(r.numberType)'")
                        }

                        let persons = matches.prefix(5).map { r -> INPerson in
                            // Use label parameter in INPersonHandle for phone type (Cellulare, Casa, etc.)
                            let handle = INPersonHandle(value: r.number, type: .phoneNumber, label: INPersonHandleLabel(rawValue: r.numberType))
                            // For same person with multiple numbers, show just the name
                            // For different people, include name and number to distinguish
                            let personDisplayName = isSamePerson ? r.name : "\(r.name) - \(r.number)"

                            // Create nameComponents to help Siri pronounce the name
                            var nameComponents = PersonNameComponents()
                            let nameParts = r.name.split(separator: " ", maxSplits: 1)
                            if nameParts.count >= 1 {
                                nameComponents.givenName = String(nameParts[0])
                            }
                            if nameParts.count >= 2 {
                                nameComponents.familyName = String(nameParts[1])
                            }

                            NSLog("[SiriIntents] resolveContacts: disambiguation handle.label='\(r.numberType)', displayName='\(personDisplayName)', nameComponents=\(nameComponents)")
                            return INPerson(personHandle: handle, nameComponents: nameComponents, displayName: personDisplayName, image: nil, contactIdentifier: nil, customIdentifier: nil)
                        }
                        completion([.disambiguation(with: Array(persons))])
                    }
                    return
                }

                // Case 3: No contacts found - try displayName as phone number (fallback)
                NSLog("[SiriIntents] resolveContacts: no contacts found, checking if displayName is a number")
                let cleaned = displayName.components(separatedBy: CharacterSet.decimalDigits.inverted).joined()
                if cleaned.count >= 3 {
                    NSLog("[SiriIntents] resolveContacts: using displayName as phone number: \(cleaned)")
                    let handle = INPersonHandle(value: cleaned, type: .phoneNumber)
                    let newContact = INPerson(personHandle: handle, nameComponents: nil, displayName: displayName, image: nil, contactIdentifier: nil, customIdentifier: nil)
                    completion([.success(with: newContact)])
                    return
                }

                NSLog("[SiriIntents] resolveContacts: no contacts found and not a valid number")
                completion([.unsupported()])
            }
            return
        }

        NSLog("[SiriIntents] resolveContacts: no displayName or handle")
        completion([.unsupported()])
    }

    func resolveCallCapability(for intent: INStartCallIntent, with completion: @escaping (INStartCallCallCapabilityResolutionResult) -> Void) {
        completion(.success(with: intent.callCapability))
    }

    func confirm(intent: INStartCallIntent, completion: @escaping (INStartCallIntentResponse) -> Void) {
        completion(INStartCallIntentResponse(code: .ready, userActivity: nil))
    }

    func handle(intent: INStartCallIntent, completion: @escaping (INStartCallIntentResponse) -> Void) {
        guard let contact = intent.contacts?.first else {
            NSLog("[SiriIntents] handle: No contact")
            completion(INStartCallIntentResponse(code: .failure, userActivity: nil))
            return
        }

        let displayName = contact.displayName
        var phoneNumber: String?

        if let handle = contact.personHandle, let value = handle.value, !value.isEmpty {
            phoneNumber = value
        } else if !displayName.isEmpty {
            let cleaned = displayName.components(separatedBy: CharacterSet.decimalDigits.inverted).joined()
            if cleaned.count >= 3 { phoneNumber = cleaned }
        }

        guard let number = phoneNumber, !number.isEmpty else {
            NSLog("[SiriIntents] handle: No phone number for '\(displayName)'")
            completion(INStartCallIntentResponse(code: .failureContactNotSupportedByApp, userActivity: nil))
            return
        }

        let isVideo = intent.callCapability == .videoCall
        NSLog("[SiriIntents] handle: Starting \(isVideo ? "video" : "audio") call to: \(number)")

        let activity = NSUserActivity(activityType: "it.duemilanet.visx.startCall")
        let contactName = displayName.isEmpty ? number : displayName
        activity.userInfo = ["phoneNumber": number, "isVideo": isVideo, "contactName": contactName]
        activity.title = "Call \(contactName)"

        completion(INStartCallIntentResponse(code: .continueInApp, userActivity: activity))
    }
}
