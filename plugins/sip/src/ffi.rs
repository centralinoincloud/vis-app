// FFI bindings per la libreria C++ sipcore
// Questo modulo definisce le interfacce per chiamare le funzioni C da Rust

use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int};

// Callback types (corrispondono a quelli in sipcore.h)
pub type OnRegistrationStateCallback = extern "C" fn(code: c_int, reason: *const c_char);
pub type OnIncomingCallCallback = extern "C" fn(call_id: *const c_char, from: *const c_char, display_name: *const c_char);

// Dichiarazioni delle funzioni C da sipcore
// Su mobile (Android/iOS) queste vengono linkate dalla libreria sipcore
// Su desktop, forniamo implementazioni stub
#[cfg(any(target_os = "android", target_os = "ios"))]
extern "C" {
    pub fn sip_init() -> c_int;
    pub fn sip_shutdown();
    pub fn sip_register(
        ws_server_url: *const c_char,
        username: *const c_char,
        password: *const c_char,
        domain: *const c_char,
        fcm_token: *const c_char,
        on_reg_state: OnRegistrationStateCallback,
    ) -> c_int;
    pub fn sip_unregister() -> c_int;
    pub fn sip_set_incoming_call_callback(callback: OnIncomingCallCallback);
}

// Implementazioni stub per desktop (per permettere la compilazione)
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub unsafe fn sip_init() -> c_int {
    -1 // Non supportato
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub unsafe fn sip_shutdown() {
    // Stub
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub unsafe fn sip_register(
    _ws_server_url: *const c_char,
    _username: *const c_char,
    _password: *const c_char,
    _domain: *const c_char,
    _fcm_token: *const c_char,
    _on_reg_state: OnRegistrationStateCallback,
) -> c_int {
    -1 // Non supportato
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub unsafe fn sip_unregister() -> c_int {
    -1 // Non supportato
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub unsafe fn sip_set_incoming_call_callback(_callback: OnIncomingCallCallback) {
    // Stub
}

// Helper per convertire String Rust in CString
pub fn to_cstring(s: &str) -> Result<CString, std::ffi::NulError> {
    CString::new(s)
}

// Helper per convertire *const c_char in String Rust
pub unsafe fn from_cstr(s: *const c_char) -> String {
    if s.is_null() {
        return String::new();
    }
    CStr::from_ptr(s).to_string_lossy().into_owned()
}
