import {Component, DestroyRef, Signal} from '@angular/core';
import {
  faArrowLeft, faArrowRight,
  faHashtag,
  faMicrophone,
  faMicrophoneSlash, faPause,
  faPhone,
  faPhoneSlash, faPlay, faRightLeft, faUpRightAndDownLeftFromCenter,
  faVideo,
  faVideoSlash
} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {
  NgbDropdownModule,
  NgbTooltip
} from "@ng-bootstrap/ng-bootstrap";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {Call} from "../models/call";
import {TransferModalComponent} from "./modals/transfer-modal.component";
import {from} from "rxjs";
import {ModalService} from "../services/modal.service";
import {SpinnersComponent} from "./ui/spinners.component";
import {CallType} from "../models/call-type";
import {TimePipe} from "../pipes/time.pipe";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {PhoneService} from "../services/phone.service";
import {CallStatus} from "../models/call-status";
import {ElapsedPipe} from "../pipes/elapsed.pipe";
import {CallIconComponent} from "./ui/call-icon.component";
import {AsyncPipe} from "@angular/common";
import {PhoneLineProvider} from "../models/phone-line-provider";
import {TauriService} from "../services/tauri.service";

@Component({
  selector: 'app-callbar',
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    NgbTooltip,
    ItemCircleComponent,
    SpinnersComponent,
    TimePipe,
    NgbDropdownModule,
    ElapsedPipe,
    CallIconComponent,
    AsyncPipe
  ],
  template: `
    @if (activeCall()) {
      <div class="callbar d-flex align-items-center justify-content-center border-top px-3 py-2">
        @if (activeCall()!.numberInfo) {
          <ui-item-circle [imageUrl]="activeCall()!.numberInfo!.imageUrl" [text]="activeCall()!.numberInfo!.name" class="me-2" />
        }
        <div class="d-flex flex-column me-3" style="max-width: 300px;">
          @if (activeCall()!.numberInfo) {
            <span class="text-truncate">{{ activeCall()!.numberInfo!.name }}</span>
          }
          <div class="d-flex align-items-center">
            <ui-call-icon [type]="activeCall()!.type" class="me-2" />
            <div class="flex-grow-1 text-truncate minw-0" [class.small]="activeCall()!.numberInfo">
              @if (activeCall()!.numberInfo && activeCall()!.startTime) {
                <span>{{ activeCall()!.startTime! | elapsed | async | time }} - </span>
              }
              <span>{{ activeCall()!.line.number }}</span>
              <fa-icon [icon]="activeCall()!.type == callType.Incoming ? fasArrowLeft : fasArrowRight"
                       class="small mx-1" />
              <span>{{ activeCall()!.anonymous ? ('call.unknown_number' | translate) : activeCall()!.number }}</span>
            </div>
          </div>
          @if (!activeCall()!.numberInfo && activeCall()!.startTime) {
            <small>{{ activeCall()!.startTime! | elapsed | async | time }}</small>
          }
        </div>
        @if (activeCall()!.status == callStatus.Initial && activeCall()!.type == callType.Incoming) {
          <button class="btn btn-success rounded-circle me-2" (click)="accept()"
                  [ngbTooltip]="'call.answer' | translate" [triggers]="'hover'">
            <fa-icon [icon]="fasPhone" />
          </button>
          <button class="btn rounded-circle btn-danger me-2" (click)="reject()"
                  [ngbTooltip]="'call.reject' | translate" [triggers]="'hover'">
            <fa-icon [icon]="fasPhoneSlash" />
          </button>
        }
        @if (activeCall()!.status == callStatus.Established) {
          @if (!isMobile && (activeCall()!.line.provider == phoneLineProvider.Linphone)) {
            <button class="btn btn-secondary rounded-circle me-2" (click)="toggleVideo()" [triggers]="'hover'"
                    [ngbTooltip]="'call.' + (activeCall()!.video ? 'disable_video' : 'enable_video') | translate">
              <fa-icon [icon]="activeCall()!.video ? fasVideo : fasVideoSlash" />
            </button>
            <button class="btn btn-secondary rounded-circle me-2" (click)="toggleMute()" [triggers]="'hover'"
                    [ngbTooltip]="'call.' + (activeCall()!.mute ? 'unmute' : 'mute') | translate">
              <fa-icon [icon]="activeCall()!.mute ? fasMicrophoneSlash : fasMicrophone" />
            </button>
          }
          <button class="btn btn-secondary rounded-circle me-2" (click)="toggleHold()" [triggers]="'hover'"
                  [ngbTooltip]="'call.' + (activeCall()!.held ? 'unhold' : 'hold') | translate">
            <fa-icon [icon]="activeCall()!.held ? fasPlay : fasPause" />
          </button>
          @if (!isMobile && (activeCall()!.line.provider == phoneLineProvider.Linphone)) {
            <button class="btn btn-secondary rounded-circle me-2" (click)="transfer()"
                    [ngbTooltip]="'call.transfer' | translate" [triggers]="'hover'">
              <fa-icon [icon]="fasRightLeft" />
            </button>
          }
        }
        @if (!isMobile && activeCall()!.status == callStatus.Established) {
          <div ngbDropdown [placement]="'top'" [container]="'body'"
               [class.me-2]="activeCall()!.status == callStatus.Established">
            <button ngbDropdownToggle class="btn btn-secondary rounded-circle after-d-none"
                    [ngbTooltip]="'call.keypad' | translate" [triggers]="'hover'">
              <fa-icon [icon]="fasHashtag" />
            </button>
            <div ngbDropdownMenu class="border rounded px-1 py-2">
              @for (r of [0, 1, 2]; track r) {
                <div class="d-flex align-items-center w-100 mb-2">
                  @for (n of [0, 1, 2]; track n) {
                    <button class="btn rounded-circle call-keypad-btn mx-1"
                            (click)="dtmf(r * 3 + n + 1)">{{ r * 3 + n + 1 }}
                    </button>
                  }
                </div>
              }
              <div class="d-flex justify-content-center">
                @for (k of ['*', '0', '#']; track k) {
                  <button class="btn rounded-circle call-keypad-btn mx-1" (click)="dtmf(k)">{{ k }}</button>
                }
              </div>
            </div>
          </div>
        }
        @if (activeCall()!.status == callStatus.Established) {
          <button class="btn btn-danger rounded-circle" (click)="drop()"
                  [ngbTooltip]="'call.drop' | translate" [triggers]="'hover'">
            <fa-icon [icon]="fasPhoneSlash" />
          </button>
        }
        @if (activeCall()!.status == callStatus.Establishing
        || (activeCall()!.status == callStatus.Initial && activeCall()!.type == callType.Outgoing)) {
          <div>
            <button class="btn btn-danger rounded-circle mx-3" (click)="cancel()"
                    [ngbTooltip]="'common.cancel' | translate" [triggers]="'hover'">
              <fa-icon [icon]="fasPhoneSlash" />
            </button>
            <ui-spinners />
          </div>
        }
        <button class="btn btn-clear ms-3" (click)="showCalls()"
                [ngbTooltip]="'common.expand' | translate" [triggers]="'hover'">
          <fa-icon [icon]="fasUpRightAndDownLeftFromCenter" />
        </button>
      </div>
    }
  `
})
export class CallbarComponent {

  protected activeCall: Signal<Call | undefined> = this.phoneService.activeCall;

  protected readonly isMobile: boolean = this.tauriService.isMobile;

  protected readonly callStatus = CallStatus;

  protected readonly callType = CallType;

  protected readonly phoneLineProvider = PhoneLineProvider;

  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasPhoneSlash: IconDefinition = faPhoneSlash;
  protected readonly fasVideo: IconDefinition = faVideo;
  protected readonly fasMicrophone: IconDefinition = faMicrophone;
  protected readonly fasVideoSlash: IconDefinition = faVideoSlash;
  protected readonly fasMicrophoneSlash: IconDefinition = faMicrophoneSlash;
  protected readonly fasPlay: IconDefinition = faPlay;
  protected readonly fasPause: IconDefinition = faPause;
  protected readonly fasRightLeft: IconDefinition = faRightLeft;
  protected readonly fasUpRightAndDownLeftFromCenter: IconDefinition = faUpRightAndDownLeftFromCenter;
  protected readonly fasHashtag: IconDefinition = faHashtag;
  protected readonly fasArrowLeft: IconDefinition = faArrowLeft;
  protected readonly fasArrowRight: IconDefinition = faArrowRight;

  constructor(private readonly phoneService: PhoneService,
              private readonly modalService: ModalService,
              private readonly tauriService: TauriService,
              private readonly destroyRef: DestroyRef) {}

  showCalls = () => this.phoneService.setShowCalls(true);

  protected async accept() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.accept(activeCall);
  };

  protected async reject() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.reject(activeCall);
  };

  protected async cancel() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.cancel(activeCall);
  };

  protected async drop() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.drop(activeCall);
  };

  protected async dtmf(n: string | number) {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService?.dtmf(activeCall, `${n}`);
  };

  protected async toggleVideo() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.toggleVideo(activeCall);
  };

  protected async toggleMute() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.toggleMute(activeCall);
  };

  protected async toggleHold() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.toggleHold(activeCall);
  };

  protected transfer() {

    const activeCall = this.activeCall();

    if (!activeCall)
      return;

    const modal = this.modalService.custom(TransferModalComponent);

    modal.componentInstance.callToTransfer = activeCall;

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }
}
