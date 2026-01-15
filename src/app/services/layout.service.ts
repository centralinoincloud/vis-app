import {Injectable, Signal, signal, WritableSignal} from "@angular/core";
import {Breakpoint} from "../models/breakpoint";

@Injectable({
  providedIn: 'root'
})
export class LayoutService {

  private readonly _breakpoint: WritableSignal<Breakpoint> = signal<Breakpoint>('md');

  private readonly _showDebug: WritableSignal<boolean> = signal<boolean>(false);

  private readonly breakpoints: Map<Breakpoint, number> = new Map([
    ['xs', 0],
    ['sm', 576],
    ['md', 768],
    ['lg', 992],
    ['xl', 1200],
    ['xxl', 1400]
  ]);

  get breakpoint(): Signal<Breakpoint> {
    return this._breakpoint.asReadonly();
  }

  get showDebug(): Signal<boolean> {
    return this._showDebug.asReadonly();
  }

  updateBreakpoint() {

    let breakpoint: Breakpoint = 'xs';

    for (const key of this.breakpoints.keys())
      if (window.innerWidth >= this.breakpoints.get(key)!)
        breakpoint = key;

    this._breakpoint.set(breakpoint);
  }

  readonly breakpointUp: (breakpoint: Breakpoint) => boolean = breakpoint =>
    this.breakpoints.get(this._breakpoint())! >= this.breakpoints.get(breakpoint)!;

  readonly setShowDebug: (value: boolean) => void = value => this._showDebug.set(value);
}
