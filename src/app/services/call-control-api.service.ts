import {Injectable} from '@angular/core';
import {VisChatApiService} from "./vis-chat-api.service";
import {Observable} from "rxjs";

const ROUTE: string = 'api/v1/call';

@Injectable({
  providedIn: 'root'
})
export class CallControlApiService {

  constructor(private readonly visChatApiService: VisChatApiService) {}

  readonly call: (phoneId: number, lineNumber: string, number: string) => Observable<void> =
    (phoneId, lineNumber, number) =>
      this.visChatApiService.post(`${ROUTE}/call`, { phoneId, lineNumber, number });

  readonly answer: (phoneId: number, lineNumber: string, callId: string) => Observable<void> =
    (phoneId, lineNumber, callId) =>
      this.visChatApiService.post(`${ROUTE}/answer`, { phoneId, lineNumber, callId });

  readonly drop: (phoneId: number, lineNumber: string, callId: string) => Observable<void> =
    (phoneId, lineNumber, callId) =>
      this.visChatApiService.post(`${ROUTE}/drop`, { phoneId, lineNumber, callId });

  readonly hold: (phoneId: number, lineNumber: string, callId: string) => Observable<void> =
    (phoneId, lineNumber, callId) =>
      this.visChatApiService.post(`${ROUTE}/hold`, { phoneId, lineNumber, callId });

  readonly unhold: (phoneId: number, lineNumber: string, callId: string) => Observable<void> =
    (phoneId, lineNumber, callId) =>
      this.visChatApiService.post(`${ROUTE}/unhold`, { phoneId, lineNumber, callId });

  readonly digit: (phoneId: number, lineNumber: string, callId: string, digit: string) => Observable<void> =
    (phoneId, lineNumber, callId, digit) =>
      this.visChatApiService.post(`${ROUTE}/digit`, { phoneId, lineNumber, callId, digit });

  readonly pickup: (code: string, tenantCode: string, from: string, _for: string) => Observable<any> =
    (code, tenantCode, from, _for) =>
      this.visChatApiService.post<any>(`${ROUTE}/pickup`, { code, tenantCode, from, for: _for });
}
