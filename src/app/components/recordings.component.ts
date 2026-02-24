import {
  AfterViewInit,
  Component,
  DestroyRef, effect,
  ElementRef,
  Injector,
  OnDestroy,
  OnInit,
  TrackByFunction,
  ViewChild
} from '@angular/core';
import {RecordingBoxApiService} from "../services/recording-box-api.service";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {firstValueFrom, forkJoin, from, mergeMap} from "rxjs";
import {map} from "rxjs/operators";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faArrowRight, faChevronLeft,
  faDownload,
  faEnvelope, faMicrophoneLines,
  faPause,
  faPlay,
  faRotateRight,
  faTrash
} from "@fortawesome/free-solid-svg-icons";
import {DatePipe} from "@angular/common";
import {TranslateModule} from "@ngx-translate/core";
import {RecordingViewModel} from "../models/recording-view-model";
import {CacheService} from "../services/cache.service";
import {ItemCircleComponent} from "./ui/item-circle.component";
import WaveSurfer from 'wavesurfer.js'
import {ToastService} from "../services/toast.service";
import {SpinnersComponent} from "./ui/spinners.component";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {FileService} from "../services/file.service";
import {UtilityApiService} from "../services/utility-api.service";
import {ModalService} from "../services/modal.service";
import {EmailInputModalComponent} from "./modals/email-input-modal.component";
import {SplitViewComponent} from "./ui/split-view.component";

@Component({
  standalone: true,
  imports: [
    FaIconComponent,
    DatePipe,
    TranslateModule,
    ItemCircleComponent,
    SpinnersComponent,
    NgbTooltip,
    SplitViewComponent
  ],
  template: `
    <ui-split-view #splitView [items]="recordings" [itemSize]="100" [trackBy]="trackBy">
      <ng-template #splitViewHeader>
        <div class="d-flex align-items-center">
          <fa-icon [icon]="fasMicrophoneLines" class="d-block text-center fs-5 mw-4 ms-3" />
          <div class="flex-grow-1 text-truncate user-select-none fw-semibold w-0 p-3">
            {{ 'recordings.recordings' | translate }}</div>
          <div class="clickable border-start text-center mw-6 p-3" (click)="reloadRecordings()" [triggers]="'hover'"
               [ngbTooltip]="'common.reload' | translate" [container]="'body'" [placement]="'top'">
            <fa-icon [icon]="fasRotateRight" />
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewListItem let-recording>
        <div class="d-flex flex-column justify-content-center h-100 px-3">
          <div class="small text-truncate">{{ recording.recordingBox.name }}</div>
          <div class="small text-truncate text-muted">{{ recording.time | date:'dd/MM/yyyy HH:mm:ss' }}</div>
          <div class="d-flex align-items-center">
            <div class="d-flex align-items-center w-50 me-2">
              @if (recording.callerImageUrl || recording.callerName) {
                <ui-item-circle [imageUrl]="recording.callerImageUrl"
                                [text]="recording.callerName" class="me-2" />
              }
              <div class="flex-grow-1 w-0 me-2">
                @if (recording.callerName) {
                  <div class="text-truncate">{{ recording.callerName }}</div>
                }
                <div [class.small]="recording.callerName">{{ recording.callerNumber }}</div>
              </div>
              <fa-icon [icon]="fasArrowRight" />
            </div>
            <div class="d-flex align-items-center w-50 pe-1">
              @if (recording.calledImageUrl || recording.calledName) {
                <ui-item-circle [imageUrl]="recording.calledImageUrl"
                                [text]="recording.calledName" class="me-2" />
              }
              <div class="flex-grow-1 w-0">
                @if (recording.calledName) {
                  <div class="text-truncate">{{ recording.calledName }}</div>
                }
                <div [class.small]="recording.calledName">{{ recording.calledNumber }}</div>
              </div>
            </div>
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailContent let-recording>
        <div class="p-3">
          <div class="d-flex align-items-center mb-3">
            <button class="btn btn-clear d-md-none" (click)="splitView.setSelectedItem(null)">
              <fa-icon [icon]="fasChevronLeft" />
            </button>
            <div>
              <div class="text-truncate mb-1">{{ recording.recordingBox.name }}</div>
              <div class="text-muted">{{ recording.time | date:'dd/MM/yyyy HH:mm' }}</div>
            </div>
          </div>
          <div class="d-flex align-items-center mb-3" style="max-width: 500px;">
            <div class="d-flex align-items-center w-50 me-3">
              @if (recording.callerImageUrl || recording.callerName) {
                <ui-item-circle [imageUrl]="recording.callerImageUrl"
                                [text]="recording.callerName" class="me-2" />
              }
              <div class="flex-grow-1 w-0 me-2">
                @if (recording.callerName) {
                  <div class="text-truncate">{{ recording.callerName }}</div>
                }
                <div [class.small]="recording.callerName">{{ recording.callerNumber }}</div>
              </div>
              <fa-icon [icon]="fasArrowRight" />
            </div>
            <div class="d-flex align-items-center w-50 pe-1">
              @if (recording.calledImageUrl || recording.calledName) {
                <ui-item-circle [imageUrl]="recording.calledImageUrl"
                                [text]="recording.calledName" class="me-2" />
              }
              <div class="flex-grow-1 w-0">
                @if (recording.calledName) {
                  <div class="text-truncate">{{ recording.calledName }}</div>
                }
                <div [class.small]="recording.calledName">{{ recording.calledNumber }}</div>
              </div>
            </div>
          </div>
          <div class="d-flex align-items-center">
            @if (recording.blob) {
              <button class="btn btn-secondary rounded-3 me-3" (click)="download(recording)">
                <fa-icon [icon]="fasDownload" class="me-2" />
                <span>{{ 'common.download' | translate }}</span>
              </button>
              <button class="btn btn-secondary rounded-3 me-3" (click)="send(recording)">
                <fa-icon [icon]="fasEnvelope" class="me-2" />
                <span>{{ 'common.send' | translate }}</span>
              </button>
            }
            <button class="btn btn-danger rounded-3" (click)="delete(recording)">
              <fa-icon [icon]="fasTrash" class="me-2" />
              <span>{{ 'common.delete' | translate }}</span>
            </button>
          </div>
        </div>
        @if (loadingRecordingFile) {
          <div class="d-flex align-items-center justify-content-center p-3">
            <ui-spinners />
          </div>
        } @else {
          <div class="d-flex align-items-center mb-3 p-3" style="max-width: 500px;">
            <div #waveForm class="flex-grow-1 me-3"></div>
            <!--suppress TypeScriptValidateTypes -->
            <button class="btn btn-primary rounded-circle" (click)="waveSurfer?.playPause()">
              <!--suppress TypeScriptValidateTypes -->
              <fa-icon [icon]="waveSurfer?.isPlaying() ? fasPause : fasPlay" />
            </button>
          </div>
        }
      </ng-template>
    </ui-split-view>
  `
})
export class RecordingsComponent implements OnInit, OnDestroy, AfterViewInit {

  @ViewChild('splitView') protected readonly splitViewComponent?: SplitViewComponent<RecordingViewModel>;

  @ViewChild('waveForm') protected readonly waveForm?: ElementRef;

  protected loadingRecordingFile: boolean = false;

  protected recordings: RecordingViewModel[] = [];

  protected waveSurfer?: WaveSurfer;

  protected readonly trackBy: TrackByFunction<RecordingViewModel> = (_, item) => item.fileName;

  protected readonly fasArrowRight: IconDefinition = faArrowRight;
  protected readonly fasPlay: IconDefinition = faPlay;
  protected readonly fasPause: IconDefinition = faPause;
  protected readonly fasEnvelope: IconDefinition = faEnvelope;
  protected readonly fasDownload: IconDefinition = faDownload;
  protected readonly fasTrash: IconDefinition = faTrash;
  protected readonly fasRotateRight: IconDefinition = faRotateRight;
  protected readonly fasChevronLeft: IconDefinition = faChevronLeft;
  protected readonly fasMicrophoneLines: IconDefinition = faMicrophoneLines;

  constructor(private readonly recordingBoxApiService: RecordingBoxApiService,
              private readonly cacheService: CacheService,
              private readonly toastService: ToastService,
              private readonly fileService: FileService,
              private readonly modalService: ModalService,
              private readonly utilityApiService: UtilityApiService,
              private readonly injector: Injector,
              private readonly destroyRef: DestroyRef) {

    effect(() => {

      this.cacheService.users();
      this.cacheService.lines();
      this.cacheService.departments();
      this.cacheService.contacts();
      this.cacheService.speedDials();

      this.updateRecordingsInfo();
    });
  }

  ngOnInit() {
    this.reloadRecordings();
  }

  ngAfterViewInit() {

    effect(async () => {

      const selectedItem = this.splitViewComponent?.selectedItem();

      if (!selectedItem)
        return;

      if (!selectedItem.blob) {

        this.loadingRecordingFile = true;

        try {

          selectedItem.blob = await firstValueFrom(this.recordingBoxApiService.getRecordingFile(
            selectedItem.recordingBox.id, selectedItem.fileName));

        } finally {
          this.loadingRecordingFile = false;
        }
      }

      if (selectedItem.blob)
        setTimeout(() => this.reloadWaveSurfer(selectedItem.blob!));

    }, { injector: this.injector });
  }

  ngOnDestroy() {

    if (this.waveSurfer)
      this.waveSurfer.destroy();
  }

  protected reloadRecordings() {

    this.splitViewComponent?.setSelectedItem(null);

    this.recordingBoxApiService.getRecordingBoxes().pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(recordingBoxes => forkJoin(recordingBoxes.map(recordingBox =>
        this.recordingBoxApiService.getMessages(recordingBox.id).pipe(
          map(messages => ({ recordingBox, messages }))
        ))))
    ).subscribe({
      next: recordings => {

        this.recordings = recordings.flatMap(recording =>
          recording.messages.map(message => ({ ...message, recordingBox: recording.recordingBox })))
          .sort((a, b) => a.time > b.time ? -1 : 1);

        this.updateRecordingsInfo();
      },
      error: () => this.toastService.error()
    });
  }

  protected async reloadWaveSurfer(blob: Blob) {

    this.waveSurfer?.destroy();

    this.waveSurfer = WaveSurfer.create({
      container: this.waveForm?.nativeElement,
      height: 50,
      waveColor: '#5b99b5',
      progressColor: '#02618d',
      barWidth: 2,
      barHeight: 1,
      barGap: 0
    });

    await this.waveSurfer?.loadBlob(blob);
  }

  protected updateRecordingsInfo() {

    for (const recording of this.recordings) {

      const callerInfo = this.cacheService.getNumberInfo(recording.callerNumber);

      recording.callerName = callerInfo?.name;
      recording.callerImageUrl = callerInfo?.imageUrl;

      const calledInfo = this.cacheService.getNumberInfo(recording.calledNumber);

      recording.calledName = calledInfo?.name;
      recording.calledImageUrl = calledInfo?.imageUrl;
    }
  }

  protected async download(item: RecordingViewModel) {

    if (!item?.blob)
      return;

    let name: string;
    let ext: string = 'wav';

    const parts = item.fileName.split('.')

    if (parts.length > 1)
      ext = parts.pop()!;

    name = parts.join('.');

    await this.fileService.save(name, ext, item.blob);
  }

  protected send(recording: RecordingViewModel) {

    if (!recording.blob)
      return;

    const modal = this.modalService.custom(EmailInputModalComponent);

    modal.componentInstance.title = 'recordings.send_recording';

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(result => this.utilityApiService.sendEmail(
        new File([recording.blob!], recording.fileName),
        {
          Email: result,
          Model: 'Share',
          Subject: `VIS - Sharing Message ${recording.recordingBox.name}`,
          Parameters: [
            { Name: 'device', Value: recording.fileName.split('_')[0] },
            { Name: 'farend', Value: recording.fileName.split('_')[1] },
            { Name: 'nearend', Value: recording.fileName.split('_')[2] }
          ]
        }
      ))
    ).subscribe({
      next: () => this.toastService.success('recordings.send_recording', 'recordings.recording_sent'),
      error: () => this.toastService.error()
    });
  }

  protected delete(recording: RecordingViewModel) {

    this.modalService.confirm(
      'recordings.delete_recording',
      'recordings.delete_recording_confirm',
      {
        accept: () => this.recordingBoxApiService.deleteRecordingFile(
          recording.recordingBox.id,
          recording.fileName
        ).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: result => {

            if (!result.success) {
              this.toastService.error(result.error);
              return;
            }

            this.recordings = this.recordings.filter(recording_ => recording_.fileName != recording.fileName);

            this.splitViewComponent?.setSelectedItem(null);

            this.toastService.success('recordings.delete_recording', 'recordings.recording_deleted');
          },
          error: () => this.toastService.error()
        })
      }
    );
  }
}
