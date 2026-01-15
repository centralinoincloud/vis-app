import {effect, Injectable, Injector, Signal, signal, WritableSignal} from '@angular/core';
import {StorageService} from "./storage.service";

@Injectable({
  providedIn: 'root'
})
export class AuthTokenService {

  private readonly _token: WritableSignal<string | null> = signal<string | null>(null);

  private readonly _refreshToken: WritableSignal<string | null> = signal<string | null>(null);

  constructor(private readonly storageService: StorageService,
              private readonly injector: Injector) {}

  get token(): Signal<string | null> {
    return this._token;
  }

  get refreshToken(): Signal<string | null> {
    return this._refreshToken;
  }

  readonly setToken: (token: string | null) => void = token => this._token.set(token);

  readonly setRefreshToken: (token: string | null) => void = token => this._refreshToken.set(token);

  async init() {

    this._token.set(await this.storageService.getToken());

    this._refreshToken.set(await this.storageService.getRefreshToken());

    effect(() => this.storageService.setToken(this._token()), { injector: this.injector });

    effect(() => this.storageService.setRefreshToken(this._refreshToken()), { injector: this.injector });
  }
}
