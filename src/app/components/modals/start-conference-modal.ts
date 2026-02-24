import {Component, CUSTOM_ELEMENTS_SCHEMA, effect, Signal, ViewChild} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";
import {ModalComponent} from "../ui/modal.component";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {PhoneService} from "../../services/phone.service";
import {Call} from "../../models/call";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faArrowLeft,
  faArrowRight,
  faBan,
  faPeopleGroup,
  faRightToBracket
} from "@fortawesome/free-solid-svg-icons";
import {ItemCircleComponent} from "../ui/item-circle.component";
import {CallIconComponent} from "../ui/call-icon.component";
import {CallDirection} from "../../models/call-direction";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    ModalComponent,
    FaIconComponent,
    ItemCircleComponent,
    CallIconComponent,
  ],
  template: `
    <ui-modal #modal [title]="'call.start_conference' | translate" [icon]="fasPeopleGroup">
      <modal-body>
        <div class="p-3">
          <div class="mb-3">{{ 'call.select_participants' | translate }}</div>
          @for (call of availableCalls(); track call.id) {
            <div class="clickable d-flex align-items-center border-top px-3 py-2" (click)="toggleSelectedCall(call)">
              <div class="form-check me-3">
                <input class="form-check-input" type="checkbox" [checked]="selectedCallIds.includes(call.id)"/>
              </div>
              @if (call.numberInfo) {
                <ui-item-circle [imageUrl]="call.numberInfo.imageUrl ?? null"
                                [text]="call.numberInfo.name" class="me-2"/>
              }
              <div class="flex-grow-1 w-0 d-flex flex-column">
                @if (call.numberInfo) {
                  <span class="text-truncate">{{ call.numberInfo.name }}</span>
                }
                <div class="d-flex align-items-center">
                  <ui-call-icon [type]="call.direction" class="me-2"/>
                  <div class="flex-grow-1 text-truncate minw-0" [class.small]="call.numberInfo">
                    <span>{{ call.line.number }}</span>
                    <fa-icon [icon]="call.direction == callType.Incoming ? fasArrowLeft : fasArrowRight"
                             class="small mx-1"/>
                    <span>{{ call.anonymous ? ('call.unknown_number' | translate) : call.number }}</span>
                  </div>
                </div>
              </div>
            </div>
          }
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex align-items-center justify-content-between px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.dismiss()">
            <fa-icon [icon]="fasBan" class="me-2"/>
            <span>{{ 'common.cancel' | translate }}</span>
          </button>
          <button class="btn btn-primary" (click)="startConference()" [disabled]="selectedCallIds.length < 2">
            <fa-icon [icon]="fasRightToBracket" class="me-2"/>
            <span>{{ 'common.start' | translate }}</span>
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class StartConferenceModal {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  protected readonly availableCalls: Signal<Call[]> = this.phoneService.conferenceAvailableCalls;

  protected selectedCallIds: string[] = [];

  protected readonly callType = CallDirection;

  protected readonly fasPeopleGroup: IconDefinition = faPeopleGroup;
  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasRightToBracket: IconDefinition = faRightToBracket;
  protected readonly fasArrowRight: IconDefinition = faArrowRight;
  protected readonly fasArrowLeft: IconDefinition = faArrowLeft;

  constructor(private readonly phoneService: PhoneService) {

    effect(() => {

      if (this.availableCalls().length < 2)
        this.modal?.dismiss();
    });
  }

  toggleSelectedCall(call: Call) {

    if (this.selectedCallIds.includes(call.id)) {
      this.selectedCallIds = this.selectedCallIds.filter(id => id != call.id);
    } else {
      this.selectedCallIds.push(call.id);
    }
  }

  async startConference() {

    if (this.selectedCallIds.length < 2)
      return;

    await this.phoneService.startConference(this.selectedCallIds);

    this.modal?.dismiss();
  }
}
