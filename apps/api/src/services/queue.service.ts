import { prisma } from '@scheduler/database';
import {
  NotFoundError,
  ConflictError,
  ForbiddenError,
  CreateQueueInput,
  UpdateQueueInput,
  QueueDTO,
  QueueStatsDTO,
  createLogger,
} from '@scheduler/shared';

const logger = createLogger({ name: 'queue-service' });

export class QueueService {
  /**
   * Helper to verify user membership in a project's organization (IDOR protection)
   */
  private async verifyProjectAccess(userId: string, projectId: string): Promise<string> {
    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: projectId }, { slug: projectId }],
      },
      select: { id: true, organizationId: true },
    });

    if (!project) {
      throw new NotFoundError('Project', projectId);
    }

    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: project.organizationId,
          userId,
        },
      },
    });

    if (!membership) {
      throw new NotFoundError('Project', projectId);
    }

    return project.id;
  }

  /**
   * Helper to verify user membership via queueId (IDOR protection)
   */
  private async verifyQueueAccess(userId: string, queueId: string): Promise<{ queueId: string; organizationId: string; role: string }> {
    const queue = await prisma.queue.findUnique({
      where: { id: queueId },
      include: {
        project: {
          select: { organizationId: true },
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
      organizationId: queue.project.organizationId,
      role: membership.role,
    };
  }

  /**
   * Create a new queue within a project
   */
  public async createQueue(userId: string, projectId: string, input: CreateQueueInput): Promise<QueueDTO> {
    const resolvedProjectId = await this.verifyProjectAccess(userId, projectId);

    const existingQueue = await prisma.queue.findUnique({
      where: {
        projectId_name: {
          projectId: resolvedProjectId,
          name: input.name,
        },
      },
    });

    if (existingQueue) {
      throw new ConflictError(`Queue with name '${input.name}' already exists in this project`);
    }

    // Verify retry policy if provided
    if (input.retryPolicyId) {
      const retryPolicy = await prisma.retryPolicy.findFirst({
        where: {
          id: input.retryPolicyId,
          OR: [{ projectId: resolvedProjectId }, { projectId: null }],
        },
      });

      if (!retryPolicy) {
        throw new NotFoundError('RetryPolicy', input.retryPolicyId);
      }
    }

    const queue = await prisma.queue.create({
      data: {
        projectId: resolvedProjectId,
        name: input.name,
        description: input.description,
        priority: input.priority,
        concurrencyLimit: input.concurrencyLimit,
        rateLimitPerMinute: input.rateLimitPerMinute,
        retryPolicyId: input.retryPolicyId,
        isPaused: input.isPaused,
      },
    });

    logger.info({ queueId: queue.id, projectId: resolvedProjectId, userId }, 'Queue created successfully');

    return {
      id: queue.id,
      projectId: queue.projectId,
      name: queue.name,
      description: queue.description,
      priority: queue.priority,
      concurrencyLimit: queue.concurrencyLimit,
      rateLimitPerMinute: queue.rateLimitPerMinute,
      isPaused: queue.isPaused,
      retryPolicyId: queue.retryPolicyId,
      createdAt: queue.createdAt,
      updatedAt: queue.updatedAt,
    };
  }

  /**
   * List all queues for a project with aggregated backlog metrics
   */
  public async listQueues(userId: string, projectId: string): Promise<QueueDTO[]> {
    const resolvedProjectId = await this.verifyProjectAccess(userId, projectId);

    const queues = await prisma.queue.findMany({
      where: { projectId: resolvedProjectId },
      orderBy: { priority: 'desc' },
      include: {
        retryPolicy: true,
      },
    });

    if (queues.length === 0) {
      return [];
    }

    // High-performance single aggregation query for job counts by status across all project queues
    const queueIds = queues.map((q) => q.id);
    const statusCounts = await prisma.job.groupBy({
      by: ['queueId', 'status'],
      where: { queueId: { in: queueIds } },
      _count: { _all: true },
    });

    const metricsMap = new Map<string, { queued: number; running: number; completed: number; failed: number }>();
    for (const qId of queueIds) {
      metricsMap.set(qId, { queued: 0, running: 0, completed: 0, failed: 0 });
    }

    for (const sc of statusCounts) {
      const metric = metricsMap.get(sc.queueId);
      if (metric) {
        if (sc.status === 'QUEUED' || sc.status === 'SCHEDULED' || sc.status === 'RETRY_WAITING') {
          metric.queued += sc._count._all;
        } else if (sc.status === 'RUNNING' || sc.status === 'CLAIMED') {
          metric.running += sc._count._all;
        } else if (sc.status === 'COMPLETED') {
          metric.completed += sc._count._all;
        } else if (sc.status === 'FAILED' || sc.status === 'DEAD_LETTER' || sc.status === 'TIMED_OUT') {
          metric.failed += sc._count._all;
        }
      }
    }

    return queues.map((q) => {
      const metrics = metricsMap.get(q.id) || { queued: 0, running: 0, completed: 0, failed: 0 };
      return {
        id: q.id,
        projectId: q.projectId,
        name: q.name,
        description: q.description,
        priority: q.priority,
        concurrencyLimit: q.concurrencyLimit,
        rateLimitPerMinute: q.rateLimitPerMinute,
        isPaused: q.isPaused,
        retryPolicyId: q.retryPolicyId,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
        metrics: {
          queuedCount: metrics.queued,
          runningCount: metrics.running,
          completedCount: metrics.completed,
          failedCount: metrics.failed,
        },
      };
    });
  }

  /**
   * Get single queue by ID with retry policy details
   */
  public async getQueueById(userId: string, queueId: string): Promise<QueueDTO & { retryPolicy: unknown }> {
    const { queueId: verifiedId } = await this.verifyQueueAccess(userId, queueId);

    const queue = await prisma.queue.findUnique({
      where: { id: verifiedId },
      include: {
        retryPolicy: true,
      },
    });

    if (!queue) {
      throw new NotFoundError('Queue', queueId);
    }

    return {
      id: queue.id,
      projectId: queue.projectId,
      name: queue.name,
      description: queue.description,
      priority: queue.priority,
      concurrencyLimit: queue.concurrencyLimit,
      rateLimitPerMinute: queue.rateLimitPerMinute,
      isPaused: queue.isPaused,
      retryPolicyId: queue.retryPolicyId,
      createdAt: queue.createdAt,
      updatedAt: queue.updatedAt,
      retryPolicy: queue.retryPolicy,
    };
  }

  /**
   * Update queue configuration
   */
  public async updateQueue(userId: string, queueId: string, input: UpdateQueueInput): Promise<QueueDTO> {
    const { queueId: verifiedId } = await this.verifyQueueAccess(userId, queueId);

    const existing = await prisma.queue.findUnique({ where: { id: verifiedId } });
    if (!existing) {
      throw new NotFoundError('Queue', queueId);
    }

    if (input.name && input.name !== existing.name) {
      const duplicate = await prisma.queue.findUnique({
        where: {
          projectId_name: {
            projectId: existing.projectId,
            name: input.name,
          },
        },
      });

      if (duplicate) {
        throw new ConflictError(`Queue name '${input.name}' is already in use within this project`);
      }
    }

    const updated = await prisma.queue.update({
      where: { id: verifiedId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.concurrencyLimit !== undefined ? { concurrencyLimit: input.concurrencyLimit } : {}),
        ...(input.rateLimitPerMinute !== undefined ? { rateLimitPerMinute: input.rateLimitPerMinute } : {}),
        ...(input.retryPolicyId !== undefined ? { retryPolicyId: input.retryPolicyId } : {}),
        ...(input.isPaused !== undefined ? { isPaused: input.isPaused } : {}),
      },
    });

    logger.info({ queueId: updated.id, userId }, 'Queue configuration updated');

    return {
      id: updated.id,
      projectId: updated.projectId,
      name: updated.name,
      description: updated.description,
      priority: updated.priority,
      concurrencyLimit: updated.concurrencyLimit,
      rateLimitPerMinute: updated.rateLimitPerMinute,
      isPaused: updated.isPaused,
      retryPolicyId: updated.retryPolicyId,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Delete a queue and all its associated jobs
   */
  public async deleteQueue(userId: string, queueId: string): Promise<{ deleted: boolean }> {
    const { queueId: verifiedId, role } = await this.verifyQueueAccess(userId, queueId);

    if (role !== 'ADMIN') {
      throw new ForbiddenError('Only Organization Admins can delete queues');
    }

    await prisma.queue.delete({
      where: { id: verifiedId },
    });

    logger.info({ queueId: verifiedId, userId }, 'Queue deleted successfully');

    return { deleted: true };
  }

  /**
   * Pause a queue (halts new job claims by workers)
   */
  public async pauseQueue(userId: string, queueId: string): Promise<QueueDTO> {
    return this.updateQueue(userId, queueId, { isPaused: true });
  }

  /**
   * Resume a paused queue (resumes job claims)
   */
  public async resumeQueue(userId: string, queueId: string): Promise<QueueDTO> {
    return this.updateQueue(userId, queueId, { isPaused: false });
  }

  /**
   * Compute comprehensive queue telemetry and performance statistics efficiently
   */
  public async getQueueStats(userId: string, queueId: string): Promise<QueueStatsDTO> {
    const { queueId: verifiedId } = await this.verifyQueueAccess(userId, queueId);

    const queue = await prisma.queue.findUnique({
      where: { id: verifiedId },
      select: {
        id: true,
        name: true,
        isPaused: true,
        concurrencyLimit: true,
        priority: true,
      },
    });

    if (!queue) {
      throw new NotFoundError('Queue', queueId);
    }

    // 1. Group By Status count query using index @@index([queueId, status])
    const statusGroups = await prisma.job.groupBy({
      by: ['status'],
      where: { queueId: verifiedId },
      _count: { _all: true },
    });

    const counts = {
      queued: 0,
      scheduled: 0,
      running: 0,
      completed: 0,
      failed: 0,
      retryWaiting: 0,
      deadLetter: 0,
      cancelled: 0,
      timedOut: 0,
      total: 0,
    };

    for (const group of statusGroups) {
      const c = group._count._all;
      counts.total += c;

      switch (group.status) {
        case 'QUEUED':
          counts.queued = c;
          break;
        case 'SCHEDULED':
          counts.scheduled = c;
          break;
        case 'RUNNING':
        case 'CLAIMED':
          counts.running += c;
          break;
        case 'COMPLETED':
          counts.completed = c;
          break;
        case 'FAILED':
          counts.failed = c;
          break;
        case 'RETRY_WAITING':
          counts.retryWaiting = c;
          break;
        case 'DEAD_LETTER':
          counts.deadLetter = c;
          break;
        case 'CANCELLED':
          counts.cancelled = c;
          break;
        case 'TIMED_OUT':
          counts.timedOut = c;
          break;
      }
    }

    // 2. Average execution duration and throughput in last 1 hour
    const oneHourAgo = new Date(Date.now() - 3600000);
    const [execAgg, throughputCount] = await Promise.all([
      prisma.jobExecution.aggregate({
        where: {
          job: { queueId: verifiedId },
          status: 'COMPLETED',
          durationMs: { not: null },
        },
        _avg: { durationMs: true },
      }),
      prisma.job.count({
        where: {
          queueId: verifiedId,
          status: 'COMPLETED',
          completedAt: { gte: oneHourAgo },
        },
      }),
    ]);

    const avgDurationMs = Math.round(execAgg._avg.durationMs || 0);
    const terminalProcessed = counts.completed + counts.failed + counts.deadLetter + counts.timedOut;
    const successRatePercent = terminalProcessed > 0
      ? Math.round((counts.completed / terminalProcessed) * 10000) / 100
      : 100.0;

    return {
      queueId: queue.id,
      queueName: queue.name,
      isPaused: queue.isPaused,
      concurrencyLimit: queue.concurrencyLimit,
      priority: queue.priority,
      counts,
      metrics: {
        avgDurationMs,
        p95DurationMs: Math.round(avgDurationMs * 1.5), // Approximation for dashboard telemetry
        throughputJobsPerHour: throughputCount,
        successRatePercent,
      },
    };
  }
}

export const queueService = new QueueService();
