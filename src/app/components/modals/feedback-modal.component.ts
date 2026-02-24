import {Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef} from '@angular/core';
import {UtilityApiService} from "../../services/utility-api.service";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faBan, faFaceSmileWink, faPaperPlane, faSpinner, faStar, faTimes} from '@fortawesome/free-solid-svg-icons';
import {faStar as farStar} from '@fortawesome/free-regular-svg-icons';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {Router} from "@angular/router";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {finalize} from "rxjs";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FaIconComponent,
    ReactiveFormsModule,
    TranslateModule,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="'feedback.feedback' | translate" [icon]="farStar">
      <modal-body>
        <div class="p-3">
          @if (success) {
            <div class="text-center my-3">
              <fa-icon [icon]="fasFaceSmileWink" [size]="'2xl'" />
            </div>
            <div class="text-center fs-4">{{ 'feedback.thanks' | translate }}</div>
          } @else {
            <form [formGroup]="form" (submit)="$event.preventDefault()">
              <div class="mb-3">
                <label class="form-label">{{ 'feedback.subject' | translate }} <em>*</em></label>
                <input formControlName="subject" class="form-control"
                       [class.is-invalid]="form.controls['subject'].dirty && form.controls['subject'].invalid" />
                @if (form.controls['subject'].value == '' && form.controls['subject'].dirty) {
                  <div class="invalid-feedback">{{ 'common.field_required' | translate }}</div>
                }
              </div>
              <div class="mb-3">
                <label class="form-label">{{ 'feedback.message' | translate }} <em>*</em></label>
                <textarea formControlName="message" class="form-control" rows="5"
                          [class.is-invalid]="form.controls['message'].dirty && form.controls['message'].invalid"></textarea>
                @if (form.controls['message'].value == '' && form.controls['message'].dirty) {
                  <div class="invalid-feedback">{{ 'common.field_required' | translate }}</div>
                }
              </div>
              <div class="mb-3">
                <label class="form-label">{{ 'feedback.rating' | translate }} <em>*</em></label>
                <div class="d-flex">
                  @for (n of [0, 1, 2, 3, 4]; track n) {
                    <div [class.cursor-pointer]="!form.controls['rating'].disabled"
                         (click)="form.controls['rating'].disabled ? $event.preventDefault() : form.controls['rating'].setValue(n + 1)"
                         (mouseenter)="form.controls['rating'].disabled ? $event.preventDefault() : hoveredRating = n + 1"
                         (mouseleave)="form.controls['rating'].disabled ? $event.preventDefault() : hoveredRating = form.controls['rating'].value">
                      <fa-icon [icon]="hoveredRating >= (n + 1) ? fasStar : farStar" size="xl"
                               [class.text-muted]="form.controls['rating'].disabled" />
                    </div>
                  }
                </div>
              </div>
            </form>
            @if (error) {
              <div class="alert alert-danger m-0" role="alert">{{ error | translate }}</div>
            }
          }
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex px-3 py-2" [class.justify-content-between]="!success" [class.justify-content-end]="success">
          @if (!success) {
            <button class="btn btn-secondary" (click)="modal.dismiss()" [disabled]="loading">
              <fa-icon [icon]="fasBan" class="me-2" />
              <span>{{ 'common.cancel' | translate }}</span>
            </button>
            <button class="btn btn-primary" (click)="submit()" [disabled]="loading || form.invalid">
              <fa-icon [icon]="loading ? fasSpinner : fasPaperPlane" [class.me-2]="!loading"
                       [animation]="loading ? 'spin-pulse' : undefined" />
              @if (!loading) {
                <span>{{ 'feedback.submit' | translate }}</span>
              }
            </button>
          } @else {
            <button class="btn btn-primary" (click)="modal.dismiss()" [disabled]="loading">
              <fa-icon [icon]="fasTimes" class="me-2" />
              <span>{{ 'common.close' | translate }}</span>
            </button>
          }
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class FeedbackModalComponent {

  protected loading: boolean = false;

  protected success: boolean = false;

  protected readonly form: FormGroup = new FormGroup({
    subject: new FormControl('', Validators.compose([Validators.required, Validators.maxLength(100)])),
    message: new FormControl('', Validators.compose([Validators.required, Validators.maxLength(500)])),
    rating: new FormControl(3, Validators.compose([Validators.required, Validators.min(1), Validators.max(5)]))
  });

  protected error?: string;

  protected hoveredRating: number = 3;

  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasPaperPlane: IconDefinition = faPaperPlane;
  protected readonly fasFaceSmileWink: IconDefinition = faFaceSmileWink;
  protected readonly fasStar: IconDefinition = faStar;
  protected readonly farStar: IconDefinition = farStar;

  constructor(private readonly router: Router,
              private readonly utilityApiService: UtilityApiService,
              private readonly destroyRef: DestroyRef) {}

  protected submit() {

    if (this.loading || this.form.invalid)
      return;

    this.loading = true;
    this.error = undefined;

    this.form.disable();

    this.utilityApiService.sendFeedback(
      this.form.controls['subject'].value,
      `vis-app<br>${this.router.url}<br>${this.form.controls['message'].value}`,
      this.form.controls['rating'].value
    ).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading = false)
    ).subscribe({
      next: result => {

        if (!result.success) {
          this.error = result.error ?? 'common.whoops';
          this.form.enable();
          return;
        }

        this.success = true;
      },
      error: () => {
        this.error = 'common.whoops';
        this.form.enable();
      }
    });
  }
}
