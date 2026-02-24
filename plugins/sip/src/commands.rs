// Comandi Tauri per il plugin SIP
// NOTA: Migrato da pjsip a Linphone SDK
// Questi comandi chiamano Linphone SDK tramite JNI (Android) o Objective-C (iOS)

use crate::error::{Error, Result};
use crate::models::*;
use tauri::{AppHandle, Runtime};

// ============================================================================
// ANDROID: Implementazione con Linphone SDK tramite JNI
// ============================================================================

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use jni::objects::{JObject, JValue};
    use jni::JNIEnv;

    // Helper per ottenere LinphoneManager
    fn get_linphone_manager<'a>(env: &mut JNIEnv<'a>) -> Result<JObject<'a>> {
        let ndk_context = ndk_context::android_context();
        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Trova la classe LinphoneManager
        let manager_class = env.find_class("it/duemilanet/visx/LinphoneManager")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find LinphoneManager class: {:?}", e);
                Error::InitFailed
            })?;

        // Ottieni l'istanza singleton
        let get_instance_method = env.get_static_method_id(
            &manager_class,
            "getInstance",
            "(Landroid/content/Context;)Lit/duemilanet/visx/LinphoneManager;",
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to find getInstance method: {:?}", e);
            Error::InitFailed
        })?;

        let manager = unsafe {
            env.call_static_method_unchecked(
                &manager_class,
                get_instance_method,
                jni::signature::ReturnType::Object,
                &[JValue::from(&context).as_jni()],
            )
        }.map_err(|e| {
            log::error!("[SIP Plugin] Failed to call getInstance: {:?}", e);
            Error::InitFailed
        })?.l().map_err(|e| {
            log::error!("[SIP Plugin] Failed to get object from result: {:?}", e);
            Error::InitFailed
        })?;

        Ok(manager)
    }

    pub fn init_core_impl<R: Runtime>(_app: &AppHandle<R>) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin] 🚀 Initializing Linphone SDK...");

        let ndk_context = ndk_context::android_context();
        log::info!("[SIP Plugin] ✅ Got NDK context");

        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|e| {
                log::error!("[SIP Plugin] ❌ Failed to get JavaVM: {:?}", e);
                Error::InitFailed
            })?;
        log::info!("[SIP Plugin] ✅ Got JavaVM");

        let mut env = vm.attach_current_thread()
            .map_err(|e| {
                log::error!("[SIP Plugin] ❌ Failed to attach thread: {:?}", e);
                Error::InitFailed
            })?;
        log::info!("[SIP Plugin] ✅ Attached thread to JVM");

        log::info!("[SIP Plugin] 📞 Calling LinphoneManager.getInstance()...");
        let manager = get_linphone_manager(&mut env)?;
        log::info!("[SIP Plugin] ✅ Got LinphoneManager instance");

        // Chiama initialize()
        log::info!("[SIP Plugin] 📞 Calling LinphoneManager.initialize()...");
        env.call_method(&manager, "initialize", "()V", &[])
            .map_err(|e| {
                log::error!("[SIP Plugin] ❌ Failed to call initialize(): {:?}", e);
                Error::InitFailed
            })?;

        log::info!("[SIP Plugin] ✅ Linphone SDK initialized successfully");
        Ok(EmptyResponse {})
    }

    pub fn register_line_impl(request: RegisterRequest) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin] 📞 Registering line: {}@{}", request.username, request.domain);
        log::info!("[SIP Plugin]    Server: {}", request.server);
        log::info!("[SIP Plugin]    Domain: {}", request.domain);

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        log::info!("[SIP Plugin] 📞 Getting LinphoneManager instance...");
        let manager = get_linphone_manager(&mut env)?;
        log::info!("[SIP Plugin] ✅ Got LinphoneManager instance");

        // Converti parametri in JString
        log::info!("[SIP Plugin] 🔄 Converting parameters to JNI strings...");
        let server = env.new_string(&request.server)
            .map_err(|_| Error::InvalidParameter("Invalid server".to_string()))?;
        let username = env.new_string(&request.username)
            .map_err(|_| Error::InvalidParameter("Invalid username".to_string()))?;
        let password = env.new_string(&request.password)
            .map_err(|_| Error::InvalidParameter("Invalid password".to_string()))?;
        let domain = env.new_string(&request.domain)
            .map_err(|_| Error::InvalidParameter("Invalid domain".to_string()))?;

        let fcm_token_obj = if let Some(token) = &request.fcm_token {
            JObject::from(env.new_string(token)
                .map_err(|_| Error::InvalidParameter("Invalid fcm_token".to_string()))?)
        } else {
            JObject::null()
        };
        log::info!("[SIP Plugin] ✅ Parameters converted");

        // Chiama registerAccount(server, username, password, domain, fcmToken)
        log::info!("[SIP Plugin] 📞 Calling LinphoneManager.registerAccount()...");
        env.call_method(
            &manager,
            "registerAccount",
            "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V",
            &[
                JValue::from(&server),
                JValue::from(&username),
                JValue::from(&password),
                JValue::from(&domain),
                JValue::from(&fcm_token_obj),
            ],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to register account: {:?}", e);
            Error::RegistrationFailed(format!("JNI error: {:?}", e))
        })?;

        log::info!("[SIP Plugin - Android] ✅ Account registered");
        Ok(EmptyResponse {})
    }

    /// VOIP_PROCESS_FIX: Send broadcast to VoIPRegistrationService to unregister
    /// Modified by Claude Code on 2025-11-30
    pub fn unregister_all_impl() -> Result<EmptyResponse> {
        log::info!("[SIP Plugin] Unregistering all lines via broadcast...");

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Create Intent for broadcast
        let intent_class = env.find_class("android/content/Intent")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find Intent class: {:?}", e);
                Error::InitFailed
            })?;

        // Create Intent with action
        let action = env.new_string("it.duemilanet.visx.ACTION_DEREGISTER_SIP")
            .map_err(|_| Error::InvalidParameter("Invalid action".to_string()))?;

        let intent = env.new_object(
            &intent_class,
            "(Ljava/lang/String;)V",
            &[JValue::from(&action)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to create Intent: {:?}", e);
            Error::InitFailed
        })?;

        // Set package to ensure it goes to our app only
        let package_name = env.call_method(
            &context,
            "getPackageName",
            "()Ljava/lang/String;",
            &[],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to get package name: {:?}", e);
            Error::InitFailed
        })?.l().map_err(|_| Error::InitFailed)?;

        env.call_method(
            &intent,
            "setPackage",
            "(Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&package_name)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to set package: {:?}", e);
            Error::InitFailed
        })?;

        // Send broadcast
        log::info!("[SIP Plugin] 📡 Sending DEREGISTER_SIP broadcast to :call process...");
        env.call_method(
            &context,
            "sendBroadcast",
            "(Landroid/content/Intent;)V",
            &[JValue::from(&intent)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to send broadcast: {:?}", e);
            Error::UnregistrationFailed
        })?;

        log::info!("[SIP Plugin] ✅ Unregister broadcast sent to :call process");
        Ok(EmptyResponse {})
    }

    /// REQUEST_STATE_FIX: Request current registration states from :call process
    /// This is called after WebView loads lines, to get current state from LinphoneManager
    /// CROSS_PROCESS_FIX: Changed from sendBroadcast to startService
    /// Broadcasts with RECEIVER_NOT_EXPORTED don't work cross-process!
    /// Modified by Claude Code on 2025-12-01
    pub fn request_registration_states_impl() -> Result<EmptyResponse> {
        log::info!("[SIP Plugin] 📡 Requesting registration states from :call process via startService...");

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Find VoIPRegistrationService class
        let service_class = env.find_class("it/duemilanet/visx/VoIPRegistrationService")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find VoIPRegistrationService class: {:?}", e);
                Error::InitFailed
            })?;

        // Create Intent for VoIPRegistrationService
        let intent_class = env.find_class("android/content/Intent")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find Intent class: {:?}", e);
                Error::InitFailed
            })?;

        let intent = env.new_object(
            &intent_class,
            "(Landroid/content/Context;Ljava/lang/Class;)V",
            &[JValue::from(&context), JValue::from(&service_class)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to create Intent: {:?}", e);
            Error::InitFailed
        })?;

        // Set action to ACTION_REQUEST_REGISTRATION_STATES
        let action = env.new_string("it.duemilanet.visx.ACTION_REQUEST_REGISTRATION_STATES")
            .map_err(|_| Error::InvalidParameter("Invalid action".to_string()))?;

        env.call_method(
            &intent,
            "setAction",
            "(Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&action)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to set action: {:?}", e);
            Error::InitFailed
        })?;

        // Start service (not foreground - service is already running)
        log::info!("[SIP Plugin] 🚀 Starting VoIPRegistrationService with ACTION_REQUEST_REGISTRATION_STATES...");
        env.call_method(
            &context,
            "startService",
            "(Landroid/content/Intent;)Landroid/content/ComponentName;",
            &[JValue::from(&intent)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to start service: {:?}", e);
            Error::InitFailed
        })?;

        log::info!("[SIP Plugin] ✅ Request sent - states will be broadcast by :call process");
        Ok(EmptyResponse {})
    }

    pub fn shutdown_impl() -> Result<EmptyResponse> {
        log::info!("[SIP Plugin] Shutting down Linphone SDK...");

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let manager = get_linphone_manager(&mut env)?;

        // Chiama shutdown()
        env.call_method(&manager, "shutdown", "()V", &[])
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to shutdown: {:?}", e);
                Error::InitFailed
            })?;

        log::info!("[SIP Plugin] ✅ Linphone SDK shutdown complete");
        Ok(EmptyResponse {})
    }

    /// VOIP_PROCESS_FIX: Send Intent to VoIPRegistrationService in :call process
    /// This ensures LinphoneManager is initialized in the correct process
    /// Modified by Claude Code on 2025-11-30
    pub fn register_from_storage_impl<R: Runtime>(
        _app: &AppHandle<R>,
        server_override: Option<String>,
    ) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin] 📞 Registering from SecureStorage via VoIPRegistrationService...");
        if let Some(ref server) = server_override {
            log::info!("[SIP Plugin]    Server override: {}", server);
        } else {
            log::info!("[SIP Plugin]    Using sipServer from credentials");
        }

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Find VoIPRegistrationService class
        let service_class = env.find_class("it/duemilanet/visx/VoIPRegistrationService")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find VoIPRegistrationService class: {:?}", e);
                Error::InitFailed
            })?;

        // Create Intent for VoIPRegistrationService
        let intent_class = env.find_class("android/content/Intent")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find Intent class: {:?}", e);
                Error::InitFailed
            })?;

        let intent = env.new_object(
            &intent_class,
            "(Landroid/content/Context;Ljava/lang/Class;)V",
            &[JValue::from(&context), JValue::from(&service_class)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to create Intent: {:?}", e);
            Error::InitFailed
        })?;

        // Set action to ACTION_REGISTER_SIP_FROM_STORAGE
        let action = env.new_string("it.duemilanet.visx.ACTION_REGISTER_SIP_FROM_STORAGE")
            .map_err(|_| Error::InvalidParameter("Invalid action".to_string()))?;

        env.call_method(
            &intent,
            "setAction",
            "(Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&action)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to set action: {:?}", e);
            Error::InitFailed
        })?;

        // Add server_override extra if provided
        if let Some(ref server) = server_override {
            let key = env.new_string("server_override")
                .map_err(|_| Error::InvalidParameter("Invalid key".to_string()))?;
            let value = env.new_string(server)
                .map_err(|_| Error::InvalidParameter("Invalid server".to_string()))?;

            env.call_method(
                &intent,
                "putExtra",
                "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
                &[JValue::from(&key), JValue::from(&value)],
            ).map_err(|e| {
                log::error!("[SIP Plugin] Failed to put extra: {:?}", e);
                Error::InitFailed
            })?;
        }

        // Start foreground service (Android 8+)
        log::info!("[SIP Plugin] 🚀 Starting VoIPRegistrationService with ACTION_REGISTER_SIP_FROM_STORAGE...");
        env.call_method(
            &context,
            "startForegroundService",
            "(Landroid/content/Intent;)Landroid/content/ComponentName;",
            &[JValue::from(&intent)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to start foreground service: {:?}", e);
            Error::RegistrationFailed(format!("Failed to start service: {:?}", e))
        })?;

        log::info!("[SIP Plugin] ✅ VoIPRegistrationService started - registration will happen in :call process");
        Ok(EmptyResponse {})
    }

    /// CROSS_PROCESS_FIX: This function now sends an Intent to VoIPRegistrationService
    /// instead of calling LinphoneManager directly (which runs in :call process).
    /// The actual registration check happens in VoIPRegistrationService and results
    /// are broadcast back via registration state events.
    pub fn check_and_register_line_impl(line_number: String) -> Result<String> {
        log::info!("[SIP Plugin] Checking/registering line via VoIPRegistrationService: {}", line_number);

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Create Intent for VoIPRegistrationService
        let intent_class = env.find_class("android/content/Intent")
            .map_err(|_| Error::InitFailed)?;

        let service_class = env.find_class("it/duemilanet/visx/VoIPRegistrationService")
            .map_err(|_| Error::InitFailed)?;

        let intent = env.new_object(
            &intent_class,
            "(Landroid/content/Context;Ljava/lang/Class;)V",
            &[JValue::from(&context), JValue::from(&service_class)],
        ).map_err(|_| Error::InitFailed)?;

        // Set action
        let action = env.new_string("it.duemilanet.visx.ACTION_CHECK_REGISTER_LINE")
            .map_err(|_| Error::InitFailed)?;
        env.call_method(
            &intent,
            "setAction",
            "(Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&action)],
        ).map_err(|_| Error::InitFailed)?;

        // Add line_number extra
        let extra_key = env.new_string("line_number")
            .map_err(|_| Error::InitFailed)?;
        let extra_value = env.new_string(&line_number)
            .map_err(|_| Error::InitFailed)?;
        env.call_method(
            &intent,
            "putExtra",
            "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&extra_key), JValue::from(&extra_value)],
        ).map_err(|_| Error::InitFailed)?;

        // Start service
        env.call_method(
            &context,
            "startService",
            "(Landroid/content/Intent;)Landroid/content/ComponentName;",
            &[JValue::from(&intent)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to start service: {:?}", e);
            Error::RegistrationFailed(format!("Failed to start service: {:?}", e))
        })?;

        log::info!("[SIP Plugin] Check/register request sent to :call process for line {}", line_number);

        // Return "pending" - actual status will be broadcast via registration state events
        Ok("pending".to_string())
    }

    /// VOIP_PROCESS_FIX: Send Intent to VoIPRegistrationService to make call
    /// Returns true immediately (call will be started async in :call process)
    /// Modified by Claude Code on 2025-11-30
    /// Modified on 2025-12-03: Added with_video and from_angular parameters
    pub fn make_call_impl(number: String, line_username: String, display_name: String, with_video: bool, from_angular: bool) -> Result<bool> {
        log::info!("[SIP Plugin] 📞 Making call to {} using line {} via VoIPRegistrationService (video={}, fromAngular={})", number, line_username, with_video, from_angular);

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Find VoIPRegistrationService class
        let service_class = env.find_class("it/duemilanet/visx/VoIPRegistrationService")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find VoIPRegistrationService class: {:?}", e);
                Error::InitFailed
            })?;

        // Create Intent for VoIPRegistrationService
        let intent_class = env.find_class("android/content/Intent")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find Intent class: {:?}", e);
                Error::InitFailed
            })?;

        let intent = env.new_object(
            &intent_class,
            "(Landroid/content/Context;Ljava/lang/Class;)V",
            &[JValue::from(&context), JValue::from(&service_class)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to create Intent: {:?}", e);
            Error::InitFailed
        })?;

        // Set action to ACTION_MAKE_CALL
        let action = env.new_string("it.duemilanet.visx.ACTION_MAKE_CALL")
            .map_err(|_| Error::InvalidParameter("Invalid action".to_string()))?;

        env.call_method(
            &intent,
            "setAction",
            "(Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&action)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to set action: {:?}", e);
            Error::InitFailed
        })?;

        // Add extras
        let number_key = env.new_string("number").map_err(|_| Error::InvalidParameter("Invalid key".to_string()))?;
        let number_val = env.new_string(&number).map_err(|_| Error::InvalidParameter("Invalid number".to_string()))?;
        env.call_method(&intent, "putExtra", "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&number_key), JValue::from(&number_val)]).map_err(|_| Error::InitFailed)?;

        let line_key = env.new_string("line_username").map_err(|_| Error::InvalidParameter("Invalid key".to_string()))?;
        let line_val = env.new_string(&line_username).map_err(|_| Error::InvalidParameter("Invalid line".to_string()))?;
        env.call_method(&intent, "putExtra", "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&line_key), JValue::from(&line_val)]).map_err(|_| Error::InitFailed)?;

        let name_key = env.new_string("display_name").map_err(|_| Error::InvalidParameter("Invalid key".to_string()))?;
        let name_val = env.new_string(&display_name).map_err(|_| Error::InvalidParameter("Invalid name".to_string()))?;
        env.call_method(&intent, "putExtra", "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::from(&name_key), JValue::from(&name_val)]).map_err(|_| Error::InitFailed)?;

        // Add with_video boolean extra
        let video_key = env.new_string("with_video").map_err(|_| Error::InvalidParameter("Invalid key".to_string()))?;
        env.call_method(&intent, "putExtra", "(Ljava/lang/String;Z)Landroid/content/Intent;",
            &[JValue::from(&video_key), JValue::from(with_video)]).map_err(|_| Error::InitFailed)?;

        // Add from_angular boolean extra
        let angular_key = env.new_string("from_angular").map_err(|_| Error::InvalidParameter("Invalid key".to_string()))?;
        env.call_method(&intent, "putExtra", "(Ljava/lang/String;Z)Landroid/content/Intent;",
            &[JValue::from(&angular_key), JValue::from(from_angular)]).map_err(|_| Error::InitFailed)?;

        // Start foreground service (Android 8+)
        log::info!("[SIP Plugin] 🚀 Starting VoIPRegistrationService with ACTION_MAKE_CALL...");
        env.call_method(
            &context,
            "startForegroundService",
            "(Landroid/content/Intent;)Landroid/content/ComponentName;",
            &[JValue::from(&intent)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to start foreground service: {:?}", e);
            Error::CallFailed(format!("Failed to start service: {:?}", e))
        })?;

        log::info!("[SIP Plugin] ✅ Make call request sent to :call process");
        Ok(true)  // Return true immediately, actual result comes via broadcast
    }

    // REMOVED: register_from_storage_with_server_impl - merged into register_from_storage_impl(server_override: Option<String>)

    /// BIOMETRIC_LOGIN: Authenticate with biometrics and retrieve stored login credentials
    /// Added by Claude Code on 2025-11-28
    /// NOTE: Must be sync (not async) to run on the correct thread with app's class loader
    pub fn biometric_login_impl() -> Result<crate::models::BiometricLoginResponse> {

        log::info!("[SIP Plugin] 🔐 Starting biometric login...");

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Trova la classe BiometricHelper
        let helper_class = env.find_class("it/duemilanet/visx/BiometricHelper")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find BiometricHelper class: {:?}", e);
                Error::BiometricFailed("BiometricHelper not found".to_string())
            })?;

        // Ottieni istanza singleton
        let get_instance_method = env.get_static_method_id(
            &helper_class,
            "getInstance",
            "(Landroid/content/Context;)Lit/duemilanet/visx/BiometricHelper;",
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to find getInstance method: {:?}", e);
            Error::BiometricFailed("getInstance not found".to_string())
        })?;

        let helper = unsafe {
            env.call_static_method_unchecked(
                &helper_class,
                get_instance_method,
                jni::signature::ReturnType::Object,
                &[JValue::from(&context).as_jni()],
            )
        }.map_err(|e| {
            log::error!("[SIP Plugin] Failed to get BiometricHelper instance: {:?}", e);
            Error::BiometricFailed(format!("Failed to get instance: {:?}", e))
        })?.l().map_err(|_| Error::BiometricFailed("Invalid instance".to_string()))?;

        // Chiama authenticateAndGetCredentials() - questo ritorna JSON o null
        log::info!("[SIP Plugin] 🔐 Calling authenticateAndGetCredentials...");
        let result = env.call_method(
            &helper,
            "authenticateAndGetCredentialsSync",
            "()Ljava/lang/String;",
            &[],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to call authenticateAndGetCredentialsSync: {:?}", e);
            Error::BiometricFailed(format!("JNI error: {:?}", e))
        })?.l().map_err(|e| {
            log::error!("[SIP Plugin] Failed to get result: {:?}", e);
            Error::BiometricFailed("Failed to get result".to_string())
        })?;

        if result.is_null() {
            log::warn!("[SIP Plugin] Biometric authentication failed or cancelled");
            return Err(Error::BiometricFailed("Authentication failed or cancelled".to_string()));
        }

        let json_string: String = env.get_string(&result.into())
            .map_err(|_| Error::BiometricFailed("Failed to get result string".to_string()))?
            .into();

        log::info!("[SIP Plugin] 🔐 Got credentials JSON: {} chars", json_string.len());

        let response: crate::models::BiometricLoginResponse = serde_json::from_str(&json_string)
            .map_err(|e| Error::BiometricFailed(format!("Invalid JSON: {}", e)))?;

        log::info!("[SIP Plugin] ✅ Biometric login successful for: {}", response.email);
        Ok(response)
    }

    /// SAVE_BIOMETRIC_CREDENTIALS: Save login credentials for biometric authentication
    /// Added by Claude Code on 2025-11-28
    pub fn save_biometric_credentials_impl(email: String, password: String) -> Result<bool> {
        log::info!("[SIP Plugin] 💾 Saving biometric credentials for: {}", email);

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Trova la classe BiometricHelper
        let helper_class = env.find_class("it/duemilanet/visx/BiometricHelper")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find BiometricHelper class: {:?}", e);
                Error::BiometricFailed("BiometricHelper not found".to_string())
            })?;

        // Ottieni istanza singleton
        let get_instance_method = env.get_static_method_id(
            &helper_class,
            "getInstance",
            "(Landroid/content/Context;)Lit/duemilanet/visx/BiometricHelper;",
        ).map_err(|_| Error::BiometricFailed("getInstance not found".to_string()))?;

        let helper = unsafe {
            env.call_static_method_unchecked(
                &helper_class,
                get_instance_method,
                jni::signature::ReturnType::Object,
                &[JValue::from(&context).as_jni()],
            )
        }.map_err(|_| Error::BiometricFailed("Failed to get instance".to_string()))?
         .l().map_err(|_| Error::BiometricFailed("Invalid instance".to_string()))?;

        // Converti parametri
        let email_jstring = env.new_string(&email)
            .map_err(|_| Error::InvalidParameter("Invalid email".to_string()))?;
        let password_jstring = env.new_string(&password)
            .map_err(|_| Error::InvalidParameter("Invalid password".to_string()))?;

        // Chiama saveCredentials(email, password)
        let result = env.call_method(
            &helper,
            "saveCredentials",
            "(Ljava/lang/String;Ljava/lang/String;)Z",
            &[JValue::from(&email_jstring), JValue::from(&password_jstring)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to save biometric credentials: {:?}", e);
            Error::BiometricFailed(format!("JNI error: {:?}", e))
        })?.z().map_err(|_| Error::BiometricFailed("Failed to get boolean result".to_string()))?;

        log::info!("[SIP Plugin] ✅ Biometric credentials saved: {}", result);
        Ok(result)
    }

    /// HAS_BIOMETRIC_CREDENTIALS: Check if biometric credentials are stored
    /// Added by Claude Code on 2025-11-28
    pub fn has_biometric_credentials_impl() -> Result<bool> {
        log::info!("[SIP Plugin] 🔍 Checking for biometric credentials...");

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Trova la classe BiometricHelper
        let helper_class = env.find_class("it/duemilanet/visx/BiometricHelper")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find BiometricHelper class: {:?}", e);
                Error::BiometricFailed("BiometricHelper not found".to_string())
            })?;

        // Ottieni istanza singleton
        let get_instance_method = env.get_static_method_id(
            &helper_class,
            "getInstance",
            "(Landroid/content/Context;)Lit/duemilanet/visx/BiometricHelper;",
        ).map_err(|_| Error::BiometricFailed("getInstance not found".to_string()))?;

        let helper = unsafe {
            env.call_static_method_unchecked(
                &helper_class,
                get_instance_method,
                jni::signature::ReturnType::Object,
                &[JValue::from(&context).as_jni()],
            )
        }.map_err(|_| Error::BiometricFailed("Failed to get instance".to_string()))?
         .l().map_err(|_| Error::BiometricFailed("Invalid instance".to_string()))?;

        // Chiama hasCredentials()
        let result = env.call_method(
            &helper,
            "hasCredentials",
            "()Z",
            &[],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to check biometric credentials: {:?}", e);
            Error::BiometricFailed(format!("JNI error: {:?}", e))
        })?.z().map_err(|_| Error::BiometricFailed("Failed to get boolean result".to_string()))?;

        log::info!("[SIP Plugin] 🔍 Has biometric credentials: {}", result);
        Ok(result)
    }

    /// CLEAR_BIOMETRIC_CREDENTIALS: Clear stored biometric credentials
    pub fn clear_biometric_credentials_impl() -> Result<bool> {
        log::info!("[SIP Plugin] 🗑️ Clearing biometric credentials...");

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Trova la classe BiometricHelper
        let helper_class = env.find_class("it/duemilanet/visx/BiometricHelper")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find BiometricHelper class: {:?}", e);
                Error::BiometricFailed("BiometricHelper not found".to_string())
            })?;

        // Ottieni istanza singleton
        let get_instance_method = env.get_static_method_id(
            &helper_class,
            "getInstance",
            "(Landroid/content/Context;)Lit/duemilanet/visx/BiometricHelper;",
        ).map_err(|_| Error::BiometricFailed("getInstance not found".to_string()))?;

        let helper = unsafe {
            env.call_static_method_unchecked(
                &helper_class,
                get_instance_method,
                jni::signature::ReturnType::Object,
                &[JValue::from(&context).as_jni()],
            )
        }.map_err(|_| Error::BiometricFailed("Failed to get instance".to_string()))?
         .l().map_err(|_| Error::BiometricFailed("Invalid instance".to_string()))?;

        // Chiama clearCredentials()
        let result = env.call_method(
            &helper,
            "clearCredentials",
            "()Z",
            &[],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to clear biometric credentials: {:?}", e);
            Error::BiometricFailed(format!("JNI error: {:?}", e))
        })?.z().map_err(|_| Error::BiometricFailed("Failed to get boolean result".to_string()))?;

        log::info!("[SIP Plugin] 🗑️ Biometric credentials cleared: {}", result);
        Ok(result)
    }

    /// Get device friendly name from Settings.Global.DEVICE_NAME
    pub fn get_device_name_impl() -> Result<String> {
        log::info!("[SIP Plugin] 📱 Getting device name...");

        let ndk_context = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ndk_context.vm().cast()) }
            .map_err(|_| Error::InitFailed)?;

        let mut env = vm.attach_current_thread()
            .map_err(|_| Error::InitFailed)?;

        let context = unsafe { JObject::from_raw(ndk_context.context().cast()) };

        // Get ContentResolver
        let content_resolver = env.call_method(
            &context,
            "getContentResolver",
            "()Landroid/content/ContentResolver;",
            &[],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to get ContentResolver: {:?}", e);
            Error::InitFailed
        })?.l().map_err(|_| Error::InitFailed)?;

        // Get Settings.Global class
        let settings_class = env.find_class("android/provider/Settings$Global")
            .map_err(|e| {
                log::error!("[SIP Plugin] Failed to find Settings.Global class: {:?}", e);
                Error::InitFailed
            })?;

        // Get DEVICE_NAME constant
        let device_name_key = env.new_string("device_name")
            .map_err(|_| Error::InitFailed)?;

        // Call Settings.Global.getString(contentResolver, "device_name")
        let result = env.call_static_method(
            &settings_class,
            "getString",
            "(Landroid/content/ContentResolver;Ljava/lang/String;)Ljava/lang/String;",
            &[JValue::from(&content_resolver), JValue::from(&device_name_key)],
        ).map_err(|e| {
            log::error!("[SIP Plugin] Failed to get device name: {:?}", e);
            Error::InitFailed
        })?.l().map_err(|_| Error::InitFailed)?;

        // If null, fallback to Build.MODEL
        if result.is_null() {
            log::info!("[SIP Plugin] device_name is null, falling back to Build.MODEL");
            let build_class = env.find_class("android/os/Build")
                .map_err(|_| Error::InitFailed)?;
            let model = env.get_static_field(&build_class, "MODEL", "Ljava/lang/String;")
                .map_err(|_| Error::InitFailed)?
                .l().map_err(|_| Error::InitFailed)?;
            let model_str: String = env.get_string(&model.into())
                .map_err(|_| Error::InitFailed)?
                .into();
            log::info!("[SIP Plugin] 📱 Device name (MODEL): {}", model_str);
            return Ok(model_str);
        }

        let device_name: String = env.get_string(&result.into())
            .map_err(|_| Error::InitFailed)?
            .into();

        log::info!("[SIP Plugin] 📱 Device name: {}", device_name);
        Ok(device_name)
    }
}

// ============================================================================
// iOS: Implementazione con Linphone SDK via Swift plugin
// ============================================================================

#[cfg(target_os = "ios")]
mod ios {
    use super::*;
    use crate::SipPluginExt;

    pub fn init_core_impl<R: Runtime>(app: &AppHandle<R>) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin - iOS] initCore via Swift plugin");
        // iOS init is handled by Swift plugin automatically
        Ok(EmptyResponse {})
    }

    pub fn register_line_impl(_request: RegisterRequest) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin - iOS] registerLine via Swift plugin");
        // Not used on iOS - use register_from_storage instead
        Ok(EmptyResponse {})
    }

    pub fn unregister_all_impl<R: Runtime>(app: &AppHandle<R>) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin - iOS] unregisterAll via Swift plugin");
        app.sip_plugin().unregister_all()
    }

    pub fn shutdown_impl<R: Runtime>(app: &AppHandle<R>) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin - iOS] shutdownCore via Swift plugin");
        app.sip_plugin().shutdown_core()
    }

    pub fn register_from_storage_impl<R: Runtime>(
        app: &AppHandle<R>,
        server_override: Option<String>,
    ) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin - iOS] registerFromStorage via Swift plugin");
        app.sip_plugin().register_from_storage(server_override)
    }

    pub fn check_and_register_line_impl<R: Runtime>(app: &AppHandle<R>, line_number: String) -> Result<String> {
        log::info!("[SIP Plugin - iOS] checkAndRegisterLine via Swift plugin");
        let response = app.sip_plugin().check_and_register_line(line_number)?;
        Ok(response.value)
    }

    pub fn make_call_impl<R: Runtime>(
        app: &AppHandle<R>,
        number: String,
        line_username: String,
        display_name: String,
        with_video: bool,
        _from_angular: bool,
    ) -> Result<bool> {
        log::info!("[SIP Plugin - iOS] makeCall via Swift plugin, line_username={}", line_username);
        let response = app.sip_plugin().make_call(number, Some(line_username), Some(display_name), with_video)?;
        Ok(response.success)
    }

    pub fn request_registration_states_impl<R: Runtime>(app: &AppHandle<R>) -> Result<EmptyResponse> {
        log::info!("[SIP Plugin - iOS] requestRegistrationStates via Swift plugin");
        app.sip_plugin().request_registration_states()
    }

    pub fn biometric_login_impl<R: Runtime>(app: &AppHandle<R>) -> Result<crate::models::BiometricLoginResponse> {
        log::info!("[SIP Plugin - iOS] biometricLogin via Swift plugin");
        app.sip_plugin().biometric_login()
    }

    pub fn save_biometric_credentials_impl<R: Runtime>(app: &AppHandle<R>, email: String, password: String) -> Result<bool> {
        log::info!("[SIP Plugin - iOS] saveBiometricCredentials via Swift plugin");
        let response = app.sip_plugin().save_biometric_credentials(email, password)?;
        Ok(response.success)
    }

    pub fn has_biometric_credentials_impl<R: Runtime>(app: &AppHandle<R>) -> Result<bool> {
        log::info!("[SIP Plugin - iOS] hasBiometricCredentials via Swift plugin");
        let response = app.sip_plugin().has_biometric_credentials()?;
        Ok(response.success)
    }

    pub fn clear_biometric_credentials_impl<R: Runtime>(app: &AppHandle<R>) -> Result<bool> {
        log::info!("[SIP Plugin - iOS] clearBiometricCredentials via Swift plugin");
        let response = app.sip_plugin().clear_biometric_credentials()?;
        Ok(response.success)
    }

    pub fn get_device_name_impl<R: Runtime>(app: &AppHandle<R>) -> Result<String> {
        log::info!("[SIP Plugin - iOS] getDeviceName via Swift plugin");
        let response = app.sip_plugin().get_device_name()?;
        Ok(response.value)
    }
}

// ============================================================================
// Desktop: Stub (usa sip.js nella WebView)
// ============================================================================

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop {
    use super::*;

    pub fn init_core_impl<R: Runtime>(_app: &AppHandle<R>) -> Result<EmptyResponse> {
        log::warn!("[SIP Plugin - Desktop] Native SIP not supported, use sip.js in WebView");
        Ok(EmptyResponse {})
    }

    pub fn register_line_impl(_request: RegisterRequest) -> Result<EmptyResponse> {
        log::warn!("[SIP Plugin - Desktop] Native SIP not supported, use sip.js in WebView");
        Ok(EmptyResponse {})
    }

    pub fn unregister_all_impl() -> Result<EmptyResponse> {
        log::warn!("[SIP Plugin - Desktop] Native SIP not supported, use sip.js in WebView");
        Ok(EmptyResponse {})
    }

    pub fn shutdown_impl() -> Result<EmptyResponse> {
        log::warn!("[SIP Plugin - Desktop] Native SIP not supported, use sip.js in WebView");
        Ok(EmptyResponse {})
    }

    pub fn register_from_storage_impl<R: Runtime>(_app: &AppHandle<R>) -> Result<EmptyResponse> {
        log::warn!("[SIP Plugin - Desktop] Native SIP not supported, use sip.js in WebView");
        Ok(EmptyResponse {})
    }

    pub fn check_and_register_line_impl(_line_number: String) -> Result<String> {
        log::warn!("[SIP Plugin - Desktop] Native SIP not supported, use sip.js in WebView");
        Ok("not_registered".to_string())
    }

    pub fn make_call_impl(_number: String, _line_username: String, _display_name: String, _with_video: bool, _from_angular: bool) -> Result<bool> {
        log::warn!("[SIP Plugin - Desktop] Native SIP not supported, use sip.js in WebView");
        Ok(false)
    }

    pub fn get_device_name_impl() -> Result<String> {
        log::info!("[SIP Plugin - Desktop] Getting hostname...");
        let name = hostname::get()
            .map(|h| h.to_string_lossy().to_string())
            .unwrap_or_else(|_| "Unknown".to_string());
        log::info!("[SIP Plugin - Desktop] Hostname: {}", name);
        Ok(name)
    }
}

// ============================================================================
// Comandi Tauri esposti al frontend
// ============================================================================

#[tauri::command]
pub fn init_core<R: Runtime>(app: AppHandle<R>) -> Result<EmptyResponse> {
    #[cfg(target_os = "android")]
    return android::init_core_impl(&app);

    #[cfg(target_os = "ios")]
    return ios::init_core_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::init_core_impl(&app);
}

/// UNIFIED: Single command for registering from storage, with optional server override
/// - Angular login: invoke('plugin:sip|register_from_storage') - uses sipServer from credentials
/// - Push notification: invoke('plugin:sip|register_from_storage', { serverOverride: "hostname" }) - uses server from push
#[tauri::command]
pub fn register_from_storage<R: Runtime>(
    app: AppHandle<R>,
    server_override: Option<String>,
) -> Result<EmptyResponse> {
    #[cfg(target_os = "android")]
    return android::register_from_storage_impl(&app, server_override);

    #[cfg(target_os = "ios")]
    return ios::register_from_storage_impl(&app, server_override);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::register_from_storage_impl(&app);
}

#[tauri::command]
pub fn unregister_all<R: Runtime>(app: AppHandle<R>) -> Result<EmptyResponse> {
    #[cfg(target_os = "android")]
    return android::unregister_all_impl();

    #[cfg(target_os = "ios")]
    return ios::unregister_all_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::unregister_all_impl();
}

#[tauri::command]
pub fn register_line(request: RegisterRequest) -> Result<EmptyResponse> {
    #[cfg(target_os = "android")]
    return android::register_line_impl(request);

    #[cfg(target_os = "ios")]
    return ios::register_line_impl(request);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::register_line_impl(request);
}

#[tauri::command]
pub fn unregister_line<R: Runtime>(app: AppHandle<R>) -> Result<EmptyResponse> {
    unregister_all(app)
}

#[tauri::command]
pub fn check_and_register_line<R: Runtime>(app: AppHandle<R>, line_number: String) -> Result<String> {
    #[cfg(target_os = "android")]
    return android::check_and_register_line_impl(line_number);

    #[cfg(target_os = "ios")]
    return ios::check_and_register_line_impl(&app, line_number);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::check_and_register_line_impl(line_number);
}

#[tauri::command]
pub fn shutdown_core<R: Runtime>(app: AppHandle<R>) -> Result<EmptyResponse> {
    #[cfg(target_os = "android")]
    return android::shutdown_impl();

    #[cfg(target_os = "ios")]
    return ios::shutdown_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::shutdown_impl();
}

#[tauri::command]
pub fn make_call<R: Runtime>(
    app: AppHandle<R>,
    number: String,
    line_username: String,
    display_name: String,
    with_video: Option<bool>,
    from_angular: Option<bool>,
) -> Result<bool> {
    let video = with_video.unwrap_or(false);
    let angular = from_angular.unwrap_or(true);

    #[cfg(target_os = "android")]
    return android::make_call_impl(number, line_username, display_name, video, angular);

    #[cfg(target_os = "ios")]
    return ios::make_call_impl(&app, number, line_username, display_name, video, angular);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::make_call_impl(number, line_username, display_name, video, angular);
}

/// BIOMETRIC_LOGIN: Authenticate with biometrics and retrieve stored login credentials
/// Added by Claude Code on 2025-11-28
/// NOTE: Must be sync (not async) to run on the correct thread with app's class loader
#[tauri::command]
pub fn biometric_login<R: Runtime>(app: AppHandle<R>) -> Result<BiometricLoginResponse> {
    #[cfg(target_os = "android")]
    return android::biometric_login_impl();

    #[cfg(target_os = "ios")]
    return ios::biometric_login_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return Err(Error::NotSupported("Biometric login only available on mobile".to_string()));
}

/// SAVE_BIOMETRIC_CREDENTIALS: Save login credentials for biometric authentication
/// Added by Claude Code on 2025-11-28
#[tauri::command]
pub fn save_biometric_credentials<R: Runtime>(app: AppHandle<R>, email: String, password: String) -> Result<bool> {
    #[cfg(target_os = "android")]
    return android::save_biometric_credentials_impl(email, password);

    #[cfg(target_os = "ios")]
    return ios::save_biometric_credentials_impl(&app, email, password);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return Err(Error::NotSupported("Biometric login only available on mobile".to_string()));
}

/// HAS_BIOMETRIC_CREDENTIALS: Check if biometric credentials are stored
/// Added by Claude Code on 2025-11-28
#[tauri::command]
pub fn has_biometric_credentials<R: Runtime>(app: AppHandle<R>) -> Result<bool> {
    #[cfg(target_os = "android")]
    return android::has_biometric_credentials_impl();

    #[cfg(target_os = "ios")]
    return ios::has_biometric_credentials_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return Ok(false);
}

/// CLEAR_BIOMETRIC_CREDENTIALS: Clear stored biometric credentials
#[tauri::command]
pub fn clear_biometric_credentials<R: Runtime>(app: AppHandle<R>) -> Result<bool> {
    #[cfg(target_os = "android")]
    return android::clear_biometric_credentials_impl();

    #[cfg(target_os = "ios")]
    return ios::clear_biometric_credentials_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return Ok(false);
}

/// REQUEST_STATE_FIX: Request current registration states from :call process
/// Call this after loading lines to get current state (in case events arrived before lines existed)
#[tauri::command]
pub fn request_registration_states<R: Runtime>(app: AppHandle<R>) -> Result<EmptyResponse> {
    #[cfg(target_os = "android")]
    return android::request_registration_states_impl();

    #[cfg(target_os = "ios")]
    return ios::request_registration_states_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return Ok(EmptyResponse {});
}

/// Get device name (hostname on desktop, friendly name on mobile)
#[tauri::command]
pub fn get_device_name<R: Runtime>(app: AppHandle<R>) -> Result<String> {
    #[cfg(target_os = "android")]
    return android::get_device_name_impl();

    #[cfg(target_os = "ios")]
    return ios::get_device_name_impl(&app);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    return desktop::get_device_name_impl();
}
