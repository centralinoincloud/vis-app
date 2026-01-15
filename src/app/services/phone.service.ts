import {computed, effect, EventEmitter, Injectable, Signal, signal, untracked, WritableSignal} from '@angular/core';
import {PhoneLine} from "../models/phone-line";
import {PhoneBlf} from "../models/phone-blf";
import {AuthService} from "./auth.service";
import {Call} from "../models/call";
import {firstValueFrom} from "rxjs";
import {PhoneApiService} from "./phone-api.service";
import {color, initials} from "../common/text-utils";
import {LineApiService} from "./line-api.service";
import {CallOutcome} from "../models/call-outcome";
import {RecentsService} from "./recents.service";
import {CallStatus} from "../models/call-status";
import {CallType} from "../models/call-type";
import {nanoid} from "nanoid";
import {SettingsService} from "./settings.service";
import {DateTime} from "luxon";
import {LostCallsService} from "./lost-calls.service";
import {TauriService} from "./tauri.service";
import {ForwardMode} from "../models/forward-mode";
import {CacheService} from "./cache.service";
import {PhoneLineForward} from "../models/phone-line-forward";
import {PresenceInfo} from "../models/presence-info";
import {PresenceService} from "./presence.service";
import {BlfStatus} from "../models/blf-status";
import {PhoneLineProvider} from "../models/phone-line-provider";
import {Tenant} from "../models/tenant";
import {Phone} from "../models/phone";
import {LinePhone} from "../models/line-phone";
import {PhoneLineStatus} from "../models/phone-line-status";
import {CallEvent} from "../models/call-event";
import {CallEventType} from "../models/call-event-type";
import {PhoneModelType} from "../models/phone-model-type";
import {CallMonitoringHub} from "../hubs/call-monitoring-hub";
import {CallControlApiService} from "./call-control-api.service";
import {PbxNodeType} from "../models/pbx-node-type";
import {StorageService} from "./storage.service";
import {DepartmentApiService} from "./department-api.service";
import {User} from "../models/user";
import * as Sentry from "@sentry/angular";
import {LinphoneService} from "./linphone.service";
import {
  LinphoneCall,
  LinphoneCallDirection,
  LinphoneCallState,
  LinphoneRegistrationState,
  LinphoneSubscriptionState,
  LinphoneTransportType
} from "tauri-plugin-linphone";
import {UnlistenFn} from "@tauri-apps/api/event";
import {SipMessageDirection} from "../models/sip-message-direction";
import {DebugService} from "./debug.service";
import {RawSipMessage} from "../models/raw-sip-message";
import {SipMessage} from "../models/sip-message";
import {SipMessageType} from "../models/sip-message-type";
import {xml2js} from "xml-js";
import {ModalService} from "./modal.service";
import {SelectVisPhoneModal} from "../components/modals/select-vis-phone-modal";
import {SipSubscription} from "../models/sip-subscription";
import {SipSubscriptionStatus} from "../models/sip-subscription-status";
import {LocationApiService} from "./location-api-service";
import {environment} from "../../main";

@Injectable({
  providedIn: 'root'
})
export class PhoneService {

  private keepUnregistered: boolean = false;

  private _registering: WritableSignal<boolean> = signal<boolean>(false);

  private _newRegistration: WritableSignal<boolean> = signal<boolean>(true);

  private readonly _lines: WritableSignal<PhoneLine[]> = signal<PhoneLine[]>([]);

  private readonly _activeLineId: WritableSignal<string | null> = signal<string | null>(null);

  private readonly _calls: WritableSignal<Call[]> = signal<Call[]>([]);

  private readonly _activeCallId: WritableSignal<string | null> = signal<string | null>(null);

  private readonly _showCalls: WritableSignal<boolean> = signal<boolean>(false);

  private readonly _hideCallBar: WritableSignal<boolean> = signal<boolean>(false);

  private readonly _autoAcceptPickupCalls: WritableSignal<boolean> = signal<boolean>(false);

  private readonly _sipSubscriptions: WritableSignal<SipSubscription[]> = signal<SipSubscription[]>([]);

  readonly activeLine: Signal<PhoneLine | undefined> = computed<PhoneLine | undefined>(() => {

    const activeLineId = this._activeLineId();

    return activeLineId ? this.getLine(activeLineId) : undefined;
  });

  readonly activeCall: Signal<Call | undefined> = computed<Call | undefined>(() => {

    const activeCallId = this._activeCallId();

    return activeCallId ? this.getCall(activeCallId) : undefined;
  });

  readonly onCallIncoming: EventEmitter<Call> = new EventEmitter<Call>();

  readonly onCallTerminated: EventEmitter<Call> = new EventEmitter<Call>();

  private visPhoneWarningModalShown: boolean = false;

  private visPhoneSelectModalShown: boolean = false;

  private unlistenFns: UnlistenFn[] = [];

  constructor(private readonly authService: AuthService,
              private readonly callMonitoringHub: CallMonitoringHub,
              private readonly callControlApiService: CallControlApiService,
              private readonly phoneApiService: PhoneApiService,
              private readonly recentsService: RecentsService,
              private readonly lineApiService: LineApiService,
              private readonly departmentApiService: DepartmentApiService,
              private readonly lostCallsService: LostCallsService,
              private readonly settingsService: SettingsService,
              private readonly cacheService: CacheService,
              private readonly debugService: DebugService,
              private readonly storageService: StorageService,
              private readonly presenceService: PresenceService,
              private readonly tauriService: TauriService,
              private readonly linphoneService: LinphoneService,
              private readonly locationApiService: LocationApiService,
              private readonly modalService: ModalService) {

    effect(() => {

      const users = this.cacheService.users();

      const presenceInfoList = this.presenceService.presenceInfo();

      untracked(() => {
        this.updateBlfsUserInfo(users);
        this.updateBlfsPresenceInfo(presenceInfoList);
      });
    });

    effect(() => Sentry.getGlobalScope().setContext('phone', { activeLineId: this._activeLineId(),
        lines: this._lines().reduce((data: any, line: PhoneLine) => ({ ...data, [line.id]: line.status }), {}) }));

    if (!tauriService.isMobile)
      effect(() => this.tauriService.emit<Call | null>('active_call', this.activeCall()));
  }

  get registering(): Signal<boolean> {
    return this._registering.asReadonly();
  }

  get newRegistration(): Signal<boolean> {
    return this._newRegistration.asReadonly();
  }

  get lines(): Signal<PhoneLine[]> {
    return this._lines.asReadonly();
  }

  get calls(): Signal<Call[]> {
    return this._calls.asReadonly();
  }

  get showCalls(): Signal<boolean> {
    return this._showCalls.asReadonly();
  }

  get hideCallBar(): Signal<boolean> {
    return this._hideCallBar.asReadonly();
  }

  get sipSubscriptions(): Signal<SipSubscription[]> {
    return this._sipSubscriptions.asReadonly();
  }

  async register(force: boolean = false) {

    if (force)
      this.keepUnregistered = false;

    if (this._registering() || this.keepUnregistered)
      return;

    this._registering.set(true);

    try {

      const phonesIds: number[] = [];

      try {

        await this.authService.reloadUser();

        const deviceName = await this.getDeviceName();

        const phones = (this.authService.user()?.phones ?? [])
          .filter(phone => !phone.deleted && phone.phoneModel.name == "VISx");

        if (phones.length == 0) {

          if (!this.visPhoneWarningModalShown) {

            this.modalService.alert('phone.no_vis_phone', 'phone.no_vis_phone_warning');

            this.visPhoneWarningModalShown = true;
          }

        } else {

          const availablePhones = phones.filter(phone => phone.deviceName == deviceName || !phone.deviceName);

          if (availablePhones.length == 0) {

            if (!this.visPhoneSelectModalShown) {

              const modal = this.modalService.custom(SelectVisPhoneModal);

              modal.componentInstance.phones = phones;
              modal.componentInstance.deviceName = deviceName;

              this.visPhoneSelectModalShown = true;
            }

          } else {

            try {

              await this.registerVisPhone(availablePhones[0].id);

              phonesIds.push(availablePhones[0].id);

            } catch (error) {
              console.error(error)
              console.error(`${availablePhones[0].id} | cannot register vis phone\n`);
            }

            this.visPhoneWarningModalShown = false;

            this.visPhoneSelectModalShown = false;
          }
        }

      } catch (error) {
        console.error(error)
        console.error('cannot retrieve user phones\n');
      }

      try {
        await this.initializeCallControl();
      } catch (error) {
        console.error(error)
        console.error('cannot initialize call control\n');
      }

      const lines = this._lines();

      if (!this._activeLineId() || !lines.find(line => line.id === this._activeLineId())) {

        if (lines.length > 0) {

          const activeLineId = await this.storageService.getActiveLineId();

          if (lines.find(line => line.id == activeLineId)) {
            await this.setActiveLine(activeLineId!);
          } else {
            await this.setActiveLine(lines[0].id);
          }
        } else {
          await this.unsetActiveLine();
        }

        await this.storageService.setActiveLineId(this._activeLineId());
      }

      for (const line of this._lines()) {

        if (line.provider != PhoneLineProvider.Linphone || (line.visPhoneId && phonesIds.includes(line.visPhoneId)))
          continue;

        try {

          await this.linphoneService.unregister(line.id);

          this._lines.update(lines => lines.filter(_line => _line.id != line.id));

        } catch (error) {
          console.error(error);
          console.error(`cannot unregister line ${line.id}\n`);
        }
      }

      for (const account of await this.linphoneService.getAccounts()) {

        const line = this._lines().find(line => line.id == account.idkey);

        if (line)
          continue;

        try {
          await this.linphoneService.unregister(account.idkey);
        } catch (error) {
          console.error(error);
          console.error(`cannot unregister account ${account.idkey}\n`);
        }
      }

      try {

        for (const call of await this.linphoneService.getCalls()) {

          try {
            await this.linphoneCallToCall(call);
          } catch (error) {
            console.error(error);
            console.error(`cannot handle linphone call ${call.callId}\n`);
          }
        }

      } catch (error) {
        console.error(error);
        console.error(`cannot retrieve linphone calls\n`);
      }

      await this.updateBlfSubscriptions();

    } finally {
      this._registering.set(false);
      this._newRegistration.set(false);
    }
  }

  async unregister(keepUnregistered: boolean = false) {

    this.keepUnregistered = keepUnregistered;

    this._newRegistration.set(true);

    for (const call of this._calls()) {

      try {

        if (call.status == CallStatus.Established) {
          await this.drop(call);
        } else if (call.status == CallStatus.Initial && call.type == CallType.Incoming) {
          await this.reject(call);
        } else {
          await this.cancel(call);
        }

      } catch (error) {
        console.error(error)
        console.error(`${call.id} | cannot drop call\n`);
      }

      this._calls.update(calls => calls.filter(_call => _call.id != call.id));
    }

    for (const line of this._lines()) {

      try {

        if (line.provider === PhoneLineProvider.Linphone)
          await this.linphoneService.unregister(line.id);

        this._lines.update(lines => lines.filter(_line => _line.id != line.id));

      } catch (error) {
        console.error(error)
        console.error(`${line.id} | cannot unregister line\n`);
      }
    }
  }

  async reset() {

    await this.unregister();

    await this.register(true);

    this.visPhoneWarningModalShown = false;

    this.visPhoneSelectModalShown = false;
  }

  async setActiveLine(id: string) {

    this._activeLineId.set(id);

    await this.storageService.setActiveLineId(id);

    await this.updateLineForward(id);
  }

  async unsetActiveLine() {

    this._activeLineId.set(null);

    await this.storageService.setActiveLineId(null);
  }

  async call(number: string): Promise<Call | null> {

    const activeLine = this.activeLine();

    switch (activeLine?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.call(activeLine.id, `sip:${this.getNumberToCall(number)}@${environment.domain}`);
        break;

      case PhoneLineProvider.CallControl:

        if (activeLine.visPhoneId)
          await firstValueFrom(this.callControlApiService.call(activeLine.visPhoneId,
              activeLine.number, this.getNumberToCall(number)));

        break;
    }

    return null;
  }

  async accept(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.accept(call.callId);
        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.answer(line.visPhoneId, line.number, call.callId));

        await this.setCallStatus(call.id, CallStatus.Established);

        break;
    }
  }

  async reject(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.decline(call.callId);
        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.drop(line.visPhoneId, line.number, call.callId));

        await this.setCallStatus(call.id, CallStatus.Terminated);

        break;
    }
  }

  async cancel(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.terminate(call.callId);
        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.drop(line.visPhoneId, line.number, call.callId));

        await this.setCallStatus(call.id, CallStatus.Terminated);

        break;
    }
  }

  async drop(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.terminate(call.callId);
        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.drop(line.visPhoneId, line.number, call.callId));

        await this.setCallStatus(call.id, CallStatus.Terminated);

        break;
    }
  };

  async dtmf(call: Call, signal: string) {

    const line = this.getLine(call.lineId);

    if (!line)
      return;

    this.updateCall(call.id, { typed: (call.typed ?? '') + signal });

    switch (line.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.sendDtmf(call.callId, signal);
        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.digit(line.visPhoneId, line.number, call.callId, signal));

        break;
    }
  }

  async transfer(fromCall: Call, toCall: Call) {

    const line = this.getLine(fromCall.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.transferToAnother(fromCall.callId, toCall.callId);
        break;
    }
  };

  async blindTransfer(call: Call, number: string) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.transferTo(call.callId, `sip:${this.getNumberToCall(number)}@${environment.domain}`);
        break;
    }
  }

  async toggleHold(call: Call, force?: boolean) {

    let hold = !call.held;

    if (force != undefined) {

      if (call.held == force)
        return;

      hold = force;
    }

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:

        if (hold) {
          await this.linphoneService.pause(call.callId);
        } else {
          await this.linphoneService.resume(call.callId);
        }

        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(hold ? this.callControlApiService.hold(line.visPhoneId, line.number, call.callId)
            : this.callControlApiService.unhold(line.visPhoneId, line.number, call.callId));

        break;
    }
  }

  async toggleMute(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:
        await this.linphoneService.setMicrophoneMuted(call.callId, !call.mute);
        break;
    }

    this.updateCall(call.id, { mute: !call.mute });
  }

  async toggleVideo(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:

        await this.linphoneService.setVideoEnabled(call.callId, !call.video);

        this.updateCall(call.id, { video: !call.video });

        break;
    }
  }

  async setInputVolume(call: Call, value: number) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:

        await this.linphoneService.setMicrophoneVolumeGain(call.callId, value);

        this.updateCall(call.id, { inputVolume: value });

        break;
    }
  }

  async setOutputVolume(call: Call, value: number) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:

        await this.linphoneService.setSpeakerVolumeGain(call.callId, value);

        this.updateCall(call.id, { outputVolume: value });

        break;
    }
  }

  async setActiveCall(id: string) {

    if (id == this._activeCallId())
      return;

    const call = this.getCall(id);

    if (!call)
      return;

    for (const otherCall of this._calls().filter(_call => _call.lineId == call.lineId && _call.id != id)) {

      try {
        await this.toggleHold(otherCall, true);
      } catch (error) {
        console.error(error)
        console.error(`cannot hold call ${otherCall.id}\n`);
      }
    }

    this._activeCallId.set(id);
  }

  async unsetActiveCall() {

    const activeCall = this.activeCall();

    const otherCalls = this._calls().filter(call => call.id != activeCall?.id);

    this._activeCallId.set(null);

    if (otherCalls.length > 0)
      await this.setActiveCall(otherCalls[0].id);
  }

  setShowCalls(showCalls: boolean) {

    this._showCalls.set(showCalls);

    if (showCalls)
      this._hideCallBar.set(false);
  }

  readonly setAutoAcceptPickupCalls: (autoAcceptPickupCalls: boolean) => void =
    autoAcceptPickupCalls => this._autoAcceptPickupCalls.set(autoAcceptPickupCalls);

  async updateActiveLineForward() {

    const activeLineId = this._activeLineId();

    if (activeLineId)
      await this.updateLineForward(activeLineId);
  }

  async updateLineForward(id: string) {

    const line = this.getLine(id);

    if (!line?.visLineId)
      return;

    const visLine = (await firstValueFrom(this.lineApiService.getLine(line.visLineId))).element;

    let forward: Partial<PhoneLineForward> = {};

    if (visLine?.forwardAll) {

      if (visLine.forwardAllVoiceMail) {
        forward.mode = ForwardMode.VoiceMail;
        forward.voiceMail = visLine.forwardAllVoiceMail;
      }

      if (visLine.forwardAllDepartmentId) {

        forward.mode = ForwardMode.Department;

        forward.departmentId = visLine.forwardAllDepartmentId;

        forward.departmentName = this.cacheService.departments().find(department =>
          department.id == forward!.departmentId)?.name;
      }

      if (visLine.forwardAllLineId) {

        forward.mode = ForwardMode.Line;

        forward.lineId = visLine.forwardAllLineId;

        const forwardLine = this.cacheService.lines().find(_line => _line.id == forward!.lineId);

        if (forwardLine)
          forward.lineLabel = `${forwardLine.number} - ${forwardLine.name}`;
      }

      if (visLine.forwardAllNumber) {
        forward.mode = ForwardMode.Number;
        forward.number = visLine.forwardAllNumber;
      }
    }

    this.updateLine(line.id, { forward: forward.mode ? forward as PhoneLineForward : undefined })
  }

  async handleCallMonitoringEvent(event: CallEvent) {

    const line = this.lines().find(line =>
      line.provider == PhoneLineProvider.CallControl && line.visPhoneMacAddress == event.macAddress
      && line.number == event.lineNumber);

    if (!line)
      return;

    let call = this.calls().find(call => call.lineId == line.id && call.callId == event.callId);

    if (!call && event.type != CallEventType.Disconnect) {

      call = {
        id: nanoid(),
        lineId: line.id,
        callId: event.callId,
        status: event.type == CallEventType.Ringing ? CallStatus.Initial : CallStatus.Established,
        type: event.caller == event.lineNumber ? CallType.Outgoing : CallType.Incoming,
        number: event.caller == event.lineNumber ? event.called : event.caller,
        numberInfo: this.cacheService.getNumberInfo(event.caller == event.lineNumber ? event.called : event.caller) ?? undefined,
        line: { number: line.number, name: line.name, provider: line.provider },
        inputVolume: 0,
        outputVolume: 0
      };

      call.recentId = this.recentsService.add(call);

      this._calls.update(calls => ([...calls, call!]));

      if (!this._activeCallId())
        await this.setActiveCall(call.id);

      if (call.type == CallType.Outgoing)
        await this.tauriService.focus();
    }

    if (!call)
      return;

    switch (event.type) {

      case CallEventType.Hold:
        this.updateCall(call.id, { held: true });
        break;

      case CallEventType.UnHold:
        this.updateCall(call.id, { held: false });
        break;

      case CallEventType.Calling:

        this.setShowCalls(true);

        await this.setActiveCall(call.id);

        break;

      case CallEventType.Ringing:

        this.onCallIncoming.emit(call);

        break;

      case CallEventType.Talking:

        this.updateCall(call.id, { held: false });

        await this.setCallStatus(call.id, CallStatus.Established);

        break;

      case CallEventType.Disconnect:
        await this.setCallStatus(call.id, CallStatus.Terminated);
        break;
    }
  }

  setupLinphoneEventListeners() {

    this.linphoneService.onRegistrationStateChanged(event => {

      const line = this.lines().find(line => line.id === event.idkey);

      if (!line)
        return;

      this.updateLine(line.id, { status: this.linphoneRegistrationStateToLineStatus(event.state) });

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onCallStateChanged(async event => {

      await this.linphoneCallToCall(event);

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onCallIdUpdated(async event => {

      let previousCall = this.calls().find(call => call.callId === event.previousCallId);

      if (!previousCall)
        return;

      let currentCall = this.calls().find(call => call.callId === event.currentCallId);

      if (!currentCall) {
        this.updateCall(previousCall.id, { callId: event.currentCallId });
      } else {

        if (this._activeCallId() == previousCall.id)
          await this.setActiveCall(currentCall.id);

        this._calls.update(calls => calls.filter(call => call.id != previousCall.id));
      }

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onLogMessage(async event => {

      const lines = event.message.split('\n');

      if (lines.length > 1 && lines[1].includes('SIP/2.0')) {

        const firstLine = lines.shift();

        const message = lines.join('\n');

        const rawMessage: RawSipMessage = {
          id: nanoid(),
          message,
          direction: firstLine?.includes('sent')
              ? SipMessageDirection.Outgoing : SipMessageDirection.Incoming,
          time: new Date().getTime()
        };

        let sipMessage: SipMessage | undefined;

        try {

          sipMessage = this.parseRawSipMessage(rawMessage);

        } catch (error) {
          console.error(error)
          console.error(`cannot parse sip message\n${message}\m`);
        }

        this.debugService.addSipMessage(rawMessage, sipMessage);

      } else {
        this.debugService.addSipProviderLog({ ...event, id: nanoid(), time: new Date().getTime() });
      }

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onNotifyEvent(async event => {

      try {

        const number = event.uri.match(/sip:(.+?)@/)?.[1];

        if (number && event.event == 'dialog' && event.contentType == 'application/dialog-info+xml' && event.body) {

          const message = xml2js(event.body, { compact: true });

          switch ((message as any)['dialog-info']['dialog']['state']['_text']) {

            case 'trying':
            case 'proceeding':
            case 'early':
              this.updateBlfsStatus(number, BlfStatus.Ringing);
              break;

            case 'confirmed':
              this.updateBlfsStatus(number, BlfStatus.Busy);
              break;

            case 'terminated':
              this.updateBlfsStatus(number, undefined);
              break;
          }
        }

      } catch (error) {
        console.error(error)
        console.error(`${event.uri} | ${event.event} | cannot handle notify event\n`);
      }

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onSubscriptionStateChanged(async event => {

      this._sipSubscriptions.update(subscriptions => subscriptions.map(subscription =>
        subscription.uri == event.uri && subscription.event == event.event
          ? { ...subscription, status: this.linphoneSubscriptionStateToSubscriptionStatus(event.state) }
          : subscription));

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));
  }

  cleanup() {

    for (const unlistenFn of this.unlistenFns) {

      try {
        unlistenFn();
      } catch (error) {}
    }

    this.unlistenFns = [];
  }

  private linphoneRegistrationStateToLineStatus(state: LinphoneRegistrationState): PhoneLineStatus {

    switch (state) {

      case LinphoneRegistrationState.Progress:
        return PhoneLineStatus.Registering;

      case LinphoneRegistrationState.Ok:
        return PhoneLineStatus.Registered;
    }

    return PhoneLineStatus.NotRegistered;
  }

  private linphoneCallStateToCallStatus(state: LinphoneCallState): CallStatus {

    switch (state) {

      case LinphoneCallState.OutgoingProgress:
      case LinphoneCallState.IncomingReceived:
        return CallStatus.Initial;

      case LinphoneCallState.End:
      case LinphoneCallState.Error:
      case LinphoneCallState.Released:
        return CallStatus.Terminated;
    }

    return CallStatus.Established;
  }

  private readonly linphoneSubscriptionStateToSubscriptionStatus: (state: LinphoneSubscriptionState) => SipSubscriptionStatus =
    state => state == LinphoneSubscriptionState.Terminated
    || state == LinphoneSubscriptionState.Error || state == LinphoneSubscriptionState.None
      ? SipSubscriptionStatus.Terminated : SipSubscriptionStatus.Subscribed;

  private async registerVisPhone(phoneId: number) {

    const phone = (await firstValueFrom(this.phoneApiService.getPhone(phoneId))).element;

    if (!phone || phone.linePhones.length == 0)
      return;

    const location = (await firstValueFrom(this.locationApiService.getLocation(phone.locationId))).element;

    if (!location)
      return;

    const tenant = this.authService.tenant();

    if (!tenant)
      return;

    const pbx = phone.onSecondaryPBX && !!tenant?.secondaryPBX ? tenant?.secondaryPBX : tenant?.pbx;

    const proxies = pbx?.nodes?.filter(node => node.type == PbxNodeType.Proxy && node.enabled) ?? [];

    let server = proxies[Math.floor(Math.random() * proxies.length)].name;

    if (this.settingsService.overrideSipServer()) {

      const overrideSipServerValue = this.settingsService.overrideSipServerValue();

      if (overrideSipServerValue?.trim())
        server = overrideSipServerValue;
    }

    for (const linePhone of phone.linePhones) {

      const lineUri = this.getSipLineUri(tenant, phone, linePhone);

      try {

        const existingLine = this.getLine(lineUri);

        const line: PhoneLine = {
          id: lineUri,
          provider: PhoneLineProvider.Linphone,
          status: existingLine ? existingLine.status : PhoneLineStatus.Registering,
          number: linePhone.lineNumber.toString(),
          lineName: linePhone.lineName,
          phoneModel: 'VIS X',
          name: linePhone.lineName,
          position: linePhone.position,
          initials: initials(linePhone.lineName),
          visLineId: linePhone.lineId,
          visPhoneId: linePhone.phoneId,
          blfs: await this.getPhoneBlfs(phone).catch(() => [])
        };

        if (existingLine) {
          this.updateLine(line.id, line);
        } else {
          this._lines.update(lines => [...lines, line]);
        }

        let transport = LinphoneTransportType.Udp;

        let port = location.sipUdpPort ?? 5060;

        switch (phone.protocol) {

          case 'tcp':
            transport = LinphoneTransportType.Tcp;
            port = location.sipTcpPort ?? 5060;
            break;

          case 'tls':
            transport = LinphoneTransportType.Tls;
            port = location.sipTlsPort ?? 5061;
            break;
        }

        line.status = this.linphoneRegistrationStateToLineStatus(
          await this.linphoneService.register(
            line.id,
            environment.domain,
            `${tenant.tenantCode}-${phone.id}-${linePhone.lineNumber}`,
            linePhone.cleanSipPassword,
            server,
            300,
            transport,
            port
          )
        );

        try {
          await this.updateSubscription(lineUri, 'call-info');
        } catch (error) {
          console.error(error)
          console.error(`cannot update sca subscription for line ${lineUri}\n`);
        }

      } catch (error) {
        console.error(error)
        console.error(`cannot register sip line ${lineUri}\n`);
      }
    }

    for (const line of this._lines()) {

      if (line.provider != PhoneLineProvider.Linphone
          || phone.linePhones.find(linePhone => this.getSipLineUri(tenant, phone, linePhone) == line.id))
        continue;

      try {

        await this.linphoneService.unregister(line.id);

        this._lines.update(lines => lines.filter(_line => _line.id != line.id));

      } catch (error) {
        console.error(error);
        console.error(`cannot unregister line ${line.id}\n`);
      }
    }

    try {
      await firstValueFrom(this.phoneApiService.updatePhone(phone.id, { ...phone, deviceName: await this.getDeviceName() }));
    } catch (error) {
      console.error(error)
      console.error(`cannot set deviceName on phone ${phone.id}\n`);
    }
  }

  private async initializeCallControl() {

    const phones: Phone[] = [];

    const phonesIds = (this.authService.user()?.phones ?? [])
      .filter(phone => [PhoneModelType.Sip, PhoneModelType.CiscoPhone].includes(phone.phoneModel.modelTypeId))
      .map(phone => phone.id);

    for (const phoneId of phonesIds) {

      try {

        const phone = (await firstValueFrom(this.phoneApiService.getPhone(phoneId))).element

        if (phone?.phoneControlEnabled)
          phones.push(phone)

      } catch (error) {
        console.error(error)
        console.error(`cannot retrieve phone ${phoneId}\n`);
      }
    }

    for (const phone of phones) {

      for (const linePhone of phone.linePhones) {

        try {

          const line: PhoneLine = {
            id: `call_control_${phone.id}_${linePhone.lineId}`,
            provider: PhoneLineProvider.CallControl,
            status: PhoneLineStatus.Registered,
            number: linePhone.lineNumber.toString(),
            lineName: linePhone.lineName,
            phoneModel: phone.phoneModel.label,
            name: `${linePhone.lineName} (${phone.phoneModel.label})`,
            position: linePhone.position,
            initials: initials(linePhone.lineName),
            visLineId: linePhone.lineId,
            visPhoneId: phone.id,
            visPhoneMacAddress: phone.macAddress,
            blfs: await this.getPhoneBlfs(phone).catch(() => [])
          }

          if (this.getLine(line.id)) {
            this.updateLine(line.id, line);
          } else {
            this._lines.update(lines => [...lines, line]);
          }

        } catch (error) {
          console.error(error)
          console.error(`cannot add line ${linePhone.lineNumber} from phone ${phone.macAddress}\n`);
        }
      }

      for (const line of this._lines()) {

        if (line.provider != PhoneLineProvider.CallControl || line.visPhoneMacAddress != phone.macAddress
          || phone.linePhones.find(linePhone => `call_control_${linePhone.phoneId}_${linePhone.lineId}` == line.id))
          continue;

        try {

          this._lines.update(lines => lines.filter(_line => _line.id != line.id));

        } catch (error) {
          console.error(error)
          console.error(`${line.id} | cannot remove line\n`);
        }
      }
    }

    await this.callMonitoringHub.updateDevices(phones.map(phone => phone.macAddress));
  }

  private readonly getSipLineUri: (tenant: Tenant, phone: Phone, linePhone: LinePhone) => string =
    (tenant, phone, linePhone) =>
      `sip:${tenant.tenantCode}-${phone.id}-${linePhone.lineNumber}@${environment.domain}`;

  private getNumberToCall(number: string): string {

    if (number.length > (this.authService.tenant()?.lineDigits ?? 2) && !number.startsWith('*')) {

      if (this.settingsService.anonymousCalls()) {
        number = `${encodeURIComponent('*67#')}${number}`;
      } else if (!number.startsWith('+')) {
        number = `0${number}`;
      }
    }

    return number;
  };

  private readonly getLine: (id: string) => (PhoneLine | undefined) =
      id => this._lines().find(line => line.id == id);

  private updateLine(id: string, patch: Partial<PhoneLine>) {

    this._lines.update(lines => lines.map(line => {

      if (line.id == id)
        return { ...line, ...patch }

      return line;
    }));
  };

  private readonly getCall: (id: string) => (Call | undefined) =
      id => this._calls().find(call => call.id == id);

  private updateCall(id: string, patch: Partial<Call>) {

    let call: Call | undefined;

    this._calls.update(calls => calls.map(_call => {

      if (_call.id == id) {
        call = { ..._call, ...patch }
        return call;
      }

      return _call;
    }));

    if (call?.recentId)
      this.recentsService.updateRecent(call.recentId, { outcome: call.outcome });
  };

  private async setCallStatus(id: string, status: CallStatus) {

    const call = this.getCall(id);

    if (!call)
      return;

    const previousStatus = call.status;

    this.updateCall(call.id, { status: status });

    if (status != CallStatus.Initial) {

      if (!this.tauriService.isMobile) {

        const incomingCallWindow = await this.tauriService.getWindowByLabel(`call_incoming_${call.id}`);

        if (incomingCallWindow)
          await incomingCallWindow.close();
      }
    }

    if (status == CallStatus.Established) {

      this.updateCall(call.id, {startTime: DateTime.now().toSeconds()});

    } else if (status == CallStatus.Terminated) {

      this.onCallTerminated.emit(call);

      setTimeout(() => {

        const _call = this.getCall(id);

        if (_call && !_call.outcome && previousStatus == CallStatus.Initial)
          this.updateCall(id, {outcome: call.type == CallType.Incoming ? CallOutcome.Missed : CallOutcome.NotAnswered});
      });

      if (call.recentId && call.startTime)
        this.recentsService.updateRecent(call.recentId,
          {duration: Math.round(DateTime.now().toSeconds() - call.startTime)});

      if (call.type == CallType.Incoming && previousStatus == CallStatus.Initial && call.outcome != CallOutcome.Rejected)
        await this.lostCallsService.add(call);

      if (call.id == this._activeCallId())
        await this.unsetActiveCall();

      this._calls.update(calls => calls.filter(_call => _call.id != call.id));

      if (this._calls().length == 0)
        this.setShowCalls(false);
    }
  }

  private readonly updateBlfsUserInfo: (users: User[]) => void = users => this._lines.update(lines => lines.map(line => ({
    ...line,
    blfs: line.blfs?.map(blf => {

      const user = users.find(user => user.mainLineNumber == blf.number);

      blf.username = user?.username;
      blf.imageUrl = user?.imageUrl;

      return blf;
    })
  })));

  private readonly updateBlfsPresenceInfo: (presenceInfoList: PresenceInfo[]) => void =
    presenceInfoList => this._lines.update(lines => lines.map(line => ({
      ...line,
      blfs: line.blfs?.map(blf => {

        if (!blf.username) {
          blf.presenceStatus = undefined;
        } else {

          const presenceInfo = presenceInfoList
            .find(presenceInfo => presenceInfo.username == blf.username);

          blf.presenceStatus = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : undefined;
        }

        return blf;
      })
    })));

  private updateBlfsStatus(number: string, status?: BlfStatus) {

    this._lines.update(lines => lines.map(line => ({
      ...line,
      blfs: line.blfs?.map(blf => {

        if (blf.number == number)
          blf.status = status;

        return blf;
      })
    })));

    const user = this.cacheService.users().find(user => user.mainLineNumber == number);

    if (!user)
      return;

    const presenceInfo = this.presenceService.presenceInfo().find(presenceInfo => presenceInfo.username == user.username);

    if (presenceInfo)
      this.presenceService.updatePresenceInfo({ ...presenceInfo, blfStatus: status });
  }

  private async getPhoneBlfs(phone: Phone): Promise<PhoneBlf[]> {

    const visLines = await firstValueFrom(this.lineApiService.getLines());

    const visDepartments = await firstValueFrom(this.departmentApiService.getDepartments());

    const users = this.cacheService.users();

    const presenceInfoList = this.presenceService.presenceInfo();

    let blfs: PhoneBlf[] = phone.blFs.map(visBlf => {

      const labelWithoutNumber = visBlf.label.replace(/^\d{2,4}\s?-\s?/g, '');

      const blf: PhoneBlf = {
        number: visBlf.outgoingNumber ? visBlf.outgoingNumber : visBlf.lineId
          ? visLines!.find(line => line.id == visBlf.lineId)?.number.toString() : visBlf.departmentId
            ? visDepartments!.find(department => department.id == visBlf.departmentId)?.answeringNumber?.toString() : undefined,
        label: visBlf.label,
        position: visBlf.position,
        initials: initials(labelWithoutNumber),
        color: color(labelWithoutNumber)
      };

      const user = users.find(user => user.mainLineNumber == blf.number);

      blf.username = user?.username;
      blf.imageUrl = user?.imageUrl;

      if (!blf.username) {
        blf.presenceStatus = undefined;
      } else {

        const presenceInfo = presenceInfoList
          .find(presenceInfo => presenceInfo.username == blf.username);

        blf.presenceStatus = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : undefined;
      }

      return blf;
    });

    for (let i = 1; i < blfs.length; i++)
      if (!blfs.find(blf => blf.position == i))
        blfs.splice(i, 0, { label: '', position: i, initials: '', color: '' });

    return blfs.sort((a, b) => a.position > b.position ? 1 : -1);
  }

  private async linphoneCallToCall(linphoneCall: LinphoneCall) {

    const line = this.lines().find(line => line.id === linphoneCall.idkey);

    if (!line)
      return;

    let call = this.calls().find(call => call.lineId == line.id && call.callId === linphoneCall.callId);

    const status = this.linphoneCallStateToCallStatus(linphoneCall.state);

    const held = linphoneCall.state == LinphoneCallState.Paused;

    if (call) {

      this.updateCall(call.id, { held });

      await this.setCallStatus(call.id, status);

      return;
    }

    if ([CallStatus.Terminated, CallStatus.Terminating].includes(status))
      return;

    let number = linphoneCall.remoteAddress.match(/sip:(.+?)@/)?.[1];

    const tenant = this.authService.tenant();

    if (number && tenant && !number.startsWith('+') && number.length > tenant.lineDigits)
      number = number.substring(1, number.length);

    let numberInfo = number ? this.cacheService.getNumberInfo(number) ?? undefined : undefined;

    if (!numberInfo) {

      const remoteAddressNameMatch = linphoneCall.remoteAddress.match(/"(.+?)".+?sip/);

      if (remoteAddressNameMatch)
        numberInfo = { name: remoteAddressNameMatch[1] };
    }

    call = {
      id: nanoid(),
      lineId: line.id,
      callId: linphoneCall.callId,
      status,
      held,
      type: linphoneCall.direction == LinphoneCallDirection.Outgoing ? CallType.Outgoing : CallType.Incoming,
      number: number ?? 'anonymous',
      numberInfo,
      line: { number: line.number, name: line.name, provider: line.provider },
      video: linphoneCall.videoEnabled,
      inputVolume: linphoneCall.microphoneGain,
      outputVolume: linphoneCall.speakerGain,
    };

    call.recentId = this.recentsService.add(call);

    this._calls.update(calls => ([...calls, call!]));

    if (!this._activeCallId())
      await this.setActiveCall(call.id);

    if (call.type == CallType.Outgoing) {
      this.setShowCalls(true);
    } else if (call.status == CallStatus.Initial) {
      this.onCallIncoming.emit(call);
    }
  }

  private parseRawSipMessage(raw: RawSipMessage): SipMessage {

    const firstLine = raw.message.split('/n')[0];

    const method = firstLine.match(/^(INVITE|ACK|BYE|CANCEL|REGISTER|OPTIONS|PRACK|SUBSCRIBE|NOTIFY|PUBLISH|INFO|REFER|MESSAGE|UPDATE)/)?.[1];

    const status = firstLine.match(/SIP\/2\.0\s(\d+)\s(.+)/);

    const statusCode = status?.[1];

    const reason = status?.[2];

    const from = raw.message.match(/From:\s(.+)/)?.[1];

    const fromUser = from ? from.match(/sip:(.+?)>?($|;)/)?.[1] : null;

    const to = raw.message.match(/To:\s(.+)/)?.[1];

    const toUser = to ? to.match(/sip:(.+?)>?($|;)/)?.[1] : null;

    const callId = raw.message.match(/Call-ID:\s(.+)/)?.[1];

    const cseq = raw.message.match(/CSeq:\s(\d+)/)?.[1];

    return {
      ...raw,
      type: method ? SipMessageType.Request : SipMessageType.Response,
      method: method ?? '',
      statusCode: statusCode ? +statusCode : undefined,
      reason: reason,
      from: from ?? '',
      fromUser: fromUser ?? '',
      to: to ?? '',
      toUser: toUser ?? '',
      callId: callId ?? '',
      cseq: cseq ? +cseq : 0
    }
  }

  private readonly getDeviceName: () => Promise<string> = async () =>
      await this.tauriService.getHostname() ?? await this.storageService.getClientId();

  private async updateBlfSubscriptions() {

    for (const number of [...new Set(this._lines().flatMap(line => line.blfs)
      .filter(blf => blf.number
        && (blf.number.length == this.authService.tenant()?.lineDigits || blf.number.startsWith('**')))
      .map(blf => blf.number) as string[])]) {

      try {
        await this.updateSubscription(`sip:${number}@${environment.domain}`, 'dialog');
      } catch (error) {
        console.error(error)
        console.error(`cannot update blf subscription\n`);
      }
    }
  }

  private async updateSubscription(uri: string, event: string, expires: number = 600) {

    const subscription = this._sipSubscriptions()
      .find(subscription => subscription.uri == uri && subscription.event == event);

    if (subscription)
      return;

    const state = await this.linphoneService.subscribe(uri, event, expires);

    this._sipSubscriptions.update(subscriptions => [
      ...subscriptions,
      { id: nanoid(), uri, event, status: this.linphoneSubscriptionStateToSubscriptionStatus(state) }
    ]);
  }
}
