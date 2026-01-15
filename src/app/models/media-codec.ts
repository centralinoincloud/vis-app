import {MediaCodecType} from "./media-codec-type";

export interface MediaCodec {
  type: MediaCodecType;
  name: string;
  channels: number;
  clockRate: number;
  enabled: boolean;
  position: number;
}
