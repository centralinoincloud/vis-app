import {VoiceFile} from "./voice-file";
import {RecordingBox} from "./recording-box";

export interface RecordingViewModel extends VoiceFile {
  recordingBox: RecordingBox;
  callerName?: string;
  calledName?: string;
  callerImageUrl?: string;
  calledImageUrl?: string;
  blob?: Blob;
}
