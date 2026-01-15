import {Component, DestroyRef, OnInit} from '@angular/core';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {Call} from "../models/call";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faPhone, faPhoneSlash, faTimes} from "@fortawesome/free-solid-svg-icons";
import {TauriService} from "../services/tauri.service";
import {TranslateModule} from "@ngx-translate/core";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {first, timer} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {CallIncomingPayload} from "../models/call-incoming-payload";
import {NotificationPosition} from "../models/notification-position";
import {NgClass} from "@angular/common";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    ItemCircleComponent,
    NgClass
  ],
  template: `
    <div class="d-flex align-items-center justify-content-between ps-2 pe-1 mb-1">
      <div class="d-flex align-items-center me-3">
        <fa-icon [icon]="fasPhone" [animation]="'shake'" class="me-2" />
        <small>{{ 'call.incoming_call' | translate }}</small>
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
          <button class="btn btn-success me-2" (click)="answer()">
            <fa-icon [icon]="fasPhone" class="me-2" />
            <span>{{ 'call.answer' | translate }}</span>
          </button>
          <button class="btn btn-danger" (click)="reject()">
            <fa-icon [icon]="fasPhoneSlash" class="me-2" />
            <span>{{ 'call.reject' | translate }}</span>
          </button>
        </div>
      </div>
    }
  `
})
export class CallIncomingComponent implements OnInit {

  protected call?: Call;

  protected position?: NotificationPosition;

  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasPhoneSlash: IconDefinition = faPhoneSlash;

  constructor(private readonly tauriService: TauriService,
              private readonly destroyRef: DestroyRef) {}

  async ngOnInit() {

    this.tauriService.listen<CallIncomingPayload>(`${this.tauriService.getWindow().label}_init`).pipe(
      takeUntilDestroyed(this.destroyRef),
      first()
    ).subscribe({
      next: async payload => {
        this.call = payload.call;
        this.position = payload.position;
        await this.tauriService.show();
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

  protected async answer() {
    await this.tauriService.emit('call_answer', this.call?.id);
    await this.tauriService.close();
  };

  protected async reject() {
    await this.tauriService.emit('call_reject', this.call?.id);
    await this.tauriService.close();
  };

  protected readonly close = () => this.tauriService.close();
}
