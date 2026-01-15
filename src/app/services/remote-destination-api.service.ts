import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {OperationResult} from "../models/operation-result";
import {RemoteDestination} from "../models/remote-destination";

const ROUTE: string = 'remoteDestination';

@Injectable({
  providedIn: 'root'
})
export class RemoteDestinationApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getRemoteDestinations: () => Observable<RemoteDestination[]> = () =>
    this.visApiService.get<RemoteDestination[]>(`${ROUTE}/all`);

  readonly getRemoteDestination: (id: number) => Observable<OperationResult<RemoteDestination>> = id =>
    this.visApiService.get<OperationResult<RemoteDestination>>(`${ROUTE}/${id}`);

  readonly updateRemoteDestination: (remoteDestination: RemoteDestination) => Observable<OperationResult<RemoteDestination>> =
      remoteDestination => this.visApiService.put<OperationResult<RemoteDestination>>(
        `${ROUTE}/${remoteDestination.id}`, remoteDestination);
}
