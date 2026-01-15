import {Component, DestroyRef, OnInit} from '@angular/core';
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {TauriService} from "../services/tauri.service";
import {NotificationPosition} from "../models/notification-position";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faPhone, faTimes} from "@fortawesome/free-solid-svg-icons";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {first, timer} from "rxjs";
import {LostCallPayload} from "../models/lost-call-payload";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {Call} from "../models/call";
import {NgClass} from "@angular/common";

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
            <ui-item-circle [imageUrl]="call.numberInfo.imageUrl" [text]="call.numberInfo.name"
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

  constructor(private readonly tauriService: TauriService,
              private readonly destroyRef: DestroyRef) {}

  async ngOnInit() {

    this.tauriService.listen<LostCallPayload>(`${this.tauriService.getWindow().label}_init`).pipe(
      takeUntilDestroyed(this.destroyRef),
      first()
    ).subscribe({
      next: async payload => {

        this.call = payload.call;

        this.position = payload.position;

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

        if (!this.call)
          await this.tauriService.close();
      }
    });

    await this.tauriService.emit(`${this.tauriService.getWindow().label}_ready`);
  }

  protected async callBack() {
    await this.tauriService.emit('lost_call_callback', this.call);
    await this.tauriService.close();
  };

  protected close = () => this.tauriService.close();
}
