import { prisma } from '@scheduler/database';
import {
  NotFoundError,
  ConflictError,
  ValidationError,
  ForbiddenError,
  CreateImmediateJobInput,
  CreateDelayedJobInput,
  CreateScheduledTimeJobInput,
  CreateRecurringJobInput,
  CreateBatchJobsInput,
  JobQueryFilter,
  JobDTO,
  ScheduledJobDTO,
  JobBatchDTO,
  JobExecutionDTO,
  JobLogDTO,
  validateJobTransition,
  getNextCronExecution,
  isValidCronExpression,
  createLogger,
} from '@scheduler/shared';

const logger = createLogger({ name: 'job-service' });

export class JobService {
  /**
   * Helper to verify queue existence and user organization access (IDOR protection)
   */
  private async verifyQueueAccess(userId: string, queueId: string): Promise<{
    queueId: string;
    projectId: string;
    organizationId: string;
    queuePriority: number;
    retryPolicyId: string | null;
  }> {
    const queue = await prisma.queue.findUnique({
      where: { id: queueId },
      include: {
        project: {
          select: { id: true, organizationId: true },
        },
      },
    });

    if (!queue) {
      throw new NotFoundError('Queue', queueId);
    }

    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: queue.project.organizationId,
          userId,
        },
      },
    });

    if (!membership) {
      throw new NotFoundError('Queue', queueId);
    }

    return {
      queueId: queue.id,
      projectId: queue.projectId,
      organizationId: queue.project.organizationId,
      queuePriority: queue.priority,
      retryPolicyId: queue.retryPolicyId,
    };
  }

  /**
   * Helper to verify job existence and user organization access
   */
  private async verifyJobAccess(userId: string, jobId: string) {
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        project: { select: { organizationId: true } },
        queue: { select: { name: true } },
      },
    });

    if (!job) {
      throw new NotFoundError('Job', jobId);
    }

    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: job.project.organizationId,
          userId,
        },
      },
    });

    if (!membership) {
      throw new NotFoundError('Job', jobId);
    }

    return job;
  }

  /**
   * 1. Create an Immediate Job (Enqueued immediately)
   */
  public async createImmediateJob(
    userId: string,
    queueId: string,
    input: CreateImmediateJobInput,
  ): Promise<JobDTO> {
    const queueInfo = await this.verifyQueueAccess(userId, queueId);

    // Check Idempotency Key collision
    if (input.idempotencyKey) {
      const existing = await prisma.job.findUnique({
        where: {
          projectId_queueId_idempotencyKey: {
            projectId: queueInfo.projectId,
            queueId: queueInfo.queueId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });

      if (existing) {
        logger.info(
          { jobId: existing.id, idempotencyKey: input.idempotencyKey },
          'Idempotency collision detected: Returning existing job',
        );
        return this.mapToJobDTO(existing);
      }
    }

    const priority = input.priority ?? queueInfo.queuePriority;
    const retryPolicyId = input.retryPolicyId ?? queueInfo.retryPolicyId;

    let initialStatus: 'QUEUED' | 'SCHEDULED' = 'QUEUED';
    if (input.parentJobId) {
      const parent = await prisma.job.findUnique({
        where: { id: input.parentJobId },
        select: { status: true },
      });
      if (!parent || parent.status !== 'COMPLETED') {
        initialStatus = 'SCHEDULED'; // Prerequisite is still running/pending
      }
    }

    const job = await prisma.job.create({
      data: {
        projectId: queueInfo.projectId,
        queueId: queueInfo.queueId,
        name: input.name,
        handlerType: input.handlerType || 'custom',
        payload: input.payload as any,
        status: initialStatus,
        priority,
        nextRunAt: new Date(),
        timeoutMs: input.timeoutMs || 300000,
        maxAttempts: input.maxAttempts || 3,
        idempotencyKey: input.idempotencyKey,
        retryPolicyId,
        parentJobId: input.parentJobId,
      },
    });

    logger.info({ jobId: job.id, queueId, name: job.name, status: initialStatus }, 'Immediate job enqueued');
    return this.mapToJobDTO(job);
  }

  /**
   * 2. Create a Delayed Job (Enqueued to run after specified delay)
   */
  public async createDelayedJob(
    userId: string,
    queueId: string,
    input: CreateDelayedJobInput,
  ): Promise<JobDTO> {
    const queueInfo = await this.verifyQueueAccess(userId, queueId);

    const delayMs = input.delayMs ?? (input.delaySeconds ? input.delaySeconds * 1000 : 0);
    if (delayMs <= 0) {
      throw new ValidationError('Delay duration must be greater than 0');
    }

    const nextRunAt = new Date(Date.now() + delayMs);

    // Check Idempotency Key
    if (input.idempotencyKey) {
      const existing = await prisma.job.findUnique({
        where: {
          projectId_queueId_idempotencyKey: {
            projectId: queueInfo.projectId,
            queueId: queueInfo.queueId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });

      if (existing) {
        return this.mapToJobDTO(existing);
      }
    }

    const priority = input.priority ?? queueInfo.queuePriority;
    const retryPolicyId = input.retryPolicyId ?? queueInfo.retryPolicyId;

    const job = await prisma.job.create({
      data: {
        projectId: queueInfo.projectId,
        queueId: queueInfo.queueId,
        name: input.name,
        handlerType: input.handlerType || 'custom',
        payload: input.payload as any,
        status: 'SCHEDULED',
        priority,
        nextRunAt,
        timeoutMs: input.timeoutMs || 300000,
        maxAttempts: input.maxAttempts || 3,
        idempotencyKey: input.idempotencyKey,
        retryPolicyId,
        parentJobId: input.parentJobId,
      },
    });

    logger.info({ jobId: job.id, delayMs, nextRunAt }, 'Delayed job scheduled');
    return this.mapToJobDTO(job);
  }

  /**
   * 3. Create a Scheduled Job (Enqueued to run at a specific future timestamp)
   */
  public async createScheduledJob(
    userId: string,
    queueId: string,
    input: CreateScheduledTimeJobInput,
  ): Promise<JobDTO> {
    const queueInfo = await this.verifyQueueAccess(userId, queueId);

    const scheduledDate = new Date(input.scheduledAt);
    if (isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now() - 5000) {
      throw new ValidationError('Scheduled execution time must be in the future');
    }

    if (input.idempotencyKey) {
      const existing = await prisma.job.findUnique({
        where: {
          projectId_queueId_idempotencyKey: {
            projectId: queueInfo.projectId,
            queueId: queueInfo.queueId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });

      if (existing) {
        return this.mapToJobDTO(existing);
      }
    }

    const priority = input.priority ?? queueInfo.queuePriority;
    const retryPolicyId = input.retryPolicyId ?? queueInfo.retryPolicyId;

    const job = await prisma.job.create({
      data: {
        projectId: queueInfo.projectId,
        queueId: queueInfo.queueId,
        name: input.name,
        handlerType: input.handlerType || 'custom',
        payload: input.payload as any,
        status: 'SCHEDULED',
        priority,
        nextRunAt: scheduledDate,
        timeoutMs: input.timeoutMs || 300000,
        maxAttempts: input.maxAttempts || 3,
        idempotencyKey: input.idempotencyKey,
        retryPolicyId,
        parentJobId: input.parentJobId,
      },
    });

    logger.info({ jobId: job.id, nextRunAt: scheduledDate }, 'Timestamp-scheduled job created');
    return this.mapToJobDTO(job);
  }

  /**
   * 4. Create a Recurring (Cron) Job Specification
   */
  public async createRecurringJob(
    userId: string,
    queueId: string,
    input: CreateRecurringJobInput,
  ): Promise<ScheduledJobDTO> {
    const queueInfo = await this.verifyQueueAccess(userId, queueId);

    if (!isValidCronExpression(input.cronExpression)) {
      throw new ValidationError(`Invalid cron expression '${input.cronExpression}'`);
    }

    const timezone = input.timezone || 'UTC';
    const nextRunAt = getNextCronExecution(input.cronExpression, timezone);

    const scheduledJob = await prisma.scheduledJob.create({
      data: {
        projectId: queueInfo.projectId,
        queueId: queueInfo.queueId,
        name: input.name,
        cronExpression: input.cronExpression,
        timezone,
        handlerType: input.handlerType || 'custom',
        payload: input.payload as any,
        isEnabled: input.isEnabled ?? true,
        nextRunAt,
      },
    });

    logger.info({ scheduledJobId: scheduledJob.id, cron: input.cronExpression, nextRunAt }, 'Recurring cron job registered');

    return {
      id: scheduledJob.id,
      projectId: scheduledJob.projectId,
      queueId: scheduledJob.queueId,
      name: scheduledJob.name,
      cronExpression: scheduledJob.cronExpression,
      timezone: scheduledJob.timezone,
      handlerType: scheduledJob.handlerType,
      payload: scheduledJob.payload as Record<string, unknown>,
      isEnabled: scheduledJob.isEnabled,
      nextRunAt: scheduledJob.nextRunAt,
      lastRunAt: scheduledJob.lastRunAt,
      totalRuns: scheduledJob.totalRuns,
      createdAt: scheduledJob.createdAt,
      updatedAt: scheduledJob.updatedAt,
    };
  }

  /**
   * 5. Create a Batch of Jobs Atomically
   */
  public async createBatchJobs(
    userId: string,
    queueId: string,
    input: CreateBatchJobsInput,
  ): Promise<{ batch: JobBatchDTO; jobsCount: number }> {
    const queueInfo = await this.verifyQueueAccess(userId, queueId);

    if (!input.jobs || input.jobs.length === 0) {
      throw new ValidationError('Batch must contain at least one job definition');
    }

    const totalJobs = input.jobs.length;

    const result = await prisma.$transaction(async (tx) => {
      const batch = await tx.jobBatch.create({
        data: {
          projectId: queueInfo.projectId,
          name: input.batchName || `Batch-${Date.now()}`,
          totalJobs,
          pendingJobs: totalJobs,
          runningJobs: 0,
          completedJobs: 0,
          failedJobs: 0,
          status: 'PENDING',
        },
      });

      const now = new Date();
      const jobData = input.jobs.map((j) => ({
        projectId: queueInfo.projectId,
        queueId: queueInfo.queueId,
        name: j.name,
        handlerType: j.handlerType || 'custom',
        payload: j.payload as any,
        status: 'QUEUED' as const,
        priority: j.priority ?? queueInfo.queuePriority,
        nextRunAt: now,
        timeoutMs: j.timeoutMs || 300000,
        maxAttempts: j.maxAttempts || 3,
        idempotencyKey: j.idempotencyKey,
        retryPolicyId: j.retryPolicyId ?? queueInfo.retryPolicyId,
        batchId: batch.id,
      }));

      await tx.job.createMany({
        data: jobData,
      });

      return batch;
    });

    logger.info({ batchId: result.id, totalJobs }, 'Batch of jobs ingested successfully');

    return {
      batch: {
        id: result.id,
        projectId: result.projectId,
        name: result.name,
        totalJobs: result.totalJobs,
        pendingJobs: result.pendingJobs,
        runningJobs: result.runningJobs,
        completedJobs: result.completedJobs,
        failedJobs: result.failedJobs,
        status: result.status,
        createdAt: result.createdAt,
        updatedAt: result.updatedAt,
      },
      jobsCount: totalJobs,
    };
  }

  /**
   * Get a single Job by ID with executions, retry history, and logs
   */
  public async getJobById(userId: string, jobId: string) {
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        project: { select: { organizationId: true } },
        executions: {
          orderBy: { attemptNumber: 'desc' },
          take: 10,
        },
        retries: {
          orderBy: { attemptNumber: 'desc' },
          take: 10,
        },
        logs: {
          orderBy: { timestamp: 'desc' },
          take: 50,
        },
      },
    });

    if (!job) {
      throw new NotFoundError('Job', jobId);
    }

    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: job.project.organizationId,
          userId,
        },
      },
    });

    if (!membership) {
      throw new NotFoundError('Job', jobId);
    }

    return {
      ...this.mapToJobDTO(job),
      executions: job.executions,
      retries: job.retries,
      logs: job.logs,
    };
  }

  /**
   * List all execution attempts for a job
   */
  public async getJobExecutions(userId: string, jobId: string) {
    await this.verifyJobAccess(userId, jobId);

    const executions = await prisma.jobExecution.findMany({
      where: { jobId },
      orderBy: { attemptNumber: 'asc' },
    });

    return executions.map((e) => ({
      id: e.id,
      jobId: e.jobId,
      workerId: e.workerId,
      attemptNumber: e.attemptNumber,
      status: e.status,
      startedAt: e.startedAt,
      completedAt: e.completedAt,
      durationMs: e.durationMs,
      errorDetails: e.errorDetails,
      memoryUsageBytes: e.memoryUsageBytes ? Number(e.memoryUsageBytes) : null,
      createdAt: e.createdAt,
    }));
  }

  /**
   * List append-only stream logs for a job with optional level filtering
   */
  public async getJobLogs(userId: string, jobId: string, level?: string): Promise<JobLogDTO[]> {
    await this.verifyJobAccess(userId, jobId);

    const where: Record<string, unknown> = { jobId };
    if (level) {
      where.level = level.toUpperCase();
    }

    const logs = await prisma.jobLog.findMany({
      where,
      orderBy: { timestamp: 'asc' },
      take: 200,
    });

    return logs.map((l) => ({
      id: Number(l.id),
      jobId: l.jobId,
      jobExecutionId: l.jobExecutionId,
      workerId: l.workerId,
      level: l.level as any,
      message: l.message,
      metadata: l.metadata as Record<string, unknown> | null,
      createdAt: l.timestamp,
    }));
  }

  /**
   * List and filter jobs with pagination (offset + cursor support)
   */
  public async listJobs(userId: string, query: JobQueryFilter) {
    const memberships = await prisma.organizationMember.findMany({
      where: { userId },
      select: { organizationId: true },
    });

    const userOrgIds = memberships.map((m) => m.organizationId);

    const where: Record<string, unknown> = {
      project: {
        organizationId: { in: userOrgIds },
      },
    };

    if (query.projectId) {
      where.projectId = query.projectId;
    }

    if (query.queueId) {
      where.queueId = query.queueId;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.priority !== undefined) {
      where.priority = query.priority;
    }

    if (query.workerId) {
      where.claimedByWorkerId = query.workerId;
    }

    if (query.handlerType) {
      where.handlerType = query.handlerType;
    }

    if (query.fromDate || query.toDate) {
      where.createdAt = {
        ...(query.fromDate ? { gte: query.fromDate } : {}),
        ...(query.toDate ? { lte: query.toDate } : {}),
      };
    }

    const limit = Math.max(1, Math.min(100, query.limit || 25));
    const total = await prisma.job.count({ where });

    let jobs;
    let nextCursor: string | null = null;

    if (query.cursor) {
      jobs = await prisma.job.findMany({
        where,
        take: limit + 1,
        cursor: { id: query.cursor },
        skip: 1,
        orderBy: { id: 'asc' },
      });

      if (jobs.length > limit) {
        const nextItem = jobs.pop();
        nextCursor = nextItem?.id || null;
      }
    } else {
      const page = Math.max(1, query.page || 1);
      const skip = (page - 1) * limit;

      jobs = await prisma.job.findMany({
        where,
        take: limit,
        skip,
        orderBy: { [query.sortBy || 'createdAt']: query.sortOrder || 'desc' },
      });
    }

    const page = Math.max(1, query.page || 1);
    const totalPages = Math.ceil(total / limit) || 1;

    return {
      jobs: jobs.map((j) => this.mapToJobDTO(j)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages || !!nextCursor,
        hasPrevPage: page > 1,
        cursor: query.cursor || null,
        nextCursor,
      },
    };
  }

  /**
   * Cancel a job (enforces state machine transition)
   */
  public async cancelJob(userId: string, jobId: string): Promise<JobDTO> {
    const job = await this.verifyJobAccess(userId, jobId);

    validateJobTransition(job.status, 'CANCELLED');

    const updated = await prisma.job.update({
      where: { id: jobId },
      data: {
        status: 'CANCELLED',
        completedAt: new Date(),
      },
    });

    logger.info({ jobId, previousStatus: job.status }, 'Job cancelled');
    return this.mapToJobDTO(updated);
  }

  /**
   * Manually retry a failed or dead-lettered job
   */
  public async retryJob(userId: string, jobId: string): Promise<JobDTO> {
    const job = await this.verifyJobAccess(userId, jobId);

    validateJobTransition(job.status, 'QUEUED');

    const updated = await prisma.$transaction(async (tx) => {
      const retried = await tx.job.update({
        where: { id: jobId },
        data: {
          status: 'QUEUED',
          nextRunAt: new Date(),
          claimedAt: null,
          startedAt: null,
          completedAt: null,
          claimedByWorkerId: null,
        },
      });

      if (job.status === 'DEAD_LETTER') {
        await tx.deadLetterJob.updateMany({
          where: { jobId },
          data: {
            isResolved: true,
            resolvedAt: new Date(),
            resolvedByUserId: userId,
            resolutionNotes: 'Manual retry triggered by user via API',
          },
        });
      }

      return retried;
    });

    logger.info({ jobId, previousStatus: job.status }, 'Job manually re-queued for execution');
    return this.mapToJobDTO(updated);
  }

  private mapToJobDTO(job: any): JobDTO {
    return {
      id: job.id,
      projectId: job.projectId,
      queueId: job.queueId,
      name: job.name,
      handlerType: job.handlerType,
      status: job.status,
      priority: job.priority,
      payload: job.payload as Record<string, unknown>,
      result: job.result as Record<string, unknown> | null,
      errorDetails: job.errorDetails,
      idempotencyKey: job.idempotencyKey,
      nextRunAt: job.nextRunAt,
      claimedAt: job.claimedAt,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      attemptCount: job.attemptCount,
      maxAttempts: job.maxAttempts,
      timeoutMs: job.timeoutMs,
      retryPolicyId: job.retryPolicyId,
      claimedByWorkerId: job.claimedByWorkerId,
      batchId: job.batchId,
      scheduledJobId: job.scheduledJobId,
      parentJobId: job.parentJobId,
      version: job.version,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
  }
}

export const jobService = new JobService();
