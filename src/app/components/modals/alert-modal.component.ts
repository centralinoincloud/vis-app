import {Component, CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faWarning} from '@fortawesome/free-solid-svg-icons';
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
    <ui-modal #modal [title]="title | translate" [icon]="fasWarning" [footer]="false">
      <modal-body>
        <div class="p-3">{{ message | translate }}</div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class AlertModalComponent {

  title!: string;

  message!: string;

  protected readonly fasWarning: IconDefinition = faWarning;
}
