import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from "rxjs";
import {OperationResult} from '../models/operation-result';
import {AuthResponse} from "../models/auth-response";
import {User} from "../models/user";
import {TotpSetupResponse} from "../models/totp-setup-response";
import {map} from "rxjs/operators";
import {HttpResponse} from "@angular/common/http";

const ROUTE: string = 'users';

export const DEFAULT_USER_IMAGE: string = '/user_image.png';

@Injectable({
  providedIn: 'root'
})
export class UserApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly authenticate: (username: string, password: string, browserCode: string) =>
    Observable<OperationResult<AuthResponse>> = (username, password, browserCode) =>
    this.visApiService.post<OperationResult<AuthResponse>>(`${ROUTE}/authenticate`,
      { username, password, browserCode });

  readonly authenticateWithDeviceName: (username: string, password: string, browserCode: string, deviceName?: string) =>
    Observable<OperationResult<AuthResponse>> = (username, password, browserCode, deviceName) =>
    this.visApiService.post<OperationResult<AuthResponse>>(`${ROUTE}/authenticate`,
      { username, password, browserCode, deviceName });

  readonly refreshToken: (token: string) => Observable<HttpResponse<OperationResult<AuthResponse>>> = token =>
    this.visApiService.post<HttpResponse<OperationResult<AuthResponse>>>(`${ROUTE}/refreshToken`,
      { token }, { observe: 'response', headers: { 'X-No-Authorization': 'true' } });

  readonly resetPassword: (email: string) => Observable<OperationResult<any>> = email =>
    this.visApiService.get<OperationResult<any>>(`${ROUTE}/passwordForgotten/${email}`);

  readonly changePasswordForgotten: (token: string, password: string) =>
    Observable<OperationResult<any>> = (token, password) =>
    this.visApiService.post<OperationResult<any>>(`${ROUTE}/confirmPasswordForgotten`, { token, password });

  readonly changePassword: (oldPassword: string, newPassword: string) =>
    Observable<OperationResult<any>> = (oldPassword, newPassword) =>
    this.visApiService.post<OperationResult<any>>(`${ROUTE}/changePassword`, { oldPassword, newPassword });

  enable2fa = (tfaCode: string, token?: string): Observable<OperationResult<any>> => {

    const options: { headers?: { [header: string]: string } } = {};

    if (token)
      options['headers'] = { Authorization: `Bearer ${token}` };

    return this.visApiService.post<OperationResult<any>>(`${ROUTE}/enableTFAAuthentication`,
      { tfaCode, browserCode: "", saveBrowser: false }, options);
  };

  readonly disable2fa: (username: string, password: string) =>
    Observable<OperationResult<any>> = (username, password) =>
    this.visApiService.post<OperationResult<any>>(`${ROUTE}/disableTFAAuthentication`,
      { username, password, browserCode: "" });

  get2faSetupData = (token?: string): Observable<TotpSetupResponse> => {

    const options: { headers?: { [header: string]: string } } = {};

    if (token)
      options['headers'] = { Authorization: `Bearer ${token}` };

    return this.visApiService.get<TotpSetupResponse>(`${ROUTE}/GetQRCode`, options);
  };

  readonly getOtpCodes: () => Observable<string[]> = () =>
    this.visApiService.get<{ code: string }[]>(`${ROUTE}/getOTPCodes`)
      .pipe(map(codes => codes.map(code => code.code)));

  readonly checkOtp: (token: string, tfaCode: string, browserCode: string, saveBrowser?: boolean) =>
    Observable<OperationResult<AuthResponse>> = (token, tfaCode, browserCode, saveBrowser = false) =>
    this.visApiService.post<OperationResult<AuthResponse>>(`${ROUTE}/checkTFAAuthentication`,
      { tfaCode, browserCode, saveBrowser }, { headers: { Authorization: `Bearer ${token}` } });

  readonly checkBackupCode: (token: string, tfaCode: string, browserCode: string, saveBrowser?: boolean) =>
    Observable<OperationResult<AuthResponse>> = (token, tfaCode, browserCode, saveBrowser = false) =>
    this.visApiService.post<OperationResult<AuthResponse>>(`${ROUTE}/checkOTPAuthentication`,
      { tfaCode, browserCode, saveBrowser }, { headers: { Authorization: `Bearer ${token}` } });

  readonly getUsers: () => Observable<User[]> = () => this.visApiService.get<User[]>(`${ROUTE}/all`);

  readonly getUsersGlobal: () => Observable<User[]> = () => this.visApiService.get<User[]>(`${ROUTE}/global`);

  readonly getUser: (id: number) => Observable<HttpResponse<OperationResult<User>>> = id =>
    this.visApiService.get<HttpResponse<OperationResult<User>>>(`${ROUTE}/${id}`, { observe: 'response' });

  readonly updateUser: (user: User) => Observable<OperationResult<User>> = user =>
    this.visApiService.put<OperationResult<User>>(`${ROUTE}/${user.id}`, user);

  readonly getUserImage: (id: number) => Observable<Blob> = id =>
    this.visApiService.get<Blob>(`${ROUTE}/getImageProfile/${id}`, { responseType: 'blob' as 'json' });

  setUserImage(id: number, file: File): Observable<OperationResult<any>> {

    const data: FormData = new FormData();

    data.append('file', file, file.name + '.jpg');

    return this.visApiService.put<OperationResult<any>>(`${ROUTE}/setImageProfile/${id}`, data);
  }

  readonly impersonateUser: (id: number) => Observable<OperationResult<AuthResponse>> =
    (id) => this.visApiService.get<OperationResult<AuthResponse>>(`${ROUTE}/impersonate/${id}`);
}
