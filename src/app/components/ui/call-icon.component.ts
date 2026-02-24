import {Component, computed, input, InputSignal, Signal} from '@angular/core';
import {CallOutcome} from "../../models/call-outcome";
import {CallDirection} from "../../models/call-direction";

@Component({
  selector: 'ui-call-icon',
  standalone: true,
  template: `
    <img [src]="src()" />
  `
})
export class CallIconComponent {

  readonly type: InputSignal<CallDirection> = input.required<CallDirection>();

  readonly outcome: InputSignal<CallOutcome | undefined> = input<CallOutcome | undefined>();

  protected readonly src: Signal<string> = computed<string>(() => {

    const outcome = this.outcome();

    switch (this.type()) {

      case CallDirection.Incoming:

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

      case CallDirection.Outgoing:

        switch (outcome) {

          case CallOutcome.Canceled:
            return '/calls/canceled.png';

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
