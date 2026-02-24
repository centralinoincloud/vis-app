import {Component, DestroyRef, NgZone, OnInit} from '@angular/core';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {Call} from "../models/call";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faPhone, faPhoneSlash, faTimes} from "@fortawesome/free-solid-svg-icons";
import {TranslateModule} from "@ngx-translate/core";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {NotificationPosition} from "../models/notification-position";
import {IncomingCallsPayload} from "../models/incoming-calls-payload";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {Position} from "@tauri-apps/plugin-positioner";
import {getCurrentWindow, PhysicalSize} from "@tauri-apps/api/window";
import {emit} from "@tauri-apps/api/event";
import {onceAsObservable} from "../common/tauri-utils";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    ItemCircleComponent,
    NgbTooltip
  ],
  template: `
    <div class="d-flex align-items-center justify-content-between ps-2 pe-1 mb-1">
      <div class="d-flex align-items-center me-3">
        <fa-icon [icon]="fasPhone" [animation]="'shake'" class="me-2" />
        <small>{{ 'call.incoming_call' | translate }}</small>
      </div>
      <button class="btn btn-clear" (click)="hide();">
        <fa-icon [icon]="fasTimes" />
      </button>
    </div>
    @for (call of calls; track call.id) {
      @if (call) {
        <div class="d-flex align-items-center justify-content-between px-2">
          <div class="mb-2">
            <div class="d-flex align-items-center">
              @if (call.numberInfo) {
                <ui-item-circle [imageUrl]="call.numberInfo.imageUrl ?? null"
                                [text]="call.numberInfo.name" size="sm" class="me-2" />
              }
              <div class="d-flex flex-column">
                @if (call.numberInfo) {
                  <span class="text-truncate">{{ call.numberInfo.name }}</span>
                }
                <span [class.small]="call.numberInfo">{{ call.anonymous ? ('call.unknown_number' | translate) : call.number }}</span>
              </div>
            </div>
            @if (linesCount > 1) {
              <div class="small text-truncate">{{ call.line.deviceName }}</div>
            }
          </div>
          <div class="d-flex align-items-center justify-content-between">
            <button class="btn btn-success rounded-circle me-2" (click)="answer(call)"
                    [ngbTooltip]="'call.answer' | translate" [triggers]="'hover'" [container]="'body'">
              <fa-icon [icon]="fasPhone" />
            </button>
            <button class="btn btn-danger rounded-circle" (click)="reject(call)"
                    [ngbTooltip]="'call.reject' | translate" [triggers]="'hover'" [container]="'body'">
              <fa-icon [icon]="fasPhoneSlash" />
            </button>
          </div>
        </div>
      } 
    }
  `
})
export class IncomingCallsComponent implements OnInit {

  protected linesCount: number = 1;

  protected calls: Call[] = [];

  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasPhoneSlash: IconDefinition = faPhoneSlash;

  constructor(private readonly destroyRef: DestroyRef,
              private readonly ngZone: NgZone) {}

  async ngOnInit() {

    onceAsObservable<IncomingCallsPayload>(this.ngZone, `${getCurrentWindow().label}_init`).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: payload => this.refresh(payload.linesCount, payload.calls, payload.notificationPosition)
    });

    onceAsObservable<IncomingCallsPayload>(this.ngZone, `${getCurrentWindow().label}_refresh`).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: payload => this.refresh(payload.linesCount, payload.calls, payload.notificationPosition)
    });

    await emit(`${getCurrentWindow().label}_ready`);
  }

  private async refresh(linesCount: number, calls: Call[], notificationPosition: NotificationPosition) {

    this.linesCount = linesCount;

    this.calls = calls;

    await getCurrentWindow().setSize(new PhysicalSize(350, 38 + (calls.length * (this.linesCount > 1 ? 74 : 53))));

    let position: Position = Position.BottomRight;

    switch (notificationPosition) {

      case "top-center":
        position = Position.TopCenter;
        break;

      case "bottom-left":
        position = Position.BottomLeft;
        break;
    }

    await emit<Position>(`${getCurrentWindow().label}_move`, position)

    if (this.calls.length > 0) {
      await getCurrentWindow().show();
    } else {
      await getCurrentWindow().hide();
    }
  }

  protected async answer(call: Call) {
    await emit<string>('call_answer', call.id);
    await getCurrentWindow().hide();
  };

  protected async reject(call: Call) {
    await emit<string>('call_reject', call.id);
    await getCurrentWindow().hide();
  };

  protected readonly hide: () => Promise<void> = () => getCurrentWindow().hide();
}
