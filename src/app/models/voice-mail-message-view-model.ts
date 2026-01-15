import {VoiceMail} from "./voice-mail";
import {VoiceFile} from "./voice-file";

export interface VoiceMailMessageViewModel extends VoiceFile {
  voiceMail: VoiceMail;
  callerName?: string;
  calledName?: string;
  callerImageUrl?: string;
  calledImageUrl?: string;
  blob?: Blob;
}
