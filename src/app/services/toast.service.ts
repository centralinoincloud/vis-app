import {Injectable, Signal, signal, WritableSignal} from '@angular/core';
import {faCircleCheck, faTriangleExclamation} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {Toast} from "../models/toast";
import {ToastButton} from "../models/toast-button";

@Injectable({
  providedIn: 'root'
})
export class ToastService {

  private readonly _toasts: WritableSignal<Toast[]> = signal<Toast[]>([]);

  get toasts(): Signal<Toast[]> {
    return this._toasts.asReadonly();
  }

  add: (title: string, text: string, icon: IconDefinition, buttons?: ToastButton[],
        autohide?: boolean, delay?: number) => void =
    (title, text, icon: IconDefinition, buttons = [], autohide = true, delay = 5000) =>
      this._toasts.update(toasts => [...toasts, { title, text, icon, buttons, autohide, delay }]);

  remove: (toast: Toast) => void = toast =>
    this._toasts.update(toasts => toasts.filter(_toast => _toast != toast));

  success: (title: string, text: string) => void = (title, text) =>
    this.add(title, text, faCircleCheck);

  error: (message?: string) => void = (message = 'common.whoops') =>
    this.add('common.error', message, faTriangleExclamation);

  closeAll: () => void = () => this._toasts.set([]);
}
