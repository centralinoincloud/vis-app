import {
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  Injector,
  NgZone,
  OnDestroy,
  OnInit,
  Signal,
  untracked,
} from '@angular/core';
import {MenuComponent} from "./menu.component";
import {Router, RouterOutlet} from "@angular/router";
import {
  combineLatest,
  concatMap,
  filter,
  first,
  firstValueFrom,
  forkJoin,
  from,
  interval,
  mergeMap,
  of,
  timer
} from "rxjs";
import {catchError, finalize} from "rxjs/operators";
import {ChatHub} from "../hubs/chat-hub";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {Call} from "../models/call";
import {CallbarComponent} from "./callbar.component";
import {CallsComponent} from "./calls.component";
import {CallPickupHub} from "../hubs/call-pickup-hub.service";
import {PickupAlert} from "../models/pickup-alert";
import {CallControlApiService} from "../services/call-control-api.service";
import {MediaService} from "../services/media.service";
import {PickupNotificationPolicy} from "../models/pickup-notification-policy";
import {takeUntilDestroyed, toObservable} from "@angular/core/rxjs-interop";
import {SettingsService} from "../services/settings.service";
import {PickupAlertPayload} from "../models/pickup-alert-payload";
import {RecentsService} from "../services/recents.service";
import {NotificationsService} from "../services/notifications.service";
import {CacheService} from "../services/cache.service";
import {AuthService} from "../services/auth.service";
import {LostCallsService} from "../services/lost-calls.service";
import {ModalService} from "../services/modal.service";
import {ChangelogModalComponent} from "./modals/changelog-modal.component";
import {StorageService} from "../services/storage.service";
import {nanoid} from "nanoid";
import {PhoneService} from "../services/phone.service";
import {PresenceService} from "../services/presence.service";
import {ToastService} from "../services/toast.service";
import {CallMonitoringHub} from "../hubs/call-monitoring-hub";
import {Hub} from "../hubs/hub";
import {ManagePhonesService} from "../services/manage-phones.service";
import {Position} from "@tauri-apps/plugin-positioner";
import {UpdateService} from "../services/update.service";
import {ContactSearchItem} from "../models/contact-search-item";
import {SearchService} from "../services/search.service";
import {PresenceInfo} from "../models/presence-info";
import {WindowAnchor} from "../models/window-anchor";
import {PresenceHub} from "../hubs/presence-hub";
import {DebugComponent} from "./debug.component";
import {LayoutService} from "../services/layout.service";
import {Language} from "../models/language";
import {LinphoneService} from "../services/linphone.service";
import {DebugService} from "../services/debug.service";
import {DownloadOpenH264ModalComponent} from "./modals/download-open-h264-modal.component";
import {MediaCodecType} from "../models/media-codec-type";
import {emit, UnlistenFn} from "@tauri-apps/api/event";
import {environment} from "../../main";
import {IncomingCallsPayload} from "../models/incoming-calls-payload";
import {exit} from "@tauri-apps/plugin-process";
import {getCurrentWindow, Window} from "@tauri-apps/api/window";
import {openUrl} from "@tauri-apps/plugin-opener";
import {platform} from "@tauri-apps/plugin-os";
import {createWindow, createWindowWithPayload, isDev, isMobile, listenAsObservable} from "../common/tauri-utils";
import {getVersion} from "@tauri-apps/api/app";
import {Command} from "@tauri-apps/plugin-shell";
import {onOpenUrl} from "@tauri-apps/plugin-deep-link";
import {CallDirection} from "../models/call-direction";
import {CallStatus} from "../models/call-status";

@Component({
  standalone: true,
  imports: [
    MenuComponent,
    RouterOutlet,
    FontAwesomeModule,
    CallbarComponent,
    CallsComponent,
    DebugComponent
  ],
  template: `
    <div class="d-flex flex-column overflow-hidden h-100">
      <div class="flex-grow-1 d-flex flex-column-reverse flex-md-row minh-0">
        <div class="menu border-top border-md-top-0 border-md-end overflow-auto h-md-100">
          <app-menu />
        </div>
        <div class="d-md-none">
          <app-callbar [hidden]="showCalls() || hideCallBar()" />
        </div>
        <div class="flex-grow-1 overflow-auto position-relative h-0 h-md-100 w-md-0">
          <router-outlet />
          <div [hidden]="!showCalls()" class="position-absolute top-0 w-100 h-100">
            <app-calls />
          </div>
        </div>
      </div>
      <div class="d-none d-md-block">
        <app-callbar [hidden]="showCalls() || hideCallBar()" />
      </div>
    </div>
    @if (showDebug()) {
      <div class="position-absolute safe-area bg-body-subtle top-0 w-100 h-100">
        <app-debug />
      </div>
    }
  `
})
export class MainComponent implements OnInit, OnDestroy {

  protected readonly calls: Signal<Call[]> = this.phoneService.calls;

  protected readonly showCalls: Signal<boolean> = this.phoneService.showCalls;

  protected readonly hideCallBar: Signal<boolean> = this.phoneService.hideCallBar;

  protected readonly showDebug: Signal<boolean> = this.layoutService.showDebug;

  private readonly incomingCalls: Signal<Call[]> = computed<Call[]>(() =>
    this.phoneService.calls().filter(call =>
      call.direction == CallDirection.Incoming && call.status == CallStatus.Initial));

  private readonly hubs: Hub[] = [
    this.callPickupHub,
    this.presenceHub,
    this.chatHub,
    this.callMonitoringHub
  ];

  private readonly unlistenFns: UnlistenFn[] = [];

  constructor(private readonly router: Router,
              private readonly callPickupHub: CallPickupHub,
              private readonly presenceHub: PresenceHub,
              private readonly chatHub: ChatHub,
              private readonly callMonitoringHub: CallMonitoringHub,
              private readonly callControlApiService: CallControlApiService,
              private readonly phoneService: PhoneService,
              private readonly debugService: DebugService,
              private readonly notificationsService: NotificationsService,
              private readonly recentsService: RecentsService,
              private readonly lostCallsService: LostCallsService,
              private readonly settingsService: SettingsService,
              private readonly cacheService: CacheService,
              private readonly presenceService: PresenceService,
              private readonly searchService: SearchService,
              private readonly authService: AuthService,
              private readonly managePhonesService: ManagePhonesService,
              private readonly mediaService: MediaService,
              private readonly modalService: ModalService,
              private readonly toastService: ToastService,
              private readonly storageService: StorageService,
              private readonly layoutService: LayoutService,
              private readonly updateService: UpdateService,
              private readonly linphoneService: LinphoneService,
              private readonly injector: Injector,
              private readonly destroyRef: DestroyRef,
              private readonly ngZone: NgZone) {

    effect(async () => {

      const token = this.authService.token();

      for (const hub of this.hubs) {

        try {

          if (token) {
            await hub.connect(token)
          } else {
            await hub.disconnect()
          }

        } catch (error) {
          console.error(error)
          console.error(`cannot reconnect hub ${hub.name}\n`);
        }
      }
    });

    if (!isMobile) {

      effect(async () => await emit<Language>('language_changed', this.settingsService.language()));

      effect(async () => await emit<boolean>('dark_mode_changed', this.settingsService.darkMode()));

      effect(async () => {

        const floatingWindowAnchor = this.settingsService.floatingWindowAnchor();

        await untracked(async () => await emit<[WindowAnchor, number]>(
          'floating_position', [floatingWindowAnchor, this.settingsService.floatingWindowOffset()]));
      });

      effect(async () => {

        const floatingWindowEnabled = this.settingsService.floatingWindow();

        const floatingWindow = await Window.getByLabel('floating');

        if (floatingWindowEnabled) {

          if (floatingWindow) {
            await floatingWindow.show();
          } else {

            await createWindow(
              this.ngZone,
              'floating',
              'floating',
              {
                width: 0,
                height: 0,
                visible: false,
                focus: false,
                shadow: false,
                transparent: platform() != 'macos',
                alwaysOnTop: true,
                skipTaskbar: true,
                resizable: false
              }
            );
          }

        } else {
          await floatingWindow?.close();
        }
      });
    }
  }

  async ngOnInit() {

    timer(0, 60000).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => this.authService.refreshToken()
    });

    this.presenceHub.onPresenceUpdate.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: presenceInfo => this.presenceService.updatePresenceInfo(presenceInfo)
    });

    this.unlistenFns.push(await onOpenUrl(async urls => {

      const url = urls.find(url => url.startsWith('tel:'));

      if (!url)
        return;

      const currentWindow = getCurrentWindow();

      await currentWindow.show();
      await currentWindow.unminimize();
      await currentWindow.setFocus();

      await this.router.navigate(['/phone'], { queryParams: { url }});
    }));

    if (!isMobile) {

      toObservable(this.incomingCalls, { injector: this.injector }).pipe(
        takeUntilDestroyed(this.destroyRef),
        concatMap(() => from(this.handleIncomingCalls()))
      ).subscribe();

      this.callMonitoringHub.onCallEvent.pipe(
          takeUntilDestroyed(this.destroyRef),
          mergeMap(event => from(this.phoneService.handleCallMonitoringEvent(event)))
      ).subscribe();

      this.callPickupHub.onPickupAlert.pipe(
          takeUntilDestroyed(this.destroyRef),
          filter(([alert, lineId]) =>
              !this.phoneService.lines().find(line => line.number == alert.callingNumber
                  || line.number == alert.calledNumber || line.visLineId == lineId)
              && (alert.notificationPolicy == PickupNotificationPolicy.VisualAlert
                  || alert.notificationPolicy == PickupNotificationPolicy.AudioAndVisualAlert))
      ).subscribe({
        next: async ([alert, _]) => {

          if (this.settingsService.disableAllNotifications() || !this.settingsService.callPickupNotifications())
            return;

          if (alert.callingNumber == 'anonymous') {
            alert.anonymous = true;
          } else {

            const callingInfo = this.cacheService.getNumberInfo(alert.callingNumber);

            alert.callingName = callingInfo?.name
            alert.callingImageUrl = callingInfo?.imageUrl;
          }

          const calledInfo = this.cacheService.getNumberInfo(alert.calledNumber);

          alert.calledName = calledInfo?.name
          alert.calledImageUrl = calledInfo?.imageUrl;

          const notificationsPosition = this.settingsService.notificationsPosition();

          let position: Position;

          switch (notificationsPosition) {

            case "top-center":
              position = Position.TopCenter;
              break;

            case "bottom-right":
              position = Position.BottomRight;
              break;

            case "bottom-left":
              position = Position.BottomLeft;
              break;
          }

          await createWindowWithPayload<PickupAlertPayload>(
            this.ngZone,
            `pickup_alert_${nanoid()}`,
            'pickup-alert',
            {
              pickupAlert: alert,
              volume: this.settingsService.notificationsVolume(),
              output: this.mediaService.notificationsOutputDeviceId(),
              position: notificationsPosition
            },
            {
              width: notificationsPosition == 'top-center' ? 500 : 400,
              height: notificationsPosition == 'top-center' ? 100 : 140,
              resizable: false,
              position,
              visible: false,
              focus: false,
              alwaysOnTop: true,
              skipTaskbar: true,
              autoclose: 60000
            }
          );
        }
      });

      listenAsObservable<string>(this.ngZone, 'call_answer').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: async id => {

          const call = this.phoneService.calls().find(call => call.id == id);

          if (!call)
            return;

          const currentWindow = getCurrentWindow();

          await currentWindow.show();
          await currentWindow.unminimize();
          await currentWindow.setFocus();

          await this.phoneService.accept(call);
        }
      });

      listenAsObservable<string>(this.ngZone, 'call_reject').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: async id => {

          const call = this.phoneService.calls().find(call => call.id == id);

          if (call)
            await this.phoneService.reject(call);
        }
      });

      listenAsObservable<string>(this.ngZone, 'lost_call_callback').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: async number => {

          const currentWindow = getCurrentWindow();

          await currentWindow.show();
          await currentWindow.unminimize();
          await currentWindow.setFocus();

          await this.phoneService.call(number);
        }
      });

      listenAsObservable<number>(this.ngZone, 'floating_offset').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: offset => this.settingsService.setFloatingWindowOffset(offset)
      });

      listenAsObservable(this.ngZone, 'floating_ready').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: async () => {

          await emit<[WindowAnchor, number]>('floating_position',
            [this.settingsService.floatingWindowAnchor(), this.settingsService.floatingWindowOffset()]);

          await emit<Call | null>('active_call', this.phoneService.activeCall());

          await emit<ContactSearchItem[]>('contact_search_items', this.searchService.contactSearchItems());

          await emit<PresenceInfo[]>('presence_info', this.presenceService.presenceInfo());
        }
      });

      listenAsObservable<string>(this.ngZone, 'call').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: number => this.phoneService.call(number)
      });

      listenAsObservable<Call>(this.ngZone, 'accept').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: call => this.phoneService.accept(call)
      });

      listenAsObservable<Call>(this.ngZone, 'reject').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: call => this.phoneService.reject(call)
      });

      listenAsObservable<Call>(this.ngZone, 'cancel').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: call => this.phoneService.cancel(call)
      });

      listenAsObservable<Call>(this.ngZone, 'drop').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: call => this.phoneService.drop(call)
      });

      listenAsObservable<Call>(this.ngZone, 'toggle_mute').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: call => this.phoneService.toggleMute(call)
      });

      listenAsObservable<Call>(this.ngZone, 'toggle_hold').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: call => this.phoneService.toggleHold(call)
      });

      listenAsObservable<PickupAlert>(this.ngZone, 'call_pickup').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: async alert => {

          const activeLine = this.phoneService.activeLine();

          if (!activeLine)
            return;

          this.phoneService.setAutoAcceptPickupCalls(true);

          const currentWindow = getCurrentWindow();

          await currentWindow.show();
          await currentWindow.unminimize();
          await currentWindow.setFocus();

          this.callControlApiService.pickup(alert.code, alert.tenantCode,
            activeLine.number, alert.calledNumber).pipe(
            takeUntilDestroyed(this.destroyRef),
            finalize(() => {

              timer(5000).pipe(
                takeUntilDestroyed(this.destroyRef)
              ).subscribe({
                next: () => this.phoneService.setAutoAcceptPickupCalls(false)
              });
            })
          ).subscribe();
        }
      });

      this.phoneService.setupLinphoneEventListeners();

      await this.linphoneService.initialize();

      await this.settingsService.reloadCodecs(MediaCodecType.Audio);

      await this.settingsService.reloadCodecs(MediaCodecType.Video);

      effect(() => this.linphoneService.setAudioCodecs(
        this.settingsService.audioCodecs()
          .sort((a, b) => a.position > b.position ? 1 : -1)
          .map(codec => ({ mimeType: codec.name, clockRate: codec.clockRate,
            channels: codec.channels, enabled: codec.enabled }))
      ), { injector: this.injector });

      effect(() => this.linphoneService.setVideoCodecs(
        this.settingsService.videoCodecs()
          .sort((a, b) => a.position > b.position ? 1 : -1)
          .map(codec => ({ mimeType: codec.name, clockRate: codec.clockRate,
            channels: codec.channels, enabled: codec.enabled }))
      ), { injector: this.injector });

      effect(() => this.linphoneService.setIpv6Enabled(
        this.settingsService.ipv6Enabled()), { injector: this.injector });

      if (!this.settingsService.downloadOpenH264ModalShown() && await this.linphoneService.canDownloadOpenH264()
        && !await this.linphoneService.checkOpenH264()) {

        this.modalService.custom(DownloadOpenH264ModalComponent);

        this.settingsService.setDownloadOpenH264ModalShown(true);
      }
    }

    const version = await getVersion();

    const lastInstalledVersion = await this.storageService.getLastInstalledVersion();

    if (lastInstalledVersion != version) {
      this.modalService.custom(ChangelogModalComponent);
      await this.storageService.setLastInstalledVersion(version);
    }

    combineLatest([
      toObservable(this.authService.user, { injector: this.injector }),
      toObservable(this.authService.tenant, { injector: this.injector })
    ]).pipe(
      takeUntilDestroyed(this.destroyRef),
      first(([user, tenant]) => !!user && !!tenant)
    ).subscribe({
      next: async () => {

        combineLatest([
          timer(0, 60000),
          toObservable(this.authService.user, { injector: this.injector })
        ]).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: this.managePhonesService.reloadPhones
        });

        timer(0, 300000).pipe(
          takeUntilDestroyed(this.destroyRef),
          mergeMap(() => forkJoin([
            from(this.cacheService.reloadContacts()).pipe(
              catchError(() => of(null))
            ),
            from(this.cacheService.reloadUsers()).pipe(
              catchError(() => of(null))
            ),
            from(this.cacheService.reloadLines()).pipe(
              catchError(() => of(null))
            ),
            from(this.cacheService.reloadDepartments()).pipe(
              catchError(() => of(null))
            ),
            from(this.cacheService.reloadSpeedDials()).pipe(
              catchError(() => of(null))
            )
          ]))
        ).subscribe();

        timer(0, 60000).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: () => this.phoneService.updateActiveLineForward()
        });

        await Promise.all([
          this.mediaService.init(),
          this.notificationsService.init(),
          this.recentsService.init(),
          this.lostCallsService.init()
        ]);

        // WINDOWS_ONLY: Auto re-register on user/tenant change or every 60s
        // On mobile, Linphone SDK handles registration persistence automatically
        // Modified by Claude Code on 2025-11-22
        if (isMobile) {
          await this.phoneService.register();
        } else {

          combineLatest([
            timer(0, 60000),
            toObservable(this.authService.user, {injector: this.injector}),
            toObservable(this.authService.tenant, {injector: this.injector})
          ]).pipe(
            takeUntilDestroyed(this.destroyRef)
          ).subscribe({
            next: () => this.phoneService.register()
          });
        }
      }
    });

    if (platform() == 'windows' && !(await isDev()) && environment.msStoreAppId)
      timer(0, 86400000).pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: async () => {

          try {

            const installedVersionNumber = parseInt(
              JSON.parse((await Command.create('get-installed-package-info').execute()).stdout).Version
                .replaceAll('.', ''));

            const latestMsStoreVersionNumber = parseInt(
              (await firstValueFrom(this.updateService.getMsStoreLatestVersion()))
                .replaceAll('.', ''));

            if (installedVersionNumber < latestMsStoreVersionNumber) {

              console.info(`new version available: ${latestMsStoreVersionNumber}`);

              this.modalService.confirm(
                'update.update_available',
                'update.update_confirm',
                {
                  accept: async () => {
                    await openUrl(`ms-windows-store://pdp/?ProductId=${environment.msStoreAppId}`);
                    await exit(0);
                  }
                }
              );
            }

          } catch (error) {
            console.error(error)
            console.error('cannot retrieve app update info\n');
          }
        }
      });

    interval(60000).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => this.debugService.cleanup()
    });
  }

  async ngOnDestroy() {

    if (!isMobile)
      await (await Window.getByLabel('floating'))?.close();

    for (const hub of this.hubs)
      await hub.disconnect();

    for (const unlistenFn of this.unlistenFns) {

      try {
        unlistenFn();
      } catch (error) {}
    }

    await this.phoneService.unregister();

    this.phoneService.cleanup();

    this.modalService.dismissAll();

    this.toastService.closeAll();
  };

  @HostListener('window:keydown', ['$event'])
  protected onKeyDown(event: KeyboardEvent) {

    if (isMobile || !(event.ctrlKey && event.shiftKey && event.key.toLowerCase() == 'q'))
      return;

    this.layoutService.setShowDebug(true);
  }

  private async handleIncomingCalls() {

    if (this.settingsService.disableAllNotifications() || !this.settingsService.callsNotifications())
      return;

    const linesCount = this.phoneService.lines().length;

    const notificationPosition = this.settingsService.notificationsPosition();

    const incomingCallsWindowLabel = 'incoming_calls';

    const incomingCallsWindow = await Window.getByLabel(incomingCallsWindowLabel);

    if (!incomingCallsWindow) {

      await createWindowWithPayload<IncomingCallsPayload>(
        this.ngZone,
        incomingCallsWindowLabel,
        'incoming-calls',
        { linesCount, calls: this.incomingCalls(), notificationPosition },
        {
          width: 0,
          height: 0,
          resizable: false,
          visible: false,
          focus: false,
          alwaysOnTop: true,
          skipTaskbar: true,
          autoclose: 60000
        }
      );

    } else {

      await emit<IncomingCallsPayload>(
        `${incomingCallsWindowLabel}_refresh`,
        { linesCount, calls: this.incomingCalls(), notificationPosition }
      );
    }
  }
}
