import {Component, effect} from '@angular/core';
import {ContactViewModel} from "../models/contact-view-model";
import {CacheService} from "../services/cache.service";
import {ContactsViewComponent} from "./ui/contacts-view.component";
import {ContactViewModelType} from "../models/contact-view-model-type";
import {color, initials} from "../common/text-utils";
import {faBolt} from "@fortawesome/free-solid-svg-icons";

@Component({
  standalone: true,
  imports: [
    ContactsViewComponent
  ],
  template: `
    <ui-contacts-view [items]="items" [title]="'speed_dials.speed_dials'" [icon]="fasBolt" />
  `,
  host: {'view': 'speed-dials'}
})
export class SpeedDialsComponent {

  protected readonly fasBolt = faBolt;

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
