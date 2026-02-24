import {Component, computed, Signal} from '@angular/core';
import {ContactViewModel} from "../models/contact-view-model";
import {CacheService} from "../services/cache.service";
import {AuthService} from "../services/auth.service";
import {ContactsViewComponent} from "./ui/contacts-view.component";
import {ContactViewModelType} from "../models/contact-view-model-type";
import {color, initials} from "../common/text-utils";
import {faAddressBook} from "@fortawesome/free-solid-svg-icons";

@Component({
  standalone: true,
  imports: [
    ContactsViewComponent
  ],
  template: `
    <ui-contacts-view [items]="items()" [title]="'contacts.address_book'" [icon]="fasAddressBook" />
  `,
  host: {'view': 'contacts'}
})
export class ContactsComponent {

  protected readonly fasAddressBook = faAddressBook;

  protected readonly items: Signal<ContactViewModel[]> = computed<ContactViewModel[]>(() =>
    this.cacheService.contacts()
      .filter(contact => !contact.userId || contact.userId == this.authService.user()?.id || contact.isPublic)
      .map(contact => ({
        id: `contact_${contact.id}`,
        name: contact.name.trim(),
        company: contact.company,
        type: ContactViewModelType.Contact,
        initials: initials(contact.name.trim()),
        color: color(contact.name.trim()),
        contactId: contact.id,
        phoneNumbers: [
          contact.phone ?? '',
          contact.phone2 ?? ''
        ].filter(phone => phone.trim()),
        mobile: contact.mobile
      })));

  constructor(private readonly cacheService: CacheService,
              private readonly authService: AuthService) {}
}
