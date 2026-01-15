import {Injectable, Signal, signal, WritableSignal} from '@angular/core';
import {Line} from "../models/line";
import {User} from "../models/user";
import {ContactApiService} from "./contact-api.service";
import {UserApiService} from "./user-api.service";
import {LineApiService} from "./line-api.service";
import {firstValueFrom, forkJoin, of} from "rxjs";
import {catchError, map} from "rxjs/operators";
import {Contact} from "../models/contact";
import {SpeedDial} from "../models/speed-dial";
import {SpeedDialApiService} from "./speed-dial-api.service";
import {DepartmentApiService} from "./department-api.service";
import {Department} from "../models/department";
import {NumberInfo} from "../models/number-info";
import {NumberType} from "../models/number-type";
import {NumberParentType} from "../models/number-parent-type";
import { comparePhoneNumbers } from '../common/phone-number-utils';

@Injectable({
  providedIn: 'root'
})
export class CacheService {

  private readonly _contacts: WritableSignal<Contact[]> = signal<Contact[]>([]);

  private readonly _users: WritableSignal<User[]> = signal<User[]>([]);

  private readonly _lines: WritableSignal<Line[]> = signal<Line[]>([]);

  private readonly _departments: WritableSignal<Department[]> = signal<Department[]>([]);

  private readonly _speedDials: WritableSignal<SpeedDial[]> = signal<SpeedDial[]>([]);

  constructor(private readonly contactApiService: ContactApiService,
              private readonly userApiService: UserApiService,
              private readonly lineApiService: LineApiService,
              private readonly departmentApiService: DepartmentApiService,
              private readonly speedDialApiService: SpeedDialApiService) {}

  get contacts(): Signal<Contact[]> {
    return this._contacts.asReadonly();
  }

  get users(): Signal<User[]> {
    return this._users.asReadonly();
  }

  get lines(): Signal<Line[]> {
    return this._lines.asReadonly();
  }

  get departments(): Signal<Department[]> {
    return this._departments.asReadonly();
  }

  get speedDials(): Signal<SpeedDial[]> {
    return this._speedDials.asReadonly();
  }

  readonly reloadContacts: () => Promise<void> = async () =>
    this._contacts.set(await firstValueFrom(this.contactApiService.getAllContacts()
      .pipe(map(result => result.element ?? []))));

  async reloadUsers() {

    const users = await firstValueFrom(this.userApiService.getUsers());

    for (const user of this._users().filter(user => user.imageUrl)) {

      const newUser = users.find(newUser => newUser.id == user.id);

      if (newUser && user.image == newUser.image) {
        newUser.imageUrl = user.imageUrl;
      } else {
        URL.revokeObjectURL(user.imageUrl!);
      }
    }

    this._users.set(users);

    firstValueFrom(forkJoin([
      ...this._users().filter(user => user.image && !user.imageUrl)
        .map(user => this.userApiService.getUserImage(user.id).pipe(
          map(image => ({ userId: user.id, image })),
          catchError(() => of({ userId: user.id, image: undefined }))
        ))]
    )).then((usersImages: { userId: number, image?: Blob }[]) =>
      this._users.update(users => users.map(user => {

        const userImage = usersImages
          .find(userImage => userImage.userId == user.id);

        if (userImage?.image)
          user.imageUrl = URL.createObjectURL(userImage.image);

        return user;
      })));
  };

  readonly reloadLines: () => Promise<void> = async () =>
    this._lines.set((await firstValueFrom(this.lineApiService.getLines()))
      .sort((a, b) => a.number > b.number ? 1 : -1));

  readonly reloadDepartments: () => Promise<void> = async () =>
    this._departments.set((await firstValueFrom(this.departmentApiService.getDepartments()))
      .sort((a, b) => a.name > b.name ? 1 : -1));

  readonly reloadSpeedDials: () => Promise<void> = async () =>
    this._speedDials.set(await firstValueFrom(this.speedDialApiService.getSpeedDials()));

  getNumberInfo(number: string): NumberInfo | null {

    const user = this._users().find(user =>
      number == user.mainLineNumber || comparePhoneNumbers(number, user.mobilePhone));

    if (user)
      return {
        name: `${user.firstName} ${user.lastName}`,
        type: number == user.mainLineNumber ? NumberType.Line : NumberType.Mobile,
        parentType: NumberParentType.User,
        parentId: user.id,
        imageUrl: user.imageUrl
      };

    const line = this._lines().find(line => number == line.number.toString());

    if (line)
      return {
        name: line.name,
        type: NumberType.Line,
        parentType: NumberParentType.Line,
        parentId: line.id
      };

    const department = this._departments()
      .find(department => number == department.answeringNumber);

    if (department)
      return {
        name: department.name,
        type: NumberType.Department,
        parentType: NumberParentType.Department,
        parentId: department.id
      };

    const contact = this._contacts().find(contact =>
      (contact.phone && comparePhoneNumbers(number, contact.phone))
      || (contact.phone2 && comparePhoneNumbers(number, contact.phone2))
      || (contact.mobile && comparePhoneNumbers(number, contact.mobile)));

    if (contact)
      return {
        name: contact.name,
        type: contact.mobile && comparePhoneNumbers(number, contact.mobile) ? NumberType.Mobile : NumberType.Phone,
        parentType: NumberParentType.Contact,
        parentId: contact.id
      };

    return null;
  }

  clear() {

    for (const user of this._users())
      if (user.imageUrl)
        URL.revokeObjectURL(user.imageUrl);

    this._contacts.set([]);
    this._users.set([]);
    this._lines.set([]);
    this._departments.set([]);
    this._speedDials.set([]);
  }
}
