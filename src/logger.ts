export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Log {
  time: number;
  level: LogLevel;
  data: any[]
}

export class Logger {

  private _logs: Log[] = [];

  private readonly console = window.console;

  private logCallbacks: ((log: Log) => void)[] = [];

  private cleanupCallbacks: (() => void)[] = [];

  private clearCallbacks: (() => void)[] = [];

  private consoleFilters: ((level: LogLevel, ...data: any[]) => boolean)[] = [];

  patchConsole() {

    window.console = {
      ...window.console,
      log: (...data: any[]) => this.info(...data),
      debug: (...data: any[]) => this.debug(...data),
      info: (...data: any[]) => this.info(...data),
      warn: (...data: any[]) => this.warn(...data),
      error: (...data: any[]) => this.error(...data)
    }
  }

  filterConsole(filter: (level: LogLevel, ...data: any[]) => boolean) {
    this.consoleFilters.push(filter);
  }

  readonly getLogs = (): Log[] => this._logs;

  readonly onLog: (callback: (log: Log) => void) => number = callback => this.logCallbacks.push(callback);

  readonly onCleanup: (callback: () => void) => number = callback => this.cleanupCallbacks.push(callback);

  readonly onClear: (callback: () => void) => number = callback => this.clearCallbacks.push(callback);

  readonly trace: (...data: any[]) => void = (...data) => this.log('info', ...data);

  readonly debug: (...data: any[]) => void = (...data) => this.log('debug', ...data);

  readonly info: (...data: any[]) => void = (...data) => this.log('info', ...data);

  readonly warn: (...data: any[]) => void = (...data) => this.log('warn', ...data);

  readonly error: (...data: any[]) => void = (...data) => this.log('error', ...data);

  cleanup() {

    this._logs = this._logs.filter(log => log.time >= (new Date().getTime() - 86400000));

    for (const callback of this.cleanupCallbacks) {

      try {
        callback()
      } catch (error) {
        this.console.error(error);
      }
    }
  }

  clear() {

    this._logs = [];

    for (const callback of this.clearCallbacks) {

      try {
        callback()
      } catch (error) {
        this.console.error(error);
      }
    }
  }

  private log(level: LogLevel, ...data: any[]) {

    let logToConsole: boolean = true;

    for (const filter of this.consoleFilters)
      logToConsole = filter(level, ...data);

    if (logToConsole)
      switch (level) {

        case "debug":
          this.console.debug(...data);
          break;

        case "info":
          this.console.info(...data);
          break;

        case "warn":
          this.console.warn(...data);
          break;

        case "error":
          this.console.error(...data);
          break;
      }

    const log: Log = { time: new Date().getTime(), level, data };

    this._logs.push(log);

    for (const callback of this.logCallbacks) {

      try {
        callback(log)
      } catch (error) {
        this.console.error(error);
      }
    }
  }
}
