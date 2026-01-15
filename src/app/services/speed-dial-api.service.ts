import {Injectable} from '@angular/core';
import {Observable} from "rxjs";
import {VisApiService} from "./vis-api.service";
import {SpeedDial} from "../models/speed-dial";

const ROUTE: string = 'speeddial';

@Injectable({
  providedIn: 'root'
})
export class SpeedDialApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getSpeedDials: () => Observable<SpeedDial[]> =
    () => this.visApiService.get<SpeedDial[]>(`${ROUTE}/all`);
}
