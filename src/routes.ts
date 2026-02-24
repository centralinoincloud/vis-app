import {Routes} from "@angular/router";
import {AuthComponent} from "./app/components/auth.component";
import {guestGuard} from "./app/guards/guest.guard";
import {LoginComponent} from "./app/components/login.component";
import {ChangePasswordComponent} from "./app/components/change-password.component";
import {EnableTfaComponent} from "./app/components/enable-tfa.component";
import {CheckTfaComponent} from "./app/components/check-tfa.component";
import {ResetPasswordComponent} from "./app/components/reset-password.component";
import {LoggedOutComponent} from "./app/components/logged-out.component";
import {MainComponent} from "./app/components/main.component";
import {authGuard} from "./app/guards/auth.guard";
import {PhoneComponent} from "./app/components/phone.component";
import {ChatComponent} from "./app/components/chat.component";
import {MyProfileComponent} from "./app/components/my-profile.component";
import {ContactsComponent} from "./app/components/contacts.component";
import {SettingsComponent} from "./app/components/settings.component";
import {RecordingsComponent} from "./app/components/recordings.component";
import {VoiceMailComponent} from "./app/components/voice-mail.component";
import {NotificationComponent} from "./app/components/notification.component";
import {IncomingCallsComponent} from "./app/components/incoming-calls.component";
import {LostCallComponent} from "./app/components/lost-call.component";
import {PickupAlertComponent} from "./app/components/pickup-alert.component";
import {SpeedDialsComponent} from "./app/components/speed-dials.component";
import {ExtensionsComponent} from "./app/components/extensions.component";
import {DepartmentsComponent} from "./app/components/departments.component";
import {UsersComponent} from "./app/components/users.component";
import {FloatingComponent} from "./app/components/floating.component";
import {IvrFlowsComponent} from "./app/components/ivr-flows.component";
import {DeviceContactsComponent} from "./app/components/device-contacts.component";

export const routes: Routes = [
  {
    path: 'auth',
    component: AuthComponent,
    canActivate: [guestGuard],
    canActivateChild: [guestGuard],
    children: [
      {
        path: 'login',
        component: LoginComponent
      },
      {
        path: 'changepassword',
        component: ChangePasswordComponent
      },
      {
        path: 'enable2fa',
        component: EnableTfaComponent
      },
      {
        path: 'check2fa',
        component: CheckTfaComponent
      },
      {
        path: 'resetpassword',
        component: ResetPasswordComponent
      },
      {
        path: 'logged-out',
        component: LoggedOutComponent
      },
      {
        path: '',
        redirectTo: 'login',
        pathMatch: 'full'
      }
    ]
  },
  {
    path: '',
    component: MainComponent,
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      {
        path: 'phone',
        component: PhoneComponent
      },
      {
        path: 'chat/:id',
        component: ChatComponent
      },
      {
        path: 'chat',
        component: ChatComponent
      },
      {
        path: 'my-profile',
        component: MyProfileComponent
      },
      {
        path: 'users',
        component: UsersComponent
      },
      {
        path: 'extensions',
        component: ExtensionsComponent
      },
      {
        path: 'departments',
        component: DepartmentsComponent
      },
      {
        path: 'contacts',
        component: ContactsComponent
      },
      {
        path: 'device-contacts',
        component: DeviceContactsComponent
      },
      {
        path: 'speed-dials',
        component: SpeedDialsComponent
      },
      {
        path: 'recordings',
        component: RecordingsComponent
      },
      {
        path: 'voicemail',
        component: VoiceMailComponent
      },
      {
        path: 'ivr-flows',
        component: IvrFlowsComponent
      },
      {
        path: 'settings',
        component: SettingsComponent
      },
      {
        path: '',
        redirectTo: 'phone',
        pathMatch: 'full'
      }
    ]
  },
  {
    path: 'notification',
    component: NotificationComponent
  },
  {
    path: 'incoming-calls',
    component: IncomingCallsComponent
  },
  {
    path: 'lost-call',
    component: LostCallComponent
  },
  {
    path: 'pickup-alert',
    component: PickupAlertComponent
  },
  {
    path: 'floating',
    component: FloatingComponent
  },
  {
    path: '**',
    redirectTo: '/'
  }
];
