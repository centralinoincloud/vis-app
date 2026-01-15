import {NotificationPosition} from "./notification-position";
import {Call} from "./call";

export interface LostCallPayload {
  call: Call;
  position: NotificationPosition;
  volume: number;
  output: string | null;
}
