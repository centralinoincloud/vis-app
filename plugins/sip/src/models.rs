use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterRequest {
    pub server: String,
    pub username: String,
    pub password: String,
    pub domain: String,
    pub fcm_token: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegistrationStateEvent {
    pub code: i32,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmptyResponse {}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StringResponse {
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoolResponse {
    pub success: bool,
}

// Struttura per le credenziali lette da SecureStorage
// NOTA: SecureStorage può salvare in due formati:
// 1. Oggetto completo: { userId, username, phones: [...] }
// 2. Solo array phones: [...]
// Per compatibilità, tutto è opzionale tranne phones
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum StoredCredentials {
    // Formato completo (con userId e username)
    Full {
        #[serde(rename = "userId")]
        user_id: i32,
        username: String,
        phones: Vec<StoredPhone>,
    },
    // Solo array di phones (formato attuale)
    PhonesOnly(Vec<StoredPhone>),
}

// Struttura per un singolo phone salvato in SecureStorage
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredPhone {
    pub id: i32,
    #[serde(default)]
    pub extension: Option<String>,  // Optional: non sempre presente
    pub username: String,
    pub password: String,
    #[serde(rename = "sipServer")]
    pub sip_server: String,
    pub domain: String,
    #[serde(default, rename = "fcmToken")]
    pub fcm_token: Option<String>,  // Optional: FCM token (Android) / APNS token (iOS) for push notifications
    #[serde(default, rename = "sipPort")]
    pub sip_port: Option<String>,  // Optional: SIP port (default: "5060")
    #[serde(default)]
    pub proto: Option<String>,  // Optional: "sip" or "wss" (default: "sip")
    #[serde(default)]
    pub transport: Option<String>,  // Optional: "tcp", "udp", "tls" (default: "tcp")
}

/// BIOMETRIC_LOGIN: Response containing login credentials after biometric authentication
/// Added by Claude Code on 2025-11-28
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BiometricLoginResponse {
    pub email: String,
    pub password: String,
}
