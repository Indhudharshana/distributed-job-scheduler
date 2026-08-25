import { z } from 'zod';
import {
  ApiEnvSchema,
  WorkerEnvSchema,
  PaginationQuerySchema,
  RegisterRequestSchema,
  LoginRequestSchema,
  CreateOrganizationSchema,
  CreateProjectSchema,
  UpdateProjectSchema,
  CreateRetryPolicySchema,
  CreateQueueSchema,
  UpdateQueueSchema,
  CreateImmediateJobSchema,
  CreateDelayedJobSchema,
  CreateScheduledTimeJobSchema,
  CreateRecurringJobSchema,
  CreateBatchJobsSchema,
  CreateJobSchema,
  CreateBatchJobSchema,
  JobQueryFilterSchema,
  CreateScheduledJobSchema,
  HealthCheckResponseSchema,
} from '../schemas/index.js';
import {
  JobStatusType,
  WorkerStatusType,
  ExecutionStatusType,
  RetryStrategyType,
  LogLevelType,
  UserRoleType,
  BatchStatusType,
  ErrorClassificationType,
} from '../constants/index.js';

// Inferred Schema Types
export type ApiEnv = z.infer<typeof ApiEnvSchema>;
export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type CreateOrganizationInput = z.input<typeof CreateOrganizationSchema>;
export type CreateProjectInput = z.input<typeof CreateProjectSchema>;
export type UpdateProjectInput = z.input<typeof UpdateProjectSchema>;
export type CreateRetryPolicyInput = z.input<typeof CreateRetryPolicySchema>;
export type CreateQueueInput = z.input<typeof CreateQueueSchema>;
export type UpdateQueueInput = z.input<typeof UpdateQueueSchema>;
export type CreateImmediateJobInput = z.input<typeof CreateImmediateJobSchema>;
export type CreateDelayedJobInput = z.input<typeof CreateDelayedJobSchema>;
export type CreateScheduledTimeJobInput = z.input<typeof CreateScheduledTimeJobSchema>;
export type CreateRecurringJobInput = z.input<typeof CreateRecurringJobSchema>;
export type CreateBatchJobsInput = z.input<typeof CreateBatchJobsSchema>;
export type CreateJobInput = z.input<typeof CreateJobSchema>;
export type CreateBatchJobInput = z.input<typeof CreateBatchJobSchema>;
export type JobQueryFilter = z.infer<typeof JobQueryFilterSchema>;
export type CreateScheduledJobInput = z.input<typeof CreateScheduledJobSchema>;
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;

// JWT Token Payload
export interface AuthTokenPayload {
  userId: string;
  email: string;
  role: UserRoleType;
  fullName: string;
  organizationId?: string;
}

// Standardized API Response Structures
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: {
    requestId: string;
    timestamp: string;
    pagination?: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasNextPage: boolean;
      hasPrevPage: boolean;
      cursor?: string | null;
      nextCursor?: string | null;
    };
  };
}

// Domain Model Representations
export interface UserDTO {
  id: string;
  email: string;
  fullName: string;
  role: UserRoleType;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationDTO {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationMemberDTO {
  id: string;
  organizationId: string;
  userId: string;
  role: UserRoleType;
  organization?: OrganizationDTO;
  user?: UserDTO;
  createdAt: Date;
}

export interface ProjectDTO {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description?: string | null;
  apiKeyHash?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthResponseDTO {
  token: string;
  user: UserDTO;
  organization: OrganizationDTO;
}

export interface QueueDTO {
  id: string;
  projectId: string;
  name: string;
  description?: string | null;
  priority: number;
  concurrencyLimit: number;
  rateLimitPerMinute?: number | null;
  isPaused: boolean;
  retryPolicyId?: string | null;
  createdAt: Date;
  updatedAt: Date;
  metrics?: {
    queuedCount: number;
    runningCount: number;
    completedCount: number;
    failedCount: number;
  };
}

export interface QueueStatsDTO {
  queueId: string;
  queueName: string;
  isPaused: boolean;
  concurrencyLimit: number;
  priority: number;
  counts: {
    queued: number;
    scheduled: number;
    running: number;
    completed: number;
    failed: number;
    retryWaiting: number;
    deadLetter: number;
    cancelled: number;
    timedOut: number;
    total: number;
  };
  metrics: {
    avgDurationMs: number;
    p95DurationMs: number;
    throughputJobsPerHour: number;
    successRatePercent: number;
  };
}

export interface RetryPolicyDTO {
  id: string;
  projectId?: string | null;
  name: string;
  strategy: RetryStrategyType;
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffFactor: number;
  enableJitter: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobDTO {
  id: string;
  projectId: string;
  queueId: string;
  name: string;
  handlerType: string;
  status: JobStatusType;
  priority: number;
  payload: Record<string, unknown>;
  result?: Record<string, unknown> | null;
  errorDetails?: unknown;
  idempotencyKey?: string | null;
  nextRunAt: Date;
  claimedAt?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  attemptCount: number;
  maxAttempts: number;
  timeoutMs: number;
  retryPolicyId?: string | null;
  claimedByWorkerId?: string | null;
  batchId?: string | null;
  scheduledJobId?: string | null;
  parentJobId?: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobExecutionDTO {
  id: string;
  jobId: string;
  workerId: string;
  attemptNumber: number;
  status: ExecutionStatusType;
  startedAt: Date;
  completedAt?: Date | null;
  durationMs?: number | null;
  errorDetails?: unknown;
  memoryUsageBytes?: number | null;
  createdAt: Date;
}

export interface JobLogDTO {
  id: number;
  jobId: string;
  jobExecutionId?: string | null;
  workerId?: string | null;
  level: LogLevelType;
  message: string;
  metadata?: Record<string, unknown> | null;
  createdAt: Date;
}

export interface JobRetryDTO {
  id: string;
  jobId: string;
  jobExecutionId?: string | null;
  attemptNumber: number;
  retryPolicyId?: string | null;
  strategy: RetryStrategyType;
  calculatedDelayMs: number;
  scheduledAt: Date;
  reason?: string | null;
  createdAt: Date;
}

export interface DeadLetterJobDTO {
  id: string;
  jobId: string;
  queueId: string;
  originalError: unknown;
  attemptsCount: number;
  payloadSnapshot: unknown;
  failedAt: Date;
  isResolved: boolean;
  resolvedAt?: Date | null;
  resolvedByUserId?: string | null;
  resolutionNotes?: string | null;
  createdAt: Date;
}

export interface WorkerDTO {
  id: string;
  hostname: string;
  ipAddress?: string | null;
  processId: number;
  status: WorkerStatusType;
  concurrencyLimit: number;
  activeJobsCount: number;
  queuesSubscribed: string[];
  startedAt: Date;
  lastHeartbeatAt: Date;
  stoppedAt?: Date | null;
  systemMetadata?: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ScheduledJobDTO {
  id: string;
  projectId: string;
  queueId: string;
  name: string;
  cronExpression: string;
  timezone: string;
  handlerType: string;
  payload: Record<string, unknown>;
  isEnabled: boolean;
  nextRunAt?: Date | null;
  lastRunAt?: Date | null;
  totalRuns: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobBatchDTO {
  id: string;
  projectId: string;
  name?: string | null;
  totalJobs: number;
  pendingJobs: number;
  runningJobs: number;
  completedJobs: number;
  failedJobs: number;
  status: BatchStatusType;
  createdAt: Date;
  updatedAt: Date;
}

export interface SystemMetricsDTO {
  totalJobs: number;
  completedJobs: number;
  failedJobs: number;
  deadLetterJobs: number;
  queuedJobs: number;
  runningJobs: number;
  scheduledJobs: number;
  jobsPerMinute: number;
  averageExecutionDurationMs: number;
  queueDepth: number;
  activeWorkers: number;
  staleWorkers: number;
  retryRatePercent: number;
  successRatePercent: number;
  errorClassifications: Record<ErrorClassificationType, number>;
}
