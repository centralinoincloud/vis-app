import {Component, CUSTOM_ELEMENTS_SCHEMA, effect, ElementRef, Signal, untracked, ViewChild} from '@angular/core';
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faArrowLeft,
  faArrowRight,
  faArrowsSplitUpAndLeft,
  faHashtag,
  faMobilePhone,
  faPhone,
  faPhoneSlash,
  faSearch,
  faUserPlus
} from "@fortawesome/free-solid-svg-icons";
import {NgbDropdown, NgbDropdownMenu, NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {Call} from "../../models/call";
import {ItemCircleComponent} from "../ui/item-circle.component";
import {TimePipe} from "../../pipes/time.pipe";
import {ContactSearchItem} from "../../models/contact-search-item";
import {NumberType} from "../../models/number-type";
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollViewport} from "@angular/cdk/scrolling";
import {callNumberPattern, sanitizePhoneNumber} from "../../common/phone-number-utils";
import {SpinnersComponent} from "../ui/spinners.component";
import {PresenceStatus} from "../../models/presence-status";
import {SearchService} from "../../services/search.service";
import {PhoneService} from "../../services/phone.service";
import {CallStatus} from "../../models/call-status";
import {PhoneLine} from "../../models/phone-line";
import {ElapsedPipe} from "../../pipes/elapsed.pipe";
import {PresenceInfo} from "../../models/presence-info";
import {PresenceService} from "../../services/presence.service";
import {CallIconComponent} from "../ui/call-icon.component";
import {CallDirection} from "../../models/call-direction";
import {AsyncPipe} from "@angular/common";
import {ModalComponent} from "../ui/modal.component";
import {presenceColor} from "../../common/presence-utils";
import {PhoneLineProvider} from "../../models/phone-line-provider";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    FormsModule,
    ItemCircleComponent,
    TimePipe,
    NgbTooltip,
    CdkFixedSizeVirtualScroll,
    CdkVirtualForOf,
    CdkVirtualScrollViewport,
    NgbDropdown,
    NgbDropdownMenu,
    SpinnersComponent,
    ElapsedPipe,
    CallIconComponent,
    AsyncPipe,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="'call.add_participant' | translate" [icon]="fasUserPlus" [footer]="false">
      <modal-body>
        <div class="d-flex flex-column align-items-center w-100 p-3">
          <div class="d-flex align-items-center mb-3" style="width: 400px;">
            <div class="input-group">
              <div class="phone-search-icon border border-end-0 rounded-start-5 px-3 py-2">
                <fa-icon [icon]="fasSearch"/>
              </div>
              <input #contactSearchInput class="form-control rounded-end-5" [(ngModel)]="searchQuery"
                     (ngModelChange)="searchQueryChanged()" [placeholder]="'phone.search_or_call' | translate"
                     (keydown)="searchKeydown($event)" (paste)="onSearchQueryPaste($event)"/>
            </div>
            <div #contactSearchDropdown="ngbDropdown" ngbDropdown [container]="'body'"
                 dropdownClass="add-participant-contact-search-dropdown">
              <div ngbDropdownMenu style="max-height: 500px;"
                   [style.height]="((searchResults.length + (numberToCall ? 1 : 0)) * 64) + 'px'">
                @if (numberToCall) {
                  <div class="d-flex align-items-center w-100 p-2">
                    <span class="text-muted me-2">{{ 'common.do_call' | translate }}</span>
                    <span class="flex-grow-1 text-truncate fw-bold me-2">{{ numberToCall }}</span>
                    <button class="btn btn-success rounded-circle" [triggers]="'hover'"
                            [ngbTooltip]="'common.do_call' | translate" [placement]="'top'" [container]="'body'"
                            (click)="contactSearchDropdown.close(); call(numberToCall)">
                      <fa-icon [icon]="fasPhone"/>
                    </button>
                  </div>
                }
                <cdk-virtual-scroll-viewport itemSize="50" class="h-100" minBufferPx="500" maxBufferPx="500">
                  <div *cdkVirtualFor="let searchItem of searchResults; let i = index"
                       class="search-item d-flex align-items-center w-100 px-2 py-1"
                       [class.border-top]="i > 0 || numberToCall">
                    <div class="flex-grow-1 d-flex align-items-center minw-0 me-2">
                      <ui-item-circle [imageUrl]="searchItem.imageUrl ?? null" [text]="searchItem.name" size="sm"
                                      class="me-2" [dotColor]="presenceColor(searchItem.presenceStatus)"/>
                      <div class="d-flex flex-column text-truncate">
                        <span style="line-height: 1.25rem;">{{ searchItem.name }}</span>
                        <div style="line-height: 1.25rem;">
                          <fa-icon [icon]="searchItem.type == numberType.Mobile ? fasMobilePhone
                             : searchItem.type == numberType.Line ? fasHashtag
                             : searchItem.type == numberType.Department ? fasArrowsSplitUpAndLeft : fasPhone"
                                   class="text-muted small me-2"/>
                          <small class="text-muted">{{ searchItem.number }}</small>
                        </div>
                      </div>
                    </div>
                    <button class="btn btn-success rounded-circle" [triggers]="'hover'"
                            [ngbTooltip]="'common.do_call' | translate" [placement]="'top'" [container]="'body'"
                            (click)="contactSearchDropdown.close(); call(searchItem.number)">
                      <fa-icon [icon]="fasPhone"/>
                    </button>
                  </div>
                </cdk-virtual-scroll-viewport>
              </div>
            </div>
          </div>
          @for (call of availableCalls(); track call.id) {
            <div class="d-flex align-items-center border-top w-100 px-3 py-2">
              <div class="flex-grow-1 d-flex align-items-center w-0 me-3">
                @if (call.numberInfo) {
                  <ui-item-circle [imageUrl]="call.numberInfo.imageUrl ?? null"
                                  [text]="call.numberInfo.name" class="me-2"/>
                }
                <div class="d-flex flex-column" style="max-width: 300px;">
                  @if (call.numberInfo) {
                    <span class="text-truncate">{{ call.numberInfo.name }}</span>
                  }
                  <div class="d-flex align-items-center">
                    <ui-call-icon [type]="call.direction" class="me-2"/>
                    <div class="flex-grow-1 text-truncate minw-0" [class.small]="call.numberInfo">
                      @if (call.numberInfo && call.startTime) {
                        <span>{{ call.startTime | elapsed | async | time }} - </span>
                      }
                      <span>{{ call.line.number }}</span>
                      <fa-icon [icon]="call.direction == callType.Incoming ? fasArrowLeft : fasArrowRight"
                               class="small mx-1"/>
                      <span>{{ call.anonymous ? ('call.unknown_number' | translate) : call.number }}</span>
                    </div>
                  </div>
                  @if (!call.numberInfo && call.startTime) {
                    <small>{{ call.startTime | elapsed | async | time }}</small>
                  }
                </div>
              </div>
              @if (call.status == callStatus.Established) {
                <button class="btn btn-primary rounded-circle me-2" (click)="addParticipant(call)"
                        [ngbTooltip]="'call.add_participant' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasArrowRight"/>
                </button>
                <button class="btn btn-danger rounded-circle" (click)="drop(call)"
                        [ngbTooltip]="'call.drop' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasPhoneSlash"/>
                </button>
              }
              @if (call.status == callStatus.Establishing || call.status == callStatus.Initial) {
                <ui-spinners class="me-3"/>
                <button class="btn btn-danger rounded-circle" (click)="cancel(call)"
                        [ngbTooltip]="'common.cancel' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasPhoneSlash"/>
                </button>
              }
            </div>
          }
        </div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class AddParticipantModalComponent {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  @ViewChild('contactSearchInput') protected readonly contactSearchInput?: ElementRef<HTMLInputElement>;

  @ViewChild('contactSearchDropdown') protected readonly contactSearchDropdown?: NgbDropdown;

  protected contactSearchItems: ContactSearchItem[] = [];

  protected searchQuery: string = '';

  protected searchResults: ContactSearchItem[] = [];

  protected numberToCall: string | null = null;

  protected readonly lines: Signal<PhoneLine[]> = this.phoneService.lines;

  protected readonly availableCalls: Signal<Call[]> = this.phoneService.conferenceAvailableCalls;

  protected readonly numberType = NumberType;

  protected readonly callType = CallDirection;

  protected readonly callStatus = CallStatus;

  protected readonly presenceStatus = PresenceStatus;

  protected readonly presenceColor = presenceColor;

  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasSearch: IconDefinition = faSearch;
  protected readonly fasMobilePhone: IconDefinition = faMobilePhone;
  protected readonly fasHashtag: IconDefinition = faHashtag;
  protected readonly fasArrowsSplitUpAndLeft: IconDefinition = faArrowsSplitUpAndLeft;
  protected readonly fasArrowLeft: IconDefinition = faArrowLeft;
  protected readonly fasArrowRight: IconDefinition = faArrowRight;
  protected readonly fasPhoneSlash: IconDefinition = faPhoneSlash;
  protected readonly fasUserPlus: IconDefinition = faUserPlus;

  constructor(private readonly presenceService: PresenceService,
              private readonly searchService: SearchService,
              private readonly phoneService: PhoneService) {

    effect(() => this.updateSearchItemsPresenceInfo(this.presenceService.presenceInfo()));

    effect(() => {

      const contactSearchItems = this.searchService.contactSearchItems();

      untracked(() => {

        this.contactSearchItems = contactSearchItems;

        this.updateSearchItemsPresenceInfo(this.presenceService.presenceInfo());

        this.filterSearchResults();

        setTimeout(() => this.contactSearchInput?.nativeElement.focus());
      })
    });
  }

  protected async searchKeydown(event: KeyboardEvent) {

    if (event.key != 'Enter' || !this.numberToCall)
      return;

    this.contactSearchInput?.nativeElement.blur();

    await this.call(this.numberToCall);
  }

  protected searchQueryChanged() {
    this.numberToCall = this.searchQuery.match(callNumberPattern) ? this.searchQuery : null;
    this.filterSearchResults();
  }

  protected onSearchQueryPaste(event: ClipboardEvent) {

    event.preventDefault();

    const pasted = event.clipboardData?.getData('text');

    const fixNumberPattern = /[-_()\\/\s.]/g;

    this.searchQuery = pasted?.replace(fixNumberPattern, '').match(callNumberPattern)
      ? pasted.replace(fixNumberPattern, '') : pasted ?? '';

    this.searchQueryChanged();
  }

  protected filterSearchResults() {

    let searchResults: ContactSearchItem[] = [];

    if (this.searchQuery)
      searchResults = this.contactSearchItems.filter(searchItem =>
        searchItem.searchString.toLowerCase().includes(this.searchQuery.toLowerCase()));

    this.searchResults = searchResults;

    if (this.searchResults.length > 0 || this.numberToCall) {
      this.contactSearchDropdown?.open();
    } else {
      this.contactSearchDropdown?.close()
    }
  }

  protected async call(number: string) {

    this.searchQuery = '';

    this.searchQueryChanged();

    number = sanitizePhoneNumber(number);

    await this.phoneService.call(number, undefined, PhoneLineProvider.Linphone);
  }

  protected readonly drop: (call: Call) => Promise<void> = call => this.phoneService.drop(call);

  protected readonly cancel: (call: Call) => Promise<void> = call => this.phoneService.cancel(call);

  protected async addParticipant(call: Call) {
    await this.phoneService.addParticipant(call);
    this.modal?.dismiss();
  };

  protected updateSearchItemsPresenceInfo(presenceInfoList: PresenceInfo[]) {

    for (const searchItem of this.contactSearchItems.filter(searchItem => !!searchItem.username)) {

      const presenceInfo = presenceInfoList.find(presenceInfo => presenceInfo.username == searchItem.username);

      searchItem.presenceStatus = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : undefined;
    }
  }
}
