use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, Runtime,
};

pub use models::*;
mod error;
mod models;
pub use error::{Error, Result};

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.plugin.safeareainsets";

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_safe_area_insets);

pub struct SafeAreaInsets<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> SafeAreaInsets<R> {
    pub fn get_insets(&self) -> Result<Insets> {
        self.0
            .run_mobile_plugin("getInsets", ())
            .map_err(Into::into)
    }
}

pub trait SafeAreaInsetsExt<R: Runtime> {
    fn safe_area_insets(&self) -> &SafeAreaInsets<R>;
}

impl<R: Runtime, T: Manager<R>> SafeAreaInsetsExt<R> for T {
    fn safe_area_insets(&self) -> &SafeAreaInsets<R> {
        self.state::<SafeAreaInsets<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("safe-area-insets")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin(crate::PLUGIN_IDENTIFIER, "InsetPlugin")?;

            #[cfg(target_os = "ios")]
            let handle = api.register_ios_plugin(init_plugin_safe_area_insets)?;

            app.manage(crate::SafeAreaInsets(handle));

            Ok(())
        })
        .build()
}
