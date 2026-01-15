import {EventEmitter, Injectable} from "@angular/core";
import {PresenceInfo} from "../models/presence-info";
import {Hub} from "./hub";
import {environment} from "../../main";

@Injectable({
  providedIn: 'root'
})
export class PresenceHub extends Hub {

  protected override readonly url: string = `${environment.visChatWsUrl}/hubs/v1/presence`;

  readonly onPresenceUpdate: EventEmitter<PresenceInfo> = new EventEmitter<PresenceInfo>();

  protected override readonly setupListeners: () => void = () => {

    this.connection?.on('presence', (presenceInfo) =>
      this.onPresenceUpdate.emit(presenceInfo));
  };

  protected override readonly onConnected: () => Promise<void> | undefined = () =>
    this.connection?.send('subscribe');
}
