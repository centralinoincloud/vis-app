import {IconDefinition} from "@fortawesome/fontawesome-common-types";

export interface ToastButton {
  label: string;
  icon: IconDefinition;
  click: () => any
}
