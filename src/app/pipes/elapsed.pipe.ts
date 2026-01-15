import {Pipe, PipeTransform} from '@angular/core';
import {DateTime} from "luxon";
import {interval, Observable} from "rxjs";
import {map} from "rxjs/operators";

@Pipe({
  name: 'elapsed',
  standalone: true
})
export class ElapsedPipe implements PipeTransform {

  readonly transform: (value: number) => Observable<number> =
      value => interval(1000).pipe(map(() => Math.round(DateTime.now().toSeconds() - value)));
}
