import {Injectable} from "@angular/core";
import {
    initialize, register, unregister, call, accept, decline, terminate, pause, resume,
    onRegistrationStateChanged, LinphoneRegistrationStateChangedEvent, LinphoneRegistrationState,
    LinphoneTransportType, onCallStateChanged, LinphoneCall, onCallIdUpdated, LinphoneCallIdUpdatedEvent,
    setRingerDevice, getAudioDevices, onAudioDevicesListUpdated, setInputAudioDevice,
    setOutputAudioDevice, getVideoDevices, setVideoDevice, setMicrophoneMuted, sendDtmf, getCalls, transferTo,
    transferToAnother, setVideoEnabled, receiveRemoteVideoFrames, receivePreviewVideoFrames, LinphoneVideoFrame,
    onLogMessage, LinphoneLogMessage, setMicrophoneVolumeGain, setSpeakerVolumeGain, onNotifyEvent,
    LinphoneNotifyEvent, subscribe, getAccounts, LinphoneAccount, onSubscriptionStateChanged,
    LinphoneSubscriptionStateChangedEvent, LinphoneSubscriptionState, getAudioCodecs, getVideoCodecs,
    setAudioCodecs, setVideoCodecs, setIpv6Enabled, checkOpenH264, downloadOpenH264, reloadMsPlugins, LinphoneCodec,
    LinphoneAudioDevice, canDownloadOpenH264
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

    readonly onRegistrationStateChanged: (handler: (payload: LinphoneRegistrationStateChangedEvent) => void) => Promise<UnlistenFn> =
      (handler) => onRegistrationStateChanged(event => handler(event.payload));

    readonly onCallStateChanged: (handler: (payload: LinphoneCall) => void) => Promise<UnlistenFn> =
      (handler) => onCallStateChanged(event => handler(event.payload));

    readonly onCallIdUpdated: (handler: (payload: LinphoneCallIdUpdatedEvent) => void) => Promise<UnlistenFn> =
      (handler) => onCallIdUpdated(event => handler(event.payload));

    readonly onAudioDevicesListUpdated: (handler: () => void) => Promise<UnlistenFn> =
      (handler) => onAudioDevicesListUpdated(() => handler());

    readonly onLogMessage: (handler: (payload: LinphoneLogMessage) => void) => Promise<UnlistenFn> =
      (handler) => onLogMessage(event => handler(event.payload));

    readonly onNotifyEvent: (handler: (payload: LinphoneNotifyEvent) => void) => Promise<UnlistenFn> =
      (handler) => onNotifyEvent(event => handler(event.payload));

    readonly onSubscriptionStateChanged: (handler: (payload: LinphoneSubscriptionStateChangedEvent) => void) => Promise<UnlistenFn> =
      (handler) => onSubscriptionStateChanged(event => handler(event.payload));

    receiveRemoteVideoFrames(handler: (frame: LinphoneVideoFrame) => void) {

        const channel = new Channel<LinphoneVideoFrame>();

        channel.onmessage = handler;

        return receiveRemoteVideoFrames(channel);
    }

    receivePreviewVideoFrames(handler: (frame: LinphoneVideoFrame) => void) {

        const channel = new Channel<LinphoneVideoFrame>();

        channel.onmessage = handler;

        return receivePreviewVideoFrames(channel);
    }
}
