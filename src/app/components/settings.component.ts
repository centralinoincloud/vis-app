import {Component, computed, OnInit, Signal, TrackByFunction, ViewChild} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";
import {MediaService} from "../services/media.service";
import {
  faBarsStaggered, faCertificate, faCircleInfo,
  faClockRotateLeft, faCode,
  faCog, faGlobe,
  faPhone,
  faScrewdriverWrench, faSearch,
  faSliders,
} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faBell} from "@fortawesome/free-regular-svg-icons";
import {Language} from "../models/language";
import {FormsModule} from "@angular/forms";
import {SettingsService} from "../services/settings.service";
import {NotificationPosition} from "../models/notification-position";
import {ModalService} from "../services/modal.service";
import {ChangelogModalComponent} from "./modals/changelog-modal.component";
import {User} from "../models/user";
import {AuthService} from "../services/auth.service";
import {NgStyle} from "@angular/common";
import {WindowAnchor} from "../models/window-anchor";
import {Tab} from "../models/tab";
import {TabSplitViewComponent} from "./ui/tab-split-view.component";
import {LayoutService} from "../services/layout.service";
import {MediaDevice} from "../models/media-device";
import {TableComponent} from "./ui/table.component";
import {TableColumn} from "../models/table-column";
import {MediaCodec} from "../models/media-codec";
import {DownloadOpenH264ModalComponent} from "./modals/download-open-h264-modal.component";
import {LinphoneService} from "../services/linphone.service";
import {CdkDragDrop} from "@angular/cdk/drag-drop";
import {openUrl} from "@tauri-apps/plugin-opener";
import {isMobile} from "../common/tauri-utils";
import {getVersion} from "@tauri-apps/api/app";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    FontAwesomeModule,
    FormsModule,
    TabSplitViewComponent,
    TableComponent,
    NgStyle
  ],
  template: `
    <ui-tab-split-view #tabSplitView [title]="'settings.settings'" [icon]="fasCog" [tabs]="tabs">
      <ng-template #tabSplitViewFooter>
        <div class="d-flex align-items-center justify-content-between">
          <div class="clickable text-muted text-truncate user-select-none p-3"
               (click)="onVersionClick()">VIS X v{{ version }}
          </div>
          <div class="clickable text-truncate p-3" (click)="openChangelogModal()">
            <fa-icon [icon]="fasClockRotateLeft" class="me-3"/>
            <span>Changelog</span>
          </div>
        </div>
      </ng-template>
      <ng-template #tabSplitViewTabContent let-item>
        @switch (item.key) {
          @case ('preferences') {
            <div class="p-3">
              <div class="mb-3">
                <label class="form-label">{{ 'settings.language' | translate }}</label>
                <select class="form-select" [ngModel]="language()" (ngModelChange)="languageChanged($event)">
                  <option [value]="'it'">Italiano</option>
                  <option [value]="'en'">English</option>
                </select>
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="darkModeSwitch">{{ 'settings.darkmode' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="darkModeSwitch"
                       [checked]="darkMode()" (change)="darkModeToggled()">
              </div>
              @if (!isMobile) {
                <div class="form-check form-switch mb-3">
                  <label class="form-check-label"
                         for="floatingWindowSwitch">{{ 'settings.floating_window' | translate }}</label>
                  <input class="form-check-input" type="checkbox" role="switch" id="floatingWindowSwitch"
                         [checked]="floatingWindow()" (change)="floatingWindowToggled()">
                </div>
                @if (floatingWindow()) {
                  <div class="mb-2">{{ 'settings.floating_window_anchor' | translate }}</div>
                  <div class="d-flex align-items-center gap-3">
                    @for (anchor of ['top', 'left', 'right', 'bottom']; track anchor) {
                      <div class="selectable rounded" [class.active]="floatingWindowAnchor() == anchor"
                           (click)="setFloatingWindowAnchor(anchor)" style="width: 25%; max-width: 250px;">
                        <div class="border rounded overflow-hidden">
                          <img [src]="'/floating/' + anchor + (darkMode() ? '_dark' : '') + '.svg'" class="w-100"/>
                        </div>
                        <div class="text-center py-1">{{ 'window_anchor.' + anchor | translate }}</div>
                      </div>
                    }
                  </div>
                }
              }
            </div>
          }
          @case ('notifications') {
            <div class="p-3">
              @if (!isMobile) {
                <div class="mb-3">
                  <label class="form-label">{{ 'settings.device' | translate }}</label>
                  <select class="form-select" [ngModel]="notificationsOutputDeviceId()"
                          (ngModelChange)="notificationsOutputDeviceChanged($event)">
                    @for (device of webViewAudioOutputDevices(); track device) {
                      <option [value]="device.deviceId">{{ device.name }}</option>
                    }
                  </select>
                </div>
                <div class="mb-3">
                  <label for="notificationsVolume" class="form-label">{{ 'settings.volume' | translate }}</label>
                  <div class="d-flex align-items-center">
                    <input [ngModel]="notificationsVolume()" type="range" class="form-range me-2"
                           min="0" max="1" step=".1" id="notificationsVolume"
                           (ngModelChange)="notificationsVolumeChanged($event)">
                    <span class="text-end" style="min-width: 40px;">{{ notificationsVolume() * 100 }}%</span>
                  </div>
                </div>
              }
              <div class="form-check form-switch mb-3">
                <label class="form-check-label"
                       for="disableAllNotificationsSwitch">{{ 'notifications.disable_all' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="disableAllNotificationsSwitch"
                       [checked]="disableAllNotifications()" (change)="disableAllNotificationsToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label"
                       for="chatNotificationsSwitch">{{ 'settings.chat' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="chatNotificationsSwitch"
                       [checked]="chatNotifications()" (change)="chatNotificationsToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label"
                       for="callsNotificationsSwitch">{{ 'settings.calls' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="callsNotificationsSwitch"
                       [checked]="callsNotifications()" (change)="callsNotificationsToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="lostCallsNotificationsSwitch">
                  {{ 'settings.lost_calls' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="lostCallsNotificationsSwitch"
                       [checked]="lostCallsNotifications()" (change)="lostCallsNotificationsToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="callPickupNotificationsSwitch">
                  {{ 'settings.call_pickup' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="callPickupNotificationsSwitch"
                       [checked]="callPickupNotifications()" (change)="callPickupNotificationsToggled()">
              </div>
              @if (!isMobile) {
                <div class="mb-2">{{ 'notifications.position' | translate }}</div>
                <div class="d-flex align-items-center gap-3">
                  @for (position of ['bottom-left', 'top-center', 'bottom-right']; track position) {
                    <div class="selectable rounded" [class.active]="notificationsPosition() == position"
                         (click)="setNotificationPosition(position)" style="width: 33%; max-width: 250px;">
                      <div class="border rounded overflow-hidden">
                        <img [src]="'/notifications/' + position + (darkMode() ? '_dark' : '') + '.svg'" class="w-100"/>
                      </div>
                      <div class="text-center py-1">{{ 'notifications.positions.' + position | translate }}</div>
                    </div>
                  }
                </div>
              }
            </div>
          }
          @case ('calls') {
            <div class="p-3">
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="anonymousCallsSwitch">
                  {{ 'call.anonymous' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="anonymousCallsSwitch"
                       [checked]="anonymousCalls()" (change)="anonymousCallsToggled()">
              </div>
              <div class="mb-3">
                <label class="form-label">{{ 'settings.microphone' | translate }}</label>
                <select class="form-control" [ngModel]="audioInputDeviceId()"
                        (ngModelChange)="audioInputDeviceChanged($event)">
                  @for (device of nativeAudioInputDevices(); track device) {
                    <option [value]="device.deviceId">{{ device.name }}</option>
                  }
                </select>
              </div>
              @if (!isMobile) {
                <div class="mb-3">
                  <label class="form-label">{{ 'settings.speaker' | translate }}</label>
                  <select class="form-control" [ngModel]="audioOutputDeviceId()"
                          (ngModelChange)="audioOutputDeviceChanged($event)">
                    @for (device of nativeAudioOutputDevices(); track device) {
                      <option [value]="device.deviceId">{{ device.name }}</option>
                    }
                  </select>
                </div>
                <div class="mb-3">
                  <label class="form-label">{{ 'settings.ringtone' | translate }}</label>
                  <select class="form-control" [ngModel]="ringerDeviceId()"
                          (ngModelChange)="ringerDeviceChanged($event)">
                    @for (device of nativeAudioOutputDevices(); track device) {
                      <option [value]="device.deviceId">{{ device.name }}</option>
                    }
                  </select>
                </div>
              }
              <div class="mb-3">
                <label class="form-label">{{ 'settings.camera' | translate }}</label>
                <select class="form-control" [ngModel]="videoInputDeviceId()"
                        (ngModelChange)="videoInputDeviceChanged($event)">
                  @for (device of nativeVideoInputDevices(); track device) {
                    <option [value]="device.deviceId">{{ device.name }}</option>
                  }
                </select>
              </div>
            </div>
          }
          @case ('search') {
            <div class="p-3">
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="searchContactsSwitch">
                  {{ 'settings.search_contacts' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="searchContactsSwitch"
                       [checked]="searchContacts()" (change)="searchContactsToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="searchUsersSwitch">
                  {{ 'settings.search_users' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="searchUsersSwitch"
                       [checked]="searchUsers()" (change)="searchUsersToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="searchLinesSwitch">
                  {{ 'settings.search_lines' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="searchLinesSwitch"
                       [checked]="searchLines()" (change)="searchLinesToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="searchDepartmentsSwitch">
                  {{ 'settings.search_departments' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="searchDepartmentsSwitch"
                       [checked]="searchDepartments()" (change)="searchDepartmentsToggled()">
              </div>
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="searchSpeedDialsSwitch">
                  {{ 'settings.search_speed_dials' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="searchSpeedDialsSwitch"
                       [checked]="searchSpeedDials()" (change)="searchSpeedDialsToggled()">
              </div>
              @if (isMobile) {
                <div class="form-check form-switch mb-3">
                  <label class="form-check-label" for="searchDeviceSwitch">
                    {{ 'settings.search_device' | translate }}</label>
                  <input class="form-check-input" type="checkbox" role="switch" id="searchDeviceSwitch"
                         [checked]="searchDevice()" (change)="searchDeviceToggled()">
                </div>
              }
            </div>
          }
          @case ('advanced') {
            <div class="p-3">
              <div class="form-check form-switch mb-3">
                <label class="form-check-label" for="enableIPv6">{{ 'settings.enable_ipv6' | translate }}</label>
                <input class="form-check-input" id="enableIPv6" type="checkbox" role="switch" [checked]="ipv6Enabled()"
                       (change)="ipv6EnabledToggled()">
              </div>
              <div class="form-check form-switch">
                <label class="form-check-label" for="overrideSipServerSwitch">
                  {{ 'settings.override_sip_server' | translate }}</label>
                <input class="form-check-input" type="checkbox" role="switch" id="overrideSipServerSwitch"
                       [checked]="overrideSipServer()" (change)="overrideSipServerToggled()">
              </div>
              @if (overrideSipServer()) {
                <input class="form-control mt-3" [ngModel]="overrideSipServerValue()"
                       (ngModelChange)="overrideSipServerValueChanged($event)"/>
              }
            </div>
            <div class="section-header d-flex align-items-center gap-2 px-3 py-2">
              <fa-icon [icon]="fasBarsStaggered" class="me-2"/>
              <div>{{ 'settings.codecs.codecs' | translate }}</div>
            </div>
            <div class="p-3" [ngStyle]="{ 'height': ((codecs().length + 1) * 45) + 'px' }">
              <ui-table [columns]="codecsTableColumns" [items]="codecs()" [itemSize]="43"
                        [trackBy]="codecsTrackBy" [drag]="true" (onItemDrop)="onCodecDrop($event)">
                <ng-template #item let-column="column" let-item="item">
                  @switch (column.key) {
                    @case ('type') {
                      {{ item.type }}
                    }
                    @case ('name') {
                      {{ item.name }}
                    }
                    @case ('channels') {
                      {{ item.channels }}
                    }
                    @case ('clockRate') {
                      {{ item.clockRate }}
                    }
                    @case ('enabled') {
                      <div class="form-check form-switch">
                        <input class="form-check-input" type="checkbox" role="switch"
                               [checked]="item.enabled" (change)="toggleCodec(item)">
                      </div>
                    }
                  }
                </ng-template>
              </ui-table>
            </div>
            <div class="d-flex align-items-center gap-3 p-3">
              <button class="btn btn-warning" (click)="resetCodecs()">
                {{ 'settings.reset_codecs' | translate }}
              </button>
              @if (showDownloadOpenH264Button) {
                <button class="btn btn-primary" (click)="openDownloadOpenH264Modal()">
                  {{ 'settings.download_openh264_codec' | translate }}
                </button>
              }
            </div>
          }
          @case ('info') {
            <div class="p-3">VIS X v{{ version }}</div>
            <div class="d-flex align-items-center clickable px-3 py-2" (click)="openCentralinoincloudUrl()">
              <fa-icon [icon]="fasGlobe" class="me-2"/>
              <div>centralinoincloud.it</div>
            </div>
            <div class="d-flex align-items-center clickable px-3 py-2" (click)="openGithubUrl()">
              <fa-icon [icon]="fasCode" class="me-2"/>
              <div>github.com/centralinoincloud</div>
            </div>
            <div class="d-flex align-items-center px-3 py-2">
              <fa-icon [icon]="fasCertificate" class="me-2"/>
              <div>GNU General Public License v3.0</div>
            </div>
          }
        }
      </ng-template>
    </ui-tab-split-view>
  `
})
export class SettingsComponent implements OnInit {

  @ViewChild('tabSplitView') protected readonly tabSplitViewComponent?: TabSplitViewComponent;

  protected readonly tabs: Tab[] = [
    { key: 'preferences', label: 'settings.preferences', icon: faSliders },
    { key: 'notifications', label: 'settings.notifications', icon: faBell },
    { key: 'calls', label: 'settings.calls', icon: faPhone },
    { key: 'search', label: 'settings.search', icon: faSearch },
    { key: 'advanced', label: 'settings.advanced', icon: faScrewdriverWrench },
    { key: 'info', label: 'settings.info', icon: faCircleInfo }
  ];

  protected readonly codecsTableColumns: TableColumn[] = [
    { key: 'type', label: 'settings.codecs.type', width: 6 },
    { key: 'name', label: 'settings.codecs.name', width: 6 },
    { key: 'channels', label: 'settings.codecs.channels', width: 6, breakpoint: 'lg' },
    { key: 'clockRate', label: 'settings.codecs.clock_rate', width: 8, breakpoint: 'lg' },
    { key: 'enabled', label: 'settings.codecs.enabled', width: 6 },
  ];

  protected version?: string;

  protected readonly user: Signal<User | null> = this.authService.user;

  protected readonly darkMode: Signal<boolean> = this.settingsService.darkMode;

  protected readonly language: Signal<Language> = this.settingsService.language;

  protected readonly overrideSipServer: Signal<boolean> = this.settingsService.overrideSipServer;

  protected readonly overrideSipServerValue: Signal<string | null> = this.settingsService.overrideSipServerValue;

  protected readonly floatingWindow: Signal<boolean> = this.settingsService.floatingWindow;

  protected readonly floatingWindowAnchor: Signal<WindowAnchor> = this.settingsService.floatingWindowAnchor;

  protected readonly audioInputDeviceId: Signal<string | null> = this.mediaService.audioInputDeviceId;

  protected readonly audioOutputDeviceId: Signal<string | null> = this.mediaService.audioOutputDeviceId;

  protected readonly videoInputDeviceId: Signal<string | null> = this.mediaService.videoInputDeviceId;

  protected readonly ringerDeviceId: Signal<string | null> = this.mediaService.ringerDeviceId;

  protected readonly notificationsOutputDeviceId: Signal<string | null> = this.mediaService.notificationsOutputDeviceId;

  protected readonly anonymousCalls: Signal<boolean> = this.settingsService.anonymousCalls;

  protected readonly chatNotifications: Signal<boolean> = this.settingsService.chatNotifications;

  protected readonly callsNotifications: Signal<boolean> = this.settingsService.callsNotifications;

  protected readonly lostCallsNotifications: Signal<boolean> = this.settingsService.lostCallsNotifications;

  protected readonly callPickupNotifications: Signal<boolean> = this.settingsService.callPickupNotifications;

  protected readonly disableAllNotifications: Signal<boolean> = this.settingsService.disableAllNotifications;

  protected readonly notificationsVolume: Signal<number> = this.settingsService.notificationsVolume;

  protected readonly notificationsPosition: Signal<NotificationPosition> = this.settingsService.notificationsPosition;

  protected readonly nativeAudioInputDevices: Signal<MediaDevice[]> = this.mediaService.nativeAudioInputDevices;

  protected readonly nativeAudioOutputDevices: Signal<MediaDevice[]> = this.mediaService.nativeAudioOutputDevices;

  protected readonly webViewAudioOutputDevices: Signal<MediaDevice[]> = this.mediaService.webViewAudioOutputDevices;

  protected readonly nativeVideoInputDevices: Signal<MediaDevice[]> = this.mediaService.nativeVideoInputDevices;

  protected readonly searchContacts: Signal<boolean> = this.settingsService.searchContacts;

  protected readonly searchUsers: Signal<boolean> = this.settingsService.searchUsers;

  protected readonly searchLines: Signal<boolean> = this.settingsService.searchLines;

  protected readonly searchDepartments: Signal<boolean> = this.settingsService.searchDepartments;

  protected readonly searchSpeedDials: Signal<boolean> = this.settingsService.searchSpeedDials;

  protected readonly searchDevice: Signal<boolean> = this.settingsService.searchDevice;

  protected readonly ipv6Enabled: Signal<boolean> = this.settingsService.ipv6Enabled;

  protected readonly codecs: Signal<(MediaCodec)[]> = computed<(MediaCodec)[]>(() => [
    ...this.settingsService.audioCodecs().sort((a, b) => a.position > b.position ? 1 : -1),
    ...this.settingsService.videoCodecs().sort((a, b) => a.position > b.position ? 1 : -1)
  ]);

  protected readonly isMobile: boolean = isMobile;

  protected showDownloadOpenH264Button: boolean = false;

  private versionClicks = 0;

  private versionClicksTimeout?: any;

  protected readonly codecsTrackBy: TrackByFunction<MediaCodec> =
    (_, item) => `${item.name}_${item.clockRate}_${item.channels}`;

  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasCog: IconDefinition = faCog;
  protected readonly fasClockRotateLeft: IconDefinition = faClockRotateLeft;
  protected readonly fasBarsStaggered: IconDefinition = faBarsStaggered;
  protected readonly fasGlobe: IconDefinition = faGlobe;
  protected readonly fasCode: IconDefinition = faCode;
  protected readonly fasCertificate: IconDefinition = faCertificate;

  constructor(private readonly settingsService: SettingsService,
              private readonly authService: AuthService,
              private readonly mediaService: MediaService,
              private readonly modalService: ModalService,
              private readonly layoutService: LayoutService,
              private readonly linphoneService: LinphoneService) {}

  async ngOnInit() {

    this.version = await getVersion();

    if (!isMobile)
      await this.checkOpenH264Available();
  }

  protected readonly languageChanged = (value: Language) =>
    this.settingsService.setLanguage(value);

  protected readonly darkModeToggled = () => this.settingsService.toggleDarkMode();

  protected readonly overrideSipServerToggled = () => this.settingsService.toggleOverrideSipServer();

  protected readonly overrideSipServerValueChanged = (overrideSipServerValue: string) =>
    this.settingsService.setOverrideSipServerValue(overrideSipServerValue);

  protected readonly floatingWindowToggled = () => this.settingsService.toggleFloatingWindow();

  protected readonly setFloatingWindowAnchor = (anchor: string) =>
    this.settingsService.setFloatingWindowAnchor(anchor as WindowAnchor);

  readonly audioInputDeviceChanged = (audioInput: string) =>
    this.settingsService.setAudioInputDevice(audioInput);

  protected readonly audioOutputDeviceChanged = (audioOutput: string) =>
    this.settingsService.setAudioOutputDevice(audioOutput);

  protected readonly videoInputDeviceChanged = (videoInput: string) =>
    this.settingsService.setVideoInputDevice(videoInput);

  protected readonly ringerDeviceChanged = (deviceId: string) =>
      this.settingsService.setRingerDeviceId(deviceId);

  protected readonly notificationsOutputDeviceChanged = (notificationsOutput: string) =>
    this.settingsService.setNotificationsOutputDevice(notificationsOutput);

  protected readonly anonymousCallsToggled = () =>
    this.settingsService.toggleAnonymousCalls();

  protected readonly chatNotificationsToggled = () =>
    this.settingsService.toggleChatNotifications();

  protected readonly callsNotificationsToggled = () =>
    this.settingsService.toggleCallsNotifications();

  protected readonly lostCallsNotificationsToggled = () =>
    this.settingsService.toggleLostCallsNotifications();

  protected readonly callPickupNotificationsToggled = () =>
    this.settingsService.toggleCallPickupNotifications();

  protected readonly disableAllNotificationsToggled = () =>
    this.settingsService.toggleDisableAllNotifications();

  protected readonly notificationsVolumeChanged = (notificationsVolume: number) =>
    this.settingsService.setNotificationsVolume(notificationsVolume);

  protected readonly setNotificationPosition = (position: string) =>
    this.settingsService.setNotificationsPosition(position as NotificationPosition);

  protected readonly searchContactsToggled = () => this.settingsService.toggleSearchContacts();

  protected readonly searchUsersToggled = () => this.settingsService.toggleSearchUsers();

  protected readonly searchLinesToggled = () => this.settingsService.toggleSearchLines();

  protected readonly searchDepartmentsToggled = () => this.settingsService.toggleSearchDepartments();

  protected readonly searchSpeedDialsToggled = () => this.settingsService.toggleSearchSpeedDials();

  protected readonly searchDeviceToggled = () => this.settingsService.toggleSearchDevice();

  protected readonly ipv6EnabledToggled: () => void = () => this.settingsService.toggleIPv6Enabled();

  protected readonly toggleCodec: (codec: MediaCodec) => void = codec => this.settingsService.toggleCodec(codec);

  protected openChangelogModal() {

    const modal = this.modalService.custom(ChangelogModalComponent);

    modal.componentInstance.showPreviousVersions = true;
  }

  protected onVersionClick() {

    if (this.versionClicks >= 4) {

      this.settingsService.setShowDebugEnabled(true);

      this.layoutService.setShowDebug(true);

      this.versionClicks = 0;

      this.versionClicksTimeout = null;

    } else {

     this.versionClicks++;

     if (!this.versionClicksTimeout)
       this.versionClicksTimeout = setTimeout(() => {
         this.versionClicks = 0;
         this.versionClicksTimeout = null;
       }, 5000);
    }
  }

  protected onCodecDrop(event: CdkDragDrop<MediaCodec>) {

    if (event.previousIndex == event.currentIndex)
      return;

    this.settingsService.setCodecPosition((event.item.data as MediaCodec), event.currentIndex);
  }

  protected readonly resetCodecs: () => Promise<void> = () => this.settingsService.resetCodecs();

  protected openDownloadOpenH264Modal: () => void = () => {

    if (isMobile)
      return;

    const modal = this.modalService.custom(DownloadOpenH264ModalComponent);

    modal.result.then(
      () => this.checkOpenH264Available(),
      () => this.checkOpenH264Available()
    );
  };

  protected async openCentralinoincloudUrl() {
    await openUrl('https://www.centralinoincloud.it');
  }

  protected async openGithubUrl() {
    await openUrl('https://github.com/centralinoincloud');
  }

  private readonly checkOpenH264Available: () => Promise<boolean> = async () =>
    this.showDownloadOpenH264Button = await this.linphoneService.canDownloadOpenH264()
      && !await this.linphoneService.checkOpenH264();
}
