import {WebRTCServer} from "./webrtc-server";
import {Pbx} from "./pbx";

export interface Tenant {
  id: number;
  name: string;
  tenantCode: number;
  lineDigits: number;
  webRTCServer?: WebRTCServer;
  pbx?: Pbx;
  secondaryPBX?: Pbx;
}
