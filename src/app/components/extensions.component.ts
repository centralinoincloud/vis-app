import {Component, computed, Signal, ViewChild} from '@angular/core';
import {ContactViewModel} from "../models/contact-view-model";
import {CacheService} from "../services/cache.service";
import {ContactsViewComponent} from "./ui/contacts-view.component";
import {ContactViewModelType} from "../models/contact-view-model-type";
import {DEFAULT_USER_IMAGE} from "../services/user-api.service";
import {Line} from "../models/line";
import {User} from "../models/user";
import {color, initials} from "../common/text-utils";
import {TranslateModule} from "@ngx-translate/core";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {faHashtag} from "@fortawesome/free-solid-svg-icons";

@Component({
  standalone: true,
  imports: [
    ContactsViewComponent,
    TranslateModule,
    FontAwesomeModule
  ],
  template: `
    <div class="d-flex flex-column h-100">
      <div class="d-flex align-items-center border-bottom">
        <fa-icon [icon]="fasHashtag" class="d-block text-center fs-5 mw-4 ms-3" />
        <div class="flex-grow-1 text-truncate user-select-none fw-semibold w-0 p-3">
          {{ 'extensions.extensions' | translate }}
        </div>
      </div>
      <ui-contacts-view #contactsView [items]="items()" class="flex-grow-1 minh-0" />
    </div>
  `
})
export class ExtensionsComponent {

  @ViewChild('contactsView') contactsViewComponent?: ContactsViewComponent;

  protected readonly fasHashtag = faHashtag;

  protected readonly items: Signal<ContactViewModel[]> = computed(() => {
    const users = this.cacheService.users();
    const lines = this.cacheService.lines();
    return lines
      .map(line => this.getLineContactViewModel(line, users))
      .sort((a, b) => a.name > b.name ? 1 : -1);
  });

  constructor(private readonly cacheService: CacheService) {}

  private getLineContactViewModel(line: Line, users: User[]): ContactViewModel {

    const user = users.find(user => user.mainLineNumber == line.number.toString());

    return {
      id: `line_${line.id}`,
      name: user ? `${line.number} - ${user.firstName} ${user.lastName}` : `${line.number} - ${line.name}`,
      type: user ? ContactViewModelType.User : ContactViewModelType.Line,
      initials: initials(user ? `${user.firstName} ${user.lastName}` : line.name),
      color: color(user ? `${user.firstName} ${user.lastName}` : line.name),
      userId: user?.id,
      lineId: line.id,
      mobile: user?.mobilePhone,
      email: user?.email,
      line: line.number.toString(),
      username: user?.username,
      imageUrl: user ? user.imageUrl ?? DEFAULT_USER_IMAGE : undefined
    };
  }
}
