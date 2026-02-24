import {Component, computed, OnInit, signal, Signal, ViewChild, WritableSignal} from '@angular/core';
import {ContactViewModel} from "../models/contact-view-model";
import {ContactViewModelType} from "../models/contact-view-model-type";
import {SearchService} from "../services/search.service";
import {color, initials} from "../common/text-utils";
import {SplitViewComponent} from "./ui/split-view.component";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {faMobilePhone, faPhone, faSearch, faTimes} from "@fortawesome/free-solid-svg-icons";
import {FormsModule} from "@angular/forms";
import {TranslateModule} from "@ngx-translate/core";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {PhoneService} from "../services/phone.service";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {isMobile} from "../common/tauri-utils";

@Component({
  standalone: true,
  imports: [
    SplitViewComponent,
    ItemCircleComponent,
    FontAwesomeModule,
    FormsModule,
    TranslateModule,
    NgbTooltip
  ],
  template: `
    <ui-split-view #splitView [items]="filteredItems()" [itemSize]="57" [trackBy]="trackBy">
      <ng-template #splitViewHeader>
        <div class="d-flex align-items-center border-bottom">
          <fa-icon [icon]="fasMobilePhone" class="d-block text-center fs-5 mw-4 ms-3" />
          <div class="flex-grow-1 text-truncate user-select-none fw-semibold w-0 p-3">
            {{ 'contacts.device_contacts' | translate }}
          </div>
        </div>
        <div class="input-group">
          <fa-icon [icon]="fasSearch" class="d-block input-group-text rounded-0 border-0 border-end mw-6 p-3" />
          <input [ngModel]="searchQuery()" (ngModelChange)="searchQuery.set($event)"
                 class="form-control form-control-clear rounded-0 p-3"
                 [placeholder]="'common.search' | translate"/>
          @if (searchQuery()) {
            <fa-icon [icon]="fasTimes" class="d-flex align-items-center input-group-text rounded-0 border-0 px-3 cursor-pointer"
                     (click)="clearSearch()" />
          }
        </div>
      </ng-template>
      <ng-template #splitViewListItem let-item>
        <div class="contact-item d-flex align-items-center h-100">
          <ui-item-circle [text]="item.name" [imageUrl]="item.imageUrl" [initials]="item.initials"
                          [color]="item.color" [size]="'sm'" class="ms-3" />
          <div class="flex-grow-1 w-0 px-3">
            <div class="text-truncate">{{ item.name }}</div>
            @if (item.mobile) {
              <div class="small text-muted text-truncate">{{ item.mobile }}</div>
            }
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailHeader let-item>
        <div class="contact-header d-flex align-items-center p-3">
          <ui-item-circle [text]="item.name" [imageUrl]="item.imageUrl" [initials]="item.initials"
                          [color]="item.color" [size]="'lg'" class="me-3" />
          <div class="flex-grow-1 minw-0">
            <div class="fs-5 text-truncate">{{ item.name }}</div>
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailContent let-item>
        @for (number of item.phoneNumbers; track number) {
          <div class="d-flex align-items-center border-bottom gap-3 p-3">
            <div class="flex-grow-1 minw-0">
              <div class="text-truncate">{{ number }}</div>
            </div>
            <button class="btn btn-success rounded-circle" [ngbTooltip]="'common.do_call' | translate"
                    [triggers]="'hover'" [container]="'body'" (click)="call(number, item.name, item.imageUrl)">
              <fa-icon [icon]="fasPhone" />
            </button>
          </div>
        }
        @if (!item.phoneNumbers || item.phoneNumbers.length === 0) {
          <div class="d-flex align-items-center justify-content-center h-100 text-muted p-3">
            {{ 'common.no_item_found' | translate }}
          </div>
        }
      </ng-template>
    </ui-split-view>
    @if (!hasPermission()) {
      <div class="position-absolute top-0 start-0 w-100 h-100 d-flex flex-column align-items-center justify-content-center bg-body p-4">
        <p class="text-center text-muted mb-3">{{ 'contacts.permission_required' | translate }}</p>
        <button class="btn btn-primary" (click)="requestPermission()">{{ 'contacts.grant_permission' | translate }}</button>
      </div>
    }
    @if (hasPermission() && filteredItems().length === 0 && allItems().length > 0) {
      <div class="position-absolute top-50 start-50 translate-middle text-muted">
        {{ 'common.no_item_found' | translate }}
      </div>
    }
  `,
  host: {'view': 'device-contacts'}
})
export class DeviceContactsComponent implements OnInit {

  @ViewChild('splitView') splitViewComponent?: SplitViewComponent<ContactViewModel>;

  protected readonly searchQuery: WritableSignal<string> = signal<string>('');

  protected readonly allItems: WritableSignal<ContactViewModel[]> = signal<ContactViewModel[]>([]);

  protected readonly filteredItems: Signal<ContactViewModel[]> = computed(() => {
    const query = this.searchQuery().toLowerCase().trim();
    const items = this.allItems();

    if (!query) {
      return items;
    }

    return items.filter(item =>
      item.name.toLowerCase().includes(query) ||
      item.phoneNumbers?.some(p => p.includes(query))
    );
  });

  protected readonly hasPermission: WritableSignal<boolean> = signal<boolean>(false);

  protected readonly fasMobilePhone: IconDefinition = faMobilePhone;
  protected readonly fasSearch: IconDefinition = faSearch;
  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasTimes: IconDefinition = faTimes;

  protected readonly trackBy = (_: number, item: ContactViewModel) => item.id;

  constructor(private readonly searchService: SearchService,
              private readonly phoneService: PhoneService) {}

  async ngOnInit() {
    if (isMobile) {
      const hasPermission = await this.searchService.hasDeviceContactsPermission();
      this.hasPermission.set(hasPermission);
      if (hasPermission) {
        await this.loadAllContacts();
      }
    }
  }

  async requestPermission() {
    const granted = await this.searchService.requestDeviceContactsPermission();
    this.hasPermission.set(granted);
    if (granted) {
      await this.loadAllContacts();
    }
  }

  private async loadAllContacts() {
    // Load all contacts (empty query, high limit, loadAll=true)
    const results = await this.searchService.searchDeviceContacts('', 10000, true);

    // Group by contact name to avoid duplicates
    const grouped = new Map<string, ContactViewModel>();

    for (const result of results) {
      const key = result.name;

      if (grouped.has(key)) {
        const existing = grouped.get(key)!;
        if (!existing.phoneNumbers?.includes(result.number)) {
          existing.phoneNumbers?.push(result.number);
        }
      } else {
        grouped.set(key, {
          id: `device_${key}`,
          name: result.name,
          type: ContactViewModelType.Contact,
          initials: initials(result.name),
          color: color(result.name),
          imageUrl: result.imageUrl,
          phoneNumbers: [result.number],
          mobile: result.number
        });
      }
    }

    // Sort by name
    const sorted = Array.from(grouped.values()).sort((a, b) => a.name.localeCompare(b.name));
    this.allItems.set(sorted);
  }

  call(number: string, name?: string, imageUrl?: string) {
    this.phoneService.call(number, name ? { name, imageUrl } : undefined);
  }

  clearSearch() {
    this.searchQuery.set('');
    this.splitViewComponent?.setSelectedItem(null);
  }
}
