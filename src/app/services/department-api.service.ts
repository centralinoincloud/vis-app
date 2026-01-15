import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {Department} from "../models/department";

const ROUTE: string = 'department';

@Injectable({
  providedIn: 'root'
})
export class DepartmentApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getDepartments: () => Observable<Department[]> = () =>
    this.visApiService.get<Department[]>(`${ROUTE}/all`);
}
