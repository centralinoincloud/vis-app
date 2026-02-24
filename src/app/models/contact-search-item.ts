import {NumberType} from "./number-type";
import {NumberParentType} from "./number-parent-type";
import {PresenceStatus} from "./presence-status";

export interface ContactSearchItem {
  name: string;
  type: NumberType;
  typeLabel: string;  // "Cellulare", "Telefono", "Interno", etc.
  parentId: number;
  parentType: NumberParentType;
  number: string;
  username?: string;
  imageUrl?: string;
  presenceStatus?: PresenceStatus;
  searchString: string;
  source?: 'api' | 'device';
}
