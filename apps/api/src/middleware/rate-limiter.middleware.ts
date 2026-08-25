import { Request, Response, NextFunction } from 'express';
import { RateLimitError } from '@scheduler/shared';

interface RateLimitBucket {
  tokens: number;
  lastRefill: number;
}

/**
 * Creates an in-memory token-bucket rate limiter middleware
 */
export function createRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
  keyPrefix?: string;
}) {
  const buckets = new Map<string, RateLimitBucket>();
  const { maxRequests, windowMs, keyPrefix = 'rl' } = options;

  // Cleanup expired buckets every 5 minutes to prevent memory leak
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (now - bucket.lastRefill > windowMs * 2) {
        buckets.delete(key);
      }
    }
  }, 300000);

  return (req: Request, res: Response, next: NextFunction): void => {
    const identifier = req.user?.id || req.ip || req.socket.remoteAddress || 'anonymous';
    const bucketKey = `${keyPrefix}:${identifier}`;
    const now = Date.now();

    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = { tokens: maxRequests, lastRefill: now };
      buckets.set(bucketKey, bucket);
    }

    // Refill tokens based on elapsed time
    const elapsed = now - bucket.lastRefill;
    if (elapsed > windowMs) {
      bucket.tokens = maxRequests;
      bucket.lastRefill = now;
    } else {
      const tokensToAdd = (elapsed / windowMs) * maxRequests;
      bucket.tokens = Math.min(maxRequests, bucket.tokens + tokensToAdd);
      bucket.lastRefill = now;
    }

    const remaining = Math.floor(bucket.tokens);
    const resetTimeSeconds = Math.ceil((bucket.lastRefill + windowMs - now) / 1000);

    res.setHeader('X-RateLimit-Limit', maxRequests);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, remaining - 1));
    res.setHeader('X-RateLimit-Reset', resetTimeSeconds);

    if (bucket.tokens < 1) {
      res.setHeader('Retry-After', resetTimeSeconds);
      return next(
        new RateLimitError(
          `Too many requests. Limit of ${maxRequests} requests per ${windowMs / 1000}s exceeded. Try again in ${resetTimeSeconds}s.`,
        ),
      );
    }

    bucket.tokens -= 1;
    next();
  };
}

/**
 * Pre-configured rate limiters for distinct workload profiles
 */
export const authRateLimiter = createRateLimiter({
  maxRequests: 20,
  windowMs: 60000,
  keyPrefix: 'auth',
});

export const jobCreationRateLimiter = createRateLimiter({
  maxRequests: 300,
  windowMs: 60000,
  keyPrefix: 'job-create',
});

export const metricsTelemetryRateLimiter = createRateLimiter({
  maxRequests: 60,
  windowMs: 60000,
  keyPrefix: 'metrics',
});
