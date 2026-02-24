import {Injectable} from "@angular/core";
import {
    initialize, register, unregister, call, accept, decline, terminate, pause, resume,
    onRegistrationStateChanged, LinphoneRegistrationStateChangedEvent, LinphoneRegistrationState,
    LinphoneTransportType, onCallStateChanged, LinphoneCall, onCallIdUpdated, LinphoneCallIdUpdatedEvent,
    setRingerDevice, getAudioDevices, setInputAudioDevice, setOutputAudioDevice, getVideoDevices, setVideoDevice,
    setMicrophoneMuted, sendDtmf, getCalls, transferTo, transferToAnother, setVideoEnabled, receiveRemoteVideoFrames,
    receivePreviewVideoFrames, LinphoneVideoFrame, onLogMessage, LinphoneLogMessage, setMicrophoneVolumeGain,
    setSpeakerVolumeGain, onNotifyEvent, LinphoneNotifyEvent, subscribe, getAccounts, LinphoneAccount,
    onSubscriptionStateChanged, LinphoneSubscriptionStateChangedEvent, LinphoneSubscriptionState, getAudioCodecs,
    getVideoCodecs, setAudioCodecs, setVideoCodecs, setIpv6Enabled, checkOpenH264, downloadOpenH264, reloadMsPlugins,
    LinphoneCodec, LinphoneAudioDevice, canDownloadOpenH264, startConference, onConferenceParticipantAdded,
    onConferenceParticipantRemoved, terminateConference, addParticipant, removeParticipant, onConferenceStateChanged,
    setConferenceMicrophoneMuted, LinphoneConference, getConference, LinphoneConferenceParticipant,
    enterConference, leaveConference
} from "tauri-plugin-linphone";
import {UnlistenFn} from "@tauri-apps/api/event";
import {Channel} from "@tauri-apps/api/core";

@Injectable({
    providedIn: 'root'
})
export class LinphoneService {

    readonly initialize: () => Promise<void> = () => initialize();

    readonly register: (idkey: string, domain: string, username: string, password: string, server: string,
                        expires: number, transport: LinphoneTransportType, port: number) => Promise<LinphoneRegistrationState> =
      (idkey, domain, username, password, server, expires, transport, port) =>
        register(idkey, domain, username, password, server, expires, transport, port);

    readonly unregister: (idkey: string) => Promise<void> = idkey => unregister(idkey);

    readonly call: (idkey: string, uri: string) => Promise<void> = (idkey, uri) => call(idkey, uri);

    readonly accept: (callId: string) => Promise<void> = callId => accept(callId);

    readonly decline: (callId: string) => Promise<void> = callId => decline(callId);

    readonly terminate: (callId: string) => Promise<void> = callId => terminate(callId);

    readonly pause: (callId: string) => Promise<void> = callId => pause(callId);

    readonly resume: (callId: string) => Promise<void> = callId => resume(callId);

    readonly getAudioDevices: () => Promise<LinphoneAudioDevice[]> = () => getAudioDevices();

    readonly getVideoDevices: () => Promise<string[]> = () => getVideoDevices();

    readonly setInputAudioDevice: (deviceId: string) => Promise<void> = deviceId => setInputAudioDevice(deviceId);

    readonly setOutputAudioDevice: (deviceId: string) => Promise<void> = deviceId => setOutputAudioDevice(deviceId);

    readonly setVideoDevice: (name: string) => Promise<void> = name => setVideoDevice(name);

    readonly setRingerDevice: (deviceId: string) => Promise<void> = deviceId => setRingerDevice(deviceId);

    readonly setMicrophoneMuted: (callId: string, muted: boolean) => Promise<void> = (callId, muted) => setMicrophoneMuted(callId, muted);

    readonly setMicrophoneVolumeGain: (callId: string, level: number) => Promise<void> = (callId, level) => setMicrophoneVolumeGain(callId, level);

    readonly setSpeakerVolumeGain: (callId: string, level: number) => Promise<void> = (callId, level) => setSpeakerVolumeGain(callId, level);

    readonly sendDtmf: (callId: string, digit: string) => Promise<void> = (callId, digit) => sendDtmf(callId, digit);

    readonly getCalls: () => Promise<LinphoneCall[]> = () => getCalls();

    readonly getAccounts: () => Promise<LinphoneAccount[]> = () => getAccounts();

    readonly transferTo: (callId: string, uri: string) => Promise<void> = (callId, uri) => transferTo(callId, uri);

    readonly transferToAnother: (fromCallId: string, toCallId: string) => Promise<void> =
      (fromCallId, toCallId) => transferToAnother(fromCallId, toCallId);

    readonly setVideoEnabled: (callId: string, enabled: boolean) => Promise<void> =
      (callId, enabled) => setVideoEnabled(callId, enabled);

    readonly subscribe: (uri: string, event: string, expires: number) => Promise<LinphoneSubscriptionState> =
      (uri, event, expires) => subscribe(uri, event, expires);

    readonly getAudioCodecs: () => Promise<LinphoneCodec[]> = () => getAudioCodecs();

    readonly getVideoCodecs: () => Promise<LinphoneCodec[]> = () => getVideoCodecs();

    readonly setAudioCodecs: (codecs: LinphoneCodec[]) => Promise<void> = codecs => setAudioCodecs(codecs);

    readonly setVideoCodecs: (codecs: LinphoneCodec[]) => Promise<void> = codecs => setVideoCodecs(codecs);

    readonly setIpv6Enabled: (value: boolean) => Promise<void> = value => setIpv6Enabled(value);

    readonly checkOpenH264: () => Promise<boolean> = () => checkOpenH264();

    readonly canDownloadOpenH264: () => Promise<boolean> = () => canDownloadOpenH264();

    readonly downloadOpenH264: () => Promise<void> = () => downloadOpenH264();

    readonly reloadMsPlugins: () => Promise<void> = () => reloadMsPlugins();

    readonly startConference: (callIds: string[]) => Promise<void> = callIds => startConference(callIds);

    readonly terminateConference: () => Promise<void> = () => terminateConference();

    readonly addParticipant: (callId: string) => Promise<void> = callId => addParticipant(callId);

    readonly removeParticipant: (callId: string) => Promise<void> = callId => removeParticipant(callId);

    readonly setConferenceMicrophoneMuted: (value: boolean) => Promise<void> =
        value => setConferenceMicrophoneMuted(value);

    readonly getConference: () => Promise<LinphoneConference | null> = () => getConference();

    readonly enterConference: () => Promise<void> = () => enterConference();

    readonly leaveConference: () => Promise<void> = () => leaveConference();

    readonly onRegistrationStateChanged: (handler: (payload: LinphoneRegistrationStateChangedEvent) => void) => Promise<UnlistenFn> =
      (handler) => onRegistrationStateChanged(event => handler(event.payload));

    readonly onCallStateChanged: (handler: (payload: LinphoneCall) => void) => Promise<UnlistenFn> =
      (handler) => onCallStateChanged(event => handler(event.payload));

    readonly onCallIdUpdated: (handler: (payload: LinphoneCallIdUpdatedEvent) => void) => Promise<UnlistenFn> =
      (handler) => onCallIdUpdated(event => handler(event.payload));

    readonly onLogMessage: (handler: (payload: LinphoneLogMessage) => void) => Promise<UnlistenFn> =
      (handler) => onLogMessage(event => handler(event.payload));

    readonly onNotifyEvent: (handler: (payload: LinphoneNotifyEvent) => void) => Promise<UnlistenFn> =
      (handler) => onNotifyEvent(event => handler(event.payload));

    readonly onSubscriptionStateChanged: (handler: (payload: LinphoneSubscriptionStateChangedEvent) => void) => Promise<UnlistenFn> =
      (handler) => onSubscriptionStateChanged(event => handler(event.payload));

    readonly onConferenceParticipantAdded: (handler: (payload: LinphoneConferenceParticipant) => void) => Promise<UnlistenFn> =
      (handler) => onConferenceParticipantAdded(event => handler(event.payload));

    readonly onConferenceParticipantRemoved: (handler: (payload: LinphoneConferenceParticipant) => void) => Promise<UnlistenFn> =
      (handler) => onConferenceParticipantRemoved(event => handler(event.payload));

    readonly onConferenceStateChanged: (handler: (payload: LinphoneConference) => void) => Promise<UnlistenFn> =
      (handler) => onConferenceStateChanged(event => handler(event.payload));

    readonly receiveRemoteVideoFrames: (channel: Channel<LinphoneVideoFrame>) => Promise<void> =
        channel => receiveRemoteVideoFrames(channel);

    readonly receivePreviewVideoFrames: (channel: Channel<LinphoneVideoFrame>) => Promise<void> =
      channel => receivePreviewVideoFrames(channel);
}
