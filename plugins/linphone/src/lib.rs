use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

pub use models::*;

#[cfg(desktop)]
mod desktop;

mod commands;
mod error;
mod models;

#[cfg(desktop)]
mod video_capture_filter;

pub use error::{Error, Result};

#[cfg(desktop)]
use desktop::Linphone;

pub trait LinphoneExt<R: Runtime> {
    fn linphone(&self) -> &Linphone<R>;
}

impl<R: Runtime, T: Manager<R>> LinphoneExt<R> for T {
    fn linphone(&self) -> &Linphone<R> {
        self.state::<Linphone<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("linphone")
        .invoke_handler(tauri::generate_handler![
            commands::initialize,
            commands::register,
            commands::unregister,
            commands::call,
            commands::accept,
            commands::decline,
            commands::terminate,
            commands::pause,
            commands::resume,
            commands::get_audio_devices,
            commands::set_input_audio_device,
            commands::set_output_audio_device,
            commands::set_ringer_device,
            commands::get_video_devices,
            commands::set_video_device,
            commands::set_ipv6_enabled,
            commands::get_audio_codecs,
            commands::get_video_codecs,
            commands::set_audio_codecs,
            commands::set_video_codecs,
            commands::reload_ms_plugins,
            commands::check_openh264,
            commands::can_download_openh264,
            commands::download_openh264,
            commands::set_microphone_muted,
            commands::set_microphone_volume_gain,
            commands::set_speaker_volume_gain,
            commands::send_dtmf,
            commands::get_calls,
            commands::get_accounts,
            commands::transfer_to,
            commands::transfer_to_another,
            commands::set_video_enabled,
            commands::receive_video_frames,
            commands::subscribe,
            commands::start_conference,
            commands::terminate_conference,
            commands::add_participant,
            commands::remove_participant,
            commands::set_conference_microphone_muted,
            commands::get_conference,
            commands::leave_conference,
            commands::enter_conference,
        ])
        .setup(|app, api| {
            #[cfg(desktop)]
            let linphone = desktop::init(app, api)?;
            app.manage(linphone);
            Ok(())
        })
        .build()
}
