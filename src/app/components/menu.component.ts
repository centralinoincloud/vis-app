import {Component, DestroyRef, effect, OnInit, Signal, untracked} from '@angular/core';
import {MenuItem} from "../models/menu-item";
import {
  faAddressBook,
  faBolt,
  faBug,
  faCodeBranch,
  faCog,
  faComment,
  faEllipsis,
  faHashtag,
  faMicrophoneLines,
  faMobilePhone,
  faPhone,
  faSitemap,
  faUsers,
  faVoicemail
} from "@fortawesome/free-solid-svg-icons";
import {NgbDropdown, NgbDropdownItem, NgbDropdownMenu, NgbDropdownToggle, NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {TranslateModule} from "@ngx-translate/core";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {NavigationEnd, Router, RouterLink, RouterLinkActive} from "@angular/router";
import {filter} from "rxjs";
import {User} from "../models/user";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {AuthService} from "../services/auth.service";
import {PresenceStatus} from "../models/presence-status";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {ModalService} from "../services/modal.service";
import {FeedbackModalComponent} from "./modals/feedback-modal.component";
import {faStar} from '@fortawesome/free-regular-svg-icons';
import {PhoneService} from "../services/phone.service";
import {PresenceService} from "../services/presence.service";
import {UserRole} from "../models/user-role";
import {LayoutService} from "../services/layout.service";
import {presenceColor} from "../common/presence-utils";
import {isDev, isMobile} from "../common/tauri-utils";
import {SettingsService} from "../services/settings.service";

@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [
    NgbTooltip,
    TranslateModule,
    FontAwesomeModule,
    RouterLink,
    RouterLinkActive,
    ItemCircleComponent,
    NgbDropdown,
    NgbDropdownToggle,
    NgbDropdownMenu,
    NgbDropdownItem
  ],
  template: `
    <div class="d-flex flex-md-column justify-content-md-between overflow-hidden h-100">
      @for (items of [itemsTop, itemsBottom]; track i; let i = $index) {
        <div class="d-flex flex-md-column p-md-2 menu-section" [class.flex-grow-1]="i == 0">
          @if (i == 0 && user()) {
            <div class="menu-item profile d-flex align-items-center justify-content-center flex-column
               rounded-md-circle py-2 px-2 py-md-1 px-md-1 mb-md-1"
                 [class.no-show-calls]="!showCalls()" [ngbTooltip]="'users.my_profile' | translate"
                 [triggers]="'hover'" [placement]="'right'" [container]="'body'" [routerLink]="['/my-profile']">
              <div class="position-relative">
                <ui-item-circle [text]="user()!.firstName + ' ' + user()!.lastName"
                                [imageUrl]="user()!.imageUrl ?? null" />
                <div class="profile-status position-absolute rounded-circle bg-{{ presenceColor(userPresenceStatus) }}"></div>
              </div>
              <div class="d-md-none text-center text-muted w-100"
                   style="font-size: .75rem;">{{ 'users.profile' | translate }}</div>
            </div>
          }
          @if (i == 1) {
            <div [ngbTooltip]="'feedback.feedback' | translate" [triggers]="'hover'" [placement]="'right'"
                 [container]="'body'" (click)="openFeedbackModal(); hideCalls(); moreDropdown.close()"
                 class="menu-item d-none d-md-flex align-items-center justify-content-center
                    flex-column rounded-md py-2 px-2 py-md-1 px-md-1 mb-md-1">
              <fa-icon [icon]="farStar" />
              <div class="d-md-none text-truncate text-center text-muted"
                   style="font-size: .75rem;">{{ 'feedback.feedback' | translate }}</div>
            </div>
            @if (showDebugEnabled()) {
              <div [ngbTooltip]="'Debug'" [triggers]="'hover'" [placement]="'right'"
                   [container]="'body'" (click)="setShowDebug(true)"
                   class="menu-item d-none d-md-flex align-items-center justify-content-center
                    flex-column rounded-md py-2 px-2 py-md-1 px-md-1 mb-md-1">
                <fa-icon [icon]="fasBug" />
                <div class="d-md-none text-truncate text-center text-muted w-100"
                     style="font-size: .75rem;">Debug</div>
              </div>
            }
            <div #moreDropdown="ngbDropdown" ngbDropdown class="menu-item more-menu-item"
                 [container]="'body'" [placement]="'top-start'" [dropdownClass]="'more-dropdown'">
              <div ngbDropdownToggle class="d-flex d-md-none align-items-center justify-content-center
                    flex-column rounded-md after-d-none h-100 py-2 px-2">
                <fa-icon [icon]="fasEllipsis" />
                <div class="d-md-none text-center text-muted w-100"
                     style="font-size: .75rem;">{{ 'common.more' | translate }}</div>
              </div>
              <div ngbDropdownMenu>
                <div class="overlay" (click)="moreDropdown.close()"></div>
                <div class="panel bg-body border-top rounded-top-3 overflow-hidden w-100 pb-2">
                  <div class="grabby d-flex justify-content-center py-2" (click)="moreDropdown.close()">
                    <div class="grabby-pill rounded-pill"></div>
                  </div>
                  <div class="d-flex flex-wrap">
                    @for (items of [itemsTop, itemsBottom]; track i; let i = $index) {
                      @for (item of items; track item) {
                        @if (item.breakpoint) {
                          @if (i == 1) {
                            <div class="w-25 p-2">
                              <div (click)="openFeedbackModal(); hideCalls(); moreDropdown.close()"
                                   class="d-flex flex-column justify-content-center selectable
                                 rounded text-center aspect-ratio-1 px-1">
                                <fa-icon [icon]="farStar" [size]="'2xl'" class="mb-2" />
                                <div class="d-md-none user-select-none text-muted w-100"
                                     style="font-size: .65rem; line-height: 1.1;">{{ 'feedback.feedback' | translate }}</div>
                              </div>
                            </div>
                            @if (showDebugEnabled()) {
                              <div class="w-25 p-2">
                                <div (click)="setShowDebug(true); moreDropdown.close()"
                                     class="d-flex flex-column justify-content-center selectable
                                 rounded text-center aspect-ratio-1 px-1">
                                  <fa-icon [icon]="fasBug" [size]="'2xl'" class="mb-2" />
                                  <div class="d-md-none user-select-none text-muted w-100"
                                       style="font-size: .65rem; line-height: 1.1;">Debug</div>
                                </div>
                              </div>
                            }
                          }
                          @if ((!item.roles || (user() && item.roles.includes(user()!.role))) && !mobileExcludedKeys.includes(item.key)) {
                            <div class="w-25 p-2">
                              <div [routerLink]="item.route" [routerLinkActive]="'active'"
                                   (click)="hideCalls(); moreDropdown.close()"
                                   class="d-flex flex-column justify-content-center selectable
                                 rounded text-center aspect-ratio-1 px-1">
                                <fa-icon [icon]="item.icon" [size]="'2xl'" class="mb-2" />
                                <div class="d-md-none user-select-none text-muted w-100"
                                     style="font-size: .65rem; line-height: 1.1;">{{ item.label | translate }}</div>
                              </div>
                            </div>
                          }
                        }
                      }
                    }
                  </div>
                </div>
              </div>
            </div>
          }
          @for (item of items; track item) {
            @if (!item.roles || (user() && item.roles.includes(user()!.role))) {
              <div [routerLink]="item.route" routerLinkActive="active" [triggers]="'hover'" [placement]="'right'"
                   [ngbTooltip]="item.label | translate" [container]="'body'" (click)="hideCalls()"
                   class="menu-item d{{ item.breakpoint ? '-' + item.breakpoint : '' }}-flex flex-column
                    align-items-center justify-content-center text-center rounded-md
                    py-2 px-2 py-md-1 px-md-1 mb-md-1" [class.d-none]="item.breakpoint"
                   [class.no-show-calls]="!showCalls()" [class.phone-menu-item]="item.key == 'phone'">
                <fa-icon [icon]="item.icon" [class.text-success]="item.key == 'phone'" />
                <div class="d-md-none text-center text-muted w-100"
                     style="font-size: .75rem;">{{ item.label | translate }}</div>
              </div>
              @if (item.key == 'phone' && i == 0) {
                <!-- Mobile: Rubriche dropdown with overlay -->
                <div #directoryDropdown="ngbDropdown" ngbDropdown class="menu-item d-md-none directory-menu-item"
                     [container]="'body'" [placement]="'top-start'" [dropdownClass]="'directory-dropdown'"
                     [class.active]="isDirectoryActive()">
                  <div ngbDropdownToggle class="d-flex align-items-center justify-content-center
                        flex-column rounded-md after-d-none h-100 py-2 px-2"
                       [class.no-show-calls]="!showCalls()">
                    <fa-icon [icon]="fasAddressBook" />
                    <div class="text-center text-muted w-100"
                         style="font-size: .75rem;">
                      {{ 'menu.directories' | translate }}
                    </div>
                  </div>
                  <div ngbDropdownMenu>
                    <div class="overlay" (click)="directoryDropdown.close()"></div>
                    <div class="panel bg-body border-top rounded-top-3 overflow-hidden w-100 pb-2">
                      <div class="grabby d-flex justify-content-center py-2" (click)="directoryDropdown.close()">
                        <div class="grabby-pill rounded-pill"></div>
                      </div>
                      <div class="d-flex flex-wrap">
                        @for (dirItem of directoryItems; track dirItem) {
                          @if (dirItem.key != 'device_contacts' || isMobile) {
                            <div class="w-25 p-2">
                              <div [routerLink]="dirItem.route" [routerLinkActive]="'active'"
                                   (click)="hideCalls(); directoryDropdown.close()"
                                   class="d-flex flex-column justify-content-center selectable
                                     rounded text-center aspect-ratio-1 px-1">
                                <fa-icon [icon]="dirItem.icon" [size]="'2xl'" class="mb-2" />
                                <div class="user-select-none text-muted w-100"
                                     style="font-size: .65rem; line-height: 1.1;">{{ dirItem.label | translate }}</div>
                              </div>
                            </div>
                          }
                        }
                      </div>
                    </div>
                  </div>
                </div>
                <!-- Desktop: Rubriche dropdown -->
                <div #dirDropdownDesktop="ngbDropdown" ngbDropdown class="menu-item d-none d-md-flex"
                     [container]="'body'" placement="end-top" [class.active]="isDirectoryActive()">
                  <div ngbDropdownToggle [ngbTooltip]="'menu.directories' | translate" [triggers]="'hover'"
                       [placement]="'right'" [container]="'body'"
                       class="d-flex align-items-center justify-content-center cursor-pointer
                        flex-column rounded-md after-d-none w-100 h-100 py-md-1 px-md-1 mb-md-1"
                       [class.no-show-calls]="!showCalls()">
                    <fa-icon [icon]="fasAddressBook" />
                  </div>
                  <div ngbDropdownMenu class="p-2">
                    @for (dirItem of directoryItems; track dirItem) {
                      @if (dirItem.key != 'device_contacts') {
                        <a ngbDropdownItem [routerLink]="dirItem.route"
                           (click)="hideCalls(); dirDropdownDesktop.close()"
                           class="d-flex align-items-center gap-2 px-3 py-2">
                          <fa-icon [icon]="dirItem.icon" class="text-muted" />
                          <span>{{ dirItem.label | translate }}</span>
                        </a>
                      }
                    }
                  </div>
                </div>
                <!-- Chat after Rubriche on mobile -->
                <div [routerLink]="['/chat']" routerLinkActive="active"
                     class="menu-item d-flex d-md-none flex-column align-items-center justify-content-center text-center
                       rounded-md py-2 px-2 chat-menu-item" [class.no-show-calls]="!showCalls()" (click)="hideCalls()">
                  <fa-icon [icon]="fasComment" />
                  <div class="text-center text-muted w-100"
                       style="font-size: .75rem;">{{ 'chat.chat' | translate }}</div>
                </div>
              }
            }
          }
        </div>
      }
    </div>
  `
})
export class MenuComponent implements OnInit {

  protected readonly showCalls: Signal<boolean> = this.phoneService.showCalls;

  protected readonly isMobile: boolean = isMobile;

  protected url: string = this.router.url;

  protected isDev: boolean = false;

  protected readonly user: Signal<User | null> = this.authService.user;

  protected userPresenceStatus: PresenceStatus = PresenceStatus.Unknown;

  protected readonly presenceStatus = PresenceStatus;

  protected readonly showDebugEnabled: Signal<boolean> = this.settingsService.showDebugEnabled;

  protected readonly itemsTop: MenuItem[] = [
    { key: 'phone', label: 'phone.phone', icon: faPhone, route: ['/phone'] },
    { key: 'chat', label: 'chat.chat', icon: faComment, route: ['/chat'], breakpoint: "md" },
    { key: 'voicemail', label: 'voicemail.voicemail', icon: faVoicemail, route: ['/voicemail'], breakpoint: "md" },
    { key: 'recordings', label: 'recordings.recordings', icon: faMicrophoneLines, route: ['/recordings'], breakpoint: "md" },
    { key: 'ivr-flows', label: 'ivr_flows.ivr_flows', icon: faCodeBranch, route: ['/ivr-flows'], breakpoint: "md",
      roles: [UserRole.Superadmin, UserRole.AdminTenant] },
  ];

  // Items for the "Rubriche" dropdown
  protected readonly directoryItems: MenuItem[] = [
    { key: 'device_contacts', label: 'contacts.device_contacts', icon: faMobilePhone, route: ['/device-contacts'] },
    { key: 'address_book', label: 'contacts.address_book', icon: faAddressBook, route: ['/contacts'] },
    { key: 'extensions', label: 'extensions.extensions', icon: faHashtag, route: ['/extensions'] },
    { key: 'departments', label: 'departments.departments', icon: faSitemap, route: ['/departments'] },
    { key: 'users', label: 'users.users', icon: faUsers, route: ['/users'] },
    { key: 'speed_dial', label: 'speed_dials.speed_dials_short', icon: faBolt, route: ['/speed-dials'] },
  ];

  // Keys to exclude from "more" dropdown on mobile (already shown in main menu or Rubriche dropdown)
  protected readonly mobileExcludedKeys: string[] = ['extensions', 'departments', 'users', 'address_book', 'speed_dial', 'chat'];

  // Routes that belong to the directory dropdown
  protected readonly directoryRoutes: string[] = ['/device-contacts', '/contacts', '/extensions', '/departments', '/users', '/speed-dials'];

  // Check if current route is a directory route
  protected isDirectoryActive = (): boolean => this.directoryRoutes.some(route => this.url.startsWith(route));

  protected readonly itemsBottom: MenuItem[] = [
    { key: 'settings', label: 'settings.settings', icon: faCog, route: ['/settings'], breakpoint: "md" }
  ];

  protected readonly presenceColor = presenceColor;

  protected readonly farStar: IconDefinition = faStar;
  protected readonly fasBug: IconDefinition = faBug;
  protected readonly fasEllipsis: IconDefinition = faEllipsis;
  protected readonly fasAddressBook: IconDefinition = faAddressBook;
  protected readonly fasComment: IconDefinition = faComment;

  constructor(private readonly router: Router,
              private readonly authService: AuthService,
              private readonly phoneService: PhoneService,
              private readonly presenceService: PresenceService,
              private readonly settingsService: SettingsService,
              private readonly layoutService: LayoutService,
              private readonly modalService: ModalService,
              private readonly destroyRef: DestroyRef) {

    effect(() => {

      const presenceInfoList = this.presenceService.presenceInfo();

      untracked(() => {

        const presenceInfo = presenceInfoList.find(presenceInfo =>
          presenceInfo.username == this.authService.user()?.username);

        this.userPresenceStatus = presenceInfo
          ? this.presenceService.getComputedPresenceStatus(presenceInfo) : PresenceStatus.Unknown;
      })
    });
  }

  async ngOnInit() {

    this.isDev = await isDev();

    this.router.events.pipe(
      takeUntilDestroyed(this.destroyRef),
      filter(event => event instanceof NavigationEnd)
    ).subscribe({
      next: event => this.url = (event as NavigationEnd).url
    });
  }

  protected readonly openFeedbackModal = () => this.modalService.custom(FeedbackModalComponent);

  protected readonly hideCalls = () => this.phoneService.setShowCalls(false);

  protected readonly setShowDebug = (value: boolean) => this.layoutService.setShowDebug(value);
}
