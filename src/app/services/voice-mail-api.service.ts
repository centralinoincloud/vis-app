import {Injectable} from '@angular/core';
import {Observable} from "rxjs";
import {VoiceMail} from "../models/voice-mail";
import {OperationResult} from "../models/operation-result";
import {VisApiService} from "./vis-api.service";
import {VoiceFile} from "../models/voice-file";

const ROUTE: string = 'voicemail';

@Injectable({
  providedIn: 'root'
})
export class VoiceMailApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getVoiceMails: () => Observable<VoiceMail[]> =
    () => this.visApiService.get<VoiceMail[]>(`${ROUTE}/all`);

  readonly getMessages: (id: number) => Observable<VoiceFile[]> =
      id => this.visApiService.get<VoiceFile[]>(`${ROUTE}/messages/${id}`);

  readonly getMessageFile: (id: number, filename: string) => Observable<Blob> =
    (id, filename) =>
      this.visApiService.post<Blob>(`${ROUTE}/play`, { filename, voiceId: id }, { responseType: 'blob' as 'json' });

  readonly deleteMessageFile: (id: number, filename: string) => Observable<OperationResult<any>> =
    (id, filename) =>
      this.visApiService.put<OperationResult<any>>(`${ROUTE}/delete/${id}`, { filename, voiceId: id });
}
