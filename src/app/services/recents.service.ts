import {effect, Injectable, Injector, Signal, signal, untracked, WritableSignal} from '@angular/core';
import {Recent} from "../models/recent";
import {StorageService} from "./storage.service";
import {DateTime} from "luxon";
import {Call} from "../models/call";
import {nanoid} from "nanoid";
import {User} from "../models/user";
import {NumberParentType} from "../models/number-parent-type";
import {CacheService} from "./cache.service";
import {isMobile} from "../common/tauri-utils";

@Injectable({
  providedIn: 'root'
})
export class RecentsService {

  private readonly _recents: WritableSignal<Recent[]> = signal<Recent[]>([]);

  constructor(private readonly storageService: StorageService,
              private readonly cacheService: CacheService,
              private readonly injector: Injector) {

    effect(() => {

      const users = this.cacheService.users();

      untracked(() => this.updateImageUrl(users));
    });
  }

  get recents(): Signal<Recent[]> {
    return this._recents.asReadonly();
  }

  add(call: Call): string {

    const recent: Recent = {
      id: nanoid(),
      callId: call.id,
      number: call.number,
      time: DateTime.now().toSeconds(),
      type: call.direction,
      anonymous: call.anonymous,
      line: call.line,
      numberInfo: call.numberInfo
    };

    if (isMobile) {

      // CALL_HISTORY_TIMESTAMP_FIX: Use call's original startTime if available (for native calls)
      // Otherwise use current time (for real-time calls from WebView)
      // Fixed by Claude Code on 2025-11-29
      recent.time = call.startTime || DateTime.now().toSeconds();

      // CALL_HISTORY_FIX: Include outcome from call (for native calls with pre-set outcome)
      // Added by Claude Code on 2025-11-29
      recent.outcome = call.outcome;
    }

    this._recents.update(recents => ([...recents, recent]));

    return recent.id;
  };

  remove(call: Call) {
    this._recents.update(recents => recents.filter(recent => recent.callId != call.id));
  }

  readonly update: (id: string, partial: Partial<Recent>) => void =
    (id, partial) => this._recents.update(recents =>
      recents.map(recent => recent.id == id ? { ...recent, ...partial } : recent));

  readonly clear: () => void = () => this._recents.set([]);

  async init() {

    const recents = await this.storageService.getRecents();

    if (recents)
      this._recents.set(recents);

    this.updateImageUrl(this.cacheService.users());

    effect(() => this.storageService.setRecents(this._recents()), { injector: this.injector });
  }

  private readonly updateImageUrl: (users: User[]) => void =
    users => this._recents.update(recent => recent.map(recent => {

      if (recent.numberInfo?.parentType == NumberParentType.User)
        recent.numberInfo.imageUrl = users.find(user => user.id == recent.numberInfo?.parentId)?.imageUrl;

      return recent;
    }));
}
