export const JobStatus = {
  QUEUED: 'QUEUED',
  SCHEDULED: 'SCHEDULED',
  CLAIMED: 'CLAIMED',
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  RETRY_WAITING: 'RETRY_WAITING',
  DEAD_LETTER: 'DEAD_LETTER',
  CANCELLED: 'CANCELLED',
  TIMED_OUT: 'TIMED_OUT',
} as const;

export type JobStatusType = (typeof JobStatus)[keyof typeof JobStatus];

export const WorkerStatus = {
  IDLE: 'IDLE',
  ACTIVE: 'ACTIVE',
  DRAINING: 'DRAINING',
  TERMINATED: 'TERMINATED',
  DEAD: 'DEAD',
} as const;

export type WorkerStatusType = (typeof WorkerStatus)[keyof typeof WorkerStatus];

export const ExecutionStatus = {
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  TIMED_OUT: 'TIMED_OUT',
  CANCELLED: 'CANCELLED',
} as const;

export type ExecutionStatusType = (typeof ExecutionStatus)[keyof typeof ExecutionStatus];

export const RetryStrategy = {
  FIXED: 'FIXED',
  LINEAR: 'LINEAR',
  EXPONENTIAL: 'EXPONENTIAL',
} as const;

export type RetryStrategyType = (typeof RetryStrategy)[keyof typeof RetryStrategy];

export const LogLevel = {
  DEBUG: 'DEBUG',
  INFO: 'INFO',
  WARN: 'WARN',
  ERROR: 'ERROR',
} as const;

export type LogLevelType = (typeof LogLevel)[keyof typeof LogLevel];

export const UserRole = {
  ADMIN: 'ADMIN',
  PROJECT_MANAGER: 'PROJECT_MANAGER',
  DEVELOPER: 'DEVELOPER',
  VIEWER: 'VIEWER',
} as const;

export type UserRoleType = (typeof UserRole)[keyof typeof UserRole];

export const BatchStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  PARTIALLY_FAILED: 'PARTIALLY_FAILED',
  FAILED: 'FAILED',
} as const;

export type BatchStatusType = (typeof BatchStatus)[keyof typeof BatchStatus];

export const ErrorClassification = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  BUSINESS_ERROR: 'BUSINESS_ERROR',
  INFRASTRUCTURE_ERROR: 'INFRASTRUCTURE_ERROR',
  EXECUTION_ERROR: 'EXECUTION_ERROR',
  TIMEOUT: 'TIMEOUT',
  WORKER_FAILURE: 'WORKER_FAILURE',
} as const;

export type ErrorClassificationType = (typeof ErrorClassification)[keyof typeof ErrorClassification];

export const ErrorCodes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  AUTHENTICATION_ERROR: 'AUTHENTICATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  DATABASE_ERROR: 'DATABASE_ERROR',
  WORKER_ERROR: 'WORKER_ERROR',
  JOB_EXECUTION_TIMEOUT: 'JOB_EXECUTION_TIMEOUT',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
} as const;

export type ErrorCodeType = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export const Defaults = {
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 25,
  MAX_LIMIT: 100,
  DEFAULT_JOB_PRIORITY: 50,
  DEFAULT_MAX_ATTEMPTS: 3,
  DEFAULT_INITIAL_DELAY_MS: 1000,
  DEFAULT_MAX_DELAY_MS: 60000,
  DEFAULT_BACKOFF_FACTOR: 2.0,
  DEFAULT_TIMEOUT_MS: 300000, // 5 minutes
  DEFAULT_HEARTBEAT_INTERVAL_MS: 5000,
  DEFAULT_STALE_WORKER_THRESHOLD_MS: 30000,
  DEFAULT_QUEUE_CONCURRENCY: 10,
} as const;
