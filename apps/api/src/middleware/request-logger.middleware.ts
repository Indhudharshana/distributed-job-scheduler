import { Request, Response, NextFunction } from 'express';
import { createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'http' });

export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Log request start
  logger.info(
    {
      reqId: req.id,
      method: req.method,
      url: req.originalUrl,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    },
    `--> ${req.method} ${req.originalUrl}`,
  );

  // Hook into response finish event
  res.on('finish', () => {
    const durationMs = Math.round((performance.now() - req.startTime) * 100) / 100;
    const logLevel = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';

    logger[logLevel](
      {
        reqId: req.id,
        method: req.method,
        url: req.originalUrl,
        statusCode: res.statusCode,
        durationMs,
      },
      `<-- ${req.method} ${req.originalUrl} ${res.statusCode} (${durationMs}ms)`,
    );
  });

  next();
}
