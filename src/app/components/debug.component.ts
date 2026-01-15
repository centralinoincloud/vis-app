import {
  AfterViewInit,
  Component,
  computed,
  effect,
  Injector,
  model,
  ModelSignal, signal,
  Signal,
  ViewChild, WritableSignal
} from '@angular/core';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faArrowDown,
  faArrowUp,
  faBarsStaggered,
  faBug,
  faCircleInfo,
  faEraser,
  faPhone, faSearch,
  faTimes, faUserNinja, faWaveSquare
} from "@fortawesome/free-solid-svg-icons";
import {SipCall} from "../models/sip-call";
import {SipMessage} from "../models/sip-message";
import {SipCallFlowModalComponent} from "./modals/sip-call-flow-modal.component";
import {ModalService} from "../services/modal.service";
import {DatePipe, JsonPipe} from "@angular/common";
import {RawSipMessage} from "../models/raw-sip-message";
import {SipMessageDirection} from "../models/sip-message-direction";
import {LogMessage} from "../models/log-message";
import {PhoneLine} from "../models/phone-line";
import {Settings} from "../models/settings";
import {SettingsService} from "../services/settings.service";
import {PhoneService} from "../services/phone.service";
import {CallPickupHub} from "../hubs/call-pickup-hub.service";
import {PresenceHub} from "../hubs/presence-hub";
import {ChatHub} from "../hubs/chat-hub";
import {CallMonitoringHub} from "../hubs/call-monitoring-hub";
import {HubConnectionState} from "@microsoft/signalr";
import {LayoutService} from "../services/layout.service";
import {TabSplitViewComponent} from "./ui/tab-split-view.component";
import {Tab} from "../models/tab";
import {DebugImpersonateComponent} from "./debug-impersonate.component";
import {UserRole} from "../models/user-role";
import {Log, Logger} from "../../logger";
import {stringify} from "flatted";
import {FormsModule} from "@angular/forms";
import {DebugService} from "../services/debug.service";
import {faBell} from "@fortawesome/free-regular-svg-icons";
import {SipSubscription} from "../models/sip-subscription";

@Component({
  selector: 'app-debug',
  standalone: true,
  imports: [
    FontAwesomeModule,
    TabSplitViewComponent,
    DebugImpersonateComponent,
    DatePipe,
    FormsModule,
    JsonPipe
  ],
  template: `
    <div class="d-flex flex-column h-100">
      <div class="d-flex border-bottom" data-tauri-drag-region>
        <div class="user-select-none p-3">
          <fa-icon [icon]="fasBug" class="me-3"/>
          <span class="fw-semibold">DEBUG</span>
        </div>
        <div class="flex-grow-1" data-tauri-drag-region></div>
        <div class="d-flex align-items-center">
          @if (tabSplitView.activeTab() && ['logs', 'sip_provider_logs', 'sip_messages_sent', 'sip_messages_received',
            'sip_calls'].includes(tabSplitView.activeTab()!.key)) {
            <div class="clickable text-center mw-6 p-3" (click)="clear();">
              <fa-icon [icon]="fasEraser"/>
            </div>
          }
          <div class="clickable text-center mw-6 p-3" (click)="close();">
            <fa-icon [icon]="fasTimes"/>
          </div>
        </div>
      </div>
      <div class="flex-grow-1 minh-0">
        <ui-tab-split-view #tabSplitView [tabs]="tabs">
          <ng-template #tabSplitViewTabHeaderEnd let-tab>
            @if (['logs', 'sip_provider_logs', 'sip_messages_sent', 'sip_messages_received', 'sip_calls'].includes(tab.key)) {
              <div class="pe-3">
                <div class="input-group">
                  <fa-icon [icon]="fasSearch" class="input-group-text"/>
                  <input [(ngModel)]="searchQuery" class="form-control" [placeholder]="'Search'"/>
                </div>
              </div>
            }
          </ng-template>
          <ng-template #tabSplitViewTabContent let-tab>
            @switch (tab.key) {
              @case ('logs') {
                @for (log of logs(); track index; let index = $index) {
                  <div class="px-3 py-1" [class.border-top]="index > 0"
                       [class.bg-warning-subtle]="log.level == 'warn'"
                       [class.bg-danger-subtle]="log.level == 'error'">
                    <div class="small">{{ log.time | date:'yyyy-MM-dd HH:mm:ss' }}
                      | {{ log.level.toUpperCase() }}
                    </div>
                    <div class="text-break" [innerText]="log.text"></div>
                  </div>
                }
              }
              @case ('status') {
                <div class="bg-info-subtle border-bottom fs-6 px-3 py-1">lines</div>
                <div class="d-flex flex-column border-bottom gap-1 px-3 py-2">
                  @for (line of lines(); track line.id) {
                    <div class="d-flex justify-content-between small gap-3 lh-3">
                      <div class="text-truncate">{{ line.id }}</div>
                      <code>{{ line.status }}</code>
                    </div>
                  }
                </div>
                <div class="bg-info-subtle border-bottom fs-6 px-3 py-1">hubs</div>
                <div class="d-flex flex-column border-bottom gap-1 px-3 py-2">
                  @for (hub of hubs(); track hub.name) {
                    <div class="d-flex justify-content-between small gap-3 lh-3">
                      <div class="text-truncate">{{ hub.name }}</div>
                      <code>{{ hub.state }}</code>
                    </div>
                  }
                </div>
                <div class="bg-info-subtle border-bottom fs-6 px-3 py-1">settings</div>
                <div class="d-flex flex-column border-bottom gap-1 px-3 py-2">
                  @for (item of object.entries(settings()); track item[0]) {
                    <div class="d-flex justify-content-between gap-3 small lh-3">
                      <div class="text-truncate w-50">{{ item[0] }}</div>
                      <code>
                        <pre class="m-0">{{ item[1] | json }}</pre>
                      </code>
                    </div>
                  }
                </div>
              }
              @case ('sip_provider_logs') {
                @for (message of sipProviderLogs(); track message.id; let index = $index) {
                  <div class="text-break px-3 py-1" [class.border-top]="index > 0"
                       [innerText]="message.message.trim()"></div>
                }
              }
              @case ('sip_messages_sent') {
                @for (message of outgoingSipMessages(); track message.rawMessage.id; let index = $index) {
                  <div class="text-break px-3 py-1" [class.border-top]="index > 0"
                       [innerText]="message.rawMessage.message.trim()"></div>
                }
              }
              @case ('sip_messages_received') {
                @for (message of incomingSipMessages(); track message.rawMessage.id; let index = $index) {
                  <div class="text-break px-3 py-1" [class.border-top]="index > 0"
                       [innerText]="message.rawMessage.message.trim()"></div>
                }
              }
              @case ('sip_calls') {
                @for (call of sipCalls(); track call.id) {
                  <div class="clickable border-bottom px-3 py-1" (click)="openCallFlowModal(call)">
                    <div>{{ call.id }}</div>
                    @if (call.messages.length > 0) {
                      <div class="small text-muted">
                        <span>{{ call.messages[0].method }}</span>
                        @if (call.messages[0].fromUser) {
                          <span> | {{ call.messages[0].fromUser }}</span>
                        }
                        @if (call.messages[0].toUser && call.messages[0].toUser != call.messages[0].fromUser) {
                          <span> -> {{ call.messages[0].toUser }}</span>
                        }
                      </div>
                    }
                  </div>
                }
              }
              @case ('sip_subscriptions') {
                @for (subscription of sipSubscriptions(); track subscription.id) {
                  <div class="border-bottom px-3 py-1">
                    <div>{{ subscription.uri }} - {{ subscription.event }}</div>
                    <div class="small text-muted">
                      <span>{{ subscription.status }}</span>
                    </div>
                  </div>
                }
              }
              @case ('impersonate') {
                <app-debug-impersonate/>
              }
            }
          </ng-template>
        </ui-tab-split-view>
      </div>
    </div>
  `
})
export class DebugComponent implements AfterViewInit {

  @ViewChild('tabSplitView') tabSplitViewComponent?: TabSplitViewComponent;

  private readonly _logs: WritableSignal<(Log & { text: string })[]> = signal<(Log & { text: string })[]>([]);

  protected readonly logs: Signal<(Log & { text: string })[]> = computed<(Log & { text: string })[]>(() => {

    let logs = this._logs();

    const searchQuery = this.searchQuery();

    if (searchQuery.trim())
      logs = logs.filter(log => log.text.toLowerCase().includes(searchQuery.toLowerCase()));

    return logs;
  });

  protected readonly sipProviderLogs: Signal<LogMessage[]> = computed<LogMessage[]>(() => {

    let sipProviderLogs = this.debugService.sipProviderLogs();

    const searchQuery = this.searchQuery();

    if (searchQuery.trim())
      sipProviderLogs = sipProviderLogs.filter(log => log.message.toLowerCase().includes(searchQuery.toLowerCase()));

    return sipProviderLogs.sort((a, b) => a.time > b.time ? 1 : -1);
  });

  protected readonly incomingSipMessages: Signal<{ rawMessage: RawSipMessage, message?: SipMessage }[]> =
    computed<{ rawMessage: RawSipMessage, message?: SipMessage }[]>(() => {

      let incomingSipMessages = this.debugService.rawSipMessages()
        .filter(message => message.rawMessage.direction == SipMessageDirection.Incoming)
        .sort((a, b) => a.rawMessage.time > b.rawMessage.time ? 1 : -1);

      const searchQuery = this.searchQuery();

      if (searchQuery.trim())
        incomingSipMessages = incomingSipMessages.filter(message => message.rawMessage.message.toLowerCase().includes(searchQuery.toLowerCase()));

      return incomingSipMessages;
    });

  protected readonly outgoingSipMessages: Signal<{ rawMessage: RawSipMessage, message?: SipMessage }[]> =
    computed<{ rawMessage: RawSipMessage, message?: SipMessage }[]>(() => {

      let outgoingSipMessages = this.debugService.rawSipMessages()
        .filter(message => message.rawMessage.direction == SipMessageDirection.Outgoing)
        .sort((a, b) => a.rawMessage.time > b.rawMessage.time ? 1 : -1);

      const searchQuery = this.searchQuery();

      if (searchQuery.trim())
        outgoingSipMessages = outgoingSipMessages.filter(message => message.rawMessage.message.toLowerCase().includes(searchQuery.toLowerCase()));

      return outgoingSipMessages;
    });

  protected readonly sipCalls: Signal<SipCall[]> = computed<SipCall[]>(() => {

    let sipCalls =  this.debugService.sipCalls().map(call => ({
      ...call,
      messages: call.messages.sort((a, b) => a.time > b.time ? 1 : -1)
    }));

    const searchQuery = this.searchQuery();

    if (searchQuery.trim())
      sipCalls = sipCalls.filter(sipCall => {

        if (sipCall.messages.length == 0)
          return false;

        return sipCall.messages[0].method.toLowerCase().includes(searchQuery.toLowerCase())
          || sipCall.messages[0].fromUser?.toLowerCase().includes(searchQuery.toLowerCase())
          || sipCall.messages[0].toUser?.toLowerCase().includes(searchQuery.toLowerCase());
      });

    return sipCalls;
  });

  protected readonly tabs: Tab[] = [
    { key: 'logs', label: 'Logs', icon: faBarsStaggered },
    { key: 'status', label: 'Status', icon: faCircleInfo },
    { key: 'sip_provider_logs', label: 'SIP provider logs', icon: faWaveSquare },
    { key: 'sip_messages_sent', label: 'SIP messages (sent)', icon: faArrowUp },
    { key: 'sip_messages_received', label: 'SIP messages (received)', icon: faArrowDown },
    { key: 'sip_calls', label: 'SIP calls', icon: faPhone },
    { key: 'sip_subscriptions', label: 'SIP subscriptions', icon: faBell },
    { key: 'impersonate', label: 'Impersonate', icon: faUserNinja, roles: [UserRole.Superadmin] }
  ];

  protected readonly lines: Signal<PhoneLine[]> = this.phoneService.lines;

  protected readonly hubs: Signal<{ name: string, state: HubConnectionState }[]> = computed(() =>
    [this.callPickupHub, this.presenceHub, this.chatHub, this.callMonitoringHub]
      .map(hub => ({name: hub.name, state: hub.connectionState()})));

  protected readonly settings: Signal<Settings> = this.settingsService.settings;

  protected readonly sipSubscriptions: Signal<SipSubscription[]> = this.phoneService.sipSubscriptions;

  protected readonly searchQuery: ModelSignal<string> = model<string>('');

  protected readonly object = Object;

  protected readonly fasBug: IconDefinition = faBug;
  protected readonly fasEraser: IconDefinition = faEraser;
  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasSearch: IconDefinition = faSearch;

  constructor(private readonly callPickupHub: CallPickupHub,
              private readonly presenceHub: PresenceHub,
              private readonly chatHub: ChatHub,
              private readonly callMonitoringHub: CallMonitoringHub,
              private readonly debugService: DebugService,
              private readonly phoneService: PhoneService,
              private readonly settingsService: SettingsService,
              private readonly layoutService: LayoutService,
              private readonly modalService: ModalService,
              private readonly injector: Injector,
              private readonly logger: Logger) {

    this.refreshLogs();

    logger.onLog(log => this._logs.update(logs => [...logs, this.sanitizeLog(log)]));

    logger.onCleanup(() => this.refreshLogs());

    logger.onClear(() => this.refreshLogs());
  }

  ngAfterViewInit() {

    effect(() => {

      this.tabSplitViewComponent!.activeTab();

      this.searchQuery.set('');

    }, { injector: this.injector });
  }

  protected openCallFlowModal(call: SipCall) {

    const modal = this.modalService.custom(SipCallFlowModalComponent, 'xl');

    modal.componentInstance.call = call;
  }

  protected clear() {

    switch (this.tabSplitViewComponent?.activeTab()?.key) {

      case 'logs':
        this.logger.clear();
        break;

      case 'sip_provider_logs':
        this.debugService.clearLogs();
        break;

      case 'sip_messages_sent':
      case 'sip_messages_received':
        this.debugService.clearMessages();
        break;

      case 'sip_calls':
        this.debugService.clearCalls();
        break;
    }
  }

  protected readonly close: () => void = () => this.layoutService.setShowDebug(false);

  private readonly refreshLogs: () => void = () =>
    this._logs.set(this.logger.getLogs().map(log => this.sanitizeLog(log)));

  private readonly sanitizeLog: (log: Log) => (Log & { text: string }) = log => ({
    ...log,
    text: log.data.map(item => typeof (item) === 'string' ? item : item instanceof Error
      ? [item.name, item.message].join(': ') : stringify(item)).join('\n')
  });
}
