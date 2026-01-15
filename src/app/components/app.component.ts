import {Component, DestroyRef, HostListener, OnDestroy, OnInit, Signal} from "@angular/core";
import {TranslateModule} from "@ngx-translate/core";
import {TopbarComponent} from "./topbar.component";
import {Router, RouterOutlet} from "@angular/router";
import {ToastsComponent} from "./toasts.component";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faTimes} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {timer} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {SettingsService} from "../services/settings.service";
import {TauriService} from "../services/tauri.service";
import {AuthService} from "../services/auth.service";
import {SplashComponent} from "./splash.component";
import {Position} from "@tauri-apps/plugin-positioner";
import {PhysicalPosition} from "@tauri-apps/api/dpi";
import {WindowAnchor} from "../models/window-anchor";
import {LayoutService} from "../services/layout.service";
import {StorageService} from "../services/storage.service";
import {Language} from "../models/language";
import {attachConsole} from "@tauri-apps/plugin-log";
import {UnlistenFn} from "@tauri-apps/api/event";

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
           {{ isFloatingWindow ? ('anchor-' + floatingAnchor()) : '' }}">
        <router-outlet />
      </div>
    }
  `
})
export class AppComponent implements OnInit, OnDestroy {

  protected initialized: boolean = false;

  protected isMainWindow: boolean = false;

  protected isFloatingWindow: boolean = false;

  protected readonly isMobile: boolean = this.tauriService.isMobile;

  protected readonly floatingAnchor: Signal<WindowAnchor> = this.settingsService.floatingWindowAnchor;

  protected readonly fasTimes: IconDefinition = faTimes;

  private detachConsole?: UnlistenFn;

  constructor(private readonly router: Router,
              private readonly authService: AuthService,
              private readonly settingsService: SettingsService,
              private readonly tauriService: TauriService,
              private readonly layoutService: LayoutService,
              private readonly storageService: StorageService,
              private readonly destroyRef: DestroyRef) {}

  async ngOnInit() {

    this.detachConsole = await attachConsole();

    this.layoutService.updateBreakpoint();

    await this.settingsService.init();

    await this.updateSafeArea();

    if (this.tauriService.isMobile) {

      this.isMainWindow = true;

      await this.authService.init();

      this.initialized = true;

      return;
    }

    this.tauriService.listen<Position>(`${this.tauriService.getWindow().label}_move`).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async position => {

        await this.tauriService.moveWindow(position);

        const window = this.tauriService.getWindow();

        const windowPosition = await window.outerPosition();

        switch (position) {

          case Position.TopCenter:
            await window.setPosition(new PhysicalPosition(windowPosition.x, windowPosition.y + 5));
            break;

          case Position.BottomRight:
            await window.setPosition(new PhysicalPosition(windowPosition.x - 5, windowPosition.y - 50));
            break;

          case Position.BottomLeft:
            await window.setPosition(new PhysicalPosition(windowPosition.x + 5, windowPosition.y - 50));
            break;
        }
      }
    });

    await this.tauriService.emit(`${this.tauriService.getWindow().label}_window_ready`);

    timer(100).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async () => {

        if (this.router.url == '/floating')
          this.isFloatingWindow = true;

        if (['/notification', '/call-incoming', '/lost-call', '/pickup-alert', '/floating'].includes(this.router.url)) {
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

    this.tauriService.windowListen<Language>('language_changed').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: language => {

        if (!this.isMainWindow)
          this.settingsService.setLanguage(language);
      }
    })

    this.tauriService.windowListen<boolean>('dark_mode_changed').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: darkMode => {

        if (!this.isMainWindow)
          this.settingsService.toggleDarkMode(darkMode);
      }
    })
  }

  ngOnDestroy() {
    this.detachConsole?.();
  }

  @HostListener('window:resize')
  protected async onWindowResized() {

    this.layoutService.updateBreakpoint();

    await this.updateSafeArea();
  }

  private async updateSafeArea() {

    if (!this.tauriService.isMobile)
      return;

    const insets = await this.tauriService.getInsets();

    const root: HTMLElement = document.querySelector(':root')!;

    for (const direction of ['top', 'right', 'bottom', 'left'])
      root.style.setProperty(`--safe-area-inset-${direction}`, `${(insets as any)[direction]}px`);
  }
}
