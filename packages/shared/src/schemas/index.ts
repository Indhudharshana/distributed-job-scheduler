import { z } from 'zod';
import {
  JobStatus,
  WorkerStatus,
  RetryStrategy,
  UserRole,
  Defaults,
} from '../constants/index.js';
import { isValidCronExpression } from '../utils/cron-validator.js';

// ==========================================
// Environment Configurations
// ==========================================
export const ApiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGIN: z.string().default('*'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
});

export const WorkerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  WORKER_ID: z.string().min(1).default('worker-default'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(10),
  POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(500),
  HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).default(5000),
  STALE_WORKER_TIMEOUT_MS: z.coerce.number().int().min(5000).default(30000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
});

// ==========================================
// Pagination & Filtering
// ==========================================
export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(Defaults.DEFAULT_PAGE),
  limit: z.coerce.number().int().min(1).max(Defaults.MAX_LIMIT).default(Defaults.DEFAULT_LIMIT),
  sortBy: z.string().optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
  search: z.string().optional(),
});

// ==========================================
// Auth & User Management
// ==========================================
export const RegisterRequestSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters long'),
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  organizationName: z.string().min(2, 'Organization name must be at least 2 characters'),
});

export const LoginRequestSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

// ==========================================
// Organization Management
// ==========================================
export const CreateOrganizationSchema = z.object({
  name: z.string().min(2, 'Organization name must be at least 2 characters').max(50),
  slug: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Slug must only contain lowercase letters, numbers, and hyphens'),
});

// ==========================================
// Project Management
// ==========================================
export const CreateProjectSchema = z.object({
  organizationId: z.string().optional(),
  name: z.string().min(2, 'Project name must be at least 2 characters').max(50),
  slug: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Slug must only contain lowercase letters, numbers, and hyphens'),
  description: z.string().max(255).optional(),
});

export const UpdateProjectSchema = z.object({
  name: z.string().min(2, 'Project name must be at least 2 characters').max(50).optional(),
  description: z.string().max(255).optional(),
});

// ==========================================
// Retry Policy
// ==========================================
export const CreateRetryPolicySchema = z.object({
  name: z.string().min(2).max(50),
  strategy: z.enum([RetryStrategy.FIXED, RetryStrategy.LINEAR, RetryStrategy.EXPONENTIAL]),
  maxAttempts: z.number().int().min(1).max(20).default(Defaults.DEFAULT_MAX_ATTEMPTS),
  initialDelayMs: z.number().int().min(100).default(Defaults.DEFAULT_INITIAL_DELAY_MS),
  maxDelayMs: z.number().int().min(1000).default(Defaults.DEFAULT_MAX_DELAY_MS),
  backoffFactor: z.number().min(1).max(10).default(Defaults.DEFAULT_BACKOFF_FACTOR),
  enableJitter: z.boolean().default(true),
});

// ==========================================
// Queue Management
// ==========================================
export const CreateQueueSchema = z.object({
  name: z
    .string()
    .min(2, 'Queue name must be at least 2 characters')
    .max(50, 'Queue name must not exceed 50 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Queue name must contain only alphanumeric characters, underscores, and hyphens'),
  priority: z.number().int().min(1, 'Priority must be >= 1').max(100, 'Priority must be <= 100').default(Defaults.DEFAULT_JOB_PRIORITY),
  concurrencyLimit: z.number().int().min(1, 'Concurrency limit must be >= 1').max(1000, 'Concurrency limit must be <= 1000').default(Defaults.DEFAULT_QUEUE_CONCURRENCY),
  rateLimitPerMinute: z.number().int().min(1).max(100000).optional(),
  retryPolicyId: z.string().optional(),
  isPaused: z.boolean().default(false),
  description: z.string().max(255).optional(),
});

export const UpdateQueueSchema = z.object({
  name: z
    .string()
    .min(2, 'Queue name must be at least 2 characters')
    .max(50, 'Queue name must not exceed 50 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Queue name must contain only alphanumeric characters, underscores, and hyphens')
    .optional(),
  priority: z.number().int().min(1).max(100).optional(),
  concurrencyLimit: z.number().int().min(1).max(1000).optional(),
  rateLimitPerMinute: z.number().int().min(1).max(100000).nullable().optional(),
  retryPolicyId: z.string().nullable().optional(),
  isPaused: z.boolean().optional(),
  description: z.string().max(255).optional(),
});

// ==========================================
// Job Ingestion Schemas
// ==========================================

// 1. Immediate Job Schema
export const CreateImmediateJobSchema = z.object({
  name: z.string().min(1, 'Job name is required').max(100),
  handlerType: z.string().min(1).default('custom'),
  payload: z.record(z.unknown()).default({}),
  priority: z.number().int().min(1).max(100).optional(),
  timeoutMs: z.number().int().min(1000).max(3600000).default(Defaults.DEFAULT_TIMEOUT_MS),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  idempotencyKey: z.string().max(128).optional(),
  retryPolicyId: z.string().optional(),
  parentJobId: z.string().optional(),
});

// 2. Delayed Job Schema
export const CreateDelayedJobSchema = CreateImmediateJobSchema.extend({
  delayMs: z.number().int().min(1, 'delayMs must be >= 1').optional(),
  delaySeconds: z.number().int().min(1, 'delaySeconds must be >= 1').optional(),
}).refine((data) => data.delayMs !== undefined || data.delaySeconds !== undefined, {
  message: 'Either delayMs or delaySeconds must be provided for a delayed job',
});

// 3. Scheduled Job Schema (Timestamp)
export const CreateScheduledTimeJobSchema = CreateImmediateJobSchema.extend({
  scheduledAt: z.coerce.date().refine((d) => !isNaN(d.getTime()), {
    message: 'Invalid scheduledAt timestamp',
  }),
});

// 4. Recurring Cron Job Schema
export const CreateRecurringJobSchema = z.object({
  name: z.string().min(2, 'Scheduled job name must be at least 2 characters').max(100),
  cronExpression: z.string().min(5, 'Cron expression is required').refine(isValidCronExpression, {
    message: 'Invalid cron expression format (e.g. "*/5 * * * *")',
  }),
  timezone: z.string().default('UTC'),
  handlerType: z.string().min(1).default('custom'),
  payload: z.record(z.unknown()).default({}),
  isEnabled: z.boolean().default(true),
});

// 5. Batch Job Schema
export const CreateBatchJobsSchema = z.object({
  batchName: z.string().min(1).max(100).optional(),
  jobs: z.array(CreateImmediateJobSchema).min(1, 'Batch must contain at least 1 job').max(1000, 'Batch cannot exceed 1000 jobs'),
});

// Legacy generic job schema
export const CreateJobSchema = CreateImmediateJobSchema.extend({
  queueName: z.string().min(1, 'Queue name is required').optional(),
  nextRunAt: z.coerce.date().optional(),
  runAt: z.coerce.date().optional(),
  delayMs: z.number().int().min(0).optional(),
});

export const CreateBatchJobSchema = z.object({
  queueName: z.string().min(1, 'Queue name is required'),
  batchName: z.string().min(1).max(100).optional(),
  jobs: z.array(CreateImmediateJobSchema).min(1).max(1000),
});

// ==========================================
// Job Query & Filtering
// ==========================================
export const JobQueryFilterSchema = PaginationQuerySchema.extend({
  projectId: z.string().optional(),
  queueId: z.string().optional(),
  status: z.enum([
    JobStatus.QUEUED,
    JobStatus.SCHEDULED,
    JobStatus.CLAIMED,
    JobStatus.RUNNING,
    JobStatus.COMPLETED,
    JobStatus.FAILED,
    JobStatus.RETRY_WAITING,
    JobStatus.DEAD_LETTER,
    JobStatus.CANCELLED,
    JobStatus.TIMED_OUT,
  ]).optional(),
  priority: z.coerce.number().int().min(1).max(100).optional(),
  workerId: z.string().optional(),
  handlerType: z.string().optional(),
  fromDate: z.coerce.date().optional(),
  toDate: z.coerce.date().optional(),
  cursor: z.string().optional(),
});

export const JobFilterSchema = JobQueryFilterSchema;

// ==========================================
// Scheduled (Cron) Job Ingestion Schema
// ==========================================
export const CreateScheduledJobSchema = z.object({
  queueId: z.string().min(1, 'Queue ID is required'),
  name: z.string().min(2).max(100),
  cronExpression: z.string().min(5, 'Valid cron expression is required').refine(isValidCronExpression, {
    message: 'Invalid cron expression format',
  }),
  timezone: z.string().default('UTC'),
  payload: z.record(z.unknown()).default({}),
  handlerType: z.string().default('custom'),
  isEnabled: z.boolean().default(true),
});

// ==========================================
// Health & Telemetry
// ==========================================
export const HealthCheckResponseSchema = z.object({
  status: z.enum(['healthy', 'degraded', 'unhealthy']),
  timestamp: z.string(),
  uptime: z.number(),
  version: z.string(),
  environment: z.string(),
  services: z.object({
    database: z.object({
      status: z.enum(['up', 'down']),
      latencyMs: z.number().optional(),
      error: z.string().optional(),
    }),
    worker: z
      .object({
        status: z.enum(['up', 'down', 'unknown']),
        activeWorkers: z.number().optional(),
      })
      .optional(),
  }),
});
