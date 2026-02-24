use std::{env, fs, path::PathBuf};

const COMMANDS: &[&str] = &[
    "initialize",
    "register",
    "unregister",
    "call",
    "accept",
    "decline",
    "terminate",
    "pause",
    "resume",
    "get_audio_devices",
    "set_input_audio_device",
    "set_output_audio_device",
    "set_ringer_device",
    "get_video_devices",
    "set_video_device",
    "set_ipv6_enabled",
    "get_audio_codecs",
    "get_video_codecs",
    "set_audio_codecs",
    "set_video_codecs",
    "reload_ms_plugins",
    "check_openh264",
    "can_download_openh264",
    "download_openh264",
    "set_microphone_muted",
    "set_microphone_volume_gain",
    "set_speaker_volume_gain",
    "send_dtmf",
    "get_calls",
    "get_accounts",
    "transfer_to",
    "transfer_to_another",
    "set_video_enabled",
    "receive_video_frames",
    "subscribe",
    "start_conference",
    "terminate_conference",
    "add_participant",
    "remove_participant",
    "set_conference_microphone_muted",
    "get_conference",
    "leave_conference",
    "enter_conference",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();

    let _ = dotenvy::dotenv();

    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap();

    if target_os == "windows" {
        let sdk_path = env::var("LINPHONE_WIN_SDK_PATH").expect("LINPHONE_WIN_SDK_PATH not set");

        generate_bindings(&sdk_path, "bindings_win.rs");

        copy_windows_sdk_files(&sdk_path);
    }

    if target_os == "macos" {
        let sdk_path =
            env::var("LINPHONE_MACOS_SDK_PATH").expect("LINPHONE_MACOS_SDK_PATH not set");

        generate_bindings(&sdk_path, "bindings_macos.rs");
    }
}

fn copy_windows_sdk_files(sdk_path: &str) {
    let sdk_path = PathBuf::from(sdk_path);

    let bin_path = sdk_path.join("bin");

    let share_path = sdk_path.join("share");

    let out_dir = env::var("OUT_DIR").unwrap();

    let target_dir = PathBuf::from(&out_dir)
        .ancestors()
        .nth(3)
        .unwrap()
        .to_path_buf();

    if let Ok(entries) = fs::read_dir(&bin_path) {
        for entry in entries.flatten() {
            let path = entry.path();

            if path
                .extension()
                .map_or(false, |ext| ext == "dll" || ext == "pdb")
            {
                let dest = target_dir.join(path.file_name().unwrap());

                if !dest.exists() {
                    let _ = fs::copy(&path, &dest);
                }
            }
        }
    }

    let target_share = target_dir.join("share");

    if !target_share.exists() {
        copy_dir_recursive(&share_path.join("belr"), &target_share.join("belr"));
        copy_dir_recursive(&share_path.join("sounds"), &target_share.join("sounds"));
    }

    let plugins_src = sdk_path.join("lib").join("mediastreamer").join("plugins");

    let plugins_dst = target_dir.join("mediastreamer").join("plugins");

    if !plugins_dst.exists() && plugins_src.exists() {
        copy_dir_recursive(&plugins_src, &plugins_dst);
    }

    let ringtone_src = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("ringtone.wav");

    let ringtone_dst = target_dir.join("ringtone.wav");

    if !ringtone_dst.exists() && ringtone_src.exists() {
        let _ = fs::copy(&ringtone_src, &ringtone_dst);
    }
}

fn copy_dir_recursive(src: &PathBuf, dst: &PathBuf) {
    if let Ok(entries) = fs::read_dir(src) {
        let _ = fs::create_dir_all(dst);

        for entry in entries.flatten() {
            let path = entry.path();

            let dest = dst.join(entry.file_name());

            if path.is_dir() {
                copy_dir_recursive(&path, &dest);
            } else {
                let _ = fs::copy(&path, &dest);
            }
        }
    }
}

fn generate_bindings(sdk_path: &str, output_file: &str) {
    let include_path = format!("{}/include", sdk_path);

    let lib_path = format!("{}/lib", sdk_path);

    println!("cargo:rustc-link-search=native={}", lib_path);
    println!("cargo:rustc-link-lib=dylib=liblinphone");
    println!("cargo:rustc-link-lib=dylib=bctoolbox");
    println!("cargo:rustc-link-lib=dylib=mediastreamer2");
    println!("cargo:rustc-link-lib=dylib=ortp");

    let bindings = bindgen::Builder::default()
        .header(format!("{}/linphone/core.h", include_path))
        .header(format!("{}/linphone/factory.h", include_path))
        .header(format!("{}/linphone/call.h", include_path))
        .header(format!("{}/linphone/call_params.h", include_path))
        .header(format!("{}/linphone/logging.h", include_path))
        .header(format!("{}/bctoolbox/list.h", include_path))
        .header(format!("{}/mediastreamer2/msfilter.h", include_path))
        .header(format!("{}/mediastreamer2/msvideo.h", include_path))
        .header(format!("{}/mediastreamer2/msqueue.h", include_path))
        .header(format!("{}/mediastreamer2/msfactory.h", include_path))
        .header(format!("{}/ortp/str_utils.h", include_path))
        .clang_arg(format!("-I{}", include_path))
        .allowlist_function("linphone_.*")
        .allowlist_function("bctbx_.*")
        .allowlist_function("ms_.*")
        .allowlist_function("freemsg")
        .allowlist_function("getq")
        .allowlist_function("peekq")
        .allowlist_function("putq")
        .allowlist_function("qempty")
        .allowlist_type("Linphone.*")
        .allowlist_type("_Linphone.*")
        .allowlist_type("bctbx_.*")
        .allowlist_type("MS.*")
        .allowlist_type("_MS.*")
        .allowlist_type("mblk_t")
        .allowlist_type("_mblk_t")
        .allowlist_var("Linphone.*")
        .allowlist_var("_Linphone.*")
        .allowlist_var("MS_.*")
        .rustified_enum(".*")
        .derive_debug(true)
        .derive_default(true)
        .derive_eq(true)
        .derive_hash(true)
        .layout_tests(false)
        .parse_callbacks(Box::new(bindgen::CargoCallbacks::new()))
        .generate()
        .expect("unable to generate bindings");

    let out_path = PathBuf::from(env::var("OUT_DIR").unwrap());

    bindings
        .write_to_file(out_path.join(output_file))
        .expect("couldn't write bindings!");
}
