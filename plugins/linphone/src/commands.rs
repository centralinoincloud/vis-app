use tauri::ipc::Channel;
use tauri::{command, AppHandle, Runtime};

use crate::models::{
    Account, AudioDevice, Call, Codec, Conference, RegistrationState, SubscriptionState,
    TransportType, VideoFrame, VideoFrameSource,
};
use crate::LinphoneExt;
use crate::Result;

#[command]
pub(crate) async fn initialize<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.linphone().initialize()
}

#[command]
pub(crate) async fn register<R: Runtime>(
    app: AppHandle<R>,
    idkey: String,
    domain: String,
    username: String,
    password: String,
    server: String,
    expires: i32,
    transport: TransportType,
    port: i32,
) -> Result<RegistrationState> {
    app.linphone().register(
        idkey, domain, username, password, server, expires, transport, port,
    )
}

#[command]
pub(crate) async fn unregister<R: Runtime>(app: AppHandle<R>, idkey: String) -> Result<()> {
    app.linphone().unregister(idkey)
}

#[command]
pub(crate) async fn call<R: Runtime>(app: AppHandle<R>, idkey: String, uri: String) -> Result<()> {
    app.linphone().call(idkey, uri)
}

#[command]
pub(crate) async fn accept<R: Runtime>(app: AppHandle<R>, call_id: String) -> Result<()> {
    app.linphone().accept(call_id)
}

#[command]
pub(crate) async fn decline<R: Runtime>(app: AppHandle<R>, call_id: String) -> Result<()> {
    app.linphone().decline(call_id)
}

#[command]
pub(crate) async fn terminate<R: Runtime>(app: AppHandle<R>, call_id: String) -> Result<()> {
    app.linphone().terminate(call_id)
}

#[command]
pub(crate) async fn pause<R: Runtime>(app: AppHandle<R>, call_id: String) -> Result<()> {
    app.linphone().pause(call_id)
}

#[command]
pub(crate) async fn resume<R: Runtime>(app: AppHandle<R>, call_id: String) -> Result<()> {
    app.linphone().resume(call_id)
}

#[command]
pub(crate) async fn get_audio_devices<R: Runtime>(app: AppHandle<R>) -> Result<Vec<AudioDevice>> {
    app.linphone().get_audio_devices()
}

#[command]
pub(crate) async fn set_input_audio_device<R: Runtime>(
    app: AppHandle<R>,
    device_id: String,
) -> Result<()> {
    app.linphone().set_input_audio_device(device_id)
}

#[command]
pub(crate) async fn set_output_audio_device<R: Runtime>(
    app: AppHandle<R>,
    device_id: String,
) -> Result<()> {
    app.linphone().set_output_audio_device(device_id)
}

#[command]
pub(crate) async fn set_ringer_device<R: Runtime>(
    app: AppHandle<R>,
    device_id: String,
) -> Result<()> {
    app.linphone().set_ringer_device(device_id)
}

#[command]
pub(crate) async fn get_video_devices<R: Runtime>(app: AppHandle<R>) -> Result<Vec<String>> {
    app.linphone().get_video_devices()
}

#[command]
pub(crate) async fn set_video_device<R: Runtime>(app: AppHandle<R>, name: String) -> Result<()> {
    app.linphone().set_video_device(name)
}

#[command]
pub(crate) async fn set_ipv6_enabled<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<()> {
    app.linphone().set_ipv6_enabled(enabled)
}

#[command]
pub(crate) async fn get_audio_codecs<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Codec>> {
    app.linphone().get_audio_codecs()
}

#[command]
pub(crate) async fn get_video_codecs<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Codec>> {
    app.linphone().get_video_codecs()
}

#[command]
pub(crate) async fn set_audio_codecs<R: Runtime>(
    app: AppHandle<R>,
    codecs: Vec<Codec>,
) -> Result<()> {
    app.linphone().set_audio_codecs(codecs)
}

#[command]
pub(crate) async fn set_video_codecs<R: Runtime>(
    app: AppHandle<R>,
    codecs: Vec<Codec>,
) -> Result<()> {
    app.linphone().set_video_codecs(codecs)
}

#[command]
pub(crate) async fn reload_ms_plugins<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.linphone().reload_ms_plugins()
}

#[command]
pub(crate) async fn check_openh264<R: Runtime>(app: AppHandle<R>) -> Result<bool> {
    app.linphone().check_openh264()
}

#[command]
pub(crate) async fn download_openh264<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.linphone().download_openh264().await
}

#[command]
pub(crate) async fn can_download_openh264<R: Runtime>(app: AppHandle<R>) -> Result<bool> {
    app.linphone().can_download_openh264()
}

#[command]
pub(crate) async fn set_microphone_muted<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
    muted: bool,
) -> Result<()> {
    app.linphone().set_microphone_muted(call_id, muted)
}

#[command]
pub(crate) async fn set_microphone_volume_gain<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
    level: f32,
) -> Result<()> {
    app.linphone().set_microphone_volume_gain(call_id, level)
}

#[command]
pub(crate) async fn set_speaker_volume_gain<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
    level: f32,
) -> Result<()> {
    app.linphone().set_speaker_volume_gain(call_id, level)
}

#[command]
pub(crate) async fn send_dtmf<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
    digit: char,
) -> Result<()> {
    app.linphone().send_dtmf(call_id, digit)
}

#[command]
pub(crate) async fn get_calls<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Call>> {
    app.linphone().get_calls()
}

#[command]
pub(crate) async fn get_accounts<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Account>> {
    app.linphone().get_accounts()
}

#[command]
pub(crate) async fn transfer_to<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
    uri: String,
) -> Result<()> {
    app.linphone().transfer_to(call_id, uri)
}

#[command]
pub(crate) async fn transfer_to_another<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
    dest_call_id: String,
) -> Result<()> {
    app.linphone().transfer_to_another(call_id, dest_call_id)
}

#[command]
pub(crate) async fn set_video_enabled<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
    enabled: bool,
) -> Result<()> {
    app.linphone().set_video_enabled(call_id, enabled)
}

#[command]
pub(crate) async fn receive_video_frames<R: Runtime>(
    app: AppHandle<R>,
    channel: Channel<VideoFrame>,
    source: VideoFrameSource,
) -> Result<()> {
    app.linphone().receive_video_frames(channel, source)
}

#[command]
pub(crate) async fn subscribe<R: Runtime>(
    app: AppHandle<R>,
    uri: String,
    event: String,
    expires: i32,
) -> Result<SubscriptionState> {
    app.linphone().subscribe(uri, event, expires)
}

#[command]
pub(crate) async fn start_conference<R: Runtime>(
    app: AppHandle<R>,
    call_ids: Vec<String>,
) -> Result<()> {
    app.linphone().start_conference(call_ids)
}

#[command]
pub(crate) async fn terminate_conference<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.linphone().terminate_conference()
}

#[command]
pub(crate) async fn add_participant<R: Runtime>(app: AppHandle<R>, call_id: String) -> Result<()> {
    app.linphone().add_participant(call_id)
}

#[command]
pub(crate) async fn remove_participant<R: Runtime>(
    app: AppHandle<R>,
    call_id: String,
) -> Result<()> {
    app.linphone().remove_participant(call_id)
}

#[command]
pub(crate) async fn set_conference_microphone_muted<R: Runtime>(
    app: AppHandle<R>,
    muted: bool,
) -> Result<()> {
    app.linphone().set_conference_microphone_muted(muted)
}

#[command]
pub(crate) async fn get_conference<R: Runtime>(app: AppHandle<R>) -> Result<Option<Conference>> {
    app.linphone().get_conference()
}

#[command]
pub(crate) async fn leave_conference<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.linphone().leave_conference()
}

#[command]
pub(crate) async fn enter_conference<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.linphone().enter_conference()
}
