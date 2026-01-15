import {RawSipMessage} from "./raw-sip-message";
import {SipMessageType} from "./sip-message-type";

export interface SipMessage extends RawSipMessage {
  type: SipMessageType;
  method: string;
  statusCode?: number;
  reason?: string;
  from: string;
  fromUser?: string;
  to: string;
  toUser?: string;
  callId: string;
  cseq: number;
}
