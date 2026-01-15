import {Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, OnInit} from '@angular/core';
import {TranslateService} from "@ngx-translate/core";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {firstValueFrom, forkJoin} from "rxjs";
import {map} from "rxjs/operators";
import {TauriService} from "../../services/tauri.service";
import {ModalComponent} from "../ui/modal.component";
import {faClockRotateLeft} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";

@Component({
  standalone: true,
  imports: [
    ModalComponent
  ],
  template: `
    <ui-modal [title]="showPreviousVersions ? 'Changelog' : ('VIS X v' + versions[0])" [icon]="fasClockRotateLeft"
              [footer]="false">
      <modal-body>
        <div class="overflow-y-auto px-3 py-2" style="max-height: 80vh;">
          @for (version of versions; track $index; let i = $index) {
            @if (showPreviousVersions) {
              <div class="h5 mt-2 mb-1" [class.mt-3]="i > 0">v{{ version }}</div>
            }
            @for (line of changelogs[version]; track line) {
              <div class="py-1">• {{ line }}</div>
            }
          }
        </div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class ChangelogModalComponent implements OnInit {

  showPreviousVersions: boolean = false;

  protected versions: string [] = [];

  protected readonly changelogs: { [key: string]: string[] } = {};

  protected readonly fasClockRotateLeft: IconDefinition = faClockRotateLeft;

  constructor(private readonly tauriService: TauriService,
              private readonly translateService: TranslateService,
              private readonly destroyRef: DestroyRef) {}

  async ngOnInit() {

    this.versions = [await this.tauriService.getVersion()];

    if (this.showPreviousVersions)
      this.versions.push(...Object.keys(await firstValueFrom(this.translateService.get('changelog')).catch(() => {})));

    this.versions = [...new Set(this.versions)];

    forkJoin(this.versions.map(version => this.translateService.get(`changelog.${version}`).pipe(
      map(value => ({ version, changelog: value.split('|') }))
    ))).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: changelogs => {

        for (const changelog of changelogs)
          this.changelogs[changelog.version] = changelog.changelog;
      }
    });
  }
}
