import {NumberType} from "./number-type";
import {NumberParentType} from "./number-parent-type";

export interface NumberInfo {
  name: string;
  type?: NumberType;
  parentType?: NumberParentType;
  parentId?: number;
  imageUrl?: string;
}
