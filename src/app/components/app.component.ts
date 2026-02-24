import {Component, DestroyRef, HostListener, NgZone, OnInit, Signal} from "@angular/core";
import {TranslateModule} from "@ngx-translate/core";
import {TopbarComponent} from "./topbar.component";
import {Router, RouterOutlet} from "@angular/router";
import {ToastsComponent} from "./toasts.component";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faTimes} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {interval, timer} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {SettingsService} from "../services/settings.service";
import {AuthService} from "../services/auth.service";
import {SplashComponent} from "./splash.component";
import {moveWindow, Position} from "@tauri-apps/plugin-positioner";
import {PhysicalPosition} from "@tauri-apps/api/dpi";
import {WindowAnchor} from "../models/window-anchor";
import {LayoutService} from "../services/layout.service";
import {StorageService} from "../services/storage.service";
import {Language} from "../models/language";
import {attachConsole} from "@tauri-apps/plugin-log";
import {emit} from "@tauri-apps/api/event";
import {Logger} from "../../logger";
import {getCurrentWindow} from "@tauri-apps/api/window";
import {isMobile, listenAsObservable} from "../common/tauri-utils";
import {platform} from "@tauri-apps/plugin-os";

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    TopbarComponent,
    RouterOutlet,
    ToastsComponent,
    FontAwesomeModule,
    TranslateModule,
    SplashComponent
  ],
  template: `
    @if (isMainWindow) {
      @if (initialized) {
        <div class="bg-body d-flex flex-column h-100">
          @if (!isMobile) {
            <app-topbar class="topbar" />
          }
          <div class="flex-grow-1 overflow-y-auto">
            <router-outlet />
          </div>
        </div>
      } @else {
        <app-splash />
      }
      <app-toasts />
    } @else if (initialized) {
      <div class="bg-body rounded-{{ isFloatingWindow ? 4 : 3 }} overflow-hidden h-100
           {{ isFloatingWindow ? ('anchor-' + floatingWindowAnchor()) : '' }}">
        <router-outlet />
      </div>
    }
  `
})
export class AppComponent implements OnInit {

  protected initialized: boolean = false;

  protected isMainWindow: boolean = false;

  protected isFloatingWindow: boolean = false;

  protected readonly isMobile: boolean = isMobile;

  protected readonly floatingWindowAnchor: Signal<WindowAnchor> = this.settingsService.floatingWindowAnchor;

  protected readonly fasTimes: IconDefinition = faTimes;

  constructor(private readonly router: Router,
              private readonly authService: AuthService,
              private readonly settingsService: SettingsService,
              private readonly layoutService: LayoutService,
              private readonly storageService: StorageService,
              private readonly destroyRef: DestroyRef,
              private readonly ngZone: NgZone,
              private readonly logger: Logger) {}

  async ngOnInit() {

    if (!isMobile)
      await attachConsole();

    this.layoutService.updateBreakpoint();

    await this.settingsService.init();

    if (isMobile) {

      if (platform() == 'android')
        await this.layoutService.updateInsets()

      this.isMainWindow = true;

      await this.authService.init();

      this.initialized = true;

      return;
    }

    listenAsObservable<Position>(this.ngZone, `${getCurrentWindow().label}_move`).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async position => {

        await moveWindow(position);

        const currentWindow = getCurrentWindow();

        const windowPosition = await currentWindow.outerPosition();

        switch (position) {

          case Position.TopCenter:
            await currentWindow.setPosition(new PhysicalPosition(windowPosition.x, windowPosition.y + 5));
            break;

          case Position.BottomRight:
            await currentWindow.setPosition(new PhysicalPosition(windowPosition.x - 5, windowPosition.y - 50));
            break;

          case Position.BottomLeft:
            await currentWindow.setPosition(new PhysicalPosition(windowPosition.x + 5, windowPosition.y - 50));
            break;
        }
      }
    });

    await emit(`${getCurrentWindow().label}_window_ready`);

    timer(100).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async () => {

        if (this.router.url == '/floating')
          this.isFloatingWindow = true;

        if (['/notification', '/incoming-calls', '/lost-call', '/pickup-alert', '/floating'].includes(this.router.url)) {
          this.initialized = true;
          this.storageService.readOnly = true;
          return;
        }

        this.isMainWindow = true;

        await this.authService.init();

        timer(100).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: () => this.initialized = true
        });
      }
    });

    if (!this.isMainWindow) {

      listenAsObservable<Language>(this.ngZone, 'language_changed').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: language => this.settingsService.setLanguage(language)
      });

      listenAsObservable<boolean>(this.ngZone, 'dark_mode_changed').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: darkMode => this.settingsService.setDarkMode(darkMode)
      });
    }

    if (!isMobile) {

      interval(60000).pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: () => this.logger.cleanup()
      });
    }
  }

  @HostListener('window:resize')
  protected async onWindowResized() {

    this.layoutService.updateBreakpoint();

    if (platform() == 'android')
      await this.layoutService.updateInsets();
  }
}
