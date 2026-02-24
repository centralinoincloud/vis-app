import {AfterViewInit, Component, CUSTOM_ELEMENTS_SCHEMA, HostListener, ViewChild} from '@angular/core';
import {User} from "../../models/user";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faBan, faPlus, faTrash, faUserGroup} from "@fortawesome/free-solid-svg-icons";
import {NgSelectComponent, NgSelectModule} from "@ng-select/ng-select";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    NgSelectModule,
    NgbTooltip,
    FormsModule,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="'chat.new_group' | translate" [icon]="fasUserGroup">
      <modal-body>
        <div class="p-3">
          <div class="d-flex align-items-center">
            <div class="flex-grow-1 me-3">
              <ng-select [appendTo]="'body'" #select [(ngModel)]="userToAdd" labelForId="chat_user_to_add"
                         placeholder="{{ 'chat.select_user' | translate }}">
                @for (user of users; track user.id) {
                  <ng-option [value]="user">
                    <img [src]="userImages[user.id]" class="rounded-circle border me-3" style="height: 32px; width: 32px;" />
                    <span>{{ user.firstName }} {{ user.lastName }}</span>
                  </ng-option>
                }
              </ng-select>
            </div>
            <button class="btn btn-primary rounded-circle" (click)="addUser()"
                    [disabled]="!userToAdd || selectedUsers.length >= 9" [triggers]="'hover'"
                    [ngbTooltip]="'common.add' | translate" [placement]="'top'" [container]="'body'">
              <fa-icon [icon]="fasPlus" />
            </button>
          </div>
          <div class="border-top pt-3 mt-3 overflow-auto" style="max-height: 60vh;">
            <div class="mb-3">
              <span class="fw-bold">{{ 'users.users' | translate }}</span>
              <span>: {{ selectedUsers.length + 1 }}</span>
            </div>
            @if (user) {
              <div class="d-flex align-items-center me-3">
                <img [src]="userImages[user.id]" class="rounded-circle border me-2"
                     style="width: 32px; height: 32px;" />
                <span>{{ user.firstName }} {{ user.lastName }}</span>
              </div>
            }
            @for (selectedUser of selectedUsers; track selectedUser.id) {
              <div class="d-flex align-items-center justify-content-between mt-3">
                <div class="d-flex align-items-center me-3">
                  <img [src]="userImages[selectedUser.id]"
                       class="rounded-circle border me-2" style="width: 32px; height: 32px;" />
                  <span>{{ selectedUser.firstName }} {{ selectedUser.lastName }}</span>
                </div>
                <button class="btn btn-warning rounded-circle" (click)="removeUser(selectedUser)"
                        [ngbTooltip]="'common.remove' | translate" [triggers]="'hover'" [placement]="'top'" [container]="'body'">
                  <fa-icon [icon]="fasTrash" />
                </button>
              </div>
            }
          </div>
        </div>
      </modal-body>
      <modal-footer>
        <div class="d-flex align-items-center justify-content-between px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.dismiss()">
            <fa-icon [icon]="fasBan" class="me-2" />
            <span>{{ 'common.cancel' | translate }}</span>
          </button>
          <button class="btn btn-primary"
                  (click)="modal.close(selectedUsers)" [disabled]="selectedUsers.length == 0">
            <fa-icon [icon]="fasPlus" class="me-2" />
            <span>{{ 'common.add' | translate }}</span>
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class AddChatGroupModalComponent implements AfterViewInit {

  @ViewChild('select') protected readonly select?: NgSelectComponent;

  users!: User[];

  userImages!: { [key: number]: string };

  user!: User | null;

  protected userToAdd: User | null = null;

  protected selectedUsers: User[] = [];

  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasPlus: IconDefinition = faPlus;
  protected readonly fasTrash: IconDefinition = faTrash;
  protected readonly fasUserGroup: IconDefinition = faUserGroup;

  ngAfterViewInit() {
    this.select?.focus();
  }

  protected addUser() {

    if (!this.userToAdd || this.selectedUsers.length >= 9)
      return;

    this.selectedUsers.push(this.userToAdd);

    this.users = this.users.filter(user => user.id != this.userToAdd!.id);

    this.userToAdd = null;

    this.select?.focus();
  }

  protected removeUser(user: User) {

    this.users.push(user);

    this.selectedUsers = this.selectedUsers.filter(selectedUser => selectedUser.id != user.id);

    this.users = this.users.sort((a, b) => `${a.firstName}${a.lastName}` > `${b.firstName}${b.lastName}` ? 1 : -1);
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent) {

    if (event.key == 'Enter' && (event as any).target.id == 'chat_user_to_add')
      this.addUser();
  }
}
