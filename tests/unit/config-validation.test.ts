import { describe, it, expect } from 'vitest';
import { ApiEnvSchema, WorkerEnvSchema } from '@scheduler/shared';

describe('Environment Configuration Zod Validation', () => {
  it('should validate a correct API environment config with defaults', () => {
    const rawEnv = {
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/scheduler_test',
      JWT_SECRET: '123456789012345678901234567890123456',
    };

    const parsed = ApiEnvSchema.parse(rawEnv);
    expect(parsed.PORT).toBe(4000);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.LOG_LEVEL).toBe('info');
    expect(parsed.DATABASE_URL).toBe(rawEnv.DATABASE_URL);
  });

  it('should reject API config if JWT_SECRET is too short (< 32 chars)', () => {
    const rawEnv = {
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/scheduler_test',
      JWT_SECRET: 'too-short',
    };

    expect(() => ApiEnvSchema.parse(rawEnv)).toThrow();
  });

  it('should reject API config if DATABASE_URL is missing', () => {
    const rawEnv = {
      JWT_SECRET: '123456789012345678901234567890123456',
    };

    expect(() => ApiEnvSchema.parse(rawEnv)).toThrow();
  });

  it('should validate a correct Worker environment config with defaults', () => {
    const rawEnv = {
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/scheduler_test',
      WORKER_ID: 'worker-node-alpha',
      WORKER_CONCURRENCY: '15',
    };

    const parsed = WorkerEnvSchema.parse(rawEnv);
    expect(parsed.WORKER_CONCURRENCY).toBe(15);
    expect(parsed.WORKER_ID).toBe('worker-node-alpha');
    expect(parsed.POLL_INTERVAL_MS).toBe(500);
    expect(parsed.HEARTBEAT_INTERVAL_MS).toBe(5000);
  });
});
