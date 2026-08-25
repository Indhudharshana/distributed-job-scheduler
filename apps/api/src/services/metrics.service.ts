import { prisma } from '@scheduler/database';
import {
  SystemMetricsDTO,
  ErrorClassification,
  ErrorClassificationType,
  createLogger,
} from '@scheduler/shared';

const logger = createLogger({ name: 'metrics-service' });

export class MetricsService {
  /**
   * Aggregate real-time system metrics across accessible queues, workers, and executions
   */
  public async getSystemMetricsOverview(userId: string): Promise<SystemMetricsDTO> {
    const memberships = await prisma.organizationMember.findMany({
      where: { userId },
      select: { organizationId: true },
    });

    const userOrgIds = memberships.map((m) => m.organizationId);

    const projectFilter = {
      project: {
        organizationId: { in: userOrgIds },
      },
    };

    const oneHourAgo = new Date(Date.now() - 3600000);
    const staleThreshold = new Date(Date.now() - 30000);

    const [
      totalJobs,
      completedJobs,
      failedJobs,
      deadLetterJobs,
      queuedJobs,
      runningJobs,
      scheduledJobs,
      recentCompletedJobs,
      durationAggregate,
      activeWorkers,
      staleWorkers,
      retriedJobsCount,
      failedExecutions,
    ] = await Promise.all([
      prisma.job.count({ where: projectFilter }),
      prisma.job.count({ where: { ...projectFilter, status: 'COMPLETED' } }),
      prisma.job.count({ where: { ...projectFilter, status: 'FAILED' } }),
      prisma.job.count({ where: { ...projectFilter, status: 'DEAD_LETTER' } }),
      prisma.job.count({ where: { ...projectFilter, status: 'QUEUED' } }),
      prisma.job.count({ where: { ...projectFilter, status: { in: ['CLAIMED', 'RUNNING'] } } }),
      prisma.job.count({ where: { ...projectFilter, status: 'SCHEDULED' } }),
      prisma.job.count({
        where: {
          ...projectFilter,
          status: 'COMPLETED',
          completedAt: { gte: oneHourAgo },
        },
      }),
      prisma.jobExecution.aggregate({
        where: {
          job: projectFilter,
          status: 'COMPLETED',
          durationMs: { not: null },
        },
        _avg: { durationMs: true },
      }),
      prisma.worker.count({
        where: {
          status: 'ACTIVE',
          lastHeartbeatAt: { gte: staleThreshold },
        },
      }),
      prisma.worker.count({
        where: {
          status: 'ACTIVE',
          lastHeartbeatAt: { lt: staleThreshold },
        },
      }),
      prisma.job.count({
        where: {
          ...projectFilter,
          attemptCount: { gt: 0 },
        },
      }),
      prisma.jobExecution.findMany({
        where: {
          job: projectFilter,
          status: { in: ['FAILED', 'TIMED_OUT'] },
        },
        take: 200,
        select: { status: true, errorDetails: true },
      }),
    ]);

    // Calculate rates and averages
    const averageExecutionDurationMs = Math.round(durationAggregate._avg.durationMs || 0);
    const jobsPerMinute = parseFloat((recentCompletedJobs / 60).toFixed(2));
    const queueDepth = queuedJobs + runningJobs;

    const terminalJobs = completedJobs + failedJobs + deadLetterJobs;
    const successRatePercent =
      terminalJobs > 0 ? parseFloat(((completedJobs / terminalJobs) * 100).toFixed(2)) : 100.0;

    const retryRatePercent =
      totalJobs > 0 ? parseFloat(((retriedJobsCount / totalJobs) * 100).toFixed(2)) : 0.0;

    // Error Classification Breakdown
    const errorClassifications: Record<ErrorClassificationType, number> = {
      [ErrorClassification.VALIDATION_ERROR]: 0,
      [ErrorClassification.BUSINESS_ERROR]: 0,
      [ErrorClassification.INFRASTRUCTURE_ERROR]: 0,
      [ErrorClassification.EXECUTION_ERROR]: 0,
      [ErrorClassification.TIMEOUT]: 0,
      [ErrorClassification.WORKER_FAILURE]: 0,
    };

    for (const exec of failedExecutions) {
      if (exec.status === 'TIMED_OUT') {
        errorClassifications[ErrorClassification.TIMEOUT]++;
        continue;
      }

      const errStr = JSON.stringify(exec.errorDetails || '').toLowerCase();
      if (errStr.includes('validation') || errStr.includes('zod') || errStr.includes('invalid')) {
        errorClassifications[ErrorClassification.VALIDATION_ERROR]++;
      } else if (errStr.includes('timeout') || errStr.includes('timed out')) {
        errorClassifications[ErrorClassification.TIMEOUT]++;
      } else if (errStr.includes('connect') || errStr.includes('econnrefused') || errStr.includes('database') || errStr.includes('prisma')) {
        errorClassifications[ErrorClassification.INFRASTRUCTURE_ERROR]++;
      } else if (errStr.includes('crash') || errStr.includes('stale') || errStr.includes('worker')) {
        errorClassifications[ErrorClassification.WORKER_FAILURE]++;
      } else if (errStr.includes('conflict') || errStr.includes('unauthorized') || errStr.includes('forbidden')) {
        errorClassifications[ErrorClassification.BUSINESS_ERROR]++;
      } else {
        errorClassifications[ErrorClassification.EXECUTION_ERROR]++;
      }
    }

    return {
      totalJobs,
      completedJobs,
      failedJobs,
      deadLetterJobs,
      queuedJobs,
      runningJobs,
      scheduledJobs,
      jobsPerMinute,
      averageExecutionDurationMs,
      queueDepth,
      activeWorkers,
      staleWorkers,
      retryRatePercent,
      successRatePercent,
      errorClassifications,
    };
  }
}

export const metricsService = new MetricsService();
