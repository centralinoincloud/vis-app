import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {KeyLabel} from "./key-label";
import {UserRole} from "./user-role";

export interface MenuItem extends KeyLabel<string> {
  icon: IconDefinition;
  route: string[];
  breakpoint?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  roles?: UserRole[];
}
