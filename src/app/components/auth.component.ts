import {Component, OnInit, Signal} from '@angular/core';
import {NgOptimizedImage} from '@angular/common';
import {RouterOutlet} from "@angular/router";
import {SettingsService} from "../services/settings.service";
import {TauriService} from "../services/tauri.service";

@Component({
  standalone: true,
  imports: [
    RouterOutlet,
    NgOptimizedImage
  ],
  template: `
    <div class="d-flex h-100">
      <div class="m-auto">
        <div class="d-flex flex-column align-items-center mh-50 my-4 mx-3">
          <div class="mb-4">
            @if (darkMode()) {
              <!--suppress HtmlUnknownTarget -->
              <img ngSrc="/logo_white.png" width="200" height="87">
            } @else {
              <!--suppress HtmlUnknownTarget -->
              <img ngSrc="/logo.png" width="200" height="87">
            }
          </div>
          <div class="card" style="min-width: 275px; max-width: 350px;">
            <div class="card-body">
              <router-outlet />
            </div>
          </div>
          <div class="small text-center text-muted mt-3">VIS X v{{ version }}</div>
        </div>
      </div>
    </div>
  `
})
export class AuthComponent implements OnInit {

  protected version?: string;

  protected readonly darkMode: Signal<boolean> = this.settingsService.darkMode;

  constructor(private readonly settingsService: SettingsService,
              private readonly tauriService: TauriService) {}

  async ngOnInit() {
    this.version = await this.tauriService.getVersion();
  }
}
