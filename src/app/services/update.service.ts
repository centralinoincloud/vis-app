import {VisChatApiService} from "./vis-chat-api.service";
import {Injectable} from "@angular/core";
import {Observable} from "rxjs";

const ROUTE: string = 'api/v1/app';

@Injectable({
  providedIn: 'root'
})
export class UpdateService {

  constructor(private readonly visChatApiService: VisChatApiService) {}

  getMsStoreLatestVersion: () => Observable<string> = () =>
    this.visChatApiService.get<string>(`${ROUTE}/msstore/latestversion`, { responseType: "text" });
}
