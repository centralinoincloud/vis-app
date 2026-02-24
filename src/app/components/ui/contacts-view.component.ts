import {
  Component,
  computed,
  input,
  InputSignal,
  model,
  ModelSignal,
  Signal,
  TrackByFunction, ViewChild
} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";
import {ItemCircleComponent} from "./item-circle.component";
import {
  faArrowsSplitUpAndLeft,
  faClipboard,
  faComment,
  faEnvelope,
  faHashtag, faInfoCircle,
  faMobilePhone,
  faPhone,
  faSearch,
  faTimes
} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {FormsModule} from "@angular/forms";
import {ContactViewModel} from "../../models/contact-view-model";
import {ContactViewModelType} from "../../models/contact-view-model-type";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {User} from "../../models/user";
import {Router, RouterLink} from "@angular/router";
import {DateTime} from "luxon";
import {AuthService} from "../../services/auth.service";
import {PresenceStatus} from "../../models/presence-status";
import {TimePipe} from "../../pipes/time.pipe";
import {NumberType} from "../../models/number-type";
import {PresenceService} from "../../services/presence.service";
import {CallIconComponent} from "./call-icon.component";
import {RecentsService} from "../../services/recents.service";
import {comparePhoneNumbers} from "../../common/phone-number-utils";
import {PresenceInfo} from "../../models/presence-info";
import {PhoneService} from "../../services/phone.service";
import {SplitViewComponent} from "./split-view.component";
import {presenceColor} from "../../common/presence-utils";

@Component({
  selector: 'ui-contacts-view',
  standalone: true,
  imports: [
    TranslateModule,
    ItemCircleComponent,
    FontAwesomeModule,
    FormsModule,
    NgbTooltip,
    TimePipe,
    CallIconComponent,
    RouterLink,
    SplitViewComponent
  ],
  template: `
    <ui-split-view #splitView [items]="filteredItems()" [itemSize]="57" [trackBy]="trackBy">
      @if (title() || showSearch()) {
        <ng-template #splitViewHeader>
          @if (title()) {
            <div class="d-flex align-items-center border-bottom">
              @if (icon()) {
                <fa-icon [icon]="icon()!" class="d-block text-center fs-5 mw-4 ms-3" />
              }
              <div class="flex-grow-1 text-truncate user-select-none fw-semibold w-0 p-3">
                {{ title()! | translate }}
              </div>
            </div>
          }
          @if (showSearch()) {
            <div class="input-group">
              <fa-icon [icon]="fasSearch" class="d-block input-group-text rounded-0 border-0 border-end mw-6 p-3" />
              <input [(ngModel)]="searchQuery" class="form-control form-control-clear rounded-0 p-3"
                     [placeholder]="'common.search' | translate"/>
              @if (searchQuery()) {
                <fa-icon [icon]="fasTimes" class="d-flex align-items-center input-group-text rounded-0 border-0 px-3 cursor-pointer"
                         (click)="clearSearch()" />
              }
            </div>
          }
        </ng-template>
      }
      <ng-template #splitViewListItem let-item>
        <div class="contact-item d-flex align-items-center h-100">
          <ui-item-circle [text]="item.name" [imageUrl]="item.imageUrl" [initials]="item.initials"
                          [color]="item.color" [size]="'sm'" class="ms-3"
                          [dotColor]="presenceColor(item.presenceStatus)" />
          <div class="flex-grow-1 w-0 px-3">
            <div class="text-truncate">{{ item.name }}</div>
            @if (item.company && item.company.toLowerCase() != item.name.toLowerCase()) {
              <div class="small text-muted text-truncate">{{ item.company }}</div>
            }
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailHeader let-item>
        <div class="contact-header d-flex align-items-center p-3">
          <ui-item-circle [text]="item.name" [imageUrl]="item.imageUrl ?? null" [initials]="item.initials"
                          [color]="item.color" [size]="'lg'" class="me-3"
                          [dotColor]="presenceColor(item.presenceStatus)" />
          <div class="flex-grow-1 minw-0">
            <div class="fs-5 text-truncate">{{ item.name }}</div>
            @if (item.company && item.company.toLowerCase() != item.name.toLowerCase()) {
              <div class="small text-muted text-truncate">{{ item.company }}</div>
            }
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailContent let-item>
        @if ((item.line && (item.type != itemType.User || item.userId != user()?.id))
             || (item.userId && item.userId != user()?.id)) {
          <div class="d-flex align-items-center border-bottom gap-3 p-3">
            @if (item.line && (item.type != itemType.User || item.userId != user()?.id)) {
              <button class="btn btn-secondary" (click)="call(item.line, item.name, item.imageUrl)">
                <fa-icon [icon]="fasPhone" class="me-2" />
                <span>{{ 'common.do_call' | translate }}</span>
              </button>
            }
            @if (item.userId && item.userId != user()?.id) {
              <button class="btn btn-secondary" (click)="chat(item.userId)">
                <fa-icon [icon]="fasComment" class="me-2" />
                <span>{{ 'chat.chat' | translate }}</span>
              </button>
            }
          </div>
        }
        <div class="flex-grow-1 minh-0 overflow-y-auto">
          @if (item.email) {
            <div class="d-flex align-items-center justify-content-between border-bottom px-3 py-2">
              <div class="d-flex align-items-center me-3">
                <fa-icon [icon]="fasEnvelope" class="text-center me-3" />
                <div class="d-flex flex-column">
                  <small class="text-muted lh-3">{{ 'common.email_address' | translate }}</small>
                  <span>{{ item.email }}</span>
                </div>
              </div>
              <div class="d-flex align-items-center">
                <button class="btn btn-secondary rounded-circle mw-5 me-2" [triggers]="'hover'"
                        [ngbTooltip]="'common.send_email' | translate" (click)="email(item.email)">
                  <fa-icon [icon]="fasEnvelope" />
                </button>
                <button class="btn btn-secondary rounded-circle mw-5" [triggers]="'hover'"
                        [ngbTooltip]="'common.copy' | translate" (click)="copy(item.email)">
                  <fa-icon [icon]="fasClipboard" />
                </button>
              </div>
            </div>
          }
          @if (item.phoneNumbers) {
            @for (phone of item.phoneNumbers; track phone) {
              <div class="d-flex align-items-center justify-content-between border-bottom px-3 py-2">
                <div class="d-flex align-items-center me-3">
                  <fa-icon [icon]="fasPhone" class="text-center me-3" />
                  <div class="d-flex flex-column">
                    <small class="text-muted lh-3">{{ 'phone.phone' | translate }}</small>
                    <span>{{ phone }}</span>
                  </div>
                </div>
                <div class="d-flex align-items-center">
                  <button class="btn btn-secondary rounded-circle mw-5 me-2" [triggers]="'hover'"
                          [ngbTooltip]="'common.do_call' | translate" (click)="call(phone, item.name, item.imageUrl)">
                    <fa-icon [icon]="fasPhone" />
                  </button>
                  <button class="btn btn-secondary rounded-circle mw-5" [triggers]="'hover'"
                          [ngbTooltip]="'common.copy' | translate" (click)="copy(phone)">
                    <fa-icon [icon]="fasClipboard" />
                  </button>
                </div>
              </div>
            }
          }
          @if (item.mobile) {
            <div class="d-flex align-items-center justify-content-between border-bottom px-3 py-2">
              <div class="d-flex align-items-center me-3">
                <fa-icon [icon]="fasMobilePhone" class="text-center me-3" />
                <div class="d-flex flex-column">
                  <small class="text-muted lh-3">{{ 'common.mobile' | translate }}</small>
                  <span>{{ item.mobile }}</span>
                </div>
              </div>
              <div class="d-flex align-items-center">
                <button class="btn btn-secondary rounded-circle mw-5 me-2" [triggers]="'hover'"
                        [ngbTooltip]="'common.do_call' | translate" (click)="call(item.mobile, item.name, item.imageUrl)">
                  <fa-icon [icon]="fasPhone" />
                </button>
                <button class="btn btn-secondary rounded-circle mw-5" [triggers]="'hover'"
                        [ngbTooltip]="'common.copy' | translate" (click)="copy(item.mobile)">
                  <fa-icon [icon]="fasClipboard" />
                </button>
              </div>
            </div>
          }
          @if (item.line) {
            <div class="d-flex align-items-center justify-content-between border-bottom px-3 py-2">
              <div class="d-flex align-items-center me-3">
                <fa-icon [icon]="fasHashtag" class="text-center me-3" />
                <div class="d-flex flex-column">
                  <small class="text-muted lh-3">{{ 'lines.line' | translate }}</small>
                  <span>{{ item.line }}</span>
                </div>
              </div>
              <div class="d-flex align-items-center">
                <button class="btn btn-secondary rounded-circle mw-5 me-2" [triggers]="'hover'"
                        [ngbTooltip]="'common.do_call' | translate" (click)="call(item.line, item.name, item.imageUrl)">
                  <fa-icon [icon]="fasPhone" />
                </button>
                <button class="btn btn-secondary rounded-circle mw-5" [triggers]="'hover'"
                        [ngbTooltip]="'common.copy' | translate" (click)="copy(item.line)">
                  <fa-icon [icon]="fasClipboard" />
                </button>
              </div>
            </div>
          }
          @if (item.answeringNumber) {
            <div class="d-flex align-items-center justify-content-between border-bottom px-3 py-2">
              <div class="d-flex align-items-center me-3">
                <fa-icon [icon]="fasArrowsSplitUpAndLeft" class="text-center me-3" />
                <div class="d-flex flex-column">
                  <small class="text-muted lh-3">{{ 'departments.department' | translate }}</small>
                  <span>{{ item.answeringNumber }}</span>
                </div>
              </div>
              <div class="d-flex align-items-center">
                <button class="btn btn-secondary rounded-circle mw-5 me-2" [triggers]="'hover'"
                        [ngbTooltip]="'common.do_call' | translate" (click)="call(item.answeringNumber, item.name, item.imageUrl)">
                  <fa-icon [icon]="fasPhone" />
                </button>
                <button class="btn btn-secondary rounded-circle mw-5" [triggers]="'hover'"
                        [ngbTooltip]="'common.copy' | translate" (click)="copy(item.answeringNumber)">
                  <fa-icon [icon]="fasClipboard" />
                </button>
              </div>
            </div>
          }
          @if (item.members && item.members.length > 0) {
            @if (item.answeringNumber) {
              <div class="section-header fw-bold border-bottom px-3 py-2">{{ 'lines.lines' | translate }}</div>
            }
            <div class="d-flex flex-wrap align-items-center justify-content-center py-1"
                 [class.border-bottom]="item.recents && item.recents.length > 0">
              @for (member of item.members; track member) {
                <div class="p-3" style="width: 130px;">
                  <div class="member d-flex flex-column align-items-center justify-content-center mb-1"
                       [ngbTooltip]="'common.do_call' | translate" [triggers]="'hover'" (click)="call(member.line!, member.name, member.imageUrl)">
                    <ui-item-circle [text]="member.name" [imageUrl]="member.imageUrl" [initials]="member.initials"
                                    [color]="member.color" size="xxxl" class="mb-3"
                                    [dotColor]="presenceColor(member.presenceStatus)" />
                    <div class="text-truncate text-center w-100">{{ member.name }}</div>
                  </div>
                  <div class="d-flex align-items-center justify-content-center p-md-0">
                    <button class="btn btn-secondary me-2 mt-3" [routerLink]="['/users']"
                            [queryParams]="{ userId: member.userId, lineId: member.lineId }">
                      <fa-icon [icon]="fasInfoCircle" class="me-2" />
                      <span>{{ 'Info' }}</span>
                    </button>
                  </div>
                </div>
              }
            </div>
          }
          @if (item.recents && item.recents.length > 0) {
            <div class="section-header fw-bold border-bottom px-3 py-2">
              {{ 'recents.recent_calls' | translate }}</div>
            @for (recent of item.recents; track recent.id) {
              <div class="d-flex align-items-center border-bottom gap-3 px-3 py-2">
                <div>
                  <div>
                    <fa-icon [icon]="recent.numberInfo?.type == numberType.Mobile ? fasMobilePhone
                           : recent.numberInfo?.type == numberType.Line ? fasHashtag
                           : recent.numberInfo?.type == numberType.Department ? fasArrowsSplitUpAndLeft : fasPhone"
                             class="me-2" />
                    <span>{{ recent.anonymous ? ('call.unknown_number' | translate) : recent.number }}</span>
                  </div>
                  <div class="small">{{ recent.dateLabel }}</div>
                </div>
                <div class="flex-grow-1 w-0"></div>
                <div class="d-flex flex-column align-items-end">
                  <div class="d-flex align-items-center">
                    <ui-call-icon [type]="recent.type" [outcome]="recent.outcome" class="me-2" />
                    <div class="flex-grow-1 text-truncate minw-0 small">
                      @if (recent.duration) {
                        <span>{{ recent.duration | time }} - </span>
                      }
                      <span>{{ ('call.type.' + recent.type | translate) + (!recent.outcome ? '' : ', '
                        + ('call.outcomes.' + recent.outcome | translate)).toLowerCase() }}</span>
                    </div>
                  </div>
                  @if (recent.line) {
                    <div class="text-muted small">{{ recent.line.number }} - {{ recent.line.name }}</div>
                  }
                </div>
              </div>
            }
          }
        </div>
      </ng-template>
    </ui-split-view>
  `
})
export class ContactsViewComponent {

  @ViewChild('splitView') splitViewComponent?: SplitViewComponent<ContactViewModel>;

  readonly inputItems: InputSignal<ContactViewModel[]> = input<ContactViewModel[]>([], { alias: 'items' });

  readonly showSearch: InputSignal<boolean> = input<boolean>(true);

  readonly title: InputSignal<string | undefined> = input<string | undefined>(undefined);

  readonly icon: InputSignal<IconDefinition | undefined> = input<IconDefinition | undefined>(undefined);

  protected readonly items: Signal<ContactViewModel[]> = computed<ContactViewModel[]>(() => {

    const presenceInfo = this.presenceService.presenceInfo();

    return this.inputItems().map(item => ({
      ...item,
      presenceStatus: this.getPresenceStatus(item, presenceInfo) ?? undefined,
      members: item.members?.map(member => ({
        ...member,
        presenceStatus: this.getPresenceStatus(member, presenceInfo) ?? undefined,
      }))
    }));
  });

  protected readonly filteredItems: Signal<ContactViewModel[]> = computed<ContactViewModel[]>(() => {

    const searchQuery = this.searchQuery();

    let items = this.items();

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const results: ContactViewModel[] = [];

      for (const item of items) {
        // If the group/department name matches, include the whole group
        if (item.name.toLowerCase().includes(query)
            || item.company?.toLowerCase().includes(query)
            || item.answeringNumber?.toLowerCase().includes(query)) {
          results.push(item);
        } else if (item.members) {
          // Otherwise, find matching lines and add them as individual items
          // Search by line number or line name (member.name contains "number - name")
          const matchingMembers = item.members.filter(member =>
            member.name.toLowerCase().includes(query)
            || member.line?.toLowerCase().includes(query)
          );
          // Add each matching line as a standalone item (not inside a group)
          results.push(...matchingMembers);
        }
      }

      items = results;
    }

    return items.sort((a, b) => a.name > b.name ? 1 : -1);
  });

  protected readonly trackBy: TrackByFunction<ContactViewModel> = (_, item) => item.id;

  protected readonly searchQuery: ModelSignal<string> = model<string>('');

  protected readonly user: Signal<User | null> = this.authService.user;

  protected readonly itemType = ContactViewModelType;

  protected readonly presenceStatus = PresenceStatus;

  protected readonly numberType = NumberType;

  protected readonly presenceColor = presenceColor;

  protected readonly fasSearch: IconDefinition = faSearch;
  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasMobilePhone: IconDefinition = faMobilePhone;
  protected readonly fasComment: IconDefinition = faComment;
  protected readonly fasEnvelope: IconDefinition = faEnvelope;
  protected readonly fasHashtag: IconDefinition = faHashtag;
  protected readonly fasArrowsSplitUpAndLeft: IconDefinition = faArrowsSplitUpAndLeft;
  protected readonly fasClipboard: IconDefinition = faClipboard;
  protected readonly fasInfoCircle: IconDefinition = faInfoCircle;
  protected readonly fasTimes: IconDefinition = faTimes;

  constructor(private readonly router: Router,
              private readonly recentsService: RecentsService,
              private readonly presenceService: PresenceService,
              private readonly authService: AuthService,
              private readonly phoneService: PhoneService) {}

  protected readonly call = (number: string, name?: string, imageUrl?: string) =>
    this.phoneService.call(number, name ? { name, imageUrl } : undefined);

  protected readonly chat = (userId: number) =>
    this.router.navigate(['/chat'], { queryParams: { user_id: userId } });

  protected readonly email = (email: string) =>
    location.href = `mailto:${email}`;

  protected readonly copy = (value: string) =>
    navigator.clipboard.writeText(value);

  protected clearSearch() {
    this.searchQuery.set('');
    this.splitViewComponent?.setSelectedItem(null);
  }

  selectItem(item: ContactViewModel) {

    item.recents = this.recentsService.recents().filter(recent =>
      (item.phoneNumbers ?? []).find(phoneNumber => comparePhoneNumbers(recent.number, phoneNumber))
      || (item.mobile && comparePhoneNumbers(recent.number, item.mobile))
      || (item.line && comparePhoneNumbers(recent.number, item.line))
      || (item.answeringNumber && comparePhoneNumbers(recent.number, item.answeringNumber))
    ).map(recent => ({
      ...recent,
      dateLabel: DateTime.fromSeconds(recent.time).toLocaleString(DateTime.DATETIME_SHORT)
    }));

    this.splitViewComponent?.setSelectedItem(item);
  }

  private getPresenceStatus(item: ContactViewModel, presenceInfoList: PresenceInfo[]): PresenceStatus | null {

    if (item.username) {

      const presenceInfo = presenceInfoList.find(presenceInfo => presenceInfo.username == item.username);

      if (presenceInfo)
        return this.presenceService.getComputedPresenceStatus(presenceInfo);
    }

    return null;
  }
}
