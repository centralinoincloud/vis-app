import {Component, Signal} from '@angular/core';
import {ToastService} from '../services/toast.service';
import {NgbToast, NgbToastHeader} from "@ng-bootstrap/ng-bootstrap";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {Toast} from "../models/toast";
import {TauriService} from "../services/tauri.service";

@Component({
  selector: 'app-toasts',
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    NgbToast,
    NgbToastHeader
  ],
  template: `
    <div class="position-fixed safe-area top-0 end-0">
      <div class="py-{{ isMobile ? 3 : 5 }} overflow-auto h-100" [class.pe-4]="toasts().length > 0">
        @for (toast of toasts(); track toast) {
          <ngb-toast (hidden)="remove(toast)" class="mb-3" [delay]="toast.delay ?? 5000"
                     [autohide]="toast.autohide == undefined ? true : toast.autohide!">
            <ng-template ngbToastHeader>
              <div class="me-auto">
                @if (toast.icon) {
                  <fa-icon [icon]="toast.icon" class="me-2" />
                }
                <strong>{{ toast.title | translate }}</strong>
              </div>
            </ng-template>
            <div class="d-flex align-items-center">
              <div class="flex-grow-1 me-2">{{ toast.text | translate }}</div>
              <div class="d-flex align-items-center justify-content-end mt-1">
                @for (button of toast.buttons; track button) {
                  <button class="btn btn-primary" (click)="remove(toast); button.click();">
                    <fa-icon [icon]="button.icon" class="me-2" />
                    <span>{{ button.label }}</span>
                  </button>
                }
              </div>
            </div>
          </ngb-toast>
        }
      </div>
    </div>
  `
})
export class ToastsComponent {

  protected readonly toasts: Signal<Toast[]> = this.toastService.toasts;

  protected readonly isMobile: boolean = this.tauriService.isMobile;

  constructor(private readonly toastService: ToastService,
              private readonly tauriService: TauriService) {}

  protected readonly remove = (toast: Toast) => this.toastService.remove(toast);
}
