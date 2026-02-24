import {
  AfterViewInit,
  Component,
  computed,
  ContentChild, effect, Injector,
  input,
  InputSignal, signal,
  Signal,
  TemplateRef,
  TrackByFunction, untracked,
  ViewChild, WritableSignal
} from "@angular/core";
import {SplitViewComponent} from "./split-view.component";
import {Tab} from "../../models/tab";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {TranslatePipe} from "@ngx-translate/core";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {NgTemplateOutlet} from "@angular/common";
import {AuthService} from "../../services/auth.service";

@Component({
  selector: 'ui-tab-split-view',
  standalone: true,
  imports: [
    SplitViewComponent,
    FaIconComponent,
    TranslatePipe,
    NgTemplateOutlet
  ],
  template: `
    <ui-split-view #splitView [title]="title()" [icon]="icon()"
                   [items]="visibleTabs()" [itemSize]="57" [trackBy]="trackBy">
      <ng-template #splitViewListItem let-tab>
        <div class="d-flex align-items-center text-truncate user-select-none h-100 px-3">
          <fa-icon [icon]="tab.icon" class="d-block text-center mw-4 me-3" />
          <div>{{ tab.label | translate }}</div>
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailHeader let-tab>
        <div class="d-flex align-items-center justify-content-between gap-3 w-100">
          <div class="d-flex align-items-center text-truncate user-select-none">
            <fa-icon [icon]="tab.icon" class="d-block text-center fs-5 mw-4 ms-3" />
            <div class="fw-semibold p-3">{{ tab.label | translate }}</div>
          </div>
          @if (tabSplitViewTabHeaderEnd) {
            <ng-container *ngTemplateOutlet="tabSplitViewTabHeaderEnd; context: { $implicit: tab }" />
          }
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailContent let-tab>
        @if (tabContentTemplateRef) {
          <ng-container *ngTemplateOutlet="tabContentTemplateRef; context: { $implicit: tab }" />
        }
      </ng-template>
      @if (headerTemplateRef) {
        <ng-template #splitViewHeader>
          <ng-container *ngTemplateOutlet="headerTemplateRef" />
        </ng-template>
      }
      @if (footerTemplateRef) {
        <ng-template #splitViewFooter>
          <ng-container *ngTemplateOutlet="footerTemplateRef" />
        </ng-template>
      }
    </ui-split-view>
  `
})
export class TabSplitViewComponent implements AfterViewInit {

  @ViewChild('splitView') protected readonly splitViewComponent?: SplitViewComponent<Tab>;

  @ContentChild('tabSplitViewTabContent') protected readonly tabContentTemplateRef?: TemplateRef<{ $implicit: Tab }>;

  @ContentChild('tabSplitViewTabHeaderEnd') protected readonly tabSplitViewTabHeaderEnd?: TemplateRef<{ $implicit: Tab }>;

  @ContentChild('tabSplitViewHeader') protected readonly headerTemplateRef?: TemplateRef<any>;

  @ContentChild('tabSplitViewFooter') protected readonly footerTemplateRef?: TemplateRef<any>;

  readonly title: InputSignal<string | null> = input<string | null>(null);

  readonly icon: InputSignal<IconDefinition | null> = input<IconDefinition | null>(null);

  readonly tabs: InputSignal<Tab[]> = input.required<Tab[]>();

  protected readonly visibleTabs: Signal<Tab[]> = computed<Tab[]>(() => {

    const user = this.authService.user();

    return this.tabs().filter(tab => !tab.roles || (user && tab.roles.includes(user?.role)));
  });

  private readonly _activeTab: WritableSignal<Tab | null | undefined> = signal<Tab | null | undefined>(null);

  constructor(private readonly authService: AuthService,
              private readonly injector: Injector) {}

  get activeTab(): Signal<Tab | null | undefined> {
    return this._activeTab.asReadonly();
  }

  ngAfterViewInit() {

    effect(() => {

      const selectedItem = this.splitViewComponent!.selectedItem();

      untracked(() => this._activeTab.set(selectedItem));

    }, { injector: this.injector });
  }

  protected readonly trackBy: TrackByFunction<Tab> = (_, item) => item.key;
}
