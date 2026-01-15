import {ForwardMode} from "./forward-mode";

export interface PhoneLineForward {
  mode: ForwardMode;
  number?: string;
  lineId?: number;
  lineLabel?: string;
  departmentId?: number;
  departmentName?: string;
  voiceMail?: boolean;
}
