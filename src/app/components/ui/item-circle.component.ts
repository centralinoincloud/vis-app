import {Component, computed, input, InputSignal, Signal} from '@angular/core';
import {color, initials} from "../../common/text-utils";
import {ItemCircleSize} from "../../models/item-circle-size";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";

@Component({
  selector: 'ui-item-circle',
  standalone: true,
  imports: [
    FaIconComponent
  ],
  template: `
    <div class="item-circle rounded-circle overflow-visible position-relative {{ size() }}">
      <div class="d-flex align-items-center justify-content-center rounded-circle user-select-none w-100 h-100
              outline-{{ ringColor() }} ring-animation-{{ ringAnimation() }}"
           style="background-size: cover; background-position: center; background-repeat: no-repeat;"
           [style.background-image]="imageUrl() ? 'url(' + imageUrl() + ')' : 'none'"
           [style.background-color]="(initials() || text()) && !imageUrl() ? (color() ?? defaultColor()) : 'transparent'"
           [style.outline-width]="ringColor() ? '3px' : '0'"
           [style.outline-style]="ringColor() ? 'solid' : 'none'">
        @if (!imageUrl()) {
          @if (icon()) {
            <fa-icon [icon]="icon()!" />
          } @else if (initials() || text()) {
            <div class="text-white">{{ initials() ?? defaultInitials() }}</div>
          }
        }
      </div>
      @if (dotColor()) {
        <div class="item-circle-dot position-absolute rounded-circle bg-{{ dotColor() }} animation-{{ dotAnimation() }}"></div>
      }
    </div>
  `
})
export class ItemCircleComponent {

  readonly text: InputSignal<string | null> = input<string | null>(null);

  readonly icon: InputSignal<IconDefinition | null> = input<IconDefinition | null>(null);

  readonly imageUrl: InputSignal<string | null> = input<string | null>(null);

  readonly size: InputSignal<ItemCircleSize> = input<ItemCircleSize>('md');

  readonly initials: InputSignal<string | null> = input<string | null>(null);

  readonly color: InputSignal<string | null> = input<string | null>(null);

  readonly dotColor: InputSignal<string | null> = input<string | null>(null);

  readonly ringColor: InputSignal<string | null> = input<string | null>(null);

  readonly dotAnimation: InputSignal<string | null> = input<string | null>(null);

  readonly ringAnimation: InputSignal<string | null> = input<string | null>(null);

  protected readonly defaultInitials: Signal<string> = computed(() => initials(this.text() ?? ''));

  protected readonly defaultColor: Signal<string> = computed(() => color(this.text() ?? ''));
}
