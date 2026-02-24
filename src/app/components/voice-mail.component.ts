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
import WaveSurfer from "wavesurfer.js";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faArrowRight, faChevronLeft,
  faDownload,
  faEnvelope,
  faPause,
  faPlay,
  faRotateRight,
  faTrash, faVoicemail
} from "@fortawesome/free-solid-svg-icons";
import {CacheService} from "../services/cache.service";
import {ToastService} from "../services/toast.service";
import {FileService} from "../services/file.service";
import {ModalService} from "../services/modal.service";
import {UtilityApiService} from "../services/utility-api.service";
import { firstValueFrom, forkJoin, from, mergeMap} from "rxjs";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {map} from "rxjs/operators";
import {EmailInputModalComponent} from "./modals/email-input-modal.component";
import {DatePipe} from "@angular/common";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {SpinnersComponent} from "./ui/spinners.component";
import {TranslateModule} from "@ngx-translate/core";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {VoiceMailMessageViewModel} from "../models/voice-mail-message-view-model";
import {VoiceMailApiService} from "../services/voice-mail-api.service";
import {SplitViewComponent} from "./ui/split-view.component";

@Component({
  standalone: true,
  imports: [
    DatePipe,
    FaIconComponent,
    ItemCircleComponent,
    SpinnersComponent,
    TranslateModule,
    NgbTooltip,
    SplitViewComponent
  ],
  template: `
    <ui-split-view #splitView [items]="messages" [itemSize]="100" [trackBy]="trackBy">
      <ng-template #splitViewHeader>
        <div class="d-flex align-items-center">
          <fa-icon [icon]="fasVoicemail" class="d-block text-center fs-5 mw-4 ms-3" />
          <div class="flex-grow-1 text-truncate user-select-none fw-semibold w-0 p-3">
            {{ 'voicemail.voicemail' | translate }}</div>
          <div class="clickable border-start text-center mw-6 p-3" (click)="reloadMessages()" [triggers]="'hover'"
               [ngbTooltip]="'common.reload' | translate" [container]="'body'" [placement]="'top'">
            <fa-icon [icon]="fasRotateRight" />
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewListItem let-message>
        <div class="d-flex flex-column justify-content-center h-100 px-3">
          <div class="small text-truncate">{{ message.voiceMail.name }}</div>
          <div class="small text-truncate text-muted">{{ message.time | date:'dd/MM/yyyy HH:mm:ss' }}</div>
          <div class="d-flex align-items-center">
            <div class="d-flex align-items-center w-50 me-2">
              @if (message.callerImageUrl || message.callerName) {
                <ui-item-circle [imageUrl]="message.callerImageUrl"
                                [text]="message.callerName" class="me-2" />
              }
              <div class="flex-grow-1 w-0 me-2">
                @if (message.callerName) {
                  <div class="text-truncate">{{ message.callerName }}</div>
                }
                <div [class.small]="message.callerName">{{ message.callerNumber }}</div>
              </div>
              <fa-icon [icon]="fasArrowRight" />
            </div>
            <div class="d-flex align-items-center w-50 pe-1">
              @if (message.calledImageUrl || message.calledName) {
                <ui-item-circle [imageUrl]="message.calledImageUrl"
                                [text]="message.calledName" class="me-2" />
              }
              <div class="flex-grow-1 w-0">
                @if (message.calledName) {
                  <div class="text-truncate">{{ message.calledName }}</div>
                }
                <div [class.small]="message.calledName">{{ message.calledNumber }}</div>
              </div>
            </div>
          </div>
        </div>
      </ng-template>
      <ng-template #splitViewItemDetailContent let-message>
        <div class="p-3">
          <div class="d-flex align-items-center mb-3">
            <button class="btn btn-clear d-md-none" (click)="splitView.setSelectedItem(null)">
              <fa-icon [icon]="fasChevronLeft" />
            </button>
            <div>
              <div class="text-truncate mb-1">{{ message.voiceMail.name }}</div>
              <div class="text-muted">{{ message.time | date:'dd/MM/yyyy HH:mm' }}</div>
            </div>
          </div>
          <div class="d-flex align-items-center mb-3" style="max-width: 500px;">
            <div class="d-flex align-items-center w-50 me-3">
              @if (message.callerImageUrl || message.callerName) {
                <ui-item-circle [imageUrl]="message.callerImageUrl"
                                [text]="message.callerName" class="me-2" />
              }
              <div class="flex-grow-1 w-0 me-2">
                @if (message.callerName) {
                  <div class="text-truncate">{{ message.callerName }}</div>
                }
                <div [class.small]="message.callerName">{{ message.callerNumber }}</div>
              </div>
              <fa-icon [icon]="fasArrowRight" />
            </div>
            <div class="d-flex align-items-center w-50 pe-1">
              @if (message.calledImageUrl || message.calledName) {
                <ui-item-circle [imageUrl]="message.calledImageUrl"
                                [text]="message.calledName" class="me-2" />
              }
              <div class="flex-grow-1 w-0">
                @if (message.calledName) {
                  <div class="text-truncate">{{ message.calledName }}</div>
                }
                <div [class.small]="message.calledName">{{ message.calledNumber }}</div>
              </div>
            </div>
          </div>
          <div class="d-flex align-items-center">
            @if (message.blob) {
              <button class="btn btn-secondary rounded-3 me-3" (click)="download(message)">
                <fa-icon [icon]="fasDownload" class="me-2" />
                <span>{{ 'common.download' | translate }}</span>
              </button>
              <button class="btn btn-secondary rounded-3 me-3" (click)="send(message)">
                <fa-icon [icon]="fasEnvelope" class="me-2" />
                <span>{{ 'common.send' | translate }}</span>
              </button>
            }
            <button class="btn btn-danger rounded-3" (click)="delete(message)">
              <fa-icon [icon]="fasTrash" class="me-2" />
              <span>{{ 'common.delete' | translate }}</span>
            </button>
          </div>
        </div>
        @if (loadingMessageFile) {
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
export class VoiceMailComponent implements OnInit, OnDestroy, AfterViewInit {

  @ViewChild('splitView') protected readonly splitViewComponent?: SplitViewComponent<VoiceMailMessageViewModel>;

  @ViewChild('waveForm') protected readonly waveForm?: ElementRef;

  protected loadingMessageFile: boolean = false;

  protected messages: VoiceMailMessageViewModel[] = [];

  protected waveSurfer?: WaveSurfer;

  protected readonly trackBy: TrackByFunction<VoiceMailMessageViewModel> = (_, item) => item.fileName;

  protected readonly fasArrowRight: IconDefinition = faArrowRight;
  protected readonly fasPlay: IconDefinition = faPlay;
  protected readonly fasPause: IconDefinition = faPause;
  protected readonly fasEnvelope: IconDefinition = faEnvelope;
  protected readonly fasDownload: IconDefinition = faDownload;
  protected readonly fasTrash: IconDefinition = faTrash;
  protected readonly fasRotateRight: IconDefinition = faRotateRight;
  protected readonly fasChevronLeft: IconDefinition = faChevronLeft;
  protected readonly fasVoicemail: IconDefinition = faVoicemail;

  constructor(private readonly voiceMailApiService: VoiceMailApiService,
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

      this.updateMessagesInfo();
    });
  }

  ngOnInit() {
    this.reloadMessages();
  }

  ngAfterViewInit() {

    effect(async () => {

      const selectedItem = this.splitViewComponent?.selectedItem();

      if (!selectedItem)
        return;

      if (!selectedItem.blob) {

        this.loadingMessageFile = true;

        try {

          selectedItem.blob = await firstValueFrom(this.voiceMailApiService.getMessageFile(
            selectedItem.voiceMail.id, selectedItem.fileName));

        } finally {
          this.loadingMessageFile = false;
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

  protected reloadMessages() {

    this.splitViewComponent?.setSelectedItem(null);

    this.voiceMailApiService.getVoiceMails().pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(voiceMails => forkJoin(voiceMails.map(voiceMail =>
        this.voiceMailApiService.getMessages(voiceMail.id).pipe(
          map(messages => ({ voiceMail, messages }))
        ))))
    ).subscribe({
      next: voiceMails => {

        this.messages = voiceMails.flatMap(voiceMail =>
          voiceMail.messages.map(message => ({ ...message, voiceMail: voiceMail.voiceMail })))
          .sort((a, b) => a.time > b.time ? -1 : 1);

        this.updateMessagesInfo();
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

  protected updateMessagesInfo() {

    for (const message of this.messages) {

      const callerInfo = this.cacheService.getNumberInfo(message.callerNumber);

      message.callerName = callerInfo?.name;
      message.callerImageUrl = callerInfo?.imageUrl;

      const calledInfo = this.cacheService.getNumberInfo(message.calledNumber);

      message.calledName = calledInfo?.name;
      message.calledImageUrl = calledInfo?.imageUrl;
    }
  }

  protected async download(item: VoiceMailMessageViewModel) {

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

  protected send(message: VoiceMailMessageViewModel) {

    if (!message.blob)
      return;

    const modal = this.modalService.custom(EmailInputModalComponent);

    modal.componentInstance.title = 'voicemail.send_message';

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(result => this.utilityApiService.sendEmail(
        new File([message.blob!], message.fileName),
        {
          Email: result,
          Model: 'Share',
          Subject: `VIS - Sharing Message ${message.voiceMail.name}`,
          Parameters: [
            { Name: 'device', Value: message.fileName.split('_')[0] },
            { Name: 'farend', Value: message.fileName.split('_')[1] },
            { Name: 'nearend', Value: message.fileName.split('_')[2] }
          ]
        }
      ))
    ).subscribe({
      next: () => this.toastService.success('voicemail.send_message', 'voicemail.message_sent'),
      error: () => this.toastService.error()
    });
  }

  protected delete(message: VoiceMailMessageViewModel) {

    this.modalService.confirm(
      'voicemail.delete_message',
      'voicemail.delete_message_confirm',
      {
        accept: () => this.voiceMailApiService.deleteMessageFile(
          message.voiceMail.id,
          message.fileName
        ).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: result => {

            if (!result.success) {
              this.toastService.error(result.error);
              return;
            }

            this.messages = this.messages.filter(message_ => message_.fileName != message.fileName);

            this.splitViewComponent?.setSelectedItem(null);

            this.toastService.success('voicemail.delete_message', 'voicemail.message_deleted');
          },
          error: () => this.toastService.error()
        })
      }
    );
  }
}
