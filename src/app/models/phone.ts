import {PhoneModel} from "./phone-model";
import {LinePhone} from "./line-phone";
import {Blf} from "./blf";

export interface Phone {
  id: number;
  userId: number;
  macAddress: string;
  phoneModel: PhoneModel;
  linePhones: LinePhone[];
  blFs: Blf[];
  visUser: string;
  onSecondaryPBX?: boolean;
  phoneControlEnabled?: boolean;
  deleted?: boolean;
  deviceName?: string;
  protocol?: string;
  srtp?: boolean;
  locationId: number;
  jTapiEnabled?: boolean;
}
