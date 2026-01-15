import {CallEventType} from "./call-event-type";

export interface CallEvent {
  type: CallEventType;
  tenantId: number;
  macAddress: string;
  lineNumber: string;
  callId: string;
  caller: string;
  called: string;
}
