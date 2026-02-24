import {NumberType} from "./number-type";
import {NumberParentType} from "./number-parent-type";
import {PresenceStatus} from "./presence-status";

/**
 * Single phone number with type description
 */
export interface PhoneNumberItem {
  number: string;
  type: NumberType;
  typeLabel: string;  // "Cellulare", "Telefono", "Interno", etc.
}

/**
 * Grouped contact with multiple phone numbers.
 * Used to display contacts grouped by name in search results.
 */
export interface GroupedContactSearchItem {
  name: string;
  numbers: PhoneNumberItem[];
  parentType: NumberParentType;
  parentId: number;
  username?: string;
  imageUrl?: string;
  presenceStatus?: PresenceStatus;
  isDeviceContact: boolean;  // true = from phone book, false = from API
}
