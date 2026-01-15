import {EventEmitter, Injectable} from "@angular/core";
import {Hub} from "./hub";
import {CallEvent} from "../models/call-event";
import {HubConnectionState} from "@microsoft/signalr";
import {environment} from "../../main";

@Injectable({
  providedIn: 'root'
})
export class CallMonitoringHub extends Hub {

  private devices: string[] = [];

  protected override readonly url: string = `${environment.visChatWsUrl}/hubs/v1/call-monitoring`;

  readonly onCallEvent: EventEmitter<CallEvent> = new EventEmitter<CallEvent>();

  protected override readonly setupListeners: () => void | undefined = () =>
    this.connection?.on('event', event =>
      this.onCallEvent.emit({ ...event, type: event.type.toLowerCase() }));

  protected override readonly onConnected: () => Promise<void> = async () => {

    for (const device of this.devices)
      this.connection?.send('subscribeToDevice', device);
  };

  async updateDevices(names: string[]) {

    if (this.connection?.state != HubConnectionState.Connected) {
      setTimeout(() => this.updateDevices(names), 1000);
      return;
    }

    for (const name of names)
      await this.connection?.send('subscribeToDevice', name);

    for (const device of this.devices)
      if (!names.find(name => name == device))
        await this.connection?.send('unsubscribeFromDevice', device);

    this.devices = names;
  }
}
