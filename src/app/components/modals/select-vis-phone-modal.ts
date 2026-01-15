import {Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, ViewChild} from '@angular/core';
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import { faPhone} from '@fortawesome/free-solid-svg-icons';
import {TranslateModule} from "@ngx-translate/core";
import {ModalComponent} from "../ui/modal.component";
import {Phone} from "../../models/phone";
import {PhoneApiService} from "../../services/phone-api.service";
import {mergeMap} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {PhoneService} from "../../services/phone.service";
import {AuthService} from "../../services/auth.service";
import {SpinnersComponent} from "../ui/spinners.component";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    ModalComponent,
    SpinnersComponent,
  ],
  template: `
    <ui-modal #modal [title]="'phone.select_vis_phone' | translate" [icon]="fasPhone" [footer]="false">
      <modal-body>
        <div class="p-3">
          <div class="mb-3">{{ 'phone.select_vis_phone_help' | translate }}</div>
          @if (loading) {
            <div class="d-flex justify-content-center">
              <ui-spinners></ui-spinners>
            </div>
          } @else {
            @for (phone of phones; track phone.id) {
              <div class="clickable border-top px-3 py-2" (click)="select(phone.id)">
                <div>{{ phone.deviceName }}</div>
                <div class="small text-muted">{{ phone.macAddress}}</div>
              </div>
            }
          }
        </div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class SelectVisPhoneModal {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  protected loading: boolean = false;

  phones!: Phone[];

  deviceName!: string;

  protected readonly fasPhone: IconDefinition = faPhone;

  constructor(private readonly phoneApiService: PhoneApiService,
              private readonly phoneService: PhoneService,
              private readonly authService: AuthService,
              private readonly destroyRef: DestroyRef) {}

  protected select(id: number) {

    this.loading = true;

    this.phoneApiService.getPhone(id).pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(result => {

        if (!result.element)
          throw new Error(result.error);

        return this.phoneApiService.updatePhone(id, { ...result.element, deviceName: this.deviceName });
      })
    ).subscribe({
      next: async () => {

        this.modal?.dismiss();

        await this.authService.reloadUser();

        await this.phoneService.register();
      },
      error: error => {

        this.loading = false;

        console.error(error);
        console.error(`cannot set deviceName on phone ${id}\n`);
      }
    });
  }
}
