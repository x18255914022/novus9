/** Минимальный интерфейс логгера; в T2.1 заменяется на pino с redact и requestId. */
export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export const consoleLogger: Logger = {
  info(message, meta) {
    if (meta) console.log(message, meta);
    else console.log(message);
  },
  warn(message, meta) {
    if (meta) console.warn(message, meta);
    else console.warn(message);
  },
  error(message, meta) {
    if (meta) console.error(message, meta);
    else console.error(message);
  }
};

export const silentLogger: Logger = {
  info() {},
  warn() {},
  error() {}
};
