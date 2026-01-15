use serde::{ser::Serializer, Serialize};

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error(transparent)]
    Io(#[from] std::io::Error),

    #[error("Linphone SDK initialization failed: {0}")]
    InitializationFailed(String),

    #[error("Linphone core not initialized")]
    CoreNotInitialized,

    #[error("Registration failed: {0}")]
    RegistrationFailed(String),

    #[error("Call failed: {0}")]
    CallFailed(String),

    #[error("Invalid SIP address: {0}")]
    InvalidSipAddress(String),

    #[error("No active call")]
    NoActiveCall,

    #[error("Audio device error: {0}")]
    AudioDeviceError(String),

    #[error("Configuration error: {0}")]
    ConfigurationError(String),

    #[error("Account not found: {0}")]
    AccountNotFound(String),

    #[error("Call not found: {0}")]
    CallNotFound(String),

    #[error("Audio device not found: {0}")]
    AudioDeviceNotFound(String),

    #[error("Subscription failed: {0}")]
    SubscriptionFailed(String),
}

impl Serialize for Error {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.to_string().as_ref())
    }
}
