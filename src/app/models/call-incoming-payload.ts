import {Call} from "./call";
import {NotificationPosition} from "./notification-position";

export interface CallIncomingPayload {
  call: Call;
  position: NotificationPosition;
}
