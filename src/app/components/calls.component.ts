import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  Signal,
  ViewChild
} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";
import {CallDirection} from "../models/call-direction";
import {
  faArrowLeft, faArrowRight,
  faDownLeftAndUpRightToCenter, faGear, faHashtag,
  faMicrophone, faMicrophoneSlash, faPause, faPeopleGroup,
  faPhone,
  faPhoneSlash, faPlay, faRightLeft, faTimes, faUserPlus,
  faVideo, faVideoSlash
} from "@fortawesome/free-solid-svg-icons";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {SpinnersComponent} from "./ui/spinners.component";
import {NgbDropdown, NgbDropdownModule, NgbModalRef, NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {Call} from "../models/call";
import {TransferModalComponent} from "./modals/transfer-modal.component";
import {from} from "rxjs";
import {ModalService} from "../services/modal.service";
import {TimePipe} from "../pipes/time.pipe";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {PhoneService} from "../services/phone.service";
import {CallStatus} from "../models/call-status";
import {PhoneLine} from "../models/phone-line";
import {ElapsedPipe} from "../pipes/elapsed.pipe";
import {CallIconComponent} from "./ui/call-icon.component";
import {AsyncPipe} from "@angular/common";
import {PhoneLineProvider} from "../models/phone-line-provider";
import {SettingsService} from "../services/settings.service";
import {MediaService} from "../services/media.service";
import {FormsModule} from "@angular/forms";
import {getParentByClassRecursive, getParentByIdRecursive} from "../common/dom-utils";
import {LayoutService} from "../services/layout.service";
import {LinphoneService} from "../services/linphone.service";
import {YuvRenderer} from "../common/yuv-renderer";
import {MediaDevice} from "../models/media-device";
import {StartConferenceModal} from "./modals/start-conference-modal";
import {AddParticipantModalComponent} from "./modals/add-participant-modal.component";
import {Conference} from "../models/conference";
import {isMobile} from "../common/tauri-utils";
import {Channel} from "@tauri-apps/api/core";
import {LinphoneVideoFrame} from "tauri-plugin-linphone";

@Component({
  selector: 'app-calls',
  standalone: true,
  imports: [
    TranslateModule,
    FontAwesomeModule,
    ItemCircleComponent,
    SpinnersComponent,
    NgbTooltip,
    TimePipe,
    NgbDropdownModule,
    ElapsedPipe,
    CallIconComponent,
    AsyncPipe,
    FormsModule
  ],
  template: `
    <div class="calls bg-body d-flex flex-column flex-md-row h-100">
      @if (showCallsList) {
        <div class="calls-list border-md-end overflow-y-auto h-100">
          @if (calls().length > 0) {
            @if (conference()) {
              <div class="selectable d-flex align-items-center border-bottom gap-2 p-2 ps-3"
                   [class.active]="conference()!.inConference" (click)="enterConference()">
                <div class="flex-grow-1 w-0">
                  <div>{{ 'call.conference' | translate }}</div>
                  @if (conference()?.startTime) {
                    <div class="small">{{ conference()!.startTime! | elapsed | async | time }}</div>
                  }
                </div>
                <div class="d-flex align-items-center gap-3">
                  @if (!conference()!.inConference) {
                    <fa-icon [icon]="fasPause" [animation]="'beat'"/>
                  }
                  <button class="btn btn-danger rounded-circle" (click)="terminateConference()"
                          [ngbTooltip]="'call.terminate_conference' | translate" [triggers]="'hover'">
                    <fa-icon [icon]="fasPhoneSlash"/>
                  </button>
                </div>
              </div>
              @for (call of callsInConference(); track call.id) {
                <div class="d-flex align-items-center border-bottom px-3 py-2">
                  @if (call.numberInfo) {
                    <ui-item-circle [imageUrl]="call.numberInfo.imageUrl ?? null"
                                    [text]="call.numberInfo.name" class="me-2"/>
                  }
                  <div class="flex-grow-1 w-0 d-flex flex-column">
                    @if (call.numberInfo) {
                      <span class="text-truncate">{{ call.numberInfo.name }}</span>
                    }
                    <div class="d-flex align-items-center">
                      <ui-call-icon [type]="call.direction" class="me-2"/>
                      <div class="flex-grow-1 text-truncate minw-0" [class.small]="call.numberInfo">
                        {{ call.anonymous ? ('call.unknown_number' | translate) : call.number }}
                      </div>
                    </div>
                  </div>
                  <button class="btn btn-secondary rounded-circle" (click)="removeParticipant(call)"
                          [ngbTooltip]="'call.remove_participant' | translate" [triggers]="'hover'">
                    <fa-icon [icon]="fasTimes"/>
                  </button>
                </div>
              }
            } @else if (conferenceAvailable()) {
              <div class="d-flex align-items-center border-bottom gap-2 p-2 ps-3">
                <div class="flex-grow-1 w-0">{{ 'call.conference' | translate }}</div>
                <button class="btn btn-secondary rounded-circle" (click)="startConference()"
                        [ngbTooltip]="'call.start_conference' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasPeopleGroup"/>
                </button>
              </div>
            }
            @for (call of callsNotInConference(); track call.id) {
              <div [class.active]="call.id == activeCall()?.id && !conference()?.inConference" (click)="resume(call)"
                   class="d-flex align-items-center justify-content-between px-3 py-2 selectable border-bottom">
                <div class="flex-grow-1 w-0 me-3">
                  <div class="d-flex align-items-center">
                    @if (call.numberInfo) {
                      <ui-item-circle [imageUrl]="call.numberInfo.imageUrl ?? null"
                                      [text]="call.numberInfo.name" class="me-2"/>
                    }
                    <div class="flex-grow-1 w-0 d-flex flex-column">
                      @if (call.numberInfo) {
                        <div class="text-truncate">{{ call.numberInfo.name }}</div>
                      }
                      <div class="d-flex align-items-center">
                        <ui-call-icon [type]="call.direction" class="me-2"/>
                        <div class="flex-grow-1 text-truncate minw-0" [class.small]="call.numberInfo">
                          @if (call.numberInfo && call.startTime) {
                            <span>{{ call.startTime | elapsed | async | time }} - </span>
                          }
                          <span>{{ call.line.number }}</span>
                          <fa-icon [icon]="call.direction == callType.Incoming ? fasArrowLeft : fasArrowRight"
                                   class="small mx-1"/>
                          <span>{{ call.anonymous ? ('call.unknown_number' | translate) : call.number }}</span>
                        </div>
                      </div>
                      @if (!call.numberInfo && call.startTime) {
                        <div class="small">{{ call.startTime | elapsed | async | time }}</div>
                      }
                    </div>
                  </div>
                  @if (lines().length > 1) {
                    <div class="small text-truncate">{{ call.line.deviceName }}</div>
                  }
                </div>
                <div class="d-flex align-items-center">
                  @if (call.held) {
                    <div class="me-3">
                      <fa-icon [icon]="fasPause" [animation]="'beat'"/>
                    </div>
                  }
                  @if (call.status == callStatus.Initial && call.direction == callType.Incoming) {
                    <button class="btn btn-danger rounded-circle" (click)="reject(call); $event.stopPropagation();"
                            [ngbTooltip]="'call.reject' | translate" [triggers]="'hover'">
                      <fa-icon [icon]="fasPhoneSlash"/>
                    </button>
                  }
                  @if (call.status == callStatus.Establishing || (call.status == callStatus.Initial && call.direction == callType.Outgoing)) {
                    <button class="btn btn-danger rounded-circle" (click)="cancel(call); $event.stopPropagation();"
                            [ngbTooltip]="'common.cancel' | translate" [triggers]="'hover'">
                      <fa-icon [icon]="fasPhoneSlash"/>
                    </button>
                  }
                  @if (call.status == callStatus.Established) {
                    <button class="btn btn-danger rounded-circle" (click)="drop(call); $event.stopPropagation();"
                            [ngbTooltip]="'call.drop' | translate" [triggers]="'hover'">
                      <fa-icon [icon]="fasPhoneSlash"/>
                    </button>
                  }
                </div>
              </div>
            }
          } @else {
            <div class="d-flex align-items-center justify-content-center h-100">
              <span>{{ 'call.no_calls' | translate }}</span>
            </div>
          }
        </div>
      }
      <div class="flex-grow-1" [hidden]="isMobile && showCallsList">
        @if (conference()?.inConference) {
          <div class="d-flex flex-column h-100">
            <div class="d-flex align-items-center justify-content-between border-bottom px-3 py-2">
              <ui-item-circle class="bg-secondary border rounded-circle me-3" [icon]="fasPeopleGroup"/>
              <div class="flex-grow-1 minw-0">
                <div>{{ 'call.conference' | translate }}</div>
                @if (conference()!.startTime) {
                  <div class="small">{{ conference()!.startTime! | elapsed | async | time }}</div>
                }
              </div>
              <button class="d-none d-md-block btn btn-clear ms-3" [ngbTooltip]="'common.hide' | translate"
                      [triggers]="'hover'" (click)="hideCalls()">
                <fa-icon [icon]="fasDownLeftAndUpRightToCenter"/>
              </button>
              @if (calls().length > 1) {
                <button class="d-block d-md-none btn btn-clear ms-3" (click)="showCallsList = true">
                  <fa-icon [icon]="fasPhone" class="text-success me-2"/>
                  <span>{{ calls().length }}</span>
                </button>
              }
            </div>
            <div
                class="flex-grow-1 d-flex flex-wrap align-items-center justify-content-center bg-body-subtle p-3 minh-0">
              @for (call of callsInConference(); track call.id) {
                <div class="d-flex flex-column align-items-center gap-3 opacity-75 p-3">
                  <ui-item-circle [imageUrl]="call.numberInfo?.imageUrl ?? null"
                                  [text]="call.numberInfo?.name ?? call.number" [size]="'xxl'"/>
                  <div>{{ call.anonymous ? ('call.unknown_number' | translate) : call.numberInfo?.name ?? call.number }}</div>
                </div>
              }
            </div>
            <div class="d-flex align-items-center justify-content-center border-top p-3">
              <button class="btn btn-secondary rounded-circle me-2"
                      (click)="toggleConferenceMicrophoneMuted()" [triggers]="'hover'"
                      [ngbTooltip]="'call.' + (conference()!.microphoneMuted ? 'unmute' : 'mute') | translate">
                <fa-icon [icon]="conference()!.microphoneMuted ? fasMicrophoneSlash : fasMicrophone"/>
              </button>
              <button class="btn btn-secondary rounded-circle me-2" (click)="addParticipant()"
                      [ngbTooltip]="'call.add_participant' | translate" [triggers]="'hover'">
                <fa-icon [icon]="fasUserPlus"/>
              </button>
              <div ngbDropdown #settingsDropdown="ngbDropdown" id="settingsDropdown"
                   [placement]="'top'" [container]="'body'" [autoClose]="false" class="me-2">
                <button ngbDropdownToggle class="btn btn-secondary rounded-circle after-d-none"
                        [ngbTooltip]="'settings.settings' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasGear"/>
                </button>
                <div ngbDropdownMenu id="settingsDropdownMenu" class="border border-bottom-0 overflow-hidden">
                  <div class="d-flex align-items-center justify-content-between border-bottom gap-3 px-3 py-2">
                    <label class="form-label m-0">{{ 'settings.microphone' | translate }}</label>
                    <select [ngModel]="audioInputDeviceId()" (ngModelChange)="audioInputDeviceChanged($event)"
                            class="settings-dropdown-select form-select" style="max-width: 200px;">
                      @for (device of nativeAudioInputDevices(); track device) {
                        <option [value]="device.deviceId">{{ device.name }}</option>
                      }
                    </select>
                  </div>
                  @if (!isMobile) {
                    <div class="d-flex align-items-center justify-content-between border-bottom gap-3 px-3 py-2">
                      <label class="form-label m-0">{{ 'settings.speaker' | translate }}</label>
                      <select [ngModel]="audioOutputDeviceId()" (ngModelChange)="audioOutputDeviceChanged($event)"
                              class="settings-dropdown-select form-select" style="max-width: 200px;">
                        @for (device of nativeAudioOutputDevices(); track device) {
                          <option [value]="device.deviceId">{{ device.name }}</option>
                        }
                      </select>
                    </div>
                  }
                </div>
              </div>
              <button class="btn btn-danger rounded-circle" (click)="terminateConference()"
                      [ngbTooltip]="'call.terminate_conference' | translate" [triggers]="'hover'">
                <fa-icon [icon]="fasPhoneSlash"/>
              </button>
            </div>
          </div>
        } @else if (activeCall() && !activeCall()!.inConference) {
          <div class="d-flex flex-column h-100">
            <div class="d-flex align-items-center justify-content-between border-bottom px-3 py-2">
              <div class="flex-grow-1 minw-0">
                <div class="d-flex align-items-center">
                  @if (activeCall()!.numberInfo) {
                    <ui-item-circle [imageUrl]="activeCall()!.numberInfo!.imageUrl ?? null"
                                    [text]="activeCall()!.numberInfo!.name" class="me-2"/>
                  }
                  <div class="d-flex flex-column">
                    @if (activeCall()!.numberInfo) {
                      <div class="text-truncate">{{ activeCall()!.numberInfo!.name }}</div>
                    }
                    <div class="d-flex align-items-center">
                      <ui-call-icon [type]="activeCall()!.direction" class="me-2"/>
                      <div class="flex-grow-1 text-truncate minw-0" [class.small]="activeCall()!.numberInfo">
                        @if (activeCall()!.numberInfo && activeCall()!.startTime) {
                          <span>{{ activeCall()!.startTime! | elapsed | async | time }} - </span>
                        }
                        <span>{{ activeCall()!.line.number }}</span>
                        <fa-icon [icon]="activeCall()!.direction == callType.Incoming ? fasArrowLeft : fasArrowRight"
                                 class="small mx-1"/>
                        <span>{{ activeCall()!.anonymous ? ('call.unknown_number' | translate) : activeCall()!.number }}</span>
                      </div>
                    </div>
                    @if (!activeCall()!.numberInfo && activeCall()!.startTime) {
                      <div class="small">{{ activeCall()!.startTime! | elapsed | async | time }}</div>
                    }
                  </div>
                </div>
                @if (lines().length > 1) {
                  <div class="small text-truncate">{{ activeCall()!.line.deviceName }}</div>
                }
              </div>
              <button class="d-none d-md-block btn btn-clear ms-3" [ngbTooltip]="'common.hide' | translate"
                      [triggers]="'hover'" (click)="hideCalls()">
                <fa-icon [icon]="fasDownLeftAndUpRightToCenter"/>
              </button>
              @if (calls().length > 1) {
                <button class="d-block d-md-none btn btn-clear ms-3" (click)="showCallsList = true">
                  <fa-icon [icon]="fasPhone" class="text-success me-2"/>
                  <span>{{ calls().length }}</span>
                </button>
              }
            </div>
            @if (activeCall()!.typed) {
              <div class="text-center text-truncate border-bottom px-3 py-1">{{ activeCall()!.typed }}</div>
            }
            <div class="flex-grow-1 d-flex flex-column position-relative bg-body-subtle minh-0">
              @if (activeCall()!.status == callStatus.Establishing
              || (activeCall()!.status == callStatus.Initial && activeCall()!.direction == callType.Outgoing)) {
                <div class="position-absolute d-flex align-items-center justify-content-center w-100 h-100">
                  <ui-spinners/>
                </div>
              }
              <div [class.d-none]="activeCall()!.status != callStatus.Established || !activeCall()!.video"
                   class="h-100">
                <canvas #remoteVideoCanvas class="w-100 h-100"></canvas>
                <div class="position-absolute top-0 right-0 border rounded overflow-hidden bg-black m-3"
                     style="width: 30%; height: 30%;">
                  <canvas #previewVideoCanvas class="w-100 h-100"></canvas>
                </div>
              </div>
            </div>
            <div class="d-flex align-items-center justify-content-center border-top p-3">
              @if (activeCall()!.status == callStatus.Establishing
              || (activeCall()!.status == callStatus.Initial && activeCall()!.direction == callType.Outgoing)) {
                <button class="btn btn-danger rounded-circle" (click)="cancel(activeCall()!)"
                        [ngbTooltip]="'common.cancel' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasPhoneSlash"/>
                </button>
              }
              @if (activeCall()!.status == callStatus.Initial && activeCall()!.direction == callType.Incoming) {
                <button class="btn btn-success rounded-circle me-2" (click)="accept()"
                        [ngbTooltip]="'call.answer' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasPhone"/>
                </button>
                <button class="btn btn-danger rounded-circle me-2" (click)="reject(activeCall()!)"
                        [ngbTooltip]="'call.reject' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasPhoneSlash"/>
                </button>
              }
              @if (activeCall()!.status == callStatus.Established) {
                @if (activeCall()!.line.provider == phoneLineProvider.Linphone) {
                  <button class="btn btn-secondary rounded-circle me-2" (click)="toggleVideo()" [triggers]="'hover'"
                          [ngbTooltip]="'call.' + (activeCall()!.video ? 'disable_video' : 'enable_video') | translate">
                    <fa-icon [icon]="activeCall()!.video ? fasVideo : fasVideoSlash" />
                  </button>
                  <button class="btn btn-secondary rounded-circle me-2" (click)="toggleMute()" [triggers]="'hover'"
                          [ngbTooltip]="'call.' + (activeCall()!.mute ? 'unmute' : 'mute') | translate">
                    <fa-icon [icon]="activeCall()!.mute ? fasMicrophoneSlash : fasMicrophone"/>
                  </button>
                }
                <button class="btn btn-secondary rounded-circle me-2" (click)="toggleHold()" [triggers]="'hover'"
                        [ngbTooltip]="'call.' + (activeCall()!.held ? 'unhold' : 'hold') | translate">
                  <fa-icon [icon]="activeCall()!.held ? fasPlay : fasPause"/>
                </button>
                @if (activeCall()!.line.provider == phoneLineProvider.Linphone) {
                  <button class="btn btn-secondary rounded-circle me-2" (click)="transfer()"
                          [ngbTooltip]="'call.transfer' | translate" [triggers]="'hover'">
                    <fa-icon [icon]="fasRightLeft"/>
                  </button>
                }
              }
              @if (activeCall()!.status == callStatus.Established) {
                <div ngbDropdown [placement]="'top'" [container]="'body'"
                     [class.me-2]="activeCall()!.status == callStatus.Established">
                  <button ngbDropdownToggle class="btn btn-secondary rounded-circle after-d-none"
                          [ngbTooltip]="'call.keypad' | translate" [triggers]="'hover'">
                    <fa-icon [icon]="fasHashtag"/>
                  </button>
                  <div ngbDropdownMenu class="border rounded px-1 py-2">
                    @for (r of [0, 1, 2]; track r) {
                      <div class="d-flex align-items-center w-100 mb-2">
                        @for (n of [0, 1, 2]; track n) {
                          <button class="btn rounded-circle call-keypad-btn mx-1"
                                  (click)="dtmf(r * 3 + n + 1)">{{ r * 3 + n + 1 }}
                          </button>
                        }
                      </div>
                    }
                    <div class="d-flex justify-content-center">
                      @for (k of ['*', '0', '#']; track k) {
                        <button class="btn rounded-circle call-keypad-btn mx-1" (click)="dtmf(k)">{{ k }}
                        </button>
                      }
                    </div>
                  </div>
                </div>
              }
              @if (activeCall()!.status == callStatus.Established) {
                @if (activeCall()!.line.provider == phoneLineProvider.Linphone) {
                  <div ngbDropdown #settingsDropdown="ngbDropdown" id="settingsDropdown"
                       [placement]="'top'" [container]="'body'" [autoClose]="false" class="me-2">
                    <button ngbDropdownToggle class="btn btn-secondary rounded-circle after-d-none"
                            [ngbTooltip]="'settings.settings' | translate" [triggers]="'hover'">
                      <fa-icon [icon]="fasGear"/>
                    </button>
                    <div ngbDropdownMenu id="settingsDropdownMenu" class="border border-bottom-0 overflow-hidden">
                      <div class="d-flex align-items-center justify-content-between border-bottom gap-3 px-3 py-2">
                        <label class="form-label m-0">{{ 'settings.microphone' | translate }}</label>
                        <select [ngModel]="audioInputDeviceId()" (ngModelChange)="audioInputDeviceChanged($event)"
                                class="settings-dropdown-select form-select" style="max-width: 200px;">
                          @for (device of nativeAudioInputDevices(); track device) {
                            <option [value]="device.deviceId">{{ device.name }}</option>
                          }
                        </select>
                      </div>
                      <div class="d-flex align-items-center justify-content-between border-bottom gap-3 px-3 py-2">
                        <label class="form-label m-0">{{ 'call.microphone_volume' | translate }}</label>
                        <div class="d-flex align-items-center" style="max-width: 200px;">
                          <input [ngModel]="activeCall()!.inputVolume" type="range" class="form-range me-2"
                                 min="0" max="1" step=".1" (ngModelChange)="inputVolumeChanged($event)">
                          <span class="text-end" style="min-width: 40px;">{{ activeCall()!.inputVolume * 100 }}%</span>
                        </div>
                      </div>
                      @if (!isMobile) {
                        <div class="d-flex align-items-center justify-content-between border-bottom gap-3 px-3 py-2">
                          <label class="form-label m-0">{{ 'settings.speaker' | translate }}</label>
                          <select [ngModel]="audioOutputDeviceId()" (ngModelChange)="audioOutputDeviceChanged($event)"
                                  class="settings-dropdown-select form-select" style="max-width: 200px;">
                            @for (device of nativeAudioOutputDevices(); track device) {
                              <option [value]="device.deviceId">{{ device.name }}</option>
                            }
                          </select>
                        </div>
                        <div class="d-flex align-items-center justify-content-between border-bottom gap-3 px-3 py-2">
                          <label class="form-label m-0">{{ 'call.speaker_volume' | translate }}</label>
                          <div class="d-flex align-items-center" style="max-width: 200px;">
                            <input [ngModel]="activeCall()!.outputVolume" type="range" class="form-range me-2"
                                   min="0" max="1" step=".1" (ngModelChange)="outputVolumeChanged($event)">
                            <span class="text-end" style="min-width: 40px;">{{ activeCall()!.outputVolume * 100 }}
                              %</span>
                          </div>
                        </div>
                      }
                      <div class="d-flex align-items-center justify-content-between border-bottom gap-3 px-3 py-2">
                        <label class="form-label m-0">{{ 'settings.camera' | translate }}</label>
                        <select [ngModel]="videoInputDeviceId()" (ngModelChange)="videoInputDeviceChanged($event)"
                                class="settings-dropdown-select form-select" style="max-width: 200px;">
                          @for (device of nativeVideoInputDevices(); track device) {
                            <option [value]="device.deviceId">{{ device.name }}</option>
                          }
                        </select>
                      </div>
                    </div>
                  </div>
                }
                <button class="btn btn-danger rounded-circle" (click)="drop(activeCall()!)"
                        [ngbTooltip]="'call.drop' | translate" [triggers]="'hover'">
                  <fa-icon [icon]="fasPhoneSlash"/>
                </button>
              }
            </div>
          </div>
        } @else {
          <div class="d-none d-md-flex flex-column h-100">
            <div class="d-flex justify-content-end border-bottom px-3 py-2">
              <button class="btn btn-clear ms-3" [ngbTooltip]="'common.hide' | translate"
                      [triggers]="'hover'" (click)="hideCalls()">
                <fa-icon [icon]="fasDownLeftAndUpRightToCenter"/>
              </button>
            </div>
            <div class="flex-grow-1 d-flex align-items-center justify-content-center">
              <span>{{ 'call.no_active_call' | translate }}</span>
            </div>
          </div>
        }
      </div>
    </div>
  `
})
export class CallsComponent implements OnInit, OnDestroy {

  @ViewChild('settingsDropdown') protected readonly settingsDropdown?: NgbDropdown;

  @ViewChild('remoteVideoCanvas') protected readonly remoteVideoCanvas?: ElementRef<HTMLCanvasElement>;

  @ViewChild('previewVideoCanvas') protected readonly previewVideoCanvas?: ElementRef<HTMLCanvasElement>;

  private remoteRenderer?: YuvRenderer;

  private previewRenderer?: YuvRenderer;

  private pendingRemoteFrame?: { data: number[], width: number, height: number };

  private pendingPreviewFrame?: { data: number[], width: number, height: number };

  private renderScheduled = false;

  protected readonly lines: Signal<PhoneLine[]> = this.phoneService.lines;

  protected readonly calls: Signal<Call[]> = this.phoneService.calls;

  protected readonly activeCall: Signal<Call | undefined> = this.phoneService.activeCall;

  protected readonly nativeAudioInputDevices: Signal<MediaDevice[]> = this.mediaService.nativeAudioInputDevices;

  protected readonly nativeAudioOutputDevices: Signal<MediaDevice[]> = this.mediaService.nativeAudioOutputDevices;

  protected readonly nativeVideoInputDevices: Signal<MediaDevice[]> = this.mediaService.nativeVideoInputDevices;

  protected readonly audioInputDeviceId: Signal<string | null> = this.mediaService.audioInputDeviceId;

  protected readonly audioOutputDeviceId: Signal<string | null> = this.mediaService.audioOutputDeviceId;

  protected readonly videoInputDeviceId: Signal<string | null> = this.mediaService.videoInputDeviceId;

  protected readonly conferenceAvailable: Signal<boolean> = computed<boolean>(() =>
    this.phoneService.conferenceAvailableCalls().length > 1);

  protected readonly callsInConference: Signal<Call[]> = this.phoneService.callsInConference;

  protected readonly callsNotInConference: Signal<Call[]> = this.phoneService.callsNotInConference;

  protected readonly conference: Signal<Conference | null> = this.phoneService.conference;

  protected showCallsList: boolean = false;

  protected readonly isMobile: boolean = isMobile;

  protected readonly callStatus = CallStatus;

  protected readonly callType = CallDirection;

  protected readonly phoneLineProvider = PhoneLineProvider;

  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasPhoneSlash: IconDefinition = faPhoneSlash;
  protected readonly fasVideo: IconDefinition = faVideo;
  protected readonly fasMicrophone: IconDefinition = faMicrophone;
  protected readonly fasVideoSlash: IconDefinition = faVideoSlash;
  protected readonly fasMicrophoneSlash: IconDefinition = faMicrophoneSlash;
  protected readonly fasPlay: IconDefinition = faPlay;
  protected readonly fasPause: IconDefinition = faPause;
  protected readonly fasRightLeft: IconDefinition = faRightLeft;
  protected readonly fasDownLeftAndUpRightToCenter: IconDefinition = faDownLeftAndUpRightToCenter;
  protected readonly fasHashtag: IconDefinition = faHashtag;
  protected readonly fasArrowLeft: IconDefinition = faArrowLeft;
  protected readonly fasArrowRight: IconDefinition = faArrowRight;
  protected readonly fasGear: IconDefinition = faGear;
  protected readonly fasPeopleGroup: IconDefinition = faPeopleGroup;
  protected readonly fasUserPlus: IconDefinition = faUserPlus;
  protected readonly fasTimes: IconDefinition = faTimes;

  constructor(private readonly phoneService: PhoneService,
              private readonly modalService: ModalService,
              private readonly mediaService: MediaService,
              private readonly layoutService: LayoutService,
              private readonly settingsService: SettingsService,
              private readonly linphoneService: LinphoneService,
              private readonly destroyRef: DestroyRef) {}

  async ngOnInit() {

    if (this.layoutService.breakpointUp('md'))
      this.showCallsList = true;

    if (!isMobile) {

      const remoteVideoFramesChannel = new Channel<LinphoneVideoFrame>();

      remoteVideoFramesChannel.onmessage = frame => {
        this.pendingRemoteFrame = frame;
        this.scheduleRender();
      };

      await this.linphoneService.receiveRemoteVideoFrames(remoteVideoFramesChannel);

      const previewVideoFramesChannel = new Channel<LinphoneVideoFrame>();

      previewVideoFramesChannel.onmessage = frame => {
        this.pendingPreviewFrame = frame;
        this.scheduleRender();
      };

      await this.linphoneService.receivePreviewVideoFrames(previewVideoFramesChannel);
    }
  }

  ngOnDestroy() {
    this.remoteRenderer?.destroy();
    this.previewRenderer?.destroy();
  }

  private scheduleRender() {

    if (this.renderScheduled) return;

    this.renderScheduled = true;

    requestAnimationFrame(() => {

      this.renderScheduled = false;

      if (this.pendingRemoteFrame) {
        this.renderVideoFrame(this.pendingRemoteFrame, 'remote');
        this.pendingRemoteFrame = undefined;
      }

      if (this.pendingPreviewFrame) {
        this.renderVideoFrame(this.pendingPreviewFrame, 'preview');
        this.pendingPreviewFrame = undefined;
      }
    });
  }

  private renderVideoFrame(frame: { data: number[], width: number, height: number }, target: 'remote' | 'preview') {

    const canvas = target == 'remote'
        ? this.remoteVideoCanvas?.nativeElement : this.previewVideoCanvas?.nativeElement;

    if (!canvas)
      return;

    let renderer = target == 'remote' ? this.remoteRenderer : this.previewRenderer;

    if (renderer && (renderer.isContextLost() || renderer.getCanvas() !== canvas)) {

      renderer.destroy();

      renderer = undefined;

      if (target == 'remote') {
        this.remoteRenderer = undefined;
      } else {
        this.previewRenderer = undefined;
      }
    }

    if (!renderer) {

      try {

        renderer = new YuvRenderer(canvas);

        if (target == 'remote') {
          this.remoteRenderer = renderer;
        } else {
          this.previewRenderer = renderer;
        }

      } catch (error) {
        console.error(error);
        console.error(`cannot create yuv renderer (${target})\n`);
        return;
      }
    }

    renderer.render(frame.data, frame.width, frame.height);
  }

  protected readonly hideCalls = () => this.phoneService.setShowCalls(false);

  protected async resume(call: Call) {

    if (this.isMobile)
      this.showCallsList = false;

    await this.phoneService.setActiveCall(call);

    if (!call.inConference)
      await this.phoneService.toggleHold(call, false);
  }

  protected async accept() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.accept(activeCall);
  };

  protected readonly reject = (call: Call) => this.phoneService.reject(call);

  protected readonly cancel = (call: Call) => this.phoneService.cancel(call);

  protected readonly drop = (call: Call) => this.phoneService.drop(call);

  protected async dtmf(n: string | number) {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService?.dtmf(activeCall, `${n}`);
  };

  protected async toggleVideo() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.toggleVideo(activeCall);
  };

  protected async toggleMute() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.toggleMute(activeCall);
  };

  protected async toggleHold() {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.toggleHold(activeCall);
  };

  protected transfer() {

    const activeCall = this.activeCall();

    if (!activeCall)
      return;

    const modal = this.modalService.custom(TransferModalComponent);

    modal.componentInstance.callToTransfer = activeCall;

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  protected startConference() {
    this.modalService.custom(StartConferenceModal);
  }

  protected readonly terminateConference: () => Promise<void> =
    () => this.phoneService.terminateConference();

  protected readonly addParticipant: () => NgbModalRef =
    () => this.modalService.custom(AddParticipantModalComponent);

  protected readonly removeParticipant: (call: Call) => Promise<void> =
      call => this.phoneService.removeParticipant(call);

  protected readonly toggleConferenceMicrophoneMuted: () => Promise<void> =
    () => this.phoneService.toggleConferenceMicrophoneMuted();

  protected readonly enterConference: () => Promise<void> =
    () => this.phoneService.enterConference();

  protected readonly audioInputDeviceChanged = (audioInput: string) =>
    this.settingsService.setAudioInputDevice(audioInput);

  protected readonly audioOutputDeviceChanged = (audioOutput: string) =>
    this.settingsService.setAudioOutputDevice(audioOutput);

  protected readonly videoInputDeviceChanged = (videoInput: string) =>
    this.settingsService.setVideoInputDevice(videoInput);

  protected async inputVolumeChanged(value: number) {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.setInputVolume(activeCall, value);
  }

  protected async outputVolumeChanged(value: number) {

    const activeCall = this.activeCall();

    if (activeCall)
      await this.phoneService.setOutputVolume(activeCall, value);
  }

  @HostListener('document:click', ['$event'])
  protected onClick(event: any) {

    if (this.settingsDropdown && !getParentByIdRecursive(event.target, 'settingsDropdown')
      && !getParentByIdRecursive(event.target, 'settingsDropdownMenu')
      && !getParentByClassRecursive(event.target, 'settings-dropdown-select'))
      this.settingsDropdown.close();
  }
}
