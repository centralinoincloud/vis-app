import {Injectable} from '@angular/core';
import {HttpClient} from "@angular/common/http";
import {Observable} from "rxjs";
import {environment} from "../../main";

@Injectable({
  providedIn: 'root'
})
export class VisChatApiService {

  constructor(private readonly httpClient: HttpClient) {}

  readonly get: <T>(path: string, options?: object) => Observable<T> =
    <T>(path: string, options?: object) =>
      this.httpClient.get<T>(`${environment.visChatApiUrl}/${path}`, options);

  readonly post: <T>(path: string, data?: any, options?: object) => Observable<T> =
    <T>(path: string, data?: any, options?: object) =>
      this.httpClient.post<T>(`${environment.visChatApiUrl}/${path}`, data, options);

  readonly put: <T>(path: string, data?: any, options?: object) => Observable<T> =
    <T>(path: string, data?: any, options?: object) =>
      this.httpClient.put<T>(`${environment.visChatApiUrl}/${path}`, data, options);

  readonly delete: <T>(path: string, options?: object) => Observable<T> =
    <T>(path: string, options?: object) =>
      this.httpClient.delete<T>(`${environment.visChatApiUrl}/${path}`, options);
}
