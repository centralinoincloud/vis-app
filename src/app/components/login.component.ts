import {AfterViewInit, Component, DestroyRef, ElementRef, OnInit, ViewChild} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {TranslateModule} from "@ngx-translate/core";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {faEye, faEyeSlash, faFingerprint, faRightToBracket, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {UserApiService} from "../services/user-api.service";
import {StorageService} from "../services/storage.service";
import {ActivatedRoute, Router, RouterLink} from "@angular/router";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {AuthService} from "../services/auth.service";
import {environment} from "../../main";
import {invoke} from "@tauri-apps/api/core";
import {TranslateService} from "@ngx-translate/core";
import {platform} from "@tauri-apps/plugin-os";
import {isMobile} from "../common/tauri-utils";

@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule,
    TranslateModule,
    FontAwesomeModule,
    NgbTooltip,
    RouterLink
  ],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="d-flex flex-column align-items-center">
      @if (feedback) {
        <div class="alert alert-success text-center mb-3" role="alert">{{ feedback | translate }}</div>
      }
      <div class="w-100 mb-2">
        <input #emailAddressInput formControlName="emailAddress" type="email"
               [class.is-invalid]="form.controls['emailAddress'].dirty && form.controls['emailAddress'].invalid"
               class="form-control" [placeholder]="'common.email_address' | translate">
      </div>
      <div class="input-group w-100 mb-3">
        <input formControlName="password" [type]="showPassword ? 'text' : 'password'"
               [class.is-invalid]="form.controls['password'].dirty && form.controls['password'].invalid"
               class="form-control" [placeholder]="'common.password' | translate"
               (keydown)="passwordKeydown($event)">
        @if (form.controls['password'].value) {
          <button class="btn btn-outline-secondary" (click)="showPassword = !showPassword" tabindex="-1"
                  [ngbTooltip]="('common.' + (showPassword ? 'hide' : 'show')) | translate" [disabled]="loading">
            <fa-icon [icon]="showPassword ? fasEyeSlash : fasEye" />
          </button>
        }
      </div>
      <div class="d-flex gap-2 mb-3">
        <button type="submit" class="btn btn-primary" [disabled]="form.invalid || loading || biometricLoading">
          <fa-icon [icon]="loading ? fasSpinner : fasRightToBracket" [class.me-2]="!loading"
                   [animation]="loading ? 'spin-pulse' : undefined" />
          @if (!loading) {
            <span>{{ 'auth.login' | translate }}</span>
          }
        </button>
        @if (hasBiometricCredentials) {
          <button type="button" class="btn btn-outline-primary" (click)="biometricLogin()"
                  [disabled]="loading || biometricLoading">
            <fa-icon [icon]="biometricLoading ? fasSpinner : fasFingerprint"
                     [animation]="biometricLoading ? 'spin-pulse' : undefined" />
          </button>
        }
      </div>
      @if (error) {
        <div class="alert alert-warning text-center mb-3" role="alert">{{ error | translate }}</div>
      }
      <a [routerLink]="loading ? null : ['/auth', 'resetpassword']"
         [queryParams]="{ emailAddress: form.controls['emailAddress'].value }">
        <small>{{ 'auth.forgot_password' | translate }}</small>
      </a>
    </form>
  `
})
export class LoginComponent implements OnInit, AfterViewInit {

  @ViewChild('emailAddressInput') protected readonly emailAddressInput?: ElementRef<HTMLInputElement>;

  protected loading: boolean = false;

  protected readonly form: FormGroup = new FormGroup({
    emailAddress: new FormControl('', Validators.compose([Validators.email, Validators.required])),
    password: new FormControl('', Validators.required)
  });

  protected error: string | null = null;

  protected feedback: string | null = null;

  protected showPassword: boolean = false;

  protected readonly fasRightToBracket: IconDefinition = faRightToBracket;
  protected readonly fasEye: IconDefinition = faEye;
  protected readonly fasEyeSlash: IconDefinition = faEyeSlash;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasFingerprint: IconDefinition = faFingerprint;

  // BIOMETRIC_LOGIN: Flags for biometric authentication (mobile only)
  protected hasBiometricCredentials: boolean = false;
  protected biometricLoading: boolean = false;

  constructor(private readonly router: Router,
              private readonly activatedRoute: ActivatedRoute,
              private readonly userApiService: UserApiService,
              private readonly authService: AuthService,
              private readonly storageService: StorageService,
              private readonly translateService: TranslateService,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    const lastUsername = this.authService.lastUsername();

    if (lastUsername)
      this.form.controls['emailAddress'].setValue(`${lastUsername}@${environment.domain}`);

    this.activatedRoute.queryParams.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: queryParams => {

        if ('feedback' in queryParams)
          this.feedback = queryParams['feedback'];

        if ('emailAddress' in queryParams)
          this.form.controls['emailAddress'].setValue(queryParams['emailAddress']);
      }
    });

    // BIOMETRIC_LOGIN: Check if biometric credentials are available (mobile only)
    this.checkBiometricCredentials();
  }

  /**
   * BIOMETRIC_LOGIN: Check if biometric credentials are available
   * Only runs on mobile (Android/iOS)
   * If credentials exist, automatically trigger biometric authentication
   */
  private async checkBiometricCredentials() {
    console.log('[BiometricLogin] checkBiometricCredentials called');
    console.log('[BiometricLogin] Platform:', platform());
    console.log('[BiometricLogin] isMobile:', isMobile);

    // Only check on mobile platforms
    if (!isMobile) {
      console.log('[BiometricLogin] Not mobile, skipping biometric check');
      return;
    }

    try {
      console.log('[BiometricLogin] Calling has_biometric_credentials...');
      this.hasBiometricCredentials = await invoke<boolean>('plugin:sip|has_biometric_credentials');
      console.log('[BiometricLogin] Has stored credentials:', this.hasBiometricCredentials);

      // Don't auto-trigger - just show the biometric button if credentials exist
      // User can manually tap the button to authenticate
      if (this.hasBiometricCredentials) {
        console.log('[BiometricLogin] Biometric credentials available - user can tap button to authenticate');
      }
    } catch (error) {
      console.warn('[BiometricLogin] Failed to check biometric credentials:', error);
      this.hasBiometricCredentials = false;
    }
  }

  ngAfterViewInit() {
    this.emailAddressInput?.nativeElement.focus();
  }

  /**
   * BIOMETRIC_LOGIN: Authenticate with biometrics and auto-login
   * Shows BiometricPrompt on Android, retrieves stored credentials on success
   */
  protected async biometricLogin() {
    if (this.loading || this.biometricLoading)
      return;

    this.error = null;
    this.biometricLoading = true;

    try {
      // Call native biometric authentication
      const credentials = await invoke<{ email: string; password: string }>('plugin:sip|biometric_login');

      console.log('[BiometricLogin] Authentication successful, logging in...');

      // Fill form and submit
      this.form.controls['emailAddress'].setValue(credentials.email);
      this.form.controls['password'].setValue(credentials.password);

      this.biometricLoading = false;

      // Submit the form
      await this.submit();

    } catch (error: any) {
      console.warn('[BiometricLogin] Authentication failed:', error);
      // Don't show error if user cancelled - it's a voluntary action, not an error
      // Common cancellation messages: "User cancelled", "userCancelled", "userCancel"
      const errorStr = String(error).toLowerCase();
      const isCancelled = errorStr.includes('cancel') || errorStr.includes('cancelled');
      if (!isCancelled) {
        this.error = 'auth.biometric_failed';
      }
      this.biometricLoading = false;
    }
  }

  /**
   * BIOMETRIC_LOGIN: Prompt user and save credentials for biometric login
   * Only runs on mobile (Android/iOS) after successful manual login
   * Shows a confirmation dialog asking if user wants to enable biometric access
   */
  private async promptAndSaveBiometricCredentials() {
    console.log('[BiometricLogin] promptAndSaveBiometricCredentials called');
    console.log('[BiometricLogin] isMobile:', isMobile);

    // Only prompt on mobile platforms
    if (!isMobile) {
      console.log('[BiometricLogin] Not mobile, skipping biometric prompt');
      return;
    }

    // Don't prompt if credentials already exist (user already enabled biometric)
    if (this.hasBiometricCredentials) {
      console.log('[BiometricLogin] Credentials already exist, skipping prompt');
      return;
    }

    try {
      // Ask user if they want to enable biometric login
      const promptMessage = this.translateService.instant('auth.biometric_enable_prompt');
      const userConfirmed = window.confirm(promptMessage);

      if (!userConfirmed) {
        console.log('[BiometricLogin] User declined biometric login');
        return;
      }

      const email = this.form.controls['emailAddress'].value.trim();
      const password = this.form.controls['password'].value.trim();

      console.log('[BiometricLogin] User accepted, saving credentials for:', email);
      const result = await invoke<boolean>('plugin:sip|save_biometric_credentials', { email, password });
      console.log('[BiometricLogin] Credentials saved result:', result);

      // Update flag so button appears on next login
      this.hasBiometricCredentials = true;
    } catch (error) {
      console.warn('[BiometricLogin] Failed to save credentials:', error);
      // Non-critical error, don't block login
    }
  }

  /**
   * BIOMETRIC_LOGIN: Store credentials temporarily for 2FA flow
   * Credentials are stored in sessionStorage and used after 2FA verification
   */
  private storeTempCredentials() {
    if (!isMobile) return;

    // Don't store if user already has biometric enabled
    if (this.hasBiometricCredentials) return;

    const email = this.form.controls['emailAddress'].value.trim();
    const password = this.form.controls['password'].value.trim();

    // Store temporarily for check-tfa component to use after 2FA success
    sessionStorage.setItem('biometric_temp_email', email);
    sessionStorage.setItem('biometric_temp_password', password);
    console.log('[BiometricLogin] Stored temp credentials for 2FA flow');
  }

  protected async submit() {

    if (this.form.invalid || this.loading)
      return;

    this.feedback = null;
    this.error = null;
    this.loading = true;
    this.form.disable();

    if (isMobile) {

      const deviceName = await invoke<string>('plugin:sip|get_device_name').catch((e) => {
        console.error('[Login] Failed to get device name:', e);
        return undefined;
      });

      console.log('[Login] Device name for authenticate:', deviceName);

      this.userApiService.authenticateWithDeviceName(
        this.form.controls['emailAddress'].value.trim(),
        this.form.controls['password'].value.trim(),
        await this.storageService.getClientId(),
        deviceName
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

          const extras = {
            queryParams: {
              token: result.element.token,
              emailAddress: this.form.controls['emailAddress'].value
            }
          };

          // BIOMETRIC_LOGIN: Don't save if password change required (password will be different)
          if (result.element.mustChangePassword) {
            await this.router.navigate(['/auth', 'changepassword'], extras);
            return;
          }

          // BIOMETRIC_LOGIN: For 2FA flows, store credentials temporarily
          // They will be used in check-tfa component after 2FA verification
          if (result.element.mustEnableTFA) {
            this.storeTempCredentials();
            await this.router.navigate(['/auth', 'enable2fa'], extras);
            return;
          }

          if (!result.element.tfaChecked) {
            this.storeTempCredentials();
            await this.router.navigate(['/auth', 'check2fa'], extras);
            return;
          }

          // BIOMETRIC_LOGIN: Direct login success (no 2FA) - prompt user to enable biometric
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

    } else {

      this.userApiService.authenticate(
        this.form.controls['emailAddress'].value.trim(),
        this.form.controls['password'].value.trim(),
        await this.storageService.getClientId()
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

          const extras = {
            queryParams: {
              token: result.element.token,
              emailAddress: this.form.controls['emailAddress'].value
            }
          };

          if (result.element.mustChangePassword) {
            await this.router.navigate(['/auth', 'changepassword'], extras);
            return;
          }

          if (result.element.mustEnableTFA) {
            await this.router.navigate(['/auth', 'enable2fa'], extras);
            return;
          }

          if (!result.element.tfaChecked) {
            await this.router.navigate(['/auth', 'check2fa'], extras);
            return;
          }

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

  protected async passwordKeydown(event: KeyboardEvent) {

    if (event.key != 'Enter')
      return;

    event.preventDefault();

    await this.submit();
  }
}
