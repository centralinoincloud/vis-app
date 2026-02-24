import {Component, DestroyRef, ElementRef, OnInit, ViewChild} from '@angular/core';
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from "@angular/forms";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faKey, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {ActivatedRoute, Router, RouterLink} from "@angular/router";
import {UserApiService} from "../services/user-api.service";
import {finalize} from "rxjs";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {DomSanitizer, SafeResourceUrl} from "@angular/platform-browser";
import {ToastService} from "../services/toast.service";
import {CopyBtnComponent} from "./ui/copy-btn.component";
import {SpinnersComponent} from "./ui/spinners.component";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    FormsModule,
    ReactiveFormsModule,
    TranslateModule,
    RouterLink,
    CopyBtnComponent,
    SpinnersComponent
  ],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" class="d-flex flex-column align-items-center">
      @if (loadingSetupData) {
        <div class="d-flex justify-content-center mb-3">
          <ui-spinners />
        </div>
      } @else {
        <small class="text-center mb-3">{{ 'auth.enable_2fa_help' | translate }}</small>
        @if (image) {
          <div class="rounded overflow-hidden mb-3" style="width: 200px;">
            <img [src]="image" class="w-100" />
          </div>
        }
        @if (secret) {
          <div class="d-flex align-items-center mb-3">
            <small class="me-1">{{ secret }}</small>
            <ui-copy-btn [value]="secret" />
          </div>
        }
      }
      <div class="w-75 mb-3">
        <input #codeInput formControlName="code" type="text"
               [class.is-invalid]="form.controls['code'].dirty && form.controls['code'].invalid"
               class="form-control text-center" [placeholder]="'common.code' | translate">
      </div>
      <div class="mb-3">
        <button type="submit" class="btn btn-primary" [disabled]="form.invalid || loading || loadingSetupData">
          <fa-icon [icon]="loading ? fasSpinner : fasKey" [class.me-2]="!loading"
                   [animation]="loading ? 'spin-pulse' : undefined" />
          @if (!loading) {
            <span>{{ 'auth.enable_2fa_short' | translate }}</span>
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
export class EnableTfaComponent implements OnInit {

  @ViewChild('codeInput') protected readonly codeInput?: ElementRef<HTMLInputElement>;

  protected loading: boolean = false;

  protected loadingSetupData: boolean = true;

  protected token: string | null = null;

  protected emailAddress: string = '';

  protected secret: string | null = null;

  protected image: SafeResourceUrl | null = null;

  protected readonly form: FormGroup = new FormGroup({
    code: new FormControl('', Validators.compose([
      Validators.pattern(/^\d{6}$/), Validators.required]))
  });

  protected error: string | null = null;

  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasKey: IconDefinition = faKey;

  constructor(private readonly router: Router,
              private readonly activatedRoute: ActivatedRoute,
              private readonly userApiService: UserApiService,
              private readonly toastService: ToastService,
              private readonly domSanitizer: DomSanitizer,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.form.disable();

    this.activatedRoute.queryParams.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: queryParams => {

        if ('token' in queryParams)
          this.token = queryParams['token'];

        if ('emailAddress' in queryParams)
          this.emailAddress = queryParams['emailAddress'];

        if (!this.token) {
          this.loadingSetupData = false;
          this.form.enable();
          return;
        }

        this.userApiService.get2faSetupData(this.token).pipe(
          takeUntilDestroyed(this.destroyRef),
          finalize(() => {
            this.loadingSetupData = false;
            this.form.enable();
            this.codeInput?.nativeElement.focus();
          })
        ).subscribe({
          next: response => {
            this.secret = response.manualEntryKey;
            this.image = this.domSanitizer.bypassSecurityTrustResourceUrl(response.qrCodeSetupImageUrl);
          },
          error: () => this.toastService.error()
        });
      }
    });
  }

  protected submit() {

    if (this.form.invalid || this.loading || !this.token)
      return;

    this.error = null;
    this.loading = true;
    this.form.disable();

    this.userApiService.enable2fa(this.form.controls['code'].value.trim(), this.token).pipe(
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
            emailAddress: this.emailAddress, feedback: 'auth.2fa_enabled_success'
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
