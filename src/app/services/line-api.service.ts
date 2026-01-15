import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {Line} from "../models/line";
import {OperationResult} from "../models/operation-result";

const ROUTE: string = 'line';

@Injectable({
  providedIn: 'root'
})
export class LineApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getLines: () => Observable<Line[]> = () =>
    this.visApiService.get<Line[]>(`${ROUTE}/all`);

  readonly getOwnLines: () => Observable<Line[]> = (): Observable<Line[]> =>
    this.visApiService.get<Line[]>(`${ROUTE}/all/mine`);

  readonly getLine: (id: number) => Observable<OperationResult<Line>> = id =>
    this.visApiService.get<OperationResult<Line>>(`${ROUTE}/${id}`);

  readonly updateLine: (line: Line) => Observable<OperationResult<Line>> = line =>
    this.visApiService.put<OperationResult<Line>>(`${ROUTE}/${line.id}`, line);
}
