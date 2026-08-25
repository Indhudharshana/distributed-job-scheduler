import { describe, it, expect } from 'vitest';
import { calculateBackoffDelay, RetryStrategy } from '@scheduler/shared';

describe('Retry Backoff Delay Calculation', () => {
  it('should calculate FIXED backoff delay accurately', () => {
    const delay = calculateBackoffDelay({
      strategy: RetryStrategy.FIXED,
      attemptNumber: 3,
      initialDelayMs: 2000,
      enableJitter: false,
    });
    expect(delay).toBe(2000);
  });

  it('should calculate LINEAR backoff delay accurately', () => {
    const delayAttempt1 = calculateBackoffDelay({
      strategy: RetryStrategy.LINEAR,
      attemptNumber: 1,
      initialDelayMs: 1000,
      enableJitter: false,
    });
    const delayAttempt3 = calculateBackoffDelay({
      strategy: RetryStrategy.LINEAR,
      attemptNumber: 3,
      initialDelayMs: 1000,
      enableJitter: false,
    });

    expect(delayAttempt1).toBe(1000);
    expect(delayAttempt3).toBe(3000);
  });

  it('should calculate EXPONENTIAL backoff delay accurately', () => {
    const delayAttempt1 = calculateBackoffDelay({
      strategy: RetryStrategy.EXPONENTIAL,
      attemptNumber: 1,
      initialDelayMs: 1000,
      backoffFactor: 2.0,
      enableJitter: false,
    });
    const delayAttempt2 = calculateBackoffDelay({
      strategy: RetryStrategy.EXPONENTIAL,
      attemptNumber: 2,
      initialDelayMs: 1000,
      backoffFactor: 2.0,
      enableJitter: false,
    });
    const delayAttempt3 = calculateBackoffDelay({
      strategy: RetryStrategy.EXPONENTIAL,
      attemptNumber: 3,
      initialDelayMs: 1000,
      backoffFactor: 2.0,
      enableJitter: false,
    });

    expect(delayAttempt1).toBe(1000); // 1000 * 2^0
    expect(delayAttempt2).toBe(2000); // 1000 * 2^1
    expect(delayAttempt3).toBe(4000); // 1000 * 2^2
  });

  it('should respect maxDelayMs ceiling', () => {
    const delay = calculateBackoffDelay({
      strategy: RetryStrategy.EXPONENTIAL,
      attemptNumber: 10,
      initialDelayMs: 1000,
      maxDelayMs: 10000,
      backoffFactor: 2.0,
      enableJitter: false,
    });
    expect(delay).toBe(10000);
  });

  it('should apply jitter correctly within [0, cappedDelay]', () => {
    const cappedDelay = 5000;
    for (let i = 0; i < 20; i++) {
      const delay = calculateBackoffDelay({
        strategy: RetryStrategy.FIXED,
        attemptNumber: 1,
        initialDelayMs: cappedDelay,
        enableJitter: true,
      });
      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay).toBeLessThanOrEqual(cappedDelay);
    }
  });
});
