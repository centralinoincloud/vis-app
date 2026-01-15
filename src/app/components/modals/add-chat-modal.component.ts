import {
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  EventEmitter,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import {faBan, faPenToSquare, faUserGroup} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {User} from "../../models/user";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {TranslateModule} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {ModalComponent} from "../ui/modal.component";

@Component({
  standalone: true,
  imports: [
    FontAwesomeModule,
    TranslateModule,
    FormsModule,
    ModalComponent
  ],
  template: `
    <ui-modal #modal [title]="'chat.new_chat' | translate" [icon]="fasPenToSquare">
      <modal-body>
        <div class="p-3">
          <input [(ngModel)]="search" (input)="filterUsers()" type="text"
                 class="form-control" placeholder="{{ 'common.search' | translate }}"/>
        </div>
        <div class="overflow-y-auto" style="max-height: 60vh;">
          <div class="d-flex align-items-center clickable px-3 py-2" (click)="addGroup()">
            <div class="d-flex align-items-center justify-content-center rounded-circle bg-primary me-3"
                 style="height: 32px; width: 32px;">
              <fa-icon [icon]="fasUserGroup" style="font-size: 12px;" />
            </div>
            <p class="m-0">{{ 'chat.new_group' | translate }}</p>
          </div>
          @for (user of filteredUsers; track user.id) {
            <div (click)="modal.close(user)" class="d-flex align-items-center clickable px-3 py-2 border-top">
              <img [src]="userImages[user.id]" class="rounded-circle border me-3" style="height: 32px; width: 32px;"/>
              <p class="m-0">{{ user.firstName }} {{ user.lastName }}</p>
            </div>
          }
        </div>
      </modal-body>
      <modal-footer>
        <div class="px-3 py-2">
          <button class="btn btn-secondary" (click)="modal.dismiss()">
            <fa-icon [icon]="fasBan" class="me-2" />
            <span>{{ 'common.cancel' | translate }}</span>
          </button>
        </div>
      </modal-footer>
    </ui-modal>
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
export class AddChatModalComponent implements OnInit, OnChanges {

  @ViewChild('modal') protected readonly modal?: ModalComponent;

  users!: User[];

  userImages!: { [key: number]: string };

  protected search: string = '';

  protected filteredUsers: User[] = [];

  @Output() protected readonly onAddGroup: EventEmitter<void> = new EventEmitter<void>();

  protected readonly fasBan: IconDefinition = faBan;
  protected readonly fasUserGroup: IconDefinition = faUserGroup;
  protected readonly fasPenToSquare: IconDefinition = faPenToSquare;

  ngOnInit() {
    this.filterUsers();
  }

  ngOnChanges(changes: SimpleChanges) {

    if ('users' in changes)
      this.filterUsers();
  }

  protected filterUsers() {

    let filteredUsers = this.users;

    if (this.search.trim())
      filteredUsers = filteredUsers.filter(user =>
        user.firstName.toLowerCase().includes(this.search.trim().toLowerCase())
        || user.lastName.toLowerCase().includes(this.search.trim().toLowerCase()))

    this.filteredUsers = filteredUsers;
  }

  protected addGroup() {
    this.onAddGroup.emit();
    this.modal?.dismiss();
  }
}
