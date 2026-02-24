use crate::error::{Error, Result};
use crate::models::*;
use crate::video_capture_filter::set_frame_callback;
use bzip2::read::BzDecoder;
use parking_lot::RwLock;
use serde::de::DeserializeOwned;
use std::collections::HashMap;
use std::ffi::{CStr, CString};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use std::{env, ptr};
use tauri::ipc::Channel;
use tauri::{plugin::PluginApi, AppHandle, Emitter, Manager, Runtime};

#[allow(non_upper_case_globals)]
#[allow(non_camel_case_types)]
#[allow(non_snake_case)]
#[allow(dead_code)]
#[allow(clippy::all)]
pub(crate) mod ffi {

    #[cfg(target_os = "windows")]
    include!(concat!(env!("OUT_DIR"), "/bindings_win.rs"));

    #[cfg(target_os = "macos")]
    include!(concat!(env!("OUT_DIR"), "/bindings_macos.rs"));
}

#[cfg(target_os = "windows")]
extern "system" {
    fn SetDllDirectoryW(path: *const u16) -> i32;
}

static REGISTRATION_STATE_EMITTER: std::sync::OnceLock<
    Box<dyn Fn(RegistrationStateChangedEvent) + Send + Sync>,
> = std::sync::OnceLock::new();

static CALL_STATE_EMITTER: std::sync::OnceLock<Box<dyn Fn(Call) + Send + Sync>> =
    std::sync::OnceLock::new();

static CALL_ID_UPDATED_EMITTER: std::sync::OnceLock<Box<dyn Fn(CallIdUpdatedEvent) + Send + Sync>> =
    std::sync::OnceLock::new();

static LOG_MESSAGE_EMITTER: std::sync::OnceLock<Box<dyn Fn(LogMessage) + Send + Sync>> =
    std::sync::OnceLock::new();

static NOTIFY_EVENT_EMITTER: std::sync::OnceLock<Box<dyn Fn(NotifyEvent) + Send + Sync>> =
    std::sync::OnceLock::new();

static SUBSCRIPTION_STATE_EMITTER: std::sync::OnceLock<
    Box<dyn Fn(SubscriptionStateChangedEvent) + Send + Sync>,
> = std::sync::OnceLock::new();

static CONFERENCE_PARTICIPANT_ADDED_EMITTER: std::sync::OnceLock<
    Box<dyn Fn(ConferenceParticipant) + Send + Sync>,
> = std::sync::OnceLock::new();

static CONFERENCE_PARTICIPANT_REMOVED_EMITTER: std::sync::OnceLock<
    Box<dyn Fn(ConferenceParticipant) + Send + Sync>,
> = std::sync::OnceLock::new();

static CONFERENCE_STATE_CHANGED_EMITTER: std::sync::OnceLock<
    Box<dyn Fn(Conference) + Send + Sync>,
> = std::sync::OnceLock::new();

static REMOTE_VIDEO_FRAME_CHANNEL: RwLock<Option<Channel<VideoFrame>>> = RwLock::new(None);

static PREVIEW_VIDEO_FRAME_CHANNEL: RwLock<Option<Channel<VideoFrame>>> = RwLock::new(None);

#[cfg(target_os = "windows")]
fn export_root_certs(path: &Path) -> std::result::Result<(), Box<dyn std::error::Error>> {
    const CERT_STORE_PROV_SYSTEM_W: u32 = 10;
    const CERT_SYSTEM_STORE_CURRENT_USER: u32 = 0x00010000;
    const X509_ASN_ENCODING: u32 = 0x00000001;
    const PKCS_7_ASN_ENCODING: u32 = 0x00010000;

    #[link(name = "crypt32")]
    extern "system" {

        fn CertOpenStore(
            lpsz_store_provider: u32,
            dw_encoding_type: u32,
            h_crypt_prov: usize,
            dw_flags: u32,
            pv_para: *const u16,
        ) -> *mut std::ffi::c_void;

        fn CertEnumCertificatesInStore(
            h_cert_store: *mut std::ffi::c_void,
            p_prev_cert_context: *const std::ffi::c_void,
        ) -> *const CertContext;

        fn CertCloseStore(h_cert_store: *mut std::ffi::c_void, dw_flags: u32) -> i32;
    }

    #[repr(C)]
    struct CertContext {
        encoding_type: u32,
        encoded_cert: *const u8,
        encoded_cert_len: u32,
    }

    unsafe {
        let store_name: Vec<u16> = "ROOT\0".encode_utf16().collect();

        let store = CertOpenStore(
            CERT_STORE_PROV_SYSTEM_W,
            X509_ASN_ENCODING | PKCS_7_ASN_ENCODING,
            0,
            CERT_SYSTEM_STORE_CURRENT_USER,
            store_name.as_ptr(),
        );

        if store.is_null() {
            return Err("Failed to open certificate store".into());
        }

        let mut pem_data = String::new();

        let mut cert_ctx: *const CertContext = ptr::null();

        loop {
            cert_ctx = CertEnumCertificatesInStore(store, cert_ctx as *const _);

            if cert_ctx.is_null() {
                break;
            }

            let cert = &*cert_ctx;

            let der_bytes =
                std::slice::from_raw_parts(cert.encoded_cert, cert.encoded_cert_len as usize);

            use base64::{engine::general_purpose::STANDARD, Engine};

            let b64 = STANDARD.encode(der_bytes);

            pem_data.push_str("-----BEGIN CERTIFICATE-----\n");

            for chunk in b64.as_bytes().chunks(64) {
                pem_data.push_str(std::str::from_utf8(chunk).unwrap_or(""));
                pem_data.push('\n');
            }

            pem_data.push_str("-----END CERTIFICATE-----\n");
        }

        CertCloseStore(store, 0);

        let mut file = File::create(path)?;

        file.write_all(pem_data.as_bytes())?;

        Ok(())
    }
}

unsafe extern "C" fn on_account_registration_state_changed(
    _core: *mut ffi::LinphoneCore,
    _account: *mut ffi::LinphoneAccount,
    state: ffi::LinphoneRegistrationState,
    _message: *const std::os::raw::c_char,
) {
    let state_enum = match state {
        ffi::LinphoneRegistrationState::LinphoneRegistrationNone => RegistrationState::None,
        ffi::LinphoneRegistrationState::LinphoneRegistrationProgress => RegistrationState::Progress,
        ffi::LinphoneRegistrationState::LinphoneRegistrationOk => RegistrationState::Ok,
        ffi::LinphoneRegistrationState::LinphoneRegistrationCleared => RegistrationState::Cleared,
        ffi::LinphoneRegistrationState::LinphoneRegistrationFailed => RegistrationState::Failed,
        ffi::LinphoneRegistrationState::LinphoneRegistrationRefreshing => {
            RegistrationState::Refreshing
        }
    };

    let account_params = ffi::linphone_account_get_params(_account);

    let idkey_ptr = ffi::linphone_account_params_get_idkey(account_params);

    let idkey = if idkey_ptr.is_null() {
        String::new()
    } else {
        CStr::from_ptr(idkey_ptr).to_string_lossy().into_owned()
    };

    let event = RegistrationStateChangedEvent {
        idkey,
        state: state_enum,
    };

    if let Some(emitter) = REGISTRATION_STATE_EMITTER.get() {
        emitter(event);
    }
}

unsafe extern "C" fn on_call_state_changed(
    _core: *mut ffi::LinphoneCore,
    call: *mut ffi::LinphoneCall,
    state: ffi::LinphoneCallState,
    _message: *const std::os::raw::c_char,
) {
    let call_log = ffi::linphone_call_get_call_log(call);

    let call_id_ptr = ffi::linphone_call_log_get_call_id(call_log);

    let call_id = if call_id_ptr.is_null() {
        return;
    } else {
        CStr::from_ptr(call_id_ptr).to_string_lossy().into_owned()
    };

    let call_params = ffi::linphone_call_get_params(call);

    let account = if call_params.is_null() {
        return;
    } else {
        ffi::linphone_call_params_get_account(call_params)
    };

    let account_params = ffi::linphone_account_get_params(account);

    let idkey_ptr = ffi::linphone_account_params_get_idkey(account_params);

    let idkey = if idkey_ptr.is_null() {
        return;
    } else {
        CStr::from_ptr(idkey_ptr).to_string_lossy().into_owned()
    };

    let remote_addr = ffi::linphone_call_get_remote_address(call);

    let remote_address = if remote_addr.is_null() {
        return;
    } else {
        let addr_str = ffi::linphone_address_as_string(remote_addr);

        if addr_str.is_null() {
            return;
        } else {
            let result = CStr::from_ptr(addr_str).to_string_lossy().into_owned();

            ffi::bctbx_free(addr_str as *mut _);

            result
        }
    };

    let remote_params = ffi::linphone_call_get_remote_params(call);

    let asserted_identity = {
        let header_name = CString::new("P-Asserted-Identity").unwrap();

        if remote_params.is_null() {
            None
        } else {
            let header_ptr =
                ffi::linphone_call_params_get_custom_header(remote_params, header_name.as_ptr());

            if header_ptr.is_null() {
                None
            } else {
                Some(CStr::from_ptr(header_ptr).to_string_lossy().into_owned())
            }
        }
    };

    let remote_party = {
        let header_name = CString::new("Remote-Party-ID").unwrap();

        if remote_params.is_null() {
            None
        } else {
            let header_ptr =
                ffi::linphone_call_params_get_custom_header(remote_params, header_name.as_ptr());

            if header_ptr.is_null() {
                None
            } else {
                Some(CStr::from_ptr(header_ptr).to_string_lossy().into_owned())
            }
        }
    };

    let state_enum = match state {
        ffi::LinphoneCallState::LinphoneCallStateIdle => CallState::Idle,
        ffi::LinphoneCallState::LinphoneCallStateIncomingReceived => CallState::IncomingReceived,
        ffi::LinphoneCallState::LinphoneCallStatePushIncomingReceived => {
            CallState::PushIncomingReceived
        }
        ffi::LinphoneCallState::LinphoneCallStateOutgoingInit => CallState::OutgoingInit,
        ffi::LinphoneCallState::LinphoneCallStateOutgoingProgress => CallState::OutgoingProgress,
        ffi::LinphoneCallState::LinphoneCallStateOutgoingRinging => CallState::OutgoingRinging,
        ffi::LinphoneCallState::LinphoneCallStateOutgoingEarlyMedia => {
            CallState::OutgoingEarlyMedia
        }
        ffi::LinphoneCallState::LinphoneCallStateConnected => CallState::Connected,
        ffi::LinphoneCallState::LinphoneCallStateStreamsRunning => CallState::StreamsRunning,
        ffi::LinphoneCallState::LinphoneCallStatePausing => CallState::Pausing,
        ffi::LinphoneCallState::LinphoneCallStatePaused => CallState::Paused,
        ffi::LinphoneCallState::LinphoneCallStateResuming => CallState::Resuming,
        ffi::LinphoneCallState::LinphoneCallStateReferred => CallState::Referred,
        ffi::LinphoneCallState::LinphoneCallStateError => CallState::Error,
        ffi::LinphoneCallState::LinphoneCallStateEnd => CallState::End,
        ffi::LinphoneCallState::LinphoneCallStatePausedByRemote => CallState::PausedByRemote,
        ffi::LinphoneCallState::LinphoneCallStateUpdatedByRemote => CallState::UpdatedByRemote,
        ffi::LinphoneCallState::LinphoneCallStateIncomingEarlyMedia => {
            CallState::IncomingEarlyMedia
        }
        ffi::LinphoneCallState::LinphoneCallStateUpdating => CallState::Updating,
        ffi::LinphoneCallState::LinphoneCallStateReleased => CallState::Released,
        ffi::LinphoneCallState::LinphoneCallStateEarlyUpdatedByRemote => {
            CallState::EarlyUpdatedByRemote
        }
        ffi::LinphoneCallState::LinphoneCallStateEarlyUpdating => CallState::EarlyUpdating,
    };

    let dir = ffi::linphone_call_get_dir(call);

    let direction = match dir {
        ffi::LinphoneCallDir::LinphoneCallOutgoing => CallDirection::Outgoing,
        ffi::LinphoneCallDir::LinphoneCallIncoming => CallDirection::Incoming,
    };

    let current_params = ffi::linphone_call_get_current_params(call);

    let video_enabled = if !current_params.is_null() {
        ffi::linphone_call_params_video_enabled(current_params) != 0
    } else {
        false
    };

    let microphone_gain = ffi::linphone_call_get_microphone_volume_gain(call);

    let speaker_gain = ffi::linphone_call_get_speaker_volume_gain(call);

    let in_conference = ffi::linphone_call_is_in_conference(call) != 0;

    let event = Call {
        call_id,
        idkey,
        remote_address,
        asserted_identity,
        remote_party,
        state: state_enum,
        direction,
        video_enabled,
        microphone_gain,
        speaker_gain,
        in_conference,
    };

    if let Some(emitter) = CALL_STATE_EMITTER.get() {
        emitter(event);
    }
}

unsafe extern "C" fn on_call_id_updated(
    _core: *mut ffi::LinphoneCore,
    previous_call_id: *const std::os::raw::c_char,
    current_call_id: *const std::os::raw::c_char,
) {
    let event = CallIdUpdatedEvent {
        previous_call_id: CStr::from_ptr(previous_call_id)
            .to_string_lossy()
            .into_owned(),
        current_call_id: CStr::from_ptr(current_call_id)
            .to_string_lossy()
            .into_owned(),
    };

    if let Some(emitter) = CALL_ID_UPDATED_EMITTER.get() {
        emitter(event);
    }
}

unsafe extern "C" fn on_log_message_written(
    _log_service: *mut ffi::LinphoneLoggingService,
    domain: *const std::os::raw::c_char,
    level: ffi::LinphoneLogLevel,
    message: *const std::os::raw::c_char,
) {
    let domain_str = if domain.is_null() {
        "linphone"
    } else {
        CStr::from_ptr(domain).to_str().unwrap_or("linphone")
    };

    let message_str = if message.is_null() {
        return;
    } else {
        CStr::from_ptr(message).to_string_lossy()
    };

    let log_level = match level {
        ffi::LinphoneLogLevel::LinphoneLogLevelDebug => {
            log::debug!(target: domain_str, "{}", message_str);
            LogLevel::Debug
        }
        ffi::LinphoneLogLevel::LinphoneLogLevelTrace => {
            log::trace!(target: domain_str, "{}", message_str);
            LogLevel::Trace
        }
        ffi::LinphoneLogLevel::LinphoneLogLevelMessage => {
            log::info!(target: domain_str, "{}", message_str);
            LogLevel::Message
        }
        ffi::LinphoneLogLevel::LinphoneLogLevelWarning => {
            log::warn!(target: domain_str, "{}", message_str);
            LogLevel::Warning
        }
        ffi::LinphoneLogLevel::LinphoneLogLevelError => {
            log::error!(target: domain_str, "{}", message_str);
            LogLevel::Error
        }
        ffi::LinphoneLogLevel::LinphoneLogLevelFatal => {
            log::error!(target: domain_str, "[FATAL] {}", message_str);
            LogLevel::Fatal
        }
    };

    if let Some(emitter) = LOG_MESSAGE_EMITTER.get() {
        emitter(LogMessage {
            level: log_level,
            message: message_str.into_owned(),
        });
    }
}

unsafe extern "C" fn on_notify_received(
    event: *mut ffi::LinphoneEvent,
    content: *const ffi::LinphoneContent,
) {
    if event.is_null() {
        return;
    }

    let event_name_ptr = ffi::linphone_event_get_name(event);

    let event_name = if event_name_ptr.is_null() {
        String::new()
    } else {
        CStr::from_ptr(event_name_ptr)
            .to_string_lossy()
            .into_owned()
    };

    let resource = ffi::linphone_event_get_resource(event);

    let uri = if resource.is_null() {
        String::new()
    } else {
        let addr_str = ffi::linphone_address_as_string(resource);

        if addr_str.is_null() {
            String::new()
        } else {
            let result = CStr::from_ptr(addr_str).to_string_lossy().into_owned();
            ffi::bctbx_free(addr_str as *mut _);
            result
        }
    };

    let (content_type, body) = if content.is_null() {
        (None, None)
    } else {
        let type_ptr = ffi::linphone_content_get_type(content);

        let subtype_ptr = ffi::linphone_content_get_subtype(content);

        let content_type = if !type_ptr.is_null() && !subtype_ptr.is_null() {
            let type_str = CStr::from_ptr(type_ptr).to_string_lossy();

            let subtype_str = CStr::from_ptr(subtype_ptr).to_string_lossy();

            Some(format!("{}/{}", type_str, subtype_str))
        } else {
            None
        };

        let body_ptr = ffi::linphone_content_get_utf8_text(content);

        let body = if body_ptr.is_null() {
            None
        } else {
            Some(CStr::from_ptr(body_ptr).to_string_lossy().into_owned())
        };

        (content_type, body)
    };

    if let Some(emitter) = NOTIFY_EVENT_EMITTER.get() {
        emitter(NotifyEvent {
            event: event_name,
            uri,
            content_type,
            body,
        });
    }
}

unsafe extern "C" fn on_subscribe_state_changed(
    event: *mut ffi::LinphoneEvent,
    state: ffi::LinphoneSubscriptionState,
) {
    if event.is_null() {
        return;
    }

    let event_name_ptr = ffi::linphone_event_get_name(event);

    let event_name = if event_name_ptr.is_null() {
        String::new()
    } else {
        CStr::from_ptr(event_name_ptr)
            .to_string_lossy()
            .into_owned()
    };

    let resource = ffi::linphone_event_get_resource(event);

    let uri = if resource.is_null() {
        String::new()
    } else {
        let addr_str = ffi::linphone_address_as_string(resource);

        if addr_str.is_null() {
            String::new()
        } else {
            let result = CStr::from_ptr(addr_str).to_string_lossy().into_owned();
            ffi::bctbx_free(addr_str as *mut _);
            result
        }
    };

    let state_enum = match state {
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionNone => SubscriptionState::None,
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionOutgoingProgress => {
            SubscriptionState::OutgoingProgress
        }
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionIncomingReceived => {
            SubscriptionState::IncomingReceived
        }
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionPending => SubscriptionState::Pending,
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionActive => SubscriptionState::Active,
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionTerminated => {
            SubscriptionState::Terminated
        }
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionError => SubscriptionState::Error,
        ffi::LinphoneSubscriptionState::LinphoneSubscriptionExpiring => SubscriptionState::Expiring,
    };

    if let Some(emitter) = SUBSCRIPTION_STATE_EMITTER.get() {
        emitter(SubscriptionStateChangedEvent {
            uri,
            event: event_name,
            state: state_enum,
        });
    }
}

unsafe extern "C" fn on_conference_participant_added(
    _conference: *mut ffi::LinphoneConference,
    participant: *mut ffi::LinphoneParticipant,
) {
    if participant.is_null() {
        return;
    }

    let address = ffi::linphone_participant_get_address(participant);

    if address.is_null() {
        return;
    }

    let addr_str = ffi::linphone_address_as_string(address);

    if addr_str.is_null() {
        return;
    }

    if let Some(emitter) = CONFERENCE_PARTICIPANT_ADDED_EMITTER.get() {
        emitter(ConferenceParticipant {
            address: CStr::from_ptr(addr_str).to_string_lossy().into_owned(),
        });
    }

    ffi::bctbx_free(addr_str as *mut _);
}

unsafe extern "C" fn on_conference_participant_removed(
    _conference: *mut ffi::LinphoneConference,
    participant: *const ffi::LinphoneParticipant,
) {
    if participant.is_null() {
        return;
    }

    let address = ffi::linphone_participant_get_address(participant);

    if address.is_null() {
        return;
    }

    let addr_str = ffi::linphone_address_as_string(address);

    if addr_str.is_null() {
        return;
    }

    if let Some(emitter) = CONFERENCE_PARTICIPANT_ADDED_EMITTER.get() {
        emitter(ConferenceParticipant {
            address: CStr::from_ptr(addr_str).to_string_lossy().into_owned(),
        });
    }

    ffi::bctbx_free(addr_str as *mut _);
}

unsafe extern "C" fn on_conference_state_changed(
    conference: *mut ffi::LinphoneConference,
    state: ffi::LinphoneConferenceState,
) {
    let state_enum = match state {
        ffi::LinphoneConferenceState::LinphoneConferenceStateNone => ConferenceState::None,
        ffi::LinphoneConferenceState::LinphoneConferenceStateInstantiated => {
            ConferenceState::Instantiated
        }
        ffi::LinphoneConferenceState::LinphoneConferenceStateCreationPending => {
            ConferenceState::CreationPending
        }
        ffi::LinphoneConferenceState::LinphoneConferenceStateCreated => ConferenceState::Created,
        ffi::LinphoneConferenceState::LinphoneConferenceStateCreationFailed => {
            ConferenceState::CreationFailed
        }
        ffi::LinphoneConferenceState::LinphoneConferenceStateTerminationPending => {
            ConferenceState::TerminationPending
        }
        ffi::LinphoneConferenceState::LinphoneConferenceStateTerminated => {
            ConferenceState::Terminated
        }
        ffi::LinphoneConferenceState::LinphoneConferenceStateTerminationFailed => {
            ConferenceState::TerminationFailed
        }
        ffi::LinphoneConferenceState::LinphoneConferenceStateDeleted => ConferenceState::Deleted,
    };

    let microphone_muted = ffi::linphone_conference_get_microphone_muted(conference) != 0;

    let core = ffi::linphone_conference_get_core(conference);

    let in_conference = if !core.is_null() {
        ffi::linphone_core_is_in_conference(core) != 0
    } else {
        false
    };

    if let Some(emitter) = CONFERENCE_STATE_CHANGED_EMITTER.get() {
        emitter(Conference {
            state: state_enum,
            microphone_muted,
            in_conference,
        });
    }
}

struct LinphoneAdapter {
    core: *mut ffi::LinphoneCore,
    factory: *mut ffi::LinphoneFactory,
    running: AtomicBool,
    core_lock: parking_lot::Mutex<()>,
    subscriptions: parking_lot::Mutex<HashMap<String, *mut ffi::LinphoneEvent>>,
}

unsafe impl Send for LinphoneAdapter {}

unsafe impl Sync for LinphoneAdapter {}

impl Drop for LinphoneAdapter {
    fn drop(&mut self) {
        self.stop()
    }
}

impl LinphoneAdapter {
    fn new<R: Runtime>(app: &AppHandle<R>) -> Result<Self> {
        let app_data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| Error::ConfigurationError(format!("Failed to get app data dir: {}", e)))?;

        unsafe {
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::ffi::OsStrExt;
                let wide: Vec<u16> = app_data_dir
                    .as_os_str()
                    .encode_wide()
                    .chain(std::iter::once(0))
                    .collect();
                SetDllDirectoryW(wide.as_ptr());
            }

            let factory = ffi::linphone_factory_get();

            if factory.is_null() {
                return Err(Error::InitializationFailed(
                    "Failed to get Linphone factory".to_string(),
                ));
            }

            let log_service = ffi::linphone_logging_service_get();

            let log_cbs = ffi::linphone_factory_create_logging_service_cbs(factory);

            ffi::linphone_logging_service_cbs_set_log_message_written(
                log_cbs,
                Some(on_log_message_written),
            );

            ffi::linphone_logging_service_add_callbacks(log_service, log_cbs);

            ffi::linphone_logging_service_set_log_level(
                log_service,
                ffi::LinphoneLogLevel::LinphoneLogLevelMessage,
            );

            if let Ok(exe_path) = env::current_exe() {
                if let Some(exe_dir) = exe_path.parent() {
                    let share_dir = exe_dir.join("share");

                    if share_dir.exists() {
                        let share_path = share_dir.to_string_lossy();

                        let share_cstr = CString::new(share_path.as_ref()).unwrap_or_default();

                        ffi::linphone_factory_set_top_resources_dir(factory, share_cstr.as_ptr());
                    }

                    let plugins_dir = exe_dir.join("mediastreamer").join("plugins");

                    if plugins_dir.exists() {
                        let plugins_cstr = CString::new(plugins_dir.to_string_lossy().as_ref())
                            .unwrap_or_default();

                        ffi::linphone_factory_set_msplugins_dir(factory, plugins_cstr.as_ptr());
                    }
                }
            }

            let cbs = ffi::linphone_factory_create_core_cbs(factory);

            if cbs.is_null() {
                return Err(Error::InitializationFailed(
                    "Failed to create core callbacks".to_string(),
                ));
            }

            ffi::linphone_core_cbs_set_account_registration_state_changed(
                cbs,
                Some(on_account_registration_state_changed),
            );

            ffi::linphone_core_cbs_set_call_state_changed(cbs, Some(on_call_state_changed));

            ffi::linphone_core_cbs_set_call_id_updated(cbs, Some(on_call_id_updated));

            let core =
                ffi::linphone_factory_create_core(factory, cbs, ptr::null(), ptr::null_mut());

            let ua_cstr = CString::new(format!("visx-{}", env::consts::OS)).unwrap();

            let version_cstr = CString::new(app.package_info().version.to_string()).unwrap();

            ffi::linphone_core_set_user_agent(core, ua_cstr.as_ptr(), version_cstr.as_ptr());

            crate::video_capture_filter::register_frame_capture_filter(core);

            set_frame_callback(|frame: VideoFrame| {
                let channel = match frame.source {
                    VideoFrameSource::Remote => REMOTE_VIDEO_FRAME_CHANNEL.read(),
                    VideoFrameSource::Preview => PREVIEW_VIDEO_FRAME_CHANNEL.read(),
                };
                if let Some(ch) = channel.as_ref() {
                    let _ = ch.send(frame);
                }
            });

            let display_filter = CString::new("MSFrameCapture").unwrap();

            ffi::linphone_core_set_video_display_filter(core, display_filter.as_ptr());

            ffi::linphone_core_set_native_video_window_id(core, -1i64 as *mut _);

            ffi::linphone_core_set_native_preview_window_id(core, -1i64 as *mut _);

            ffi::linphone_core_enable_video_capture(core, 1);

            ffi::linphone_core_enable_video_display(core, 1);

            let video_activation_policy =
                ffi::linphone_factory_create_video_activation_policy(factory);

            ffi::linphone_video_activation_policy_set_automatically_initiate(
                video_activation_policy,
                0,
            );

            ffi::linphone_video_activation_policy_set_automatically_accept(
                video_activation_policy,
                0,
            );

            ffi::linphone_core_set_video_activation_policy(core, video_activation_policy);

            ffi::linphone_video_activation_policy_unref(video_activation_policy);

            ffi::linphone_core_reload_sound_devices(core);

            ffi::linphone_core_reload_video_devices(core);

            if let Ok(exe_path) = env::current_exe() {
                if let Some(exe_dir) = exe_path.parent() {
                    let ring_file = exe_dir.join("ringtone.wav");

                    if ring_file.exists() {
                        let ring_cstr =
                            CString::new(ring_file.to_string_lossy().as_ref()).unwrap_or_default();

                        ffi::linphone_core_set_ring(core, ring_cstr.as_ptr());
                    }
                }
            }

            #[cfg(target_os = "windows")]
            {
                let ca_path = app_data_dir.join("root.pem");

                if export_root_certs(&ca_path).is_ok() {
                    let ca_cstr =
                        CString::new(ca_path.to_string_lossy().as_ref()).unwrap_or_default();
                    ffi::linphone_core_set_root_ca(core, ca_cstr.as_ptr());
                }
            }

            ffi::linphone_core_enable_call_tone_indications(core, 0);

            ffi::linphone_core_start(core);

            let linphone_adapter = Self {
                core,
                factory,
                running: AtomicBool::new(false),
                core_lock: parking_lot::Mutex::new(()),
                subscriptions: parking_lot::Mutex::new(HashMap::new()),
            };

            Ok(linphone_adapter)
        }
    }

    fn register(
        &self,
        id: &str,
        domain: &str,
        username: &str,
        password: &str,
        server: &str,
        expires: i32,
        transport: TransportType,
        port: i32,
    ) -> Result<RegistrationState> {
        let _lock = self.core_lock.lock();

        unsafe {
            let idkey_cstr =
                CString::new(id).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let identity = format!("sip:{}@{}", username, domain);

            let identity_cstr = CString::new(identity.clone())
                .map_err(|e| Error::InvalidSipAddress(e.to_string()))?;

            let identity_address =
                ffi::linphone_factory_create_address(self.factory, identity_cstr.as_ptr());

            if identity_address.is_null() {
                return Err(Error::InvalidSipAddress(identity));
            }

            ffi::linphone_address_set_port(identity_address, port);

            let server = format!("sip:{}", server);

            let server_cstr = CString::new(server.clone())
                .map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let server_address =
                ffi::linphone_factory_create_address(self.factory, server_cstr.as_ptr());

            if server_address.is_null() {
                return Err(Error::InvalidSipAddress(server));
            }

            let ffi_transport = match transport {
                TransportType::Udp => ffi::LinphoneTransportType::LinphoneTransportUdp,
                TransportType::Tcp => ffi::LinphoneTransportType::LinphoneTransportTcp,
                TransportType::Tls => ffi::LinphoneTransportType::LinphoneTransportTls,
            };

            ffi::linphone_address_set_transport(server_address, ffi_transport);

            ffi::linphone_address_set_port(server_address, port);

            let account_params = ffi::linphone_core_create_account_params(self.core);

            ffi::linphone_account_params_set_idkey(account_params, idkey_cstr.as_ptr());

            ffi::linphone_account_params_set_register_enabled(account_params, 1);

            ffi::linphone_account_params_set_expires(account_params, expires);

            ffi::linphone_account_params_set_identity_address(account_params, identity_address);

            ffi::linphone_account_params_set_server_address(account_params, server_address);

            ffi::linphone_account_params_set_avpf_mode(
                account_params,
                ffi::_LinphoneAVPFMode::LinphoneAVPFEnabled,
            );

            let username_cstr =
                CString::new(username).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let password_cstr =
                CString::new(password).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let domain_cstr =
                CString::new(domain).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let mut account =
                ffi::linphone_core_get_account_by_idkey(self.core, idkey_cstr.as_ptr());

            let mut should_unref_account = false;

            if !account.is_null() {
                ffi::linphone_account_set_params(account, account_params);
            } else {
                account = ffi::linphone_core_create_account(self.core, account_params);

                ffi::linphone_core_add_account(self.core, account);

                should_unref_account = true;
            }

            if ffi::linphone_account_find_auth_info(account).is_null() {
                let auth_info = ffi::linphone_factory_create_auth_info(
                    self.factory,
                    username_cstr.as_ptr(),
                    ptr::null(),
                    password_cstr.as_ptr(),
                    ptr::null(),
                    ptr::null(),
                    domain_cstr.as_ptr(),
                );

                ffi::linphone_core_add_auth_info(self.core, auth_info);

                ffi::linphone_auth_info_unref(auth_info);
            }

            ffi::linphone_address_unref(identity_address);

            ffi::linphone_address_unref(server_address);

            ffi::linphone_account_params_unref(account_params);

            let state = ffi::linphone_account_get_state(account);

            if should_unref_account {
                ffi::linphone_account_unref(account);
            }

            Ok(Self::convert_registration_state(state))
        }
    }

    fn unregister(&self, id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let idkey_cstr =
                CString::new(id).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let account = ffi::linphone_core_get_account_by_idkey(self.core, idkey_cstr.as_ptr());

            if account.is_null() {
                return Err(Error::AccountNotFound(id.to_string()));
            }

            let auth_info = ffi::linphone_account_find_auth_info(account);

            if !auth_info.is_null() {
                ffi::linphone_core_remove_auth_info(self.core, auth_info);
            }

            ffi::linphone_core_remove_account(self.core, account);

            Ok(())
        }
    }

    fn call(&self, id: &str, uri: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let idkey_cstr =
                CString::new(id).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let account = ffi::linphone_core_get_account_by_idkey(self.core, idkey_cstr.as_ptr());

            if account.is_null() {
                return Err(Error::AccountNotFound(id.to_string()));
            }

            let uri_cstr =
                CString::new(uri).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let remote_address =
                ffi::linphone_factory_create_address(self.factory, uri_cstr.as_ptr());

            if remote_address.is_null() {
                return Err(Error::InvalidSipAddress(uri.to_string()));
            }

            ffi::linphone_address_set_port(remote_address, 6060);

            let call_params = ffi::linphone_core_create_call_params(self.core, ptr::null_mut());

            ffi::linphone_call_params_set_account(call_params, account);

            ffi::linphone_core_invite_address_with_params(self.core, remote_address, call_params);

            ffi::linphone_address_unref(remote_address);

            ffi::linphone_call_params_unref(call_params);

            Ok(())
        }
    }

    fn accept(&self, call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            ffi::linphone_call_accept(call);

            Ok(())
        }
    }

    fn decline(&self, call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            let state = ffi::linphone_call_get_state(call);

            if state == ffi::LinphoneCallState::LinphoneCallStateIncomingReceived
                || state == ffi::LinphoneCallState::LinphoneCallStateIncomingEarlyMedia
            {
                ffi::linphone_call_decline(call, ffi::LinphoneReason::LinphoneReasonDeclined);
            }

            Ok(())
        }
    }

    fn terminate(&self, call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            ffi::linphone_call_terminate(call);

            Ok(())
        }
    }

    fn pause(&self, call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            let state = ffi::linphone_call_get_state(call);

            if state != ffi::LinphoneCallState::LinphoneCallStatePaused {
                ffi::linphone_call_pause(call);
            }

            Ok(())
        }
    }

    fn resume(&self, call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            let state = ffi::linphone_call_get_state(call);

            if state == ffi::LinphoneCallState::LinphoneCallStatePaused {
                ffi::linphone_call_resume(call);
            }

            Ok(())
        }
    }

    fn get_audio_devices(&self) -> Vec<AudioDevice> {
        let _lock = self.core_lock.lock();

        unsafe {
            ffi::linphone_core_reload_sound_devices(self.core);

            let mut devices = Vec::new();

            let device_list = ffi::linphone_core_get_extended_audio_devices(self.core);

            if device_list.is_null() {
                return devices;
            }

            let mut current = device_list;

            while !current.is_null() {
                let device = (*current).data as *mut ffi::LinphoneAudioDevice;

                let id_ptr = ffi::linphone_audio_device_get_id(device);

                let id = if id_ptr.is_null() {
                    String::new()
                } else {
                    CStr::from_ptr(id_ptr).to_string_lossy().into_owned()
                };

                let name_ptr = ffi::linphone_audio_device_get_device_name(device);

                let name = if name_ptr.is_null() {
                    String::new()
                } else {
                    CStr::from_ptr(name_ptr).to_string_lossy().into_owned()
                };

                let device_type = match ffi::linphone_audio_device_get_type(device) {
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeMicrophone => {
                        AudioDeviceType::Microphone
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeEarpiece => {
                        AudioDeviceType::Earpiece
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeSpeaker => {
                        AudioDeviceType::Speaker
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeBluetooth => {
                        AudioDeviceType::Bluetooth
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeBluetoothA2DP => {
                        AudioDeviceType::BluetoothA2dp
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeTelephony => {
                        AudioDeviceType::Telephony
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeAuxLine => {
                        AudioDeviceType::AuxLine
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeGenericUsb => {
                        AudioDeviceType::GenericUsb
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeHeadset => {
                        AudioDeviceType::Headset
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeHeadphones => {
                        AudioDeviceType::Headphones
                    }
                    ffi::LinphoneAudioDeviceType::LinphoneAudioDeviceTypeHearingAid => {
                        AudioDeviceType::HearingAid
                    }
                    _ => AudioDeviceType::Unknown,
                };

                let capabilities = match ffi::linphone_audio_device_get_capabilities(device) {
                    ffi::LinphoneAudioDeviceCapabilities::LinphoneAudioDeviceCapabilityRecord => {
                        AudioDeviceCapabilities::Record
                    }
                    ffi::LinphoneAudioDeviceCapabilities::LinphoneAudioDeviceCapabilityPlay => {
                        AudioDeviceCapabilities::Play
                    }
                    _ => AudioDeviceCapabilities::All,
                };

                devices.push(AudioDevice {
                    id,
                    name,
                    device_type,
                    capabilities,
                });

                current = (*current).next;
            }

            ffi::bctbx_free(device_list as *mut _);

            devices
        }
    }

    fn set_input_audio_device(&self, device_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let device = self
                .find_audio_device_by_id(device_id)
                .ok_or_else(|| Error::AudioDeviceNotFound(device_id.to_string()))?;

            ffi::linphone_core_set_default_input_audio_device(self.core, device);

            ffi::linphone_core_set_input_audio_device(self.core, device);

            Ok(())
        }
    }

    fn set_output_audio_device(&self, device_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let device = self
                .find_audio_device_by_id(device_id)
                .ok_or_else(|| Error::AudioDeviceNotFound(device_id.to_string()))?;

            ffi::linphone_core_set_default_output_audio_device(self.core, device);

            ffi::linphone_core_set_output_audio_device(self.core, device);

            Ok(())
        }
    }

    fn set_ringer_device(&self, device_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let device_cstr =
                CString::new(device_id).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            ffi::linphone_core_set_ringer_device(self.core, device_cstr.as_ptr());

            Ok(())
        }
    }

    fn get_video_devices(&self) -> Vec<String> {
        let _lock = self.core_lock.lock();

        unsafe {
            ffi::linphone_core_reload_video_devices(self.core);

            let mut devices = Vec::new();

            let device_list = ffi::linphone_core_get_video_devices_list(self.core);

            if device_list.is_null() {
                return devices;
            }

            let mut current = device_list;

            while !current.is_null() {
                let name_ptr = (*current).data as *const std::os::raw::c_char;

                if !name_ptr.is_null() {
                    let name = CStr::from_ptr(name_ptr).to_string_lossy().into_owned();
                    devices.push(name);
                }

                current = (*current).next;
            }

            devices
        }
    }

    fn set_video_device(&self, name: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let device_cstr =
                CString::new(name).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            ffi::linphone_core_set_video_device(self.core, device_cstr.as_ptr());

            Ok(())
        }
    }

    fn set_ipv6_enabled(&self, enabled: bool) {
        let _lock = self.core_lock.lock();

        unsafe {
            ffi::linphone_core_enable_ipv6(self.core, if enabled { 1 } else { 0 });
        }
    }

    fn get_audio_codecs(&self) -> Vec<Codec> {
        let _lock = self.core_lock.lock();

        unsafe {
            let mut codecs = Vec::new();

            let codec_list = ffi::linphone_core_get_audio_payload_types(self.core);

            if codec_list.is_null() {
                return codecs;
            }

            let mut current = codec_list;

            while !current.is_null() {
                let payload = (*current).data as *mut ffi::LinphonePayloadType;

                if !payload.is_null() {
                    let mime_ptr = ffi::linphone_payload_type_get_mime_type(payload);

                    let mime_type = if mime_ptr.is_null() {
                        String::new()
                    } else {
                        CStr::from_ptr(mime_ptr).to_string_lossy().into_owned()
                    };

                    let clock_rate = ffi::linphone_payload_type_get_clock_rate(payload);

                    let channels = ffi::linphone_payload_type_get_channels(payload);

                    let enabled = ffi::linphone_payload_type_enabled(payload) != 0;

                    codecs.push(Codec {
                        mime_type,
                        clock_rate,
                        channels,
                        enabled,
                    });
                }

                current = (*current).next;
            }

            ffi::bctbx_list_free(codec_list);

            codecs
        }
    }

    fn get_video_codecs(&self) -> Vec<Codec> {
        let _lock = self.core_lock.lock();

        unsafe {
            let mut codecs = Vec::new();

            let codec_list = ffi::linphone_core_get_video_payload_types(self.core);

            if codec_list.is_null() {
                return codecs;
            }

            let mut current = codec_list;

            while !current.is_null() {
                let payload = (*current).data as *mut ffi::LinphonePayloadType;

                if !payload.is_null() {
                    let mime_ptr = ffi::linphone_payload_type_get_mime_type(payload);

                    let mime_type = if mime_ptr.is_null() {
                        String::new()
                    } else {
                        CStr::from_ptr(mime_ptr).to_string_lossy().into_owned()
                    };

                    let clock_rate = ffi::linphone_payload_type_get_clock_rate(payload);

                    let channels = ffi::linphone_payload_type_get_channels(payload);

                    let enabled = ffi::linphone_payload_type_enabled(payload) != 0;

                    codecs.push(Codec {
                        mime_type,
                        clock_rate,
                        channels,
                        enabled,
                    });
                }

                current = (*current).next;
            }

            ffi::bctbx_list_free(codec_list);

            codecs
        }
    }

    fn set_audio_codecs(&self, codecs: &[Codec]) {
        let _lock = self.core_lock.lock();

        unsafe {
            let codec_list = ffi::linphone_core_get_audio_payload_types(self.core);

            if codec_list.is_null() {
                return;
            }

            let mut new_list: *mut ffi::bctbx_list_t = ptr::null_mut();

            for codec in codecs {
                let mut current = codec_list;

                while !current.is_null() {
                    let payload = (*current).data as *mut ffi::LinphonePayloadType;

                    if !payload.is_null() {
                        let mime_ptr = ffi::linphone_payload_type_get_mime_type(payload);

                        if !mime_ptr.is_null() {
                            let mime_type = CStr::from_ptr(mime_ptr).to_string_lossy();

                            let clock_rate = ffi::linphone_payload_type_get_clock_rate(payload);

                            if mime_type == codec.mime_type && clock_rate == codec.clock_rate {
                                ffi::linphone_payload_type_enable(
                                    payload,
                                    if codec.enabled { 1 } else { 0 },
                                );

                                ffi::linphone_payload_type_ref(payload);

                                new_list = ffi::bctbx_list_append(new_list, payload as *mut _);

                                break;
                            }
                        }
                    }

                    current = (*current).next;
                }
            }

            ffi::linphone_core_set_audio_payload_types(self.core, new_list);

            let mut current = codec_list;

            while !current.is_null() {
                let payload = (*current).data as *mut ffi::LinphonePayloadType;

                if !payload.is_null() {
                    ffi::linphone_payload_type_unref(payload);
                }

                current = (*current).next;
            }

            ffi::bctbx_list_free(codec_list);
        }
    }

    fn set_video_codecs(&self, codecs: &[Codec]) {
        let _lock = self.core_lock.lock();

        unsafe {
            let codec_list = ffi::linphone_core_get_video_payload_types(self.core);

            if codec_list.is_null() {
                return;
            }

            let mut new_list: *mut ffi::bctbx_list_t = ptr::null_mut();

            for codec in codecs {
                let mut current = codec_list;

                while !current.is_null() {
                    let payload = (*current).data as *mut ffi::LinphonePayloadType;

                    if !payload.is_null() {
                        let mime_ptr = ffi::linphone_payload_type_get_mime_type(payload);

                        if !mime_ptr.is_null() {
                            let mime_type = CStr::from_ptr(mime_ptr).to_string_lossy();

                            let clock_rate = ffi::linphone_payload_type_get_clock_rate(payload);

                            if mime_type == codec.mime_type && clock_rate == codec.clock_rate {
                                ffi::linphone_payload_type_enable(
                                    payload,
                                    if codec.enabled { 1 } else { 0 },
                                );

                                ffi::linphone_payload_type_ref(payload);

                                new_list = ffi::bctbx_list_append(new_list, payload as *mut _);

                                break;
                            }
                        }
                    }

                    current = (*current).next;
                }
            }

            ffi::linphone_core_set_video_payload_types(self.core, new_list);

            let mut current = codec_list;

            while !current.is_null() {
                let payload = (*current).data as *mut ffi::LinphonePayloadType;

                if !payload.is_null() {
                    ffi::linphone_payload_type_unref(payload);
                }

                current = (*current).next;
            }

            ffi::bctbx_list_free(codec_list);
        }
    }

    fn reload_ms_plugins(&self) {
        let _lock = self.core_lock.lock();

        unsafe {
            ffi::linphone_core_reload_ms_plugins(self.core, ptr::null());
        }
    }

    fn set_microphone_muted(&self, call_id: &str, muted: bool) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            ffi::linphone_call_set_microphone_muted(call, if muted { 1 } else { 0 });

            Ok(())
        }
    }

    fn set_microphone_volume_gain(&self, call_id: &str, level: f32) -> Result<()> {
        let _lock = self.core_lock.lock();

        let level = level.clamp(0.0, 1.0);

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            ffi::linphone_call_set_microphone_volume_gain(call, level);

            Ok(())
        }
    }

    fn set_speaker_volume_gain(&self, call_id: &str, level: f32) -> Result<()> {
        let _lock = self.core_lock.lock();

        let level = level.clamp(0.0, 1.0);

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            ffi::linphone_call_set_speaker_volume_gain(call, level);

            Ok(())
        }
    }

    fn send_dtmf(&self, call_id: &str, digit: char) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            ffi::linphone_call_send_dtmf(call, digit as i8);

            Ok(())
        }
    }

    fn get_calls(&self) -> Vec<Call> {
        let _lock = self.core_lock.lock();

        unsafe {
            let mut calls = Vec::new();

            let call_list = ffi::linphone_core_get_calls(self.core);

            if call_list.is_null() {
                return calls;
            }

            let mut current = call_list;

            while !current.is_null() {
                let call = (*current).data as *mut ffi::LinphoneCall;

                let call_log = ffi::linphone_call_get_call_log(call);

                let call_id_ptr = ffi::linphone_call_log_get_call_id(call_log);

                let call_id = if call_id_ptr.is_null() {
                    current = (*current).next;
                    continue;
                } else {
                    CStr::from_ptr(call_id_ptr).to_string_lossy().into_owned()
                };

                let call_params = ffi::linphone_call_get_params(call);

                let account = if call_params.is_null() {
                    current = (*current).next;
                    continue;
                } else {
                    ffi::linphone_call_params_get_account(call_params)
                };

                let account_params = ffi::linphone_account_get_params(account);

                let idkey_ptr = ffi::linphone_account_params_get_idkey(account_params);

                let idkey = if idkey_ptr.is_null() {
                    current = (*current).next;
                    continue;
                } else {
                    CStr::from_ptr(idkey_ptr).to_string_lossy().into_owned()
                };

                let remote_addr = ffi::linphone_call_get_remote_address(call);

                let remote_address = if remote_addr.is_null() {
                    current = (*current).next;
                    continue;
                } else {
                    let addr_str = ffi::linphone_address_as_string(remote_addr);

                    if addr_str.is_null() {
                        current = (*current).next;
                        continue;
                    } else {
                        let result = CStr::from_ptr(addr_str).to_string_lossy().into_owned();
                        ffi::bctbx_free(addr_str as *mut _);
                        result
                    }
                };

                let remote_params = ffi::linphone_call_get_remote_params(call);

                let asserted_identity = {
                    let header_name = CString::new("P-Asserted-Identity").unwrap();

                    if remote_params.is_null() {
                        None
                    } else {
                        let header_ptr = ffi::linphone_call_params_get_custom_header(
                            remote_params,
                            header_name.as_ptr(),
                        );

                        if header_ptr.is_null() {
                            None
                        } else {
                            Some(CStr::from_ptr(header_ptr).to_string_lossy().into_owned())
                        }
                    }
                };

                let remote_party = {
                    let header_name = CString::new("Remote-Party-ID").unwrap();

                    if remote_params.is_null() {
                        None
                    } else {
                        let header_ptr = ffi::linphone_call_params_get_custom_header(
                            remote_params,
                            header_name.as_ptr(),
                        );

                        if header_ptr.is_null() {
                            None
                        } else {
                            Some(CStr::from_ptr(header_ptr).to_string_lossy().into_owned())
                        }
                    }
                };

                let state = match ffi::linphone_call_get_state(call) {
                    ffi::LinphoneCallState::LinphoneCallStateIdle => CallState::Idle,
                    ffi::LinphoneCallState::LinphoneCallStateIncomingReceived => {
                        CallState::IncomingReceived
                    }
                    ffi::LinphoneCallState::LinphoneCallStatePushIncomingReceived => {
                        CallState::PushIncomingReceived
                    }
                    ffi::LinphoneCallState::LinphoneCallStateOutgoingInit => {
                        CallState::OutgoingInit
                    }
                    ffi::LinphoneCallState::LinphoneCallStateOutgoingProgress => {
                        CallState::OutgoingProgress
                    }
                    ffi::LinphoneCallState::LinphoneCallStateOutgoingRinging => {
                        CallState::OutgoingRinging
                    }
                    ffi::LinphoneCallState::LinphoneCallStateOutgoingEarlyMedia => {
                        CallState::OutgoingEarlyMedia
                    }
                    ffi::LinphoneCallState::LinphoneCallStateConnected => CallState::Connected,
                    ffi::LinphoneCallState::LinphoneCallStateStreamsRunning => {
                        CallState::StreamsRunning
                    }
                    ffi::LinphoneCallState::LinphoneCallStatePausing => CallState::Pausing,
                    ffi::LinphoneCallState::LinphoneCallStatePaused => CallState::Paused,
                    ffi::LinphoneCallState::LinphoneCallStateResuming => CallState::Resuming,
                    ffi::LinphoneCallState::LinphoneCallStateReferred => CallState::Referred,
                    ffi::LinphoneCallState::LinphoneCallStateError => CallState::Error,
                    ffi::LinphoneCallState::LinphoneCallStateEnd => CallState::End,
                    ffi::LinphoneCallState::LinphoneCallStatePausedByRemote => {
                        CallState::PausedByRemote
                    }
                    ffi::LinphoneCallState::LinphoneCallStateUpdatedByRemote => {
                        CallState::UpdatedByRemote
                    }
                    ffi::LinphoneCallState::LinphoneCallStateIncomingEarlyMedia => {
                        CallState::IncomingEarlyMedia
                    }
                    ffi::LinphoneCallState::LinphoneCallStateUpdating => CallState::Updating,
                    ffi::LinphoneCallState::LinphoneCallStateReleased => CallState::Released,
                    ffi::LinphoneCallState::LinphoneCallStateEarlyUpdatedByRemote => {
                        CallState::EarlyUpdatedByRemote
                    }
                    ffi::LinphoneCallState::LinphoneCallStateEarlyUpdating => {
                        CallState::EarlyUpdating
                    }
                };

                let direction = match ffi::linphone_call_get_dir(call) {
                    ffi::LinphoneCallDir::LinphoneCallOutgoing => CallDirection::Outgoing,
                    ffi::LinphoneCallDir::LinphoneCallIncoming => CallDirection::Incoming,
                };

                let current_params = ffi::linphone_call_get_current_params(call);

                let video_enabled = if !current_params.is_null() {
                    ffi::linphone_call_params_video_enabled(current_params) != 0
                } else {
                    false
                };

                let microphone_gain = ffi::linphone_call_get_microphone_volume_gain(call);

                let speaker_gain = ffi::linphone_call_get_speaker_volume_gain(call);

                let in_conference = ffi::linphone_call_is_in_conference(call) != 0;

                calls.push(Call {
                    call_id,
                    idkey,
                    remote_address,
                    asserted_identity,
                    remote_party,
                    state,
                    direction,
                    video_enabled,
                    microphone_gain,
                    speaker_gain,
                    in_conference,
                });

                current = (*current).next;
            }

            calls
        }
    }

    fn get_accounts(&self) -> Vec<Account> {
        let _lock = self.core_lock.lock();

        unsafe {
            let mut accounts = Vec::new();

            let account_list = ffi::linphone_core_get_account_list(self.core);

            if account_list.is_null() {
                return accounts;
            }

            let mut current = account_list;

            while !current.is_null() {
                let account = (*current).data as *mut ffi::LinphoneAccount;

                let account_params = ffi::linphone_account_get_params(account);

                let idkey_ptr = ffi::linphone_account_params_get_idkey(account_params);

                let idkey = if idkey_ptr.is_null() {
                    current = (*current).next;
                    continue;
                } else {
                    CStr::from_ptr(idkey_ptr).to_string_lossy().into_owned()
                };

                accounts.push(Account { idkey });

                current = (*current).next;
            }

            accounts
        }
    }

    fn transfer_to(&self, call_id: &str, uri: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            let uri_cstr =
                CString::new(uri).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let dest_address =
                ffi::linphone_factory_create_address(self.factory, uri_cstr.as_ptr());

            if dest_address.is_null() {
                return Err(Error::InvalidSipAddress(uri.to_string()));
            }

            ffi::linphone_call_transfer_to(call, dest_address);

            ffi::linphone_address_unref(dest_address);

            Ok(())
        }
    }

    fn transfer_to_another(&self, call_id: &str, dest_call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            let dest_call = self
                .find_call_by_id(dest_call_id)
                .ok_or_else(|| Error::CallNotFound(dest_call_id.to_string()))?;

            ffi::linphone_call_transfer_to_another(call, dest_call);

            Ok(())
        }
    }

    fn set_video_enabled(&self, call_id: &str, enabled: bool) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            let call_params = ffi::linphone_core_create_call_params(self.core, call);

            ffi::linphone_call_params_enable_video(call_params, if enabled { 1 } else { 0 });

            ffi::linphone_call_update(call, call_params);

            ffi::linphone_call_params_unref(call_params);

            Ok(())
        }
    }

    fn subscribe(&self, uri: &str, event: &str, expires: i32) -> Result<SubscriptionState> {
        let _lock = self.core_lock.lock();

        let key = format!("{}:{}", uri, event);

        {
            let mut subscriptions = self.subscriptions.lock();

            if let Some(&event_ptr) = subscriptions.get(&key) {
                unsafe {
                    let state = ffi::linphone_event_get_subscription_state(event_ptr);

                    if state == ffi::LinphoneSubscriptionState::LinphoneSubscriptionError
                        || state == ffi::LinphoneSubscriptionState::LinphoneSubscriptionTerminated
                    {
                        subscriptions.remove(&key);

                        ffi::linphone_event_unref(event_ptr);
                    } else {
                        return Ok(Self::convert_subscription_state(state));
                    }
                }
            }
        }

        unsafe {
            let uri_cstr =
                CString::new(uri).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let address = ffi::linphone_factory_create_address(self.factory, uri_cstr.as_ptr());

            if address.is_null() {
                return Err(Error::InvalidSipAddress(uri.to_string()));
            }

            let event_cstr =
                CString::new(event).map_err(|e| Error::ConfigurationError(e.to_string()))?;

            let event_ptr = ffi::linphone_core_subscribe(
                self.core,
                address,
                event_cstr.as_ptr(),
                expires,
                ptr::null_mut(),
            );

            ffi::linphone_address_unref(address);

            if event_ptr.is_null() {
                return Err(Error::SubscriptionFailed(uri.to_string()));
            }

            let cbs = ffi::linphone_factory_create_event_cbs(self.factory);

            ffi::linphone_event_cbs_set_notify_received(cbs, Some(on_notify_received));

            ffi::linphone_event_cbs_set_subscribe_state_changed(
                cbs,
                Some(on_subscribe_state_changed),
            );

            ffi::linphone_event_add_callbacks(event_ptr, cbs);

            ffi::linphone_event_cbs_unref(cbs);

            ffi::linphone_event_ref(event_ptr);

            self.subscriptions.lock().insert(key, event_ptr);

            let state = ffi::linphone_event_get_subscription_state(event_ptr);

            Ok(Self::convert_subscription_state(state))
        }
    }

    fn start_conference(&self, call_ids: &[String]) -> Result<()> {
        let _lock = self.core_lock.lock();

        if call_ids.is_empty() {
            return Err(Error::ConfigurationError(
                "No calls provided for conference".to_string(),
            ));
        }

        unsafe {
            let first_call = self
                .find_call_by_id(&call_ids[0])
                .ok_or_else(|| Error::CallNotFound(call_ids[0].to_string()))?;

            let call_params = ffi::linphone_call_get_params(first_call);

            if call_params.is_null() {
                return Err(Error::ConfigurationError(
                    "Failed to get call params".to_string(),
                ));
            }

            let account = ffi::linphone_call_params_get_account(call_params);

            if account.is_null() {
                return Err(Error::ConfigurationError(
                    "Failed to get account from call".to_string(),
                ));
            }

            let mut conference = ffi::linphone_core_get_conference(self.core);

            if conference.is_null() {
                let conference_params = ffi::linphone_core_create_conference_params(self.core);

                if conference_params.is_null() {
                    return Err(Error::ConfigurationError(
                        "Failed to create conference params".to_string(),
                    ));
                }

                ffi::linphone_conference_params_set_account(conference_params, account);

                conference =
                    ffi::linphone_core_create_conference_with_params(self.core, conference_params);

                ffi::linphone_conference_params_unref(conference_params);

                if conference.is_null() {
                    return Err(Error::ConfigurationError(
                        "Failed to create conference".to_string(),
                    ));
                }

                let cbs = ffi::linphone_factory_create_conference_cbs(self.factory);

                ffi::linphone_conference_cbs_set_participant_added(
                    cbs,
                    Some(on_conference_participant_added),
                );

                ffi::linphone_conference_cbs_set_participant_removed(
                    cbs,
                    Some(on_conference_participant_removed),
                );

                ffi::linphone_conference_cbs_set_state_changed(
                    cbs,
                    Some(on_conference_state_changed),
                );

                ffi::linphone_conference_add_callbacks(conference, cbs);

                ffi::linphone_conference_cbs_unref(cbs);
            }

            for call_id in call_ids {
                let call = self
                    .find_call_by_id(call_id)
                    .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

                ffi::linphone_conference_add_participant(conference, call);
            }

            Ok(())
        }
    }

    fn terminate_conference(&self) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let conference = ffi::linphone_core_get_conference(self.core);

            if conference.is_null() {
                return Err(Error::ConfigurationError(
                    "No active conference".to_string(),
                ));
            }

            ffi::linphone_conference_terminate(conference);

            Ok(())
        }
    }

    fn add_participant(&self, call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let conference = ffi::linphone_core_get_conference(self.core);

            if conference.is_null() {
                return Err(Error::ConfigurationError(
                    "No active conference".to_string(),
                ));
            }

            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            ffi::linphone_conference_add_participant(conference, call);

            Ok(())
        }
    }

    fn remove_participant(&self, call_id: &str) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let conference = ffi::linphone_core_get_conference(self.core);

            if conference.is_null() {
                return Err(Error::ConfigurationError(
                    "No active conference".to_string(),
                ));
            }

            let call = self
                .find_call_by_id(call_id)
                .ok_or_else(|| Error::CallNotFound(call_id.to_string()))?;

            let remote_address = ffi::linphone_call_get_remote_address(call);

            if remote_address.is_null() {
                return Err(Error::ConfigurationError(
                    "Failed to get remote address from call".to_string(),
                ));
            }

            let participant = ffi::linphone_conference_find_participant(conference, remote_address);

            if participant.is_null() {
                return Err(Error::ConfigurationError(
                    "Participant not found in conference".to_string(),
                ));
            }

            ffi::linphone_conference_remove_participant_2(conference, participant);

            Ok(())
        }
    }

    fn set_conference_microphone_muted(&self, muted: bool) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let conference = ffi::linphone_core_get_conference(self.core);

            if conference.is_null() {
                return Err(Error::ConfigurationError(
                    "No active conference".to_string(),
                ));
            }

            ffi::linphone_conference_set_microphone_muted(conference, muted as u8);

            Ok(())
        }
    }

    fn get_conference(&self) -> Option<Conference> {
        let _lock = self.core_lock.lock();

        unsafe {
            let conference = ffi::linphone_core_get_conference(self.core);

            if conference.is_null() {
                return None;
            }

            let state = ffi::linphone_conference_get_state(conference);

            let state_enum = match state {
                ffi::LinphoneConferenceState::LinphoneConferenceStateNone => ConferenceState::None,
                ffi::LinphoneConferenceState::LinphoneConferenceStateInstantiated => {
                    ConferenceState::Instantiated
                }
                ffi::LinphoneConferenceState::LinphoneConferenceStateCreationPending => {
                    ConferenceState::CreationPending
                }
                ffi::LinphoneConferenceState::LinphoneConferenceStateCreated => {
                    ConferenceState::Created
                }
                ffi::LinphoneConferenceState::LinphoneConferenceStateCreationFailed => {
                    ConferenceState::CreationFailed
                }
                ffi::LinphoneConferenceState::LinphoneConferenceStateTerminationPending => {
                    ConferenceState::TerminationPending
                }
                ffi::LinphoneConferenceState::LinphoneConferenceStateTerminated => {
                    ConferenceState::Terminated
                }
                ffi::LinphoneConferenceState::LinphoneConferenceStateTerminationFailed => {
                    ConferenceState::TerminationFailed
                }
                ffi::LinphoneConferenceState::LinphoneConferenceStateDeleted => {
                    ConferenceState::Deleted
                }
            };

            let microphone_muted = ffi::linphone_conference_get_microphone_muted(conference) != 0;

            let in_conference = ffi::linphone_core_is_in_conference(self.core) != 0;

            Some(Conference {
                state: state_enum,
                microphone_muted,
                in_conference,
            })
        }
    }

    fn leave_conference(&self) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let result = ffi::linphone_core_leave_conference(self.core);

            if result != 0 {
                return Err(Error::ConfigurationError(
                    "Failed to leave conference".to_string(),
                ));
            }

            Ok(())
        }
    }

    fn enter_conference(&self) -> Result<()> {
        let _lock = self.core_lock.lock();

        unsafe {
            let result = ffi::linphone_core_enter_conference(self.core);

            if result != 0 {
                return Err(Error::ConfigurationError(
                    "Failed to enter conference".to_string(),
                ));
            }

            Ok(())
        }
    }

    fn convert_subscription_state(state: ffi::LinphoneSubscriptionState) -> SubscriptionState {
        match state {
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionNone => SubscriptionState::None,
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionOutgoingProgress => {
                SubscriptionState::OutgoingProgress
            }
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionIncomingReceived => {
                SubscriptionState::IncomingReceived
            }
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionPending => {
                SubscriptionState::Pending
            }
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionActive => SubscriptionState::Active,
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionTerminated => {
                SubscriptionState::Terminated
            }
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionError => SubscriptionState::Error,
            ffi::LinphoneSubscriptionState::LinphoneSubscriptionExpiring => {
                SubscriptionState::Expiring
            }
        }
    }

    fn find_call_by_id(&self, call_id: &str) -> Option<*mut ffi::LinphoneCall> {
        unsafe {
            let call_id_cstr = CString::new(call_id).ok()?;

            let call = ffi::linphone_core_get_call_by_callid(self.core, call_id_cstr.as_ptr());

            if call.is_null() {
                None
            } else {
                Some(call)
            }
        }
    }

    fn find_audio_device_by_id(&self, device_id: &str) -> Option<*mut ffi::LinphoneAudioDevice> {
        unsafe {
            let device_list = ffi::linphone_core_get_extended_audio_devices(self.core);

            if device_list.is_null() {
                return None;
            }

            let mut current = device_list;

            let mut found_device: Option<*mut ffi::LinphoneAudioDevice> = None;

            while !current.is_null() {
                let device = (*current).data as *mut ffi::LinphoneAudioDevice;

                let id_ptr = ffi::linphone_audio_device_get_id(device);

                if !id_ptr.is_null() {
                    let id = CStr::from_ptr(id_ptr).to_string_lossy();

                    if id == device_id {
                        found_device = Some(device);
                        break;
                    }
                }

                current = (*current).next;
            }

            found_device
        }
    }

    fn convert_registration_state(state: ffi::LinphoneRegistrationState) -> RegistrationState {
        match state {
            ffi::LinphoneRegistrationState::LinphoneRegistrationNone => RegistrationState::None,
            ffi::LinphoneRegistrationState::LinphoneRegistrationProgress => {
                RegistrationState::Progress
            }
            ffi::LinphoneRegistrationState::LinphoneRegistrationOk => RegistrationState::Ok,
            ffi::LinphoneRegistrationState::LinphoneRegistrationCleared => {
                RegistrationState::Cleared
            }
            ffi::LinphoneRegistrationState::LinphoneRegistrationFailed => RegistrationState::Failed,
            ffi::LinphoneRegistrationState::LinphoneRegistrationRefreshing => {
                RegistrationState::Refreshing
            }
        }
    }

    fn iterate(&self) {
        let _lock = self.core_lock.lock();

        unsafe {
            ffi::linphone_core_iterate(self.core);
        }
    }

    fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    fn start(&self) {
        self.running.store(true, Ordering::SeqCst);
    }

    fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
    }
}

pub struct Linphone<R: Runtime> {
    #[allow(dead_code)]
    app: AppHandle<R>,
    adapter: RwLock<Option<Arc<LinphoneAdapter>>>,
    iterate_handle: RwLock<Option<thread::JoinHandle<()>>>,
}

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> Result<Linphone<R>> {
    let app_clone = app.clone();

    let _ = REGISTRATION_STATE_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:registration-state-changed", event);
    }));

    let app_clone = app.clone();

    let _ = CALL_STATE_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:call-state-changed", event);
    }));

    let app_clone = app.clone();

    let _ = CALL_ID_UPDATED_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:call-id-updated", event);
    }));

    let app_clone = app.clone();

    let _ = LOG_MESSAGE_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:log-message", event);
    }));

    let app_clone = app.clone();

    let _ = NOTIFY_EVENT_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:notify-event", event);
    }));

    let app_clone = app.clone();

    let _ = SUBSCRIPTION_STATE_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:subscription-state-changed", event);
    }));

    let app_clone = app.clone();

    let _ = CONFERENCE_PARTICIPANT_ADDED_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:conference-participant-added", event);
    }));

    let app_clone = app.clone();

    let _ = CONFERENCE_PARTICIPANT_REMOVED_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:conference-participant-removed", event);
    }));

    let app_clone = app.clone();

    let _ = CONFERENCE_STATE_CHANGED_EMITTER.set(Box::new(move |event| {
        let _ = app_clone.emit("linphone:conference-state-changed", event);
    }));

    Ok(Linphone {
        app: app.clone(),
        adapter: RwLock::new(None),
        iterate_handle: RwLock::new(None),
    })
}

impl<R: Runtime> Linphone<R> {
    pub fn initialize(&self) -> Result<()> {
        if self.adapter.read().is_some() {
            return Ok(());
        }

        let adapter = Arc::new(LinphoneAdapter::new(&self.app)?);

        adapter.start();

        let adapter_clone = adapter.clone();

        let iterate_handle = thread::spawn(move || {
            while adapter_clone.is_running() {
                adapter_clone.iterate();

                thread::sleep(Duration::from_millis(20));
            }
        });

        *self.adapter.write() = Some(adapter);

        *self.iterate_handle.write() = Some(iterate_handle);

        Ok(())
    }

    pub fn register(
        &self,
        idkey: String,
        domain: String,
        username: String,
        password: String,
        server: String,
        expires: i32,
        transport: TransportType,
        port: i32,
    ) -> Result<RegistrationState> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .register(
                &idkey, &domain, &username, &password, &server, expires, transport, port,
            )
    }

    pub fn unregister(&self, idkey: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .unregister(&idkey)
    }

    pub fn call(&self, idkey: String, uri: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .call(&idkey, &uri)
    }

    pub fn accept(&self, call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .accept(&call_id)
    }

    pub fn decline(&self, call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .decline(&call_id)
    }

    pub fn terminate(&self, call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .terminate(&call_id)
    }

    pub fn pause(&self, call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .pause(&call_id)
    }

    pub fn resume(&self, call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .resume(&call_id)
    }

    pub fn get_audio_devices(&self) -> Result<Vec<AudioDevice>> {
        Ok(self
            .adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .get_audio_devices())
    }

    pub fn set_input_audio_device(&self, device_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_input_audio_device(&device_id)
    }

    pub fn set_output_audio_device(&self, device_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_output_audio_device(&device_id)
    }

    pub fn set_ringer_device(&self, device_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_ringer_device(&device_id)
    }

    pub fn get_video_devices(&self) -> Result<Vec<String>> {
        Ok(self
            .adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .get_video_devices())
    }

    pub fn set_video_device(&self, name: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_video_device(&name)
    }

    pub fn set_ipv6_enabled(&self, enabled: bool) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_ipv6_enabled(enabled);

        Ok(())
    }

    pub fn get_audio_codecs(&self) -> Result<Vec<Codec>> {
        Ok(self
            .adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .get_audio_codecs())
    }

    pub fn get_video_codecs(&self) -> Result<Vec<Codec>> {
        Ok(self
            .adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .get_video_codecs())
    }

    pub fn set_audio_codecs(&self, codecs: Vec<Codec>) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_audio_codecs(&codecs);

        Ok(())
    }

    pub fn set_video_codecs(&self, codecs: Vec<Codec>) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_video_codecs(&codecs);

        Ok(())
    }

    pub fn reload_ms_plugins(&self) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .reload_ms_plugins();

        Ok(())
    }

    pub fn set_microphone_muted(&self, call_id: String, muted: bool) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_microphone_muted(&call_id, muted)
    }

    pub fn set_microphone_volume_gain(&self, call_id: String, level: f32) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_microphone_volume_gain(&call_id, level)
    }

    pub fn set_speaker_volume_gain(&self, call_id: String, level: f32) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_speaker_volume_gain(&call_id, level)
    }

    pub fn send_dtmf(&self, call_id: String, digit: char) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .send_dtmf(&call_id, digit)
    }

    pub fn get_calls(&self) -> Result<Vec<Call>> {
        Ok(self
            .adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .get_calls())
    }

    pub fn get_accounts(&self) -> Result<Vec<Account>> {
        Ok(self
            .adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .get_accounts())
    }

    pub fn transfer_to(&self, call_id: String, uri: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .transfer_to(&call_id, &uri)
    }

    pub fn transfer_to_another(&self, call_id: String, dest_call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .transfer_to_another(&call_id, &dest_call_id)
    }

    pub fn set_video_enabled(&self, call_id: String, enabled: bool) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_video_enabled(&call_id, enabled)
    }

    pub fn receive_video_frames(
        &self,
        channel: Channel<VideoFrame>,
        source: VideoFrameSource,
    ) -> Result<()> {
        match source {
            VideoFrameSource::Remote => *REMOTE_VIDEO_FRAME_CHANNEL.write() = Some(channel),
            VideoFrameSource::Preview => *PREVIEW_VIDEO_FRAME_CHANNEL.write() = Some(channel),
        }

        Ok(())
    }

    pub fn subscribe(&self, uri: String, event: String, expires: i32) -> Result<SubscriptionState> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .subscribe(&uri, &event, expires)
    }

    pub fn start_conference(&self, call_ids: Vec<String>) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .start_conference(&call_ids)
    }

    pub fn terminate_conference(&self) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .terminate_conference()
    }

    pub fn add_participant(&self, call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .add_participant(&call_id)
    }

    pub fn remove_participant(&self, call_id: String) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .remove_participant(&call_id)
    }

    pub fn set_conference_microphone_muted(&self, muted: bool) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .set_conference_microphone_muted(muted)
    }

    pub fn get_conference(&self) -> Result<Option<Conference>> {
        Ok(self
            .adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .get_conference())
    }

    pub fn leave_conference(&self) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .leave_conference()
    }

    pub fn enter_conference(&self) -> Result<()> {
        self.adapter
            .read()
            .as_ref()
            .ok_or(Error::CoreNotInitialized)?
            .enter_conference()
    }

    pub fn check_openh264(&self) -> Result<bool> {
        let app_data_dir =
            self.app.path().app_data_dir().map_err(|e| {
                Error::ConfigurationError(format!("Failed to get app data dir: {}", e))
            })?;

        let dll_path = app_data_dir.join("openh264.dll");

        Ok(dll_path.exists())
    }

    pub fn can_download_openh264(&self) -> Result<bool> {
        #[cfg(target_os = "windows")]
        {
            Ok(option_env!("LINPHONE_WIN_OPENH264_URL").is_some())
        }

        #[cfg(target_os = "macos")]
        {
            Ok(option_env!("LINPHONE_MACOS_OPENH264_URL").is_some())
        }
    }

    pub async fn download_openh264(&self) -> Result<()> {
        let app_data_dir =
            self.app.path().app_data_dir().map_err(|e| {
                Error::ConfigurationError(format!("Failed to get app data dir: {}", e))
            })?;

        let dest_path = app_data_dir.join("openh264.dll");

        if dest_path.exists() {
            return Ok(());
        }

        let url = option_env!("LINPHONE_WIN_OPENH264_URL").ok_or_else(|| {
            Error::ConfigurationError("LINPHONE_WIN_OPENH264_URL not set".to_string())
        })?;

        let response = reqwest::get(url)
            .await
            .map_err(|e| Error::ConfigurationError(format!("Failed to download: {}", e)))?;

        if !response.status().is_success() {
            return Err(Error::ConfigurationError(format!(
                "Download failed with status: {}",
                response.status()
            )));
        }

        let compressed_data = response
            .bytes()
            .await
            .map_err(|e| Error::ConfigurationError(format!("Failed to read response: {}", e)))?;

        let mut decoder = BzDecoder::new(&compressed_data[..]);

        let mut decompressed_data = Vec::new();

        decoder
            .read_to_end(&mut decompressed_data)
            .map_err(|e| Error::ConfigurationError(format!("Failed to decompress: {}", e)))?;

        let mut file = File::create(&dest_path)
            .map_err(|e| Error::ConfigurationError(format!("Failed to create file: {}", e)))?;

        file.write_all(&decompressed_data)
            .map_err(|e| Error::ConfigurationError(format!("Failed to write file: {}", e)))?;

        Ok(())
    }
}
