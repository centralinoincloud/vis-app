import {IconDefinition} from "@fortawesome/fontawesome-common-types";

export interface Toast {
  title: string;
  text: string;
  icon: IconDefinition;
  buttons: { label: string, icon: IconDefinition, click: () => any }[];
  autohide?: boolean;
  delay?: number;
}
