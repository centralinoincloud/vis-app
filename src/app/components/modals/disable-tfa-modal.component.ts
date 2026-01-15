import {Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, ViewChild} from '@angular/core';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {TranslateModule} from "@ngx-translate/core";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faBan, faEye, faEyeSlash, faSpinner, faUnlock} from "@fortawesome/free-solid-svg-icons";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {UserApiService} from "../../services/user-api.service";
import {ToastService} from "../../services/toast.service";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {AuthService} from "../../services/auth.service";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    ReactiveFormsModule,
    TranslateModule,
    NgbTooltip,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="'auth.disable_2fa' | translate" [icon]="fasUnlock">
      <modal-body>
        <div class="p-3">
          <ng-container [formGroup]="form">
            <div class="text-center mb-3">
              <small>{{ 'auth.disable_2fa_confirm' | translate }}</small>
            </div>
            <div class="d-flex justify-content-center mb-3">
              <div class="input-group" style="max-width: 200px">
                <input formControlName="password" class="form-control text-center"
                       [type]="showPassword ? 'text' : 'password'" [placeholder]="'auth.password' | translate"
                       [class.is-invalid]="form.controls['password'].dirty && form.controls['password'].invalid"
                       (keydown)="passwordKeydown($event)">
                @if (form.controls['password'].value) {
                  <button class="btn btn-outline-secondary" [triggers]="'hover'"
                          [ngbTooltip]="('common.' + (showPassword ? 'hide' : 'show')) | translate"
                          (click)="showPassword = !showPassword" tabindex="-1">
                    <fa-icon [icon]="showPassword ? fasEyeSlash : fasEye" />
                  </button>
                }
              </div>
            </div>
          </ng-container>
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex align-items-center justify-content-between px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.dismiss()" [disabled]="disabling2fa">
            <fa-icon [icon]="fasBan" class="me-2" />
            <span>{{ 'common.cancel' | translate }}</span>
          </button>
          <button class="btn" (click)="disable2fa()" [disabled]="disabling2fa || form.invalid"
                  [class.btn-secondary]="disabling2fa" [class.btn-danger]="!disabling2fa">
            <fa-icon [icon]="disabling2fa ? fasSpinner : fasUnlock" [class.me-2]="!disabling2fa"
                     [animation]="disabling2fa ? 'spin-pulse' : undefined" />
            @if (!disabling2fa) {
              <span>{{ 'auth.disable_2fa_short' | translate }}</span>
            }
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class DisableTfaModalComponent {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  protected disabling2fa: boolean = false;

  protected readonly form: FormGroup = new FormGroup({
    password: new FormControl('', Validators.required)
  });

  protected showPassword: boolean = false;

  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasUnlock: IconDefinition = faUnlock;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasEye: IconDefinition = faEye;
  protected readonly fasEyeSlash: IconDefinition = faEyeSlash;

  constructor(private readonly userApiService: UserApiService,
              private readonly authService: AuthService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {}

  protected disable2fa() {

    if (!this.authService.user() || this.disabling2fa || this.form.invalid)
      return;

    this.disabling2fa = true;

    this.form.disable();

    this.userApiService.disable2fa(
      this.authService.user()!.username,
      this.form.controls['password'].value
    ).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: result => {

        if (!result.success) {
          this.toastService.error(result.error);
          this.disabling2fa = false;
          this.form.enable();
          return;
        }

        this.authService.updateUser({ tfaEnabled: false });

        this.modal?.close();
      },
      error: () => {
        this.toastService.error();
        this.disabling2fa = false;
        this.form.enable();
      }
    });
  }

  protected passwordKeydown(event: KeyboardEvent) {

    if (event.key != 'Enter')
      return;

    event.preventDefault();

    this.disable2fa();
  }
}
