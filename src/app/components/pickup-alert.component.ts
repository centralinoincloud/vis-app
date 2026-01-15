import {Component, DestroyRef, OnInit} from '@angular/core';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {TranslateModule} from "@ngx-translate/core";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faArrowRight, faPhone, faPhoneFlip, faTimes} from "@fortawesome/free-solid-svg-icons";
import {TauriService} from "../services/tauri.service";
import {PickupAlert} from "../models/pickup-alert";
import {first, timer} from "rxjs";
import {PickupNotificationPolicy} from "../models/pickup-notification-policy";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {PickupAlertPayload} from "../models/pickup-alert-payload";
import {NotificationPosition} from "../models/notification-position";
import {NgClass} from "@angular/common";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    ItemCircleComponent,
    TranslateModule,
    NgClass
  ],
  template: `
    <div class="d-flex align-items-center justify-content-between ps-2 pe-1 mb-1">
      <div class="d-flex align-items-center me-3">
        <fa-icon [icon]="fasPhoneFlip" [animation]="'shake'" class="me-2" />
        <small>{{ 'call.pickup' | translate }}</small>
      </div>
      <button class="btn btn-clear" (click)="close();">
        <fa-icon [icon]="fasTimes" />
      </button>
    </div>
    @if (alert) {
      <div class="px-2" [ngClass]="{ 'd-flex align-items-center justify-content-between': position == 'top-center' }">
        <div class="d-flex align-items-center justify-content-between mb-2 me-1">
          <div class="d-flex align-items-center">
            <ui-item-circle [imageUrl]="alert.callingImageUrl" [text]="alert.callingName || '?'"
                            size="sm" class="me-2" />
            <div class="d-flex flex-column" style="width: 120px;">
              @if (alert.callingName) {
                <span class="text-truncate">{{ alert.callingName }}</span>
              }
              <span
                [class.small]="alert.callingName">{{ alert.anonymous ? ('call.unknown_number' | translate) : alert.callingNumber }}</span>
            </div>
          </div>
          <div class="mx-3">
            <fa-icon [icon]="fasArrowRight" />
          </div>
          <div class="d-flex align-items-center">
            <ui-item-circle [imageUrl]="alert.calledImageUrl" [text]="alert.calledName || '?'"
                            size="sm" class="me-2" />
            <div class="d-flex flex-column" style="width: 120px;">
              @if (alert.calledName) {
                <span class="text-truncate">{{ alert.calledName }}</span>
              }
              <span [class.small]="alert.calledName">{{ alert.calledNumber }}</span>
            </div>
          </div>
        </div>
        <button class="btn btn-success me-2" (click)="pickup()">
          <fa-icon [icon]="fasPhone" class="me-2" />
          <span>{{ 'call.pickup' | translate }}</span>
        </button>
      </div>
    }
  `
})
export class PickupAlertComponent implements OnInit {

  protected alert?: PickupAlert;

  protected position?: NotificationPosition;

  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasPhoneFlip: IconDefinition = faPhoneFlip;
  protected readonly fasArrowRight: IconDefinition = faArrowRight;

  constructor(private readonly tauriService: TauriService,
              private readonly destroyRef: DestroyRef) {}

  async ngOnInit() {

    this.tauriService.listen<PickupAlertPayload>(`${this.tauriService.getWindow().label}_init`).pipe(
      takeUntilDestroyed(this.destroyRef),
      first()
    ).subscribe({
      next: async payload => {

        this.alert = payload.pickupAlert;

        this.position = payload.position;

        await this.tauriService.show();

        if (this.alert.notificationPolicy == PickupNotificationPolicy.AudioAndVisualAlert) {

          const audio = new Audio('/pickupalert.mp3');

          audio.volume = payload.volume;

          if (!this.tauriService.isMobile && payload.output)
            await audio.setSinkId(payload.output);

          await audio.play();
        }

        timer(8000).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: () => this.tauriService.close()
        });
      }
    });

    timer(10000).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async () => {

        if (!this.alert)
          await this.tauriService.close();
      }
    });

    await this.tauriService.emit(`${this.tauriService.getWindow().label}_ready`);
  }

  protected async pickup() {
    await this.tauriService.emit('call_pickup', this.alert);
    await this.tauriService.close();
  }

  protected readonly close = () => this.tauriService.close();
}
