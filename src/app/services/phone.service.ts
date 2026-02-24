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
import {CallDirection} from "../models/call-direction";
import {nanoid} from "nanoid";
import {SettingsService} from "./settings.service";
import {DateTime} from "luxon";
import {LostCallsService} from "./lost-calls.service";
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
  LinphoneConference,
  LinphoneConferenceState,
  LinphoneRegistrationState,
  LinphoneSubscriptionState,
  LinphoneTransportType
} from "tauri-plugin-linphone";
import {emit, UnlistenFn} from "@tauri-apps/api/event";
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
import {Conference} from "../models/conference";
import {getCurrentWindow} from "@tauri-apps/api/window";
import {isMobile} from "../common/tauri-utils";
import {hostname} from "@tauri-apps/plugin-os";
import {SipNativeService} from "./sip-native.service";
import {invoke} from "@tauri-apps/api/core";
import {Location} from "../models/location";
import {NumberInfo} from "../models/number-info";

// Declare JavaScript bridge for secure storage (Android Keychain / iOS Keychain)
declare global {
  interface Window {
    SecureStorage?: {
      saveTokens(jwtToken: string, refreshToken: string): boolean;
      saveCredentials(userId: number, username: string, phonesJson: string, theme?: string, language?: string): boolean;
      getCredentials(): string;
      hasCredentials(): boolean;
      clearCredentials(): boolean;
      getTheme(): string;  // Get saved theme preference ("light" or "dark")
      getLanguage(): string;  // Get saved language preference ("it" or "en")
      saveLanguage(language: string): boolean;  // Save language only (for settings change)
      // LINPHONE_SETTINGS: Save/get Linphone SDK configuration
      saveLinphoneSettings(settingsJson: string): boolean;
      getLinphoneSettings(): string;
      // CALL_HISTORY_SYNC: Native call history for sync with WebView
      addCallToHistory(callJson: string): boolean;
      updateCallInHistory(callId: string, updateJson: string): boolean;
      getCallHistory(): string;  // Returns JSON array of calls
      clearCallHistory(): boolean;
      hasCallHistory(): boolean;
      // ATOMIC_SYNC_FIX: Get and clear in one atomic operation (prevents race conditions)
      getAndClearCallHistory(): string;
      // SEARCH_SETTINGS: Search preferences for contact search
      saveSearchSettings(
        searchContacts: boolean, searchUsers: boolean, searchDevice: boolean,
        searchLines: boolean, searchDepartments: boolean, searchSpeedDials: boolean
      ): boolean;
      getSearchSettings(): string;  // Returns JSON with search preferences
    };
  }
}

@Injectable({
  providedIn: 'root'
})
export class PhoneService {

  private keepUnregistered: boolean = false;

  private readonly _registering: WritableSignal<boolean> = signal<boolean>(false);

  private readonly _newRegistration: WritableSignal<boolean> = signal<boolean>(true);

  private readonly _lines: WritableSignal<PhoneLine[]> = signal<PhoneLine[]>([]);

  private readonly _activeLineId: WritableSignal<string | null> = signal<string | null>(null);

  private readonly _calls: WritableSignal<Call[]> = signal<Call[]>([]);

  private readonly _activeCallId: WritableSignal<string | null> = signal<string | null>(null);

  private readonly _showCalls: WritableSignal<boolean> = signal<boolean>(false);

  private readonly _hideCallBar: WritableSignal<boolean> = signal<boolean>(false);

  private readonly _autoAcceptPickupCalls: WritableSignal<boolean> = signal<boolean>(false);

  private readonly _sipSubscriptions: WritableSignal<SipSubscription[]> = signal<SipSubscription[]>([]);

  private readonly _conference: WritableSignal<Conference | null> = signal<Conference | null>(null);

  private readonly _blfs: WritableSignal<PhoneBlf[]> = signal<[]>([]);

  // TEL_INTENT: Pending phone number from tel: intent waiting for SIP registration
  private _pendingTelIntent: string | null = null;

  readonly activeLine: Signal<PhoneLine | undefined> = computed<PhoneLine | undefined>(() => {

    const activeLineId = this._activeLineId();

    return activeLineId ? this.getLine(activeLineId) : undefined;
  });

  readonly activeCall: Signal<Call | undefined> = computed<Call | undefined>(() => {

    const activeCallId = this._activeCallId();

    return activeCallId ? this.getCall(activeCallId) : undefined;
  });

  readonly conferenceAvailableCalls: Signal<Call[]> = computed<Call[]>(() =>
    this._calls().filter(call => this.getLine(call.lineId)?.provider == PhoneLineProvider.Linphone
      && !call.inConference && call.status == CallStatus.Established));

  readonly callsInConference: Signal<Call[]> = computed<Call[]>(() =>
    this._calls().filter(call => call.inConference));

  readonly callsNotInConference: Signal<Call[]> = computed<Call[]>(() =>
    this._calls().filter(call => !call.inConference));

  readonly onCallTerminated: EventEmitter<Call> = new EventEmitter<Call>();

  private visPhoneWarningModalShown: boolean = false;

  private visPhoneSelectModalShown: boolean = false;

  private readonly unlistenFns: UnlistenFn[] = [];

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
              private readonly linphoneService: LinphoneService,
              private readonly locationApiService: LocationApiService,
              private readonly modalService: ModalService,
              private readonly sipNativeService: SipNativeService) {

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

    if (!isMobile)
      effect(() => emit<Call | null>('active_call', this.activeCall()));

    effect(() => {

      const callsInConference = this.callsInConference();

      this._conference.update(conference => conference ? {
        ...conference,
        startTime: Math.min(...callsInConference
          .filter(call => call.startTime)
          .map(call => call.startTime!))
      } : null);
    });

    effect(() => {

      const conference = this.conference();

      if (!conference)
        untracked(() => this._calls.update(calls => calls.map(call => ({ ...call, inConference: false }))));
    });

    // CALL_HISTORY_SYNC: Sync native call history when WebView becomes visible (Android only)
    // This handles calls made/received by Linphone SDK while WebView was in background
    // Added by Claude Code on 2025-11-28
    if (isMobile && window.SecureStorage) {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          console.log('[PhoneService] WebView visible, syncing native call history...');
          this.syncNativeCallHistory();

          // VISIBILITY_STATE_FIX: Request registration states when app returns to foreground
          // This ensures line status is updated even if events were missed while in background
          // Added by Claude Code on 2025-12-01
          if (this._lines().length > 0) {
            console.log('[PhoneService] Requesting registration states after visibility change...');
            this.sipNativeService.requestRegistrationStates().catch((err: any) => {
              console.error('[PhoneService] Failed to request registration states:', err);
            });
          }
        }
      });

      // CALL_HISTORY_NOTIFY: Listen for native event when call history is updated
      // This allows real-time sync even when WebView is already open
      // Added by Claude Code on 2025-11-29
      // MISSED_CALLS_FIX: Only sync if app is in foreground, otherwise the missed calls
      // notification would be dismissed immediately when the call ends
      // Modified by Claude Code on 2025-12-04
      window.addEventListener('callHistoryUpdated', () => {
        if (document.visibilityState !== 'visible') {
          console.log('[PhoneService] Native call history updated, but app in background - skipping sync');
          return;
        }
        console.log('[PhoneService] Native call history updated, syncing...');
        this.syncNativeCallHistory();
      });

      // REGISTRATION_STATE_NOTIFY: Listen for native registration state changes
      // This updates the line status in real-time based on Linphone SDK state
      // Added by Claude Code on 2025-11-30
      window.addEventListener('sipRegistrationState', ((event: CustomEvent) => {
        console.log('[PhoneService] Native registration state event:', event.detail);
        this.handleNativeRegistrationState(event.detail);
      }) as EventListener);

      // TEL_INTENT: Listen for tel: URI intents from Android
      // When user clicks a phone number in another app and selects VIS X
      window.addEventListener('telIntent', ((event: CustomEvent) => {
        const phoneNumber = event.detail?.phoneNumber;
        if (phoneNumber) {
          console.log('[PhoneService] Received tel: intent with number:', phoneNumber);
          this.handleTelIntent(phoneNumber);
        }
      }) as EventListener);

      // APP_ACTIONS: Listen for Google Assistant "Call [contact] with VIS X" commands
      window.addEventListener('assistantCall', ((event: CustomEvent) => {
        const contactName = event.detail?.contactName;
        if (contactName) {
          console.log('[PhoneService] Received assistant call for contact:', contactName);
          this.handleAssistantCall(contactName);
        }
      }) as EventListener);

      // TEL_INTENT: Signal that PhoneService is ready to receive tel intents
      // Native code will check for this before dispatching the event
      (window as any).__phoneServiceReady = true;
      console.log('[PhoneService] Ready flag set - window.__phoneServiceReady = true');

      // Also sync on initial load in case there are pending calls
      setTimeout(() => this.syncNativeCallHistory(), 1000);

      // AUTO_REGISTER_TIMER: Check line status every 5 seconds
      // If any line is not registered and we're in foreground, trigger registration
      // This is a safety net in case registration events are missed
      // Added by Claude Code on 2025-12-01
      setInterval(() => {
        // Only check if document is visible (app in foreground)
        if (document.visibilityState !== 'visible') {
          return;
        }

        // Check if we have lines and any are not registered
        const lines = this._lines();
        if (lines.length === 0) {
          return;
        }

        const hasUnregisteredLine = lines.some(line =>
          line.status !== PhoneLineStatus.Registered && line.status !== PhoneLineStatus.Registering
        );

        if (hasUnregisteredLine) {
          console.log('[PhoneService] AUTO_REGISTER_TIMER: Found unregistered lines, requesting registration...');
          this.sipNativeService.requestRegistrationStates().catch((err: any) => {
            console.error('[PhoneService] AUTO_REGISTER_TIMER: Failed to request registration:', err);
          });
        }
      }, 5000); // Every 5 seconds
    }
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

  get conference(): Signal<Conference | null> {
    return this._conference.asReadonly();
  }

  get blfs(): Signal<PhoneBlf[]> {
    return this._blfs.asReadonly();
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

        let deviceName = isMobile ? await invoke<string>('plugin:sip|get_device_name').catch(() => undefined) : await this.getDeviceName();

        if (isMobile) {

          const phones = (this.authService.user()?.phones ?? [])
            .filter(phone => !phone.deleted && phone.phoneModel.name == "VISx" && phone.deviceName == deviceName);

          try {

            await this.registerVisPhone(phones[0].id);

            phonesIds.push(phones[0].id);

          } catch (error) {
            console.error(error)
            console.error(`${phones[0].id} | cannot register vis phone\n`);
          }

        } else {

          await this.authService.reloadUser();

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
        }

      } catch (error) {
        console.error(error)
        console.error('cannot retrieve user phones\n');
      }

      if (isMobile) {
        await this.saveCredentialsToSecureStorage();
        await this.registerWithLinphone();
      } else {

        try {
          await this.initializeCallControl();
        } catch (error) {
          console.error(error)
          console.error('cannot initialize call control\n');
        }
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

      if (!isMobile) {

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

        try {

          const conference = await this.linphoneService.getConference();

          if (conference) {
            this.linphoneConferenceToConference(conference);
          } else {
            this._conference.set(null);
          }

        } catch (error) {
          console.error(error);
          console.error(`cannot retrieve linphone conference\n`);
        }
      }

      await this.updateBlfSubscriptions();

      // REQUEST_STATE_FIX: On mobile, request current registration states from :call process
      // This is needed because sipRegistrationState events may have been sent before lines existed
      // Added by Claude Code on 2025-12-01
      if (isMobile && this._lines().length > 0) {
        console.log('[PhoneService] Requesting registration states from native...');
        await this.sipNativeService.requestRegistrationStates();
      }

    } finally {
      this._registering.set(false);
      this._newRegistration.set(false);
    }
  }

  async unregister(keepUnregistered: boolean = false) {

    // ANDROID/iOS NATIVE SIP: On mobile, use Linphone SDK instead of sip.js
    // Save credentials to secure storage, then unregister with Linphone SDK
    if (isMobile) {
      await this.saveCredentialsToSecureStorage();
      await this.unregisterWithLinphone();
      return; // Don't proceed with sip.js unregistration
    }

    this.keepUnregistered = keepUnregistered;

    this._newRegistration.set(true);

    for (const call of this._calls()) {

      try {

        if (call.status == CallStatus.Established) {
          await this.drop(call);
        } else if (call.status == CallStatus.Initial && call.direction == CallDirection.Incoming) {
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

  async call(number: string, numberInfo?: NumberInfo, provider?: PhoneLineProvider) {

    let line = this.activeLine();

    // ANDROID/iOS NATIVE SIP: On mobile, use Linphone SDK for calls
    // This opens the native CallActivity with full call UI
    // Added by Claude Code on 2025-11-27
    if (isMobile && line) {
      // Extract username from line ID (format: "sip:tenant-phoneId-lineNumber@domain")
      const lineUsername = line.id.replace('sip:', '').split('@')[0];
      const displayName = numberInfo?.name ?? number;
      // On mobile, pass raw number - native code handles prefix logic using lineDigits from SecureStorage
      const numberToCall = number;

      console.log(`[PhoneService] 📱 Mobile call via Linphone: ${numberToCall} using line ${lineUsername}`);

      // CROSS_PROCESS_FIX: Check registration status from local UI state instead of
      // calling checkAndRegisterLine (which doesn't work cross-process).
      // The UI state is updated via broadcasts from the :call process.
      // Modified by Claude Code on 2025-12-01
      const lineStatus = line.status;
      console.log(`[PhoneService] 📝 Line status from UI: ${lineStatus}`);

      if (lineStatus !== PhoneLineStatus.Registered) {
        // Line not registered - try requesting registration from :call process
        console.log(`[PhoneService] ⚠️ Line not registered in UI, requesting registration...`);
        try {
          await this.sipNativeService.requestRegistrationStates();
          // Wait a moment for registration to complete
          await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (err) {
          console.error(`[PhoneService] ❌ Failed to request registration: ${err}`);
        }

        // Re-check status after waiting
        const updatedLine = this._lines().find(l => l.id === line!.id);
        if (!updatedLine || updatedLine.status !== PhoneLineStatus.Registered) {
          console.error(`[PhoneService] ❌ Line still not registered after retry`);
          return;
        }
      }

      const success = await this.sipNativeService.makeCall(numberToCall, lineUsername, displayName);

      if (success) {
        console.log('[PhoneService] ✅ Native call started successfully');
        // On mobile, CallActivity handles everything - no need to track call here
        return;
      } else {
        console.error('[PhoneService] ❌ Native call failed');
        return;
      }
    }

    if (provider && line?.provider != provider)
      line = this._lines().find(line_ => line_.provider == provider);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:

        if (this._conference()?.inConference)
          await this.leaveConference();

        await this.linphoneService.call(line.id, `sip:${this.getNumberToCall(number)}@${environment.domain}`);

        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.call(line.visPhoneId,
              line.number, this.getNumberToCall(number)));

        break;
    }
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

    await this.setActiveCall(call);
  }

  async reject(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:

        await this.linphoneService.decline(call.callId);

        this.updateCall(call.id, { outcome: CallOutcome.Rejected });

        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.drop(line.visPhoneId, line.number, call.callId));

        this.updateCall(call.id, { outcome: CallOutcome.Rejected });

        await this.setCallStatus(call.id, CallStatus.Terminated);

        break;
    }
  }

  async cancel(call: Call) {

    const line = this.getLine(call.lineId);

    switch (line?.provider) {

      case PhoneLineProvider.Linphone:

        await this.linphoneService.terminate(call.callId);

        this.updateCall(call.id, { outcome: CallOutcome.Canceled });

        break;

      case PhoneLineProvider.CallControl:

        if (line.visPhoneId)
          await firstValueFrom(this.callControlApiService.drop(line.visPhoneId, line.number, call.callId));

        this.updateCall(call.id, { outcome: CallOutcome.Canceled });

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

  async toggleConferenceMicrophoneMuted() {

    const conference = this._conference();

    if (!conference)
      return;

    await this.linphoneService.setConferenceMicrophoneMuted(!conference.microphoneMuted);

    this._conference.update(conference => conference
      ? { ...conference, microphoneMuted: !conference.microphoneMuted } : null);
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

  async setActiveCall(call: Call) {

    if (call.inConference)
      return;

    await this.leaveConference();

    if (call.id != this._activeCallId())
      for (const otherCall of this.callsNotInConference().filter(_call =>
        _call.lineId == call.lineId && _call.id != call.id)) {

        try {
          await this.toggleHold(otherCall, true);
        } catch (error) {
          console.error(error)
          console.error(`cannot hold call ${otherCall.id}\n`);
        }
      }

    this._activeCallId.set(call.id);
  }

  async unsetActiveCall() {

    const activeCall = this.activeCall();

    const otherCalls = this.callsNotInConference().filter(call => call.id != activeCall?.id);

    this._activeCallId.set(null);

    if (otherCalls.length > 0)
      await this.setActiveCall(otherCalls[0]);
  }

  setShowCalls(showCalls: boolean) {

    this._showCalls.set(showCalls);

    if (showCalls)
      this._hideCallBar.set(false);
  }

  readonly setAutoAcceptPickupCalls: (autoAcceptPickupCalls: boolean) => void =
    autoAcceptPickupCalls => this._autoAcceptPickupCalls.set(autoAcceptPickupCalls);

  async startConference(callIds: string[]) {

    const calls = this._calls().filter(call => callIds.includes(call.id));

    if (calls.length == 0)
      return;

    const line = this.getLine(calls[0].lineId);

    if (line?.provider != PhoneLineProvider.Linphone)
      return;

    for (const call of calls)
      if (call.video)
        await this.toggleVideo(call);

    await this.linphoneService.startConference(calls.map(call => call.callId));

    await this.enterConference();
  }

  readonly terminateConference: () => Promise<void> = () => this.linphoneService.terminateConference();

  async addParticipant(call: Call) {
    await this.linphoneService.addParticipant(call.callId);
    await this.enterConference();
  };

  async removeParticipant(call: Call) {
    await this.linphoneService.removeParticipant(call.callId);
    await this.drop(call);
  };

  async enterConference() {

    const conference = this._conference();

    if (!conference || conference.inConference)
      return;

    await this.linphoneService.enterConference();

    this._conference.update(conference => conference ? { ...conference, inConference: true } : null);
  };

  async leaveConference() {

    if (!this._conference()?.inConference)
      return;

    await this.linphoneService.leaveConference();

    this._conference.update(conference => conference ? { ...conference, inConference: false } : null);
  }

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

    let call = this._calls().find(call => call.lineId == line.id && call.callId == event.callId);

    if (!call && event.type != CallEventType.Disconnect) {

      call = {
        id: nanoid(),
        lineId: line.id,
        callId: event.callId,
        status: event.type == CallEventType.Ringing ? CallStatus.Initial : CallStatus.Established,
        direction: event.caller == event.lineNumber ? CallDirection.Outgoing : CallDirection.Incoming,
        number: event.caller == event.lineNumber ? event.called : event.caller,
        numberInfo: this.cacheService.getNumberInfo(event.caller == event.lineNumber ? event.called : event.caller) ?? undefined,
        line: { number: line.number, name: line.name, provider: line.provider, deviceName: line.deviceName },
        inputVolume: 0,
        outputVolume: 0,
        inConference: false,
      };

      call.recentId = this.recentsService.add(call);

      this._calls.update(calls => ([...calls, call!]));

      if (!this._activeCallId())
        await this.setActiveCall(call);

      if (call.direction == CallDirection.Outgoing)
        await getCurrentWindow().setFocus();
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

        await this.setActiveCall(call);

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

    this.linphoneService.onCallStateChanged(async event => await this.linphoneCallToCall(event))
      .then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onCallIdUpdated(async event => {

      const previousCall = this._calls().find(call => call.callId == event.previousCallId);

      if (!previousCall)
        return;

      const currentCall = this._calls().find(call => call.callId == event.currentCallId);

      if (!currentCall) {
        this.updateCall(previousCall.id, { callId: event.currentCallId });
      } else {

        if (this._activeCallId() == previousCall.id)
          await this.setActiveCall(currentCall);

        this._calls.update(calls => calls.filter(call => call.id != previousCall.id));

        this.recentsService.remove(previousCall);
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

    this.linphoneService.onConferenceParticipantAdded(async participant => {

      const call = this.getParticipantCall(participant.address);

      if (call)
        this.updateCall(call.id, { inConference: true });

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onConferenceParticipantRemoved(async participant => {

      const call = this.getParticipantCall(participant.address);

      if (call)
        this.updateCall(call.id, { inConference: false });

    }).then(unlistenFn => this.unlistenFns.push(unlistenFn));

    this.linphoneService.onConferenceStateChanged(async conference =>
      this.linphoneConferenceToConference(conference)
    ).then(unlistenFn => this.unlistenFns.push(unlistenFn));
  }

  cleanup() {

    for (const unlistenFn of this.unlistenFns) {

      try {
        unlistenFn();
      } catch (error) {}
    }
  }

  private getParticipantCall(address: string): Call | undefined {

    let number = address.match(/sip:(.+?)@/)?.[1];

    return this._calls().find(call => call.line.provider == PhoneLineProvider.Linphone
      && (call.number == number || `0${call.number}` == number));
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

      case LinphoneCallState.IncomingReceived:
      case LinphoneCallState.OutgoingInit:
      case LinphoneCallState.OutgoingProgress:
      case LinphoneCallState.OutgoingRinging:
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

    let location: Location | undefined;

    try {
      location = (await firstValueFrom(this.locationApiService.getLocation(phone.locationId))).element;
    } catch (error) {}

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

    this._blfs.set(await this.getPhoneBlfs(phone));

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
          deviceName: 'VIS X'
        };

        if (existingLine) {
          this.updateLine(line.id, line);
        } else {
          this._lines.update(lines => [...lines, line]);
        }

        // ANDROID/iOS NATIVE SIP: Use Linphone SDK for registration
        // Modified by Claude Code on 2025-11-17
        // Updated 2025-11-18: Use getSipLineUser to get the full username
        if (isMobile) {

          try {
            // Get full SIP username (e.g., "110000-4801-12")
            const username = this.getSipLineUser(tenant, phone, linePhone);

            console.log('[PhoneService] Checking/registering line natively:', username);
            const status = await this.sipNativeService.checkAndRegisterLine(username);
            console.log('[PhoneService] Native registration status:', status, 'for line:', username);

            // Update GUI based on native registration result
            if (status === 'registered') {
              this.updateLine(line.id, { status: PhoneLineStatus.Registered });
            } else if (status === 'not_registered') {
              this.updateLine(line.id, { status: PhoneLineStatus.NotRegistered });
            } else if (status === 'registering') {
              this.updateLine(line.id, { status: PhoneLineStatus.Registering });
            }

          } catch (error) {
            console.error('[PhoneService] Failed to check/register line natively:', lineUri, error);
            this.updateLine(line.id, { status: PhoneLineStatus.NotRegistered });
          }

        } else {

          let transport = LinphoneTransportType.Udp;

          let port = location?.sipUdpPort ?? 5060;

          switch (phone.protocol) {

            case 'tcp':
              transport = LinphoneTransportType.Tcp;
              port = location?.sipTcpPort ?? 5060;
              break;

            case 'tls':
              transport = LinphoneTransportType.Tls;
              port = location?.sipTlsPort ?? 5061;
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
        }

      } catch (error) {
        console.error(error)
        console.error(`cannot register sip line ${lineUri}\n`);
      }
    }

    const deviceName = isMobile ? await invoke<string>('plugin:sip|get_device_name').catch(() => undefined) : await this.getDeviceName();

    if (phone.deviceName != deviceName) {

      try {
        await firstValueFrom(this.phoneApiService.updatePhone(phone.id, { ...phone, deviceName }));
      } catch (error) {
        console.error(error)
        console.error(`cannot set deviceName on phone ${phone.id}\n`);
      }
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

        if (phone?.phoneControlEnabled || phone?.jTapiEnabled)
          phones.push(phone)

      } catch (error) {
        console.error(error)
        console.error(`cannot retrieve phone ${phoneId}\n`);
      }
    }

    for (const phone of phones) {

      for (const linePhone of phone.linePhones) {

        const lineUri = `call_control_${phone.id}_${linePhone.lineId}`;

        try {

          const line: PhoneLine = {
            id: lineUri,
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
            deviceName: phone.phoneModel.label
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
      this.recentsService.update(call.recentId, { outcome: call.outcome });
  };

  private async setCallStatus(id: string, status: CallStatus) {

    const call = this.getCall(id);

    if (!call)
      return;

    const previousStatus = call.status;

    this.updateCall(call.id, { status: status });

    if (status == CallStatus.Established) {

      this.updateCall(call.id, { startTime: DateTime.now().toSeconds() });

    } else if (status == CallStatus.Terminated) {

      this.onCallTerminated.emit(call);

      setTimeout(() => {

        const _call = this.getCall(id);

        if (_call && !_call.outcome && previousStatus == CallStatus.Initial)
          this.updateCall(id, {outcome: call.direction == CallDirection.Incoming ? CallOutcome.Missed : CallOutcome.NotAnswered});
      });

      if (call.recentId && call.startTime)
        this.recentsService.update(call.recentId,
          {duration: Math.round(DateTime.now().toSeconds() - call.startTime)});

      if (call.direction == CallDirection.Incoming && previousStatus == CallStatus.Initial && call.outcome != CallOutcome.Rejected)
        await this.lostCallsService.add(call);

      if (call.id == this._activeCallId())
        await this.unsetActiveCall();

      this._calls.update(calls => calls.filter(_call => _call.id != call.id));

      if (this._calls().length == 0)
        this.setShowCalls(false);
    }
  }

  private readonly updateBlfsUserInfo: (users: User[]) => void =
    users => this._blfs.update(blfs => blfs.map(blf => {

      const user = users.find(user => user.mainLineNumber == blf.number);

      blf.username = user?.username;
      blf.imageUrl = user?.imageUrl;

      return blf;
    }));

  private readonly updateBlfsPresenceInfo: (presenceInfoList: PresenceInfo[]) => void =
    presenceInfoList => this._blfs.update(blfs => blfs.map(blf => {

      if (!blf.username) {
        blf.presenceStatus = undefined;
      } else {

        const presenceInfo = presenceInfoList
          .find(presenceInfo => presenceInfo.username == blf.username);

        blf.presenceStatus = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : undefined;
      }

      return blf;
    }));

  private updateBlfsStatus(number: string, status?: BlfStatus) {

    this._blfs.update(blfs => blfs.map(blf => {

      if (blf.number == number)
        blf.status = status;

      return blf;
    }));

    const user = this.cacheService.users().find(user => user.mainLineNumber == number);

    if (!user)
      return;

    const presenceInfo = this.presenceService.presenceInfo().find(presenceInfo => presenceInfo.username == user.username);

    if (presenceInfo)
      this.presenceService.updatePresenceInfo({ ...presenceInfo, blfStatus: status });
  }

  private async getPhoneBlfs(phone: Phone): Promise<PhoneBlf[]> {

    const previousBlfs = this._blfs();

    let blfs: PhoneBlf[] = [];

    try {

      const visLines = await firstValueFrom(this.lineApiService.getLines());

      const visDepartments = await firstValueFrom(this.departmentApiService.getDepartments());

      const users = this.cacheService.users();

      const presenceInfoList = this.presenceService.presenceInfo();

      for (const visBlf of phone.blFs) {

        try {

          const labelWithoutNumber = visBlf.label.replace(/^\d{2,4}\s?-\s?/g, '');

          const number = visBlf.outgoingNumber ? visBlf.outgoingNumber : visBlf.lineId
            ? visLines!.find(line => line.id == visBlf.lineId)?.number.toString() : visBlf.departmentId
              ? visDepartments!.find(department => department.id == visBlf.departmentId)?.answeringNumber?.toString() : undefined;

          if (!number)
            continue;

          const blf: PhoneBlf = {
            number: visBlf.outgoingNumber ? visBlf.outgoingNumber : visBlf.lineId
              ? visLines!.find(line => line.id == visBlf.lineId)?.number.toString() : visBlf.departmentId
                ? visDepartments!.find(department => department.id == visBlf.departmentId)?.answeringNumber?.toString() : undefined,
            label: visBlf.label,
            position: visBlf.position,
            initials: initials(labelWithoutNumber),
            color: color(labelWithoutNumber)
          };

          blf.status = previousBlfs?.find(previousBlf => previousBlf.number == blf.number)?.status;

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

          blfs.push(blf);

        } catch (error) {
          console.error(error)
          console.error(`cannot process blf ${visBlf.id} from phone ${phone.id}\n`);
        }
      }

      for (let i = 1; i < blfs.length; i++)
        if (!blfs.find(blf => blf.position == i))
          blfs.splice(i, 0, { label: '', position: i, initials: '', color: '' });

      blfs = blfs.sort((a, b) => a.position > b.position ? 1 : -1);

    } catch (error) {
      console.error(error)
      console.error(`cannot load blfs for phone ${phone.id}\n`);
    }

    return blfs;
  }

  private async linphoneCallToCall(linphoneCall: LinphoneCall) {

    const line = this.lines().find(line => line.id === linphoneCall.idkey);

    if (!line)
      return;

    let call = this._calls().find(call => call.lineId == line.id && call.callId === linphoneCall.callId);

    const status = this.linphoneCallStateToCallStatus(linphoneCall.state);

    const held = linphoneCall.state == LinphoneCallState.Paused;

    const address = linphoneCall.assertedIdentity ?? linphoneCall.remoteParty ?? linphoneCall.remoteAddress;

    let number = address.match(/sip:(.+?)@/)?.[1];

    const tenant = this.authService.tenant();

    if (number && tenant && !number.startsWith('+') && number.length > tenant.lineDigits)
      number = number.substring(1, number.length);

    let numberInfo = number ? this.cacheService.getNumberInfo(number) ?? undefined : undefined;

    if (!numberInfo) {

      const remoteAddressNameMatch = linphoneCall.remoteAddress.match(/"(.+?)".+?sip/);

      if (remoteAddressNameMatch)
        numberInfo = { name: remoteAddressNameMatch[1] };
    }

    if (call) {

      this.updateCall(call.id, {
        held,
        number,
        numberInfo,
        video: linphoneCall.videoEnabled,
        inputVolume: linphoneCall.microphoneGain,
        outputVolume: linphoneCall.speakerGain,
        inConference: linphoneCall.inConference
      });

      await this.setCallStatus(call.id, status);

      if (call?.recentId)
        this.recentsService.update(call.recentId, { number, numberInfo });

      return;
    }

    if ([CallStatus.Terminated, CallStatus.Terminating].includes(status))
      return;

    call = {
      id: nanoid(),
      lineId: line.id,
      callId: linphoneCall.callId,
      status,
      held,
      direction: linphoneCall.direction == LinphoneCallDirection.Outgoing ? CallDirection.Outgoing : CallDirection.Incoming,
      number: number ?? 'anonymous',
      numberInfo,
      line: { number: line.number, name: line.name, provider: line.provider, deviceName: line.deviceName },
      video: linphoneCall.videoEnabled,
      inputVolume: linphoneCall.microphoneGain,
      outputVolume: linphoneCall.speakerGain,
      inConference: linphoneCall.inConference,
      startTime: DateTime.now().toSeconds(),
    };

    call.recentId = this.recentsService.add(call);

    this._calls.update(calls => ([...calls, call]));

    if (!this._activeCallId() || this.activeCall()?.held || this.activeCall()?.inConference)
      await this.setActiveCall(call);

    if (call.direction == CallDirection.Outgoing)
      this.setShowCalls(true);
  }

  private linphoneConferenceToConference(linphoneConference: LinphoneConference) {

    let conference: Conference | null = null

    if (linphoneConference.state == LinphoneConferenceState.Created)
      conference = {
        microphoneMuted: linphoneConference.microphoneMuted,
        inConference: linphoneConference.inConference,
      };

    this._conference.set(conference);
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
      await hostname() ?? await this.storageService.getClientId();

  private async updateBlfSubscriptions() {

    for (const number of this._blfs()
      .filter(blf => blf.number
        && (blf.number.length == this.authService.tenant()?.lineDigits || blf.number.startsWith('**')))
      .map(blf => blf.number) as string[]) {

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

  // ANDROID_VIS_APP: Utility to sanitize URL (remove protocol and port)
  // Used by saveCredentialsToSecureStorage
  private sanitizeUrl(input: string): string {
    if (!input) {
      return '';
    }

    let result = input.trim();

    // Rimuovi protocollo (xxx://)
    result = result.replace(/^[a-zA-Z]+:\/\//, '');

    // Rimuovi porta (:numero)
    result = result.replace(/:\d+$/, '');

    return result;
  }

  // ANDROID_VIS_APP / iOS: Save credentials to secure storage
  // Called before unregister when app goes to background or screen locks
  public async saveCredentialsToSecureStorage(): Promise<void> {
    try {
      const user = this.authService.user();
      const tenant = this.authService.tenant();

      if (!user || !tenant) {
        console.warn('[PhoneService] Cannot save credentials: user or tenant not loaded');
        return;
      }

      // Get JWT tokens
      const jwtToken = this.authService.token();
      const refreshToken = this.authService.getRefreshToken();

      if (!jwtToken || !refreshToken) {
        console.warn('[PhoneService] Cannot save credentials: tokens not available');
        return;
      }

      const currentDeviceName = await invoke<string>('plugin:sip|get_device_name').catch(() => undefined);

      const phoneIds = (this.authService.user()?.phones ?? [])
        .filter(phone => !phone.deleted && phone.phoneModel.name == "VISx"
          && phone.deviceName == currentDeviceName)
        .map(phone => phone.id);


      console.log('[PhoneService] Saving credentials to secure storage:', {
        userId: user.id,
        username: user.username,
        phonesCount: phoneIds.length,
        hasJWT: !!jwtToken,
        hasRefresh: !!refreshToken
      });

      // IMPORTANTE: Dobbiamo caricare i phones completi dal backend
      // perché user.phones non contiene i linePhones popolati
      const phonesToSave: Phone[] = [];
      for (const phoneId of phoneIds) {
        try {
          const phoneResponse = await firstValueFrom(this.phoneApiService.getPhone(phoneId));
          if (phoneResponse?.element) {
            phonesToSave.push(phoneResponse.element);
            console.log('[PhoneService] Loaded phone from backend:', {
              phoneId: phoneResponse.element.id,
              linePhonesCount: phoneResponse.element.linePhones?.length || 0
            });
          }
        } catch (error) {
          console.error('[PhoneService] Failed to load phone:', phoneId, error);
        }
      }

      // ANDROID: Get current theme and language preferences to save with credentials
      // Modified by Claude Code on 2025-11-22 to save theme
      // Modified by Claude Code on 2025-12-01 to save language
      const isDarkMode = this.settingsService.darkMode();
      const theme = isDarkMode ? 'dark' : 'light';
      const language = this.settingsService.language();
      console.log('[PhoneService] Current theme:', theme, 'language:', language);

      // Save to secure storage via JavaScript bridge
      if (window.SecureStorage) {
        // Save tokens
        const tokensSuccess = window.SecureStorage.saveTokens(jwtToken, refreshToken);
        console.log('[PhoneService] Tokens saved:', tokensSuccess);

        // Save credentials - create simplified array for Rust plugin
        if (phonesToSave.length > 0) {
          // Build simplified credentials array matching Rust StoredPhone structure
          const simplifiedPhones: any[] = [];

          // ANDROID/iOS NATIVE SIP: Push token managed natively by FCMService.kt
          // No need to pass it from frontend - native code handles token updates

          for (const phone of phonesToSave) {
            if (!phone.linePhones || phone.linePhones.length === 0) {
              console.warn('[PhoneService] Phone has no linePhones:', phone.id);
              continue;
            }

            // Get SIP server URL
            // NOTA: Per ora usa TCP/UDP invece di WebSocket (wss://)
            const pbx = phone.onSecondaryPBX && !!tenant?.secondaryPBX ? tenant?.secondaryPBX : tenant?.pbx;
            const proxies = pbx?.nodes?.filter(node => node.type == 1 && node.enabled) ?? []; // PbxNodeType.Proxy = 1

            let sipServer = `${proxies[Math.floor(Math.random() * proxies.length)].name}`;

            // OVERRIDE_SIP_SERVER: Use overrideSipServer if set, cleaning URL
            // Modified by Claude Code on 2025-11-17
            const overrideSipServer = this.settingsService.overrideSipServerValue();
            if (this.settingsService.overrideSipServer() && overrideSipServer) {
              try {
                sipServer = overrideSipServer; // Remove port if present
                console.log('[PhoneService] Using override SIP server:', sipServer, '(from:', overrideSipServer, ')');
              } catch (error) {
                console.error('[PhoneService] Failed to parse override SIP server:', overrideSipServer, error);
              }
            }
            sipServer = this.sanitizeUrl(sipServer);

            for (const linePhone of phone.linePhones) {
              const sipUri = this.getSipLineUri(tenant, phone, linePhone);
              // Extract username from "sip:username@domain"
              const username = sipUri.replace('sip:', '').split('@')[0];

              // RECORDING_MODE: Map recordingMode value to string
              // null/undefined -> "disabled", 0 -> "auto", 1 -> "on_demand"
              // Added by Claude Code on 2025-11-28
              console.log('[RECORDING_MODE DEBUG] linePhone.recordingMode =', linePhone.recordingMode, 'type:', typeof linePhone.recordingMode);
              let recordingModeStr = "disabled";
              if (linePhone.recordingMode === 0) {
                recordingModeStr = "auto";
              } else if (linePhone.recordingMode === 1) {
                recordingModeStr = "on_demand";
              }
              console.log('[RECORDING_MODE DEBUG] recordingModeStr =', recordingModeStr);

              const credential: any = {
                id: phone.id,
                username: username,
                password: linePhone.cleanSipPassword,
                sipServer: sipServer,
                sipPort: "6061",
                //sipPort: "443",
                domain: environment.domain,
                proto: "sip:" , //o wss
                //proto: "wss://" , //o wss
                transport: "tls", //tcp o udp o tls
                //transport: "" //o udp o tls
                // JWT_TOKENS: Include JWT tokens in credentials
                // Modified by Claude Code on 2025-11-17
                jwtToken: jwtToken,
                refreshToken: refreshToken,
                // LINEDIGITS: Include tenant lineDigits for internal call detection
                // Added by Claude Code on 2025-11-27
                lineDigits: tenant?.lineDigits ?? 2,
                // RECORDING_MODE: Recording mode for this line
                // Added by Claude Code on 2025-11-28
                recordingMode: recordingModeStr,
                // CALL_HISTORY_SYNC: Line number and name for call history display
                // Added by Claude Code on 2025-11-28
                lineNumber: String(linePhone.lineNumber),  // e.g. "12"
                lineName: linePhone.lineName || `Linea ${linePhone.lineNumber}`,  // e.g. "Linea 12"
                // REGISTER_EXPIRES: SIP registration expire time in seconds
                // Added by Claude Code on 2025-11-28
                registerExpires: 60
              };

              // ANDROID/iOS NATIVE SIP: Push token not needed in credentials
              // FCMService.kt sends token directly to server via LinphoneManager

              simplifiedPhones.push(credential);
            }
          }

          console.log('[PhoneService] Simplified credentials to save:', JSON.stringify(simplifiedPhones, null, 2));

          // ANDROID: Save credentials with theme and language preferences
          // Modified by Claude Code on 2025-11-22 to save theme
          // Modified by Claude Code on 2025-12-01 to save language
          const credsSuccess = window.SecureStorage.saveCredentials(
            user.id,
            user.username,
            JSON.stringify(simplifiedPhones),
            theme,    // Pass theme preference
            language  // Pass language preference
          );
          console.log('[PhoneService] Credentials saved:', credsSuccess, `(${simplifiedPhones.length} lines), theme: ${theme}, language: ${language}`);

          // LINPHONE_SETTINGS: Save Linphone SDK configuration
          // Uses default settings for now, can be customized via settings UI later
          const linphoneSettings = this.getLinphoneSettings();
          const settingsSuccess = window.SecureStorage.saveLinphoneSettings(JSON.stringify(linphoneSettings));
          console.log('[PhoneService] LinphoneSettings saved:', settingsSuccess);
        } else {
          // No phones to save - overwrite with empty array to clear old lines
          console.warn('[PhoneService] No phones to save, clearing stored lines');
          const credsSuccess = window.SecureStorage.saveCredentials(
            user.id,
            user.username,
            JSON.stringify([]),  // Empty array to clear lines
            theme,
            language
          );
          console.log('[PhoneService] Credentials cleared (empty lines):', credsSuccess);
        }
      } else {
        // iOS: TODO - implement Keychain
        console.warn('[PhoneService] Secure storage not available (AndroidSecureStorage not found)');
      }
    } catch (error) {
      console.error('[PhoneService] Failed to save credentials to secure storage:', error);
    }
  }

  /**
   * LINPHONE_SETTINGS: Get current Linphone SDK settings
   *
   * Returns default settings for now. In the future, this will read from
   * a settings service where the user can customize codec priorities,
   * network settings, security options, etc.
   *
   * @returns LinphoneSettings object with all Linphone SDK configuration
   */
  public getLinphoneSettings(): LinphoneSettings {
    // TODO: In the future, merge user preferences from SettingsService
    // For now, return default settings optimized for our infrastructure
    return DEFAULT_LINPHONE_SETTINGS;
  }

  /**
   * ANDROID/iOS NATIVE SIP: Register SIP lines using Linphone SDK
   *
   * Simply calls Tauri command which will autonomously:
   * 1. Read credentials from SecureStorage (Android) or Keychain (iOS)
   * 2. Initialize Linphone SDK if needed
   * 3. Register all lines with Linphone SDK
   *
   * This works even when WebView is closed/destroyed (e.g., after push notification)
   * because it's 100% native code (Rust + Kotlin + Linphone SDK)
   */
  private async registerWithLinphone(): Promise<void> {
    try {
      console.log('[PhoneService] Calling Tauri to register with Linphone SDK from SecureStorage');

      // Call Tauri plugin - it does everything autonomously in native code
      // No parameters needed - native code reads from SecureStorage/Keychain
      await this.sipNativeService.registerFromStorage();

      console.log('[PhoneService] ✅ Tauri registration command sent');

    } catch (error) {
      console.error('[PhoneService] Failed to trigger Linphone SDK registration:', error);
    }
  }

  /**
   * ANDROID/iOS NATIVE SIP: Unregister SIP lines using Linphone SDK
   *
   * Calls Tauri command to unregister all lines
   */
  private async unregisterWithLinphone(): Promise<void> {
    try {
      console.log('[PhoneService] Calling Tauri to unregister Linphone SDK');

      await this.sipNativeService.unregisterAll();

      console.log('[PhoneService] ✅ Tauri unregistration command sent');

    } catch (error) {
      console.error('[PhoneService] Failed to unregister with Linphone SDK:', error);
    }
  }

  // ========================================================================
  // CALL_HISTORY_SYNC: Sync native Linphone call history with WebView recents
  // Added by Claude Code on 2025-11-28
  //
  // When Android Linphone SDK handles calls (incoming push, background calls),
  // it saves them to SecureStorage. When WebView becomes visible, we read
  // those calls and add them to RecentsService, then clear the native storage.
  // ========================================================================

  /**
   * Sync native call history from SecureStorage to RecentsService
   * Called when WebView becomes visible (visibilitychange event)
   *
   * ATOMIC_SYNC_FIX: Uses getAndClearCallHistory() to atomically get and clear
   * in one operation, preventing race conditions where a new call ends between
   * get and clear operations.
   * Modified by Claude Code on 2025-12-02
   */
  private syncNativeCallHistory(): void {
    try {
      if (!window.SecureStorage) {
        return;
      }

      // Check if there are any calls to sync
      if (!window.SecureStorage.hasCallHistory()) {
        console.log('[PhoneService] No native calls to sync');
        return;
      }

      // ATOMIC_SYNC_FIX: Get and clear in one atomic operation
      // This prevents race conditions where a new call ends between get and clear
      // Modified by Claude Code on 2025-12-02
      const callHistoryJson = window.SecureStorage.getAndClearCallHistory();
      if (!callHistoryJson || callHistoryJson === '[]') {
        console.log('[PhoneService] Empty native call history');
        return;
      }

      const nativeCalls = JSON.parse(callHistoryJson) as NativeCallRecord[];
      console.log(`[PhoneService] Syncing ${nativeCalls.length} native call(s) to recents`);

      // Track successful syncs for logging
      let syncedCount = 0;
      let skippedCount = 0;

      // Add each call to RecentsService in order (oldest first)
      for (const nativeCall of nativeCalls) {
        const result = this.addNativeCallToRecents(nativeCall);
        if (result === 'added') {
          syncedCount++;
        } else if (result === 'skipped') {
          skippedCount++;
        }
      }

      console.log(`[PhoneService] ✅ Native call history synced: ${syncedCount} added, ${skippedCount} skipped (duplicates)`);

    } catch (error) {
      console.error('[PhoneService] Failed to sync native call history:', error);
    }
  }

  /**
   * Convert a native call record to a Call object and add to RecentsService
   *
   * DUPLICATE_CHECK_FIX: Fixed duplicate detection to use correct field comparison
   * Modified by Claude Code on 2025-12-02
   *
   * @returns 'added' if call was added, 'skipped' if duplicate, 'error' if failed
   */
  private addNativeCallToRecents(nativeCall: NativeCallRecord): 'added' | 'skipped' | 'error' {
    try {
      // DUPLICATE_CHECK_FIX: Check if this call already exists in recents
      // - Check by SIP callId (nativeCall.callId matches recent.callId)
      // - Also check by number+time as fallback
      // Fixed by Claude Code on 2025-12-02
      const existingRecents = this.recentsService.recents();
      const alreadyExists = existingRecents.some(r =>
        r.callId === nativeCall.callId || // Check by SIP Call-ID
        (r.number === nativeCall.number && r.time === nativeCall.time) // Or by number+time
      );

      if (alreadyExists) {
        console.log(`[PhoneService] Skipping duplicate call: ${nativeCall.number} (${nativeCall.type})`);
        return 'skipped';
      }

      // LINE_MATCHING_FIX: Find the line by exact number match only
      // Removed imprecise lineName.includes() check
      // Fixed by Claude Code on 2025-12-02
      const line = this._lines().find(l => l.number === nativeCall.lineNumber);

      // Create a minimal Call object compatible with RecentsService.add()
      const call: Call = {
        id: nativeCall.id,
        callId: nativeCall.callId,
        lineId: line?.id || nativeCall.lineNumber,
        number: nativeCall.number,
        startTime: nativeCall.time,
        direction: nativeCall.type === 'incoming' ? CallDirection.Incoming : CallDirection.Outgoing,
        status: CallStatus.Terminated,
        line: {
          number: nativeCall.lineNumber,
          name: line?.name || nativeCall.lineName,
          provider: PhoneLineProvider.Linphone,
          deviceName: line?.deviceName ?? ''
        },
        numberInfo: nativeCall.displayName ? {
          name: nativeCall.displayName,
        } : undefined,
        outcome: this.mapNativeOutcome(nativeCall.outcome),
        inputVolume: 0,
        outputVolume: 0,
        inConference: false,
      };

      // Add to recents (RecentsService.add returns the recentId)
      const recentId = this.recentsService.add(call);

      // Update duration if available
      if (nativeCall.duration && nativeCall.duration > 0) {
        this.recentsService.update(recentId, { duration: nativeCall.duration });
      }

      console.log(`[PhoneService] Added native call to recents: ${nativeCall.number} (${nativeCall.type})`);
      return 'added';

    } catch (error) {
      console.error('[PhoneService] Failed to add native call to recents:', error, nativeCall);
      return 'error';
    }
  }

  /**
   * Map native outcome string to CallOutcome enum
   */
  private mapNativeOutcome(outcome?: string): CallOutcome | undefined {
    if (!outcome) return undefined;

    switch (outcome) {
      case 'rejected': return CallOutcome.Rejected;
      case 'busy': return CallOutcome.Busy;
      case 'missed': return CallOutcome.Missed;
      case 'not_answered': return CallOutcome.NotAnswered;
      case 'transferred': return CallOutcome.Transferred;
      default: return undefined;
    }
  }

  /**
   * REGISTRATION_STATE_NOTIFY: Handle native registration state from Linphone SDK
   * Updates the line status based on broadcast from LinphoneManager
   */
  private handleNativeRegistrationState(detail: { state: string; identity: string; message?: string }): void {
    const identity = detail.identity;

    // Find the matching line by ID (lineId is the full SIP URI)
    const line = this._lines().find(l => l.id === identity);

    if (!line) {
      console.log('[PhoneService] No line found for identity:', identity);
      return;
    }

    // Map Linphone RegistrationState to PhoneLineStatus
    let newStatus: PhoneLineStatus;
    switch (detail.state) {
      case 'Ok':
        newStatus = PhoneLineStatus.Registered;
        break;
      case 'Progress':
        newStatus = PhoneLineStatus.Registering;
        break;
      case 'Cleared':
      case 'Failed':
      default:
        newStatus = PhoneLineStatus.NotRegistered;
        break;
    }

    console.log(`[PhoneService] Updating line ${identity} status: ${detail.state} -> ${newStatus}`);
    this.updateLine(line.id, { status: newStatus });

    // TEL_INTENT: If a pending tel intent exists and line is now registered, make the call
    if (newStatus === PhoneLineStatus.Registered && this._pendingTelIntent) {
      const phoneNumber = this._pendingTelIntent;
      this._pendingTelIntent = null;
      console.log('[PhoneService] Line registered, executing pending tel intent call to:', phoneNumber);
      this.call(phoneNumber).then(() => {
        console.log('[PhoneService] Pending tel intent call initiated');
      }).catch(err => {
        console.error('[PhoneService] Pending tel intent call failed:', err);
      });
    }
  }

  /**
   * TEL_INTENT: Handle tel: URI intent from Android
   * Checks if a line is registered, if not waits for registration
   */
  private handleTelIntent(phoneNumber: string): void {
    // Check if we have at least one registered line
    const hasRegisteredLine = this._lines().some(
      line => line.status === PhoneLineStatus.Registered
    );

    if (hasRegisteredLine) {
      // Line is registered, make the call immediately
      console.log('[PhoneService] Line registered, making call to:', phoneNumber);
      this.call(phoneNumber).then(() => {
        console.log('[PhoneService] Tel intent call initiated');
      }).catch(err => {
        console.error('[PhoneService] Tel intent call failed:', err);
      });
    } else {
      // No registered line yet, save the number and wait for registration
      console.log('[PhoneService] No registered line, waiting for registration before calling:', phoneNumber);
      this._pendingTelIntent = phoneNumber;

      // Set a timeout to clear the pending intent if registration takes too long (30 seconds)
      setTimeout(() => {
        if (this._pendingTelIntent === phoneNumber) {
          console.warn('[PhoneService] Timeout waiting for SIP registration, clearing pending tel intent');
          this._pendingTelIntent = null;
        }
      }, 30000);
    }
  }

  /**
   * APP_ACTIONS: Handle Google Assistant "Call [contact] with VIS X" command
   * Searches for contact by name and calls if found
   */
  private handleAssistantCall(contactName: string): void {
    console.log('[PhoneService] Searching for contact:', contactName);

    // Search in __contactSearchItems which is populated by the app
    const contacts = (window as any).__contactSearchItems || [];
    const queryLower = contactName.toLowerCase();

    // Find matching contacts
    const matches = contacts.filter((c: any) => {
      const name = (c.name || '').toLowerCase();
      return name.includes(queryLower) || queryLower.includes(name);
    });

    console.log('[PhoneService] Found', matches.length, 'matching contacts for:', contactName);

    if (matches.length === 0) {
      console.warn('[PhoneService] No contacts found for:', contactName);
      // Could show a toast or notification here
      return;
    }

    // If we have exactly one match, or multiple matches with same number, call directly
    const firstMatch = matches[0];
    const allSameNumber = matches.every((m: any) => m.number === firstMatch.number);

    if (matches.length === 1 || allSameNumber) {
      const phoneNumber = firstMatch.number;
      console.log('[PhoneService] Single match found, calling:', firstMatch.name, '->', phoneNumber);
      this.handleTelIntent(phoneNumber);
    } else {
      // Multiple different matches - call the first one for now
      // In the future, could show a disambiguation dialog
      const phoneNumber = firstMatch.number;
      console.log('[PhoneService] Multiple matches found, calling first:', firstMatch.name, '->', phoneNumber);
      this.handleTelIntent(phoneNumber);
    }
  }

  private readonly getSipLineUser: (tenant: Tenant, phone: Phone, linePhone: LinePhone) => string =
    (tenant, phone, linePhone) =>
      `${tenant.tenantCode}-${phone.id}-${linePhone.lineNumber}`;
}

/**
 * CALL_HISTORY_SYNC: Interface for native call records from SecureStorage
 * Added by Claude Code on 2025-11-28
 */
interface NativeCallRecord {
  id: string;           // Unique ID
  callId: string;       // SIP Call-ID
  number: string;       // Remote party number
  time: number;         // Unix timestamp (seconds)
  type: 'incoming' | 'outgoing';
  lineName: string;     // Line display name
  lineNumber: string;   // Line extension number
  displayName?: string; // Caller/callee display name
  duration?: number;    // Call duration in seconds
  outcome?: string;     // Call outcome (rejected, busy, missed, not_answered)
}

/**
 * Linphone SDK Settings Interface
 *
 * Only settings that can be configured from Angular.
 * All other settings come from linphonerc_factory.
 */
export interface LinphoneSettings {
  network: {
    /** Enable IPv6 support. Default: true */
    ipv6Enabled: boolean;
  };
  audio: {
    /** Enable echo cancellation. Default: true */
    echoCancellation: boolean;
  };
  codecs: {
    /** Audio codecs in priority order */
    audio: AudioCodecConfig[];
    /** Video codecs in priority order */
    video: VideoCodecConfig[];
  };
}
export interface AudioCodecConfig {
  /** Codec name: 'opus', 'PCMU', 'PCMA', 'G729', 'speex', 'G722', 'iLBC' */
  mime: string;
  /** Sample rate in Hz */
  rate: number;
  /** Number of channels */
  channels: number;
  /** Enable this codec */
  enabled: boolean;
}
export interface VideoCodecConfig {
  /** Codec name: 'H264', 'H265', 'VP8', 'VP9', 'AV1' */
  mime: string;
  /** Enable this codec */
  enabled: boolean;
}

/**
 * Default Linphone SDK settings
 *
 * Only settings configurable from Angular.
 * All other settings come from linphonerc_factory.
 */
export const DEFAULT_LINPHONE_SETTINGS: LinphoneSettings = {

  network: {
    ipv6Enabled: true
  },

  audio: {
    echoCancellation: true
  },

  codecs: {
    // Default audio codecs in priority order: opus, g722, pcmu, pcma, g729
    // Disabled: speex, gsm, ilbc
    audio: [
      { mime: 'opus', rate: 48000, channels: 2, enabled: true },
      { mime: 'G722', rate: 8000, channels: 1, enabled: true },
      { mime: 'PCMU', rate: 8000, channels: 1, enabled: true },
      { mime: 'PCMA', rate: 8000, channels: 1, enabled: true },
      { mime: 'G729', rate: 8000, channels: 1, enabled: true },
      { mime: 'speex', rate: 16000, channels: 1, enabled: false },
      { mime: 'speex', rate: 8000, channels: 1, enabled: false },
      { mime: 'GSM', rate: 8000, channels: 1, enabled: false },
      { mime: 'iLBC', rate: 8000, channels: 1, enabled: false }
    ],
    video: [
      { mime: 'H264', enabled: true },
      { mime: 'H263', enabled: true },
      { mime: 'H265', enabled: false },
      { mime: 'VP8', enabled: true },
      { mime: 'VP9', enabled: false },
      { mime: 'AV1', enabled: false }
    ]
  }
};
