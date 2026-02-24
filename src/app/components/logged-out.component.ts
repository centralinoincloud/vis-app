import {Component} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";
import {RouterLink} from "@angular/router";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {faRightToBracket} from "@fortawesome/free-solid-svg-icons";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";

@Component({
  standalone: true,
  imports: [
    TranslateModule,
    RouterLink,
    FontAwesomeModule
  ],
  template: `
    <div class="d-flex flex-column align-items-center text-center">
      <div class="alert alert-success mb-4" role="alert">
        {{ 'auth.logged_out_message' | translate }}
      </div>
      <a [routerLink]="['/auth', 'login']" class="btn btn-primary">
        <fa-icon [icon]="fasRightToBracket" class="me-2" />
        <span>{{ 'auth.go_to_login' | translate }}</span>
      </a>
    </div>
  `
})
export class LoggedOutComponent {
  protected readonly fasRightToBracket: IconDefinition = faRightToBracket;
}
