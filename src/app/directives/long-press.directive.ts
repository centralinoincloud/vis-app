import {DestroyRef, Directive, ElementRef, EventEmitter, input, InputSignal, OnInit, Output} from '@angular/core';
import {mergeMap, first, fromEvent, merge, timer} from "rxjs";
import {map} from "rxjs/operators";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";

@Directive({
  selector: '[longPress]',
  standalone: true
})
export class LongPressDirective implements OnInit {

  readonly threshold: InputSignal<number> = input<number>(500);

  @Output() protected readonly shortPress: EventEmitter<any> = new EventEmitter<any>();

  @Output() protected readonly longPress: EventEmitter<any> = new EventEmitter<any>();

  constructor(private readonly elementRef: ElementRef,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    fromEvent(this.elementRef.nativeElement, 'mousedown').pipe(
      takeUntilDestroyed(this.destroyRef),
      mergeMap(() => merge(
          timer(this.threshold()).pipe(
            map(() => true)
          ),
          fromEvent(this.elementRef.nativeElement, 'mouseup').pipe(
            map(() => false)
          )
        ).pipe(
          first()
        )
      )
    ).subscribe({
      next: long => long ? this.longPress.emit() : this.shortPress.emit()
    });
  }
}
