import {Call} from "./call";
import {NotificationPosition} from "./notification-position";

export interface IncomingCallsPayload {
  linesCount: number;
  calls: Call[];
  notificationPosition: NotificationPosition;
}
