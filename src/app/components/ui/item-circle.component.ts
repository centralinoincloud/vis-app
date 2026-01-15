import {Component, computed, input, InputSignal, Signal} from '@angular/core';
import {initials} from "../../common/text-utils";
import {ItemCircleSize} from "../../models/item-circle-size";
import {PresenceStatus} from "../../models/presence-status";

@Component({
  selector: 'ui-item-circle',
  standalone: true,
  template: `
    <div class="item-circle rounded-circle overflow-visible position-relative {{ size() }}">
      <div class="rounded-circle text-center user-select-none w-100 h-100"
           style="background-size: cover; background-position: center; background-repeat: no-repeat;"
           [style.background-image]="imageUrl() ? 'url(' + imageUrl() + ')' : 'none'"
           [style.background-color]="text() && !imageUrl() ? (color() ?? defaultColor()) : 'transparent'">
        @if (text() && !imageUrl()) {
          <span class="text-white">{{ initials() ?? defaultInitials() }}</span>
        }
      </div>
      @if (dotColor()) {
        <div class="item-circle-dot position-absolute rounded-circle bg-{{ dotColor() }}"></div>
      }
    </div>
  `
})
export class ItemCircleComponent {

  readonly text: InputSignal<string | null | undefined> = input<string | null | undefined>();

  readonly imageUrl: InputSignal<string | null | undefined> = input<string | null | undefined>();

  readonly size: InputSignal<ItemCircleSize> = input<ItemCircleSize>('md');

  readonly initials: InputSignal<string | null | undefined> = input<string | null | undefined>();

  readonly color: InputSignal<string | null | undefined> = input<string | null | undefined>();

  readonly dotColor: InputSignal<string | null | undefined> = input<string | null | undefined>();

  protected readonly defaultInitials: Signal<string> = computed(() => {

    const text = this.text();

    return !text || text.length == 0 ? '' : initials(text);
  });

  protected readonly defaultColor: Signal<string> = computed(() => {

    const text = this.text();

    if (!text || text.length == 0)
      return '';

    let hash = 0;

    for (let i = 0; i < text.length; i++) {
      hash = text.charCodeAt(i) + ((hash << 5) - hash);
      hash = hash & hash;
    }

    let color = '#';

    for (let i = 0; i < 3; i++) {
      let value = ('00' + ((hash >> (i * 8)) & 255).toString(16));
      color += value.substring(value.length - 2);
    }

    return color;
  });
  protected readonly presenceStatus = PresenceStatus;
}
