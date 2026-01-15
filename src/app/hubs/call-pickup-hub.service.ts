import {EventEmitter, Injectable} from "@angular/core";
import {PickupAlert} from "../models/pickup-alert";
import {Hub} from "./hub";
import {environment} from "../../main";

@Injectable({
  providedIn: 'root'
})
export class CallPickupHub extends Hub {

  protected override readonly url: string = `${environment.visChatWsUrl}/hubs/v1/call-pickup`;

  readonly onPickupAlert: EventEmitter<[PickupAlert, number]> = new EventEmitter<[PickupAlert, number]>();

  protected override readonly setupListeners: () => void = () => {
    this.connection?.on('alert', (alert, lineId) => this.onPickupAlert.emit([alert, lineId]));
  };

  protected override readonly onConnected: () => Promise<void> | undefined = () =>
    this.connection?.send('subscribe');
}
