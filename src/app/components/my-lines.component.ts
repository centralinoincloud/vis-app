import {Component, DestroyRef, OnInit} from '@angular/core';
import {Line} from "../models/line";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {TranslateModule} from "@ngx-translate/core";
import {LineApiService} from "../services/line-api.service";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {finalize} from "rxjs";
import {ToastService} from "../services/toast.service";
import {LineComponent} from "./line.component";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {faChevronLeft} from "@fortawesome/free-solid-svg-icons";
import {SpinnersComponent} from "./ui/spinners.component";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";

@Component({
  selector: 'app-my-lines',
  standalone: true,
  imports: [
    ItemCircleComponent,
    TranslateModule,
    LineComponent,
    FaIconComponent,
    SpinnersComponent
  ],
  template: `
    @if (selectedLine) {
      <div class="d-flex flex-column">
        <div class="border-bottom">
          <div class="d-flex align-items-center">
            <div class="clickable text-center user-select-none border-end mw-6 p-3" (click)="selectedLine = undefined">
              <fa-icon [icon]="fasChevronLeft"></fa-icon>
            </div>
            <ui-item-circle [text]="selectedLine!.name" [size]="'sm'" class="ps-3" />
            <div class="flex-grow-1 text-truncate user-select-none w-0 p-3">
              {{ selectedLine!.number }} - {{ selectedLine!.name }}</div>
          </div>
        </div>
        <div class="flex-grow-1 overflow-y-auto minh-0">
          <app-line [lineId]="selectedLine!.id" />
        </div>
      </div>
    } @else {
      @if (loading) {
        <div class="d-flex align-items-center justify-content-center h-100">
          <ui-spinners />
        </div>
      } @else {
        @if (lines.length == 0) {
          <div class="d-flex align-items-center justify-content-center h-100">
            <div class="fs-6 fw-bold">{{ 'lines.no_line_available' | translate }}</div>
          </div>
        } @else {
          @for (line of lines; track line.id) {
            <div class="d-flex align-items-center selectable border-bottom" (click)="selectedLine = line">
              <ui-item-circle [text]="line.name" class="ps-3" [size]="'sm'" />
              <div class="flex-grow-1 text-truncate user-select-none w-0 p-3">{{ line.number }} - {{ line.name }}</div>
            </div>
          }
        }
      }
    }
  `
})
export class MyLinesComponent implements OnInit {

  protected loading: boolean = true;

  protected lines: Line[] = [];

  protected selectedLine?: Line;

  protected readonly fasChevronLeft: IconDefinition = faChevronLeft;

  constructor(private readonly lineApiService: LineApiService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.lineApiService.getOwnLines().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading = false)
    ).subscribe({
      next: lines => this.lines = lines.sort((a, b) => a.number > b.number ? 1 : -1),
      error: () => this.toastService.error()
    });
  }
}
