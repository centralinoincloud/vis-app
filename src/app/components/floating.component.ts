import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  NgZone,
  OnDestroy,
  OnInit,
  Signal,
  ViewChild
} from "@angular/core";
import {TranslateModule} from "@ngx-translate/core";
import {TauriService} from "../services/tauri.service";
import {LogicalPosition, LogicalSize} from "@tauri-apps/api/dpi";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {FormsModule, ReactiveFormsModule} from "@angular/forms";
import {
  faArrowLeft,
  faArrowRight,
  faArrowsSplitUpAndLeft,
  faHashtag,
  faMicrophone,
  faMicrophoneSlash,
  faMobilePhone,
  faPause,
  faPhone,
  faPhoneSlash,
  faPlay,
  faSearch
} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {NumberType} from "../models/number-type";
import {PresenceStatus} from "../models/presence-status";
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollViewport} from "@angular/cdk/scrolling";
import {callNumberPattern, sanitizePhoneNumber} from "../common/phone-number-utils";
import {ContactSearchItem} from "../models/contact-search-item";
import {PresenceInfo} from "../models/presence-info";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {AsyncPipe, NgOptimizedImage} from "@angular/common";
import {SettingsService} from "../services/settings.service";
import {Call} from "../models/call";
import {CallStatus} from "../models/call-status";
import {CallType} from "../models/call-type";
import {PhoneLineProvider} from "../models/phone-line-provider";
import {CallIconComponent} from "./ui/call-icon.component";
import {ElapsedPipe} from "../pipes/elapsed.pipe";
import {TimePipe} from "../pipes/time.pipe";
import {UnlistenFn} from "@tauri-apps/api/event";
import {WindowAnchor} from "../models/window-anchor";
import {presenceColor} from "../common/presence-utils";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    FaIconComponent,
    ReactiveFormsModule,
    FormsModule,
    CdkFixedSizeVirtualScroll,
    CdkVirtualForOf,
    CdkVirtualScrollViewport,
    ItemCircleComponent,
    NgbTooltip,
    NgOptimizedImage,
    AsyncPipe,
    CallIconComponent,
    ElapsedPipe,
    TimePipe
  ],
  template: `
    <div #wrapper class="border rounded-4 w-fit anchor-{{ anchor }}" style="min-height: 65px;">
      <div class="d-flex align-items-center gap-3 px-3 py-2" [class.flex-row-reverse]="anchor == windowAnchor.Right"
           [class.pb-3]="anchor == windowAnchor.Bottom" style="min-height: 65px;">
        <div #dragRegion class="user-select-none pb-1"
             style="cursor: grab;" ondragstart="return false;">
          @if (darkMode()) {
            <!--suppress HtmlUnknownTarget -->
            <img ngSrc="/icon_topbar_white.png" width="29" height="24">
          } @else {
            <!--suppress HtmlUnknownTarget -->
            <img ngSrc="/icon_topbar.png" width="29" height="24">
          }
        </div>
        @if (expanded) {
          @if (activeCall) {
            <div class="d-flex align-items-center">
              @if (activeCall.numberInfo) {
                <ui-item-circle [imageUrl]="activeCall.numberInfo.imageUrl" [text]="activeCall.numberInfo.name" class="me-2" />
              }
              <div class="d-flex flex-column me-3" style="max-width: 300px;">
                @if (activeCall.numberInfo) {
                  <span class="text-truncate">{{ activeCall.numberInfo.name }}</span>
                }
                <div class="d-flex align-items-center">
                  <ui-call-icon [type]="activeCall.type" class="me-2" />
                  <div class="flex-grow-1 text-truncate minw-0" [class.small]="activeCall.numberInfo">
                    @if (activeCall.numberInfo && activeCall.startTime) {
                      <span>{{ activeCall.startTime | elapsed | async | time }} - </span>
                    }
                    <span>{{ activeCall.line.number }}</span>
                    <fa-icon [icon]="activeCall.type == callType.Incoming ? fasArrowLeft : fasArrowRight"
                             class="small mx-1" />
                    <span>{{ activeCall.anonymous ? ('call.unknown_number' | translate) : activeCall.number }}</span>
                  </div>
                </div>
                @if (!activeCall.numberInfo && activeCall.startTime) {
                  <small>{{ activeCall.startTime! | elapsed | async | time }}</small>
                }
              </div>
              @if (activeCall.status == callStatus.Initial && activeCall.type == callType.Incoming) {
                <button class="btn btn-success rounded-circle me-2" (click)="accept()"
                        [ngbTooltip]="'call.answer' | translate" [triggers]="'hover'" [container]="'body'">
                  <fa-icon [icon]="fasPhone" />
                </button>
                <button class="btn btn-danger rounded-circle" (click)="reject()"
                        [ngbTooltip]="'call.reject' | translate" [triggers]="'hover'" [container]="'body'">
                  <fa-icon [icon]="fasPhoneSlash" />
                </button>
              }
              @if (activeCall.status == callStatus.Established) {
                @if (activeCall.line.provider == phoneLineProvider.Linphone) {
                  <button class="btn btn-secondary rounded-circle me-2" (click)="toggleMute()" [triggers]="'hover'"
                          [ngbTooltip]="'call.' + (activeCall.mute ? 'unmute' : 'mute') | translate" [container]="'body'">
                    <fa-icon [icon]="activeCall.mute ? fasMicrophoneSlash : fasMicrophone" />
                  </button>
                }
                <button class="btn btn-secondary rounded-circle me-2" (click)="toggleHold()" [triggers]="'hover'"
                        [ngbTooltip]="'call.' + (activeCall.held ? 'unhold' : 'hold') | translate" [container]="'body'">
                  <fa-icon [icon]="activeCall.held ? fasPlay : fasPause" />
                </button>
                <button class="btn btn-danger rounded-circle" (click)="drop()"
                        [ngbTooltip]="'call.drop' | translate" [triggers]="'hover'" [container]="'body'">
                  <fa-icon [icon]="fasPhoneSlash" />
                </button>
              }
              @if (activeCall.status == callStatus.Establishing
              || (activeCall.status == callStatus.Initial && activeCall.type == callType.Outgoing)) {
                <button class="btn btn-danger rounded-circle mx-3" (click)="cancel()"
                        [ngbTooltip]="'common.cancel' | translate" [triggers]="'hover'" [container]="'body'">
                  <fa-icon [icon]="fasPhoneSlash" />
                </button>
              }
            </div>
          } @else {
            <div class="input-group flex-nowrap">
              <div class="phone-search-icon border border-end-0 rounded-start-5 px-3 py-2">
                <fa-icon [icon]="fasSearch" />
              </div>
              <input class="form-control rounded-end-5" style="min-width: 200px;"
                     [(ngModel)]="searchQuery" (ngModelChange)="searchQueryChanged()"
                     [placeholder]="'phone.search_or_call' | translate"
                     (keydown)="searchKeydown($event)" (paste)="onSearchQueryPaste($event)"/>
            </div>
          }
        }
      </div>
      @if (expanded && (numberToCall || searchResults.length > 0)) {
        <div class="floating-contacts" style="max-height: 500px;"
             [style.height]="((searchResults.length + (numberToCall ? 1 : 0)) * 64) + 'px'">
          @if (numberToCall) {
            <div class="d-flex align-items-center w-100 px-3 py-2">
              <span class="text-muted me-2">{{ 'common.do_call' | translate }}</span>
              <span class="flex-grow-1 text-truncate fw-bold me-2">{{ numberToCall }}</span>
              <button class="btn btn-success rounded-circle me-2" (click)="call(numberToCall!)"
                      [ngbTooltip]="'common.do_call' | translate"
                      [container]="'body'"  [triggers]="'hover'" [placement]="'top-left'">
                <fa-icon [icon]="fasPhone" />
              </button>
            </div>
          }
          <cdk-virtual-scroll-viewport itemSize="50" class="h-100" minBufferPx="500" maxBufferPx="500">
            <div *cdkVirtualFor="let searchItem of searchResults; let i = index"
                 class="search-item d-flex align-items-center w-100 px-3 py-2"
                 [class.border-top]="i > 0 || numberToCall">
              <div class="flex-grow-1 d-flex align-items-center minw-0 me-2">
                <ui-item-circle [imageUrl]="searchItem.imageUrl" [text]="searchItem.name" size="sm" class="me-2"
                                [dotColor]="presenceColor(searchItem.presenceStatus)" />
                <div class="d-flex flex-column text-truncate">
                  <span style="line-height: 1.25rem;">{{ searchItem.name }}</span>
                  <div style="line-height: 1.25rem;">
                    <fa-icon [icon]="searchItem.type == numberType.Mobile ? fasMobilePhone
                             : searchItem.type == numberType.Line ? fasHashtag
                             : searchItem.type == numberType.Department ? fasArrowsSplitUpAndLeft : fasPhone"
                             class="text-muted small me-2" />
                    <small class="text-muted">{{ searchItem.number }}</small>
                  </div>
                </div>
              </div>
              <button class="btn btn-success rounded-circle me-2" (click)="call(searchItem.number)"
                      [ngbTooltip]="'common.do_call' | translate"
                      [triggers]="'hover'" [container]="'body'" [placement]="'top'">
                <fa-icon [icon]="fasPhone" />
              </button>
            </div>
          </cdk-virtual-scroll-viewport>
        </div>
      }
    </div>
  `
})
export class FloatingComponent implements OnInit, AfterViewInit, OnDestroy {

  @ViewChild('wrapper') protected readonly wrapper?: ElementRef;

  @ViewChild('dragRegion') protected readonly dragRegion?: ElementRef;

  protected readonly darkMode: Signal<boolean> = this.settingsService.darkMode;

  protected anchor: WindowAnchor = WindowAnchor.Right;

  protected expanded: boolean = false;

  protected contactSearchItems: ContactSearchItem[] = [];

  protected presenceInfoList: PresenceInfo[] = [];

  protected searchQuery: string = '';

  protected searchResults: ContactSearchItem[] = [];

  protected numberToCall: string | null = null;

  protected activeCall?: Call;

  private dragging: boolean = false;

  private moving: boolean = false;

  private firstPositionSet: boolean = false;

  private resizeObserver?: ResizeObserver;

  private readonly unlistenFns: UnlistenFn[] = [];

  protected readonly windowAnchor = WindowAnchor;

  protected readonly callStatus = CallStatus;

  protected readonly callType = CallType;

  protected readonly phoneLineProvider = PhoneLineProvider;

  protected readonly numberType = NumberType;

  protected readonly presenceStatus = PresenceStatus;

  protected readonly presenceColor = presenceColor;

  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasSearch: IconDefinition = faSearch;
  protected readonly fasMobilePhone: IconDefinition = faMobilePhone;
  protected readonly fasHashtag: IconDefinition = faHashtag;
  protected readonly fasArrowsSplitUpAndLeft: IconDefinition = faArrowsSplitUpAndLeft;
  protected readonly fasArrowRight: IconDefinition = faArrowRight;
  protected readonly fasMicrophoneSlash: IconDefinition = faMicrophoneSlash;
  protected readonly fasMicrophone: IconDefinition = faMicrophone;
  protected readonly fasPause: IconDefinition = faPause;
  protected readonly fasPhoneSlash: IconDefinition = faPhoneSlash;
  protected readonly fasArrowLeft: IconDefinition = faArrowLeft;
  protected readonly fasPlay: IconDefinition = faPlay;

  constructor(private readonly tauriService: TauriService,
              private readonly settingsService: SettingsService,
              private readonly destroyRef: DestroyRef,
              private readonly ngZone: NgZone) {}

  async ngOnInit() {

    this.tauriService.listen<[WindowAnchor, number]>('floating_position').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async ([anchor, offset]) => {

        let position: LogicalPosition | undefined;

        if (this.firstPositionSet && this.anchor != anchor) {
          position = undefined;
          await this.tauriService.emit<number>('floating_offset', 0);
        } else {
          position = new LogicalPosition(offset, offset);
        }

        this.firstPositionSet = true;

        this.anchor = anchor;

        this.settingsService.setFloatingWindowAnchor(anchor);

        await this.moveWindow(position);

        await this.tauriService.show();
      }
    });

    this.tauriService.listen<Call | null>('active_call').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: activeCall => this.activeCall = activeCall ?? undefined
    });

    this.tauriService.listen<ContactSearchItem[]>('contact_search_items').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: contactSearchItems => {
        this.contactSearchItems = contactSearchItems;
        this.updateSearchItemsPresenceInfo();
        this.filterSearchResults();
      }
    });

    this.tauriService.listen<PresenceInfo[]>('presence_info').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: presenceInfo => {
        this.presenceInfoList = presenceInfo;
        this.updateSearchItemsPresenceInfo();
      }
    });

    await this.tauriService.emit('floating_position_request');

    await this.tauriService.emit('active_call_request');

    await this.tauriService.emit('contact_search_items_request');

    await this.tauriService.emit('presence_info_request');

    this.unlistenFns.push(await this.tauriService.getWindow().listen('tauri://focus', () =>
      this.ngZone.run(() => this.resetListeners())));

    this.unlistenFns.push(await this.tauriService.getWindow().listen('tauri://blur', () =>
      this.ngZone.run(() => {
        this.searchQuery = '';
        this.searchQueryChanged();
      })));
  }

  async ngAfterViewInit() {

    await this.resizeWindow();

    this.resetListeners();
  }

  ngOnDestroy() {

    this.resizeObserver?.disconnect();

    for (const unlistenFn of this.unlistenFns)
      unlistenFn();
  }

  protected async searchKeydown(event: KeyboardEvent) {

    if (event.key != 'Enter' || !this.numberToCall)
      return;

    await this.call(this.numberToCall);
  }

  protected searchQueryChanged() {

    this.numberToCall = this.searchQuery.match(callNumberPattern) ? this.searchQuery : null;

    this.filterSearchResults();
  }

  protected onSearchQueryPaste(event: ClipboardEvent) {

    event.preventDefault();

    const pasted = event.clipboardData?.getData('text');

    const fixNumberPattern = /[-_()\\/\s.]/g;

    this.searchQuery = pasted?.replace(fixNumberPattern, '').match(callNumberPattern)
      ? pasted.replace(fixNumberPattern, '') : pasted ?? '';

    this.searchQueryChanged();
  }

  protected filterSearchResults() {

    let searchResults: ContactSearchItem[] = [];

    if (this.searchQuery)
      searchResults = this.contactSearchItems.filter(searchItem =>
        searchItem.searchString.toLowerCase().includes(this.searchQuery.toLowerCase()));

    this.searchResults = searchResults;
  }

  protected async call(number: string) {

    this.searchQuery = '';

    this.searchQueryChanged();

    number = sanitizePhoneNumber(number);

    await this.tauriService.emit<string>('call', number);
  }

  protected async accept() {

    if (this.activeCall)
      await this.tauriService.emit<Call>('accept', this.activeCall);
  };

  protected async reject() {

    if (this.activeCall)
      await this.tauriService.emit<Call>('reject', this.activeCall);
  };

  protected async cancel() {

    if (this.activeCall)
      await this.tauriService.emit<Call>('cancel', this.activeCall);
  };

  protected async drop() {

    if (this.activeCall)
      await this.tauriService.emit<Call>('drop', this.activeCall);
  };

  protected async toggleMute() {

    if (this.activeCall)
      await this.tauriService.emit<Call>('toggle_mute', this.activeCall);
  };

  protected async toggleHold() {

    if (this.activeCall)
      await this.tauriService.emit<Call>('toggle_hold', this.activeCall);
  };

  private updateSearchItemsPresenceInfo() {

    for (const searchItem of this.contactSearchItems.filter(searchItem => !!searchItem.username)) {

      const presenceInfo = this.presenceInfoList.find(presenceInfo => presenceInfo.username == searchItem.username);

      searchItem.presenceStatus = presenceInfo ? this.getComputedPresenceStatus(presenceInfo) : undefined;
    }
  }

  private getComputedPresenceStatus(presenceInfo: PresenceInfo): PresenceStatus {

    let presenceStatus = presenceInfo.phoneStatus;

    if ([PresenceStatus.Busy, PresenceStatus.Away, PresenceStatus.DoNotDisturb].includes(presenceInfo.personStatus))
      presenceStatus = presenceInfo.personStatus;

    return presenceStatus;
  }

  private async resizeWindow() {

    const rect = this.wrapper!.nativeElement.getBoundingClientRect();

    await this.tauriService.getWindow().setSize(new LogicalSize(rect.width, rect.height));

    setTimeout(async () => {

      if (this.moving)
        return;

      const window = this.tauriService.getWindow();

      const windowScaleFactor = await window.scaleFactor();

      const windowSize = (await window.outerSize()).toLogical(windowScaleFactor);

      const windowPosition = (await window.outerPosition()).toLogical(windowScaleFactor);

      const monitorSize = (await this.tauriService.getMonitor())?.size.toLogical(windowScaleFactor);

      if (!monitorSize)
        return;

      if (this.anchor == WindowAnchor.Right)
        await window.setPosition(new LogicalPosition(monitorSize.width - windowSize.width, windowPosition.y));

      if (this.anchor == WindowAnchor.Bottom)
        await window.setPosition(new LogicalPosition(windowPosition.x, monitorSize.height - windowSize.height));
    });
  }

  private readonly onDragRegionMouseDown = (event: MouseEvent) => this.dragging = event.button == 0;

  private resetListeners() {

    this.resizeObserver?.disconnect();

    this.resizeObserver = new ResizeObserver(() => this.resizeWindow());

    this.resizeObserver.observe(this.wrapper!.nativeElement);

    this.dragRegion!.nativeElement.removeEventListener('mousedown', this.onDragRegionMouseDown);

    this.dragRegion!.nativeElement.addEventListener('mousedown', this.onDragRegionMouseDown);
  }

  private async moveWindow(position?: LogicalPosition) {

    if (this.moving)
      return;

    this.moving = true;

    const window = this.tauriService.getWindow();

    const windowScaleFactor = await window.scaleFactor();

    const windowSize = (await window.outerSize()).toLogical(windowScaleFactor);

    const monitorSize = (await this.tauriService.getMonitor())?.size.toLogical(windowScaleFactor);

    if (monitorSize) {

      if (!position)
        position = new LogicalPosition(monitorSize.width / 2 - windowSize.width / 2,
          monitorSize.height / 2 - windowSize.height / 2)

      switch (this.anchor) {

        case WindowAnchor.Top:
          position.y = 0;
          break;

        case WindowAnchor.Left:
          position.x = 0;
          break;

        case WindowAnchor.Right:
          position.x = monitorSize.width - windowSize.width;
          break;

        case WindowAnchor.Bottom:
          position.y = monitorSize.height - windowSize.height;
          break;
      }

      await window.setPosition(position);

      await this.tauriService.emit<number>(
        'floating_offset',
        [WindowAnchor.Left, WindowAnchor.Right].includes(this.anchor) ? position.y: position.x
      );

      setTimeout(async () => {

        if (this.dragging)
          return;

        const cursorPosition = (await this.tauriService.getCursorPosition()).toLogical(windowScaleFactor);

        if (cursorPosition.x > position!.x + windowSize.height || cursorPosition.y > position!.y + windowSize.width)
          this.expanded = false;
      });
    }

    this.moving = false;
  }

  @HostListener("window:mousemove", ["$event"])
  protected async onMouseMove(event: MouseEvent) {

    if (this.dragging)
      await this.moveWindow(new LogicalPosition(event.screenX, event.screenY));
  }

  @HostListener('window:mouseup')
  protected readonly onMouseUp = () => this.dragging = false;

  @HostListener('window:mouseover')
  protected readonly onMouseOver = () => this.expanded = true;

  @HostListener('window:mouseout')
  protected readonly onMouseOut = () => this.expanded = false;
}
