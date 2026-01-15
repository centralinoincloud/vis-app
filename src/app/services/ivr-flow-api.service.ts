import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {OperationResult} from "../models/operation-result";
import {IvrFlow} from "../models/ivr-flow";

const ROUTE: string = 'flow';

@Injectable({
  providedIn: 'root'
})
export class IvrFlowApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getIvrFlows: () => Observable<IvrFlow[]> = () =>
    this.visApiService.get<IvrFlow[]>(`${ROUTE}/all`);

  readonly getIvrFlow: (id: number) => Observable<OperationResult<IvrFlow>> = id =>
    this.visApiService.get<OperationResult<IvrFlow>>(`${ROUTE}/${id}`);

  readonly updateIvrFlow: (ivrFlow: IvrFlow) => Observable<OperationResult<IvrFlow>> =
    ivrFlow => this.visApiService.put<OperationResult<IvrFlow>>(`${ROUTE}/${ivrFlow.id}`, ivrFlow);
}
