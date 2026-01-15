import {PresenceStatus} from "./presence-status";
import {BlfStatus} from "./blf-status";

export interface PresenceInfo {
  tenantId: number;
  username: string;
  phoneStatus: PresenceStatus;
  personStatus: PresenceStatus;
  blfStatus?: BlfStatus;
}
