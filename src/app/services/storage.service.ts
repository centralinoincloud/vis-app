import {Injectable} from '@angular/core';
import {TauriService} from "./tauri.service";
import {Notification} from "../models/notification";
import {Recent} from "../models/recent";
import {Settings} from "../models/settings";
import {Call} from "../models/call";
import {nanoid} from "nanoid";

const CLIENT_ID: string = 'client_id';
const TOKEN: string = 'token';
const REFRESH_TOKEN: string = 'refresh_token';
const USER_ID: string = 'user_id';
const SETTINGS: string = 'settings';
const NOTIFICATIONS: string = 'notifications';
const RECENTS: string = 'recents';
const LOST_CALLS: string = 'lost_calls';
const LAST_INSTALLED_VERSION: string = 'last_installed_version';
const ACTIVE_LINE_ID: string = 'active_line_id';

@Injectable({
  providedIn: 'root'
})
export class StorageService {

  readOnly: boolean = false;

  constructor(private readonly tauriService: TauriService) {}

  async getClientId(): Promise<string> {

    let clientId = await this.getValue<string>(CLIENT_ID)

    if (!clientId) {
      clientId = nanoid();
      await this.setValue(CLIENT_ID, clientId);
    }

    return clientId;
  }

  readonly getToken: () => Promise<string | null> =
    () => this.getValue<string>(TOKEN);

  readonly setToken: (value: string | null) => Promise<void> =
      value => this.setValue<string | null>(TOKEN, value);

  readonly getRefreshToken: () => Promise<string | null> =
    () => this.getValue<string>(REFRESH_TOKEN);

  readonly setRefreshToken: (value: string | null) => Promise<void> =
      value => this.setValue<string | null>(REFRESH_TOKEN, value);

  readonly getUserId: () => Promise<number | null> =
    () => this.getValue<number>(USER_ID);

  readonly setUserId: (value: (number | null)) => Promise<void> =
      value => this.setValue<number | null>(USER_ID, value);

  readonly getSettings: () => Promise<Settings | null> =
    () => this.getValue<Settings>(SETTINGS);

  readonly setSettings: (value: Settings) => Promise<void> =
      value => this.setValue<Settings>(SETTINGS, value);

  readonly getNotifications: () => Promise<Notification[] | null> =
    () => this.getValue<Notification[]>(NOTIFICATIONS);

  readonly setNotifications: (value: Notification[]) => Promise<void> =
      value => this.setValue<Notification[]>(NOTIFICATIONS, value);

  readonly getRecents: () => Promise<Recent[] | null> =
    () => this.getValue<Recent[]>(RECENTS);

  readonly setRecents: (value: Recent[]) => Promise<void> =
      value => this.setValue<Recent[]>(RECENTS, value);

  readonly getLostCalls: () => Promise<Call[] | null> =
    () => this.getValue<Call[]>(LOST_CALLS);

  readonly setLostCalls: (value: Call[]) => Promise<void> =
      value => this.setValue<Call[]>(LOST_CALLS, value);

  readonly getLastInstalledVersion: () => Promise<string | null> =
    () => this.getValue<string>(LAST_INSTALLED_VERSION);

  readonly setLastInstalledVersion: (value: string | null) => Promise<void> =
      value => this.setValue<string | null>(LAST_INSTALLED_VERSION, value);

  readonly getActiveLineId: () => Promise<string | null> =
    () => this.getValue<string>(ACTIVE_LINE_ID);

  readonly setActiveLineId: (value: string | null) => Promise<void> =
      value => this.setValue<string | null>(ACTIVE_LINE_ID, value);

  private getValue: <T>(key: string) => Promise<T | null> =
    async <T>(key: string): Promise<T | null> => (await this.tauriService.getValue<T>(key)) ?? null;

  private async setValue<T>(key: string, value: T) {

    if (!this.readOnly)
      await this.tauriService.setValue<T>(key, value);
  };
}
