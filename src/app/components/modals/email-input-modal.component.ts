import {Component, CUSTOM_ELEMENTS_SCHEMA, ViewChild} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faBan, faCheck, faEnvelope} from '@fortawesome/free-solid-svg-icons';
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FaIconComponent,
    TranslateModule,
    ReactiveFormsModule,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="title | translate" [icon]="fasEnvelope">
      <modal-body>
        <div class="p-3">
          <form [formGroup]="form" (submit)="submit()">
            <input formControlName="email" class="form-control" type="email"
                   placeholder="{{ 'common.email_address' | translate }}"
                   [class.is-invalid]="form.controls['email'].dirty && form.controls['email'].invalid" />
            @if (form.controls['email'].value == '' && form.controls['email'].dirty) {
              <div class="invalid-feedback">{{ 'common.field_required' | translate }}</div>
            }
          </form>
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex align-items-center justify-content-between px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.dismiss()">
            <fa-icon [icon]="fasBan" class="me-2" />
            <span>{{ 'common.cancel' | translate }}</span>
          </button>
          <button class="btn btn-primary" (click)="submit()">
            <fa-icon [icon]="fasCheck" class="me-2" />
            <span>{{ 'common.confirm' | translate }}</span>
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class EmailInputModalComponent {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  title!: string;

  protected readonly form: FormGroup = new FormGroup({
    email: new FormControl('', Validators.compose([Validators.email, Validators.required]))
  });

  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasCheck: IconDefinition = faCheck;
  protected readonly fasEnvelope: IconDefinition = faEnvelope;

  protected submit() {

    if (this.form.valid)
      this.modal?.close(this.form.controls['email'].value);
  }
}
