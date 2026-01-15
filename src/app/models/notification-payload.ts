import {Notification} from "./notification";

export interface NotificationPayload {
  notification: Notification;
  volume: number;
  output: string | null;
}
