import {AppComponent} from "./app/components/app.component";
import {bootstrapApplication} from "@angular/platform-browser";
import {provideRouter} from "@angular/router";
import {ErrorHandler, provideZoneChangeDetection} from "@angular/core";
import {provideHttpClient, withFetch, withInterceptors} from "@angular/common/http";
import {provideTranslateService} from "@ngx-translate/core";
import {provideTranslateHttpLoader} from "@ngx-translate/http-loader";
import {routes} from "./routes";
import {authInterceptor} from "./app/interceptors/auth.interceptor";
import * as Sentry from "@sentry/angular";
import {invoke} from "@tauri-apps/api/core";
import {getName, getVersion} from "@tauri-apps/api/app";
import {Logger} from "./logger";
import {Environment} from "./app/models/environment";
import {isMobile} from "./app/common/tauri-utils";

const logger = new Logger();

if (!isMobile) {

  logger.patchConsole();

  logger.filterConsole((_, ...data: any[]) => !data.find(item =>
    typeof item == "string" && item.match(/\[(liblinphone|belle-sip|mediastreamer|bctbx|ortp)]/)));
}

export let environment: Environment;

invoke<Environment>('get_environment')
  .then(_environment => environment = _environment);

Promise.all([
  getName(),
  getVersion(),
  invoke<boolean>('is_dev')
]).then(([name, version, isDev]) => Sentry.init({
  dsn: environment.sentryDsn,
  release: `${name}@${version}_${environment.buildHash}`,
  enabled: !isDev
})).catch(console.error);

bootstrapApplication(AppComponent, {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(
      withFetch(),
      withInterceptors([authInterceptor]),
    ),
    provideTranslateService({
      loader: provideTranslateHttpLoader({
        prefix: '/i18n/',
        suffix: '.json'
      }),
    }),
    {
      provide: ErrorHandler,
      useValue: Sentry.createErrorHandler()
    },
    [{ provide: Logger, useValue: logger }]
  ]
}).catch(console.error);
