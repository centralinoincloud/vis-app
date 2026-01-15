import { PhoneModelType } from "./phone-model-type";

export interface PhoneModel {
  id: number;
  name: string;
  label: string;
  modelTypeId: PhoneModelType;
}
