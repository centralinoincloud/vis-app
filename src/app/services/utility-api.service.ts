import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {OperationResult} from "../models/operation-result";

const ROUTE: string = 'utility';

@Injectable({
  providedIn: 'root'
})
export class UtilityApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly sendFeedback: (subject: string, body: string, rating: number) => Observable<OperationResult<any>> =
    (subject, body, rating) =>
      this.visApiService.post<OperationResult<any>>(`${ROUTE}/feedback`, { subject, body, rating });

  sendEmail(attachment: File, parameters: { [key: string]: any }): Observable<OperationResult<any>> {

    const data = new FormData();

    data.append('Request', JSON.stringify(parameters));

    data.append('Attachment', attachment, attachment.name);

    return this.visApiService.post<OperationResult<any>>(`${ROUTE}/sendemail`, data);
  };
}
