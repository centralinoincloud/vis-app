import {computed, effect, Injectable, Injector, NgZone, Signal, signal, WritableSignal} from '@angular/core';
import {Notification} from "../models/notification";
import {StorageService} from "./storage.service";
import {NotificationType} from "../models/notification-type";
import {DateTime} from "luxon";
import {SettingsService} from "./settings.service";
import {NotificationPayload} from "../models/notification-payload";
import {nanoid} from "nanoid";
import {Position} from "@tauri-apps/plugin-positioner";
import {MediaService} from "./media.service";
import {createWindowWithPayload, isMobile} from "../common/tauri-utils";

@Injectable({
  providedIn: 'root'
})
export class NotificationsService {

  private readonly _notifications: WritableSignal<Notification[]> = signal<Notification[]>([]);

  readonly unreadNotifications: Signal<Notification[]> = computed<Notification[]>(() =>
    this._notifications().filter(notification => !notification.read))

  constructor(private readonly settingsService: SettingsService,
              private readonly storageService: StorageService,
              private readonly mediaService: MediaService,
              private readonly injector: Injector,
              private readonly ngZone: NgZone) {}

  get notifications(): Signal<Notification[]> {
    return this._notifications.asReadonly();
  }

  async add(type: NotificationType, title: string, content: string, payload?: any,
            translateTitle?: boolean, translateContent?: boolean, read?: boolean) {

    const dateTime = DateTime.now();

    const notification: Notification = {
      id: nanoid(),
      type,
      title,
      content,
      dateTime,
      payload,
      translateTitle,
      translateContent,
      read
    };

    this._notifications.update(notifications => ([...notifications, notification]));

    if (notification.type == NotificationType.Chat) {

      if (this.settingsService.disableAllNotifications() || !this.settingsService.chatNotifications())
        return;
    }

    if (isMobile)
      return;

    let position: Position;

    switch (this.settingsService.notificationsPosition()) {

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

    await createWindowWithPayload<NotificationPayload>(
      this.ngZone,
      `notification_${notification.id}`,
      'notification',
      {
        notification: notification,
        volume: this.settingsService.notificationsVolume(),
        output: this.mediaService.notificationsOutputDeviceId()
      },
      {
        width: 300,
        height: 65,
        resizable: false,
        position,
        visible: false,
        focus: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        autoclose: 10000
      }
    );
  }

  readonly read: (id: string) => void = id => this._notifications.update(notifications =>
    notifications.map(notification => notification.id == id ? {...notification, read: true} : notification));

  readonly readAll: () => void = () => this._notifications.update(notifications =>
    notifications.map(notification => ({...notification, read: true})));

  readonly remove: (id: string) => void = id => this._notifications.update(notifications =>
    notifications.filter(notification => notification.id != id));

  readonly clear: () => void = () => this._notifications.set([]);

  async init() {

    const notifications = await this.storageService.getNotifications();

    if (notifications)
      this._notifications.set(notifications);

    effect(() => this.storageService.setNotifications(this._notifications()), { injector: this.injector });
  }
}
