import {PickupAlert} from "./pickup-alert";
import {NotificationPosition} from "./notification-position";

export interface PickupAlertPayload {
  pickupAlert: PickupAlert;
  volume: number;
  output: string | null;
  position: NotificationPosition;
}
