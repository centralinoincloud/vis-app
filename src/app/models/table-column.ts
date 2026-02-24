import {Breakpoint} from "./breakpoint";

export interface TableColumn {
  key: string;
  label: string;
  width?: number;
  breakpoint?: Breakpoint;
}
