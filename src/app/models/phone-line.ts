import {PhoneLineForward} from "./phone-line-forward";
import {PhoneLineProvider} from "./phone-line-provider";
import {PhoneLineStatus} from "./phone-line-status";
import {PhoneBlf} from "./phone-blf";

export interface PhoneLine {
  id: string;
  provider: PhoneLineProvider;
  status: PhoneLineStatus;
  number: string;
  lineName: string;
  phoneModel: string;
  name: string;
  position: number;
  initials: string;
  voiceMailId?: number;
  forward?: PhoneLineForward;
  visLineId?: number;
  visPhoneId?: number;
  visPhoneMacAddress?: string;
  visAudioCodecId?: number;
  blfs: PhoneBlf[];
}
