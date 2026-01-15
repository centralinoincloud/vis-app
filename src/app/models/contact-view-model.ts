import {ContactViewModelType} from "./contact-view-model-type";
import {RecentViewModel} from "./recent-view-model";
import {PresenceStatus} from "./presence-status";

export interface ContactViewModel {
  id: string;
  name: string;
  type: ContactViewModelType;
  initials: string;
  color: string;
  contactId?: number;
  userId?: number;
  lineId?: number;
  departmentId?: number;
  speedDialId?: number;
  phoneNumbers?: string[];
  company?: string;
  mobile?: string;
  email?: string;
  line?: string;
  answeringNumber?: string;
  username?: string;
  imageUrl?: string;
  presenceStatus?: PresenceStatus;
  recents?: RecentViewModel[];
  members?: ContactViewModel[];
}
