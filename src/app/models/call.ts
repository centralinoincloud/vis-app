import {CallStatus} from "./call-status";
import {CallType} from "./call-type";
import {NumberInfo} from "./number-info";
import {CallLine} from "./call-line";
import {CallOutcome} from "./call-outcome";

export interface Call {
  id: string;
  lineId: string;
  line: CallLine;
  callId: string;
  status: CallStatus;
  type: CallType;
  number: string;
  anonymous?: boolean;
  numberInfo?: NumberInfo;
  startTime?: number;
  video?: boolean;
  mute?: boolean;
  held?: boolean;
  typed?: string;
  outcome?: CallOutcome;
  recentId?: string;
  inputVolume: number;
  outputVolume: number;
}
