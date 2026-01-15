import {Component, DestroyRef, OnInit} from '@angular/core';
import {faComments, faPhone, faTimes} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {TauriService} from "../services/tauri.service";
import {NotificationType} from "../models/notification-type";
import {Notification} from "../models/notification";
import {TranslateModule} from "@ngx-translate/core";
import {NotificationPayload} from "../models/notification-payload";
import {first, timer} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {SmartDateTimePipe} from "../pipes/smart-date-time.pipe";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    SmartDateTimePipe
  ],
  template: `
    <div class="cursor-pointer" (click)="click()">
      <div class="d-flex align-items-center justify-content-between ps-2 pe-1">
        @if (notification) {
          <div class="d-flex align-items-center me-3">
            @if (notification.type == notificationTypes.Chat) {
              <fa-icon [icon]="fasComments" />
            }
            <small class="text-truncate ms-2">
              @if (notification.translateTitle) {
                {{ notification.title | translate }}
              } @else {
                {{ notification.title }}
              }
            </small>
          </div>
        }
        <button class="btn btn-clear" (click)="$event.stopPropagation(); close();">
          <fa-icon [icon]="fasTimes" />
        </button>
      </div>
      @if (notification) {
        <div class="d-flex align-items-center justify-content-between px-2">
          <small class="text-truncate">
            @if (notification.translateContent) {
              {{ notification.content | translate }}
            } @else {
              {{ notification.content }}
            }
          </small>
          <small>{{ notification.dateTime | smartDateTime }}</small>
        </div>
      }
    </div>
  `
})
export class NotificationComponent implements OnInit {

  protected notification?: Notification;

  protected readonly notificationTypes = NotificationType;

  protected readonly fasComments: IconDefinition = faComments;
  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasPhone: IconDefinition = faPhone;

  constructor(private readonly tauriService: TauriService,
              private readonly destroyRef: DestroyRef) {}

  async ngOnInit() {

    this.tauriService.listen<NotificationPayload>(`${this.tauriService.getWindow().label}_init`).pipe(
      takeUntilDestroyed(this.destroyRef),
      first()
    ).subscribe({
      next: async payload => {

        this.notification = payload.notification;

        await this.tauriService.show();

        const audio = new Audio('/notification.mp3');

        audio.volume = payload.volume;

        if (!this.tauriService.isMobile && payload.output)
          await audio.setSinkId(payload.output);

        await audio.play();
      }
    });

    timer(10000).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async () => {

        if (!this.notification)
          await this.tauriService.close();
      }
    });

    await this.tauriService.emit(`${this.tauriService.getWindow().label}_ready`);
  }

  async click() {
    await this.tauriService.emit('notification_click', this.notification);
    await this.tauriService.close();
  }

  close = () => this.tauriService.close();
}
