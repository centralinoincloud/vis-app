import Foundation
import Contacts

/// Helper class for searching contacts on the device.
///
/// Searches the device's contact book using CNContactStore.
/// Results include a "source" field to distinguish from API contacts.
class DeviceContactsHelper {

    static let shared = DeviceContactsHelper()

    private let contactStore = CNContactStore()

    struct DeviceContact {
        let name: String
        let number: String
        let photoUri: String?
        let source: String = "device"
        let numberType: String  // "Mobile", "Home", "Work", "Main", etc.

        init(name: String, number: String, photoUri: String? = nil, numberType: String = "") {
            self.name = name
            self.number = number
            self.photoUri = photoUri
            self.numberType = numberType
        }

        func toDictionary() -> [String: Any] {
            var dict: [String: Any] = [
                "name": name,
                "number": number,
                "source": source,
                "numberType": numberType
            ]
            if let photoUri = photoUri {
                dict["photoUri"] = photoUri
            }
            return dict
        }
    }

    private init() {}

    /// Check if contacts permission is granted.
    func hasContactsPermission() -> Bool {
        let status = CNContactStore.authorizationStatus(for: .contacts)
        let granted = status == .authorized
        NSLog("[DeviceContactsHelper] hasContactsPermission: \(granted) (status: \(status.rawValue))")
        return granted
    }

    /// Request contacts permission.
    /// - Parameter completion: Called with true if permission granted
    func requestContactsPermission(completion: @escaping (Bool) -> Void) {
        contactStore.requestAccess(for: .contacts) { granted, error in
            if let error = error {
                NSLog("[DeviceContactsHelper] Permission request error: \(error.localizedDescription)")
            }
            NSLog("[DeviceContactsHelper] Permission request result: \(granted)")
            DispatchQueue.main.async {
                completion(granted)
            }
        }
    }

    /// Search device contacts by query string.
    /// Searches both display name and phone number.
    /// If query is empty, returns all contacts.
    ///
    /// - Parameters:
    ///   - query: Search query (empty to get all contacts)
    ///   - limit: Maximum number of results (default 50)
    /// - Returns: List of matching contacts
    func searchContacts(query: String, limit: Int = 50) -> [DeviceContact] {
        var results: [DeviceContact] = []

        guard hasContactsPermission() else {
            NSLog("[DeviceContactsHelper] READ_CONTACTS permission not granted")
            return results
        }

        do {
            let keysToFetch: [CNKeyDescriptor] = [
                CNContactGivenNameKey as CNKeyDescriptor,
                CNContactFamilyNameKey as CNKeyDescriptor,
                CNContactPhoneNumbersKey as CNKeyDescriptor,
                CNContactThumbnailImageDataKey as CNKeyDescriptor,
                CNContactIdentifierKey as CNKeyDescriptor
            ]

            var contacts: [CNContact] = []

            if query.isEmpty {
                // Empty query: fetch all contacts
                NSLog("[DeviceContactsHelper] Fetching all contacts (limit: \(limit))")
                let fetchRequest = CNContactFetchRequest(keysToFetch: keysToFetch)
                fetchRequest.sortOrder = .givenName
                try contactStore.enumerateContacts(with: fetchRequest) { contact, stop in
                    contacts.append(contact)
                    if contacts.count >= limit * 2 {  // Fetch more to account for multiple numbers
                        stop.pointee = true
                    }
                }
            } else if query.count >= 2 {
                // Search by name predicate
                let predicate = CNContact.predicateForContacts(matchingName: query)
                contacts = try contactStore.unifiedContacts(matching: predicate, keysToFetch: keysToFetch)
            } else {
                NSLog("[DeviceContactsHelper] Query too short (min 2 chars): '\(query)'")
                return results
            }

            var seenNumbers = Set<String>()

            for contact in contacts {
                guard results.count < limit else { break }

                let fullName = "\(contact.givenName) \(contact.familyName)".trimmingCharacters(in: .whitespaces)
                guard !fullName.isEmpty else { continue }

                for phoneNumber in contact.phoneNumbers {
                    guard results.count < limit else { break }

                    let number = phoneNumber.value.stringValue
                    let normalizedNumber = normalizePhoneNumber(number)

                    // Skip duplicates
                    if seenNumbers.contains(normalizedNumber) {
                        continue
                    }
                    seenNumbers.insert(normalizedNumber)

                    // Create photo URI if thumbnail exists
                    var photoUri: String? = nil
                    if contact.thumbnailImageData != nil {
                        // We can't create a URI for in-memory data, but we can indicate it exists
                        // The frontend would need to request it separately if needed
                        photoUri = "contact://\(contact.identifier)"
                    }

                    // Get the phone number type label
                    let numberType = getPhoneNumberTypeLabel(phoneNumber.label)

                    results.append(DeviceContact(
                        name: fullName,
                        number: number,
                        photoUri: photoUri,
                        numberType: numberType
                    ))
                }
            }

            // Also search by phone number if query looks like a number
            if query.rangeOfCharacter(from: CharacterSet.decimalDigits) != nil {
                let allContactsRequest = CNContactFetchRequest(keysToFetch: keysToFetch)

                try contactStore.enumerateContacts(with: allContactsRequest) { contact, stop in
                    guard results.count < limit else {
                        stop.pointee = true
                        return
                    }

                    let fullName = "\(contact.givenName) \(contact.familyName)".trimmingCharacters(in: .whitespaces)
                    guard !fullName.isEmpty else { return }

                    for phoneNumber in contact.phoneNumbers {
                        guard results.count < limit else { return }

                        let number = phoneNumber.value.stringValue
                        let normalizedNumber = normalizePhoneNumber(number)

                        // Check if number contains query
                        if normalizedNumber.contains(query.replacingOccurrences(of: " ", with: "")) {
                            // Skip duplicates
                            if seenNumbers.contains(normalizedNumber) {
                                continue
                            }
                            seenNumbers.insert(normalizedNumber)

                            var photoUri: String? = nil
                            if contact.thumbnailImageData != nil {
                                photoUri = "contact://\(contact.identifier)"
                            }

                            // Get the phone number type label
                            let numberType = getPhoneNumberTypeLabel(phoneNumber.label)

                            results.append(DeviceContact(
                                name: fullName,
                                number: number,
                                photoUri: photoUri,
                                numberType: numberType
                            ))
                        }
                    }
                }
            }

            NSLog("[DeviceContactsHelper] Found \(results.count) device contacts for query '\(query)'")

        } catch {
            NSLog("[DeviceContactsHelper] Error searching device contacts: \(error.localizedDescription)")
        }

        return results
    }

    /// Search contacts and return as JSON string (for JavaScript bridge)
    func searchContactsJSON(query: String, limit: Int = 50) -> String {
        let contacts = searchContacts(query: query, limit: limit)
        let dictArray = contacts.map { $0.toDictionary() }

        do {
            let jsonData = try JSONSerialization.data(withJSONObject: dictArray, options: [])
            return String(data: jsonData, encoding: .utf8) ?? "[]"
        } catch {
            NSLog("[DeviceContactsHelper] Error serializing contacts to JSON: \(error)")
            return "[]"
        }
    }

    /// Normalize phone number for comparison (remove spaces, dashes, etc.)
    private func normalizePhoneNumber(_ number: String) -> String {
        return number.replacingOccurrences(of: "[^0-9+]", with: "", options: .regularExpression)
    }

    /// Get human-readable label for phone number type
    private func getPhoneNumberTypeLabel(_ label: String?) -> String {
        guard let label = label else { return "" }

        switch label {
        case CNLabelPhoneNumberMobile:
            return "Cellulare"
        case CNLabelPhoneNumberiPhone:
            return "iPhone"
        case CNLabelPhoneNumberMain:
            return "Principale"
        case CNLabelHome:
            return "Casa"
        case CNLabelWork:
            return "Lavoro"
        case CNLabelPhoneNumberHomeFax:
            return "Fax casa"
        case CNLabelPhoneNumberWorkFax:
            return "Fax lavoro"
        case CNLabelPhoneNumberPager:
            return "Cercapersone"
        case CNLabelOther:
            return "Altro"
        default:
            // Try to extract a readable name from custom labels (e.g. "_$!<Custom>!$_")
            if label.count > 8 && label.hasPrefix("_$!<") && label.hasSuffix(">!$_") {
                let start = label.index(label.startIndex, offsetBy: 4)
                let end = label.index(label.endIndex, offsetBy: -4)
                if start < end {
                    return String(label[start..<end])
                }
            }
            return label
        }
    }
}
