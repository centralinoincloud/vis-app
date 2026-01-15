export interface IvrScriptNode {
  id: number;
  flowId: number;
  flowName: string;
  flowEnabled: boolean;
  data: {
    label: string;
    startDate: string | null;
    startTime: string | null;
    endDate: string | null;
    endTime: string | null;
  }
}
