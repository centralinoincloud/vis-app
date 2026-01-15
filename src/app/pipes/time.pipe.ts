import {Pipe, PipeTransform} from '@angular/core';
import {DateTime} from "luxon";

@Pipe({
  name: 'time',
  standalone: true
})
export class TimePipe implements PipeTransform {

  readonly transform: (value: (number | null | undefined)) => string =
      value => DateTime.fromSeconds(value ?? 0, { zone: 'UTC' })
        .toFormat((value ?? 0) < 3600 ? 'mm:ss' : 'HH:mm:ss');
}
