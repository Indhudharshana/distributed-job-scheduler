import { Request, Response, NextFunction } from 'express';
import { generateCorrelationId } from '@scheduler/shared';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id: string;
      startTime: number;
    }
  }
}

export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const existingId = req.headers['x-request-id'] || req.headers['x-correlation-id'];
  const requestId = typeof existingId === 'string' && existingId.trim().length > 0
    ? existingId
    : generateCorrelationId('req');

  req.id = requestId;
  req.startTime = performance.now();
  res.setHeader('x-request-id', requestId);

  next();
}
