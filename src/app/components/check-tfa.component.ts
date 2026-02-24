import {AfterViewInit, Component, DestroyRef, ElementRef, OnInit, ViewChild} from '@angular/core';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import {TranslateModule, TranslateService} from "@ngx-translate/core";
import {faRightToBracket, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {ActivatedRoute, Router, RouterLink} from "@angular/router";
import {UserApiService} from "../services/user-api.service";
import {StorageService} from "../services/storage.service";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {AuthService} from "../services/auth.service";
import {CheckTfaMode} from "../models/check-tfa-mode";
import {invoke} from "@tauri-apps/api/core";
import {isMobile} from "../common/tauri-utils";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    FormsModule,
    ReactiveFormsModule,
    TranslateModule,
    RouterLink
  ],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="d-flex flex-column align-items-center">
      <small
        class="text-center mb-3">{{ ('auth.' + (mode == 'otp' ? 'check_2fa_otp_help' : 'check_2fa_backup_code_help')) | translate }}</small>
      <div class="w-75 mb-3">
        <input #codeInput formControlName="code" type="text" inputmode="numeric"
               [class.is-invalid]="form.controls['code'].dirty && form.controls['code'].invalid"
               class="form-control text-center" [placeholder]="'common.code' | translate">
      </div>
      <div class="form-check mb-3">
        <input formControlName="remember" class="form-check-input" type="checkbox" id="rememberMe">
        <label class="form-check-label" for="rememberMe">{{ 'auth.remember_me' | translate }}</label>
      </div>
      <div class="mb-3">
        <button type="submit" class="btn btn-primary" [disabled]="form.invalid || loading">
          <fa-icon [icon]="loading ? fasSpinner : fasRightToBracket" [class.me-2]="!loading"
                   [animation]="loading ? 'spin-pulse' : undefined" />
          @if (!loading) {
            <span>{{ 'auth.login' | translate }}</span>
          }
        </button>
      </div>
      @if (error) {
        <div class="alert alert-warning text-center mb-3" role="alert">{{ error | translate }}</div>
      }
      @if (!loading) {
        <a (click)="toggleMode()" class="cursor-pointer mb-3">
          <small>{{ ('auth.' + (mode == 'otp' ? 'use_backup_code' : 'use_otp')) | translate }}</small>
        </a>
      }
      <a [routerLink]="loading ? null : ['/auth', 'login']" [queryParams]="{ emailAddress: emailAddress }">
        <small>{{ 'common.back' | translate }}</small>
      </a>
    </form>
  `
})
export class CheckTfaComponent implements OnInit, AfterViewInit {

  @ViewChild('codeInput') protected readonly codeInput?: ElementRef<HTMLInputElement>;

  protected loading: boolean = false;

  protected mode: CheckTfaMode = 'otp';

  protected token: string | null = null;

  protected emailAddress: string = '';

  protected readonly form: FormGroup = new FormGroup({
    code: new FormControl('', Validators.compose([
      Validators.pattern(/^\d{6}$/), Validators.required])),
    remember: new FormControl(false)
  });

  protected error: string | null = null;

  protected readonly fasRightToBracket: IconDefinition = faRightToBracket;
  protected readonly fasSpinner: IconDefinition = faSpinner;

  constructor(private readonly router: Router,
              private readonly activatedRoute: ActivatedRoute,
              private readonly userApiService: UserApiService,
              private readonly authService: AuthService,
              private readonly storageService: StorageService,
              private readonly translateService: TranslateService,
              private readonly destroyRef: DestroyRef) {}

  /**
   * BIOMETRIC_LOGIN: Prompt user to enable biometric login after 2FA verification
   * Retrieves temp credentials from sessionStorage (stored by login.component)
   */
  private async promptAndSaveBiometricCredentials() {
    // Only on mobile platforms
    if (!isMobile) return;

    // Get temp credentials stored by login.component
    const email = sessionStorage.getItem('biometric_temp_email');
    const password = sessionStorage.getItem('biometric_temp_password');

    // Clear temp credentials regardless of outcome
    sessionStorage.removeItem('biometric_temp_email');
    sessionStorage.removeItem('biometric_temp_password');

    if (!email || !password) {
      console.log('[BiometricLogin] No temp credentials found, skipping prompt');
      return;
    }

    try {
      // Check if user already has biometric credentials
      const hasCredentials = await invoke<boolean>('plugin:sip|has_biometric_credentials');
      if (hasCredentials) {
        console.log('[BiometricLogin] Credentials already exist, skipping prompt');
        return;
      }

      // Ask user if they want to enable biometric login
      const promptMessage = this.translateService.instant('auth.biometric_enable_prompt');
      const userConfirmed = window.confirm(promptMessage);

      if (!userConfirmed) {
        console.log('[BiometricLogin] User declined biometric login');
        return;
      }

      console.log('[BiometricLogin] User accepted, saving credentials after 2FA');
      await invoke<boolean>('plugin:sip|save_biometric_credentials', { email, password });
      console.log('[BiometricLogin] Credentials saved successfully');
    } catch (error) {
      console.warn('[BiometricLogin] Failed to save credentials:', error);
    }
  }

  ngOnInit() {

    this.activatedRoute.queryParams.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: queryParams => {

        if ('token' in queryParams)
          this.token = queryParams['token'];

        if ('emailAddress' in queryParams)
          this.emailAddress = queryParams['emailAddress'];
      }
    });
  }

  ngAfterViewInit() {
    this.codeInput?.nativeElement.focus();
  }

  protected toggleMode() {

    if (this.loading)
      return;

    this.mode = this.mode == 'otp' ? 'backup' : 'otp';
  }

  protected async submit() {

    if (this.form.invalid || this.loading || !this.token)
      return;

    this.error = null;
    this.loading = true;
    this.form.disable();

    const clientId = await this.storageService.getClientId();

    (this.mode == 'otp' ? this.userApiService.checkOtp(this.token!, this.form.controls['code'].value,
          clientId, this.form.controls['remember'].value)
        : this.userApiService.checkBackupCode(this.token!, this.form.controls['code'].value,
          clientId, this.form.controls['remember'].value)
    ).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async result => {

        if (!result.element) {
          this.error = result.error ?? 'common.whoops';
          this.loading = false;
          this.form.enable();
          return;
        }

        // BIOMETRIC_LOGIN: Prompt user to enable biometric after 2FA success
        await this.promptAndSaveBiometricCredentials();

        await this.authService.login(result.element.token, result.element.refreshToken, result.element.id);

        await this.router.navigate(['/']);
      },
      error: () => {
        this.error = 'common.whoops';
        this.loading = false;
        this.form.enable();
      }
    });
  }
}
