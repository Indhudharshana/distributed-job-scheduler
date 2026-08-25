import { RetryStrategy, RetryStrategyType, Defaults } from '../constants/index.js';

export interface RetryCalculationOptions {
  strategy: RetryStrategyType;
  attemptNumber: number;
  maxAttempts?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  enableJitter?: boolean;
}

export interface RetryCalculationResult {
  delayMs: number;
  nextRetryAt: Date;
  strategy: RetryStrategyType;
  isExhausted: boolean;
  remainingAttempts: number;
}

export class RetryCalculator {
  /**
   * Compute the exact backoff delay and next scheduled execution timestamp
   */
  public static calculateNextRetry(options: RetryCalculationOptions): RetryCalculationResult {
    const {
      strategy,
      attemptNumber,
      maxAttempts = Defaults.DEFAULT_MAX_ATTEMPTS,
      initialDelayMs = Defaults.DEFAULT_INITIAL_DELAY_MS,
      maxDelayMs = Defaults.DEFAULT_MAX_DELAY_MS,
      backoffFactor = Defaults.DEFAULT_BACKOFF_FACTOR,
      enableJitter = false,
    } = options;

    const isExhausted = attemptNumber >= maxAttempts;
    const remainingAttempts = Math.max(0, maxAttempts - attemptNumber);

    let baseDelay = initialDelayMs;

    switch (strategy) {
      case RetryStrategy.FIXED:
        baseDelay = initialDelayMs;
        break;

      case RetryStrategy.LINEAR:
        baseDelay = initialDelayMs * Math.max(1, attemptNumber);
        break;

      case RetryStrategy.EXPONENTIAL:
        baseDelay = initialDelayMs * Math.pow(backoffFactor, Math.max(0, attemptNumber - 1));
        break;

      default:
        baseDelay = initialDelayMs;
        break;
    }

    // Cap delay at maxDelayMs
    const cappedDelay = Math.min(baseDelay, maxDelayMs);

    let finalDelayMs = cappedDelay;
    if (enableJitter) {
      // Full jitter: uniformly random between 0 and cappedDelay
      finalDelayMs = Math.floor(Math.random() * cappedDelay);
    } else {
      finalDelayMs = Math.floor(cappedDelay);
    }

    const nextRetryAt = new Date(Date.now() + finalDelayMs);

    return {
      delayMs: finalDelayMs,
      nextRetryAt,
      strategy,
      isExhausted,
      remainingAttempts,
    };
  }

  /**
   * Check whether a job has reached or exceeded its max attempts ceiling
   */
  public static isExhausted(attemptNumber: number, maxAttempts: number): boolean {
    return attemptNumber >= maxAttempts;
  }
}
