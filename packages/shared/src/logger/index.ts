import { pino, Logger, LoggerOptions } from 'pino';

export interface LoggerConfig {
  name: string;
  level?: string;
  isProduction?: boolean;
}

export function createLogger(config: LoggerConfig): Logger {
  const isProd = config.isProduction ?? process.env.NODE_ENV === 'production';
  const level = config.level || process.env.LOG_LEVEL || 'info';

  const options: LoggerOptions = {
    name: config.name,
    level,
    formatters: {
      level: (label) => ({ level: label.toUpperCase() }),
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: ['password', 'passwordHash', 'token', 'jwt', 'apiKey', 'authorization', 'secret'],
      censor: '***REDACTED***',
    },
  };

  if (!isProd) {
    return pino({
      ...options,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:yyyy-mm-dd HH:MM:ss.l',
          ignore: 'pid,hostname',
        },
      },
    });
  }

  return pino(options);
}
