import {computed, effect, Injectable, Injector, Signal, signal, WritableSignal} from '@angular/core';
import {User} from "../models/user";
import {Tenant} from "../models/tenant";
import {StorageService} from "./storage.service";
import {firstValueFrom, of} from "rxjs";
import {catchError, map} from "rxjs/operators";
import {Router} from "@angular/router";
import {RecentsService} from "./recents.service";
import {SettingsService} from "./settings.service";
import {CacheService} from "./cache.service";
import {UserApiService} from "./user-api.service";
import {TenantApiService} from "./tenant-api.service";
import {HttpStatusCode} from "@angular/common/http";
import * as Sentry from "@sentry/angular";

@Injectable({
  providedIn: 'root'
})
export class AuthService {

  private readonly _token: WritableSignal<string | null> = signal<string | null>(null);

  private readonly _refreshToken: WritableSignal<string | null> = signal<string | null>(null);

  private readonly userId: WritableSignal<number | null> = signal<number | null>(null);

  private readonly _user: WritableSignal<User | null> = signal<User | null>(null);

  private readonly _tenant: WritableSignal<Tenant | null> = signal<Tenant | null>(null);

  private readonly lastUser: WritableSignal<{ id: number, username: string } | null> =
    signal<{ id: number, username: string } | null>(null);

  readonly isLoggedIn: Signal<boolean> = computed<boolean>(() => {

    const token = this.token();

    const userId = this.userId();

    return !!token && !!userId;
  });

  readonly lastUsername: Signal<string | null> =
    computed<string | null>(() => this.lastUser()?.username ?? null);

  constructor(private readonly router: Router,
              private readonly userApiService: UserApiService,
              private readonly tenantApiService: TenantApiService,
              private readonly cacheService: CacheService,
              private readonly recentsService: RecentsService,
              private readonly settingsService: SettingsService,
              private readonly storageService: StorageService,
              private readonly injector: Injector) {

    effect(() => {

      const user = this.user();

      Sentry.getGlobalScope().setUser({
        id: user?.id,
        username: user?.username,
        role: user?.role,
        tenantId: user?.tenantId
      });
    });
  }

  get token(): Signal<string | null> {
    return this._token;
  }

  get user(): Signal<User | null> {
    return this._user;
  }

  get tenant(): Signal<Tenant | null> {
    return this._tenant;
  }

  async login(token: string, refreshToken: string, userId: number) {

    const lastUser = this.lastUser();

    if (lastUser && lastUser.id != userId) {
      this.recentsService.clear();
      this.settingsService.clear();
    }

    this._token.set(token);

    this._refreshToken.set(refreshToken);

    this.userId.set(userId);

    await this.reloadUser();
  }

  async reloadUser() {

    const userId = this.userId();

    if (!userId)
      return;

    const response = await firstValueFrom(this.userApiService.getUser(userId))
      .catch(() => null);

    if (response?.status == HttpStatusCode.Unauthorized) {
      await this.logout();
      return;
    }

    if (!response?.body?.element)
      return;

    const user = response.body.element;

    const oldUser = this._user();

    if (oldUser?.imageUrl) {

      if (oldUser.image == user.image) {
        user.imageUrl = oldUser.imageUrl;
      } else {
        URL.revokeObjectURL(oldUser.imageUrl);
      }
    }

    this._user.set(user);

    this.lastUser.set({ id: user.id, username: user.username });

    if (user.image && !user.imageUrl)
      firstValueFrom(this.userApiService.getUserImage(user.id))
        .then(image => this._user.update(_user =>
          _user ? {..._user, imageUrl: URL.createObjectURL(image)} : _user))
        .catch(() => null);

    await this.reloadTenant();
  }

  async reloadTenant() {

    const user = this.user();

    if (!user)
      return;

    const tenant = await firstValueFrom(this.tenantApiService.getTenant(user.tenantId).pipe(
      map(result => result.element ?? null),
      catchError(() => of(null))
    ));

    if (tenant)
      this._tenant.set(tenant);
  }

  async refreshToken() {

    const refreshToken = this._refreshToken();

    if (!refreshToken)
      return;

    const response = await firstValueFrom(
      this.userApiService.refreshToken(refreshToken),
      { defaultValue: null }
    ).catch(() => null);

    if (response?.status == HttpStatusCode.Unauthorized) {
      await this.logout();
      return;
    }

    if (!response?.body?.element)
      return;

    this._token.set(response.body.element.token);

    this._refreshToken.set(response.body.element.refreshToken);

    this.userId.set(response.body.element.id);

    await this.reloadUser();
  }

  updateUser(partialUser: Partial<User>, imageUrl?: string) {

    const user = this.user();

    if (imageUrl && user?.imageUrl)
      URL.revokeObjectURL(user.imageUrl);

    this._user.update(_user =>
      _user ? ({..._user, ...partialUser, imageUrl: imageUrl ?? _user.imageUrl}) : _user);
  };

  getRefreshToken(): string | null {
    return this._refreshToken();
  }

  async logout(force?: boolean) {

    this._token.set(null);

    if (force)
      this._refreshToken.set(null);

    this.userId.set(null);

    const user = this._user();

    if (user?.imageUrl)
      URL.revokeObjectURL(user.imageUrl);

    this._user.set(null);

    this._tenant.set(null);

    this.cacheService.clear();

    await this.router.navigate(['/auth', 'logged-out']);
  }

  async init() {

    this._token.set(await this.storageService.getToken());

    this._refreshToken.set(await this.storageService.getRefreshToken());

    effect(() => this.storageService.setToken(this._token()), { injector: this.injector });

    effect(() => this.storageService.setRefreshToken(this._refreshToken()), { injector: this.injector });

    if (this._refreshToken()) {
      await this.refreshToken();
    } else {

      const userId = await this.storageService.getUserId();

      if (userId) {
        this.userId.set(userId);
        await this.reloadUser();
      }
    }

    const isLoggedIn = this.isLoggedIn();

    if (isLoggedIn && this.router.url.startsWith('/auth'))
      await this.router.navigate(['/']);

    if (!isLoggedIn && !this.router.url.startsWith('/auth'))
      await this.router.navigate(['/auth']);

    effect(() => this.storageService.setUserId(this.userId()), { injector: this.injector });
  }
}
