export interface ManagePhone {
  phoneId: number;
  lineId: number;
  macAddress: string;
  lineIndex: number;
  phoneLabel: string;
  lineLabel: string;
  ring: boolean;
  loading: boolean;
  deviceName?: string;
}
