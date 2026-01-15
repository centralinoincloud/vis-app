import {Injectable} from '@angular/core';
import {HttpClient} from "@angular/common/http";
import {Observable} from "rxjs";
import {environment} from "../../main";

@Injectable({
  providedIn: 'root'
})
export class VisApiService {

  constructor(private readonly httpClient: HttpClient) {}

  readonly get: <T>(path: string, options?: object) => Observable<T> =
    <T>(path: string, options?: object) =>
      this.httpClient.get<T>(`${environment.visApiUrl}/${path}`, options);

  readonly post: <T>(path: string, data?: any, options?: object) => Observable<T> =
    <T>(path: string, data?: any, options?: object) =>
      this.httpClient.post<T>(`${environment.visApiUrl}/${path}`, data, options);

  readonly put: <T>(path: string, data?: any, options?: object) => Observable<T> =
    <T>(path: string, data?: any, options?: object) =>
      this.httpClient.put<T>(`${environment.visApiUrl}/${path}`, data, options);
}
