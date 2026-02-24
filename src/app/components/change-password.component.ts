import {AfterViewInit, Component, DestroyRef, ElementRef, OnInit, ViewChild} from '@angular/core';
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faEye, faEyeSlash, faKey, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {ActivatedRoute, Router, RouterLink} from "@angular/router";
import {UserApiService} from "../services/user-api.service";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {passwordValidator} from "../validators/password-validator";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {PasswordValidationResultComponent} from "./ui/password-validation-result.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    FormsModule,
    ReactiveFormsModule,
    TranslateModule,
    NgbTooltip,
    RouterLink,
    PasswordValidationResultComponent
  ],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="d-flex flex-column align-items-center">
      <div class="input-group w-100 mb-2">
        <input #passwordInput formControlName="password" [type]="showPassword ? 'text' : 'password'"
               [class.is-invalid]="form.controls['password'].dirty && form.controls['password'].invalid"
               class="form-control" [placeholder]="'auth.new_password' | translate"
               (keydown)="passwordKeydown($event)">
        @if (form.controls['password'].value) {
          <button class="btn btn-outline-secondary" (click)="showPassword = !showPassword" tabindex="-1"
                  [ngbTooltip]="('common.' + (showPassword ? 'hide' : 'show')) | translate"
                  [triggers]="'hover'" [disabled]="loading">
            <fa-icon [icon]="showPassword ? fasEyeSlash : fasEye" />
          </button>
        }
      </div>
      <div class="input-group w-100 mb-2">
        <input formControlName="passwordConfirm" [type]="showPasswordConfirm ? 'text' : 'password'"
               [class.is-invalid]="form.controls['passwordConfirm'].dirty && (form.controls['passwordConfirm'].invalid
               || form.controls['password'].value != form.controls['passwordConfirm'].value)"
               class="form-control" [placeholder]="'auth.new_password_confirm' | translate"
               (keydown)="passwordKeydown($event)">
        @if (form.controls['passwordConfirm'].value) {
          <button class="btn btn-outline-secondary" [triggers]="'hover'" [disabled]="loading"
                  [ngbTooltip]="('common.' + (showPasswordConfirm ? 'hide' : 'show')) | translate"
                  (click)="showPasswordConfirm = !showPasswordConfirm" tabindex="-1">
            <fa-icon [icon]="showPasswordConfirm ? fasEyeSlash : fasEye" />
          </button>
        }
      </div>
      @if (form.controls['password'].dirty && form.controls['passwordConfirm'].dirty
      && form.controls['password'].value != form.controls['passwordConfirm'].value) {
        <small class="text-danger text-center mb-1">{{ 'auth.password_mismatch' | translate }}</small>
      }
      <div class="mb-3">
        <small class="text-muted">{{ 'auth.password_requirements' | translate }}</small>
        @if (form.controls['password'].dirty) {
          <div class="mt-1">
            <ui-password-validation-result [value]="form.controls['password'].value" />
          </div>
        }
      </div>
      <div class="mb-3">
        <button type="submit" class="btn btn-primary" [disabled]="form.invalid || loading || !token
                || form.controls['password'].value != form.controls['passwordConfirm'].value">
          <fa-icon [icon]="loading ? fasSpinner : fasKey" [class.me-2]="!loading"
                   [animation]="loading ? 'spin-pulse' : undefined" />
          @if (!loading) {
            <span>{{ 'auth.change_password' | translate }}</span>
          }
        </button>
      </div>
      @if (error) {
        <div class="alert alert-warning text-center mb-3" role="alert">{{ error | translate }}</div>
      }
      <a [routerLink]="loading ? null : ['/auth', 'login']" [queryParams]="{ emailAddress: emailAddress }">
        <small>{{ 'common.back' | translate }}</small>
      </a>
    </form>
  `
})
export class ChangePasswordComponent implements OnInit, AfterViewInit {

  @ViewChild('passwordInput') protected readonly passwordInput?: ElementRef<HTMLInputElement>;

  protected loading: boolean = false;

  protected token: string | null = null;

  protected emailAddress: string = '';

  protected readonly form: FormGroup = new FormGroup({
    password: new FormControl('', Validators.compose([
      Validators.maxLength(15), passwordValidator, Validators.required])),
    passwordConfirm: new FormControl('', Validators.compose([
      Validators.maxLength(15), passwordValidator, Validators.required]))
  });

  protected error: string | null = null;

  protected showPassword: boolean = false;

  protected showPasswordConfirm: boolean = false;

  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasKey: IconDefinition = faKey;
  protected readonly fasEye: IconDefinition = faEye;
  protected readonly fasEyeSlash: IconDefinition = faEyeSlash;

  constructor(private readonly router: Router,
              private readonly activatedRoute: ActivatedRoute,
              private readonly userApiService: UserApiService,
              private readonly destroyRef: DestroyRef) {}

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
    this.passwordInput?.nativeElement.focus();
  }

  protected submit() {

    if (this.form.invalid || this.loading || !this.token
      || this.form.controls['password'].value != this.form.controls['passwordConfirm'].value)
      return;

    this.error = null;
    this.loading = true;
    this.form.disable();

    this.userApiService.changePasswordForgotten(this.token, this.form.controls['password'].value.trim()).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async result => {

        if (!result.success) {
          this.error = result.error ?? 'common.whoops';
          this.loading = false;
          this.form.enable();
          return;
        }

        await this.router.navigate(['/auth', 'login'], {
          queryParams: {
            emailAddress: this.emailAddress, feedback: 'auth.password_changed_success'
          }
        });
      },
      error: () => {
        this.error = 'common.whoops';
        this.loading = false;
        this.form.enable();
      }
    });
  }

  protected passwordKeydown(event: KeyboardEvent) {

    if (event.key != 'Enter')
      return;

    event.preventDefault();

    this.submit();
  }
}
