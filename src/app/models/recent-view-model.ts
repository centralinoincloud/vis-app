import {Recent} from "./recent";
import {PresenceStatus} from "./presence-status";

export interface RecentViewModel extends Recent {
  dateLabel?: string;
  username?: string;
  imageUrl?: string;
  presenceStatus?: PresenceStatus;
}
