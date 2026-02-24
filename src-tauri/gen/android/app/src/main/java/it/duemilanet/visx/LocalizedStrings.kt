package it.duemilanet.visx

import android.content.Context
import android.util.Log

/**
 * LOCALIZED_STRINGS: Helper for localized UI strings in native Android code
 *
 * Reads language preference from SecureStorage and returns strings in the correct language.
 * Supports Italian (it) and English (en), defaults to Italian.
 */
object LocalizedStrings {

    private const val TAG = "LocalizedStrings"

    // String keys
    const val INCOMING_CALL = "incoming_call"
    const val CALL_IN_PROGRESS = "call_in_progress"
    const val CALL_ACTIVE = "call_active"
    const val CONNECTING = "connecting"
    const val ON_HOLD = "on_hold"
    const val RESUMING = "resuming"
    const val UNKNOWN = "unknown"
    const val ANSWER = "answer"
    const val DECLINE = "decline"
    const val HANGUP = "hangup"
    const val MUTE = "mute"
    const val UNMUTE = "unmute"
    const val SPEAKER = "speaker"
    const val HOLD = "hold"
    const val RESUME = "resume"
    const val KEYPAD = "keypad"
    const val TRANSFER = "transfer"
    const val INCOMING_CALLS_CHANNEL = "incoming_calls_channel"
    const val INCOMING_CALLS_CHANNEL_DESC = "incoming_calls_channel_desc"
    const val CALL_ENDED = "call_ended"
    const val CALL_REJECTED = "call_rejected"
    const val CALL_BUSY = "call_busy"
    const val CALL_MISSED = "call_missed"
    const val NO_ANSWER = "no_answer"
    const val RINGING = "ringing"
    const val OUTGOING_CALL = "outgoing_call"
    const val ADD_CALL = "add_call"
    const val NEW_CALL = "new_call"
    const val CALLS_LIST = "calls_list"
    const val RECORD = "record"
    const val VIDEO = "video"
    const val CALL = "call"
    const val CALL_CANCELLED = "call_cancelled"
    const val CALL_NOT_AUTHORIZED = "call_not_authorized"
    const val USER_BUSY = "user_busy"
    const val USER_UNAVAILABLE = "user_unavailable"
    const val NUMBER_NOT_FOUND = "number_not_found"
    const val TIMEOUT_NO_ANSWER = "timeout_no_answer"
    const val SERVICE_UNAVAILABLE = "service_unavailable"
    const val AUTH_ERROR = "auth_error"
    const val CODEC_NOT_COMPATIBLE = "codec_not_compatible"
    const val ERROR_PREFIX = "error_prefix"
    const val ACTIVE = "active"
    const val TRANSFER_TO = "transfer_to"
    const val TRANSFER_CALL = "transfer_call"
    const val TRANSFER_STARTED = "transfer_started"
    const val ATTENDED_TRANSFER = "attended_transfer"
    const val TYPE_TO_SEARCH = "type_to_search"
    const val NO_CONTACTS_FOUND = "no_contacts_found"
    const val NO_CALLS_ON_HOLD = "no_calls_on_hold"
    const val ERROR_LOADING_CALLS = "error_loading_calls"
    const val CALL_ERROR = "call_error"
    const val CANCEL = "cancel"
    const val DIAL = "dial"
    const val LINPHONE_NOT_INITIALIZED = "linphone_not_initialized"
    const val NO_ACTIVE_CALL_TO_TRANSFER = "no_active_call_to_transfer"
    const val CONFERENCE_STARTED = "conference_started"
    const val BIOMETRIC_ACCESS = "biometric_access"
    const val BIOMETRIC_SUBTITLE = "biometric_subtitle"
    const val UNKNOWN_ERROR = "unknown_error"
    const val IN_CONFERENCE = "in_conference"
    const val PAUSED = "paused"
    const val CONFERENCE = "conference"
    const val PARTICIPANTS = "participants"
    const val CALLS_LIST_TITLE = "calls_list_title"
    const val CONTACTS = "contacts"
    const val SEARCH_CONTACTS_OR_NUMBER = "search_contacts_or_number"
    const val ENTER_NUMBER = "enter_number"
    const val NO_ACTIVE_CALL = "no_active_call"
    const val CURRENT_CALLS = "current_calls"
    const val NO_OTHER_CALLS = "no_other_calls"
    const val ERROR_OPENING_DTMF = "error_opening_dtmf"
    const val ERROR_OPENING_AUDIO_MENU = "error_opening_audio_menu"
    const val RECORDING_STARTED = "recording_started"
    const val RECORDING_STOPPED = "recording_stopped"
    const val CAMERA_PERMISSION_DENIED = "camera_permission_denied"
    const val SPEAKERPHONE = "speakerphone"
    const val PHONE_PERMISSION_REQUIRED = "phone_permission_required"
    const val PERMISSION_REQUIRED = "permission_required"
    const val BATTERY_OPTIMIZATION_MESSAGE = "battery_optimization_message"
    const val OVERLAY_PERMISSION_MESSAGE = "overlay_permission_message"
    const val OPEN_SETTINGS = "open_settings"
    const val AUDIO_SPEAKER = "audio_speaker"
    const val AUDIO_EARPIECE = "audio_earpiece"
    const val AUDIO_WIRED_HEADSET = "audio_wired_headset"
    const val PHONE_PERMISSION_MESSAGE = "phone_permission_message"
    const val SETTINGS = "settings"

    // MISSED_CALLS_NOTIFICATION: Strings for missed calls notification
    const val MISSED_CALLS_CHANNEL = "missed_calls_channel"
    const val MISSED_CALLS_CHANNEL_DESC = "missed_calls_channel_desc"
    const val MISSED_CALLS_TITLE = "missed_calls_title"
    const val MISSED_CALLS_SINGLE = "missed_calls_single"
    const val MISSED_CALLS_MULTIPLE = "missed_calls_multiple"

    // Italian strings (default)
    private val stringsIt = mapOf(
        INCOMING_CALL to "Chiamata in arrivo",
        CALL_IN_PROGRESS to "Chiamata in corso...",
        CALL_ACTIVE to "In corso",
        CONNECTING to "Connessione...",
        ON_HOLD to "In attesa",
        RESUMING to "Ripresa...",
        UNKNOWN to "Sconosciuto",
        ANSWER to "Rispondi",
        DECLINE to "Rifiuta",
        HANGUP to "Chiudi",
        MUTE to "Muto",
        UNMUTE to "Attiva audio",
        SPEAKER to "Altoparlante",
        HOLD to "Attesa",
        RESUME to "Riprendi",
        KEYPAD to "Tastiera",
        TRANSFER to "Trasferisci",
        INCOMING_CALLS_CHANNEL to "Chiamate in arrivo",
        INCOMING_CALLS_CHANNEL_DESC to "Chiamate VoIP in arrivo",
        CALL_ENDED to "Chiamata terminata",
        CALL_REJECTED to "Chiamata rifiutata",
        CALL_BUSY to "Occupato",
        CALL_MISSED to "Chiamata persa",
        NO_ANSWER to "Nessuna risposta",
        RINGING to "Squillando...",
        OUTGOING_CALL to "Chiamata in outgoing",
        ADD_CALL to "Aggiungi",
        NEW_CALL to "Nuova",
        CALLS_LIST to "Chiamate",
        RECORD to "Registra",
        VIDEO to "Video",
        CALL to "Chiamata",
        CALL_CANCELLED to "Chiamata annullata",
        CALL_NOT_AUTHORIZED to "Chiamata non autorizzata",
        USER_BUSY to "Utente occupato",
        USER_UNAVAILABLE to "Utente non disponibile",
        NUMBER_NOT_FOUND to "Numero non trovato",
        TIMEOUT_NO_ANSWER to "Timeout - nessuna risposta",
        SERVICE_UNAVAILABLE to "Servizio non disponibile",
        AUTH_ERROR to "Errore di autenticazione",
        CODEC_NOT_COMPATIBLE to "Codec non compatibile",
        ERROR_PREFIX to "Errore",
        ACTIVE to "Attiva",
        TRANSFER_TO to "Trasferisci a...",
        TRANSFER_CALL to "Trasferisci Chiamata",
        TRANSFER_STARTED to "Trasferimento avviato",
        ATTENDED_TRANSFER to "Trasferimento con consultazione",
        TYPE_TO_SEARCH to "Digita per cercare contatti",
        NO_CONTACTS_FOUND to "Nessun contatto trovato",
        NO_CALLS_ON_HOLD to "Nessun'altra chiamata in attesa",
        ERROR_LOADING_CALLS to "Errore caricamento chiamate",
        CALL_ERROR to "Errore chiamata",
        CANCEL to "Annulla",
        DIAL to "Chiama",
        LINPHONE_NOT_INITIALIZED to "Linphone non inizializzato",
        NO_ACTIVE_CALL_TO_TRANSFER to "Nessuna chiamata attiva da trasferire",
        CONFERENCE_STARTED to "Conferenza avviata",
        BIOMETRIC_ACCESS to "Accesso biometrico",
        BIOMETRIC_SUBTITLE to "Usa impronta digitale o riconoscimento facciale",
        UNKNOWN_ERROR to "Errore sconosciuto",
        IN_CONFERENCE to "In conferenza",
        PAUSED to "In pausa",
        CONFERENCE to "Conferenza",
        PARTICIPANTS to "partecipanti",
        CALLS_LIST_TITLE to "Elenco chiamate",
        CONTACTS to "Contatti",
        SEARCH_CONTACTS_OR_NUMBER to "Cerca contatti o numero",
        ENTER_NUMBER to "Inserisci numero",
        NO_ACTIVE_CALL to "Nessuna chiamata attiva",
        CURRENT_CALLS to "Chiamate correnti",
        NO_OTHER_CALLS to "Nessun'altra chiamata",
        ERROR_OPENING_DTMF to "Errore apertura tastierino DTMF",
        ERROR_OPENING_AUDIO_MENU to "Errore apertura menu audio",
        RECORDING_STARTED to "Registrazione avviata",
        RECORDING_STOPPED to "Registrazione stoppata",
        CAMERA_PERMISSION_DENIED to "Permesso fotocamera negato",
        SPEAKERPHONE to "Vivavoce",
        PHONE_PERMISSION_REQUIRED to "Permesso Telefono Richiesto",
        PERMISSION_REQUIRED to "Permesso richiesto",
        BATTERY_OPTIMIZATION_MESSAGE to "Per ricevere le chiamate in arrivo quando l'app e' in background, e' necessario escludere VisX dall'ottimizzazione della batteria.",
        OVERLAY_PERMISSION_MESSAGE to "Per ricevere chiamate a schermo bloccato, è necessario abilitare 'Notifiche a schermo intero' nelle impostazioni notifiche dell'app.\n\nVuoi aprire le impostazioni?",
        OPEN_SETTINGS to "Apri Impostazioni",
        AUDIO_SPEAKER to "Altoparlante",
        AUDIO_EARPIECE to "Telefono",
        AUDIO_WIRED_HEADSET to "Cuffie con filo",
        PHONE_PERMISSION_MESSAGE to "Per ricevere chiamate VoIP con il telefono bloccato, è necessario abilitare il permesso \"Telefono\" nelle impostazioni dell'app.\n\nQuesto permette all'app di mostrare le chiamate in arrivo senza sbloccare il telefono.",
        SETTINGS to "Impostazioni",
        // MISSED_CALLS_NOTIFICATION: Italian strings for missed calls
        MISSED_CALLS_CHANNEL to "Chiamate perse",
        MISSED_CALLS_CHANNEL_DESC to "Notifiche per chiamate perse",
        MISSED_CALLS_TITLE to "Chiamate perse",
        MISSED_CALLS_SINGLE to "Chiamata persa",
        MISSED_CALLS_MULTIPLE to "chiamate perse"
    )

    // English strings
    private val stringsEn = mapOf(
        INCOMING_CALL to "Incoming call",
        CALL_IN_PROGRESS to "Call in progress...",
        CALL_ACTIVE to "Active",
        CONNECTING to "Connecting...",
        ON_HOLD to "On hold",
        RESUMING to "Resuming...",
        UNKNOWN to "Unknown",
        ANSWER to "Answer",
        DECLINE to "Decline",
        HANGUP to "Hang up",
        MUTE to "Mute",
        UNMUTE to "Unmute",
        SPEAKER to "Speaker",
        HOLD to "Hold",
        RESUME to "Resume",
        KEYPAD to "Keypad",
        TRANSFER to "Transfer",
        INCOMING_CALLS_CHANNEL to "Incoming calls",
        INCOMING_CALLS_CHANNEL_DESC to "Incoming VoIP calls",
        CALL_ENDED to "Call ended",
        CALL_REJECTED to "Call declined",
        CALL_BUSY to "Busy",
        CALL_MISSED to "Missed call",
        NO_ANSWER to "No answer",
        RINGING to "Ringing...",
        OUTGOING_CALL to "Outgoing call",
        ADD_CALL to "Add",
        NEW_CALL to "New",
        CALLS_LIST to "Calls",
        RECORD to "Record",
        VIDEO to "Video",
        CALL to "Call",
        CALL_CANCELLED to "Call cancelled",
        CALL_NOT_AUTHORIZED to "Call not authorized",
        USER_BUSY to "User busy",
        USER_UNAVAILABLE to "User unavailable",
        NUMBER_NOT_FOUND to "Number not found",
        TIMEOUT_NO_ANSWER to "Timeout - no answer",
        SERVICE_UNAVAILABLE to "Service unavailable",
        AUTH_ERROR to "Authentication error",
        CODEC_NOT_COMPATIBLE to "Codec not compatible",
        ERROR_PREFIX to "Error",
        ACTIVE to "Active",
        TRANSFER_TO to "Transfer to...",
        TRANSFER_CALL to "Transfer Call",
        TRANSFER_STARTED to "Transfer started",
        ATTENDED_TRANSFER to "Attended transfer",
        TYPE_TO_SEARCH to "Type to search contacts",
        NO_CONTACTS_FOUND to "No contacts found",
        NO_CALLS_ON_HOLD to "No other calls on hold",
        ERROR_LOADING_CALLS to "Error loading calls",
        CALL_ERROR to "Call error",
        CANCEL to "Cancel",
        DIAL to "Dial",
        LINPHONE_NOT_INITIALIZED to "Linphone not initialized",
        NO_ACTIVE_CALL_TO_TRANSFER to "No active call to transfer",
        CONFERENCE_STARTED to "Conference started",
        BIOMETRIC_ACCESS to "Biometric access",
        BIOMETRIC_SUBTITLE to "Use fingerprint or face recognition",
        UNKNOWN_ERROR to "Unknown error",
        IN_CONFERENCE to "In conference",
        PAUSED to "Paused",
        CONFERENCE to "Conference",
        PARTICIPANTS to "participants",
        CALLS_LIST_TITLE to "Calls list",
        CONTACTS to "Contacts",
        SEARCH_CONTACTS_OR_NUMBER to "Search contacts or number",
        ENTER_NUMBER to "Enter number",
        NO_ACTIVE_CALL to "No active call",
        CURRENT_CALLS to "Current calls",
        NO_OTHER_CALLS to "No other calls",
        ERROR_OPENING_DTMF to "Error opening DTMF keypad",
        ERROR_OPENING_AUDIO_MENU to "Error opening audio menu",
        RECORDING_STARTED to "Recording started",
        RECORDING_STOPPED to "Recording stopped",
        CAMERA_PERMISSION_DENIED to "Camera permission denied",
        SPEAKERPHONE to "Speakerphone",
        PHONE_PERMISSION_REQUIRED to "Phone Permission Required",
        PERMISSION_REQUIRED to "Permission required",
        BATTERY_OPTIMIZATION_MESSAGE to "To receive incoming calls when the app is in background, you need to exclude VisX from battery optimization.",
        OVERLAY_PERMISSION_MESSAGE to "To receive calls when the screen is locked, you need to enable 'Full screen notifications' in the app's notification settings.\n\nDo you want to open settings?",
        OPEN_SETTINGS to "Open Settings",
        AUDIO_SPEAKER to "Speaker",
        AUDIO_EARPIECE to "Phone",
        AUDIO_WIRED_HEADSET to "Wired headset",
        PHONE_PERMISSION_MESSAGE to "To receive VoIP calls when the phone is locked, you need to enable the \"Phone\" permission in the app settings.\n\nThis allows the app to show incoming calls without unlocking the phone.",
        SETTINGS to "Settings",
        // MISSED_CALLS_NOTIFICATION: English strings for missed calls
        MISSED_CALLS_CHANNEL to "Missed calls",
        MISSED_CALLS_CHANNEL_DESC to "Missed calls notifications",
        MISSED_CALLS_TITLE to "Missed calls",
        MISSED_CALLS_SINGLE to "Missed call",
        MISSED_CALLS_MULTIPLE to "missed calls"
    )

    // Cached language to avoid reading from storage every time
    private var cachedLanguage: String? = null

    /**
     * Get localized string by key
     *
     * @param context Android context (needed to read SecureStorage)
     * @param key String key (use constants like INCOMING_CALL, CALL_IN_PROGRESS, etc.)
     * @return Localized string, or key if not found
     */
    fun get(context: Context, key: String): String {
        val language = getLanguage(context)
        val strings = if (language == "en") stringsEn else stringsIt
        return strings[key] ?: key
    }

    /**
     * Get language from SecureStorage, with caching
     */
    fun getLanguage(context: Context): String {
        // Return cached value if available
        cachedLanguage?.let { return it }

        return try {
            val storage = SecureStorageManager(context)
            val lang = storage.getLanguage()
            cachedLanguage = lang
            Log.d(TAG, "Language loaded from SecureStorage: $lang")
            lang
        } catch (e: Exception) {
            Log.w(TAG, "Failed to read language from SecureStorage, defaulting to 'it'", e)
            "it"
        }
    }

    /**
     * Clear cached language (call when language might have changed)
     */
    fun clearCache() {
        cachedLanguage = null
        Log.d(TAG, "Language cache cleared")
    }

    /**
     * Set language directly (useful for testing or when language is already known)
     */
    fun setLanguage(language: String) {
        cachedLanguage = language
        Log.d(TAG, "Language set to: $language")
    }
}
