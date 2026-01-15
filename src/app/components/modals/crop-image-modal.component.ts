import {Component, CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ImageCropperComponent} from "ngx-image-cropper";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faBan, faCropSimple, faSave} from "@fortawesome/free-solid-svg-icons";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    ImageCropperComponent,
    FontAwesomeModule,
    TranslateModule,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="'common.crop_image' | translate" [icon]="fasCropSimple">
      <modal-body>
        <div class="p-3">
          <image-cropper [imageFile]="file" (imageCropped)="cropped = $event.blob" backgroundColor="red" />
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex align-items-center justify-content-between px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.dismiss()">
            <fa-icon [icon]="fasBan" class="me-2" />
            <span>{{ 'common.cancel' | translate }}</span>
          </button>
          <button class="btn btn-primary" (click)="modal.close(cropped)" [disabled]="!cropped">
            <fa-icon [icon]="fasSave" class="me-2" />
            <span>{{ 'common.save' | translate }}</span>
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class CropImageModalComponent {

  file!: File;

  protected cropped?: Blob | null;

  protected readonly fasSave: IconDefinition = faSave;
  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasCropSimple: IconDefinition = faCropSimple;
}
