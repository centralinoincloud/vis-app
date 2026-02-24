import {Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, effect, untracked, ViewChild} from '@angular/core';
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faEye} from '@fortawesome/free-solid-svg-icons';
import {TranslateModule} from "@ngx-translate/core";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {ModalComponent} from "../ui/modal.component";
import {PresenceStatus} from "../../models/presence-status";
import {PresenceApiService} from "../../services/presence-api.service";
import {PresenceService} from "../../services/presence.service";
import {AuthService} from "../../services/auth.service";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    ModalComponent,
  ],
  template: `
    <ui-modal #modal [title]="'presence.set_status' | translate" [icon]="fasEye" [footer]="false">
      <modal-body>
        <div class="d-flex align-items-center selectable border-bottom gap-3 p-3"
             [class.active]="userPresenceStatus == presenceStatus.Available"
             (click)="setPresenceStatus(presenceStatus.Available)">
          <div class="rounded-circle bg-success" style="width: 1rem; height: 1rem;"></div>
          <div>{{ 'presence.statuses.available' | translate }}</div>
        </div>
        <div class="d-flex align-items-center selectable border-bottom gap-3 p-3"
             [class.active]="userPresenceStatus == presenceStatus.Away"
             (click)="setPresenceStatus(presenceStatus.Away)">
          <div class="rounded-circle bg-warning" style="width: 1rem; height: 1rem;"></div>
          <div>{{ 'presence.statuses.away' | translate }}</div>
        </div>
        <div class="d-flex align-items-center selectable gap-3 p-3"
             [class.active]="userPresenceStatus == presenceStatus.DoNotDisturb"
             (click)="setPresenceStatus(presenceStatus.DoNotDisturb)">
          <div class="rounded-circle bg-danger" style="width: 1rem; height: 1rem;"></div>
          <div>{{ 'presence.statuses.donotdisturb' | translate }}</div>
        </div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class SetPresenceStatusModal {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  protected userPresenceStatus: PresenceStatus = PresenceStatus.Unknown;

  protected readonly presenceStatus: typeof PresenceStatus = PresenceStatus;

  protected readonly fasEye: IconDefinition = faEye;

  constructor(private readonly presenceApiService: PresenceApiService,
              private readonly presenceService: PresenceService,
              private readonly authService: AuthService,
              private readonly destroyRef: DestroyRef) {

    effect(() => {

      const presenceInfoList = this.presenceService.presenceInfo();

      untracked(() => {

        const presenceInfo = presenceInfoList.find(presenceInfo =>
          presenceInfo.username == this.authService.user()?.username);

        this.userPresenceStatus = presenceInfo
          ? this.presenceService.getComputedPresenceStatus(presenceInfo) : PresenceStatus.Unknown;
      })
    });
  }

  protected setPresenceStatus(status: PresenceStatus) {

    if (this.userPresenceStatus == status)
      return;

    this.presenceApiService.setStatus(status).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();

    const presenceInfo = this.presenceService.presenceInfo().find(presenceInfo =>
      presenceInfo.username == this.authService.user()?.username);

    if (presenceInfo) {
      this.presenceService.updatePresenceInfo({...presenceInfo, personStatus: status});
    } else {

      const user = this.authService.user();

      if (user)
        this.presenceService.updatePresenceInfo({
          tenantId: user.tenantId,
          username: user.username,
          phoneStatus: PresenceStatus.Unknown,
          personStatus: status
        });
    }

    this.modal?.close();
  }
}
