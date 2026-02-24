import {CallStatus} from "./call-status";
import {CallDirection} from "./call-direction";
import {NumberInfo} from "./number-info";
import {CallLine} from "./call-line";
import {CallOutcome} from "./call-outcome";

export interface Call {
  id: string;
  lineId: string;
  line: CallLine;
  callId: string;
  status: CallStatus;
  direction: CallDirection;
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
  inConference: boolean;
}
