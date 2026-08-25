import { Request, Response, NextFunction } from 'express';
import { createSuccessResponse, createErrorResponse, AppError, ResponseMetaInput } from '@scheduler/shared';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Response {
      sendSuccess<T>(data: T, meta?: ResponseMetaInput, statusCode?: number): Response;
      sendError(error: Error | AppError, statusCode?: number): Response;
    }
  }
}

export function responseMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.sendSuccess = function <T>(
    data: T,
    meta?: ResponseMetaInput,
    statusCode = 200,
  ): Response {
    const responsePayload = createSuccessResponse(data, {
      ...meta,
      requestId: meta?.requestId || req.id,
    });
    return res.status(statusCode).json(responsePayload);
  };

  res.sendError = function (error: Error | AppError, statusCode?: number): Response {
    const status = statusCode || (error instanceof AppError ? error.statusCode : 500);
    const responsePayload = createErrorResponse(error, req.id);
    return res.status(status).json(responsePayload);
  };

  next();
}
