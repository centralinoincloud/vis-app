export interface LinePhone {
  phoneId: number;
  lineId: number;
  lineNumber: number;
  lineName: string;
  position: number;
  cleanSipPassword: string;
  ringEnabled?: boolean;
  recordingMode?: number;
  recordingBoxId?: number;
}
