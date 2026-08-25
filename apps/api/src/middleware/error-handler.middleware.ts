import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, ErrorCodes, createLogger, ValidationError } from '@scheduler/shared';

const logger = createLogger({ name: 'error-handler' });

export function errorHandlerMiddleware(
  err: Error,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  next: NextFunction,
): void {
  const requestId = req.id || 'unknown';

  // 1. Handle Zod validation errors
  if (err instanceof ZodError) {
    const formattedErrors = err.errors.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
      code: e.code,
    }));

    const validationError = new ValidationError('Request validation failed', formattedErrors);

    logger.warn(
      {
        reqId: requestId,
        errors: formattedErrors,
        url: req.originalUrl,
      },
      'Validation error encountered',
    );

    res.sendError(validationError, 400);
    return;
  }

  // 2. Handle Body Parser JSON syntax errors
  if (err instanceof SyntaxError && 'body' in err) {
    const syntaxError = new ValidationError('Malformed JSON body in request');
    logger.warn({ reqId: requestId, error: err.message }, 'JSON syntax error in request body');
    res.sendError(syntaxError, 400);
    return;
  }

  // 3. Handle domain operational AppErrors
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error(
        {
          reqId: requestId,
          errorCode: err.code,
          message: err.message,
          details: err.details,
          stack: err.stack,
        },
        `Operational Error: ${err.message}`,
      );
    } else {
      logger.warn(
        {
          reqId: requestId,
          errorCode: err.code,
          message: err.message,
          details: err.details,
        },
        `Client Warning: ${err.message}`,
      );
    }

    res.sendError(err, err.statusCode);
    return;
  }

  // 4. Handle unexpected generic errors (500)
  logger.error(
    {
      reqId: requestId,
      errorName: err.name,
      message: err.message,
      stack: err.stack,
      url: req.originalUrl,
      method: req.method,
    },
    `Unhandled Exception: ${err.message}`,
  );

  const isProduction = process.env.NODE_ENV === 'production';
  const internalError = new AppError(
    isProduction ? 'An unexpected internal server error occurred' : err.message,
    500,
    ErrorCodes.INTERNAL_SERVER_ERROR,
    !isProduction ? { name: err.name, stack: err.stack } : undefined,
    false,
  );

  res.sendError(internalError, 500);
}
