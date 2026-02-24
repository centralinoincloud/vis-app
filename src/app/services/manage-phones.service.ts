import {computed, Injectable, Signal, signal, WritableSignal} from "@angular/core";
import {firstValueFrom} from "rxjs";
import {AuthService} from "./auth.service";
import {PhoneApiService} from "./phone-api.service";
import { Phone } from "../models/phone";
import {ManagePhone} from "../models/manage-phone";

@Injectable({
  providedIn: 'root'
})
export class ManagePhonesService {

  private readonly _phones: WritableSignal<Phone[]> = signal<Phone[]>([]);

  readonly managePhones: Signal<ManagePhone[]> = computed<ManagePhone[]>(() =>
    this._phones().flatMap(phone => phone.linePhones
      .sort((a, b) => a.position > b.position ? -1 : 1)
      .map((linePhone, index) => ({
        phoneId: phone.id,
        lineId: linePhone.lineId,
        macAddress: phone.macAddress,
        lineIndex: index,
        phoneLabel: phone.phoneModel.label,
        lineLabel: `${linePhone.lineNumber} - ${linePhone.lineName}`,
        ring: linePhone.ringEnabled ?? false,
        loading: false,
        deviceName: phone.deviceName
      }))));

  constructor(private readonly authService: AuthService,
              private readonly phoneApiService: PhoneApiService) {}

  readonly reloadPhones: () => Promise<void> = async () =>
    this._phones.set((await Promise.all(
      (this.authService.user()?.phones ?? [])
        .filter(phone => !phone.deleted)
        .map(phone => firstValueFrom(this.phoneApiService.getPhone(phone.id))
          .then(result => result.element)
          .catch(() => null))
    )).filter(phone => !!phone));

  async togglePhoneRing(managePhone: ManagePhone) {

    managePhone.loading = true;

    try {

      const result = await firstValueFrom(this.phoneApiService.getPhone(managePhone.phoneId));

      if (result.element) {

        await firstValueFrom(this.phoneApiService.updatePhone(
          managePhone.phoneId,
          {
            ...result.element,
            linePhones: result.element.linePhones.map(linePhone => {

              if (linePhone.lineId == managePhone.lineId)
                linePhone.ringEnabled = !managePhone.ring;

              return linePhone;
            })
          }
        ));

        managePhone.ring = !managePhone.ring;
      }

    } finally {
      managePhone.loading = false;
    }
  }
}
