import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {OperationResult} from "../models/operation-result";
import {Location} from "../models/location";
import {Injectable} from "@angular/core";

const ROUTE: string = 'location';

@Injectable({
  providedIn: 'root'
})
export class LocationApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getLocation: (id: number) => Observable<OperationResult<Location>> = id =>
    this.visApiService.get<OperationResult<Location>>(`${ROUTE}/${id}`);
}
