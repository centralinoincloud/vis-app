import {Component, effect} from '@angular/core';
import {ContactViewModel} from "../models/contact-view-model";
import {CacheService} from "../services/cache.service";
import {ContactsViewComponent} from "./ui/contacts-view.component";
import {ContactViewModelType} from "../models/contact-view-model-type";
import {color, initials} from "../common/text-utils";

@Component({
  standalone: true,
  imports: [
    ContactsViewComponent
  ],
  template: `
    <ui-contacts-view [items]="items" />
  `,
  host: {'view': 'speed-dials'}
})
export class SpeedDialsComponent {

  protected items: ContactViewModel[] = [];

  constructor(cacheService: CacheService) {

    effect(() => this.items = cacheService.speedDials().map(speedDial => ({
      id: `speed_dial_${speedDial.id}`,
      name: `*${speedDial.position} - ${speedDial.name}`,
      type: ContactViewModelType.SpeedDial,
      initials: initials(speedDial.name),
      color: color(speedDial.name),
      speedDialId: speedDial.id,
      phoneNumbers: [speedDial.number]
    })));
  }
}
