import {invoke, Channel} from "@tauri-apps/api/core";
import {listen, UnlistenFn, Event} from "@tauri-apps/api/event";

export enum LinphoneRegistrationState {
    None = 'none',
    Progress = 'progress',
    Ok = 'ok',
    Cleared = 'cleared',
    Failed = 'failed',
    Refreshing = 'refreshing',
}

export interface LinphoneRegistrationStateChangedEvent {
    idkey: String,
    state: LinphoneRegistrationState,
}

export interface LinphoneAccount {
    idkey: string,
}

export enum LinphoneCallState {
    Idle = 'idle',
    IncomingReceived = 'incomingReceived',
    PushIncomingReceived = 'pushIncomingReceived',
    OutgoingInit = 'outgoingInit',
    OutgoingProgress = 'outgoingProgress',
    OutgoingRinging = 'outgoingRinging',
    OutgoingEarlyMedia = 'outgoingEarlyMedia',
    Connected = 'connected',
    StreamsRunning = 'streamsRunning',
    Pausing = 'pausing',
    Paused = 'paused',
    Resuming = 'resuming',
    Referred = 'referred',
    Error = 'error',
    End = 'end',
    PausedByRemote = 'pausedByRemote',
    UpdatedByRemote = 'updatedByRemote',
    IncomingEarlyMedia = 'incomingEarlyMedia',
    Updating = 'updating',
    Released = 'released',
    EarlyUpdatedByRemote = 'earlyUpdatedByRemote',
    EarlyUpdating = 'earlyUpdating',
}

export enum LinphoneCallDirection {
    Incoming = 'incoming',
    Outgoing = 'outgoing',
}

export interface LinphoneCallIdUpdatedEvent {
    previousCallId: string,
    currentCallId: string,
}

export enum LinphoneAudioDeviceType {
    Unknown = 'unknown',
    Microphone = 'microphone',
    Earpiece = 'earpiece',
    Speaker = 'speaker',
    Bluetooth = 'bluetooth',
    BluetoothA2dp = 'bluetoothA2dp',
    Telephony = 'telephony',
    AuxLine = 'auxLine',
    GenericUsb = 'genericUsb',
    Headset = 'headset',
    Headphones = 'headphones',
    HearingAid = 'hearingAid',
}

export enum LinphoneAudioDeviceCapabilities {
    Record = 'record',
    Play = 'play',
    All = 'all',
}

export interface LinphoneAudioDevice {
    id: string,
    name: string,
    deviceType: LinphoneAudioDeviceType,
    capabilities: LinphoneAudioDeviceCapabilities,
}

export interface LinphoneCall {
    callId: string,
    idkey: string,
    remoteAddress: string,
    assertedIdentity: string | null,
    remoteParty: string | null,
    state: LinphoneCallState,
    direction: LinphoneCallDirection,
    videoEnabled: boolean,
    microphoneGain: number,
    speakerGain: number,
    inConference: boolean,
}

export interface LinphoneVideoFrame {
    data: number[],
    width: number,
    height: number,
    source: 'preview' | 'remote',
}

export enum LinphoneLogLevel {
    Debug = 'debug',
    Trace = 'trace',
    Message = 'message',
    Warning = 'warning',
    Error = 'error',
    Fatal = 'fatal',
}

export interface LinphoneLogMessage {
    level: LinphoneLogLevel,
    message: string,
}

export interface LinphoneNotifyEvent {
    event: string,
    uri: string,
    contentType: string | null,
    body: string | null,
}

export enum LinphoneSubscriptionState {
    None = 'none',
    OutgoingProgress = 'outgoingProgress',
    IncomingReceived = 'incomingReceived',
    Pending = 'pending',
    Active = 'active',
    Terminated = 'terminated',
    Error = 'error',
    Expiring = 'expiring',
}

export interface LinphoneSubscriptionStateChangedEvent {
    uri: string,
    event: string,
    state: LinphoneSubscriptionState,
}

export interface LinphoneConferenceParticipant {
    address: string,
}

export enum LinphoneConferenceState {
    None = 'none',
    Instantiated = 'instantiated',
    CreationPending = 'creationPending',
    Created = 'created',
    CreationFailed = 'creationFailed',
    TerminationPending = 'terminationPending',
    Terminated = 'terminated',
    TerminationFailed = 'terminationFailed',
    Deleted = 'deleted',
}

export interface LinphoneConference {
    state: LinphoneConferenceState,
    microphoneMuted: boolean,
    inConference: boolean,
}

export interface LinphoneCodec {
    mimeType: string,
    clockRate: number,
    channels: number,
    enabled: boolean,
}

export enum LinphoneTransportType {
    Udp = 'udp',
    Tcp = 'tcp',
    Tls = 'tls',
}

export const initialize: () => Promise<void> = () => invoke("plugin:linphone|initialize");

export const register: (idkey: string, domain: string, username: string, password: string, server: string, expires: number, transport: LinphoneTransportType, port: number) => Promise<LinphoneRegistrationState> =
    (idkey, domain, username, password, server, expires, transport, port) => invoke("plugin:linphone|register", { idkey, domain, username, password, server, expires, transport, port });

export const unregister: (idkey: string) => Promise<void> = idkey => invoke("plugin:linphone|unregister", { idkey });

export const call: (idkey: string, uri: string) => Promise<void> = (idkey, uri) => invoke("plugin:linphone|call", { idkey, uri });

export const accept: (callId: string) => Promise<void> = callId => invoke("plugin:linphone|accept", { callId });

export const decline: (callId: string) => Promise<void> = callId => invoke("plugin:linphone|decline", { callId });

export const terminate: (callId: string) => Promise<void> = callId => invoke("plugin:linphone|terminate", { callId });

export const pause: (callId: string) => Promise<void> = callId => invoke("plugin:linphone|pause", { callId });

export const resume: (callId: string) => Promise<void> = callId => invoke("plugin:linphone|resume", { callId });

export const getAudioDevices: () => Promise<LinphoneAudioDevice[]> = () => invoke("plugin:linphone|get_audio_devices");

export const setInputAudioDevice: (deviceId: string) => Promise<void> = deviceId => invoke("plugin:linphone|set_input_audio_device", { deviceId });

export const setOutputAudioDevice: (deviceId: string) => Promise<void> = deviceId => invoke("plugin:linphone|set_output_audio_device", { deviceId });

export const setRingerDevice: (deviceId: string) => Promise<void> = deviceId => invoke("plugin:linphone|set_ringer_device", { deviceId });

export const getVideoDevices: () => Promise<string[]> = () => invoke("plugin:linphone|get_video_devices");

export const setVideoDevice: (name: string) => Promise<void> = name => invoke("plugin:linphone|set_video_device", { name });

export const setIpv6Enabled: (enabled: boolean) => Promise<void> = enabled => invoke("plugin:linphone|set_ipv6_enabled", { enabled });

export const getAudioCodecs: () => Promise<LinphoneCodec[]> = () => invoke("plugin:linphone|get_audio_codecs");

export const getVideoCodecs: () => Promise<LinphoneCodec[]> = () => invoke("plugin:linphone|get_video_codecs");

export const setAudioCodecs: (codecs: LinphoneCodec[]) => Promise<void> = codecs => invoke("plugin:linphone|set_audio_codecs", { codecs });

export const setVideoCodecs: (codecs: LinphoneCodec[]) => Promise<void> = codecs => invoke("plugin:linphone|set_video_codecs", { codecs });

export const reloadMsPlugins: () => Promise<void> = () => invoke("plugin:linphone|reload_ms_plugins");

export const checkOpenH264: () => Promise<boolean> = () => invoke("plugin:linphone|check_openh264");

export const canDownloadOpenH264: () => Promise<boolean> = () => invoke("plugin:linphone|can_download_openh264");

export const downloadOpenH264: () => Promise<void> = () => invoke("plugin:linphone|download_openh264");

export const setMicrophoneMuted: (callId: string, muted: boolean) => Promise<void> = (callId, muted) => invoke("plugin:linphone|set_microphone_muted", { callId, muted });

export const setMicrophoneVolumeGain: (callId: string, level: number) => Promise<void> = (callId, level) => invoke("plugin:linphone|set_microphone_volume_gain", { callId, level });

export const setSpeakerVolumeGain: (callId: string, level: number) => Promise<void> = (callId, level) => invoke("plugin:linphone|set_speaker_volume_gain", { callId, level });

export const sendDtmf: (callId: string, digit: string) => Promise<void> = (callId, digit) => invoke("plugin:linphone|send_dtmf", { callId, digit });

export const getCalls: () => Promise<LinphoneCall[]> = () => invoke("plugin:linphone|get_calls");

export const getAccounts: () => Promise<LinphoneAccount[]> = () => invoke("plugin:linphone|get_accounts");

export const transferTo: (callId: string, uri: string) => Promise<void> = (callId, uri) => invoke("plugin:linphone|transfer_to", { callId, uri });

export const transferToAnother: (callId: string, destCallId: string) => Promise<void> = (callId, destCallId) => invoke("plugin:linphone|transfer_to_another", { callId, destCallId });

export const setVideoEnabled: (callId: string, enabled: boolean) => Promise<void> = (callId, enabled) => invoke("plugin:linphone|set_video_enabled", { callId, enabled });

export const onRegistrationStateChanged: (handler: (event: Event<LinphoneRegistrationStateChangedEvent>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneRegistrationStateChangedEvent>('linphone:registration-state-changed', handler);

export const onCallStateChanged: (handler: (event: Event<LinphoneCall>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneCall>('linphone:call-state-changed', handler);

export const onCallIdUpdated: (handler: (event: Event<LinphoneCallIdUpdatedEvent>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneCallIdUpdatedEvent>('linphone:call-id-updated', handler);

export const receiveRemoteVideoFrames: (channel: Channel<LinphoneVideoFrame>) => Promise<void> =
    channel => invoke("plugin:linphone|receive_video_frames", { channel, source: 'remote' });

export const receivePreviewVideoFrames: (channel: Channel<LinphoneVideoFrame>) => Promise<void> =
    channel => invoke("plugin:linphone|receive_video_frames", { channel, source: 'preview' });

export const onLogMessage: (handler: (event: Event<LinphoneLogMessage>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneLogMessage>('linphone:log-message', handler);

export const subscribe: (uri: string, event: string, expires: number) => Promise<LinphoneSubscriptionState> =
    (uri, event, expires) => invoke("plugin:linphone|subscribe", { uri, event, expires });

export const startConference: (callIds: string[]) => Promise<void> =
    (callIds) => invoke("plugin:linphone|start_conference", { callIds });

export const terminateConference: () => Promise<void> =
    () => invoke("plugin:linphone|terminate_conference");

export const addParticipant: (callId: string) => Promise<void> =
    (callId) => invoke("plugin:linphone|add_participant", { callId });

export const removeParticipant: (callId: string) => Promise<void> =
    (callId) => invoke("plugin:linphone|remove_participant", { callId });

export const setConferenceMicrophoneMuted: (muted: boolean) => Promise<void> =
    (muted) => invoke("plugin:linphone|set_conference_microphone_muted", { muted });

export const getConference: () => Promise<LinphoneConference | null> =
    () => invoke("plugin:linphone|get_conference");

export const leaveConference: () => Promise<void> =
    () => invoke("plugin:linphone|leave_conference");

export const enterConference: () => Promise<void> =
    () => invoke("plugin:linphone|enter_conference");

export const onNotifyEvent: (handler: (event: Event<LinphoneNotifyEvent>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneNotifyEvent>('linphone:notify-event', handler);

export const onSubscriptionStateChanged: (handler: (event: Event<LinphoneSubscriptionStateChangedEvent>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneSubscriptionStateChangedEvent>('linphone:subscription-state-changed', handler);

export const onConferenceParticipantAdded: (handler: (event: Event<LinphoneConferenceParticipant>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneConferenceParticipant>('linphone:conference-participant-added', handler);

export const onConferenceParticipantRemoved: (handler: (event: Event<LinphoneConferenceParticipant>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneConferenceParticipant>('linphone:conference-participant-removed', handler);

export const onConferenceStateChanged: (handler: (event: Event<LinphoneConference>) => void) => Promise<UnlistenFn> =
    handler => listen<LinphoneConference>('linphone:conference-state-changed', handler);
