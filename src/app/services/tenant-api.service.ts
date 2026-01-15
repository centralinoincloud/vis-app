import {Injectable} from '@angular/core';
import {Observable} from "rxjs";
import {VisApiService} from "./vis-api.service";
import {OperationResult} from "../models/operation-result";
import {Tenant} from "../models/tenant";

const ROUTE: string = 'tenant';

@Injectable({
  providedIn: 'root'
})
export class TenantApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getTenants: () => Observable<Tenant[]> = () => this.visApiService.get<Tenant[]>(`${ROUTE}/all`);

  readonly getTenant: (id: number) => Observable<OperationResult<Tenant>> = id =>
    this.visApiService.get<OperationResult<Tenant>>(`${ROUTE}/${id}`);
}
