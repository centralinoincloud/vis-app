import {
  Component,
  DestroyRef, effect,
  ElementRef,
  HostListener,
  Injector,
  OnInit,
  Signal, untracked,
  ViewChild
} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {ChatViewModel} from '../models/chat-view-model';
import {User} from "../models/user";
import {
  combineLatest, mergeMap,
  finalize, first,
  forkJoin,
  from,
  interval,
  Observable,
  of,
  take,
  tap,
  timer
} from "rxjs";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {
  faChevronDown,
  faChevronLeft,
  faCircle,
  faEllipsisVertical,
  faFaceSmile,
  faHashtag,
  faMobilePhone,
  faPaperclip,
  faPaperPlane,
  faPenToSquare,
  faPhone,
  faSpinner,
  faTimes,
  faTrash, faUsers
} from "@fortawesome/free-solid-svg-icons";
import {filesize} from 'filesize';
import {ActivatedRoute, Router} from "@angular/router";
import {ChatHub} from "../hubs/chat-hub";
import {ChatApiService} from "../services/chat-api.service";
import {DEFAULT_USER_IMAGE} from "../services/user-api.service";
import {ModalService} from "../services/modal.service";
import {ToastService} from "../services/toast.service";
import {TranslateModule, TranslateService} from "@ngx-translate/core";
import {ChatMessageViewModel} from "../models/chat-message-view-model";
import {getParentByClassRecursive, getParentByIdRecursive} from '../common/dom-utils';
import {DateTime} from 'luxon';
import {ChatMessage} from "../models/chat-message";
import {ChatUser} from "../models/chat-user";
import {ChatUserViewModel} from "../models/chat-user-view-model";
import {ChatUserRole} from "../models/chat-user-role";
import {Chat} from "../models/chat";
import {map} from "rxjs/operators";
import {Location} from "@angular/common";
import {AddChatGroupModalComponent} from "./modals/add-chat-group-modal.component";
import {ManageChatUsersModalComponent} from "./modals/manage-chat-users-modal.component";
import {AddChatModalComponent} from './modals/add-chat-modal.component';
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {SpinnersComponent} from "./ui/spinners.component";
import {ItemCircleComponent} from "./ui/item-circle.component";
import {PickerComponent} from "@ctrl/ngx-emoji-mart";
import {FormsModule} from "@angular/forms";
import {takeUntilDestroyed, toObservable} from '@angular/core/rxjs-interop';
import {SettingsService} from "../services/settings.service";
import {CacheService} from "../services/cache.service";
import {AuthService} from "../services/auth.service";
import {NgbDropdownModule, NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {PresenceStatus} from "../models/presence-status";
import {PresenceInfo} from "../models/presence-info";
import {SmartDateTimePipe} from "../pipes/smart-date-time.pipe";
import {PresenceService} from "../services/presence.service";
import {TauriService} from "../services/tauri.service";
import {PhoneService} from "../services/phone.service";
import {LayoutService} from "../services/layout.service";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    SpinnersComponent,
    ItemCircleComponent,
    NgbTooltip,
    TranslateModule,
    PickerComponent,
    FormsModule,
    NgbDropdownModule,
    SmartDateTimePipe,
    NgTemplateOutlet
  ],
  template: `
    <div class="chat-wrapper d-flex h-100">
      <div class="chat-sidebar border-md-end w-100 h-100 d-md-flex flex-column" [class.d-none]="selectedChat">
        <div class="section-header d-flex align-items-center justify-content-between border-bottom px-3"
             style="min-height: 64px; height: 64px;">
          <p class="fw-bold m-0 me-3">{{ 'chat.chats' | translate }}</p>
          <div class="d-flex align-items-center">
            <button class="btn btn-primary rounded-circle" [disabled]="loadingChats || loadingUsers"
                    (click)="addChat()">
              <fa-icon [icon]="fasPenToSquare"/>
            </button>
          </div>
        </div>
        <div class="flex-grow-1 overflow-auto" style="min-height: 0;">
          @if (loadingChats) {
            <div class="d-flex align-items-center justify-content-center h-100 p-3">
              <ui-spinners/>
            </div>
          } @else {
            @for (chat of chats; track chat.id) {
              <div class="chat cursor-pointer border-bottom py-2 px-3" (click)="selectChat(chat)"
                   [class.selected]="selectedChat?.id == chat.id">
                <div class="d-flex align-items-center">
                  <div class="me-3">
                    @if (chat.otherUsers.length > 0) {
                      <div class="position-relative">
                        @if (chat.otherUsers.length == 1 && userPresenceStatus[chat.otherUsers[0].userId]) {
                          <div class="presence-status position-absolute rounded-circle bg-secondary"
                               [class.bg-success]="userPresenceStatus[chat.otherUsers[0].userId] == presenceStatus.Available"
                               [class.bg-danger]="userPresenceStatus[chat.otherUsers[0].userId] == presenceStatus.Busy
                             || userPresenceStatus[chat.otherUsers[0].userId] == presenceStatus.Unavailable
                             || userPresenceStatus[chat.otherUsers[0].userId] == presenceStatus.DoNotDisturb"
                               [class.bg-warning]="userPresenceStatus[chat.otherUsers[0].userId] == presenceStatus.Away"></div>
                        }
                        <ui-item-circle [imageUrl]="userImages[chat.otherUsers[0].userId]"/>
                      </div>
                    }
                  </div>
                  <div class="flex-grow-1" style="width: 0;">
                    <div class="d-flex align-items-center justify-content-between"
                         [class.fw-bold]="!chat.lastMessageOwn && chat.user && chat.messages.length > 0
                     && chat.user.lastReadTimestamp < (chat.lastMessageCreatedOnTimestamp ?? 0)">
                      @if (chat.otherUsers.length != 1) {
                        <p class="text-truncate m-0 me-3" [ngbTooltip]="chat.label"
                           [triggers]="'hover'">{{ chat.name?.trim() || chat.label }}</p>
                      }
                      @if (chat.otherUsers.length == 1) {
                        <p class="text-truncate m-0 me-3">{{ chat.label }}</p>
                      }
                      @if (chat.messages.length > 0) {
                        <small class="text-nowrap">{{ chat.lastMessageCreatedOn | smartDateTime }}</small>
                      }
                    </div>
                    <div class="d-flex align-items-center">
                      @if (!chat.lastMessageOwn && chat.user && chat.messages.length > 0
                      && chat.user.lastReadTimestamp < (chat.lastMessageCreatedOnTimestamp ?? 0)) {
                        <fa-icon [icon]="fasCircle" class="me-2" style="font-size: 10px;"/>
                      }
                      @if (chat.messages.length > 0) {
                        <small class="text-truncate text-nowrap text-muted" [class.fw-bold]="!chat.lastMessageOwn
                      && chat.user && chat.user.lastReadTimestamp < (chat.lastMessageCreatedOnTimestamp ?? 0)">
                          {{ (chat.otherUsers.length > 1 || chat.lastMessageOwn ? chat.lastMessageUserName + ': ' : '') + chat.lastMessageContent }}
                        </small>
                      }
                    </div>
                  </div>
                </div>
              </div>
            }
          }
        </div>
      </div>
      <div class="flex-grow-1 bg-body-subtle h-100" style="min-width: 0;" [class.d-none]="!selectedChat">
        @if (selectedChat) {
          <div class="d-flex flex-column w-100 h-100">
            <div class="chat-top section-header d-flex align-items-center justify-content-between border-bottom px-3 ps-0 ps-md-3"
                 style="height: 64px;">
              <div class="d-flex align-items-center flex-grow-1 me-3" style="min-width: 0;">
                <button class="btn btn-clear d-md-none" (click)="selectedChat = null">
                  <fa-icon [icon]="fasChevronLeft"/>
                </button>
                @if (selectedChat!.otherUsers.length > 0) {
                  <div class="position-relative me-3">
                    @if (selectedChat!.otherUsers.length == 1 && userPresenceStatus[selectedChat!.otherUsers[0].userId]) {
                      <div class="presence-status position-absolute rounded-circle bg-secondary"
                           [class.bg-success]="userPresenceStatus[selectedChat!.otherUsers[0].userId] == presenceStatus.Available"
                           [class.bg-danger]="userPresenceStatus[selectedChat!.otherUsers[0].userId] == presenceStatus.Busy
                           || userPresenceStatus[selectedChat!.otherUsers[0].userId] == presenceStatus.Unavailable
                           || userPresenceStatus[selectedChat!.otherUsers[0].userId] == presenceStatus.DoNotDisturb"
                           [class.bg-warning]="userPresenceStatus[selectedChat!.otherUsers[0].userId] == presenceStatus.Away"></div>
                    }
                    <ui-item-circle [imageUrl]="userImages[selectedChat!.otherUsers[0].userId]"/>
                  </div>
                }
                <div class="d-flex flex-column" style="min-width: 0;">
                  <div class="d-flex align-items-center" style="min-width: 0;">
                    @if (selectedChat!.otherUsers.length > 1) {
                      <div class="flex-grow-1" style="min-width: 0;">
                        @if (selectedChat!.name?.trim()) {
                          <p class="text-truncate m-0">{{ selectedChat.name }}</p>
                        } @else {
                          <p class="text-truncate m-0" [ngbTooltip]="selectedChat.label"
                             [triggers]="'hover'">{{ selectedChat.label }}</p>
                        }
                      </div>
                    } @else {
                      <p class="text-truncate m-0 me-3">{{ selectedChat.label }}</p>
                    }
                  </div>
                </div>
              </div>
              <div class="d-flex align-items-center">
                @if (selectedChat!.otherUsers.length == 1 && selectedChat!.otherUsers[0].user) {
                  <div ngbDropdown>
                    <button ngbDropdownToggle class="btn btn-success rounded-circle">
                      <fa-icon [icon]="fasPhone"/>
                    </button>
                    <div ngbDropdownMenu>
                      @if (selectedChat!.otherUsers[0].user!.mainLineNumber) {
                        <div class="d-flex align-items-center clickable border-bottom px-3 py-1"
                             (click)="call(selectedChat!.otherUsers[0].user!.mainLineNumber)">
                          <fa-icon [icon]="fasHashtag" class="me-2"/>
                          <span>{{ selectedChat.otherUsers[0].user!.mainLineNumber }}</span>
                        </div>
                      }
                      @if (selectedChat!.otherUsers[0].user!.mobilePhone) {
                        <div class="d-flex align-items-center clickable border-bottom px-3 py-1"
                             (click)="call(selectedChat!.otherUsers[0].user!.mobilePhone)">
                          <fa-icon [icon]="fasMobilePhone" class="me-2"/>
                          <span>{{ selectedChat!.otherUsers[0].user!.mobilePhone }}</span>
                        </div>
                      }
                    </div>
                  </div>
                }
                @if (selectedChat!.canAdmin) {
                  <button class="btn btn-primary rounded-circle ms-2"
                          (click)="manageChatUsers()" [disabled]="loadingUsers">
                    <fa-icon [icon]="fasUsers"/>
                  </button>
                }
                @if (selectedChat!.canAdmin) {
                  <button class="btn btn-danger rounded-circle ms-2" (click)="deleteChatConfirm()">
                    <fa-icon [icon]="fasTrash"/>
                  </button>
                }
              </div>
            </div>
            @if (selectedChat!.messages.length > 0 && loadingMessages) {
              <div class="d-flex justify-content-center p-3">
                <ui-spinners/>
              </div>
            }
            <div class="flex-grow-1 position-relative" style="height: 0;">
              @if (selectedChat!.messages.length > 0) {
                <div #messagesContainer class="h-100 p-1 overflow-auto" (scroll)="messagesScrolled()">
                  @for (message of selectedChat.messages; track message.id) {
                    <div class="chat-message-wrapper d-flex align-items-center px-2 py-1"
                         [class.justify-content-end]="message.userId == user?.id">
                      <ng-template #messageUser>
                        @if (selectedChat.otherUsers && selectedChat.otherUsers.length > 1 && message.userId != user?.id) {
                          <ui-item-circle [imageUrl]="message.userId ? userImages[message.userId] : ''" />
                        }
                      </ng-template>
                      @if (message.userId == user?.id) {
                        <div ngbDropdown [placement]="'left'" [container]="'body'" class="align-self-start">
                          <button ngbDropdownToggle class="context-menu-btn btn btn-clear after-hidden p-0 px-2"
                                  id="message_{{ message.id }}_dropdown" style="min-width: 0;">
                            <fa-icon [icon]="fasEllipsisVertical"/>
                          </button>
                          <div ngbDropdownMenu class="overflow-hidden p-0 mw-0"
                               [attr.aria-labelledby]="'message_' + message.id + '_dropdown'">
                            <a ngbDropdownItem (click)="deleteMessageConfirm(message)" class="px-2 py-1">
                              <fa-icon [icon]="fasTrash" class="me-2"/>
                              <span>{{ 'common.delete' | translate }}</span>
                            </a>
                          </div>
                        </div>
                      }
                      @if (!message.userId) {
                        <ng-container [ngTemplateOutlet]="messageUser"/>
                      }
                      <div class="chat-message text-break mw-75 shadow rounded-2 py-1 px-2"
                           [class.own]="message.userId == user?.id" id="message_{{ message.id }}">
                        @if (selectedChat.otherUsers && selectedChat.otherUsers.length > 1) {
                          <small class="user me-2">{{ message.userName }}</small>
                        }
                        @if (!message.userId || !message.status) {
                          <small class="time">{{ message.createdOn | smartDateTime }}</small>
                        }
                        <div [innerHTML]="message.htmlContent"></div>
                      </div>
                    </div>
                  }
                </div>
              } @else {
                <div class="d-flex align-items-center justify-content-center h-100 p-3">
                  <p class="text-center m-0">{{ 'chat.no_messages' | translate }}</p>
                </div>
              }
              @if (showScrollToBottomBtn) {
                <button style="bottom: 12px; right: 24px;" (click)="scrollToLastMessage()" [disabled]="loadingMessages"
                        class="btn btn-secondary position-absolute rounded-circle shadow">
                  <fa-icon [icon]="fasChevronDown"/>
                </button>
              }
              @if (showEmojiPicker && !isMobile) {
                <emoji-mart [style]="{ position: 'absolute', bottom: '5px', right: '5px' }"
                            [darkMode]="darkMode()" (emojiClick)="addEmoji($event)"
                            [showPreview]="false" [enableSearch]="false" [isNative]="true"/>
              }
            </div>
            @if (selectedChat.selectedFile) {
              <div class="d-flex align-items-center border-top ps-2">
                <fa-icon [icon]="fasPaperclip" class="me-2"/>
                <div class="flex-grow-1 me-2 py-1">{{ selectedChat.selectedFile.name }}</div>
                <div class="text-muted me-2 py-1">{{ filesize(selectedChat.selectedFile.size) }}</div>
                <button class="btn btn-clear rounded-0 border-0 border-start px-2 py-1 h-100"
                        (click)="selectedChat!.selectedFile = undefined" [disabled]="sendingMessage">
                  <fa-icon [icon]="fasTimes"/>
                </button>
              </div>
            }
            <div class="d-flex align-items-center border-top">
              <div class="flex-grow-1 border-end h-100">
                <!--suppress TypeScriptValidateTypes -->
                <textarea #messageInput [(ngModel)]="selectedChat.message" [disabled]="sendingMessage"
                          [rows]="(selectedChat!.message ?? '').split('\\n', 4).length"
                          placeholder="{{ 'chat.message' | translate }}" (keydown)="onMessageKeydown($event)"
                          class="chat-input form-control w-100 rounded-0 border-0 resize-0 py-2"></textarea>
              </div>
              <button class="btn btn-secondary rounded-0 border-0 py-2 px-3 h-100"
                      (click)="showEmojiPicker = !showEmojiPicker" [disabled]="sendingMessage"
                      [class.btn-clear]="!showEmojiPicker" id="emoji_btn">
                <fa-icon [icon]="fasFaceSmile" class="text-warning"/>
              </button>
              <button class="btn btn-primary rounded-0 border-0 py-2 px-3 h-100" (click)="sendMessage()"
                      [disabled]="!selectedChat.message || sendingMessage">
                <fa-icon [icon]="sendingMessage ? fasSpinner : fasPaperPlane" [class.me-2]="!sendingMessage"
                         [animation]="sendingMessage ? 'spin-pulse' : undefined"/>
                @if (!sendingMessage) {
                  <span>{{ 'chat.send' | translate }}</span>
                }
              </button>
            </div>
          </div>
        } @else {
          <div class="d-flex align-items-center justify-content-center h-100 p-3">
            <p class="text-center m-0">{{ 'chat.select_or_start_chat' | translate }}</p>
          </div>
        }
      </div>
    </div>
  `
})
export class ChatComponent implements OnInit {

  @ViewChild('messagesContainer') protected readonly messagesContainer?: ElementRef<HTMLDivElement>;

  @ViewChild('messageInput') protected readonly messageInput?: ElementRef<HTMLTextAreaElement>;

  protected loadingChats: boolean = true;

  protected loadingUsers: boolean = true;

  protected loadingMessages: boolean = false;

  protected sendingMessage: boolean = false;

  protected chats: ChatViewModel[] = [];

  protected selectedChat: ChatViewModel | null = null;

  protected user: User | null = null;

  protected users: User[] = [];

  protected readonly userImages: { [key: number]: string } = {};

  protected readonly userPresenceStatus: { [key: number]: PresenceStatus | null } = {};

  protected showEmojiPicker: boolean = false;

  protected showScrollToBottomBtn: boolean = false;

  protected readonly darkMode: Signal<boolean> = this.settingsService.darkMode;

  protected readonly isMobile: boolean = this.tauriService.isMobile;

  protected readonly filesize = filesize;

  protected readonly presenceStatus = PresenceStatus;

  protected readonly fasPaperPlane: IconDefinition = faPaperPlane;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasFaceSmile: IconDefinition = faFaceSmile;
  protected readonly fasTrash: IconDefinition = faTrash;
  protected readonly fasUsers: IconDefinition = faUsers;
  protected readonly fasChevronDown: IconDefinition = faChevronDown;
  protected readonly fasCircle: IconDefinition = faCircle;
  protected readonly fasEllipsisVertical: IconDefinition = faEllipsisVertical;
  protected readonly fasPenToSquare: IconDefinition = faPenToSquare;
  protected readonly fasPaperclip: IconDefinition = faPaperclip;
  protected readonly fasTimes: IconDefinition = faTimes;
  protected readonly fasPhone: IconDefinition = faPhone;
  protected readonly fasHashtag: IconDefinition = faHashtag;
  protected readonly fasMobilePhone: IconDefinition = faMobilePhone;
  protected readonly fasChevronLeft: IconDefinition = faChevronLeft;

  constructor(private readonly route: ActivatedRoute,
              private readonly router: Router,
              private readonly location: Location,
              private readonly chatHub: ChatHub,
              private readonly chatApiService: ChatApiService,
              private readonly settingsService: SettingsService,
              private readonly cacheService: CacheService,
              private readonly presenceService: PresenceService,
              private readonly authService: AuthService,
              private readonly phoneService: PhoneService,
              private readonly modalService: ModalService,
              private readonly toastService: ToastService,
              private readonly tauriService: TauriService,
              private readonly layoutService: LayoutService,
              private readonly translateService: TranslateService,
              private readonly injector: Injector,
              private readonly destroyRef: DestroyRef) {

    effect(() => {

      const users = this.cacheService.users();

      untracked(() => {

        this.users = [...users].sort((a, b) => `${a.firstName}${a.lastName}` > `${b.firstName}${b.lastName}` ? 1 : -1);

        for (const user of users)
          this.userImages[user.id] = user.imageUrl ?? DEFAULT_USER_IMAGE;

        this.updateUsersPresenceInfo(this.presenceService.presenceInfo());
      });
    });

    effect(() => this.updateUsersPresenceInfo(this.presenceService.presenceInfo()));
  }

  ngOnInit() {

    forkJoin([
      toObservable(this.authService.user, { injector: this.injector }).pipe(
        first(user => !!user)
      ),
      this.chatApiService.getChats()
    ]).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.loadingUsers = false;
        this.loadingChats = false;
      })
    ).subscribe({
      next: ([user, chats]) => {

        this.user = user;

        this.chats = chats.map(chat => this.prepareChat(chat));

        this.sortChats();

        combineLatest([
          this.route.params,
          this.route.queryParams
        ]).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: ([params, queryParams]) => {

            if ('user_id' in queryParams) {

              const existingChat = this.chats.find(chat =>
                chat.otherUsers.length == 1 && chat.otherUsers[0].userId == queryParams['user_id']);

              if (existingChat) {
                this.selectChat(existingChat);
                return;
              }

              this.chatApiService.addChat([queryParams['user_id']]).pipe(
                takeUntilDestroyed(this.destroyRef),
                mergeMap((chat: Chat) => interval(100).pipe(
                  take(10),
                  map(() => chat)
                ))
              ).subscribe({
                next: (newChat: Chat) => {

                  const chat = this.chats.find(chat => chat.id == newChat.id);

                  if (chat)
                    this.selectChat(chat);
                },
                error: () => this.toastService.error()
              });

              return;
            }

            if ('id' in params && 'type' in queryParams) {

              const chatIndex = this.chats.findIndex(chat => chat.id == params['id']);

              if (chatIndex >= 0) {
                this.selectChat(this.chats[chatIndex]);
                return;
              }
            }

            if (this.layoutService.breakpointUp('md') && this.chats.length > 0)
              this.selectChat(this.chats[0]);
          }
        });

        this.chatHub.onChatAdded.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: chat => {

            if (!this.chats.find(_chat => _chat.id == chat.id))
              this.chats.unshift(this.prepareChat(chat));
          }
        });

        this.chatHub.onChatUpdated.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: chat => {

            const chatViewModel = this.chats.find(_chat => _chat.id == chat.id);

            if (chatViewModel)
              chatViewModel.name = chat.name;
          }
        });

        this.chatHub.onChatDeleted.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: chat => {

            const wasSelected = this.selectedChat?.id == chat.id;

            this.selectedChat = null;

            this.chats = this.chats.filter(_chat => _chat.id != chat.id);

            if (wasSelected && this.chats.length > 0)
              this.selectChat(this.chats[0]);
          }
        });

        this.chatHub.onChatUserAdded.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: chatUser => {

            const chat = this.chats.find(chat => chat.id == chatUser.chatId);

            if (!chat || chat.otherUsers.find(_chatUser => _chatUser.userId == chatUser.userId))
              return;

            chat.otherUsers.push(this.prepareChatUser(chatUser));

            chat.label = chat.otherUsers.map(_chatUser => _chatUser.name).join(', ');
          }
        });

        this.chatHub.onChatUserUpdated.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: chatUser => {

            const chat = this.chats.find(chat => chat.id == chatUser.chatId);

            if (!chat)
              return;

            let chatUserViewModel = chat.otherUsers.find(_chatUser => _chatUser.userId == chatUser.userId);

            if (!chatUserViewModel && chat.user?.userId == chatUser.userId)
              chatUserViewModel = chat.user;

            if (!chatUserViewModel)
              return;

            chatUserViewModel.role = chatUser.role;

            chatUserViewModel.lastReadTimestamp = DateTime.fromISO(chatUser.lastRead.endsWith('Z')
              ? chatUser.lastRead : `${chatUser.lastRead}Z`).toSeconds();
          }
        });

        this.chatHub.onChatUserDeleted.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: chatUser => {

            const chat = this.chats.find(chat => chat.id == chatUser.chatId);

            if (!chat)
              return;

            chat.otherUsers = chat.otherUsers.filter(_chatUser => _chatUser.userId != chatUser.userId);

            chat.label = chat.otherUsers.map(_chatUser => _chatUser.name).join(', ');
          }
        });

        this.chatHub.onMessageAdded.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: message => {

            const chat = this.chats.find(chat => chat.id == message.chatId);

            if (!chat || chat.messages.find(_message => _message.id == message.id))
              return;

            chat.messages.push(this.prepareMessage(message));

            this.chatLastMessageChanged(chat);

            this.sortChats();

            if (this.selectedChat?.id == chat.id)
              timer(1).pipe(
                takeUntilDestroyed(this.destroyRef)
              ).subscribe({
                next: () => {
                  this.setLastRead();
                  this.scrollToLastMessage();
                }
              });
          }
        });

        this.chatHub.onMessageDeleted.pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          next: message => {

            const chat = this.chats.find(chat => chat.id == message.chatId);

            if (!chat)
              return;

            chat.messages = chat.messages.filter(_message => _message.id != message.id);

            this.chatLastMessageChanged(chat);

            this.sortChats();
          }
        });
      },
      error: () => this.toastService.error()
    });
  }

  protected readonly sortChats = () => this.chats.sort((a, b) =>
    a.lastMessageCreatedOnTimestamp ?? 0 > (b.lastMessageCreatedOnTimestamp ?? 0) ? -1 : 1);

  protected readonly loadMessages = (chatId: number, beforeId?: number): Observable<any> =>
    this.chatApiService.getMessages(chatId, beforeId).pipe(
      takeUntilDestroyed(this.destroyRef),
      tap(result => {

        const chat = this.chats.find(chat => chat.id == chatId);

        if (!chat)
          return;

        chat.messages = [
          ...result.messages.reverse().map(message => this.prepareMessage(message)),
          ...chat.messages
        ];

        if (result.first)
          chat.firstMessageLoaded = true;
      })
    );

  protected loadSelectedChatMessages(): Observable<any> {

    if (!this.selectedChat)
      return of(null);

    return this.loadMessages(this.selectedChat.id,
      this.selectedChat.messages.length > 0 ? this.selectedChat.messages[0].id : undefined);
  };

  protected selectChat(chat: ChatViewModel) {

    if (this.selectedChat?.id == chat.id)
      return;

    this.loadingMessages = true;

    this.selectedChat = chat;

    timer(1).pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(() => {

        this.messageInput?.nativeElement.focus();

        this.scrollToLastMessage();

        if (this.selectedChat!.latestMessagesLoaded || this.selectedChat!.firstMessageLoaded) {

          this.loadingMessages = false;

          return of(null);
        }

        return this.loadSelectedChatMessages().pipe(
          mergeMap(() => timer(1).pipe(
            tap(() => {

              this.selectedChat!.latestMessagesLoaded = true;

              this.scrollToLastMessage();

              this.loadingMessages = false;

              this.messagesScrolled();

              return of(null);
            })
          ))
        );
      })
    ).subscribe({
      next: () => this.setLastRead(),
      error: () => this.toastService.error()
    });

    this.location.replaceState(this.router.createUrlTree(['/chat', this.selectedChat.id]).toString());
  }

  protected setLastRead() {

    if (!this.selectedChat)
      return;

    this.chatApiService.setLastRead(this.selectedChat.id).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      error: () => this.toastService.error()
    });
  }

  protected readonly scrollToMessage = (id: number) =>
    document.getElementById(`message_${id}`)?.scrollIntoView();

  protected scrollToLastMessage() {

    if (!this.selectedChat)
      return;

    try {

      this.scrollToMessage(this.selectedChat.messages[this.selectedChat.messages.length - 1].id);

    } catch (error) {}
  }

  protected addChat() {

    const modal = this.modalService.custom(AddChatModalComponent);

    modal.componentInstance.users = this.users.filter(user => user.id != this.user?.id);

    modal.componentInstance.userImages = this.userImages;

    modal.componentInstance.onAddGroup.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => this.addGroup()
    });

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (user: User) => {

        const existingChat = this.chats.find(chat =>
          chat.otherUsers.length == 1 && chat.otherUsers[0].userId == user.id);

        if (existingChat) {
          this.selectChat(existingChat);
          return;
        }

        this.chatApiService.addChat([user.id]).pipe(
          takeUntilDestroyed(this.destroyRef),
          mergeMap((chat: Chat) => interval(100).pipe(
            take(10),
            map(() => chat)
          ))
        ).subscribe({
          next: (newChat: Chat) => {

            const chat = this.chats.find(chat => chat.id == newChat.id);

            if (chat)
              this.selectChat(chat);

          },
          error: () => this.toastService.error()
        });

      },
      error: () => {}
    });
  }

  protected addGroup() {

    const modal = this.modalService.custom(AddChatGroupModalComponent);

    modal.componentInstance.users = this.users.filter(user => user.id != this.user?.id);

    modal.componentInstance.userImages = this.userImages;

    modal.componentInstance.user = this.user;

    from(modal.result).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (users: User[]) => {

        if (users.length > 9)
          users = users.slice(0, 9);

        const existingChat = this.chats.find(chat =>
          chat.otherUsers.length == users.length && !chat.otherUsers.find(chatUser =>
            !users.find(user => user.id == chatUser.userId)));

        if (existingChat) {
          this.selectChat(existingChat);
          return;
        }

        this.chatApiService.addChat(users.map(user => user.id)).pipe(
          takeUntilDestroyed(this.destroyRef),
          mergeMap((chat: Chat) => interval(100).pipe(
            take(10),
            map(() => chat)
          ))
        ).subscribe({
          next: (newChat: Chat) => {

            const chat = this.chats.find(chat => chat.id == newChat.id);

            if (chat)
              this.selectChat(chat);

          },
          error: () => this.toastService.error()
        });

      },
      error: () => {}
    });
  }

  protected sendMessage() {

    if (!this.selectedChat || !this.selectedChat.message || this.sendingMessage)
      return;

    this.sendingMessage = true;

    this.chatApiService.sendMessage(this.selectedChat.id, this.selectedChat.message).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {

        this.sendingMessage = false;

        timer(1).subscribe({
          next: () => this.messageInput?.nativeElement.focus()
        });
      })
    ).subscribe({
      next: () => {
        this.selectedChat!.message = '';
        this.selectedChat!.selectedFile = undefined;
      },
      error: () => this.toastService.error()
    });
  }

  private prepareChat(chat: Chat): ChatViewModel {

    const messages = chat.messages.map(message => this.prepareMessage(message));

    const otherUsers = chat.users
      .filter(chatUser => chatUser.userId != this.user?.id)
      .map(chatUser => this.prepareChatUser(chatUser));

    const user = chat.users.find(chatUser => chatUser.userId == this.user?.id);

    return {
      id: chat.id,
      name: chat.name,
      messages,
      label: otherUsers.map(chatUser => chatUser.name).join(', '),
      user: user ? this.prepareChatUser(user) : undefined,
      otherUsers,
      lastMessageUserName: messages.length > 0 ? messages[0].userName : '-',
      lastMessageContent: messages.length > 0 ? messages[0].content : '-',
      lastMessageOwn: messages.length > 0 ? messages[0].userId == this.user?.id : false,
      lastMessageCreatedOn: messages.length > 0 ? messages[0].createdOn : undefined,
      lastMessageCreatedOnTimestamp: messages.length > 0 ? messages[0].createdOnTimestamp : undefined,
      canAdmin: !!chat.users.find(chatUser =>
        chatUser.userId == this.user?.id && chatUser.role == ChatUserRole.Admin)
    };
  }

  private prepareChatUser(chatUser: ChatUser): ChatUserViewModel {

    const user = this.users.find(user => user.id == chatUser.userId);

    let lastReadTimestamp = 0;

    try {

      lastReadTimestamp = DateTime.fromISO(chatUser.lastRead.endsWith('Z')
        ? chatUser.lastRead : `${chatUser.lastRead}Z`).toSeconds();

    } catch (error) {}

    return {
      userId: chatUser.userId,
      name: user ? `${user.firstName} ${user.lastName}` : '-',
      role: chatUser.role,
      lastReadTimestamp,
      user: user
    };
  }

  private prepareMessage = (message: ChatMessage): ChatMessageViewModel => {

    const user = this.users.find(user => user.id == message.userId);

    const messageViewModel: ChatMessageViewModel = {
      id: message.id,
      chatId: message.chatId,
      content: message.content,
      htmlContent: message.content.replace(/(\S+:\/\/\S+)/g, '<a href="$1" target="_blank">$1</a>'),
      userName: user ? user.id == this.user?.id
        ? this.translateService.instant('chat.you') : `${user.firstName} ${user.lastName}` : '-',
      userId: message.userId,
      status: 'status' in message && message['status'] ? message['status'] as string : ''
    };

    try {

      messageViewModel.createdOn = DateTime.fromISO(message.createdOn.endsWith('Z')
        ? message.createdOn : `${message.createdOn}Z`);

      messageViewModel.createdOnTimestamp = messageViewModel.createdOn.toSeconds();

    } catch (error) {}

    return messageViewModel;
  };

  protected messagesScrolled() {

    this.showScrollToBottomBtn = !!this.messagesContainer && this.messagesContainer.nativeElement.scrollTop
      < this.messagesContainer.nativeElement.scrollHeight - this.messagesContainer.nativeElement.clientHeight - 100;

    if (!this.selectedChat || !this.messagesContainer || this.messagesContainer.nativeElement.scrollTop > 100
      || this.loadingMessages || this.selectedChat.firstMessageLoaded)
      return;

    this.loadingMessages = true;

    const firstMessage = this.selectedChat.messages.length > 0 ? this.selectedChat.messages[0] : null;

    this.loadSelectedChatMessages().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loadingMessages = false)
    ).subscribe({
      next: () => {

        if (firstMessage)
          this.scrollToMessage(firstMessage.id);
      },
      error: () => this.toastService.error()
    });
  }

  protected onMessageKeydown(event: KeyboardEvent) {

    if (event.ctrlKey && event.key == 'Enter')
      this.sendMessage();
  }

  protected manageChatUsers() {

    if (!this.selectedChat)
      return;

    const modal = this.modalService.custom(ManageChatUsersModalComponent);

    modal.componentInstance.users = this.users.filter(user => user.id != this.user?.id);

    modal.componentInstance.userImages = this.userImages;

    modal.componentInstance.user = this.user;

    modal.componentInstance.chat = this.selectedChat;
  }

  protected addEmoji(event: any) {

    if (!this.selectedChat)
      return;

    if (!this.selectedChat.message)
      this.selectedChat.message = '';

    this.selectedChat.message += event.emoji.native;
  }

  protected deleteChatConfirm() {

    if (!this.selectedChat)
      return;

    this.modalService.confirm(
      'chat.delete_chat',
      'chat.delete_chat_confirm',
      {
        accept: () => this.chatApiService.deleteChat(this.selectedChat!.id).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          error: () => this.toastService.error()
        })
      }
    );
  }

  protected deleteMessageConfirm(message: ChatMessageViewModel) {

    if (!this.selectedChat || message.userId != this.user?.id || !this.selectedChat.canAdmin)
      return;

    this.modalService.confirm(
      'chat.delete_message',
      'chat.delete_message_confirm',
      {
        accept: () => this.chatApiService.deleteMessage(this.selectedChat!.id, message.id).pipe(
          takeUntilDestroyed(this.destroyRef)
        ).subscribe({
          error: () => this.toastService.error()
        })
      }
    );
  }

  protected chatLastMessageChanged(chat: ChatViewModel) {

    chat.lastMessageUserName = chat.messages.length > 0 ? chat.messages[chat.messages.length - 1].userName : '-';
    chat.lastMessageContent = chat.messages.length > 0 ? chat.messages[chat.messages.length - 1].content : '-';
    chat.lastMessageOwn = chat.messages.length > 0 ? chat.messages[chat.messages.length - 1].userId == this.user?.id : false;
    chat.lastMessageCreatedOn = chat.messages.length > 0 ? chat.messages[chat.messages.length - 1].createdOn : undefined;
    chat.lastMessageCreatedOnTimestamp = chat.messages.length > 0 ? chat.messages[chat.messages.length - 1].createdOnTimestamp : undefined;
  }

  protected updateUsersPresenceInfo(presenceInfoList: PresenceInfo[]) {

    for (const user of this.users) {

      const presenceInfo = presenceInfoList.find(presenceInfo => presenceInfo.username == user.username);

      this.userPresenceStatus[user.id] = presenceInfo ? this.presenceService.getComputedPresenceStatus(presenceInfo) : null;
    }
  }

  protected readonly call = (number: string) => this.phoneService.call(number);

  @HostListener('document:click', ['$event'])
  protected onClick(event: any) {

    if (!getParentByIdRecursive(event.target, 'emoji_btn')
      && !getParentByClassRecursive(event.target, 'emoji-mart'))
      this.showEmojiPicker = false;
  }
}
