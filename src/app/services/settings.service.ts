import {computed, effect, Injectable, Injector, Signal, signal, WritableSignal} from "@angular/core";
import {StorageService} from "./storage.service";
import {Language} from "../models/language";
import {TranslateService} from "@ngx-translate/core";
import {NotificationPosition} from "../models/notification-position";
import {Settings} from "../models/settings";
import * as Sentry from "@sentry/angular";
import {WindowAnchor} from "../models/window-anchor";
import {MediaCodec} from "../models/media-codec";
import {LinphoneService} from "./linphone.service";
import {MediaCodecType} from "../models/media-codec-type";
import {LinphoneCodec} from "tauri-plugin-linphone";

const DEFAULT_SETTINGS: Settings = {
  language: Language.IT,
  darkMode: false,
  overrideSipServer: false,
  overrideSipServerValue: null,
  floatingWindow: true,
  floatingWindowOffset: 0,
  floatingWindowAnchor: WindowAnchor.Right,
  audioInputDeviceId: null,
  audioOutputDeviceId: null,
  videoInputDeviceId: null,
  ringerDeviceId: null,
  notificationsDeviceId: null,
  anonymous: false,
  chat: true,
  calls: true,
  lostCalls: true,
  callPickup: true,
  volume: 1,
  position: 'bottom-right',
  audioCodecs: [
    { 'channels': 2, 'clockRate': 48000, 'enabled': true, 'name': 'opus', 'position': 0, 'type': MediaCodecType.Audio },
    { 'channels': 1, 'clockRate': 8000, 'enabled': true, 'name': 'G722', 'position': 1, 'type': MediaCodecType.Audio },
    { 'channels': 1, 'clockRate': 8000, 'enabled': true, 'name': 'G729', 'position': 2, 'type': MediaCodecType.Audio },
    { 'channels': 1, 'clockRate': 8000, 'enabled': true, 'name': 'PCMU', 'position': 3, 'type': MediaCodecType.Audio },
    { 'channels': 1, 'clockRate': 8000, 'enabled': true, 'name': 'PCMA', 'position': 4, 'type': MediaCodecType.Audio },
  ],
  videoCodecs: [
    { 'channels': 0, 'clockRate': 90000, 'enabled': true, 'name': 'H264', 'position': 2, 'type': MediaCodecType.Video },
    { 'channels': 0, 'clockRate': 90000, 'enabled': true, 'name': 'VP8', 'position': 1, 'type': MediaCodecType.Video },
    { 'channels': 0, 'clockRate': 90000, 'enabled': true, 'name': 'AV1', 'position': 0, 'type': MediaCodecType.Video },
  ],
  downloadOpenH264ModalShown: false,
  ipv6Enabled: true,
  showDebugEnabled: false
};

@Injectable({
  providedIn: 'root'
})
export class SettingsService {

  private readonly _settings: WritableSignal<Settings> = signal<Settings>(DEFAULT_SETTINGS);

  readonly language: Signal<Language> = computed<Language>(() => this._settings().language);

  readonly darkMode: Signal<boolean> = computed<boolean>(() => this._settings().darkMode);

  readonly overrideSipServer: Signal<boolean> = computed<boolean>(() => this._settings().overrideSipServer);

  readonly overrideSipServerValue: Signal<string | null> =
    computed<string | null>(() => this._settings().overrideSipServerValue);

  readonly floatingWindow: Signal<boolean> = computed<boolean>(() => this._settings().floatingWindow);

  readonly floatingWindowOffset: Signal<number> =
    computed<number>(() => this._settings().floatingWindowOffset);

  readonly floatingWindowAnchor: Signal<WindowAnchor> =
    computed<WindowAnchor>(() => this._settings().floatingWindowAnchor);

  readonly audioInputDeviceId: Signal<string | null> =
    computed<string | null>(() => this._settings().audioInputDeviceId);

  readonly audioOutputDeviceId: Signal<string | null> =
    computed<string | null>(() => this._settings().audioOutputDeviceId);

  readonly videoInputDeviceId: Signal<string | null> =
    computed<string | null>(() => this._settings().videoInputDeviceId);

  readonly ringerDeviceId: Signal<string | null> =
      computed<string | null>(() => this._settings().ringerDeviceId);

  readonly notificationsOutputDeviceId: Signal<string | null> =
    computed<string | null>(() => this._settings().notificationsDeviceId);

  readonly anonymousCalls: Signal<boolean> = computed<boolean>(() => this._settings().anonymous);

  readonly chatNotifications: Signal<boolean> = computed<boolean>(() => this._settings().chat);

  readonly callsNotifications: Signal<boolean> = computed<boolean>(() => this._settings().calls);

  readonly lostCallsNotifications: Signal<boolean> = computed<boolean>(() => this._settings().lostCalls);

  readonly callPickupNotifications: Signal<boolean> = computed<boolean>(() => this._settings().callPickup);

  readonly notificationsVolume: Signal<number> = computed<number>(() => this._settings().volume);

  readonly notificationsPosition: Signal<NotificationPosition> =
    computed<NotificationPosition>(() => this._settings().position);

  readonly audioCodecs: Signal<MediaCodec[]> = computed<MediaCodec[]>(() => this._settings().audioCodecs);

  readonly videoCodecs: Signal<MediaCodec[]> = computed<MediaCodec[]>(() => this._settings().videoCodecs);

  readonly ipv6Enabled: Signal<boolean> = computed<boolean>(() => this._settings().ipv6Enabled);

  readonly downloadOpenH264ModalShown: Signal<boolean> =
    computed<boolean>(() => this._settings().downloadOpenH264ModalShown);

  readonly showDebugEnabled: Signal<boolean> = computed<boolean>(() => this._settings().showDebugEnabled);

  constructor(private readonly storageService: StorageService,
              private readonly translateService: TranslateService,
              private readonly linphoneService: LinphoneService,
              private readonly injector: Injector) {
``
    effect(() => this.translateService.use(this.language()));

    effect(() => document.documentElement.setAttribute('data-bs-theme', this.darkMode() ? 'dark' : 'light'));

    effect(() => Sentry.getGlobalScope().setContext('settings', Object.entries(this._settings())
      .reduce((data: any, [key, value]) => ({ ...data, [key]: JSON.stringify(value) }), {})));
  }

  get settings(): Signal<Settings> {
    return this._settings.asReadonly();
  }

  readonly setLanguage: (language: Language) => void =
    language => this._settings.update(settings => ({ ...settings, language }));

  readonly toggleDarkMode: (force?: boolean) => void =
    force => this._settings.update(settings =>
      ({ ...settings, darkMode: force != undefined ? force : !settings.darkMode }));

  readonly toggleOverrideSipServer: (force?: boolean) => void =
    force => this._settings.update(settings =>
      ({ ...settings, overrideSipServer: force != undefined ? force : !settings.overrideSipServer }));

  readonly setOverrideSipServerValue: (overrideSipServerValue: string | null) => void =
      overrideSipServerValue => this._settings.update(settings =>
      ({ ...settings, overrideSipServerValue }));

  readonly toggleFloatingWindow: (force?: boolean) => void =
    force => this._settings.update(settings =>
      ({ ...settings, floatingWindow: force != undefined ? force : !settings.floatingWindow }));

  readonly setFloatingWindowOffset: (floatingWindowOffset: number) => void =
      floatingWindowOffset => this._settings.update(settings =>
        ({ ...settings, floatingWindowOffset }));

  readonly setFloatingWindowAnchor: (floatingWindowAnchor: WindowAnchor) => void =
      floatingWindowAnchor => this._settings.update(settings =>
        ({ ...settings, floatingWindowAnchor }));

  readonly setAudioInputDevice: (audioInput: string | null) => void =
      audioInput => this._settings.update(settings =>
        ({ ...settings, audioInputDeviceId: audioInput }));

  readonly setAudioOutputDevice: (audioOutput: string | null) => void =
      audioOutput => this._settings.update(settings =>
        ({ ...settings, audioOutputDeviceId: audioOutput }));

  readonly setVideoInputDevice: (videoInput: string | null) => void =
      videoInput => this._settings.update(settings =>
        ({ ...settings, videoInputDeviceId: videoInput }));

  readonly setRingerDeviceId: (deviceId: string | null) => void =
      deviceId => this._settings.update(settings =>
          ({ ...settings, ringerDeviceId: deviceId }));

  readonly setNotificationsOutputDevice: (notificationsOutput: string | null) => void =
      notificationsOutput => this._settings.update(settings =>
        ({ ...settings, notificationsDeviceId: notificationsOutput }));

  readonly toggleAnonymousCalls: (force?: boolean) => void =
    force => this._settings.update(settings =>
      ({ ...settings, anonymous: force != undefined ? force : !settings.anonymous }));

  readonly toggleChatNotifications: () => void =
    () => this._settings.update(settings => ({ ...settings, chat: !settings.chat }));

  readonly toggleCallsNotifications: () => void =
    () => this._settings.update(settings => ({ ...settings, calls: !settings.calls }));

  readonly toggleLostCallsNotifications: () => void =
    () => this._settings.update(settings => ({ ...settings, lostCalls: !settings.lostCalls }));

  readonly toggleCallPickupNotifications: () => void =
    () => this._settings.update(settings => ({ ...settings, callPickup: !settings.callPickup }));

  readonly setNotificationsVolume: (notificationsVolume: number) => void =
    notificationsVolume => this._settings.update(settings =>
      ({ ...settings, volume: notificationsVolume <= 1 && notificationsVolume >= 0 ? notificationsVolume : 1 }));

  readonly setNotificationsPosition: (position: NotificationPosition) => void = position =>
      this._settings.update(settings => ({ ...settings, position }));

  toggleIPv6Enabled: () => void = () => this._settings.update(network =>
    ({ ...network, ipv6Enabled: !network.ipv6Enabled }));

  setDownloadOpenH264ModalShown: (downloadOpenH264ModalShown: boolean) => void = downloadOpenH264ModalShown =>
    this._settings.update(settings => ({ ...settings, downloadOpenH264ModalShown }));

  setShowDebugEnabled: (showDebugEnabled: boolean) => void = showDebugEnabled =>
    this._settings.update(network => ({ ...network, showDebugEnabled }));

  readonly toggleCodec: (codec: MediaCodec) => void = codec => this.updateCodecs(
    codec.type,
    this.getCodecs(codec.type).map(_codec => {

      if (_codec.name == codec.name && _codec.clockRate == codec.clockRate && _codec.channels == codec.channels)
        _codec.enabled = !_codec.enabled;

      return _codec;
    })
  );

  readonly setCodecPosition: (codec: MediaCodec, position: number) => void =
    (codec, position) => this.updateCodecs(
      codec.type,
      this.getCodecs(codec.type).map(_codec => {

        if (_codec.name == codec.name && _codec.clockRate == codec.clockRate && _codec.channels == codec.channels) {
          _codec.position = position * 10 + (position > codec.position ? 1 : -1);
        } else {
          _codec.position = _codec.position * 10;
        }

        return _codec;
      })
    );

  async reloadCodecs(type: MediaCodecType) {

    let linphoneCodecs: LinphoneCodec[];

    const codecs = this.getCodecs(type);

    switch (type) {

      case MediaCodecType.Audio:
        linphoneCodecs = await this.linphoneService.getAudioCodecs();
        break;

      case MediaCodecType.Video:
        linphoneCodecs = await this.linphoneService.getVideoCodecs();
        break;
    }

    this.updateCodecs(
      type,
      linphoneCodecs.map((linphoneCodec, index) => {

        let codec = codecs.find(codec => codec.name == linphoneCodec.mimeType
          && codec.clockRate == linphoneCodec.clockRate && codec.channels == linphoneCodec.channels);

        if (!codec)
          codec = { type, name: linphoneCodec.mimeType, channels: linphoneCodec.channels,
            clockRate: linphoneCodec.clockRate, enabled: false, position: index + 1000 };

        return codec;
      })
    );
  }

  async resetCodecs() {

    this._settings.update(settings => ({
      ...settings,
      audioCodecs: DEFAULT_SETTINGS.audioCodecs,
      videoCodecs: DEFAULT_SETTINGS.videoCodecs
    }));

    await this.reloadCodecs(MediaCodecType.Audio);

    await this.reloadCodecs(MediaCodecType.Video);
  }

  readonly clear: () => void = () => this._settings.set(DEFAULT_SETTINGS);

  async init() {

    const settings = await this.storageService.getSettings();

    if (settings)
      this._settings.set({ ...DEFAULT_SETTINGS, ...settings });

    effect(() => this.storageService.setSettings(this._settings()), { injector: this.injector });
  }

  private getCodecs(type: MediaCodecType): MediaCodec[] {

    let codecs: MediaCodec[];

    switch (type) {

      case MediaCodecType.Audio:
        codecs = this._settings().audioCodecs;
        break;

      case MediaCodecType.Video:
        codecs = this._settings().videoCodecs;
        break;
    }

    return codecs;
  }

  private updateCodecs(type: MediaCodecType, codecs: MediaCodec[]) {

    codecs = codecs.sort((a, b) => a.position > b.position ? 1 : -1)
      .map((codec, index) => ({ ...codec, position: index }));

    let patch: Partial<Settings>;

    switch (type) {

      case MediaCodecType.Audio:
        patch = { audioCodecs: codecs };
        break;

      case MediaCodecType.Video:
        patch = { videoCodecs: codecs };
        break;
    }

    this._settings.update(settings => ({ ...settings, ...patch }));
  }
}
