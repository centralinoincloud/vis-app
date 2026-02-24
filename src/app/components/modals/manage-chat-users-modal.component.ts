import {AfterViewInit, Component, CUSTOM_ELEMENTS_SCHEMA, DestroyRef, ViewChild} from '@angular/core';
import {User} from "../../models/user";
import {ChatViewModel} from "../../models/chat-view-model";
import {ChatUserRole} from "../../models/chat-user-role";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faPlus, faSpinner, faTrash, faUsers} from "@fortawesome/free-solid-svg-icons";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {ChatApiService} from "../../services/chat-api.service";
import {ToastService} from "../../services/toast.service";
import {finalize} from "rxjs";
import {ChatUserViewModel} from "../../models/chat-user-view-model";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {NgSelectComponent, NgSelectModule} from "@ng-select/ng-select";
import {FormsModule} from "@angular/forms";
import {SpinnersComponent} from "../ui/spinners.component";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {KeyValuePipe} from "@angular/common";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    NgSelectModule,
    FormsModule,
    SpinnersComponent,
    NgbTooltip,
    KeyValuePipe,
    ModalComponent
  ],
  template: `
    <ui-modal [title]="'chat.manage_users' | translate" [icon]="fasUsers" [footer]="false">
      <modal-body>
        <div class="p-3">
          <div class="d-flex align-items-center">
            <div class="flex-grow-1 me-3">
              <ng-select [appendTo]="'body'" #select [(ngModel)]="userToAdd"
                         placeholder="{{ 'chat.select_user' | translate }}"
                         [disabled]="loading || !chat || chat.otherUsers.length >= 9">
                @for (user of filteredUsers; track user.id) {
                  <ng-option [value]="user">
                    <img [src]="userImages[user.id]" class="rounded-circle border me-3" style="height: 32px; width: 32px;" />
                    <span>{{ user.firstName }} {{ user.lastName }}</span>
                  </ng-option>
                }
              </ng-select>
            </div>
            <button class="btn btn-primary rounded-circle" (click)="addUser()"
                    [disabled]="loading || !userToAdd || !chat || chat.otherUsers.length >= 9"
                    [ngbTooltip]="'common.add' | translate" [triggers]="'hover'" [placement]="'top'" [container]="'body'">
              <fa-icon [icon]="addingUser ? fasSpinner : fasPlus" [animation]="addingUser ? 'spin-pulse' : undefined" />
            </button>
          </div>
          <div class="border-top pt-3 mt-3 overflow-auto" style="max-height: 60vh;">
            <div class="mb-3">
              <span class="fw-bold">{{ 'users.users' | translate }}</span>
              @if (chat) {
                <span>: {{ chat.otherUsers.length + 1 }}</span>
              }
            </div>
            @if (user) {
              <div class="d-flex align-items-center justify-content-between">
                <div class="d-flex align-items-center">
                  <img [src]="userImages[user.id]"
                       class="rounded-circle border me-2" style="width: 32px; height: 32px;" />
                  <span>{{ user.firstName }} {{ user.lastName }}</span>
                </div>
                @if (chat && chat.otherUsers.length > 1) {
                  <span>{{ 'chat.roles.admin' | translate }}</span>
                }
              </div>
            }
            @for (chatUser of chat?.otherUsers; track chatUser.userId) {
              <div class="d-flex align-items-center justify-content-between mt-3">
                <div class="flex-grow-1 d-flex align-items-center me-3">
                  <img [src]="userImages[chatUser.userId]" class="rounded-circle border me-2"
                       style="width: 32px; height: 32px;" />
                  <span>{{ chatUser.name }}</span>
                </div>
                @if (chat && chat.otherUsers.length > 1) {
                  <div class="d-flex align-items-center">
                    @if (updatingUserId == chatUser.userId) {
                      <div class="me-3">
                        <ui-spinners />
                      </div>
                    } @else {
                      <ng-select [appendTo]="'body'" [ngModel]="chatUser.role" class="me-3" style="min-width: 150px;"
                                 [clearable]="false" (change)="updateUser(chatUser, $event)" [disabled]="loading">
                        @for (role of roles | keyvalue: null; track role.value) {
                          <ng-option [value]="role.value">{{ 'chat.roles.' + role.key.toLowerCase() | translate }}</ng-option>
                        }
                      </ng-select>
                    }
                    <button class="btn btn-warning rounded-circle" (click)="removeUser(chatUser)" [disabled]="loading"
                            [ngbTooltip]="'common.remove' | translate" [triggers]="'hover'" [placement]="'top'" [container]="'body'">
                      <fa-icon [icon]="removingUserId == chatUser.userId ? fasSpinner : fasTrash"
                               [animation]="removingUserId == chatUser.userId ? 'spin-pulse' : undefined" />
                    </button>
                  </div>
                }
              </div>
            }
          </div>
        </div>
      </modal-body>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class ManageChatUsersModalComponent implements AfterViewInit {

  @ViewChild('select') protected readonly select?: NgSelectComponent;

  users!: User[];

  userImages!: { [key: number]: string };

  user!: User | null;

  chat!: ChatViewModel | null;

  protected loading: boolean = false;

  protected addingUser: boolean = false;

  protected userToAdd: User | null = null;

  protected updatingUserId: number | null = null;

  protected removingUserId: number | null = null;

  protected readonly roles = ChatUserRole;

  protected readonly fasPlus: IconDefinition = faPlus;
  protected readonly fasTrash: IconDefinition = faTrash;
  protected readonly fasSpinner: IconDefinition = faSpinner;
  protected readonly fasUsers: IconDefinition = faUsers;

  constructor(private readonly chatApiService: ChatApiService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {}

  ngAfterViewInit() {
    this.select?.focus();
  }

  protected get filteredUsers(): User[] {
    return this.users.filter(user => !this.chat?.otherUsers.find(chatUser => chatUser.userId == user.id))
      .sort((a, b) => `${a.firstName}${a.lastName}` > `${b.firstName}${b.lastName}` ? 1 : -1);
  }

  protected addUser() {

    if (this.loading || !this.userToAdd || !this.chat || this.chat?.otherUsers.length >= 9)
      return;

    this.loading = true;

    this.addingUser = true;

    this.chatApiService.addChatUser(this.chat.id, this.userToAdd.id).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.addingUser = false;
        this.loading = false;
      })
    ).subscribe({
      next: () => this.userToAdd = null,
      error: () => this.toastService.error()
    });
  }

  protected updateUser(chatUser: ChatUserViewModel, role: ChatUserRole) {

    if (this.loading || !this.chat)
      return;

    this.loading = true;

    this.updatingUserId = chatUser.userId;

    this.chatApiService.updateChatUser(this.chat.id, chatUser.userId, role).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.updatingUserId = null;
        this.loading = false;
      })
    ).subscribe({
      error: () => this.toastService.error()
    });
  }

  protected removeUser(chatUser: ChatUserViewModel) {

    if (this.loading || !this.chat)
      return;

    this.loading = true;

    this.removingUserId = chatUser.userId;

    this.chatApiService.deleteChatUser(this.chat.id, chatUser.userId).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.removingUserId = null;
        this.loading = false;
      })
    ).subscribe({
      error: () => this.toastService.error()
    });
  }
}
