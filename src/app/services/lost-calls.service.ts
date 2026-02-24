import {effect, Injectable, Injector, NgZone, Signal, signal, untracked, WritableSignal} from '@angular/core';
import {StorageService} from "./storage.service";
import {Call} from "../models/call";
import {SettingsService} from "./settings.service";
import {LostCallPayload} from "../models/lost-call-payload";
import {CacheService} from "./cache.service";
import {User} from "../models/user";
import {NumberParentType} from "../models/number-parent-type";
import {Position} from "@tauri-apps/plugin-positioner";
import {MediaService} from "./media.service";
import {createWindowWithPayload} from "../common/tauri-utils";

@Injectable({
  providedIn: 'root'
})
export class LostCallsService {

  private readonly _lostCalls: WritableSignal<Call[]> = signal<Call[]>([]);

  constructor(private readonly storageService: StorageService,
              private readonly settingsService: SettingsService,
              private readonly cacheService: CacheService,
              private readonly mediaService: MediaService,
              private readonly injector: Injector,
              private readonly ngZone: NgZone) {

    effect(() => {

      const users = this.cacheService.users();

      untracked(() => this.updateImageUrl(users));
    });
  }

  get lostCalls(): Signal<Call[]> {
    return this._lostCalls.asReadonly();
  }

  async add(call: Call) {

    const lostCall = {...call};

    this._lostCalls.update(lostCalls => ([...lostCalls, lostCall]));

    if (this.settingsService.disableAllNotifications() || !this.settingsService.lostCallsNotifications())
      return;

    const notificationsPosition = this.settingsService.notificationsPosition();

    let position: Position;

    switch (notificationsPosition) {

      case "top-center":
        position = Position.TopCenter;
        break;

      case "bottom-right":
        position = Position.BottomRight;
        break;

      case "bottom-left":
        position = Position.BottomLeft;
        break;
    }

    await createWindowWithPayload<LostCallPayload>(
      this.ngZone,
      `lost_call_${lostCall.id}`,
      'lost-call',
      {
        call: lostCall,
        position: notificationsPosition,
        volume: this.settingsService.notificationsVolume(),
        output: this.mediaService.notificationsOutputDeviceId()
      },
      {
        width: notificationsPosition == 'top-center' ? 500 : 250,
        height: notificationsPosition == 'top-center' ? 100 : 140,
        resizable: false,
        position,
        visible: false,
        focus: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        autoclose: 5000
      }
    );
  };

  readonly remove: (number: string) => void = number => this._lostCalls.update(lostCalls =>
    lostCalls.filter(lostCall => lostCall.number != number));

  readonly clear: () => void = () => this._lostCalls.set([]);

  async init() {

    const lostCalls = await this.storageService.getLostCalls();

    if (lostCalls)
      this._lostCalls.set(lostCalls);

    this.updateImageUrl(this.cacheService.users());

    effect(() => this.storageService.setLostCalls(this._lostCalls()), { injector: this.injector });
  }

  private readonly updateImageUrl: (users: User[]) => void = users =>
    this._lostCalls.update(lostCalls => lostCalls.map(lostCall => {

      if (lostCall.numberInfo?.parentType == NumberParentType.User)
        lostCall.numberInfo.imageUrl = users.find(user => user.id == lostCall.numberInfo?.parentId)?.imageUrl;

      return lostCall;
    }));
}
