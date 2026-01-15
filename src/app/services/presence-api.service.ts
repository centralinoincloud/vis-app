import {Injectable} from '@angular/core';
import {VisChatApiService} from "./vis-chat-api.service";
import {Observable} from "rxjs";
import {PresenceStatus} from "../models/presence-status";

const ROUTE: string = 'api/v1/presence';

@Injectable({
  providedIn: 'root'
})
export class PresenceApiService {

  constructor(private readonly visChatApiService: VisChatApiService) {}

  readonly setStatus: (status: PresenceStatus) => Observable<any> =
    status => this.visChatApiService.put(ROUTE, { status });
}
