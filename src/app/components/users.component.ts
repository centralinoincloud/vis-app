import {Component, computed, DestroyRef, OnInit, Signal, ViewChild} from '@angular/core';
import {ContactViewModel} from "../models/contact-view-model";
import {CacheService} from "../services/cache.service";
import {ContactsViewComponent} from "./ui/contacts-view.component";
import {ContactViewModelType} from "../models/contact-view-model-type";
import {DEFAULT_USER_IMAGE} from "../services/user-api.service";
import {ActivatedRoute} from "@angular/router";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {color, initials} from "../common/text-utils";
import {faUsers} from "@fortawesome/free-solid-svg-icons";

@Component({
  standalone: true,
  imports: [
    ContactsViewComponent
  ],
  template: `
    <ui-contacts-view #contactsView [items]="items()" [title]="'users.users'" [icon]="fasUsers" />
  `
})
export class UsersComponent implements OnInit {

  @ViewChild(ContactsViewComponent) protected readonly contactView?: ContactsViewComponent;

  protected readonly fasUsers = faUsers;

  protected readonly items: Signal<ContactViewModel[]> = computed<ContactViewModel[]>(() => [
    ...this.cacheService.users().map(user => ({
      id: `user_${user.id}`,
      name: `${user.firstName} ${user.lastName}`,
      type: ContactViewModelType.User,
      initials: initials(`${user.firstName} ${user.lastName}`),
      color: color(`${user.firstName} ${user.lastName}`),
      userId: user.id,
      mobile: user.mobilePhone,
      email: user.email,
      line: user.mainLineNumber?.toString(),
      username: user.username,
      imageUrl: user.imageUrl ?? DEFAULT_USER_IMAGE
    }))
  ]);

  constructor(private readonly cacheService: CacheService,
              private readonly activatedRoute: ActivatedRoute,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.activatedRoute.queryParams.pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: queryParams => {

        let item: ContactViewModel | undefined;

        if ('userId' in queryParams && queryParams['userId']) {
          item = this.items().find(item => item.userId == queryParams['userId']);
        } else if ('lineId' in queryParams && queryParams['lineId']) {
          item = this.items().find(item => item.lineId == queryParams['lineId']);
        }

        if (item)
          setTimeout(() => this.contactView?.selectItem(item), 100);
      }
    });
  }
}
