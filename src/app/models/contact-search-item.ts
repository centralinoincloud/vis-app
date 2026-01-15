import {NumberType} from "./number-type";
import {NumberParentType} from "./number-parent-type";
import {PresenceStatus} from "./presence-status";

export interface ContactSearchItem {
  name: string;
  type: NumberType;
  parentId: number;
  parentType: NumberParentType;
  number: string;
  username?: string;
  imageUrl?: string;
  presenceStatus?: PresenceStatus;
  searchString: string;
}
