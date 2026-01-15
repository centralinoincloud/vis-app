import {effect, Injectable, signal, Signal, WritableSignal} from '@angular/core';
import {PresenceInfo} from "../models/presence-info";
import {PresenceStatus} from "../models/presence-status";
import {TauriService} from "./tauri.service";

@Injectable({
  providedIn: 'root'
})
export class PresenceService {

  private readonly _presenceInfo: WritableSignal<PresenceInfo[]> = signal<PresenceInfo[]>([]);

  constructor(private readonly tauriService: TauriService) {

    effect(() => this.tauriService.emit<PresenceInfo[]>('presence_info', this.presenceInfo()));
  }

  get presenceInfo(): Signal<PresenceInfo[]> {
    return this._presenceInfo.asReadonly();
  }

  updatePresenceInfo(presenceInfo: PresenceInfo) {

    this._presenceInfo.update(presenceInfoList => {

      const existingPresenceInfo = presenceInfoList.find(_presenceInfo =>
        _presenceInfo.username == presenceInfo.username);

      if (existingPresenceInfo) {
        existingPresenceInfo.phoneStatus = presenceInfo.phoneStatus;
        existingPresenceInfo.personStatus = presenceInfo.personStatus;
        existingPresenceInfo.blfStatus = presenceInfo.blfStatus;
      } else {
        presenceInfoList.push(presenceInfo);
      }

      return [...presenceInfoList];
    });
  }

  getComputedPresenceStatus(presenceInfo: PresenceInfo): PresenceStatus {

    let presenceStatus = presenceInfo.phoneStatus;

    if ([PresenceStatus.Busy, PresenceStatus.Away, PresenceStatus.DoNotDisturb].includes(presenceInfo.personStatus))
      presenceStatus = presenceInfo.personStatus;

    if (!!presenceInfo.blfStatus)
      presenceStatus = PresenceStatus.Busy;

    return presenceStatus;
  }
}
