import {effect, Injectable, Signal, signal, WritableSignal} from "@angular/core";
import {Breakpoint} from "../models/breakpoint";
import {getInsets, Insets} from "tauri-plugin-safe-area-insets";

const BREAKPOINTS: Map<Breakpoint, number> = new Map([
  ['xs', 0],
  ['sm', 576],
  ['md', 768],
  ['lg', 992],
  ['xl', 1200],
  ['xxl', 1400]
]);

@Injectable({
  providedIn: 'root'
})
export class LayoutService {

  private readonly _breakpoint: WritableSignal<Breakpoint> = signal<Breakpoint>('md');

  private readonly _showDebug: WritableSignal<boolean> = signal<boolean>(false);

  private readonly insets: WritableSignal<Insets | null> = signal<Insets | null>(null);

  constructor() {

    effect(() => {

      const insets = this.insets();

      const root: HTMLElement = document.querySelector(':root')!;

      for (const direction of ['top', 'right', 'bottom', 'left'])
        root.style.setProperty(`--safe-area-inset-${direction}`, `${(insets as any)[direction]}px`);
    });
  }

  get breakpoint(): Signal<Breakpoint> {
    return this._breakpoint.asReadonly();
  }

  get showDebug(): Signal<boolean> {
    return this._showDebug.asReadonly();
  }

  updateBreakpoint() {

    let breakpoint: Breakpoint = 'xs';

    for (const key of BREAKPOINTS.keys())
      if (window.innerWidth >= BREAKPOINTS.get(key)!)
        breakpoint = key;

    this._breakpoint.set(breakpoint);
  }

  readonly breakpointUp: (breakpoint: Breakpoint) => boolean = breakpoint =>
    BREAKPOINTS.get(this._breakpoint())! >= BREAKPOINTS.get(breakpoint)!;

  readonly setShowDebug: (value: boolean) => void = value => this._showDebug.set(value);

  readonly updateInsets: () => Promise<void> = async () => this.insets.set(await getInsets());
}
