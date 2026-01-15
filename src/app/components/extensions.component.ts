import {Component, computed, Signal} from '@angular/core';
import {ContactViewModel} from "../models/contact-view-model";
import {CacheService} from "../services/cache.service";
import {ContactsViewComponent} from "./ui/contacts-view.component";
import {ContactViewModelType} from "../models/contact-view-model-type";
import {DEFAULT_USER_IMAGE} from "../services/user-api.service";
import {Line} from "../models/line";
import {User} from "../models/user";
import {color, initials} from "../common/text-utils";
import {TranslateService} from "@ngx-translate/core";

@Component({
  standalone: true,
  imports: [
    ContactsViewComponent
  ],
  template: `
    <ui-contacts-view [items]="items()" />
  `
})
export class ExtensionsComponent {

  protected readonly items: Signal<ContactViewModel[]> = computed(() => {

    const users = this.cacheService.users();

    const lines = this.cacheService.lines();

    const departments = this.cacheService.departments();

    return [
      {
        id: 'all_extensions',
        name: ` ${this.translateService.instant('extensions.all_extensions')}`,
        type: ContactViewModelType.Line,
        initials: '#',
        color: 'gray',
        members: lines.map(line => this.getLineContactViewModel(line, users))
      },
      ...departments
        .filter(department => department.answeringGroup && !!department.answeringNumber)
        .map(department => ({
          id: `department_${department.id}`,
          name: department.name,
          type: ContactViewModelType.Department,
          initials: initials(department.name),
          color: color(department.name),
          departmentId: department.id,
          answeringNumber: department.answeringNumber,
          members: lines.filter(line => line.departmentsNames?.includes(department.name))
            .map(line => this.getLineContactViewModel(line, users))
        }))
    ];
  });

  constructor(private readonly cacheService: CacheService,
              private readonly translateService: TranslateService) {}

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
