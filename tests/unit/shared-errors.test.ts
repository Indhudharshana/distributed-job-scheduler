import { describe, it, expect } from 'vitest';
import {
  AppError,
  ValidationError,
  NotFoundError,
  UnauthorizedError,
  ForbiddenError,
  ConflictError,
  createSuccessResponse,
  createErrorResponse,
  ErrorCodes,
} from '@scheduler/shared';

describe('Shared Errors and Response Envelopes', () => {
  it('should instantiate AppError with default status code and code', () => {
    const error = new AppError('Something went wrong');
    expect(error.message).toBe('Something went wrong');
    expect(error.statusCode).toBe(500);
    expect(error.code).toBe(ErrorCodes.INTERNAL_SERVER_ERROR);
    expect(error.isOperational).toBe(true);
  });

  it('should instantiate ValidationError with 400 status code', () => {
    const details = [{ field: 'email', message: 'invalid email' }];
    const error = new ValidationError('Invalid input', details);
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe(ErrorCodes.VALIDATION_ERROR);
    expect(error.details).toEqual(details);
  });

  it('should instantiate NotFoundError with 404 status code', () => {
    const error = new NotFoundError('Queue', 'q_123');
    expect(error.statusCode).toBe(404);
    expect(error.message).toBe("Queue with id 'q_123' not found");
    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
  });

  it('should format successful API responses correctly', () => {
    const data = { id: 'job_123', status: 'QUEUED' };
    const response = createSuccessResponse(data, {
      requestId: 'req_test_1',
      pagination: {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
    });

    expect(response.success).toBe(true);
    expect(response.data).toEqual(data);
    expect(response.meta?.requestId).toBe('req_test_1');
    expect(response.meta?.pagination?.total).toBe(1);
    expect(response.meta?.timestamp).toBeDefined();
  });

  it('should format error API responses from AppError correctly', () => {
    const error = new ValidationError('Missing payload');
    const response = createErrorResponse(error, 'req_err_123');

    expect(response.success).toBe(false);
    expect(response.error?.code).toBe(ErrorCodes.VALIDATION_ERROR);
    expect(response.error?.message).toBe('Missing payload');
    expect(response.meta?.requestId).toBe('req_err_123');
  });

  it('should format generic unhandled errors as INTERNAL_SERVER_ERROR', () => {
    const genericError = new Error('Unexpected crash');
    const response = createErrorResponse(genericError, 'req_crash');

    expect(response.success).toBe(false);
    expect(response.error?.code).toBe('INTERNAL_SERVER_ERROR');
    expect(response.error?.message).toBe('Unexpected crash');
  });
});
