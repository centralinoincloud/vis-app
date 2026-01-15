import {Component, DestroyRef, OnInit} from '@angular/core';
import {ItemCircleComponent} from "./ui/item-circle.component";
import {TranslateModule} from "@ngx-translate/core";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {finalize, mergeMap, of} from "rxjs";
import {ToastService} from "../services/toast.service";
import {SpinnersComponent} from "./ui/spinners.component";
import {RemoteDestinationApiService} from "../services/remote-destination-api.service";
import {RemoteDestination} from "../models/remote-destination";

@Component({
  selector: 'app-remote-destinations',
  standalone: true,
  imports: [
    ItemCircleComponent,
    TranslateModule,
    SpinnersComponent
  ],
  template: `
    @if (loading) {
      <div class="d-flex align-items-center justify-content-center h-100">
        <ui-spinners />
      </div>
    } @else {
      @if (remoteDestinations.length == 0) {
        <div class="d-flex align-items-center justify-content-center h-100">
          <div class="fs-6 fw-bold">{{ 'remote_destinations.no_remote_destination_available' | translate }}</div>
        </div>
      } @else {
        @for (remoteDestination of remoteDestinations; track remoteDestination.id) {
          <div class="d-flex align-items-center justify-content-between border-bottom gap-3 ps-3">
            <ui-item-circle [text]="remoteDestination.name" [size]="'sm'" />
            <div class="flex-grow-1 text-truncate user-select-none minw-0 py-2">
              <div>{{ remoteDestination.name }}</div>
              <div class="small text-muted">{{ remoteDestination.destination }}</div>
            </div>
            <div class="form-check form-switch">
              <input class="form-check-input" type="checkbox" role="switch"
                     [checked]="remoteDestination.enabled"
                     [disabled]="remoteDestination.updating"
                     (change)="toggleEnabled(remoteDestination)">
            </div>
          </div>
        }
      }
    }
  `
})
export class RemoteDestinationsComponent implements OnInit {

  protected loading: boolean = true;

  protected remoteDestinations: (RemoteDestination & { updating: boolean })[] = [];

  constructor(private readonly remoteDestinationApiService: RemoteDestinationApiService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.remoteDestinationApiService.getRemoteDestinations().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading = false)
    ).subscribe({
      next: remoteDestinations =>
        this.remoteDestinations = remoteDestinations.map(remoteDestination =>
          ({ ...remoteDestination, updating: false })),
      error: () => this.toastService.error()
    });
  }

  protected toggleEnabled(remoteDestination: RemoteDestination & { updating: boolean }) {

    if (remoteDestination.updating)
      return;

    remoteDestination.updating = true;

    this.remoteDestinationApiService.getRemoteDestination(remoteDestination.id).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => remoteDestination.updating = false),
      mergeMap(result => {

        if (!result.element) {
          this.toastService.error(result.error);
          return of(null);
        }

        return this.remoteDestinationApiService.updateRemoteDestination(
          { ...result.element, enabled: !result.element.enabled });
      })
    ).subscribe({
      next: result => {

        if (!result?.element) {
          this.toastService.error(result?.error);
        } else {
          remoteDestination.enabled = result!.element.enabled;
        }
      },
      error: () => this.toastService.error()
    });
  }
}
