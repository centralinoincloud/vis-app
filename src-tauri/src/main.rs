// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(not(dev))]
    {
        const SENTRY_DSN: Option<&str> = option_env!("SENTRY_DSN");

        const BUILD_HASH: Option<&str> = option_env!("BUILD_HASH");

        if SENTRY_DSN.is_some() && BUILD_HASH.is_some() {
            let _guard = sentry::init((
                SENTRY_DSN,
                sentry::ClientOptions {
                    release: Some(
                        format!(
                            "{}@{}_{}",
                            env!("CARGO_PKG_NAME"),
                            env!("CARGO_PKG_VERSION"),
                            BUILD_HASH.unwrap()
                        )
                        .into(),
                    ),
                    ..Default::default()
                },
            ));
        }
    }

    vis_app_lib::run()
}
