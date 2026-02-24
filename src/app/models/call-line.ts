import {PhoneLineProvider} from "./phone-line-provider";

export interface CallLine {
  number: string;
  name: string;
  provider: PhoneLineProvider;
  deviceName: string;
}
