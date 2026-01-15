import {Component, input, InputSignal} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";

@Component({
  selector: 'ui-spinners',
  standalone: true,
  imports: [
    TranslateModule
  ],
  template: `
    @for (i of [1, 2, 3]; track i) {
      <div class="spinner-grow {{ color() ? 'text-' + color() : '' }}" role="status">
        <span class="visually-hidden">{{ 'generic.loading' | translate }}</span>
      </div>
    }
  `
})
export class SpinnersComponent {

  readonly color: InputSignal<string | null | undefined> = input<string | null | undefined>();
}
