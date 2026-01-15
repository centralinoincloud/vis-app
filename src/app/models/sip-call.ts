import {SipMessage} from "./sip-message";

export interface SipCall {
  id: string;
  messages: SipMessage[];
}
