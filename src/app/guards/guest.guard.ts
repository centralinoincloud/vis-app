import {CanActivateChildFn, CanActivateFn, GuardResult, Router} from "@angular/router";
import {inject} from "@angular/core";
import {AuthService} from "../services/auth.service";

export const guestGuard: CanActivateFn | CanActivateChildFn = (): GuardResult =>
  inject(AuthService).isLoggedIn() ? inject(Router).createUrlTree(['/']) : true;
