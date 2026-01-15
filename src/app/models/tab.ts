import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {KeyLabel} from "./key-label";
import {UserRole} from "./user-role";

export interface Tab extends KeyLabel<string>{
  icon: IconDefinition;
  roles?: UserRole[];
}
