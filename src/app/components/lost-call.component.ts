import {Component, DestroyRef, NgZone, OnInit} from '@angular/core';
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {NotificationPosition} from "../models/notification-position";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faPhone, faTimes} from "@fortawesome/free-solid-svg-icons";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {timer} from "rxjs";
import {LostCallPayload} from "../models/lost-call-payload";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {Call} from "../models/call";
import {NgClass} from "@angular/common";
import {getCurrentWindow} from "@tauri-apps/api/window";
import {isMobile, onceAsObservable} from "../common/tauri-utils";
import {emit} from "@tauri-apps/api/event";

@Component({
  standalone: true,
  imports: [
    FaIconComponent,
    TranslateModule,
    ItemCircleComponent,
    NgClass
  ],
  template: `
    <div class="d-flex align-items-center justify-content-between ps-2 pe-1 mb-1">
      <div class="d-flex align-items-center me-3">
        <fa-icon [icon]="fasPhone" class="text-danger me-2" />
        <small>{{ 'call.lost_call' | translate }}</small>
      </div>
      <button class="btn btn-clear" (click)="close();">
        <fa-icon [icon]="fasTimes" />
      </button>
    </div>
    @if (call) {
      <div class="px-2" [ngClass]="{ 'd-flex align-items-center justify-content-between': position == 'top-center' }">
        <div class="d-flex align-items-center mb-2">
          @if (call.numberInfo) {
            <ui-item-circle [imageUrl]="call.numberInfo.imageUrl ?? null" [text]="call.numberInfo.name"
                            size="sm" class="me-2" />
          }
          <div class="d-flex flex-column">
            @if (call.numberInfo) {
              <span class="text-truncate">{{ call.numberInfo.name }}</span>
            }
            <span [class.small]="call.numberInfo">
          {{ call.anonymous ? ('call.unknown_number' | translate) : call.number }}</span>
          </div>
        </div>
        <div class="d-flex align-items-center justify-content-between">
          <button class="btn btn-success me-2" (click)="callBack()">
            <fa-icon [icon]="fasPhone" class="me-2" />
            <span>{{ 'call.call_back' | translate }}</span>
          </button>
        </div>
      </div>
    }
  `
})
export class LostCallComponent implements OnInit {

  protected call?: Call;

  protected position?: NotificationPosition;

  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasPhone: IconDefinition = faPhone;

  constructor(private readonly destroyRef: DestroyRef,
              private readonly ngZone: NgZone) {}

  async ngOnInit() {

    onceAsObservable<LostCallPayload>(this.ngZone, `${getCurrentWindow().label}_init`).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async payload => {

        this.call = payload.call;

        this.position = payload.position;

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

        if (!this.call)
          await getCurrentWindow().close();
      }
    });

    await emit(`${getCurrentWindow().label}_ready`);
  }

  protected async callBack() {

    if (this.call)
      await emit<string>('lost_call_callback', this.call.number);

    await getCurrentWindow().close();
  }

  protected readonly close = () => getCurrentWindow().close();
}
