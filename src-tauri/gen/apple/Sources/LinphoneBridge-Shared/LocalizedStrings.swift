import Foundation

/// iOS Localized strings helper for native UI
/// Reads language preference from Keychain (SecureStorage)
/// Equivalent to Android's LocalizedStrings
class LocalizedStrings {

    static let shared = LocalizedStrings()

    // String keys (matching Android)
    enum Key: String {
        case incomingCall = "incoming_call"
        case callInProgress = "call_in_progress"
        case callActive = "call_active"
        case connecting = "connecting"
        case onHold = "on_hold"
        case resuming = "resuming"
        case unknown = "unknown"
        case answer = "answer"
        case decline = "decline"
        case hangup = "hangup"
        case mute = "mute"
        case unmute = "unmute"
        case speaker = "speaker"
        case hold = "hold"
        case resume = "resume"
        case keypad = "keypad"
        case transfer = "transfer"
        case incomingCallsChannel = "incoming_calls_channel"
        case incomingCallsChannelDesc = "incoming_calls_channel_desc"
        case callEnded = "call_ended"
        case callRejected = "call_rejected"
        case callBusy = "call_busy"
        case callMissed = "call_missed"
        case noAnswer = "no_answer"
        case ringing = "ringing"
        case outgoingCall = "outgoing_call"
        case addCall = "add_call"
        case newCall = "new_call"
        case callsList = "calls_list"
        case record = "record"
        case video = "video"
        case call = "call"
        case callCancelled = "call_cancelled"
        case callNotAuthorized = "call_not_authorized"
        case userBusy = "user_busy"
        case userUnavailable = "user_unavailable"
        case numberNotFound = "number_not_found"
        case timeoutNoAnswer = "timeout_no_answer"
        case serviceUnavailable = "service_unavailable"
        case authError = "auth_error"
        case codecNotCompatible = "codec_not_compatible"
        case errorPrefix = "error_prefix"
        case active = "active"
        case transferTo = "transfer_to"
        case transferCall = "transfer_call"
        case transferStarted = "transfer_started"
        case attendedTransfer = "attended_transfer"
        case typeToSearch = "type_to_search"
        case noContactsFound = "no_contacts_found"
        case noCallsOnHold = "no_calls_on_hold"
        case errorLoadingCalls = "error_loading_calls"
        case callError = "call_error"
        case cancel = "cancel"
        case dial = "dial"
        case linphoneNotInitialized = "linphone_not_initialized"
        case noActiveCallToTransfer = "no_active_call_to_transfer"
        case conferenceStarted = "conference_started"
        case biometricAccess = "biometric_access"
        case biometricSubtitle = "biometric_subtitle"
        case unknownError = "unknown_error"
        case inConference = "in_conference"
        case paused = "paused"
        case conference = "conference"
        case participants = "participants"
        case callsListTitle = "calls_list_title"
        case contacts = "contacts"
        case searchContactsOrNumber = "search_contacts_or_number"
        case enterNumber = "enter_number"
        case noActiveCall = "no_active_call"
        case currentCalls = "current_calls"
        case noOtherCalls = "no_other_calls"
        case errorOpeningDtmf = "error_opening_dtmf"
        case errorOpeningAudioMenu = "error_opening_audio_menu"
        case recordingStarted = "recording_started"
        case recordingStopped = "recording_stopped"
        case cameraPermissionDenied = "camera_permission_denied"
        case speakerphone = "speakerphone"
        case phonePermissionRequired = "phone_permission_required"
        case permissionRequired = "permission_required"
        case batteryOptimizationMessage = "battery_optimization_message"
        case overlayPermissionMessage = "overlay_permission_message"
        case openSettings = "open_settings"
        case audioSpeaker = "audio_speaker"
        case audioEarpiece = "audio_earpiece"
        case audioWiredHeadset = "audio_wired_headset"
        case phonePermissionMessage = "phone_permission_message"
        case settings = "settings"
        case missedCallsChannel = "missed_calls_channel"
        case missedCallsChannelDesc = "missed_calls_channel_desc"
        case missedCallsTitle = "missed_calls_title"
        case missedCallsSingle = "missed_calls_single"
        case missedCallsMultiple = "missed_calls_multiple"
    }

    // Italian strings (default)
    private let stringsIt: [Key: String] = [
        .incomingCall: "Chiamata in arrivo",
        .callInProgress: "Chiamata in corso...",
        .callActive: "In corso",
        .connecting: "Connessione...",
        .onHold: "In attesa",
        .resuming: "Ripresa...",
        .unknown: "Sconosciuto",
        .answer: "Rispondi",
        .decline: "Rifiuta",
        .hangup: "Chiudi",
        .mute: "Muto",
        .unmute: "Attiva audio",
        .speaker: "Altoparlante",
        .hold: "Attesa",
        .resume: "Riprendi",
        .keypad: "Tastiera",
        .transfer: "Trasferisci",
        .incomingCallsChannel: "Chiamate in arrivo",
        .incomingCallsChannelDesc: "Chiamate VoIP in arrivo",
        .callEnded: "Chiamata terminata",
        .callRejected: "Chiamata rifiutata",
        .callBusy: "Occupato",
        .callMissed: "Chiamata persa",
        .noAnswer: "Nessuna risposta",
        .ringing: "Squillando...",
        .outgoingCall: "Chiamata in outgoing",
        .addCall: "Aggiungi",
        .newCall: "Nuova",
        .callsList: "Chiamate",
        .record: "Registra",
        .video: "Video",
        .call: "Chiamata",
        .callCancelled: "Chiamata annullata",
        .callNotAuthorized: "Chiamata non autorizzata",
        .userBusy: "Utente occupato",
        .userUnavailable: "Utente non disponibile",
        .numberNotFound: "Numero non trovato",
        .timeoutNoAnswer: "Timeout - nessuna risposta",
        .serviceUnavailable: "Servizio non disponibile",
        .authError: "Errore di autenticazione",
        .codecNotCompatible: "Codec non compatibile",
        .errorPrefix: "Errore",
        .active: "Attiva",
        .transferTo: "Trasferisci a...",
        .transferCall: "Trasferisci Chiamata",
        .transferStarted: "Trasferimento avviato",
        .attendedTransfer: "Trasferimento con consultazione",
        .typeToSearch: "Digita per cercare contatti",
        .noContactsFound: "Nessun contatto trovato",
        .noCallsOnHold: "Nessun'altra chiamata in attesa",
        .errorLoadingCalls: "Errore caricamento chiamate",
        .callError: "Errore chiamata",
        .cancel: "Annulla",
        .dial: "Chiama",
        .linphoneNotInitialized: "Linphone non inizializzato",
        .noActiveCallToTransfer: "Nessuna chiamata attiva da trasferire",
        .conferenceStarted: "Conferenza avviata",
        .biometricAccess: "Accesso biometrico",
        .biometricSubtitle: "Usa impronta digitale o riconoscimento facciale",
        .unknownError: "Errore sconosciuto",
        .inConference: "In conferenza",
        .paused: "In pausa",
        .conference: "Conferenza",
        .participants: "partecipanti",
        .callsListTitle: "Elenco chiamate",
        .contacts: "Contatti",
        .searchContactsOrNumber: "Cerca contatti o numero",
        .enterNumber: "Inserisci numero",
        .noActiveCall: "Nessuna chiamata attiva",
        .currentCalls: "Chiamate correnti",
        .noOtherCalls: "Nessun'altra chiamata",
        .errorOpeningDtmf: "Errore apertura tastierino DTMF",
        .errorOpeningAudioMenu: "Errore apertura menu audio",
        .recordingStarted: "Registrazione avviata",
        .recordingStopped: "Registrazione stoppata",
        .cameraPermissionDenied: "Permesso fotocamera negato",
        .speakerphone: "Vivavoce",
        .phonePermissionRequired: "Permesso Telefono Richiesto",
        .permissionRequired: "Permesso richiesto",
        .batteryOptimizationMessage: "Per ricevere le chiamate in arrivo quando l'app e' in background, e' necessario escludere VisX dall'ottimizzazione della batteria.",
        .overlayPermissionMessage: "Per ricevere chiamate a schermo bloccato, è necessario abilitare 'Notifiche a schermo intero' nelle impostazioni notifiche dell'app.\n\nVuoi aprire le impostazioni?",
        .openSettings: "Apri Impostazioni",
        .audioSpeaker: "Altoparlante",
        .audioEarpiece: "Telefono",
        .audioWiredHeadset: "Cuffie con filo",
        .phonePermissionMessage: "Per ricevere chiamate VoIP con il telefono bloccato, è necessario abilitare il permesso \"Telefono\" nelle impostazioni dell'app.\n\nQuesto permette all'app di mostrare le chiamate in arrivo senza sbloccare il telefono.",
        .settings: "Impostazioni",
        .missedCallsChannel: "Chiamate perse",
        .missedCallsChannelDesc: "Notifiche per chiamate perse",
        .missedCallsTitle: "Chiamate perse",
        .missedCallsSingle: "Chiamata persa",
        .missedCallsMultiple: "chiamate perse"
    ]

    // English strings
    private let stringsEn: [Key: String] = [
        .incomingCall: "Incoming call",
        .callInProgress: "Call in progress...",
        .callActive: "Active",
        .connecting: "Connecting...",
        .onHold: "On hold",
        .resuming: "Resuming...",
        .unknown: "Unknown",
        .answer: "Answer",
        .decline: "Decline",
        .hangup: "Hang up",
        .mute: "Mute",
        .unmute: "Unmute",
        .speaker: "Speaker",
        .hold: "Hold",
        .resume: "Resume",
        .keypad: "Keypad",
        .transfer: "Transfer",
        .incomingCallsChannel: "Incoming calls",
        .incomingCallsChannelDesc: "Incoming VoIP calls",
        .callEnded: "Call ended",
        .callRejected: "Call declined",
        .callBusy: "Busy",
        .callMissed: "Missed call",
        .noAnswer: "No answer",
        .ringing: "Ringing...",
        .outgoingCall: "Outgoing call",
        .addCall: "Add",
        .newCall: "New",
        .callsList: "Calls",
        .record: "Record",
        .video: "Video",
        .call: "Call",
        .callCancelled: "Call cancelled",
        .callNotAuthorized: "Call not authorized",
        .userBusy: "User busy",
        .userUnavailable: "User unavailable",
        .numberNotFound: "Number not found",
        .timeoutNoAnswer: "Timeout - no answer",
        .serviceUnavailable: "Service unavailable",
        .authError: "Authentication error",
        .codecNotCompatible: "Codec not compatible",
        .errorPrefix: "Error",
        .active: "Active",
        .transferTo: "Transfer to...",
        .transferCall: "Transfer Call",
        .transferStarted: "Transfer started",
        .attendedTransfer: "Attended transfer",
        .typeToSearch: "Type to search contacts",
        .noContactsFound: "No contacts found",
        .noCallsOnHold: "No other calls on hold",
        .errorLoadingCalls: "Error loading calls",
        .callError: "Call error",
        .cancel: "Cancel",
        .dial: "Dial",
        .linphoneNotInitialized: "Linphone not initialized",
        .noActiveCallToTransfer: "No active call to transfer",
        .conferenceStarted: "Conference started",
        .biometricAccess: "Biometric access",
        .biometricSubtitle: "Use fingerprint or face recognition",
        .unknownError: "Unknown error",
        .inConference: "In conference",
        .paused: "Paused",
        .conference: "Conference",
        .participants: "participants",
        .callsListTitle: "Calls list",
        .contacts: "Contacts",
        .searchContactsOrNumber: "Search contacts or number",
        .enterNumber: "Enter number",
        .noActiveCall: "No active call",
        .currentCalls: "Current calls",
        .noOtherCalls: "No other calls",
        .errorOpeningDtmf: "Error opening DTMF keypad",
        .errorOpeningAudioMenu: "Error opening audio menu",
        .recordingStarted: "Recording started",
        .recordingStopped: "Recording stopped",
        .cameraPermissionDenied: "Camera permission denied",
        .speakerphone: "Speakerphone",
        .phonePermissionRequired: "Phone Permission Required",
        .permissionRequired: "Permission required",
        .batteryOptimizationMessage: "To receive incoming calls when the app is in background, you need to exclude VisX from battery optimization.",
        .overlayPermissionMessage: "To receive calls when the screen is locked, you need to enable 'Full screen notifications' in the app's notification settings.\n\nDo you want to open settings?",
        .openSettings: "Open Settings",
        .audioSpeaker: "Speaker",
        .audioEarpiece: "Phone",
        .audioWiredHeadset: "Wired headset",
        .phonePermissionMessage: "To receive VoIP calls when the phone is locked, you need to enable the \"Phone\" permission in the app settings.\n\nThis allows the app to show incoming calls without unlocking the phone.",
        .settings: "Settings",
        .missedCallsChannel: "Missed calls",
        .missedCallsChannelDesc: "Missed calls notifications",
        .missedCallsTitle: "Missed calls",
        .missedCallsSingle: "Missed call",
        .missedCallsMultiple: "missed calls"
    ]

    // Cached language
    private var cachedLanguage: String?

    private init() {}

    /// Get localized string by key
    func get(_ key: Key) -> String {
        let language = getLanguage()
        let strings = (language == "en") ? stringsEn : stringsIt
        return strings[key] ?? key.rawValue
    }

    /// Static convenience method
    static func get(_ key: Key) -> String {
        return shared.get(key)
    }

    /// Get language from Keychain, with caching
    func getLanguage() -> String {
        // Return cached value if available
        if let cached = cachedLanguage {
            return cached
        }

        let lang = KeychainManager.shared.getLanguage()
        cachedLanguage = lang
        print("[LocalizedStrings] Language loaded from Keychain: \(lang)")
        return lang
    }

    /// Clear cached language (call when language might have changed)
    func clearCache() {
        cachedLanguage = nil
        print("[LocalizedStrings] Language cache cleared")
    }

    /// Set language directly (for testing or when language is already known)
    func setLanguage(_ language: String) {
        cachedLanguage = language
        print("[LocalizedStrings] Language set to: \(language)")
    }
}
