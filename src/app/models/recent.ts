import {CallDirection} from "./call-direction";
import {CallOutcome} from "./call-outcome";
import {NumberInfo} from "./number-info";
import {CallLine} from "./call-line";

export interface Recent {
  id: string;
  callId: string;
  number: string;
  time: number;
  type: CallDirection;
  line: CallLine;
  numberInfo?: NumberInfo;
  duration?: number;
  anonymous?: boolean;
  outcome?: CallOutcome;
}
