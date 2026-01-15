import {Pipe, PipeTransform} from '@angular/core';
import {DateTime} from "luxon";
import {TranslateService} from "@ngx-translate/core";

@Pipe({
  name: 'smartDateTime',
  standalone: true
})
export class SmartDateTimePipe implements PipeTransform {

  constructor(private readonly translateService: TranslateService) {}

  transform(value?: DateTime | string): string {

    if (!value)
      return '';

    if (typeof value == 'string')
      value = DateTime.fromISO(value);

    return value.setZone(Intl.DateTimeFormat().resolvedOptions().timeZone).toFormat(this.getFormat(value));
  }

  private getFormat(value: DateTime): string {

    const now: DateTime = DateTime.now();

    if (value.year != now.year)
      return 'dd/MM/yyyy HH:mm';

    if (value.weekNumber != now.weekNumber)
      return 'dd/MM HH:mm';

    if (value.day != now.day)
      return `'${this.translateService.instant(`weekdays.${value.weekday}`)}' HH:mm`;

    return 'HH:mm';
  }
}
