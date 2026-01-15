import {Component, Signal} from "@angular/core";
import {NgOptimizedImage} from "@angular/common";
import {SettingsService} from "../services/settings.service";

@Component({
  selector: 'app-splash',
  standalone: true,
  imports: [
    NgOptimizedImage
  ],
  template: `
    <div class="d-flex align-items-center justify-content-center bg-body position-absolute w-100 h-100" data-tauri-drag-region>
      @if (darkMode()) {
        <!--suppress HtmlUnknownTarget -->
        <img ngSrc="/logo_white.png" width="200" height="87" data-tauri-drag-region>
      } @else {
        <!--suppress HtmlUnknownTarget -->
        <img ngSrc="/logo.png" width="200" height="87" data-tauri-drag-region>
      }
    </div>
  `
})
export class SplashComponent {

  protected readonly darkMode: Signal<boolean> = this.settingsService.darkMode;

  constructor(private readonly settingsService: SettingsService) {}
}
