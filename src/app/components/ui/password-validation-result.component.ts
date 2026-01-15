import {Component, computed, input, InputSignal, Signal} from '@angular/core';
import {validatePassword} from '../../validators/password-validator';
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faCheck, faTimes} from "@fortawesome/free-solid-svg-icons";
import {TranslateModule} from "@ngx-translate/core";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";

@Component({
  selector: 'ui-password-validation-result',
  standalone: true,
  imports: [
    TranslateModule,
    FaIconComponent
  ],
  template: `
    @if (result()) {
      @for (item of result(); track item.key) {
        <div class="small">
          <fa-icon [icon]="item.value ? fasCheck : fasTimes" class="me-2"
                   [class.text-success]="item.value" [class.text-danger]="!item.value" />
          <span class="text-muted">{{ ('validation.password.' + item.key) | translate }}</span>
        </div>
      }
    }
  `
})
export class PasswordValidationResultComponent {

  readonly value: InputSignal<string> = input.required<string>();

  protected readonly result: Signal<{ key: string, value: boolean }[]> =
    computed<{ key: string, value: boolean }[]>(() => validatePassword(this.value()));

  protected readonly fasCheck: IconDefinition = faCheck;
  protected readonly fasTimes: IconDefinition = faTimes;
}
