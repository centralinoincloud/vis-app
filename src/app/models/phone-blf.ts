import {PresenceStatus} from "./presence-status";
import {BlfStatus} from "./blf-status";

export interface PhoneBlf {
  label: string;
  position: number;
  initials: string;
  color: string;
  number?: string;
  imageUrl?: string;
  username?: string;
  status?: BlfStatus;
  presenceStatus?: PresenceStatus;
}
