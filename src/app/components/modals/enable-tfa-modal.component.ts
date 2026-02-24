import {Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, OnInit, ViewChild} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faBan, faLock, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {finalize} from "rxjs";
import {UserApiService} from "../../services/user-api.service";
import {DomSanitizer, SafeResourceUrl} from "@angular/platform-browser";
import {ToastService} from "../../services/toast.service";
import {CopyBtnComponent} from "../ui/copy-btn.component";
import {SpinnersComponent} from "../ui/spinners.component";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {AuthService} from "../../services/auth.service";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    ReactiveFormsModule,
    CopyBtnComponent,
    SpinnersComponent,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="'auth.enable_2fa' | translate" [icon]="fasLock">
      <modal-body>
        <div class="p-3">
          @if (loading) {
            <div class="d-flex justify-content-center">
              <ui-spinners />
            </div>
          } @else {
            <ng-container [formGroup]="form">
              <div class="text-center mb-3">
                <small>{{ 'auth.enable_2fa_help' | translate }}</small>
              </div>
              @if (image) {
                <div class="d-flex justify-content-center">
                  <div class="rounded overflow-hidden mb-3" style="width: 200px;">
                    <img [src]="image" class="w-100" />
                  </div>
                </div>
              }
              @if (secret) {
                <div class="d-flex align-items-center justify-content-center mb-3">
                  <small class="me-1">{{ secret }}</small>
                  <ui-copy-btn [value]="secret" />
                </div>
              }
              <div class="d-flex justify-content-center mb-3">
                <input formControlName="code" type="text" style="max-width: 150px" (keydown)="codeKeydown($event)"
                       [class.is-invalid]="form.controls['code'].dirty && form.controls['code'].invalid"
                       class="form-control text-center" [placeholder]="'common.code' | translate">
              </div>
            </ng-container>
          }
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex align-items-center justify-content-between px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.dismiss()" [disabled]="loading || enabling2fa">
            <fa-icon [icon]="fasBan" class="me-2" />
            <span>{{ 'common.cancel' | translate }}</span>
          </button>
          <button class="btn" (click)="enable2fa()" [disabled]="loading || enabling2fa || form.invalid"
                  [class.btn-secondary]="enabling2fa" [class.btn-primary]="!enabling2fa">
            <fa-icon [icon]="enabling2fa ? fasSpinner : fasLock" [class.me-2]="!enabling2fa"
                     [animation]="enabling2fa ? 'spin-pulse' : undefined" />
            @if (!enabling2fa) {
              <span>{{ 'auth.enable_2fa_short' | translate }}</span>
            }
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class EnableTfaModalComponent implements OnInit {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  protected loading: boolean = true;

  protected enabling2fa: boolean = false;

  protected readonly form: FormGroup = new FormGroup({
    code: new FormControl('', Validators.compose([
      Validators.pattern(new RegExp(/^\d{6}$/)), Validators.required]))
  });

  protected secret?: string;

  protected image?: SafeResourceUrl;

  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasLock: IconDefinition = faLock;
  protected readonly fasSpinner: IconDefinition = faSpinner;

  constructor(private readonly userApiService: UserApiService,
              private readonly toastService: ToastService,
              private readonly authService: AuthService,
              private readonly domSanitizer: DomSanitizer,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.form.disable();

    this.userApiService.get2faSetupData().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.loading = false;
        this.form.enable();
      })
    ).subscribe({
      next: response => {
        this.secret = response.manualEntryKey;
        this.image = this.domSanitizer.bypassSecurityTrustResourceUrl(response.qrCodeSetupImageUrl);
      },
      error: () => this.toastService.error()
    });
  }

  protected enable2fa() {

    if (this.loading || this.enabling2fa || this.form.invalid)
      return;

    this.enabling2fa = true;

    this.form.disable();

    this.userApiService.enable2fa(this.form.controls['code'].value).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: result => {

        if (!result.success) {
          this.toastService.error(result.error);
          this.enabling2fa = false;
          this.form.enable();
          return;
        }

        this.authService.updateUser({ tfaEnabled: true });

        this.modal?.close();
      },
      error: () => {
        this.toastService.error();
        this.enabling2fa = false;
        this.form.enable();
      }
    });
  }

  protected codeKeydown(event: KeyboardEvent) {

    if (event.key != 'Enter')
      return;

    event.preventDefault();

    this.enable2fa();
  }
}
