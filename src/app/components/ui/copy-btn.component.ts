import {Component, DestroyRef, input, InputSignal, ViewChild} from '@angular/core';
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faCheck, faClipboard} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {mergeMap, from, tap, timer} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";

@Component({
  selector: 'ui-copy-btn',
  standalone: true,
  imports: [
    FontAwesomeModule,
    NgbTooltip,
    TranslateModule
  ],
  template: `
    <button class="btn btn-clear" tabindex="-1" (click)="copy()"
            [triggers]="'manual'" #tooltip="ngbTooltip"
            [ngbTooltip]="'common.copied' | translate">
      <fa-icon [icon]="!copied ? fasClipboard : fasCheck" />
    </button>
  `
})
export class CopyBtnComponent {

  @ViewChild('tooltip') protected readonly tooltip?: NgbTooltip;

  readonly value: InputSignal<string> = input.required<string>();

  protected copied: boolean = false;

  protected readonly fasClipboard: IconDefinition = faClipboard;
  protected readonly fasCheck: IconDefinition = faCheck;

  constructor(private readonly destroyRef: DestroyRef) {}

  protected async copy() {

    if (!this.tooltip || this.copied) {
      await navigator.clipboard.writeText(this.value())
      return;
    }

    from(navigator.clipboard.writeText(this.value())).pipe(
      takeUntilDestroyed(this.destroyRef),
      tap(() => {
        this.copied = true;
        this.tooltip!.open();
      }),
      mergeMap(() => timer(1000))
    ).subscribe({
      next: () => {
        this.copied = false;
        this.tooltip!.close();
      }
    });
  }
}
