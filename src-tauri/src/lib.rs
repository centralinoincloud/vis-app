use serde::Serialize;
use tauri::Manager;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    pub domain: String,
    pub vis_api_url: String,
    pub vis_chat_api_url: String,
    pub vis_chat_ws_url: String,
    pub ms_store_appid: Option<String>,
    pub sentry_dsn: Option<String>,
    pub build_hash: Option<String>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .setup(|_app| {
            #[cfg(debug_assertions)]
            _app.get_webview_window("main").unwrap().open_devtools();

            #[cfg(desktop)]
            {
                use tauri::{
                    menu::{Menu, MenuItem},
                    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
                };

                TrayIconBuilder::with_id("default")
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "quit" => {
                            app.exit(0);
                        }
                        _ => (),
                    })
                    .on_tray_icon_event(|tray, event| match event {
                        TrayIconEvent::DoubleClick {
                            button: MouseButton::Left,
                            ..
                        } => {
                            let app = tray.app_handle();

                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.unminimize();
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                        _ => (),
                    })
                    .menu(&Menu::with_items(
                        _app,
                        &[&MenuItem::with_id(
                            _app,
                            "quit",
                            "Quit",
                            true,
                            None::<&str>,
                        )?],
                    )?)
                    .show_menu_on_left_click(true)
                    .icon(_app.default_window_icon().unwrap().clone())
                    .build(_app)?;
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![is_dev, get_environment])
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .clear_targets()
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Stdout,
                ))
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Webview,
                ))
                .build(),
        );

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            let window = app.get_webview_window("main").expect("no main window");

            let _ = window.show();

            let _ = window.set_focus();
        }));

        builder = builder.plugin(tauri_plugin_process::init());

        builder = builder.plugin(tauri_plugin_cli::init());

        builder = builder.plugin(tauri_plugin_positioner::init());

        builder = builder.plugin(tauri_plugin_shell::init());

        builder = builder.plugin(tauri_plugin_opener::init());

        builder = builder.plugin(tauri_plugin_linphone::init());
    }

    #[cfg(mobile)]
    {
        builder = builder.plugin(tauri_plugin_safe_area_insets::init());

        builder = builder.plugin(tauri_plugin_sip::init());
    }

    builder
        .plugin(tauri_plugin_deep_link::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
fn is_dev() -> bool {
    cfg!(dev)
}

#[tauri::command]
fn get_environment() -> Environment {
    Environment {
        domain: option_env!("DOMAIN")
            .expect("missing DOMAIN env var")
            .to_string(),
        vis_api_url: option_env!("VIS_API_URL")
            .expect("missing VIS_API_URL env var")
            .to_string(),
        vis_chat_api_url: option_env!("VIS_CHAT_API_URL")
            .expect("missing VIS_CHAT_API_URL env var")
            .to_string(),
        vis_chat_ws_url: option_env!("VIS_CHAT_WS_URL")
            .expect("missing VIS_CHAT_WS_URL env var")
            .to_string(),
        ms_store_appid: option_env!("MS_STORE_APPID").map(String::from),
        sentry_dsn: option_env!("SENTRY_DSN").map(String::from),
        build_hash: option_env!("BUILD_HASH").map(String::from),
    }
}
