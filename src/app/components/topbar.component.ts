import {Component, DestroyRef, NgZone, OnDestroy, OnInit, Signal, ViewChild} from '@angular/core';
import {filter} from "rxjs";
import {faBell, faBellSlash, faMoon, faWindowMaximize} from "@fortawesome/free-regular-svg-icons";
import {
  faComments,
  faEnvelopeOpen, faLanguage,
  faPhone, faPhoneVolume, faSpinner, faSun,
  faTimes,
  faTrash,
  faWindowMinimize,
  faWindowRestore
} from "@fortawesome/free-solid-svg-icons";
import {KeyValuePipe, LowerCasePipe, NgClass, NgOptimizedImage} from "@angular/common";
import {NgbDropdown, NgbDropdownModule, NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {NotificationType} from "../models/notification-type";
import {Notification} from "../models/notification";
import {Router} from "@angular/router";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {ChatHub} from "../hubs/chat-hub";
import {DateTime} from "luxon";
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {SettingsService} from "../services/settings.service";
import {NotificationsService} from "../services/notifications.service";
import {CacheService} from "../services/cache.service";
import {AuthService} from "../services/auth.service";
import {LostCallsService} from "../services/lost-calls.service";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {Call} from "../models/call";
import {PhoneService} from "../services/phone.service";
import {SmartDateTimePipe} from "../pipes/smart-date-time.pipe";
import {User} from "../models/user";
import {FormsModule} from "@angular/forms";
import {ManagePhone} from "../models/manage-phone";
import {ManagePhonesService} from "../services/manage-phones.service";
import {Language} from "../models/language";
import {getCurrentWindow} from "@tauri-apps/api/window";
import {UnlistenFn} from "@tauri-apps/api/event";
import {listenAsObservable} from "../common/tauri-utils";

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [
    NgOptimizedImage,
    NgbTooltip,
    FontAwesomeModule,
    NgbDropdownModule,
    TranslateModule,
    ItemCircleComponent,
    SmartDateTimePipe,
    LowerCasePipe,
    FormsModule,
    NgClass,
    KeyValuePipe
  ],
  template: `
    <div class="d-flex align-items-center gap-3 user-select-none border-bottom ps-3" data-tauri-drag-region>
      <div class="d-flex align-items-center">
        @if (darkMode()) {
          <!--suppress HtmlUnknownTarget -->
          <img ngSrc="/icon_topbar_white.png" width="29" height="24" data-tauri-drag-region>
        } @else {
          <!--suppress HtmlUnknownTarget -->
          <img ngSrc="/icon_topbar.png" width="29" height="24" data-tauri-drag-region>
        }
      </div>
      <div class="flex-grow-1"></div>
      <div class="d-flex align-items-center">
        @if (isLoggedIn()) {
          @if (calls().length > 0) {
            <div class="d-flex align-items-center gap-1 clickable text-center text-success px-3 py-2"
                 (click)="showCalls()" [triggers]="'hover'" [container]="'body'" [placement]="'bottom'"
                 [ngbTooltip]="calls().length + ' ' + (('call.' + (calls().length > 1 ? 'ongoing_calls' : 'ongoing_call')) | translate | lowercase)">
              <fa-icon [icon]="fasPhone"/>
              <div class="fw-bold">{{ calls().length }}</div>
            </div>
          }
          @if (lostCalls().length > 0) {
            <div ngbDropdown #lostCallsDropdown="ngbDropdown" [placement]="'bottom-end'" [container]="'body'">
              <div ngbDropdownToggle
                   class="d-flex align-items-center gap-1 clickable text-center text-danger after-d-none px-3 py-2"
                   [ngbTooltip]="lostCalls().length + ' ' + (('call.' + (lostCalls().length > 1 ? 'lost_calls' : 'lost_call')) | translate | lowercase)"
                   [triggers]="'hover'" [placement]="'bottom'" [container]="'body'">
                <fa-icon [icon]="fasPhone"/>
                <div class="fw-bold">{{ lostCalls().length }}</div>
              </div>
              <div ngbDropdownMenu class="overflow-hidden">
                <div class="d-flex justify-content-between border-bottom">
                  <div
                      class="px-2 py-1">{{ lostCalls().length }} {{ ('call.' + (lostCalls().length > 1 ? 'lost_calls' : 'lost_call')) | translate }}
                  </div>
                  <button class="btn btn-warning rounded-0 px-2 py-1"
                          (click)="lostCallsDropdown.close(); clearLostCalls()">
                    <fa-icon [icon]="fasTrash"/>
                  </button>
                </div>
                <div class="overflow-y-auto" style="max-height: 50vh;">
                  @for (call of lostCalls(); track call.id; let i = $index) {
                    <div class="d-flex align-items-center justify-content-between p-2 ps-3"
                         [class.border-top]="i > 0">
                      <div class="d-flex align-items-center me-3">
                        @if (call.numberInfo) {
                          <ui-item-circle [imageUrl]="call.numberInfo.imageUrl ?? null"
                                          [text]="call.numberInfo.name"
                                          size="md" class="me-2"/>
                        }
                        <div>
                          @if (call.numberInfo) {
                            <div class="text-truncate">{{ call.numberInfo.name }}</div>
                          }
                          <div [class.small]="call.numberInfo">
                            {{ call.anonymous ? ('call.unknown_number' | translate) : call.number }}
                          </div>
                        </div>
                      </div>
                      <button class="btn btn-success rounded-circle me-2"
                              (click)="lostCallsDropdown.close(); callBack(call)">
                        <fa-icon [icon]="fasPhone"/>
                      </button>
                    </div>
                  }
                </div>
              </div>
            </div>
          }
          <div #notificationsDropdown="ngbDropdown" ngbDropdown [container]="'body'">
            <div ngbDropdownToggle class="clickable text-center after-d-none px-3 py-2"
                 id="notificationsDropdown" [ngbTooltip]="'notifications.notifications' | translate"
                 [triggers]="'hover'" [placement]="'bottom'">
              <fa-icon [icon]="farBell"/>
              @if (unreadNotifications().length > 0) {
                <div class="pulse badge bg-danger rounded-circle position-absolute"
                     style="top: 3px; right: 0; padding: 4px 7px; font-size: 10px;">{{ unreadNotifications().length }}
                </div>
              }
            </div>
            <div ngbDropdownMenu aria-labelledby="notificationsDropdown"
                 class="dropdown-menu overflow-hidden p-0">
              <div class="notifications-dropdown">
                <div class="d-flex align-items-center justify-content-between px-3 py-2">
                  <div class="me-3">{{ 'notifications.notifications' | translate }}</div>
                  <div class="d-flex align-items-center">
                    <button class="btn me-2" (click)="toggleDisableAllNotifications()"
                            [ngbTooltip]="'notifications.' + (disableAllNotifications() ? 'disabled' : 'enabled') | translate"
                            [placement]="'top'" [triggers]="'hover'" [container]="'body'"
                            [class.btn-success]="!disableAllNotifications()"
                            [class.btn-warning]="disableAllNotifications()">
                      <fa-icon [icon]="disableAllNotifications() ? farBellSlash : farBell"/>
                    </button>
                    @if (unreadNotifications().length > 0) {
                      <button class="btn btn-secondary me-2"
                              (click)="readAllNotifications()"
                              [ngbTooltip]="'notifications.mark_all_read' | translate"
                              [triggers]="'hover'" [placement]="'top'" [container]="'body'">
                        <fa-icon [icon]="fasEnvelopeOpen"/>
                      </button>
                    }
                    @if (notifications().length > 0) {
                      <button class="btn btn-danger" (click)="clearNotifications()"
                              [ngbTooltip]="'notifications.clear' | translate"
                              [placement]="'top'" [triggers]="'hover'" [container]="'body'">
                        <fa-icon [icon]="fasTrash"/>
                      </button>
                    }
                  </div>
                </div>
                @if (notifications().length > 0) {
                  <div class="notifications-container">
                    @for (notification of notifications(); track notification.id) {
                      <div (click)="openNotification(notification)"
                           [class.unread]="!notification.read"
                           class="notification cursor-pointer border-top px-3 py-2">
                        <div class="d-flex align-items-center justify-content-between mb-2">
                          <div class="d-flex align-items-center" [class.fw-bold]="!notification.read">
                            @if (notification.type == notificationTypes.Chat) {
                              <fa-icon [icon]="fasComments"/>
                            }
                            <p class="text-truncate m-0 ms-2">
                              @if (notification.translateTitle) {
                                {{ notification.title | translate }}
                              } @else {
                                {{ notification.title }}
                              }
                            </p>
                          </div>
                          <button class="btn btn-secondary"
                                  (click)="$event.stopPropagation(); removeNotification(notification)"
                                  [ngbTooltip]="'common.remove' | translate"
                                  [triggers]="'hover'"
                                  [placement]="'top'" [container]="'body'">
                            <fa-icon [icon]="fasTimes"/>
                          </button>
                        </div>
                        <div class="d-flex align-items-center justify-content-between">
                          <small class="text-truncate" [class.fw-bold]="!notification.read">
                            @if (notification.translateContent) {
                              {{ notification.content | translate }}
                            } @else {
                              {{ notification.content }}
                            }
                          </small>
                          <small>{{ notification.dateTime | smartDateTime }}</small>
                        </div>
                      </div>
                    }
                  </div>
                } @else {
                  <div class="border-top px-3 py-2">
                    {{ 'notifications.no_new' | translate }}
                  </div>
                }
              </div>
            </div>
          </div>
        }
        @if (managePhones().length > 0) {
          <div ngbDropdown [container]="'body'">
            <div ngbDropdownToggle class="clickable text-center after-d-none px-3 py-2"
                 id="phonesDropdown" [ngbTooltip]="'phone.manage_phones' | translate"
                 [triggers]="'hover'" [placement]="'bottom'">
              <fa-icon [icon]="fasPhoneVolume"/>
            </div>
            <div ngbDropdownMenu aria-labelledby="phonesDropdown" class="pb-1">
              @for (managePhone of managePhones(); track managePhone.phoneId + '_' + managePhone.lineId; let index = $index) {
                <div class="my-2 pb-1" [ngClass]="{ 'border-top': index > 0 && managePhone.lineIndex == 0 }">
                  @if (managePhone.lineIndex == 0) {
                    <div class="d-flex align-items-center justify-content-between gap-3 px-3 mt-2 mb-1" style="max-width: 300px;">
                      <div class="fs-6 user-select-none text-truncate">{{ managePhone.phoneLabel }}</div>
                      @if (managePhone.deviceName) {
                        <div class="small text-muted text-truncate">{{ managePhone.deviceName }}</div>
                      }
                    </div>
                  }
                  <div class="d-flex align-items-center justify-content-between gap-3 px-3">
                    <div class="small user-select-none">{{ managePhone.lineLabel }}</div>
                    <div class="d-flex align-items-center gap-1" [triggers]="'hover'"
                         [ngbTooltip]="managePhone.loading ? undefined : ('phone.do_ring' | translate)">
                      <div class="rounded p-1" [class.clickable]="!managePhone.loading"
                           (click)="phoneLineRingToggled(managePhone)">
                        <fa-icon [icon]="managePhone.loading ? fasSpinner : managePhone.ring ? farBell : farBellSlash"
                                 [animation]="managePhone.loading ? 'spin' : undefined" class="text-center"
                                 [class.text-success]="!managePhone.loading && managePhone.ring"
                                 [class.text-danger]="!managePhone.loading && !managePhone.ring" />
                      </div>
                    </div>
                  </div>
                </div>
              }
            </div>
          </div>
        }
        <div class="clickable text-center px-3 py-2" (click)="toggleDarkMode();"
             [ngbTooltip]="('theme.' + (darkMode() ? 'light_mode' : 'dark_mode')) | translate"
             [triggers]="'hover'" [placement]="'bottom'">
          <fa-icon [icon]="darkMode() ? fasSun : fasMoon"/>
        </div>
        <div ngbDropdown [container]="'body'">
          <div ngbDropdownToggle class="clickable text-center px-3 py-2"
               [ngbTooltip]="'languages.language' | translate"
               [triggers]="'hover'" [placement]="'bottom'">
            <fa-icon [icon]="fasLanguage"/>
          </div>
          <div ngbDropdownMenu aria-labelledby="languageDropdown">
            @for (_language of languages | keyvalue; track _language.value) {
              <button ngbDropdownItem [class.active]="language() == _language.key.toLowerCase()"
                      (click)="setLanguage(_language.value)">{{ getLanguageLabel(_language.value) }}
              </button>
            }
          </div>
        </div>
        <div class="clickable text-center px-3 py-2" (click)="minimize();"
             [ngbTooltip]="'window.minimize' | translate" [triggers]="'hover'" [placement]="'bottom'">
          <fa-icon [icon]="fasWindowMinimize"/>
        </div>
        <div class="clickable text-center px-3 py-2" (click)="toggleMaximize();"
             [ngbTooltip]="'window.maximize' | translate" [triggers]="'hover'" [placement]="'bottom'">
          <fa-icon [icon]="isMaximized ? farWindowRestore : farWindowMaximize"/>
        </div>
        <div class="clickable text-center px-3 py-2" (click)="hide();"
             [ngbTooltip]="'common.close' | translate" [triggers]="'hover'" [placement]="'bottom'">
          <fa-icon [icon]="fasTimes"/>
        </div>
      </div>
    </div>
  `
})
export class TopbarComponent implements OnInit, OnDestroy {

  @ViewChild('notificationsDropdown') protected readonly notificationsDropdown?: NgbDropdown;

  protected isMaximized: boolean = false;

  protected readonly isLoggedIn: Signal<boolean> = this.authService.isLoggedIn;

  protected readonly user: Signal<User | null> = this.authService.user;

  protected readonly darkMode: Signal<boolean> = this.settingsService.darkMode;

  protected readonly language: Signal<Language> = this.settingsService.language;

  protected readonly notifications: Signal<Notification[]> = this.notificationsService.notifications;

  protected readonly unreadNotifications: Signal<Notification[]> = this.notificationsService.unreadNotifications;

  protected readonly disableAllNotifications: Signal<boolean> = this.settingsService.disableAllNotifications;

  protected readonly calls: Signal<Call[]> = this.phoneService.calls;

  protected readonly lostCalls: Signal<Call[]> = this.lostCallsService.lostCalls;

  protected readonly managePhones: Signal<ManagePhone[]> = this.managePhonesService.managePhones;

  protected readonly languages: typeof Language = Language;

  protected readonly notificationTypes: typeof NotificationType = NotificationType;

  protected readonly fasWindowMinimize: IconDefinition = faWindowMinimize;
  protected readonly farWindowRestore: IconDefinition = faWindowRestore;
  protected readonly farWindowMaximize: IconDefinition = faWindowMaximize;
  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasMoon: IconDefinition = faMoon;
  protected readonly fasSun: IconDefinition = faSun;
  protected readonly fasLanguage: IconDefinition = faLanguage;
  protected readonly farBell: IconDefinition = faBell;
  protected readonly fasTrash: IconDefinition = faTrash;
  protected readonly fasEnvelopeOpen: IconDefinition = faEnvelopeOpen;
  protected readonly fasComments: IconDefinition = faComments;
  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasPhoneVolume: IconDefinition = faPhoneVolume;
  protected readonly farBellSlash: IconDefinition = faBellSlash;
  protected readonly fasSpinner: IconDefinition = faSpinner;

  private readonly unlistenFns: UnlistenFn[] = [];

  constructor(private readonly router: Router,
              private readonly phoneService: PhoneService,
              private readonly chatHub: ChatHub,
              private readonly notificationsService: NotificationsService,
              private readonly lostCallsService: LostCallsService,
              private readonly settingsService: SettingsService,
              private readonly cacheService: CacheService,
              private readonly authService: AuthService,
              private readonly managePhonesService: ManagePhonesService,
              private readonly destroyRef: DestroyRef,
              private readonly ngZone: NgZone) {}

  async ngOnInit() {

    this.unlistenFns.push(await getCurrentWindow().onResized(async () =>
      this.isMaximized = await getCurrentWindow().isMaximized()));

    this.chatHub.onChatUserUpdated.pipe(
      takeUntilDestroyed(this.destroyRef),
      filter(chatUser => chatUser.userId == this.authService.user()?.id)
    ).subscribe({
      next: chatUser => {

        const notifications = this.notificationsService.notifications();

        try {

          const lastRead = DateTime.fromISO(
            chatUser.lastRead.endsWith('Z') ? chatUser.lastRead : `${chatUser.lastRead}Z`);

          for (const notification of notifications) {

            try {

              let createdOn = DateTime.fromISO(notification.payload.createdOn.endsWith('Z')
                ? notification.payload.createdOn : `${notification.payload.createdOn}Z`);

              if (createdOn < lastRead)
                this.notificationsService.read(notification.id);

            } catch (error) {}
          }
        } catch (error) {}
      }
    });

    this.chatHub.onMessageAdded.pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: async message => {

        if (message.userId == this.authService.user()?.id)
          return;

        const user = this.cacheService.users().find(user => user.id == message.userId);

        await this.notificationsService.add(NotificationType.Chat, `${user?.firstName} ${user?.lastName}`,
          message.content, message, this.router.url.startsWith('/chat'));
      }
    });

    this.chatHub.onMessageDeleted.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: message => {

        const notifications = this.notificationsService.notifications();

        const notification = notifications.find(notification =>
          notification.type == NotificationType.Chat && notification.payload.id == message.id);

        if (notification)
          this.notificationsService.remove(notification.id);
      }
    });

    listenAsObservable<Notification>(this.ngZone, 'notification_click').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async notification => {

        const currentWindow = getCurrentWindow();

        await currentWindow.show();
        await currentWindow.unminimize();
        await currentWindow.setFocus();

        await this.openNotification(notification);
      }
    });
  }

  ngOnDestroy() {

    for (const unlistenFn of this.unlistenFns) {

      try {
        unlistenFn();
      } catch (error) {}
    }
  }

  protected async openNotification(notification: Notification) {

    if (notification.type == NotificationType.Chat && notification.payload?.chatId)
        await this.router.navigate(['/chat', notification.payload.chatId]);

    this.notificationsDropdown?.close();

    this.notificationsService.read(notification.id);
  }

  protected readonly readAllNotifications = () => this.notificationsService.readAll();

  protected readonly removeNotification = (notification: Notification) =>
    this.notificationsService.remove(notification.id);

  protected readonly clearNotifications = () => this.notificationsService.clear();

  protected readonly setLanguage = (value: Language) => this.settingsService.setLanguage(value);

  protected readonly toggleDarkMode = () => this.settingsService.toggleDarkMode();

  protected readonly hide: () => Promise<void> = () => getCurrentWindow().hide();

  protected readonly minimize: () => Promise<void> = () => getCurrentWindow().minimize();

  protected readonly toggleMaximize: () => Promise<void> = () => getCurrentWindow().toggleMaximize();

  protected async callBack(call: Call) {
    this.lostCallsService.remove(call.number);
    await this.phoneService.call(call.number);
  }

  protected readonly clearLostCalls = () => this.lostCallsService.clear();

  protected readonly showCalls = () => this.phoneService.setShowCalls(true);

  protected phoneLineRingToggled(managePhone: ManagePhone) {

    if (!managePhone.loading)
      this.managePhonesService.togglePhoneRing(managePhone);
  }

  protected getLanguageLabel(language: Language): string {

    switch (language) {

      case Language.IT:
        return 'Italiano';

      case Language.EN:
        return 'English';
    }
  }

  protected readonly toggleDisableAllNotifications = () =>
    this.settingsService.toggleDisableAllNotifications();
}
