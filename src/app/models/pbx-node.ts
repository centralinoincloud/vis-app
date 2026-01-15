import {PbxNodeType} from "./pbx-node-type";

export interface PbxNode {
  id: number;
  type: PbxNodeType;
  name: string;
  enabled: boolean;
  ipAddress: string;
}
