export interface VoiceFile {
  time: Date;
  callerNumber: string;
  calledNumber: string;
  played: boolean;
  fileName: string;
}
