import {Injectable} from '@angular/core';
import {VisApiService} from "./vis-api.service";
import {Observable} from 'rxjs';
import {RecordingBox} from "../models/recording-box";
import {VoiceFile} from "../models/voice-file";
import {OperationResult} from "../models/operation-result";

const ROUTE: string = 'recordingbox';

@Injectable({
  providedIn: 'root'
})
export class RecordingBoxApiService {

  constructor(private readonly visApiService: VisApiService) {}

  readonly getRecordingBoxes: () => Observable<RecordingBox[]> = () =>
    this.visApiService.get<RecordingBox[]>(`${ROUTE}/all`);

  readonly getMessages: (id: number) => Observable<VoiceFile[]> = id =>
    this.visApiService.get<VoiceFile[]>(`${ROUTE}/messages/${id}`);

  readonly getRecordingFile: (id: number, filename: string) => Observable<Blob> = (id, filename) =>
    this.visApiService.post<Blob>(`${ROUTE}/play`, { filename, voiceId: id }, { responseType: 'blob' as 'json' });

  readonly deleteRecordingFile: (id: number, filename: string) => Observable<OperationResult<any>> = (id, filename) =>
    this.visApiService.put<OperationResult<any>>(`${ROUTE}/delete/${id}`, { filename, voiceId: id });
}
