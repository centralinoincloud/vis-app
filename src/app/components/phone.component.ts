import {
  Component, computed,
  DestroyRef, effect,
  ElementRef,
  HostListener,
  model, ModelSignal,
  OnInit, signal,
  Signal, untracked,
  ViewChild, WritableSignal
} from '@angular/core';
import {KeyValuePipe, NgClass} from '@angular/common';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faArrowsSplitUpAndLeft,
  faArrowsTurnRight, faCheck,
  faDeleteLeft,
  faHashtag,
  faMobilePhone,
  faPhone,
  faRotateRight,
  faSearch, faSpinner,
  faSquarePhone,
  faTimes,
  faTrash, faUserSecret
} from "@fortawesome/free-solid-svg-icons";
import {TranslateModule} from "@ngx-translate/core";
import {NgbDropdown, NgbDropdownModule, NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {LongPressDirective} from "../directives/long-press.directive";
import {mergeMap, of} from "rxjs";
import {ContactSearchItem} from "../models/contact-search-item";
import {FormsModule} from "@angular/forms";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {NumberType} from "../models/number-type";
import {Recent} from "../models/recent";
import {DateTime} from "luxon";
import {RecentViewModel} from "../models/recent-view-model";
import {ModalService} from "../services/modal.service";
import {sanitizePhoneNumber, callNumberPattern, comparePhoneNumbers} from "../common/phone-number-utils";
import {TimePipe} from "../pipes/time.pipe";
import {User} from "../models/user";
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollViewport} from "@angular/cdk/scrolling";
import {NgSelectModule} from "@ng-select/ng-select";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {RecentsService} from "../services/recents.service";
import {CacheService} from "../services/cache.service";
import {AuthService} from "../services/auth.service";
import {PresenceStatus} from "../models/presence-status";
import {SearchService} from "../services/search.service";
import {ForwardMode} from "../models/forward-mode";
import {getParentByClassRecursive, getParentByIdRecursive} from "../common/dom-utils";
import {Line} from "../models/line";
import {Department} from "../models/department";
import {LineApiService} from "../services/line-api.service";
import {ToastService} from "../services/toast.service";
import {map} from "rxjs/operators";
import {phoneNumberPattern} from "../validators/phone-number-validator";
import {PhoneService} from "../services/phone.service";
import {PhoneLine} from "../models/phone-line";
import {PhoneBlf} from "../models/phone-blf";
import {PresenceService} from "../services/presence.service";
import {CallIconComponent} from "./ui/call-icon.component";
import {BlfStatus} from "../models/blf-status";
import {TauriService} from "../services/tauri.service";
import {PhoneLineStatus} from "../models/phone-line-status";
import {SettingsService} from "../services/settings.service";
import {presenceColor} from "../common/presence-utils";
import {ActivatedRoute} from "@angular/router";
import {SpinnersComponent} from "./ui/spinners.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    NgbTooltip,
    LongPressDirective,
    NgbDropdownModule,
    FormsModule,
    ItemCircleComponent,
    TimePipe,
    CdkFixedSizeVirtualScroll,
    CdkVirtualScrollViewport,
    CdkVirtualForOf,
    NgSelectModule,
    CallIconComponent,
    NgClass,
    KeyValuePipe,
    SpinnersComponent
  ],
  template: `
    <div class="d-flex h-100">
      <div class="phone-sidebar d-flex flex-column align-items-center border-md-end w-100">
        <div class="d-flex align-items-center w-100 px-3">
          <div class="d-flex align-items-center w-100 my-3 me-2">
            <div class="input-group">
              <div class="phone-search-icon border border-end-0 rounded-start-5 px-3 py-2">
                <fa-icon [icon]="fasSearch" />
              </div>
              <input #contactSearchInput class="form-control rounded-end-5" [(ngModel)]="searchQuery"
                     [placeholder]="'phone.search_or_call' | translate"
                     (keydown)="searchKeydown($event)" (paste)="onSearchQueryPaste($event)"/>
            </div>
            <div #contactSearchDropdown="ngbDropdown" ngbDropdown [container]="'body'" dropdownClass="contact-search-dropdown">
              <div ngbDropdownMenu style="max-height: 500px;"
                   [style.height]="((searchResults().length + (numberToCall() ? 1 : 0)) * 64) + 'px'">
                @if (numberToCall()) {
                  <div class="d-flex align-items-center w-100 p-2">
                    <span class="text-muted me-2">{{ 'common.do_call' | translate }}</span>
                    <span class="flex-grow-1 text-truncate fw-bold me-2">{{ numberToCall() }}</span>
                    <button class="btn btn-success rounded-circle me-2" [triggers]="'hover'"
                            [ngbTooltip]="'common.do_call' | translate" [placement]="'top'" [container]="'body'"
                            (click)="contactSearchDropdown.close(); sanitizeAndCall(numberToCall()!)"
                            [disabled]="activeLine?.status != lineStatus.Registered">
                      <fa-icon [icon]="fasPhone" />
                    </button>
                  </div>
                }
                <cdk-virtual-scroll-viewport itemSize="50" class="h-100" minBufferPx="500" maxBufferPx="500">
                  <div *cdkVirtualFor="let searchItem of searchResults(); let i = index"
                       class="search-item d-flex align-items-center w-100 px-2 py-1"
                       [class.border-top]="i > 0 || numberToCall()">
                    <div class="flex-grow-1 d-flex align-items-center minw-0 me-2">
                      <ui-item-circle [imageUrl]="searchItem.imageUrl" [text]="searchItem.name" size="sm" class="me-2"
                                      [dotColor]="presenceColor(searchItem.presenceStatus)" />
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
                            (click)="contactSearchDropdown.close(); sanitizeAndCall(searchItem.number)"
                            [disabled]="activeLine?.status != lineStatus.Registered">
                      <fa-icon [icon]="fasPhone" />
                    </button>
                  </div>
                </cdk-virtual-scroll-viewport>
              </div>
            </div>
          </div>
          <button class="btn rounded-circle btn-secondary" (click)="showKeypad = !showKeypad"
                  [ngbTooltip]="'call.keypad' | translate" [container]="'body'" [triggers]="'hover'"
                  [disabled]="activeLine?.status != lineStatus.Registered">
            <fa-icon [icon]="showKeypad ? fasTimes : fasHashtag" />
          </button>
        </div>
        @if (showKeypad) {
          <div class="d-flex justify-content-center call-number mb-4">
            <input [value]="number" class="form-control form-control-clear text-center me-3"
                   (beforeinput)="numberBeforeInput($event)" [placeholder]="'phone.type_number' | translate"
                   [disabled]="activeLine?.status != lineStatus.Registered"/>
            <button class="btn btn-clear" (click)="backspace()"
                    [disabled]="activeLine?.status != lineStatus.Registered">
              <fa-icon [icon]="fasDeleteLeft" />
            </button>
          </div>
          @for (r of [0, 1, 2]; track r) {
            <div class="d-flex mb-4">
              @for (n of [0, 1, 2]; track n) {
                <div [class.ms-4]="n > 0">
                  <button class="btn keypad-btn digit" (click)="keypadClick(r * 3 + n + 1)"
                          [disabled]="activeLine?.status != lineStatus.Registered">
                    <span class="d-block m-0 fs-4">{{ r * 3 + n + 1 }}</span>
                  </button>
                </div>
              }
            </div>
          }
          <div class="d-flex mb-4">
            @for (key of ['*', '0', '#']; track key; let k = $index) {
              <div [class.ms-4]="k > 0">
                <!--suppress HtmlUnknownAttribute -->
                <button longPress class="btn keypad-btn digit" (shortPress)="keypadClick(key)"
                        (longPress)="keypadLongPress(key)" [disabled]="activeLine?.status != lineStatus.Registered">
                  <span class="d-block m-0 fs-4">{{ key }}</span>
                  @if (key == '0') {
                    <small>+</small>
                  }
                </button>
              </div>
            }
          </div>
          <button class="btn keypad-btn call" (click)="call(this.number)"
                  [disabled]="activeLine?.status != lineStatus.Registered">
            <fa-icon [icon]="fasPhone" />
          </button>
        } @else {
          <div class="section-header d-flex justify-content-between border-top border-bottom w-100">
            <div class="px-3 py-2">{{ 'recents.recents' | translate }}</div>
            @if (recents().length > 0) {
              <button class="btn btn-secondary border-0 rounded-0 px-3" [triggers]="'hover'"
                      [ngbTooltip]="'recents.clear_recents' | translate" (click)="clearRecents()">
                <fa-icon [icon]="fasTrash" />
              </button>
            }
          </div>
          <div class="recents flex-grow-1 overflow-y-auto w-100">
            @if (recents().length > 0) {
              <cdk-virtual-scroll-viewport itemSize="108" class="w-100 h-100">
                <div *cdkVirtualFor="let recent of recents()"
                     class="recent d-flex align-items-center border-bottom px-3 py-2">
                  <div class="flex-grow-1 w-0 me-3">
                    <div class="d-flex align-items-center">
                      @if (recent.numberInfo) {
                        <ui-item-circle [text]="recent.numberInfo.name" [imageUrl]="recent.numberInfo.imageUrl"
                                        [dotColor]="presenceColor(recent.presenceStatus)" />
                      }
                      <div class="flex-grow-1 w-0" [class.ms-2]="recent.numberInfo">
                        @if (recent.numberInfo) {
                          <div class="text-truncate">{{ recent.numberInfo.name }}</div>
                        }
                        <div>
                          <fa-icon [icon]="recent.numberInfo?.type == numberType.Mobile ? fasMobilePhone
                                : recent.numberInfo?.type == numberType.Line ? fasHashtag
                                : recent.numberInfo?.type == numberType.Department ? fasArrowsSplitUpAndLeft : fasPhone"
                                   class="me-2" [class.small]="recent.numberInfo" />
                          <span [class.small]="recent.numberInfo">{{ recent.anonymous ? ('call.unknown_number' | translate) : recent.number }}</span>
                        </div>
                      </div>
                    </div>
                    <div class="d-flex align-items-center">
                      <ui-call-icon [type]="recent.type" [outcome]="recent.outcome" class="me-2" />
                      <div class="flex-grow-1 text-truncate minw-0 small">
                        @if (recent.duration) {
                          <span>{{ recent.duration | time }} - </span>
                        }
                        <span>{{
                            ('call.type.' + recent.type | translate)
                            + (!recent.outcome ? '' : ', ' + ('call.outcomes.' + recent.outcome | translate)).toLowerCase()
                          }}</span>
                      </div>
                    </div>
                    <div class="text-truncate text-muted small">
                      @if (recent.line) {
                        <span>{{ recent.line.number }} - </span>
                      }
                      <span>{{ recent.dateLabel }}</span>
                    </div>
                  </div>
                  <div class="d-flex flex-column gap-2">
                    <button class="btn btn-secondary rounded-circle" [triggers]="'hover'"
                            [ngbTooltip]="'common.do_call' | translate" (click)="repeat(recent)"
                            [disabled]="activeLine?.status != lineStatus.Registered">
                      <fa-icon [icon]="fasPhone" />
                    </button>
                  </div>
                </div>
              </cdk-virtual-scroll-viewport>
            } @else {
              <div class="d-flex align-items-center justify-content-center h-100">
                <h5>{{ 'recents.no_recent_calls' | translate }}</h5>
              </div>
            }
          </div>
          @if (anonymousCalls()) {
            <div class="d-flex align-items-center bg-warning-subtle border-top w-100">
              <div class="flex-grow-1 text-truncate small w-0 px-3 py-1">
                <fa-icon [icon]="fasUserSecret" class="me-2" />
                <span>{{ 'call.anonymous_enabled' | translate }}</span>
              </div>
              <div class="clickable px-3 py-1" [ngbTooltip]="'common.disable' | translate"
                   [triggers]="'hover'" [container]="'body'" (click)="disableAnonymousCalls()">
                <fa-icon [icon]="fasTimes" />
              </div>
            </div>
          }
          @if (activeLine?.status == lineStatus.Registered) {
            @if (activeLine && activeLine.forward) {
              <div class="d-flex align-items-center bg-success-subtle border-top w-100">
                <div class="flex-grow-1 text-truncate small w-0 px-3 py-1">
                  <fa-icon [icon]="fasArrowsTurnRight" class="me-2" />
                  <span>{{ 'lines.forward_to' | translate }} </span>
                  <span>
                @switch (activeLine.forward.mode) {
                  @case (forwardMode.Number) {
                    {{ activeLine.forward.number }}
                  }
                  @case (forwardMode.Line) {
                    {{ activeLine.forward.lineLabel }}
                  }
                  @case (forwardMode.Department) {
                    {{ activeLine.forward.departmentName }}
                  }
                  @case (forwardMode.VoiceMail) {
                    {{ 'voicemail.voicemail' | translate }}
                  }
                }
              </span>
                </div>
                <div class="clickable px-3 py-1" [ngbTooltip]="'common.disable' | translate"
                     [triggers]="'hover'" [container]="'body'" (click)="disableActiveLineForward()">
                  <fa-icon [icon]="fasTimes" />
                </div>
              </div>
            }
          }
          <div ngbDropdown #phoneDropdown="ngbDropdown" id="phoneDropdown" class="border-top clickable w-100 px-1"
               [autoClose]="false" (openChange)="phoneDropdownOpenChange($event)">
            <div ngbDropdownToggle>
              @if (registering() && newRegistration()) {
                <div class="px-3 py-2">
                  <ui-spinners />
                </div>
              } @else {
                <div class="d-flex align-items-center gap-3 px-2 py-1">
                  <fa-icon [icon]="fasSquarePhone"
                           [ngClass]="{ 'text-success': activeLine?.status == lineStatus.Registered,
                                  'text-secondary': activeLine?.status == lineStatus.Registering,
                                  'text-danger': activeLine?.status == lineStatus.NotRegistered }"
                           style="font-size: 1.5rem;" />
                  <div class="flex-grow-1 d-flex align-items-center justify-content-between gap3 w-0 pe-1">
                    <div class="text-truncate">{{ activeLine?.number }} - {{ activeLine?.name }}</div>
                    @if (activeLine?.status == lineStatus.Registering) {
                      <fa-icon [icon]="fasSpinner" [animation]="'spin'" />
                    }
                  </div>
                </div>
              }
            </div>
            <div ngbDropdownMenu class="phone-dropdown m-1 p-2" style="width: 95%">
              <div class="d-flex align-items-center mb-1 ms-1">
                <fa-icon [icon]="fasHashtag" class="me-2" />
                <span>{{ 'phone.phone_line' | translate }}</span>
              </div>
              <select [(ngModel)]="selectedLineNumber" class="phone-dropdown-select form-select w-100 mb-2">
                @for (line of selectLineOptions() | keyvalue: null; track line.key) {
                  <option [value]="line.key">{{ line.key }} - {{ line.value }}</option>
                }
              </select>
              <div class="d-flex align-items-center mb-1 ms-1">
                <fa-icon [icon]="fasPhone" class="me-2" />
                <span>{{ 'common.device' | translate }}</span>
              </div>
              <select [ngModel]="selectedPhoneLineId" (ngModelChange)="setActiveLine($event)"
                      class="phone-dropdown-select form-select w-100 mb-2" [disabled]="!activeLine">
                @for (phone of selectPhoneOptions(); track phone.phoneLineId) {
                  <option [value]="phone.phoneLineId">{{ phone.name }}</option>
                }
              </select>
              <div class="d-flex align-items-center mb-1 ms-1">
                <fa-icon [icon]="fasArrowsTurnRight" class="me-2" />
                <span>{{ 'lines.forward_to' | translate }}</span>
              </div>
              <select [(ngModel)]="activeLineForwardMode" (ngModelChange)="activeLineForwardModeChanged()"
                      class="phone-dropdown-select form-select w-100 mb-2" [disabled]="!activeLine">
                <option [value]="undefined">-</option>
                <option [value]="forwardMode.Number">{{ 'common.number' | translate }}</option>
                <option [value]="forwardMode.Line">{{ 'lines.line' | translate }}</option>
                <option [value]="forwardMode.Department">{{ 'departments.department' | translate }}</option>
                <option [value]="forwardMode.VoiceMail" [disabled]="!activeLine?.voiceMailId">
                  {{ 'voicemail.voicemail' | translate }}</option>
              </select>
              @switch (activeLineForwardMode) {
                @case (forwardMode.Number) {
                  <input [(ngModel)]="activeLineForwardNumber" style="width: 200px;"
                         [placeholder]="'common.number' | translate" class="form-control w-100 mb-2"/>
                }
                @case (forwardMode.Line) {
                  <ng-select [(ngModel)]="activeLineForwardLineId"
                             [appendTo]="'body'" [clearable]="false" class="phone-dropdown-select w-100 mb-2"
                             [placeholder]="'lines.line' | translate" style="width: 200px;">
                    @for (line of lines(); track line.id) {
                      <ng-option [value]="line.id" [disabled]="line.id == activeLine?.visLineId">
                        {{ line.number }} - {{ line.name }}</ng-option>
                    }
                  </ng-select>
                }
                @case (forwardMode.Department) {
                  <ng-select [(ngModel)]="activeLineForwardDepartmentId"
                             [appendTo]="'body'" class="phone-dropdown-select w-100 mb-2"
                             [placeholder]="'departments.department' | translate" style="width: 200px;">
                    @for (department of departments(); track department.id) {
                      <ng-option [value]="department.id">{{ department.name }}</ng-option>
                    }
                  </ng-select>
                }
              }
              <button class="btn btn-warning" (click)="reset()" [disabled]="registering()">
                <fa-icon [icon]="fasRotateRight" class="me-2" />
                <span>Reset</span>
              </button>
              @if (phoneLines().length > 0) {
                <button class="btn btn-danger ms-3" (click)="unregister(true)" [disabled]="registering()">
                  <fa-icon [icon]="fasTimes" class="me-2" />
                  <span>{{ 'phone.unregister' | translate }}</span>
                </button>
              } @else {
                <button class="btn btn-success ms-3" (click)="register()" [disabled]="registering()">
                  <fa-icon [icon]="fasCheck" class="me-2" />
                  <span>{{ 'phone.register' | translate }}</span>
                </button>
              }
            </div>
          </div>
        }
      </div>
      <div class="flex-grow-1 d-none d-md-block bg-body-subtle overflow-y-auto h-100 px-3 py-2 w-0">
        <div class="d-flex flex-wrap row-gap-2 h-fit">
          @if (activeLine) {
            @for (blf of activeLine.blfs; track i; let i = $index) {
              <div class="sip-blf position-relative d-flex align-items-center user-select-none rounded-3 px-2 py-1 w-100 w-lg-50"
                   [class.empty]="!blf.number" (click)="callBlf(blf)">
                @if (blf.number) {
                  @if (blf.presenceStatus) {
                    <div class="presence-dot position-absolute rounded-circle bg-{{ presenceColor(blf.presenceStatus) }}"></div>
                  }
                  <div class="status-badge text-center text-white overflow-hidden me-3"
                       [placement]="'top'" [container]="'body'" [triggers]="'hover'"
                       [style.background-color]="!blf.imageUrl ? blf.color : 'transparent'"
                       [ngClass]="{ 'busy': blf.status == blfStatus.Busy, 'ringing': blf.status == blfStatus.Ringing }"
                       [ngbTooltip]="!blf.presenceStatus ? undefined : ('presence.statuses.' + blf.presenceStatus.toLowerCase() | translate)">
                    @if (blf.imageUrl) {
                      <img [src]="blf.imageUrl"/>
                    } @else {
                      <span>{{ blf.initials }}</span>
                    }
                  </div>
                  <div class="text-truncate">{{ blf.label }}</div>
                } @else {
                  <div class="d-flex align-items-center w-100" style="height: 32px;">
                    <div class="border-bottom w-75"></div>
                  </div>
                }
              </div>
            }
          }
        </div>
      </div>
    </div>
  `
})
export class PhoneComponent implements OnInit {

  @ViewChild('contactSearchDropdown') protected readonly contactSearchDropdown?: NgbDropdown;

  @ViewChild('contactSearchInput') protected readonly contactSearchInput?: ElementRef<HTMLInputElement>;

  @ViewChild('phoneDropdown') protected readonly phoneDropdown?: NgbDropdown;

  protected readonly registering: Signal<boolean> = this.phoneService.registering;

  protected readonly newRegistration: Signal<boolean> = this.phoneService.newRegistration;

  protected readonly phoneLines: Signal<PhoneLine[]> = this.phoneService.lines;

  protected readonly selectLineOptions: Signal<{ [key: string]: string }> = computed<{ [key: string]: string }>(() => {

    const phoneLines: { [key: string]: string } = {};

    for (const phoneLine of this.phoneService.lines())
      phoneLines[phoneLine.number] = phoneLine.lineName

    return phoneLines;
  });

  protected readonly selectPhoneOptions: Signal<{ phoneLineId: string, name: string }[]> =
    computed<{ phoneLineId: string, name: string }[]>(() => {

      const selectedLineNumber = this.selectedLineNumber();

      return this.phoneService.lines().filter(phoneLine => phoneLine.number == selectedLineNumber)
        .map(phoneLine => ({phoneLineId: phoneLine.id, name: phoneLine.phoneModel}));
    });

  protected readonly selectedLineNumber: WritableSignal<string | undefined> = signal<string | undefined>(undefined);

  protected selectedPhoneLineId?: string;

  protected activeLine?: PhoneLine;

  protected readonly recents: Signal<RecentViewModel[]> = computed<RecentViewModel[]>(() => {

    const recents = this.recentsService.recents();

    const users = this.cacheService.users();

    const presenceInfoList = this.presenceService.presenceInfo();

    return recents
      .map(recent => ({
        ...recent,
        dateLabel: DateTime.fromSeconds(recent.time).toLocaleString(DateTime.DATETIME_SHORT)
      }))
      .sort((a, b) => a.time > b.time ? -1 : 1)
      .slice(0, 50)
      .map((recent: RecentViewModel) => {

        const user = users.find(user => recent.number == user.mainLineNumber
          || comparePhoneNumbers(recent.number, user.mobilePhone));

        recent.username = user?.username;
        recent.imageUrl = user?.imageUrl;

        if (!recent.username) {
          recent.presenceStatus = undefined;
        } else {

          const presenceInfo = presenceInfoList
            .find(presenceInfo => presenceInfo.username == recent.username);

          recent.presenceStatus = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : undefined;
        }

        return recent;
      });
  });

  protected number: string = '';

  protected showKeypad: boolean = false;

  protected contactSearchItems: Signal<ContactSearchItem[]> = computed(() => {

    const searchItems = this.searchService.contactSearchItems();

    const presenceInfoList = this.presenceService.presenceInfo();

    return searchItems.map(item => {

      if (!item.username) {
        item.presenceStatus = undefined;
      } else {

        const presenceInfo = presenceInfoList.find(presenceInfo => presenceInfo.username == item.username);

        item.presenceStatus = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : undefined;
      }

      return item;
    });
  });

  protected readonly searchQuery: ModelSignal<string> = model<string>('');

  protected searchResults: Signal<ContactSearchItem[]> = computed(() => {

    const searchItems = this.contactSearchItems();

    const searchQuery = this.searchQuery();

    return !searchQuery?.trim() ? searchItems : searchItems.filter(item =>
      item.searchString.toLowerCase().includes(searchQuery.trim().toLowerCase()));
  });

  protected numberToCall: Signal<string | null> = computed(() =>
    this.searchQuery().match(callNumberPattern) ? this.searchQuery() : null);

  protected readonly user: Signal<User | null> = this.authService.user;

  protected readonly lines: Signal<Line[]> = this.cacheService.lines;

  protected readonly departments: Signal<Department[]> = this.cacheService.departments;

  protected readonly anonymousCalls: Signal<boolean> = this.settingsService.anonymousCalls;

  protected activeLineForwardMode?: ForwardMode;

  protected activeLineForwardNumber?: string;

  protected activeLineForwardLineId?: number;

  protected activeLineForwardDepartmentId?: number;

  protected activeLineForwardVoiceMail?: boolean;

  protected readonly lineStatus = PhoneLineStatus;

  protected readonly numberType = NumberType;

  protected readonly blfStatus = BlfStatus;

  protected readonly presenceStatus = PresenceStatus;

  protected readonly forwardMode = ForwardMode;

  protected readonly presenceColor = presenceColor;

  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasSearch: IconDefinition = faSearch;
  protected readonly fasDeleteLeft: IconDefinition = faDeleteLeft;
  protected readonly fasMobilePhone: IconDefinition = faMobilePhone;
  protected readonly fasHashtag: IconDefinition = faHashtag;
  protected readonly fasArrowsSplitUpAndLeft: IconDefinition = faArrowsSplitUpAndLeft;
  protected readonly fasTrash: IconDefinition = faTrash;
  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasCheck: IconDefinition = faCheck;
  protected readonly fasSquarePhone: IconDefinition = faSquarePhone;
  protected readonly fasRotateRight: IconDefinition = faRotateRight;
  protected readonly fasArrowsTurnRight: IconDefinition = faArrowsTurnRight;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasUserSecret: IconDefinition = faUserSecret;

  constructor(private readonly activatedRoute: ActivatedRoute,
              private readonly phoneService: PhoneService,
              private readonly authService: AuthService,
              private readonly recentsService: RecentsService,
              private readonly cacheService: CacheService,
              private readonly presenceService: PresenceService,
              private readonly lineApiService: LineApiService,
              private readonly searchService: SearchService,
              private readonly modalService: ModalService,
              private readonly toastService: ToastService,
              private readonly tauriService: TauriService,
              private readonly settingsService: SettingsService,
              private readonly destroyRef: DestroyRef) {

    effect(() => {

      this.activeLine = this.phoneService.activeLine();

      this.selectedLineNumber.set(this.activeLine?.number);

      this.selectedPhoneLineId = this.activeLine?.id;

      this.updateActiveLineForwards();
    });

    effect(() => {

      const searchQuery = this.searchQuery();

      const searchResults = this.searchResults();

      const numberToCall = this.numberToCall();

      if (searchQuery.trim() && (searchResults.length > 0 || numberToCall?.trim())) {
        this.contactSearchDropdown?.open();
      } else {
        this.contactSearchDropdown?.close()
      }
    });

    effect(async () => {

      const selectedLineNumber = this.selectedLineNumber();

      await untracked(async () => {

        if (this.activeLine?.number == selectedLineNumber)
          return;

        const selectPhoneOptions = this.selectPhoneOptions();

        if (selectPhoneOptions.length > 0) {
          this.selectedPhoneLineId = selectPhoneOptions[0].phoneLineId;
          await this.phoneService.setActiveLine(this.selectedPhoneLineId);
        } else {
          this.selectedPhoneLineId = undefined;
        }
      });
    });
  }

  async ngOnInit() {

    if (!this.tauriService.isMobile)
      this.tauriService.getCliArgs().then(args => {

        const url = args.find(arg => arg.value?.startsWith('tel:'))?.value;

        if (url)
          this.handleOpenUrl(url).catch();
      });

    this.activatedRoute.queryParams.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async queryParams => {

        if ('url' in queryParams && queryParams['url'])
          await this.handleOpenUrl(queryParams['url'])
      }
    });
  }

  protected async handleOpenUrl(url: string) {

    this.searchQuery.set(sanitizePhoneNumber(url));

    await this.tauriService.show();

    await this.tauriService.focus();

    this.contactSearchInput?.nativeElement.focus();
  }

  protected onSearchQueryPaste(event: ClipboardEvent) {

    event.preventDefault();

    const pasted = event.clipboardData?.getData('text');

    const fixNumberPattern = /[-_()\\/\s.]/g;

    this.searchQuery.set(pasted?.replace(fixNumberPattern, '').match(callNumberPattern)
      ? pasted.replace(fixNumberPattern, '') : pasted ?? '');
  }

  protected keypadClick = (n: string | number) => this.number += n;

  protected keypadLongPress(n: string | number) {

    if (n == '0')
      this.number += '+';
  }

  protected backspace = () => this.number = this.number.substring(0, this.number.length - 1);

  protected numberBeforeInput(event: any) {

    event.preventDefault();

    if (event.inputType == "deleteContentBackward") {
      this.number = this.number.length > 0 ? this.number.slice(0, this.number.length - 1) : this.number;
      return;
    }

    this.number += sanitizePhoneNumber(event.data ?? '');
  }

  protected readonly sanitizeAndCall = (number: string) =>
    this.call(sanitizePhoneNumber(number));

  protected async call(number: string) {

    this.number = '';

    this.searchQuery.set('');

    await this.phoneService.call(number);
  }

  protected async callBlf(blf: PhoneBlf) {

    if (blf.number)
      await this.phoneService.call(blf.number);
  }

  protected readonly repeat = (recent: Recent) =>
    this.phoneService.call(recent.number);

  protected readonly clearRecents = () => this.modalService.confirm('recents.clear_recents',
    'recents.clear_recents_confirm', { accept: () => this.recentsService.clear() });

  protected async searchKeydown(event: KeyboardEvent) {

    const numberToCall = this.numberToCall();

    if (event.key != 'Enter' || !numberToCall)
      return;

    this.contactSearchInput?.nativeElement.blur();

    await this.sanitizeAndCall(numberToCall);
  }

  @HostListener('document:click', ['$event'])
  protected onClick(event: any) {

    if (this.phoneDropdown && !getParentByIdRecursive(event.target, 'phoneDropdown')
      && !getParentByClassRecursive(event.target, 'phone-dropdown-select'))
      this.phoneDropdown.close();
  }

  protected activeLineForwardModeChanged() {

    this.activeLineForwardVoiceMail = false;

    switch (this.activeLineForwardMode) {

      case ForwardMode.Number:
        this.activeLineForwardLineId = undefined;
        this.activeLineForwardDepartmentId = undefined;
        break;

      case ForwardMode.Line:
        this.activeLineForwardNumber = undefined;
        this.activeLineForwardDepartmentId = undefined;
        break;

      case ForwardMode.Department:
        this.activeLineForwardNumber = undefined;
        this.activeLineForwardLineId = undefined;
        break;

      case ForwardMode.VoiceMail:
        this.activeLineForwardVoiceMail = true;
        this.activeLineForwardNumber = undefined;
        this.activeLineForwardLineId = undefined;
        this.activeLineForwardDepartmentId = undefined;
        break;
    }
  }

  protected phoneDropdownOpenChange(open: boolean) {

    if (!open)
      this.updateActiveLine();
  }

  protected readonly disableAnonymousCalls = () => this.settingsService.toggleAnonymousCalls(false);

  protected disableActiveLineForward() {

    this.activeLineForwardMode = undefined;

    this.activeLineForwardModeChanged();

    this.updateActiveLine();
  }

  protected updateActiveLine() {

    this.selectedLineNumber.set(this.activeLine?.number);

    this.selectedPhoneLineId = this.activeLine?.id;

    if (!this.activeLine || !this.activeLine.visLineId
      || (this.activeLineForwardMode == this.activeLine.forward?.mode
        && this.activeLineForwardNumber == this.activeLine.forward?.number
        && this.activeLineForwardLineId == this.activeLine.forward?.lineId
        && this.activeLineForwardDepartmentId == this.activeLine.forward?.departmentId
        && this.activeLineForwardVoiceMail == this.activeLine.forward?.voiceMail))
      return;

    let forwardAll: boolean = false;

    switch (this.activeLineForwardMode) {

      case ForwardMode.Number:
        forwardAll = !!this.activeLineForwardNumber?.trim() && !!this.activeLineForwardNumber?.match(phoneNumberPattern);
        break;

      case ForwardMode.Line:
        forwardAll = !!this.activeLineForwardLineId;
        break;

      case ForwardMode.Department:
        forwardAll = !!this.activeLineForwardDepartmentId;
        break;
    }

    const patch: Partial<Line> = {
      forwardAll,
      forwardAllNumber: this.activeLineForwardNumber,
      forwardAllLineId: this.activeLineForwardLineId,
      forwardAllDepartmentId: this.activeLineForwardDepartmentId,
      forwardAllVoiceMail: this.activeLineForwardVoiceMail
    };

    this.lineApiService.getLine(this.activeLine.visLineId).pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(result => {

        if (!result.element) {
          this.toastService.error(result.error);
          return of(null);
        }

        return this.lineApiService.updateLine({...result.element, ...patch}).pipe(
          map(result2 => {

            if (!result2.element) {
              this.toastService.error(result2.error);
              return null;
            }

            return result2.element;
          })
        );
      })
    ).subscribe({
      next: () => this.phoneService.updateActiveLineForward(),
      error: () => {
        this.toastService.error();
        this.updateActiveLineForwards();
      }
    });
  }

  protected updateActiveLineForwards() {

    this.activeLineForwardMode = this.activeLine?.forward?.mode;
    this.activeLineForwardNumber = this.activeLine?.forward?.number;
    this.activeLineForwardLineId = this.activeLine?.forward?.lineId;
    this.activeLineForwardDepartmentId = this.activeLine?.forward?.departmentId;
    this.activeLineForwardVoiceMail = this.activeLine?.forward?.voiceMail;
  }

  protected readonly setActiveLine = (id: string) =>
    this.phoneService.setActiveLine(id);

  protected readonly register = () => this.phoneService.register(true);

  protected readonly unregister = (keepUnregistered: boolean = false) => this.phoneService.unregister(keepUnregistered);

  protected readonly reset = () => this.phoneService.reset();
}
