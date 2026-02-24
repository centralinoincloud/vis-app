import {Component, CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {SafeUrl} from "@angular/platform-browser";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {ModalComponent} from "../ui/modal.component";
import {faImage} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    ModalComponent
  ],
  template: `
    <ui-modal [icon]="fasImage" [footer]="false">
      <modal-body>
        <div class="overflow-y-auto rounded-bottom" style="max-height: 80vh;">
          <img [src]="url" class="w-100" />
        </div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class ImageViewerModalComponent {

  url!: SafeUrl;

  protected readonly fasImage: IconDefinition = faImage;
}
