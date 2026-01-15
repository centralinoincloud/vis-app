import {HttpEvent, HttpHandlerFn, HttpInterceptorFn, HttpRequest} from '@angular/common/http';
import {Observable} from "rxjs";
import {inject} from "@angular/core";
import {AuthTokenService} from "../services/auth-token.service";

export const authInterceptor: HttpInterceptorFn = (request: HttpRequest<unknown>, next: HttpHandlerFn)
  : Observable<HttpEvent<unknown>> => {

  if (!request.headers.has('Authorization') && request.headers.get('X-No-Authorization') != 'true') {

    const token = inject(AuthTokenService).token();

    if (token)
      return next(request.clone({ headers: request.headers.set('Authorization', token) }));
  }

  return next(request);
};
