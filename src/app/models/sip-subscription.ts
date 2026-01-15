import {SipSubscriptionStatus} from "./sip-subscription-status";

export interface SipSubscription {
  id: string;
  uri: string;
  event: string;
  status: SipSubscriptionStatus;
}
