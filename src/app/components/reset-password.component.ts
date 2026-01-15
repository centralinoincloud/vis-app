import {AfterViewInit, Component, DestroyRef, ElementRef, OnInit, ViewChild} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {ActivatedRoute, Router, RouterLink} from "@angular/router";
import {faKey, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {UserApiService} from "../services/user-api.service";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    ReactiveFormsModule,
    FontAwesomeModule,
    RouterLink
  ],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="d-flex flex-column align-items-center">
      <p class="text-center mb-3">{{ 'auth.reset_password_help' | translate }}</p>
      <div class="w-75 mb-3">
        <input #emailAddressInput formControlName="emailAddress" type="email"
               [class.is-invalid]="form.controls['emailAddress'].dirty && form.controls['emailAddress'].invalid"
               class="form-control text-center" [placeholder]="'common.email_address' | translate">
      </div>
      <div class="mb-3">
        <button type="submit" class="btn btn-warning" [disabled]="form.invalid || loading">
          <fa-icon [icon]="loading ? fasSpinner : fasKey" [class.me-2]="!loading"
                   [animation]="loading ? 'spin-pulse' : undefined" />
          @if (!loading) {
            <span>{{ 'auth.reset_password' | translate }}</span>
          }
        </button>
      </div>
      @if (error) {
        <div class="alert alert-warning text-center mb-3" role="alert">{{ error | translate }}</div>
      }
      <a [routerLink]="loading ? null : ['/auth', 'login']"
         [queryParams]="{ emailAddress: form.controls['emailAddress'].value }">
        <small>{{ 'common.back' | translate }}</small>
      </a>
    </form>
  `
})
export class ResetPasswordComponent implements OnInit, AfterViewInit {

  @ViewChild('emailAddressInput') protected readonly emailAddressInput?: ElementRef<HTMLInputElement>;

  protected loading: boolean = false;

  protected readonly form: FormGroup = new FormGroup({
    emailAddress: new FormControl('', Validators.compose([Validators.email, Validators.required]))
  });

  protected error: string | null = null;

  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasKey: IconDefinition = faKey;

  constructor(private readonly router: Router,
              private readonly activatedRoute: ActivatedRoute,
              private readonly userApiService: UserApiService,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.activatedRoute.queryParams.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: queryParams => {

        if ('emailAddress' in queryParams)
          this.form.controls['emailAddress'].setValue(queryParams['emailAddress']);
      }
    });
  }

  ngAfterViewInit() {
    this.emailAddressInput?.nativeElement.focus();
  }

  protected submit() {

    if (this.form.invalid || this.loading)
      return;

    this.error = null;
    this.loading = true;
    this.form.disable();

    this.userApiService.resetPassword(this.form.controls['emailAddress'].value.trim()).pipe(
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
            emailAddress: this.form.controls['emailAddress'].value, feedback: 'auth.password_reset_success'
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
}
