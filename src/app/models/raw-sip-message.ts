import {SipMessageDirection} from "./sip-message-direction";

export interface RawSipMessage {
  id: string;
  message: string;
  direction: SipMessageDirection;
  time: number;
}
