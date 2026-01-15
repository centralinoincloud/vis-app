import {Component, input, InputSignal} from "@angular/core";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {faTimes} from "@fortawesome/free-solid-svg-icons";
import {NgbActiveModal} from "@ng-bootstrap/ng-bootstrap";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";

@Component({
  selector: 'ui-modal',
  standalone: true,
  imports: [
    FaIconComponent
  ],
  template: `
    <div class="modal-header justify-content-between overflow-hidden p-0">
      <div class="modal-title fs-6 p-3">
        @if (icon()) {
         <fa-icon [icon]="icon()!" class="mw-4 me-3" />
        }
        <span>{{ title() }}</span>
      </div>
      <div class="clickable text-center mw-6 p-3" (click)="dismiss()">
        <fa-icon [icon]="fasTimes" />
      </div>
    </div>
    <div class="modal-body p-0">
      <ng-content select="modal-body" />
    </div>
    @if (footer()) {
      <div class="modal-footer d-block p-0">
        <ng-content select="modal-footer" />
      </div>
    }
  `
})
export class ModalComponent {

  readonly title: InputSignal<string> = input<string>('');

  readonly icon: InputSignal<IconDefinition | null> = input<IconDefinition | null>(null);

  readonly footer: InputSignal<boolean> = input<boolean>(true);

  protected readonly fasTimes: IconDefinition = faTimes;

  constructor(private readonly modal: NgbActiveModal) {}

  readonly dismiss = () => this.modal.dismiss();

  readonly close = (result?: any) => this.modal.close(result);
}
