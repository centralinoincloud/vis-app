import * as signalR from "@microsoft/signalr";
import {HttpTransportType, HubConnectionState} from "@microsoft/signalr";
import {Signal, signal, WritableSignal} from "@angular/core";

export class Hub {

  protected readonly url: string = '';

  protected token?: string;

  protected connection?: signalR.HubConnection;

  protected readonly setupListeners?: () => void;

  protected readonly onConnected?: () => void;

  private readonly _connectionState: WritableSignal<HubConnectionState> =
    signal<HubConnectionState>(HubConnectionState.Disconnected);

  get name(): string {
    return this.constructor.name;
  }

  get connectionState(): Signal<HubConnectionState> {
    return this._connectionState.asReadonly();
  }

  async connect(token: string) {

    if (this.connection?.state == HubConnectionState.Connecting
    || this.connection?.state == HubConnectionState.Reconnecting
    || this.connection?.state == HubConnectionState.Disconnecting) {

      setTimeout(() => this.connect(token), 100);

      return;
    }

    if (this.token == token && this.connection?.state == HubConnectionState.Connected)
      return;

    await this.connection?.stop();

    this.token = token;

    this.connection = new signalR.HubConnectionBuilder()
      .withUrl(
        this.url,
        {
          accessTokenFactory: () => this.token!,
          skipNegotiation: true,
          transport: HttpTransportType.WebSockets
        }
      )
      .withAutomaticReconnect({
        nextRetryDelayInMilliseconds: _ => 10000
      })
      .configureLogging(signalR.LogLevel.Warning).build();

    this.connection.onreconnected(() => {
      this._connectionState.set(HubConnectionState.Connected);
      this.onConnected?.();
    })

    this.connection.onreconnecting(() =>
      this._connectionState.set(HubConnectionState.Reconnecting))

    this.connection.onclose(async () =>
      this._connectionState.set(HubConnectionState.Disconnected));

    this.setupListeners?.();

    this._connectionState.set(HubConnectionState.Connecting);

    await this.connection.start();

    this._connectionState.set(HubConnectionState.Connected);

    this.onConnected?.();
  }

  readonly disconnect: () => Promise<void> | undefined = () => this.connection?.stop();
}
