use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, Runtime,
};

mod commands;
mod models;
mod error;

pub use models::*;
pub use error::{Error, Result};
use crate::commands::*;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_sip);

/// Access to the SIP plugin APIs for mobile platforms
pub struct SipPluginHandle<R: Runtime>(pub PluginHandle<R>);

impl<R: Runtime> SipPluginHandle<R> {
    pub fn register_from_storage(&self, server_override: Option<String>) -> Result<EmptyResponse> {
        #[derive(serde::Serialize)]
        struct Args {
            server_override: Option<String>,
        }
        self.0
            .run_mobile_plugin("registerFromStorage", Args { server_override })
            .map_err(Into::into)
    }

    pub fn unregister_all(&self) -> Result<EmptyResponse> {
        self.0
            .run_mobile_plugin("unregisterAll", ())
            .map_err(Into::into)
    }

    pub fn shutdown_core(&self) -> Result<EmptyResponse> {
        self.0
            .run_mobile_plugin("shutdownCore", ())
            .map_err(Into::into)
    }

    pub fn check_and_register_line(&self, line_number: String) -> Result<StringResponse> {
        #[derive(serde::Serialize)]
        struct Args {
            line_number: String,
        }
        self.0
            .run_mobile_plugin("checkAndRegisterLine", Args { line_number })
            .map_err(Into::into)
    }

    pub fn make_call(&self, number: String, line_username: Option<String>, display_name: Option<String>, with_video: bool) -> Result<BoolResponse> {
        #[derive(serde::Serialize)]
        struct Args {
            number: String,
            line_username: Option<String>,
            display_name: Option<String>,
            with_video: bool,
        }
        self.0
            .run_mobile_plugin("makeCall", Args { number, line_username, display_name, with_video })
            .map_err(Into::into)
    }

    pub fn request_registration_states(&self) -> Result<EmptyResponse> {
        self.0
            .run_mobile_plugin("requestRegistrationStates", ())
            .map_err(Into::into)
    }

    pub fn biometric_login(&self) -> Result<BiometricLoginResponse> {
        self.0
            .run_mobile_plugin("biometricLogin", ())
            .map_err(Into::into)
    }

    pub fn save_biometric_credentials(&self, email: String, password: String) -> Result<BoolResponse> {
        #[derive(serde::Serialize)]
        struct Args {
            email: String,
            password: String,
        }
        self.0
            .run_mobile_plugin("saveBiometricCredentials", Args { email, password })
            .map_err(Into::into)
    }

    pub fn has_biometric_credentials(&self) -> Result<BoolResponse> {
        self.0
            .run_mobile_plugin("hasBiometricCredentials", ())
            .map_err(Into::into)
    }

    pub fn clear_biometric_credentials(&self) -> Result<BoolResponse> {
        self.0
            .run_mobile_plugin("clearBiometricCredentials", ())
            .map_err(Into::into)
    }

    pub fn get_device_name(&self) -> Result<StringResponse> {
        self.0
            .run_mobile_plugin("getDeviceName", ())
            .map_err(Into::into)
    }
}

/// Extensions to access the SIP plugin APIs
pub trait SipPluginExt<R: Runtime> {
    fn sip_plugin(&self) -> &SipPluginHandle<R>;
}

impl<R: Runtime, T: Manager<R>> SipPluginExt<R> for T {
    fn sip_plugin(&self) -> &SipPluginHandle<R> {
        self.state::<SipPluginHandle<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("sip")
        .invoke_handler(tauri::generate_handler![
            init_core,
            register_from_storage,
            unregister_all,
            register_line,
            unregister_line,
            check_and_register_line,
            shutdown_core,
            make_call,
            biometric_login,
            save_biometric_credentials,
            has_biometric_credentials,
            clear_biometric_credentials,
            request_registration_states,
            get_device_name
        ])
        .setup(|app, api| {
            #[cfg(target_os = "ios")]
            {
                let handle = api.register_ios_plugin(init_plugin_sip)?;
                app.manage(SipPluginHandle(handle));
            }
            // Android doesn't need plugin registration - it uses LinphoneManager directly via JNI
            #[cfg(target_os = "android")]
            let _ = (app, api);
            Ok(())
        })
        .build()
}
