import {NotificationType} from "./notification-type";
import {DateTime} from "luxon";

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  content: string;
  dateTime: DateTime;
  payload?: any;
  read?: boolean;
  translateTitle?: boolean;
  translateContent?: boolean;
}
