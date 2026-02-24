// Build script per tauri-plugin-sip
// Questo script si occupa di linkare la libreria sipcore compilata

const COMMANDS: &[&str] = &[
    "init_core",
    "register_from_storage",
    "unregister_all",
    "register_line",
    "unregister_line",
    "check_and_register_line",
    "shutdown_core",
    "make_call",
    "biometric_login",
    "save_biometric_credentials",
    "has_biometric_credentials",
    "request_registration_states"  // REQUEST_STATE_FIX: Added 2025-12-01
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();

    // Link alla libreria sipcore
    // Su Android/iOS la libreria sarà già compilata e inclusa nelle rispettive cartelle
    #[cfg(target_os = "android")]
    {
        println!("cargo:rustc-link-lib=dylib=sipcore");
        println!("cargo:rustc-link-search=native=android/jniLibs");
    }

    #[cfg(target_os = "ios")]
    {
        println!("cargo:rustc-link-lib=static=sipcore");
        println!("cargo:rustc-link-search=native=ios");
    }

    // Su desktop (per testing) non linkaremo la libreria
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        println!("cargo:warning=SIP plugin is only supported on Android and iOS");
    }
}
