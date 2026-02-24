import {Component, CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faCheck, faBan} from '@fortawesome/free-solid-svg-icons';
import {TranslateModule} from "@ngx-translate/core";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    FontAwesomeModule,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="title | translate" [icon]="fasCheck">
      <modal-body>
        <div class="p-3">
          <p class="m-0">{{ message | translate }}</p>
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex align-items-center justify-content-between px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.close('deny')">
            <fa-icon [icon]="fasBan" class="me-2" />
            <span>{{ 'common.no' | translate }}</span>
          </button>
          <button [class]="'btn ' + (danger ? 'btn-danger' : 'btn-primary')" (click)="modal.close('accept')">
            <fa-icon [icon]="fasCheck" class="me-2" />
            <span>{{ 'common.yes' | translate }}</span>
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class ConfirmModalComponent {

  title!: string;

  message!: string;

  danger: boolean = false;

  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasCheck: IconDefinition = faCheck;
}
