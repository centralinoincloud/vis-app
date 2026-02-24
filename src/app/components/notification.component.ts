import {Component, DestroyRef, NgZone, OnInit} from '@angular/core';
import {faComments, faPhone, faTimes} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {NotificationType} from "../models/notification-type";
import {Notification} from "../models/notification";
import {TranslateModule} from "@ngx-translate/core";
import {NotificationPayload} from "../models/notification-payload";
import {timer} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {SmartDateTimePipe} from "../pipes/smart-date-time.pipe";
import {getCurrentWindow} from "@tauri-apps/api/window";
import {isMobile, onceAsObservable} from "../common/tauri-utils";
import {emit} from "@tauri-apps/api/event";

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

  protected readonly notificationTypes: typeof NotificationType = NotificationType;

  protected readonly fasComments: IconDefinition = faComments;
  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasPhone: IconDefinition = faPhone;

  constructor(private readonly destroyRef: DestroyRef,
              private readonly ngZone: NgZone) {}

  async ngOnInit() {

    onceAsObservable<NotificationPayload>(this.ngZone, `${getCurrentWindow().label}_init`).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: payload => async () => {

        this.notification = payload.notification;

        await getCurrentWindow().show();

        const audio = new Audio('/notification.mp3');

        audio.volume = payload.volume;

        if (!isMobile && payload.output)
          await audio.setSinkId(payload.output);

        await audio.play();
      }
    });

    timer(10000).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async () => {

        if (!this.notification)
          await getCurrentWindow().close();
      }
    });

    await emit(`${getCurrentWindow().label}_ready`);
  }

  protected async click() {
    await emit<Notification>('notification_click', this.notification);
    await getCurrentWindow().close();
  }

  protected readonly close: () => Promise<void> = () => getCurrentWindow().close();
}
