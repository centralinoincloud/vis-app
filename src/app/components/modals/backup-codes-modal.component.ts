import {Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, OnInit} from '@angular/core';
import {UserApiService} from "../../services/user-api.service";
import {ToastService} from "../../services/toast.service";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {ReactiveFormsModule} from "@angular/forms";
import {SpinnersComponent} from "../ui/spinners.component";
import {TranslateModule} from "@ngx-translate/core";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faDownload, faKey} from "@fortawesome/free-solid-svg-icons";
import {finalize} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {FileService} from "../../services/file.service";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    ReactiveFormsModule,
    SpinnersComponent,
    TranslateModule,
    ModalComponent
  ],
  template: `
    <ui-modal [title]="'auth.backup_codes' | translate" [icon]="fasKey">
      <modal-body>
        <div class="p-3">
          @if (loading) {
            <div class="d-flex justify-content-center">
              <ui-spinners />
            </div>
          } @else {
            <div class="text-center mb-3">
              <small>{{ 'auth.backup_codes_help' | translate }}</small>
            </div>
            <ul class="list-group list-group-flush list-group-numbered">
              @for (code of codes; track code) {
                <li class="list-group-item">{{ code }}</li>
              }
            </ul>
          }
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex justify-content-end px-3 py-2">
          <button class="btn btn-primary" (click)="downloadCodes()" [disabled]="loading">
            <fa-icon [icon]="fasDownload" class="me-2" />
            <span>{{ 'auth.download_backup_codes' | translate }}</span>
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class BackupCodesModalComponent implements OnInit {

  protected loading: boolean = true;

  protected codes: string[] = [];

  protected readonly fasDownload: IconDefinition = faDownload;
  protected readonly fasKey: IconDefinition = faKey;

  constructor(private readonly userApiService: UserApiService,
              private readonly fileService: FileService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.userApiService.getOtpCodes().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading = false)
    ).subscribe({
      next: codes => this.codes = codes,
      error: () => this.toastService.error()
    });
  }

  protected readonly downloadCodes = () =>
    this.fileService.save('vis_backup_codes', 'txt', this.codes.join('\n'));
}
