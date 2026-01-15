import {PickupNotificationPolicy} from "./pickup-notification-policy";

export interface PickupAlert {
  code: string;
  tenantCode: string;
  callingNumber: string;
  calledNumber: string;
  linesIds: number[];
  label: string;
  priority: number;
  notificationPolicy: PickupNotificationPolicy,
  callingName?: string;
  calledName?: string;
  callingImageUrl?: string;
  calledImageUrl?: string;
  anonymous?: boolean;
}
