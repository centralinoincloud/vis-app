import {
  Component,
  ContentChild,
  EventEmitter,
  input,
  InputSignal,
  Output,
  TemplateRef,
  TrackByFunction
} from "@angular/core";
import {NgClass, NgStyle, NgTemplateOutlet} from "@angular/common";
import {TableColumn} from "../../models/table-column";
import {TranslatePipe} from "@ngx-translate/core";
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollViewport} from "@angular/cdk/scrolling";
import {CdkDrag, CdkDragDrop, CdkDropList} from "@angular/cdk/drag-drop";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {faGrip} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";

@Component({
  selector: 'ui-table',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    NgStyle,
    NgClass,
    TranslatePipe,
    CdkFixedSizeVirtualScroll,
    CdkVirtualScrollViewport,
    CdkVirtualForOf,
    CdkDropList,
    CdkDrag,
    FaIconComponent
  ],
  template: `
    <div class="d-flex flex-column h-100">
      <div class="d-flex d-flex align-items-stretch">
        @if (drag()) {
          <div class="border-bottom" style="width: 4rem"></div>
        }
        @for (column of columns(); track column.key) {
          <div class="border-bottom text-truncate px-3 py-2 d-{{ column.breakpoint }}-block"
               [ngClass]="{ 'flex-grow-1': !column.width, 'd-none': !!column.breakpoint }"
               [ngStyle]="{ 'width': column.width ? column.width + 'rem' : '' }">
            {{ column.label | translate }}</div>
        }
      </div>
      <div cdkDropList class="flex-grow-1 overflow-y-auto minh-0" (cdkDropListDropped)="onItemDrop.emit($event)">
        <cdk-virtual-scroll-viewport [itemSize]="itemSize()" class="w-100 h-100">
          <div cdkDrag cdkDragLockAxis="y" [cdkDragDisabled]="!drag()" [cdkDragData]="item" class="d-flex"
               *cdkVirtualFor="let item of items(); trackBy trackBy().bind(this)">
            @if (drag()) {
              <div class="cursor-grab border-bottom px-3 py-2" style="width: 4rem">
                <fa-icon [icon]="fasGrip" />
              </div>
            }
            @for (column of columns(); track column.key) {
              <div class="border-bottom px-3 py-2 d-{{ column.breakpoint }}-block"
                   [ngClass]="{ 'flex-grow-1': !column.width, 'd-none': !!column.breakpoint }"
                   [ngStyle]="{ 'width': column.width ? column.width + 'rem' : '' }">
                <ng-container *ngTemplateOutlet="itemTemplateRef; context: { column, item }" />
              </div>
            }
          </div>
        </cdk-virtual-scroll-viewport>
      </div>
    </div>
`
})
export class TableComponent<T> {

  @ContentChild('item') protected readonly itemTemplateRef?: TemplateRef<{ column: TableColumn, item: T }>;

  readonly columns: InputSignal<TableColumn[]> = input.required<TableColumn[]>();

  readonly items: InputSignal<T[]> = input.required<T[]>();

  readonly itemSize: InputSignal<number> = input.required<number>();

  readonly trackBy: InputSignal<TrackByFunction<T>> = input<TrackByFunction<T>>((_, item) => item);

  readonly drag: InputSignal<boolean> = input<boolean>(false);

  @Output() readonly onItemDrop: EventEmitter<CdkDragDrop<T>> = new EventEmitter<CdkDragDrop<T>>;

  protected readonly fasGrip: IconDefinition = faGrip;
}
