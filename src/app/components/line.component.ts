import {Component, DestroyRef, effect, input, InputSignal, OnInit} from "@angular/core";
import {Line} from "../models/line";
import {LineApiService} from "../services/line-api.service";
import {ToastService} from "../services/toast.service";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from "@angular/forms";
import {KeyLabel} from "../models/key-label";
import {ForwardMode} from "../models/forward-mode";
import {Department} from "../models/department";
import {DepartmentApiService} from "../services/department-api.service";
import {finalize} from "rxjs/operators";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faCheck, faSave, faSpinner} from "@fortawesome/free-solid-svg-icons";
import {phoneNumberValidator} from "../validators/phone-number-validator";
import {NgOptionComponent, NgSelectComponent} from "@ng-select/ng-select";
import {TranslatePipe} from "@ngx-translate/core";
import {PhoneService} from "../services/phone.service";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";

@Component({
  selector: 'app-line',
  standalone: true,
  imports: [
    NgOptionComponent,
    NgSelectComponent,
    ReactiveFormsModule,
    TranslatePipe,
    FaIconComponent
  ],
  template: `
    <ng-container [formGroup]="form">
      <div class="border-bottom p-3">
        <div style="max-width: 500px;">
          <div class="mb-3">
            <label class="form-label mb-1">{{ 'common.name' | translate }} <em>*</em></label>
            <input formControlName="name" type="text" maxlength="100" class="form-control"
                   [class.is-invalid]="form.controls['name'].dirty && form.controls['name'].invalid" />
            @if (form.controls['name'].dirty && form.controls['name'].invalid) {
              <div class="invalid-feedback">{{ 'common.field_required' | translate }}</div>
            }
          </div>
          <label class="form-label mb-1">{{ 'lines.no_answer_timeout_seconds' | translate }}</label>
          <input formControlName="noAnswerTimeout" type="number" min="1" max="299"
                 class="form-control"
                 [class.is-invalid]="form.controls['noAnswerTimeout'].dirty && form.controls['noAnswerTimeout'].invalid" />
          @if (form.controls['noAnswerTimeout'].dirty && form.controls['noAnswerTimeout'].invalid) {
            <div class="invalid-feedback">{{ 'common.invalid_value' | translate }}</div>
          }
        </div>
      </div>
      <div class="p-3" style="max-width: 500px;">
        <div class="fs-6 fw-bold">{{ "lines.forwards" | translate }}</div>
        @for (forward of forwards; track forward.key) {
          <div class="form-check form-switch mt-3">
            <label class="form-check-label" [for]="'forward' + forward.key">
              {{ 'lines.forward_' + forward.label | translate }}</label>
            <input [formControlName]="'forward' + forward.key" class="form-check-input" type="checkbox"
                   role="switch" [id]="'forward' + forward.key" (change)="forwardToggled(forward.key)">
          </div>
          @if (form.controls['forward' + forward.key].value) {
            <div class="d-flex align-items-center mt-2">
              <select [formControlName]="'forward' + forward.key + 'Mode'" (change)="forwardModeChanged(forward.key)"
                       class="form-select me-2" style="width: 140px;">
                <option selected disabled>{{ 'lines.forward_to' | translate }}</option>
                <option [value]="forwardMode.Number">{{ 'common.number' | translate }}</option>
                <option [value]="forwardMode.Line">{{ 'lines.line' | translate }}</option>
                <option [value]="forwardMode.Department">{{ 'departments.department' | translate }}</option>
                <option [value]="forwardMode.VoiceMail" [disabled]="!line?.voiceMailId">
                  {{ 'voicemail.voicemail' | translate }}</option>
              </select>
              @switch (form.controls['forward' + forward.key + 'Mode'].value) {
                @case (forwardMode.Number) {
                  <input [formControlName]="'forward' + forward.key + 'Number'" style="width: 200px;"
                         [placeholder]="'common.number' | translate" class="form-control"
                         [class.is-invalid]="form.controls['forward' + forward.key + 'Number'].dirty
                              && form.controls['forward' + forward.key + 'Number'].invalid"
                         (input)="forwardValueChanged()" />
                }
                @case (forwardMode.Line) {
                  <ng-select [formControlName]="'forward' + forward.key + 'LineId'"
                             [appendTo]="'body'" [clearable]="false"
                             [placeholder]="'lines.line' | translate" style="width: 200px;"
                             [class.is-invalid]="form.controls['forward' + forward.key + 'LineId'].dirty
                                  && form.controls['forward' + forward.key + 'LineId'].invalid"
                             (change)="forwardValueChanged()">
                    @for (_line of lines; track _line.id) {
                      <ng-option [value]="_line.id" [disabled]="_line.id == line?.id">
                        {{ _line.number }} - {{ _line.name }}
                      </ng-option>
                    }
                  </ng-select>
                }
                @case (forwardMode.Department) {
                  <ng-select [formControlName]="'forward' + forward.key + 'DepartmentId'"
                             [appendTo]="'body'" [clearable]="false"
                             [placeholder]="'departments.department' | translate" style="width: 200px;"
                             [class.is-invalid]="form.controls['forward' + forward.key + 'DepartmentId'].dirty
                                  && form.controls['forward' + forward.key + 'DepartmentId'].invalid"
                             (change)="forwardValueChanged()">
                    @for (department of departments; track department.id) {
                      <ng-option [value]="department.id">{{ department.name }}</ng-option>
                    }
                  </ng-select>
                }
              }
            </div>
          }
        }
      </div>
    </ng-container>
    <button class="btn m-3" (click)="update()" [disabled]="form.invalid || updating || updated"
            [class.btn-primary]="!updated" [class.btn-success]="updated">
      <fa-icon [icon]="updating ? fasSpinner : updated ? fasCheck : fasSave"
               [class.me-2]="!updating" [animation]="updating ? 'spin-pulse' : undefined" />
      @if (!updating) {
        <span>{{ 'common.' + (updated ? 'saved' : 'save') | translate }}</span>
      }
    </button>
  `
})
export class LineComponent implements OnInit {

  readonly lineId: InputSignal<number> = input.required<number>();

  protected loading: boolean = true;

  protected updating: boolean = false;

  protected updated: boolean = false;

  protected line?: Line;

  protected lines: Line[] = [];

  protected departments: Department[] = [];

  protected readonly form: FormGroup = new FormGroup({
    name: new FormControl('', Validators.compose([Validators.required, Validators.maxLength(50)])),
    noAnswerTimeout: new FormControl(120, Validators.compose([Validators.min(1), Validators.max(299)]))
  });

  protected readonly forwards: KeyLabel<string>[] = [
    { key: 'All', label: 'all' },
    { key: 'BusyInternal', label: 'busy_internal' },
    { key: 'BusyExternal', label: 'busy_external' },
    { key: 'NoAnswerInternal', label: 'no_answer_internal' },
    { key: 'NoAnswerExternal', label: 'no_answer_external' },
    { key: 'NoRegisteredInternal', label: 'not_registered_internal' },
    { key: 'NoRegisteredExternal', label: 'not_registered_external' }
  ];

  protected readonly forwardMode: typeof ForwardMode = ForwardMode;

  protected readonly fasSave: IconDefinition = faSave;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasCheck: IconDefinition = faCheck;

  constructor(private readonly lineApiService: LineApiService,
              private readonly departmentApiService: DepartmentApiService,
              private readonly phoneService: PhoneService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {

    for (const forward of this.forwards) {

      this.form.controls[`forward${forward.key}`] = new FormControl(false);
      this.form.controls[`forward${forward.key}Mode`] = new FormControl(null);
      this.form.controls[`forward${forward.key}Number`] = new FormControl('');
      this.form.controls[`forward${forward.key}LineId`] = new FormControl(null);
      this.form.controls[`forward${forward.key}DepartmentId`] = new FormControl(null);
      this.form.controls[`forward${forward.key}VoiceMail`] = new FormControl(false);
    }

    effect(() => {

      const lineId = this.lineId();

      this.loading = true;

      this.form.reset();

      this.lineApiService.getLine(lineId).pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading = false)
      ).subscribe({
        next: result => {

          if (!result.element) {
            this.toastService.error(result.error);
            return;
          }

          this.line = result.element;

          this.form.patchValue(this.line);

          setTimeout(() => {

            for (const forward of this.forwards) {

              if (this.form.controls[`forward${forward.key}VoiceMail`].value)
                this.form.controls[`forward${forward.key}Mode`].setValue(ForwardMode.VoiceMail);

              if (this.form.controls[`forward${forward.key}DepartmentId`].value)
                this.form.controls[`forward${forward.key}Mode`].setValue(ForwardMode.Department);

              if (this.form.controls[`forward${forward.key}LineId`].value)
                this.form.controls[`forward${forward.key}Mode`].setValue(ForwardMode.Line);

              if (this.form.controls[`forward${forward.key}Number`].value)
                this.form.controls[`forward${forward.key}Mode`].setValue(ForwardMode.Number);

              this.forwardToggled(forward.key);
            }
          });
        },
        error: () => this.toastService.error()
      });
    });
  }

  ngOnInit() {

    this.lineApiService.getLines().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: lines => this.lines = lines.sort((a, b) => a.number > b.number ? 1 : -1),
      error: () => this.toastService.error()
    });

    this.departmentApiService.getDepartments().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: departments => this.departments = departments.sort((a, b) => a.name > b.name ? 1 : -1),
      error: () => this.toastService.error()
    });
  }

  protected update() {

    if (this.form.invalid || this.updating)
      return;

    this.form.disable();

    this.updating = true;

    this.lineApiService.updateLine({...this.line, ...this.form.value}).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.updating = false;
        this.form.enable();
      })
    ).subscribe({
      next: async result => {

        if (!result.element) {
          this.toastService.error(result.error);
          return;
        }

        this.line = result.element;

        this.updated = true;

        setTimeout(() => this.updated = false, 1500);

        await this.phoneService.updateActiveLineForward();
      },
      error: () => this.toastService.error()
    });
  }

  protected forwardToggled(key: string) {

    this.form.controls[`forward${key}Mode`].clearValidators();

    if (this.form.controls[`forward${key}`].value) {

      this.form.controls[`forward${key}Mode`].setValidators(Validators.required);

      if (key == 'All') {

        for (const forward of this.forwards.filter(forward => forward.key != 'All')) {
          this.form.controls[`forward${forward.key}`].setValue(false);
          this.forwardToggled(forward.key);
        }

      } else {
        this.form.controls['forwardAll'].setValue(false);
        this.forwardToggled('All');
      }
    }

    this.form.controls[`forward${key}Mode`].updateValueAndValidity();

    this.forwardModeChanged(key);
  }

  protected forwardModeChanged(key: string) {

    this.form.controls[`forward${key}VoiceMail`].setValue(false);

    this.form.controls[`forward${key}Number`].clearValidators();
    this.form.controls[`forward${key}LineId`].clearValidators();
    this.form.controls[`forward${key}DepartmentId`].clearValidators();
    this.form.controls[`forward${key}VoiceMail`].clearValidators();

    switch (this.form.controls[`forward${key}Mode`].value) {

      case ForwardMode.Number:

        this.form.controls[`forward${key}Number`].setValidators(
          Validators.compose([Validators.required, phoneNumberValidator]));

        this.form.controls[`forward${key}LineId`].setValue(null)
        this.form.controls[`forward${key}DepartmentId`].setValue(null);

        break;

      case ForwardMode.Line:
        this.form.controls[`forward${key}LineId`].setValidators(Validators.required);

        this.form.controls[`forward${key}Number`].setValue('')
        this.form.controls[`forward${key}DepartmentId`].setValue(null);

        break;

      case ForwardMode.Department:

        this.form.controls[`forward${key}DepartmentId`].setValidators(Validators.required);

        this.form.controls[`forward${key}Number`].setValue('')
        this.form.controls[`forward${key}LineId`].setValue(null);

        break;

      case ForwardMode.VoiceMail:

        this.form.controls[`forward${key}VoiceMail`].setValue(true);

        this.form.controls[`forward${key}Number`].setValue('')
        this.form.controls[`forward${key}LineId`].setValue(null);
        this.form.controls[`forward${key}DepartmentId`].setValue(null);

        break;
    }

    this.form.controls[`forward${key}Number`].updateValueAndValidity();
    this.form.controls[`forward${key}LineId`].updateValueAndValidity();
    this.form.controls[`forward${key}DepartmentId`].updateValueAndValidity();
    this.form.controls[`forward${key}VoiceMail`].updateValueAndValidity();

    this.forwardValueChanged();
  }

  protected readonly forwardValueChanged: () => void = () => this.form.updateValueAndValidity();
}
