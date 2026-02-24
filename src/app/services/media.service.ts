import {computed, effect, Injectable, Signal, signal, WritableSignal} from '@angular/core';
import {SettingsService} from "./settings.service";
import {LinphoneService} from "./linphone.service";
import {MediaDevice} from "../models/media-device";
import {isMobile} from "../common/tauri-utils";

@Injectable({
  providedIn: 'root'
})
export class MediaService {

  private readonly nativeAudioDevices: WritableSignal<MediaDevice[]> = signal<MediaDevice[]>([]);

  private readonly nativeVideoDevices: WritableSignal<MediaDevice[]> = signal<MediaDevice[]>([]);

  private readonly webViewAudioDevices: WritableSignal<MediaDevice[]> = signal<MediaDevice[]>([]);

  readonly nativeAudioInputDevices: Signal<MediaDevice[]> = computed<MediaDevice[]>(() =>
    this.nativeAudioDevices().filter(device => device.input));

  readonly nativeAudioOutputDevices: Signal<MediaDevice[]> = computed<MediaDevice[]>(() =>
    this.nativeAudioDevices().filter(device => device.output));

  readonly webViewAudioOutputDevices: Signal<MediaDevice[]> = computed<MediaDevice[]>(() =>
    this.webViewAudioDevices().filter(device => device.output));

  readonly nativeVideoInputDevices: Signal<MediaDevice[]> = computed<MediaDevice[]>(() =>
    this.nativeVideoDevices().filter(device => device.input));

  readonly audioInputDeviceId: Signal<string | null> = computed<string | null>(() => {

    const audioInputDevices = this.nativeAudioInputDevices();

    const audioInputDeviceId = this.settingsService.audioInputDeviceId();

    return audioInputDevices.find(device => device.deviceId == audioInputDeviceId)
      ? audioInputDeviceId : audioInputDevices.length > 0 ? audioInputDevices[0].deviceId : null;
  });

  readonly audioOutputDeviceId: Signal<string | null> = computed<string | null>(() => {

    const audioOutputDevices = this.nativeAudioOutputDevices();

    const audioOutputDeviceId = this.settingsService.audioOutputDeviceId();

    return audioOutputDevices.find(device => device.deviceId == audioOutputDeviceId)
      ? audioOutputDeviceId : audioOutputDevices.length > 0 ? audioOutputDevices[0].deviceId : null;
  });

  readonly videoInputDeviceId: Signal<string | null> = computed<string | null>(() => {

    const videoInputDevices = this.nativeVideoInputDevices();

    const videoInputDeviceId = this.settingsService.videoInputDeviceId();

    return videoInputDevices.find(device => device.deviceId == videoInputDeviceId)
      ? videoInputDeviceId : videoInputDevices.length > 0 ? videoInputDevices[0].deviceId : null;
  });

  readonly ringerDeviceId: Signal<string | null> = computed<string | null>(() => {

    const audioOutputDevices = this.nativeAudioOutputDevices();

    const ringerDeviceId = this.settingsService.ringerDeviceId();

    return audioOutputDevices.find(device => device.deviceId == ringerDeviceId)
        ? ringerDeviceId : audioOutputDevices.length > 0 ? audioOutputDevices[0].deviceId : null;
  });

  readonly notificationsOutputDeviceId: Signal<string | null> = computed<string | null>(() => {

    const audioOutputDevices = this.webViewAudioOutputDevices();

    const notificationsOutputDeviceId = this.settingsService.notificationsOutputDeviceId();

    return audioOutputDevices.find(device => device.deviceId == notificationsOutputDeviceId)
      ? notificationsOutputDeviceId : audioOutputDevices.length > 0 ? audioOutputDevices[0].deviceId : null;
  });

  constructor(private readonly settingsService: SettingsService,
              private readonly linphoneService: LinphoneService) {

    effect(async () => {

      const audioInputDeviceId = this.audioInputDeviceId();

      if (audioInputDeviceId)
        await linphoneService.setInputAudioDevice(audioInputDeviceId);
    });

    effect(async () => {

      const audioOutputDeviceId = this.audioOutputDeviceId();

      if (audioOutputDeviceId)
        await linphoneService.setOutputAudioDevice(audioOutputDeviceId);
    });

    effect(async () => {

      const videoInputDeviceId = this.videoInputDeviceId();

      if (videoInputDeviceId)
        await linphoneService.setVideoDevice(videoInputDeviceId);
    });

    effect(async () => {

      const ringerDeviceId = this.ringerDeviceId();

      if (ringerDeviceId)
        await linphoneService.setRingerDevice(ringerDeviceId);
    });
  }

  async init() {

    await this.reloadDevices();

    navigator.mediaDevices.addEventListener('devicechange', () => this.reloadDevices());
  };

  async reloadDevices() {

    if (isMobile)
      return;

    this.nativeAudioDevices.set((await this.linphoneService.getAudioDevices()).map(device =>
      ({ deviceId: device.id, name: device.name, input: ['all', 'record'].includes(device.capabilities),
        output: ['all', 'play'].includes(device.capabilities) })));

    this.nativeVideoDevices.set((await this.linphoneService.getVideoDevices()).map(device =>
      ({ deviceId: device, name: device, input: true, output: false })));

    this.webViewAudioDevices.set((await navigator.mediaDevices.enumerateDevices())
      .filter(device => ['audioinput', 'audiooutput'].includes(device.kind))
      .map(device => ({
        deviceId: device.deviceId,
        name: device.label,
        input: device.kind == 'audioinput',
        output: device.kind == 'audiooutput'
      }))
    );
  }
}
