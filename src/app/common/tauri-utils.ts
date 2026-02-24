import {invoke} from "@tauri-apps/api/core";
import {platform} from "@tauri-apps/plugin-os";
import {TauriWindowOptions} from "../models/tauri-window-options";
import {WebviewWindow} from "@tauri-apps/api/webviewWindow";
import {once, listen, emit} from "@tauri-apps/api/event";
import {NgZone} from "@angular/core";
import {Observable} from "rxjs";
import {Position} from "@tauri-apps/plugin-positioner";

export const isMobile: boolean = ['android', 'ios'].includes(platform());

export const isDev: () => Promise<boolean> = () => invoke<boolean>('is_dev');

export const onceAsObservable: <T>(ngZone: NgZone, event: string) => Observable<T> =
  <T>(ngZone: NgZone, event: string) => new Observable<T>(subscriber => {

    once<T>(event, _event => ngZone.run(() => subscriber.next(_event.payload)))
      .then(unlisten => subscriber.add(unlisten))
      .catch(error => subscriber.error(error));
  });

export const listenAsObservable: <T>(ngZone: NgZone, event: string) => Observable<T> =
  <T>(ngZone: NgZone, event: string) => new Observable<T>(subscriber => {

    listen<T>(event, _event => ngZone.run(() => subscriber.next(_event.payload)))
      .then(unlisten => subscriber.add(unlisten))
      .catch(error => subscriber.error(error));
  });

export const createWindow: (ngZone: NgZone, label: string, url: string, options: TauriWindowOptions) => Promise<WebviewWindow> =
  (ngZone, label, url, options) =>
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

        ngZone.run(() => {

          if (options.autoclose)
            setTimeout(async () => {

              try {
                await webviewWindow.close();
              } catch (error) {}

            }, options.autoclose + 3000);

          resolve(webviewWindow);
        });
      });

      await webviewWindow.once('tauri://error', event => {

        ngZone.run(() => {
          console.error(event)
          reject(event);
        });
      });

      if (options.position)
        await once(`${label}_window_ready`, () =>
          ngZone.run(() => emit<Position>(`${label}_move`, options.position)));
    });

export async function createWindowWithPayload<T>(ngZone: NgZone, label: string, url: string, payload: T,
                                                 options: TauriWindowOptions): Promise<WebviewWindow> {

  const webviewWindow = await createWindow(ngZone, label, url, options);

  await once(`${label}_ready`, () => ngZone.run(() => emit<T>(`${label}_init`, payload)));

  return webviewWindow;
}
