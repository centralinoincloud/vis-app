import {
  Component, CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef, effect,
  ElementRef,
  OnInit, Signal, untracked,
  ViewChild
} from '@angular/core';
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faArrowLeft,
  faArrowRight, faArrowsSplitUpAndLeft,
  faHashtag,
  faMobilePhone,
  faPhone, faPhoneSlash, faRightLeft, faSearch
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
import {sanitizePhoneNumber, callNumberPattern} from "../../common/phone-number-utils";
import {SpinnersComponent} from "../ui/spinners.component";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {PresenceStatus} from "../../models/presence-status";
import {SearchService} from "../../services/search.service";
import {PhoneService} from "../../services/phone.service";
import {CallStatus} from "../../models/call-status";
import {PhoneLine} from "../../models/phone-line";
import {ElapsedPipe} from "../../pipes/elapsed.pipe";
import {PresenceInfo} from "../../models/presence-info";
import {PresenceService} from "../../services/presence.service";
import {CallIconComponent} from "../ui/call-icon.component";
import {CallType} from "../../models/call-type";
import {AsyncPipe} from "@angular/common";
import {ModalComponent} from "../ui/modal.component";
import {presenceColor} from "../../common/presence-utils";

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
    <ui-modal #modal [title]="'call.transfer_call' | translate" [icon]="fasRightLeft" [footer]="false">
      <modal-body>
        @if (loading) {
          <div class="d-flex justify-content-center p-3">
            <ui-spinners />
          </div>
        } @else {
          <div class="d-flex flex-column align-items-center w-100 p-3">
            @if (newCall) {
              <div class="d-flex align-items-center" style="max-width: 500px;">
                <div class="d-flex flex-column me-3">
                  <div class="d-flex align-items-center">
                    @if (newCall.numberInfo) {
                      <ui-item-circle [imageUrl]="newCall.numberInfo.imageUrl"
                                      [text]="newCall.numberInfo.name" class="me-2" />
                    }
                    <div class="d-flex flex-column" style="max-width: 300px;">
                      @if (newCall.numberInfo) {
                        <span class="text-truncate">{{ newCall.numberInfo.name }}</span>
                      }
                      <div class="d-flex align-items-center">
                        <ui-call-icon [type]="newCall.type" class="me-2" />
                        <div class="flex-grow-1 text-truncate minw-0" [class.small]="newCall.numberInfo">
                          @if (newCall.numberInfo && newCall.startTime) {
                            <span>{{ newCall.startTime | elapsed | async | time }} - </span>
                          }
                          <span>{{ newCall.line.number }}</span>
                          <fa-icon [icon]="newCall.type == callType.Incoming ? fasArrowLeft : fasArrowRight"
                                   class="small mx-1" />
                          <span>{{ newCall.anonymous ? ('call.unknown_number' | translate) : newCall.number }}</span>
                        </div>
                      </div>
                      @if (!newCall.numberInfo && newCall.startTime) {
                        <small>{{ newCall.startTime | elapsed | async | time }}</small>
                      }
                    </div>
                  </div>
                </div>
                @if (newCall.status == callStatus.Established) {
                  <button class="btn btn-primary rounded-circle me-2" (click)="transfer(); modal.dismiss();"
                          [ngbTooltip]="'call.transfer' | translate" [triggers]="'hover'">
                    <fa-icon [icon]="fasArrowRight" />
                  </button>
                  <button class="btn btn-danger rounded-circle" (click)="drop(); modal.dismiss();"
                          [ngbTooltip]="'call.drop' | translate" [triggers]="'hover'">
                    <fa-icon [icon]="fasPhoneSlash" />
                  </button>
                }
                @if (newCall.status == callStatus.Establishing || newCall.status == callStatus.Initial) {
                  <ui-spinners class="me-3" />
                  <button class="btn btn-danger rounded-circle" (click)="cancel(); modal.dismiss();"
                          [ngbTooltip]="'common.cancel' | translate" [triggers]="'hover'">
                    <fa-icon [icon]="fasPhoneSlash" />
                  </button>
                }
              </div>
            } @else {
              <div class="d-flex align-items-center" style="width: 400px;">
                <div class="input-group">
                  <div class="phone-search-icon border border-end-0 rounded-start-5 px-3 py-2">
                    <fa-icon [icon]="fasSearch" />
                  </div>
                  <input #contactSearchInput class="form-control rounded-end-5" [(ngModel)]="searchQuery"
                         (ngModelChange)="searchQueryChanged()" [placeholder]="'phone.search_or_call' | translate"
                         (keydown)="searchKeydown($event)" (paste)="onSearchQueryPaste($event)"/>
                </div>
                <div #contactSearchDropdown="ngbDropdown" ngbDropdown [container]="'body'"
                     dropdownClass="transfer-contact-search-dropdown">
                  <div ngbDropdownMenu style="max-height: 500px;"
                       [style.height]="((searchResults.length + (numberToCall ? 1 : 0)) * 64) + 'px'">
                    @if (numberToCall) {
                      <div class="d-flex align-items-center w-100 p-2">
                        <span class="text-muted me-2">{{ 'common.do_call' | translate }}</span>
                        <span class="flex-grow-1 text-truncate fw-bold me-2">{{ numberToCall }}</span>
                        <button class="btn btn-success rounded-circle me-2" [triggers]="'hover'"
                                [ngbTooltip]="'common.do_call' | translate" [placement]="'top'" [container]="'body'"
                                (click)="contactSearchDropdown.close(); call(numberToCall)">
                          <fa-icon [icon]="fasPhone" />
                        </button>
                        <button class="btn btn-primary rounded-circle" [triggers]="'hover'"
                                [ngbTooltip]="'call.transfer' | translate" [placement]="'top'" [container]="'body'"
                                (click)="contactSearchDropdown.close(); blindTransfer(numberToCall)">
                          <fa-icon [icon]="fasArrowRight" />
                        </button>
                      </div>
                    }
                    <cdk-virtual-scroll-viewport itemSize="50" class="h-100" minBufferPx="500" maxBufferPx="500">
                      <div *cdkVirtualFor="let searchItem of searchResults; let i = index"
                           class="search-item d-flex align-items-center w-100 px-2 py-1"
                           [class.border-top]="i > 0 || numberToCall">
                        <div class="flex-grow-1 d-flex align-items-center minw-0 me-2">
                          <ui-item-circle [imageUrl]="searchItem.imageUrl" [text]="searchItem.name" size="sm"
                                          class="me-2" [dotColor]="presenceColor(searchItem.presenceStatus)" />
                          <div class="d-flex flex-column text-truncate">
                            <span style="line-height: 1.25rem;">{{ searchItem.name }}</span>
                            <div style="line-height: 1.25rem;">
                              <fa-icon [icon]="searchItem.type == numberType.Mobile ? fasMobilePhone
                             : searchItem.type == numberType.Line ? fasHashtag
                             : searchItem.type == numberType.Department ? fasArrowsSplitUpAndLeft : fasPhone"
                                       class="text-muted small me-2" />
                              <small class="text-muted">{{ searchItem.number }}</small>
                            </div>
                          </div>
                        </div>
                        <button class="btn btn-success rounded-circle me-2" [triggers]="'hover'"
                                [ngbTooltip]="'common.do_call' | translate" [placement]="'top'" [container]="'body'"
                                (click)="contactSearchDropdown.close(); call(searchItem.number)">
                          <fa-icon [icon]="fasPhone" />
                        </button>
                        <button class="btn btn-primary rounded-circle" [triggers]="'hover'"
                                [ngbTooltip]="'call.transfer' | translate" [placement]="'top'" [container]="'body'"
                                (click)="contactSearchDropdown.close(); blindTransfer(searchItem.number)">
                          <fa-icon [icon]="fasArrowRight" />
                        </button>
                      </div>
                    </cdk-virtual-scroll-viewport>
                  </div>
                </div>
              </div>
            }
          </div>
        }
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class TransferModalComponent implements OnInit {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  @ViewChild('contactSearchInput') protected readonly contactSearchInput?: ElementRef<HTMLInputElement>;

  @ViewChild('contactSearchDropdown') protected readonly contactSearchDropdown?: NgbDropdown;

  callToTransfer!: Call;

  protected loading: boolean = false;

  protected newCall?: Call;

  protected contactSearchItems: ContactSearchItem[] = [];

  protected searchQuery: string = '';

  protected searchResults: ContactSearchItem[] = [];

  protected numberToCall: string | null = null;

  protected readonly lines: Signal<PhoneLine[]> = this.phoneService.lines;

  protected readonly numberType = NumberType;

  protected readonly callType = CallType;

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
  protected readonly fasRightLeft: IconDefinition = faRightLeft;

  constructor(private readonly presenceService: PresenceService,
              private readonly searchService: SearchService,
              private readonly phoneService: PhoneService,
              private readonly destroyRef: DestroyRef) {

    effect(() => this.updateSearchItemsPresenceInfo(this.presenceService.presenceInfo()));

    effect(() => {

      const call = this.phoneService.calls().find(call => call.id == this.newCall?.id);

      if (call)
        this.newCall = {...call};
    });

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

  ngOnInit() {

    this.phoneService.onCallTerminated.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: call => {

        if ([this.callToTransfer.id, this.newCall?.id].includes(call.id))
          this.modal?.dismiss();
      }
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

    this.loading = true;

    await this.phoneService.call(number);

    this.newCall = await this.findNewCall(number);

    this.loading = false;
  }

  protected async drop() {

    if (this.newCall)
      await this.phoneService.drop(this.newCall);
  }

  protected async cancel() {

    if (this.newCall)
      await this.phoneService.cancel(this.newCall);
  }

  protected async transfer() {

    if (!this.newCall)
      return;

    await this.phoneService.transfer(this.callToTransfer, this.newCall);
  }

  protected async blindTransfer(number: string) {

    this.searchQuery = '';

    this.searchQueryChanged();

    number = sanitizePhoneNumber(number);

    await this.phoneService.blindTransfer(this.callToTransfer, number);
  }

  protected updateSearchItemsPresenceInfo(presenceInfoList: PresenceInfo[]) {

    for (const searchItem of this.contactSearchItems.filter(searchItem => !!searchItem.username)) {

      const presenceInfo = presenceInfoList.find(presenceInfo => presenceInfo.username == searchItem.username);

      searchItem.presenceStatus = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : undefined;
    }
  }

  private findNewCall(number: string, retry = 10): Promise<Call | undefined> {

    return new Promise<Call | undefined>(resolve => {

      if (retry < 1) {
        resolve(undefined);
        return;
      }

      setTimeout(async () => {

        const call = this.phoneService.calls().find(call => call.number == number);

        if (call) {
          resolve(call);
        } else {
          await this.findNewCall(number, retry - 1);
        }
      }, 100);
    });
  }
}
