import {
  Component,
  ContentChild,
  effect,
  input,
  InputSignal,
  OnInit, Signal,
  signal,
  TemplateRef, TrackByFunction, untracked,
  WritableSignal
} from "@angular/core";
import {LayoutService} from "../../services/layout.service";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {NgStyle, NgTemplateOutlet} from "@angular/common";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faChevronLeft} from "@fortawesome/free-solid-svg-icons";
import {TranslatePipe} from "@ngx-translate/core";
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollViewport} from "@angular/cdk/scrolling";

@Component({
  selector: 'ui-split-view',
  standalone: true,
  imports: [
    FaIconComponent,
    NgTemplateOutlet,
    TranslatePipe,
    CdkVirtualScrollViewport,
    CdkVirtualForOf,
    CdkFixedSizeVirtualScroll,
    NgStyle
  ],
  template: `
    <div class="d-md-flex h-100">
      <div class="split-view-left bg-body w-md-30 d-flex d-md-flex flex-column border-md-end h-100"
           [class.d-none]="_selectedItem()">
        <div class="split-view-header d-block d-md-block" [class.d-none]="_selectedItem()">
          @if (headerTemplateRef) {
            <div class="border-bottom">
              <ng-container *ngTemplateOutlet="headerTemplateRef" />
            </div>
          } @else if (title()) {
            <div class="d-flex d-md-flex align-items-center text-truncate user-select-none border-bottom">
              @if (icon()) {
                <fa-icon [icon]="icon()!" class="d-block text-center fs-5 mw-4 ms-3" />
              }
              <div class="fw-semibold p-3">{{ title()! | translate }}</div>
            </div>
          }
        </div>
        <div class="flex-grow-1 overflow-y-auto minh-0">
          <cdk-virtual-scroll-viewport [itemSize]="itemSize()" class="w-100 h-100">
            <div *cdkVirtualFor="let item of items(); trackBy trackBy() ? trackBy()!.bind(this) : undefined"
                 class="selectable border-bottom" [class.active]="_selectedItem() && trackBy()
                    ? trackBy()!(0, item) == trackBy()!(0, _selectedItem()!) : item == _selectedItem()"
                 (click)="_selectedItem.set(item)" [ngStyle]="{ 'height': itemSize() + 'px' }">
              @if (listItemTemplateRef) {
                <ng-container *ngTemplateOutlet="listItemTemplateRef; context: { $implicit: item }" />
              }
            </div>
          </cdk-virtual-scroll-viewport>
        </div>
        @if (footerTemplateRef) {
          <div class="split-view-footer border-top">
            <ng-container *ngTemplateOutlet="footerTemplateRef" />
          </div>
        }
      </div>
      <div class="bg-body-subtle flex-grow-1 d-flex d-md-flex flex-column w-md-0 h-100"
           [class.d-none]="!_selectedItem()">
        @if (_selectedItem()) {
          <div class="split-view-item-header d-flex align-items-center border-bottom">
            <div class="d-flex d-md-none align-items-center justify-content-center clickable
                        text-center user-select-none border-end mw-6 h-100 p-3"
                 (click)="_selectedItem.set(null)">
              <fa-icon [icon]="fasChevronLeft" />
            </div>
            @if (itemDetailHeaderTemplateRef) {
              <ng-container *ngTemplateOutlet="itemDetailHeaderTemplateRef; context: { $implicit: _selectedItem() }" />
            }
          </div>
          <div class="flex-grow-1 overflow-y-auto minh-0">
            @if (itemDetailContentTemplateRef) {
              <ng-container *ngTemplateOutlet="itemDetailContentTemplateRef; context: { $implicit: _selectedItem() }" />
            }
          </div>
        }
      </div>
    </div>
  `
})
export class SplitViewComponent<T> implements OnInit {

  @ContentChild('splitViewListItem') protected readonly listItemTemplateRef?: TemplateRef<{ $implicit: T }>;

  @ContentChild('splitViewItemDetailHeader') protected readonly itemDetailHeaderTemplateRef?: TemplateRef<{ $implicit: T }>;

  @ContentChild('splitViewItemDetailContent') protected readonly itemDetailContentTemplateRef?: TemplateRef<{ $implicit: T }>;

  @ContentChild('splitViewHeader') protected readonly headerTemplateRef?: TemplateRef<any>;

  @ContentChild('splitViewFooter') protected readonly footerTemplateRef?: TemplateRef<any>;

  readonly title: InputSignal<string | null> = input<string | null>(null);

  readonly icon: InputSignal<IconDefinition | null> = input<IconDefinition | null>(null);

  readonly items: InputSignal<T[]> = input.required<T[]>();

  readonly itemSize: InputSignal<number> = input.required<number>();

  readonly trackBy: InputSignal<TrackByFunction<T> | undefined> = input<TrackByFunction<T> | undefined>();

  protected readonly _selectedItem: WritableSignal<T | null> = signal<T | null>(null);

  protected readonly fasChevronLeft: IconDefinition = faChevronLeft;

  constructor(private readonly layoutService: LayoutService) {

    effect(() => {

      layoutService.breakpoint();

      const items = this.items();

      untracked(() => {

        if (this.layoutService.breakpointUp('md') && !this._selectedItem() && items.length > 0)
          this._selectedItem.set(items[0]);
      });
    });
  }

  get selectedItem(): Signal<T | null> {
    return this._selectedItem.asReadonly();
  }

  ngOnInit() {

    if (this.layoutService.breakpointUp('md') && this.items().length > 0)
      this._selectedItem.set(this.items()[0]);
  }

  readonly setSelectedItem: (item: (T | null)) => void = item => this._selectedItem.set(item);
}
