import { nanoid } from 'nanoid';
import { ApiResponse } from '../types/index.js';
import { AppError } from '../errors/index.js';
import { RetryStrategy, RetryStrategyType, Defaults } from '../constants/index.js';

export * from './state-machine.js';
export * from './cron-validator.js';
export * from './retry-calculator.js';

export interface ResponseMetaInput {
  requestId?: string;
  timestamp?: string;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

/**
 * Generate a unique correlation / request ID
 */
export function generateCorrelationId(prefix = 'req'): string {
  return `${prefix}_${nanoid(16)}`;
}

/**
 * Construct a standardized success API response
 */
export function createSuccessResponse<T>(
  data: T,
  meta?: ResponseMetaInput,
): ApiResponse<T> {
  return {
    success: true,
    data,
    meta: {
      requestId: meta?.requestId ?? generateCorrelationId(),
      timestamp: meta?.timestamp ?? new Date().toISOString(),
      ...(meta?.pagination ? { pagination: meta.pagination } : {}),
    },
  };
}

/**
 * Construct a standardized error API response
 */
export function createErrorResponse(
  error: Error | AppError,
  requestId = generateCorrelationId(),
): ApiResponse<never> {
  if (error instanceof AppError) {
    return {
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
      },
    };
  }

  return {
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: error.message || 'An unexpected error occurred',
    },
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
    },
  };
}

/**
 * Calculate backoff delay in milliseconds based on retry policy strategy
 */
export function calculateBackoffDelay(options: {
  strategy: RetryStrategyType;
  attemptNumber: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  enableJitter?: boolean;
}): number {
  const {
    strategy,
    attemptNumber,
    initialDelayMs = Defaults.DEFAULT_INITIAL_DELAY_MS,
    maxDelayMs = Defaults.DEFAULT_MAX_DELAY_MS,
    backoffFactor = Defaults.DEFAULT_BACKOFF_FACTOR,
    enableJitter = true,
  } = options;

  let baseDelay = initialDelayMs;

  if (strategy === RetryStrategy.FIXED) {
    baseDelay = initialDelayMs;
  } else if (strategy === RetryStrategy.LINEAR) {
    baseDelay = initialDelayMs * Math.max(1, attemptNumber);
  } else if (strategy === RetryStrategy.EXPONENTIAL) {
    baseDelay = initialDelayMs * Math.pow(backoffFactor, Math.max(0, attemptNumber - 1));
  }

  const cappedDelay = Math.min(baseDelay, maxDelayMs);

  if (enableJitter) {
    // Full Jitter: random uniform between 0 and cappedDelay
    return Math.floor(Math.random() * cappedDelay);
  }

  return Math.floor(cappedDelay);
}
