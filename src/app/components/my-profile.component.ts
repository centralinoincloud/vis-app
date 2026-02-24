import {Component, DestroyRef, effect, Injector, OnDestroy, OnInit, untracked} from '@angular/core';
import {User} from "../models/user";
import {mergeMap, filter, finalize, from, fromEvent, timer, first, map} from "rxjs";
import {TranslateModule} from "@ngx-translate/core";
import {ModalService} from "../services/modal.service";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faCheck, faCircleCheck, faEye, faEyeSlash, faLock, faHashtag, faPencil, faRightFromBracket,
  faRotateRight, faSave, faShield, faSpinner, faTriangleExclamation, faUnlock, faUser, faMobile
} from "@fortawesome/free-solid-svg-icons";
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {phoneNumberValidator} from '../validators/phone-number-validator';
import {DEFAULT_USER_IMAGE, UserApiService} from "../services/user-api.service";
import {NgbModalRef, NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {ToastService} from "../services/toast.service";
import {SpinnersComponent} from "./ui/spinners.component";
import {CropImageModalComponent} from "./modals/crop-image-modal.component";
import {passwordValidator} from "../validators/password-validator";
import {EnableTfaModalComponent} from "./modals/enable-tfa-modal.component";
import {BackupCodesModalComponent} from "./modals/backup-codes-modal.component";
import {DisableTfaModalComponent} from './modals/disable-tfa-modal.component';
import {takeUntilDestroyed, toObservable} from '@angular/core/rxjs-interop';
import {AuthService} from "../services/auth.service";
import {PasswordValidationResultComponent} from "./ui/password-validation-result.component";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {MyLinesComponent} from "./my-lines.component";
import {TabSplitViewComponent} from "./ui/tab-split-view.component";
import {Tab} from "../models/tab";
import {PresenceStatus} from "../models/presence-status";
import {PresenceService} from "../services/presence.service";
import {SetPresenceStatusModal} from "./modals/set-presence-status-modal";
import {RemoteDestinationsComponent} from "./remote-destinations.component";
import {presenceColor} from "../common/presence-utils";
import {environment} from "../../main";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    FontAwesomeModule,
    ReactiveFormsModule,
    SpinnersComponent,
    NgbTooltip,
    PasswordValidationResultComponent,
    TabSplitViewComponent,
    ItemCircleComponent,
    MyLinesComponent,
    RemoteDestinationsComponent
  ],
  template: `
    <ui-tab-split-view [tabs]="tabs">
      <ng-template #tabSplitViewHeader>
        <div class="d-flex">
          <div class="d-flex align-items-center">
            <ui-item-circle [imageUrl]="userImage" [text]="user?.firstName + ' ' + user?.lastName"
                            [size]="'sm'" class="ps-3" />
          </div>
          <div class="flex-grow-1 text-truncate w-0 p-3">{{ user?.firstName + ' ' + user?.lastName }}</div>
          <div class="d-flex flex-column justify-content-center clickable border-start px-3"
               (click)="setPresenceStatus()">
            <div class="small text-muted">{{ 'common.status' | translate }}</div>
            <div class="d-flex align-items-center user-select-none gap-2">
              <div class="rounded-circle bg-{{ presenceColor(userPresenceStatus) }}"
                   style="width: .75rem; height: .75rem;"></div>
              <div>{{ ('presence.statuses.' + userPresenceStatus.toLowerCase()) | translate }}</div>
            </div>
          </div>
        </div>
      </ng-template>
      <ng-template #tabSplitViewFooter>
        <div class="clickable text-truncate p-3" (click)="logout()">
          <fa-icon [icon]="fasRightFromBracket" class="me-3" />
          <span>{{ 'auth.logout' | translate }}</span>
        </div>
      </ng-template>
      <ng-template #tabSplitViewTabContent let-item>
        @switch (item.key) {
          @case ('profile') {
            <div class="p-3">
              <div class="user-image cursor-pointer position-relative mb-3">
                @if (loadingImage) {
                  <div class="d-flex align-items-center justify-content-center
                       rounded-circle border bg-secondary-subtle h-100">
                    <ui-spinners />
                  </div>
                } @else {
                  <div class="rounded-circle overflow-hidden">
                    <img [src]="userImage" class="w-100" />
                  </div>
                  <button class="btn btn-secondary rounded-circle position-absolute" (click)="setUserImage()">
                    <fa-icon [icon]="fasPencil" />
                  </button>
                }
              </div>
              <ng-container [formGroup]="profileForm">
                <div class="d-flex align-items-center justify-content-between mb-3">
                  <div class="w-50 me-3">
                    <label class="form-label mb-1">{{ 'users.first_name' | translate }} <em>*</em></label>
                    <input formControlName="firstName" type="text" class="form-control"
                           [class.is-invalid]="profileForm.controls['firstName'].dirty && profileForm.controls['firstName'].invalid">
                  </div>
                  <div class="w-50">
                    <label class="form-label mb-1">{{ 'users.last_name' | translate }} <em>*</em></label>
                    <input formControlName="lastName" type="text" class="form-control"
                           [class.is-invalid]="profileForm.controls['lastName'].dirty && profileForm.controls['lastName'].invalid">
                  </div>
                </div>
                <div class="mb-3">
                  <label class="form-label mb-1">{{ 'users.username' | translate }}</label>
                  <div class="input-group">
                    <input [value]="user?.username" type="text" class="form-control" disabled>
                    <span class="input-group-text">&#64;{{ domain }}</span>
                  </div>
                </div>
                <div class="mb-3">
                  <label class="form-label mb-1">{{ 'common.email_address' | translate }}</label>
                  <input [value]="user?.email" type="text" class="form-control" disabled>
                </div>
                <div class="mb-3">
                  <label class="form-label mb-1">{{ 'common.mobile_number' | translate }}</label>
                  <input formControlName="mobilePhone" type="text" class="form-control">
                  <div class="form-text">{{ 'common.phone_number_requirements' | translate }}</div>
                </div>
                <button class="btn" (click)="saveProfile()"
                        [disabled]="profileForm.invalid || savingProfile || profileSaved"
                        [class.btn-primary]="!profileSaved" [class.btn-success]="profileSaved">
                  <fa-icon [icon]="savingProfile ? fasSpinner : profileSaved ? fasCheck : fasSave"
                           [class.me-2]="!savingProfile" [animation]="savingProfile ? 'spin-pulse' : undefined" />
                  @if (!savingProfile) {
                    <span>{{ 'common.' + (profileSaved ? 'saved' : 'save') | translate }}</span>
                  }
                </button>
              </ng-container>
            </div>
          }
          @case ('security') {
            <ng-container [formGroup]="passwordForm">
              <div class="p-3 border-bottom">
                <div class="d-flex align-items-center justify-content-between mb-3">
                  <span class="fw-bold">{{ 'auth.2fa' | translate }}</span>
                  <div class="rounded px-3 py-2" [class.bg-success]="user?.tfaEnabled" [class.bg-danger]="!user?.tfaEnabled">
                    <fa-icon [icon]="user?.tfaEnabled ? fasCircleCheck : fasTriangleExclamation" class="me-2" />
                    <span>{{ 'common.' + (user?.tfaEnabled ? 'enabled' : 'disabled') + '_fem' | translate }}</span>
                  </div>
                </div>
                @if (user?.tfaEnabled) {
                  <div class="d-flex align-items-center justify-content-between">
                    <button class="btn btn-danger me-3" (click)="disable2fa()" [disabled]="disabling2fa">
                      <fa-icon [icon]="disabling2fa ? fasSpinner : fasUnlock" class="me-2"
                               [animation]="disabling2fa ? 'spin-pulse' : undefined" />
                      @if (!disabling2fa) {
                        <span>{{ 'auth.disable_2fa' | translate }}</span>
                      }
                    </button>
                    <button class="btn btn-warning" (click)="regenerateBackupCodes()">
                      <fa-icon [icon]="fasRotateRight" class="me-2" />
                      <span>{{ 'auth.regenerate_backup_codes' | translate }}</span>
                    </button>
                  </div>
                } @else {
                  <button class="btn btn-primary" (click)="enable2fa()">
                    <fa-icon [icon]="fasLock" class="me-2" />
                    <span>{{ 'auth.enable_2fa' | translate }}</span>
                  </button>
                }
              </div>
              <div class="p-3">
                <div class="fw-bold mb-3">{{ 'auth.change_password' | translate }}</div>
                <div class="mb-3">
                  <label class="form-label mb-1">{{ 'auth.current_password' | translate }} <em>*</em></label>
                  <div class="input-group">
                    <input formControlName="current" class="form-control" [type]="showCurrentPassword ? 'text' : 'password'"
                           [class.is-invalid]="passwordForm.controls['current'].dirty && passwordForm.controls['current'].invalid">
                    @if (passwordForm.controls['current'].value) {
                      <button class="btn btn-outline-secondary" tabindex="-1" [triggers]="'hover'"
                              [ngbTooltip]="('common.' + (showCurrentPassword ? 'hide' : 'show')) | translate"
                              [disabled]="changingPassword" (click)="showCurrentPassword = !showCurrentPassword">
                        <fa-icon [icon]="showCurrentPassword ? fasEyeSlash : fasEye" />
                      </button>
                    }
                  </div>
                </div>
                <div class="d-flex align-items-center justify-content-between mb-2">
                  <div class="w-50 me-3">
                    <label class="form-label mb-1">{{ 'auth.new_password' | translate }} <em>*</em></label>
                    <div class="input-group">
                      <input formControlName="password" class="form-control" [type]="showPassword ? 'text' : 'password'"
                             [class.is-invalid]="passwordForm.controls['password'].dirty && passwordForm.controls['password'].invalid">
                      @if (passwordForm.controls['password'].value) {
                        <button class="btn btn-outline-secondary" tabindex="-1" [triggers]="'hover'"
                                [ngbTooltip]="('common.' + (showPassword ? 'hide' : 'show')) | translate"
                                [disabled]="changingPassword" (click)="showPassword = !showPassword">
                          <fa-icon [icon]="showPassword ? fasEyeSlash : fasEye" />
                        </button>
                      }
                    </div>
                  </div>
                  <div class="w-50">
                    <label class="form-label mb-1">{{ 'auth.new_password_confirm' | translate }} <em>*</em></label>
                    <div class="input-group">
                      <input formControlName="confirm" class="form-control" [type]="showPasswordConfirm ? 'text' : 'password'"
                             [class.is-invalid]="passwordForm.controls['confirm'].dirty && (passwordForm.controls['confirm'].invalid
                    || passwordForm.controls['password'].value != passwordForm.controls['confirm'].value)">
                      @if (passwordForm.controls['confirm'].value) {
                        <button class="btn btn-outline-secondary" tabindex="-1" [triggers]="'hover'"
                                [ngbTooltip]="('common.' + (showPasswordConfirm ? 'hide' : 'show')) | translate"
                                [disabled]="changingPassword" (click)="showPasswordConfirm = !showPasswordConfirm">
                          <fa-icon [icon]="showPasswordConfirm ? fasEyeSlash : fasEye" />
                        </button>
                      }
                    </div>
                  </div>
                </div>
                @if (passwordForm.controls['password'].dirty && passwordForm.controls['confirm'].dirty
                && passwordForm.controls['password'].value != passwordForm.controls['confirm'].value) {
                  <div class="mb-1">
                    <small class="text-danger">{{ 'auth.password_mismatch' | translate }}</small>
                  </div>
                }
                <div class="mb-3">
                  <small class="text-muted">{{ 'auth.password_requirements' | translate }}</small>
                  @if (passwordForm.controls['password'].dirty) {
                    <div class="mt-1">
                      <ui-password-validation-result [value]="passwordForm.controls['password'].value" />
                    </div>
                  }
                </div>
                <button class="btn" (click)="changePassword()"
                        [disabled]="passwordForm.invalid || changingPassword || passwordChanged"
                        [class.btn-primary]="!passwordChanged" [class.btn-success]="passwordChanged">
                  <fa-icon [icon]="changingPassword ? fasSpinner : passwordChanged ? fasCheck : fasSave"
                           [class.me-2]="!changingPassword"
                           [animation]="changingPassword ? 'spin-pulse' : undefined" />
                  @if (!changingPassword) {
                    <span>{{ 'auth.' + (passwordChanged ? 'password_changed' : 'change_password') | translate }}</span>
                  }
                </button>
              </div>
            </ng-container>
          }
          @case ('lines') {
            <app-my-lines />
          }
          @case ('remote_destinations') {
            <app-remote-destinations />
          }
        }
      </ng-template>
    </ui-tab-split-view>
  `
})
export class MyProfileComponent implements OnInit, OnDestroy {

  protected readonly tabs: Tab[] = [
    { key: 'profile', label: 'users.profile', icon: faUser },
    { key: 'security', label: 'users.security', icon: faShield },
    { key: 'lines', label: 'lines.my_lines', icon: faHashtag },
    { key: 'remote_destinations', label: 'remote_destinations.remote_destinations', icon: faMobile }
  ];

  protected loadingImage: boolean = false;

  protected savingProfile: boolean = false;

  protected profileSaved: boolean = false;

  protected changingPassword: boolean = false;

  protected passwordChanged: boolean = false;

  protected disabling2fa: boolean = false;

  protected user: User | null = null;

  protected userImage: string = DEFAULT_USER_IMAGE;

  protected userPresenceStatus: PresenceStatus = PresenceStatus.Unknown;

  protected readonly profileForm: FormGroup = new FormGroup({
    firstName: new FormControl('', Validators.required),
    lastName: new FormControl('', Validators.required),
    mobilePhone: new FormControl('', phoneNumberValidator)
  });

  protected readonly passwordForm: FormGroup = new FormGroup({
    current: new FormControl('', Validators.required),
    password: new FormControl('', Validators.compose([
      Validators.maxLength(15), passwordValidator, Validators.required])),
    confirm: new FormControl('', Validators.compose([
      Validators.maxLength(15), passwordValidator, Validators.required]))
  });

  protected showCurrentPassword: boolean = false;

  protected showPassword: boolean = false;

  protected showPasswordConfirm: boolean = false;

  protected readonly domain: string = environment.domain;

  protected readonly presenceStatus = PresenceStatus;

  protected readonly presenceColor = presenceColor;

  protected readonly fasRightFromBracket: IconDefinition = faRightFromBracket;
  protected readonly fasSave: IconDefinition = faSave;
  protected readonly fasPencil: IconDefinition = faPencil;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasCheck: IconDefinition = faCheck;
  protected readonly fasEye: IconDefinition = faEye;
  protected readonly fasEyeSlash: IconDefinition = faEyeSlash;
  protected readonly fasCircleCheck: IconDefinition = faCircleCheck;
  protected readonly fasTriangleExclamation: IconDefinition = faTriangleExclamation;
  protected readonly fasLock: IconDefinition = faLock;
  protected readonly fasUnlock: IconDefinition = faUnlock;
  protected readonly fasRotateRight: IconDefinition = faRotateRight;

  constructor(private readonly userApiService: UserApiService,
              private readonly authService: AuthService,
              private readonly presenceService: PresenceService,
              private readonly modalService: ModalService,
              private readonly toastService: ToastService,
              private readonly injector: Injector,
              private readonly destroyRef: DestroyRef) {

    effect(() => {

      const presenceInfoList = this.presenceService.presenceInfo();

      untracked(() => {

        const presenceInfo = presenceInfoList.find(presenceInfo =>
          presenceInfo.username == this.authService.user()?.username);

        this.userPresenceStatus = presenceInfo
          ? this.presenceService.getComputedPresenceStatus(presenceInfo) : PresenceStatus.Unknown;
      })
    });
  }

  ngOnInit() {

    toObservable(this.authService.user, { injector: this.injector }).pipe(
      first(user => !!user)
    ).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: user => {

        this.user = user;

        this.profileForm.controls['firstName'].setValue(this.user?.firstName ?? '');
        this.profileForm.controls['lastName'].setValue(this.user?.lastName ?? '');
        this.profileForm.controls['mobilePhone'].setValue(this.user?.mobilePhone ?? '');

        if (!this.user?.image) {
          this.userImage = DEFAULT_USER_IMAGE;
          return;
        }

        this.loadingImage = true;

        this.userApiService.getUserImage(this.user.id).pipe(
          takeUntilDestroyed(this.destroyRef),
          finalize(() => this.loadingImage = false)
        ).subscribe({
          next: image => this.userImage = URL.createObjectURL(this.getFileFromBlob(image))
        });
      }
    });
  }

  ngOnDestroy() {

    if (this.userImage != DEFAULT_USER_IMAGE)
      URL.revokeObjectURL(this.userImage);
  }

  protected readonly setPresenceStatus: () => NgbModalRef =
    () => this.modalService.custom(SetPresenceStatusModal);

  protected setUserImage() {

    if (!this.user)
      return;

    const input: HTMLInputElement = document.createElement('input');

    input.type = 'file';

    fromEvent(input, 'change').pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (event: any) => {

        try {

          const modal: NgbModalRef = this.modalService.custom(CropImageModalComponent);

          modal.componentInstance.file = event.target.files[0];

          this.loadingImage = true;

          from(modal.result).pipe(
            takeUntilDestroyed(this.destroyRef),
            finalize(() => this.loadingImage = false),
            filter(result => result instanceof Blob),
            mergeMap(blob => from(this.resizeBlob(blob, 300)).pipe(
              filter(resized => !!resized),
              mergeMap(resized =>
                this.userApiService.setUserImage(this.user!.id, this.getFileFromBlob(resized!)).pipe(
                  map(() => resized)
                )
              )
            ))
          ).subscribe({
            next: resized => this.userImage = URL.createObjectURL(resized!),
            error: () => this.toastService.error()
          });

        } catch (error) {
          this.toastService.error()
        }
      }
    });

    input.click();
  }

  protected saveProfile() {

    if (!this.user || this.savingProfile || this.profileForm.invalid)
      return;

    this.savingProfile = true;

    this.profileForm.disable();

    const patch: Partial<User> = {
      firstName: this.profileForm.controls['firstName'].value,
      lastName: this.profileForm.controls['lastName'].value,
      mobilePhone: this.profileForm.controls['mobilePhone'].value
    };

    this.userApiService.updateUser({...this.user, ...patch}).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.savingProfile = false;
        this.profileForm.enable();
      })
    ).subscribe({
      next: () => {

        this.profileSaved = true;

        timer(1000).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: () => this.profileSaved = false
        });

        this.authService.updateUser(patch, this.userImage);
      },
      error: () => this.toastService.error()
    });
  }

  protected changePassword() {

    if (this.changingPassword || this.passwordForm.invalid)
      return;

    this.changingPassword = true;

    this.passwordForm.disable();

    this.userApiService.changePassword(
      this.passwordForm.controls['current'].value,
      this.passwordForm.controls['password'].value
    ).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.changingPassword = false;
        this.passwordForm.enable();
      })
    ).subscribe({
      next: result => {

        if (!result.success) {
          this.toastService.error(result.error);
          return;
        }

        this.passwordChanged = true;

        timer(1000).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: () => this.passwordChanged = false
        });
      },
      error: () => this.toastService.error()
    });
  }

  protected enable2fa() {

    const modal = this.modalService.custom(EnableTfaModalComponent);

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {

        if (this.user)
          this.user.tfaEnabled = this.authService.user()?.tfaEnabled ?? false;

        this.modalService.custom(BackupCodesModalComponent);
      }
    });
  };

  protected disable2fa = () => {

    const modal = this.modalService.custom(DisableTfaModalComponent);

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {

        if (this.user)
          this.user.tfaEnabled = this.authService.user()?.tfaEnabled ?? false;
      }
    });
  };

  protected readonly regenerateBackupCodes = () => this.modalService.confirm(
    'auth.regenerate_backup_codes',
    'auth.regenerate_backup_codes_confirm',
    { accept: () => this.modalService.custom(BackupCodesModalComponent) }
  );

  protected readonly logout = () => this.modalService.confirm('auth.logout', 'auth.logout_confirm',
    { accept: () => this.authService.logout(true) });

  protected readonly getFileFromBlob = (blob: Blob): File =>
    new File([blob], Math.floor(Math.random() * (1000 - 1) + 1).toString(), { type: blob.type });

  protected readonly resizeBlob = (blob: Blob, width: number, height?: number): Promise<Blob | null> =>
    new Promise<Blob | null>((resolve, reject) => {

      const canvas = document.createElement('canvas');

      canvas.width = width;
      canvas.height = height ?? width;

      const context = canvas.getContext('2d');

      if (!context) {
        reject();
        return;
      }

      const image = new Image();

      image.onload = () => {
        context.drawImage(image, 0, 0, width, height ?? width);
        canvas.toBlob(resized => resolve(resized));
        URL.revokeObjectURL(image.src);
      }

      image.src = URL.createObjectURL(blob);
    });
}
