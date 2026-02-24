import {Injectable} from '@angular/core';
import {VisApiService} from './vis-api.service';
import {Observable} from "rxjs";
import {Phone} from "../models/phone";
import {OperationResult} from "../models/operation-result";

const ROUTE: string = 'phone';

@Injectable({
  providedIn: 'root'
})
export class PhoneApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getPhone: (id: number) => Observable<OperationResult<Phone>> =
    id => this.visApiService.get<OperationResult<Phone>>(`${ROUTE}/${id}`);

  readonly updatePhone: (id: number, phone: Phone) => Observable<OperationResult<Phone>> =
    (id, phone) => this.visApiService.put<OperationResult<Phone>>(`${ROUTE}/${id}`, phone);

  readonly updatePhoneToken: (id: number, token: string, type: 'fcm') =>
    Observable<any> = (id, token, type) =>
    this.visApiService.put(`${ROUTE}/token/${id}`, { phoneId: id, token, type })
}
