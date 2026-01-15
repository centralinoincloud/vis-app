import {Position} from "@tauri-apps/plugin-positioner";

export interface TauriWindowOptions {
  width: number;
  height: number;
  title?: string;
  shadow?: boolean;
  transparent?: boolean;
  resizable?: boolean;
  position?: Position;
  visible?: boolean;
  focus?: boolean;
  alwaysOnTop?: boolean;
  skipTaskbar?: boolean;
  autoclose?: number;
  decorations?: boolean;
}
