import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {OperationResultWithCount} from "../models/operation-result-with-count";
import {Contact} from "../models/contact";

const ROUTE: string = 'contact';

@Injectable({
  providedIn: 'root'
})
export class ContactApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getAllContacts: () => Observable<OperationResultWithCount<Contact[]>> = () =>
    this.visApiService.get<OperationResultWithCount<Contact[]>>(`${ROUTE}/all`);
}
