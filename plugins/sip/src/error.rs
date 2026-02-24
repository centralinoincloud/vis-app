use serde::{Serialize, ser::Serializer};

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("SIP initialization failed")]
    InitFailed,

    #[error("SIP registration failed: {0}")]
    RegistrationFailed(String),

    #[error("SIP unregistration failed")]
    UnregistrationFailed,

    #[error("Not initialized")]
    NotInitialized,

    #[error("Invalid parameter: {0}")]
    InvalidParameter(String),

    #[error("Call failed: {0}")]
    CallFailed(String),

    #[error("Biometric authentication failed: {0}")]
    BiometricFailed(String),

    #[error("Not supported: {0}")]
    NotSupported(String),

    #[error(transparent)]
    Tauri(#[from] tauri::Error),

    #[error("Plugin error: {0}")]
    Plugin(#[from] tauri::plugin::mobile::PluginInvokeError),
}

impl Serialize for Error {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.to_string().as_str())
    }
}
