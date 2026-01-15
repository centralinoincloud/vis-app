import {computed, effect, Injectable, Signal} from '@angular/core';
import {ContactSearchItem} from "../models/contact-search-item";
import {CacheService} from "./cache.service";
import {NumberType} from "../models/number-type";
import {NumberParentType} from "../models/number-parent-type";
import {DEFAULT_USER_IMAGE} from "./user-api.service";
import {TauriService} from "./tauri.service";

@Injectable({
  providedIn: 'root'
})
export class SearchService {

  readonly contactSearchItems: Signal<ContactSearchItem[]> = computed<ContactSearchItem[]>(() => {

    const contacts = this.cacheService.contacts();

    const users = this.cacheService.users();

    const lines = this.cacheService.lines();

    const departments = this.cacheService.departments();

    const speedDials = this.cacheService.speedDials();

    return [
      ...contacts
        .filter(contact => contact.phone?.trim())
        .map(contact => ({
          name: contact.name,
          type: NumberType.Phone,
          parentType: NumberParentType.Contact,
          parentId: contact.id,
          number: contact.phone!,
          searchString: `${contact.name} ${contact.company}`
        })),
      ...contacts
        .filter(contact => contact.phone2?.trim())
        .map(contact => ({
          name: contact.name,
          type: NumberType.Phone,
          parentType: NumberParentType.Contact,
          parentId: contact.id,
          number: contact.phone2!,
          searchString: `${contact.name} ${contact.company}`
        })),
      ...contacts
        .filter(contact => contact.mobile?.trim())
        .map(contact => ({
          name: contact.name,
          type: NumberType.Mobile,
          parentType: NumberParentType.Contact,
          parentId: contact.id,
          number: contact.mobile!,
          searchString: `${contact.name} ${contact.company}`
        })),
      ...users
        .filter(user => user.mainLineNumber)
        .map(user => ({
          name: `${user.firstName} ${user.lastName}`,
          type: NumberType.Line,
          parentType: NumberParentType.User,
          parentId: user.id,
          number: user.mainLineNumber!.toString(),
          username: user.username,
          imageUrl: user.imageUrl ?? DEFAULT_USER_IMAGE,
          searchString: `${user.firstName} ${user.lastName}`
        })),
      ...users
        .filter(user => user.mobilePhone?.trim())
        .map(user => ({
          name: `${user.firstName} ${user.lastName}`,
          type: NumberType.Mobile,
          parentType: NumberParentType.User,
          parentId: user.id,
          number: user.mobilePhone,
          username: user.username,
          imageUrl: user.imageUrl ?? DEFAULT_USER_IMAGE,
          searchString: `${user.firstName} ${user.lastName}`
        })),
      ...lines
        .filter(line => !users.find(user => user.mainLineNumber == line.number.toString()))
        .map(line => ({
          name: line.name,
          type: NumberType.Line,
          parentType: NumberParentType.Line,
          parentId: line.id,
          number: line.number.toString(),
          searchString: line.name
        })),
      ...departments
        .filter(department => department.answeringGroup && !!department.answeringNumber)
        .map(department => ({
          name: department.name,
          type: NumberType.Department,
          parentType: NumberParentType.Department,
          parentId: department.id,
          number: department.answeringNumber!,
          searchString: department.name
        })),
      ...speedDials.map(speedDial => ({
        name: `*${speedDial.position} - ${speedDial.name}`,
        type: NumberType.Phone,
        parentType: NumberParentType.SpeedDial,
        parentId: speedDial.id,
        number: speedDial.number,
        searchString: speedDial.name
      }))
    ].sort((a, b) => a.name > b.name ? 1 : -1);
  });

  constructor(private readonly cacheService: CacheService,
              private readonly tauriService: TauriService) {

    if (!tauriService.isMobile)
      effect(() => this.tauriService.emit<ContactSearchItem[]>('contact_search_items', this.contactSearchItems()));
  }
}
