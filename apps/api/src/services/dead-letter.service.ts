import { prisma } from '@scheduler/database';
import {
  NotFoundError,
  ForbiddenError,
  PaginationQuery,
  DeadLetterJobDTO,
  JobRetryDTO,
  JobDTO,
  createLogger,
} from '@scheduler/shared';

const logger = createLogger({ name: 'dead-letter-service' });

export class DeadLetterService {
  /**
   * Helper to verify DLQ access and user organization membership (IDOR protection)
   */
  private async verifyDlqAccess(userId: string, dlqIdOrJobId: string) {
    const dlq = await prisma.deadLetterJob.findFirst({
      where: {
        OR: [{ id: dlqIdOrJobId }, { jobId: dlqIdOrJobId }],
      },
      include: {
        queue: {
          include: {
            project: { select: { organizationId: true } },
          },
        },
        job: true,
      },
    });

    if (!dlq) {
      throw new NotFoundError('DeadLetterJob', dlqIdOrJobId);
    }

    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: dlq.queue.project.organizationId,
          userId,
        },
      },
    });

    if (!membership) {
      throw new NotFoundError('DeadLetterJob', dlqIdOrJobId);
    }

    return dlq;
  }

  /**
   * List dead letter jobs with pagination and status filters
   */
  public async listDeadLetterJobs(
    userId: string,
    query: PaginationQuery & { queueId?: string; isResolved?: boolean },
  ): Promise<{
    deadLetterJobs: DeadLetterJobDTO[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasNextPage: boolean;
      hasPrevPage: boolean;
    };
  }> {
    const memberships = await prisma.organizationMember.findMany({
      where: { userId },
      select: { organizationId: true },
    });

    const userOrgIds = memberships.map((m) => m.organizationId);

    const where: Record<string, unknown> = {
      queue: {
        project: {
          organizationId: { in: userOrgIds },
        },
      },
    };

    if (query.queueId) {
      where.queueId = query.queueId;
    }

    if (query.isResolved !== undefined) {
      where.isResolved = query.isResolved;
    }

    const total = await prisma.deadLetterJob.count({ where });
    const page = Math.max(1, query.page || 1);
    const limit = Math.max(1, Math.min(100, query.limit || 25));
    const skip = (page - 1) * limit;

    const dlqItems = await prisma.deadLetterJob.findMany({
      where,
      take: limit,
      skip,
      orderBy: { failedAt: 'desc' },
      include: {
        job: { select: { name: true, handlerType: true, priority: true } },
        queue: { select: { name: true } },
      },
    });

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      deadLetterJobs: dlqItems.map((d) => ({
        id: d.id,
        jobId: d.jobId,
        queueId: d.queueId,
        originalError: d.originalError,
        attemptsCount: d.attemptsCount,
        payloadSnapshot: d.payloadSnapshot,
        failedAt: d.failedAt,
        isResolved: d.isResolved,
        resolvedAt: d.resolvedAt,
        resolvedByUserId: d.resolvedByUserId,
        resolutionNotes: d.resolutionNotes,
        createdAt: d.createdAt,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * Get dead letter job entry by ID with complete error trace and execution history
   */
  public async getDeadLetterJobById(userId: string, dlqId: string) {
    const dlq = await this.verifyDlqAccess(userId, dlqId);

    const executions = await prisma.jobExecution.findMany({
      where: { jobId: dlq.jobId },
      orderBy: { attemptNumber: 'asc' },
    });

    const retries = await prisma.jobRetry.findMany({
      where: { jobId: dlq.jobId },
      orderBy: { attemptNumber: 'asc' },
    });

    return {
      id: dlq.id,
      jobId: dlq.jobId,
      queueId: dlq.queueId,
      originalError: dlq.originalError,
      attemptsCount: dlq.attemptsCount,
      payloadSnapshot: dlq.payloadSnapshot,
      failedAt: dlq.failedAt,
      isResolved: dlq.isResolved,
      resolvedAt: dlq.resolvedAt,
      resolvedByUserId: dlq.resolvedByUserId,
      resolutionNotes: dlq.resolutionNotes,
      createdAt: dlq.createdAt,
      job: dlq.job,
      executions,
      retries,
    };
  }

  /**
   * Replay / manual retry a Dead Letter Queue job back to QUEUED
   */
  public async retryDeadLetterJob(userId: string, dlqId: string): Promise<{ success: boolean; job: JobDTO }> {
    const dlq = await this.verifyDlqAccess(userId, dlqId);

    const updatedJob = await prisma.$transaction(async (tx) => {
      // 1. Mark DLQ entry as resolved
      await tx.deadLetterJob.update({
        where: { id: dlq.id },
        data: {
          isResolved: true,
          resolvedAt: new Date(),
          resolvedByUserId: userId,
          resolutionNotes: 'Manual replay triggered by user via DLQ API',
        },
      });

      // 2. Re-queue Job for execution
      const job = await tx.job.update({
        where: { id: dlq.jobId },
        data: {
          status: 'QUEUED',
          nextRunAt: new Date(),
          claimedAt: null,
          startedAt: null,
          completedAt: null,
          claimedByWorkerId: null,
          version: { increment: 1 },
        },
      });

      // 3. Log user action
      await tx.jobLog.create({
        data: {
          jobId: dlq.jobId,
          level: 'INFO',
          message: `Job replayed from Dead Letter Queue by user ${userId}`,
        },
      });

      return job;
    });

    logger.info({ dlqId: dlq.id, jobId: dlq.jobId, userId }, 'DLQ job replayed and re-queued');

    return {
      success: true,
      job: {
        id: updatedJob.id,
        projectId: updatedJob.projectId,
        queueId: updatedJob.queueId,
        name: updatedJob.name,
        handlerType: updatedJob.handlerType,
        status: updatedJob.status,
        priority: updatedJob.priority,
        payload: updatedJob.payload as Record<string, unknown>,
        result: updatedJob.result as Record<string, unknown> | null,
        errorDetails: updatedJob.errorDetails,
        idempotencyKey: updatedJob.idempotencyKey,
        nextRunAt: updatedJob.nextRunAt,
        claimedAt: updatedJob.claimedAt,
        startedAt: updatedJob.startedAt,
        completedAt: updatedJob.completedAt,
        attemptCount: updatedJob.attemptCount,
        maxAttempts: updatedJob.maxAttempts,
        timeoutMs: updatedJob.timeoutMs,
        retryPolicyId: updatedJob.retryPolicyId,
        claimedByWorkerId: updatedJob.claimedByWorkerId,
        batchId: updatedJob.batchId,
        scheduledJobId: updatedJob.scheduledJobId,
        parentJobId: updatedJob.parentJobId,
        version: updatedJob.version,
        createdAt: updatedJob.createdAt,
        updatedAt: updatedJob.updatedAt,
      },
    };
  }

  /**
   * Manually resolve/dismiss a Dead Letter Queue entry without re-queueing
   */
  public async resolveDeadLetterJob(
    userId: string,
    dlqId: string,
    notes?: string,
  ): Promise<{ success: boolean; deadLetterJob: DeadLetterJobDTO }> {
    const dlq = await this.verifyDlqAccess(userId, dlqId);

    const resolved = await prisma.deadLetterJob.update({
      where: { id: dlq.id },
      data: {
        isResolved: true,
        resolvedAt: new Date(),
        resolvedByUserId: userId,
        resolutionNotes: notes || 'Resolved and acknowledged by operator',
      },
    });

    logger.info({ dlqId: dlq.id, jobId: dlq.jobId, userId }, 'DLQ job marked resolved');

    return {
      success: true,
      deadLetterJob: {
        id: resolved.id,
        jobId: resolved.jobId,
        queueId: resolved.queueId,
        originalError: resolved.originalError,
        attemptsCount: resolved.attemptsCount,
        payloadSnapshot: resolved.payloadSnapshot,
        failedAt: resolved.failedAt,
        isResolved: resolved.isResolved,
        resolvedAt: resolved.resolvedAt,
        resolvedByUserId: resolved.resolvedByUserId,
        resolutionNotes: resolved.resolutionNotes,
        createdAt: resolved.createdAt,
      },
    };
  }

  /**
   * Retrieve complete retry calculation history for a job
   */
  public async listJobRetries(userId: string, jobId: string): Promise<JobRetryDTO[]> {
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        project: { select: { organizationId: true } },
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

    const retries = await prisma.jobRetry.findMany({
      where: { jobId },
      orderBy: { attemptNumber: 'asc' },
    });

    return retries.map((r) => ({
      id: r.id,
      jobId: r.jobId,
      jobExecutionId: r.jobExecutionId,
      attemptNumber: r.attemptNumber,
      retryPolicyId: r.retryPolicyId,
      strategy: r.strategy,
      calculatedDelayMs: r.calculatedDelayMs,
      scheduledAt: r.scheduledAt,
      reason: r.reason,
      createdAt: r.createdAt,
    }));
  }
}

export const deadLetterService = new DeadLetterService();
