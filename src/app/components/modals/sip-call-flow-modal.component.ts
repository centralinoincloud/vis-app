import {Component, CUSTOM_ELEMENTS_SCHEMA, OnInit} from '@angular/core';
import {ModalComponent} from "../ui/modal.component";
import {SipCall} from "../../models/sip-call";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faArrowLeft, faArrowRight, faPhone} from "@fortawesome/free-solid-svg-icons";
import {SipMessage} from "../../models/sip-message";
import {SipMessageDirection} from "../../models/sip-message-direction";
import {SipMessageType} from "../../models/sip-message-type";

@Component({
  standalone: true,
  imports: [
    ModalComponent,
    FaIconComponent
  ],
  template: `
    <ui-modal [title]="call.id" [icon]="fasPhone" [footer]="false">
      <modal-body>
        <div class="d-flex" style="height: 80vh;">
          <div class="flex-grow-1 overflow-y-auto border-end minh-0 w-50">
            @for (message of call.messages; track message.id) {
              <div class="d-flex align-items-center sip-call-flow-message border-bottom {{ message.direction }}"
                   [class.active]="message.id === selectedMessage?.id"
                   (click)="selectedMessage = message">
                <div class="border-end ps-3 pe-2 py-1">{{ message.time }}</div>
                <div class="flex-grow-1 d-flex align-items-center gap-2 w-0 ps-2 pe-3 py-1"
                     [class.justify-content-end]="message.direction == messageDirection.Incoming">
                  @if (message.direction == messageDirection.Outgoing) {
                    <fa-icon [icon]="fasArrowRight"></fa-icon>
                  }
                  @if (message.type == messageType.Request) {
                    <div>{{ message.method }}</div>
                  } @else {
                    @if (message.statusCode) {
                      <div>{{ message.statusCode }}</div>
                    }
                    @if (message.reason) {
                      <div>{{ message.reason }}</div>
                    }
                  }
                  @if (message.direction == messageDirection.Incoming) {
                    <fa-icon [icon]="fasArrowLeft"></fa-icon>
                  }
                </div>
              </div>
            }
          </div>
          <div class="overflow-y-auto minh-0 w-50">
            @if (selectedMessage) {
              <div class="text-break px-3 py-2" [innerText]="selectedMessage.message"></div>
            } @else {
              <div class="d-flex align-items-center justify-content-center h-100 p-3">
                <div>Select a message</div>
              </div>
            }
          </div>
        </div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class SipCallFlowModalComponent implements OnInit {

  call!: SipCall;

  protected selectedMessage?: SipMessage;

  protected readonly messageDirection = SipMessageDirection;

  protected readonly messageType = SipMessageType;

  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasArrowLeft: IconDefinition = faArrowLeft;
  protected readonly fasArrowRight: IconDefinition = faArrowRight;

  ngOnInit() {

    if (this.call.messages.length > 0)
      this.selectedMessage = this.call.messages[0];
  }
}
