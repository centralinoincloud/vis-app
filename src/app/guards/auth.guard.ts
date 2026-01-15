import {CanActivateChildFn, CanActivateFn, GuardResult, Router} from "@angular/router";
import {inject} from "@angular/core";
import {AuthService} from "../services/auth.service";

export const authGuard: CanActivateFn | CanActivateChildFn = (): GuardResult =>
  inject(AuthService).isLoggedIn() ? true : inject(Router).createUrlTree(['/auth']);
