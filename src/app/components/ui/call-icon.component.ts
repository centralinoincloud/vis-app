import {Component, computed, input, InputSignal, Signal} from '@angular/core';
import {CallOutcome} from "../../models/call-outcome";
import {CallType} from "../../models/call-type";

@Component({
  selector: 'ui-call-icon',
  standalone: true,
  template: `
    <img [src]="src()" />
  `
})
export class CallIconComponent {

  readonly type: InputSignal<CallType> = input.required<CallType>();

  readonly outcome: InputSignal<CallOutcome | undefined> = input<CallOutcome | undefined>();

  protected readonly src: Signal<string> = computed<string>(() => {

    const outcome = this.outcome();

    switch (this.type()) {

      case CallType.Incoming:

        switch (outcome) {

          case CallOutcome.Missed:
            return '/calls/missed.png';

          case CallOutcome.Rejected:
            return '/calls/rejected.png';

          case CallOutcome.Transferred:
            return '/calls/transferred.png';

          default:
            return '/calls/incoming.png';
        }

      case CallType.Outgoing:

        switch (outcome) {

          case CallOutcome.Busy:
          case CallOutcome.Unassigned:
            return '/calls/busy_unassigned.png';

          case CallOutcome.NotAnswered:
            return '/calls/not_answered.png';

          default:
            return '/calls/outgoing.png';
        }
    }
  });
}
