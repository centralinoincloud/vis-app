import {AfterViewInit, Component, DestroyRef, ElementRef, OnInit, ViewChild} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {TranslateModule} from "@ngx-translate/core";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {faEye, faEyeSlash, faRightToBracket, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {UserApiService} from "../services/user-api.service";
import {StorageService} from "../services/storage.service";
import {ActivatedRoute, Router, RouterLink} from "@angular/router";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {AuthService} from "../services/auth.service";
import {environment} from "../../main";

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

  constructor(private readonly router: Router,
              private readonly activatedRoute: ActivatedRoute,
              private readonly userApiService: UserApiService,
              private readonly authService: AuthService,
              private readonly storageService: StorageService,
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
  }

  ngAfterViewInit() {
    this.emailAddressInput?.nativeElement.focus();
  }

  protected async submit() {

    if (this.form.invalid || this.loading)
      return;

    this.feedback = null;
    this.error = null;
    this.loading = true;
    this.form.disable();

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

  protected async passwordKeydown(event: KeyboardEvent) {

    if (event.key != 'Enter')
      return;

    event.preventDefault();

    await this.submit();
  }
}
