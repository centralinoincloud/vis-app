import {Injectable, NgZone} from '@angular/core';
import {
  currentMonitor,
  cursorPosition,
  getCurrentWindow,
  Monitor,
  PhysicalSize,
  Window
} from "@tauri-apps/api/window";
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import {firstValueFrom, Observable} from "rxjs";
import {hostname, Platform, platform} from '@tauri-apps/plugin-os';
import {emit, listen} from '@tauri-apps/api/event';
import {save} from "@tauri-apps/plugin-dialog";
import {writeFile} from "@tauri-apps/plugin-fs";
import {TauriWindowOptions} from "../models/tauri-window-options";
import { LazyStore } from '@tauri-apps/plugin-store';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import {getVersion} from "@tauri-apps/api/app";
import {getMatches} from '@tauri-apps/plugin-cli';
import {exit} from "@tauri-apps/plugin-process";
import {moveWindow, Position} from "@tauri-apps/plugin-positioner";
import {ChildProcess, Command} from "@tauri-apps/plugin-shell";
import {openUrl} from "@tauri-apps/plugin-opener";
import {PhysicalPosition} from "@tauri-apps/api/dpi";
import {invoke} from "@tauri-apps/api/core";
import {getInsets, Insets} from "tauri-plugin-safe-area-insets";

@Injectable({
  providedIn: 'root'
})
export class TauriService {

  private readonly store: LazyStore = new LazyStore('storage.json');

  constructor(private readonly ngZone: NgZone) {}

  get platform(): Platform {
    return platform();
  }

  get isMobile(): boolean {
    return ['android', 'ios'].includes(platform());
  }

  readonly isDev: () => Promise<boolean> = () => invoke<boolean>('is_dev');

  readonly getVersion: () => Promise<string> = () => getVersion();

  readonly getHostname: () => Promise<string | null> = () => hostname();

  readonly getInsets: () => Promise<Insets> = () => getInsets();

  readonly getCliArgs: () => Promise<{ key: string; value: string | null }[]> = () =>
    getMatches().then(matches => Object.keys(matches.args).map(key =>
      ({ key, value: typeof matches.args[key].value == 'string' ? matches.args[key].value as string : null })));

  readonly emit: <T>(event: string, payload?: T) => Promise<void> =
    <T>(event: string, payload?: T) => emit(event, payload);

  readonly listen: <T>(event: string) => Observable<T> =
    <T>(event: string): Observable<T> => new Observable<T>(subscriber => {

      listen<T>(event, _event => this.ngZone.run(() => subscriber.next(_event.payload)))
        .then(unlisten => subscriber.add(unlisten));
    });

  readonly getValue: <T>(key: string) => Promise<T | undefined> =
    <T>(key: string): Promise<T | undefined> => this.store.get<T>(key);

  readonly setValue: <T>(key: string, value: T) => Promise<void> =
    async <T>(key: string, value: T) => await this.store.set(key, value);

  readonly createWindow: (label: string, url: string, options: TauriWindowOptions) => Promise<WebviewWindow> =
    (label, url, options) =>
      new Promise(async (resolve, reject) => {

        const webviewWindow = new WebviewWindow(
          label, {
            url,
            title: options.title ?? 'VIS X',
            width: options.width,
            height: options.height,
            shadow: options.shadow !== undefined ? options.shadow : true,
            transparent: options.transparent !== undefined ? options.transparent : true,
            resizable: options.resizable !== undefined ? options.resizable : true,
            visible: options.visible !== undefined ? options.visible : true,
            focus: options.focus !== undefined ? options.focus : true,
            alwaysOnTop: options.alwaysOnTop,
            skipTaskbar: options.skipTaskbar,
            decorations: options.decorations !== undefined ? options.decorations : false
          }
        );

        await webviewWindow.once('tauri://created', () => {

          if (options.autoclose)
            setTimeout(async () => {

              try {
                await webviewWindow.close();
              } catch (error) {}

            }, options.autoclose + 3000);

          resolve(webviewWindow);
        });

        await webviewWindow.once('tauri://error', event => {
          console.error(event)
          reject(event);
        });

        if (options.position)
          firstValueFrom(this.listen(`${label}_window_ready`))
            .then(() => this.emit(`${label}_move`, options.position));
      });

  async createWindowWithPayload<T>(label: string, url: string, payload: T,
                                   options: TauriWindowOptions): Promise<WebviewWindow> {

    const webviewWindow = await this.createWindow(label, url, options);

    firstValueFrom(this.listen(`${label}_ready`)).then(() => this.emit(`${label}_init`, payload));

    return webviewWindow;
  }

  readonly run: (command: string, args?: string[]) => Promise<ChildProcess<string>> =
    (command, args) => Command.create(command, args).execute();

  readonly openUrl: (url: string) => Promise<void> = url => openUrl(url);

  readonly getWindowByLabel: (label: string) => Promise<WebviewWindow | null> =
      label => WebviewWindow.getByLabel(label).catch(null);

  readonly getWindow: () => Window = getCurrentWindow;

  readonly moveWindow: (position: Position) => Promise<void> = moveWindow;

  readonly getAllWindows: () => Promise<Window[]> = Window.getAll;

  readonly windowListen: <T>(event: string) => Observable<T> =
    <T>(event: string): Observable<T> => new Observable<T>(subscriber => {

      getCurrentWindow().listen<T>(event, _event => this.ngZone.run(() => subscriber.next(_event.payload)))
        .then(unlisten => subscriber.add(unlisten));
    });

  readonly getCursorPosition: () => Promise<PhysicalPosition> = cursorPosition;

  readonly getMonitor: () => Promise<Monitor | null> = currentMonitor;

  readonly openSaveDialog: (path?: string, name?: string, extension?: string) => Promise<string | null> =
    (path, name, extension) =>
      save({ defaultPath: path, filters: [{ name: name ?? 'file', extensions: extension ? [extension] : [] }] });

  readonly writeFile: (path: string, data: (Uint8Array | ReadableStream<Uint8Array>)) => Promise<void> =
    (path, data) => writeFile(path, data);

  readonly onOpenUrl: () => Observable<string[]> = () =>
    new Observable<string[]>(subscriber => {

      onOpenUrl(urls => this.ngZone.run(() => subscriber.next(urls)))
        .then(unlisten => subscriber.add(unlisten));
    });

  readonly onResized: () => Observable<PhysicalSize> = () =>
    new Observable<PhysicalSize>(subscriber => {

      getCurrentWindow().onResized(event => this.ngZone.run(() => subscriber.next(event.payload)))
        .then(unlisten => subscriber.add(unlisten));
    });

  readonly isMaximized: () => Promise<boolean> = () => getCurrentWindow().isMaximized();

  readonly show: () => Promise<void> = () => getCurrentWindow().show();

  readonly focus: () => Promise<void> = () => getCurrentWindow().setFocus();

  readonly minimize: () => Promise<void> = () => getCurrentWindow().minimize();

  readonly unminimize: () => Promise<void> = () => getCurrentWindow().unminimize();

  readonly toggleMaximize: () => Promise<void> = () => getCurrentWindow().toggleMaximize();

  readonly hide: () => Promise<void> = () => getCurrentWindow().hide();

  readonly close: () => Promise<void> = () => getCurrentWindow().close();

  readonly exit: () => Promise<void> = () => exit(0);
}
