import { prisma } from '@scheduler/database';
import {
  JobDTO,
  createLogger,
  calculateBackoffDelay,
  RetryStrategy,
  RetryStrategyType,
} from '@scheduler/shared';
import { handlerRegistry } from '../handlers/handler-registry.js';

const logger = createLogger({ name: 'job-executor' });

export class JobExecutor {
  /**
   * Execute a single claimed job with timeout race, retry orchestration, and DLQ handling
   */
  public async execute(job: JobDTO, workerId: string): Promise<void> {
    const attemptNumber = job.attemptCount + 1;
    const startTime = Date.now();

    logger.info(
      { jobId: job.id, queueId: job.queueId, attemptNumber, maxAttempts: job.maxAttempts, handlerType: job.handlerType },
      'Starting job execution',
    );

    // 1. Transition Job to RUNNING and create JobExecution record
    let executionRecord: any;
    try {
      const result = await prisma.$transaction(async (tx) => {
        const updatedJob = await tx.job.update({
          where: { id: job.id },
          data: {
            status: 'RUNNING',
            startedAt: new Date(),
            attemptCount: attemptNumber,
            version: { increment: 1 },
          },
        });

        const execution = await tx.jobExecution.create({
          data: {
            jobId: job.id,
            workerId,
            attemptNumber,
            status: 'RUNNING',
            startedAt: new Date(),
          },
        });

        await tx.jobLog.create({
          data: {
            jobId: job.id,
            jobExecutionId: execution.id,
            workerId,
            level: 'INFO',
            message: `Starting execution attempt #${attemptNumber} by worker ${workerId}`,
          },
        });

        return { job: updatedJob, execution };
      });

      executionRecord = result.execution;
    } catch (error) {
      logger.error({ jobId: job.id, error }, 'Failed to initialize job execution in database');
      return;
    }

    // 2. Execute Handler with Timeout Enforcement
    const handler = handlerRegistry.get(job.handlerType);
    const timeoutMs = job.timeoutMs || 300000;

    let handlerError: Error | null = null;
    let handlerResult: Record<string, unknown> | null = null;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new Error(`Job execution timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });

      const executionPromise = handler(job.payload, {
        jobId: job.id,
        attemptNumber,
      });

      const res = await Promise.race([executionPromise, timeoutPromise]);
      handlerResult = (res as Record<string, unknown>) || {};
    } catch (err: any) {
      handlerError = err instanceof Error ? err : new Error(String(err));
    }

    const durationMs = Date.now() - startTime;
    const memoryBytes = BigInt(process.memoryUsage().heapUsed);

    // 3. Handle SUCCESS
    if (!handlerError) {
      await this.handleSuccess(job, executionRecord.id, handlerResult || {}, durationMs, memoryBytes, workerId);
      return;
    }

    // 4. Handle FAILURE (Retry or Dead Letter Queue)
    await this.handleFailure(job, executionRecord.id, attemptNumber, handlerError, durationMs, memoryBytes, workerId);
  }

  private async handleSuccess(
    job: JobDTO,
    executionId: string,
    result: Record<string, unknown>,
    durationMs: number,
    memoryBytes: bigint,
    workerId: string,
  ): Promise<void> {
    logger.info({ jobId: job.id, durationMs }, 'Job completed successfully');

    await prisma.$transaction(async (tx) => {
      await tx.jobExecution.update({
        where: { id: executionId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          durationMs,
          memoryUsageBytes: memoryBytes,
        },
      });

      await tx.job.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          result: result as any,
          version: { increment: 1 },
        },
      });

      await tx.jobLog.create({
        data: {
          jobId: job.id,
          jobExecutionId: executionId,
          workerId,
          level: 'INFO',
          message: `Job completed successfully in ${durationMs}ms`,
        },
      });

      // Update Batch progress if applicable
      if (job.batchId) {
        await tx.jobBatch.update({
          where: { id: job.batchId },
          data: {
            completedJobs: { increment: 1 },
            pendingJobs: { decrement: 1 },
          },
        });
      }

      // Workflow Dependencies: Unblock child jobs waiting on this prerequisite
      const unblocked = await tx.job.updateMany({
        where: {
          parentJobId: job.id,
          status: 'SCHEDULED',
        },
        data: {
          status: 'QUEUED',
          nextRunAt: new Date(),
        },
      });

      if (unblocked.count > 0) {
        logger.info(
          { parentJobId: job.id, childJobsCount: unblocked.count },
          'Workflow dependency satisfied: Child jobs promoted to QUEUED',
        );
      }
    });
  }

  private async handleFailure(
    job: JobDTO,
    executionId: string,
    attemptNumber: number,
    error: Error,
    durationMs: number,
    memoryBytes: bigint,
    workerId: string,
  ): Promise<void> {
    const errorDetails = {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };

    const hasRemainingAttempts = attemptNumber < job.maxAttempts;

    if (hasRemainingAttempts) {
      // 1. Calculate Backoff Delay
      let strategy: RetryStrategyType = RetryStrategy.EXPONENTIAL;
      let initialDelayMs = 1000;
      let maxDelayMs = 60000;
      let backoffFactor = 2.0;
      let enableJitter = true;

      if (job.retryPolicyId) {
        const policy = await prisma.retryPolicy.findUnique({ where: { id: job.retryPolicyId } });
        if (policy) {
          strategy = policy.strategy;
          initialDelayMs = policy.initialDelayMs;
          maxDelayMs = policy.maxDelayMs;
          backoffFactor = policy.backoffFactor;
          enableJitter = policy.enableJitter;
        }
      }

      const calculatedDelayMs = calculateBackoffDelay({
        strategy,
        attemptNumber,
        initialDelayMs,
        maxDelayMs,
        backoffFactor,
        enableJitter,
      });

      const nextRunAt = new Date(Date.now() + calculatedDelayMs);

      logger.warn(
        { jobId: job.id, attemptNumber, maxAttempts: job.maxAttempts, calculatedDelayMs, nextRunAt },
        `Job attempt failed. Scheduling retry #${attemptNumber + 1}`,
      );

      await prisma.$transaction(async (tx) => {
        await tx.jobExecution.update({
          where: { id: executionId },
          data: {
            status: 'FAILED',
            completedAt: new Date(),
            durationMs,
            errorDetails,
            memoryUsageBytes: memoryBytes,
          },
        });

        await tx.jobRetry.create({
          data: {
            jobId: job.id,
            jobExecutionId: executionId,
            attemptNumber,
            retryPolicyId: job.retryPolicyId,
            strategy,
            calculatedDelayMs,
            scheduledAt: nextRunAt,
            reason: error.message,
          },
        });

        await tx.job.update({
          where: { id: job.id },
          data: {
            status: 'RETRY_WAITING',
            nextRunAt,
            errorDetails,
            version: { increment: 1 },
          },
        });

        await tx.jobLog.create({
          data: {
            jobId: job.id,
            jobExecutionId: executionId,
            workerId,
            level: 'WARN',
            message: `Execution attempt #${attemptNumber} failed: ${error.message}. Retry scheduled for ${nextRunAt.toISOString()}`,
          },
        });
      });
    } else {
      // 2. Move to Dead Letter Queue (DLQ)
      logger.error(
        { jobId: job.id, attemptNumber, maxAttempts: job.maxAttempts, error: error.message },
        'Job exhausted all retry attempts. Moving to Dead Letter Queue (DLQ)',
      );

      await prisma.$transaction(async (tx) => {
        await tx.jobExecution.update({
          where: { id: executionId },
          data: {
            status: 'FAILED',
            completedAt: new Date(),
            durationMs,
            errorDetails,
            memoryUsageBytes: memoryBytes,
          },
        });

        await tx.job.update({
          where: { id: job.id },
          data: {
            status: 'DEAD_LETTER',
            completedAt: new Date(),
            errorDetails,
            version: { increment: 1 },
          },
        });

        await tx.deadLetterJob.upsert({
          where: { jobId: job.id },
          create: {
            jobId: job.id,
            queueId: job.queueId,
            originalError: errorDetails,
            attemptsCount: attemptNumber,
            payloadSnapshot: job.payload as any,
          },
          update: {
            originalError: errorDetails,
            attemptsCount: attemptNumber,
            failedAt: new Date(),
          },
        });

        await tx.jobLog.create({
          data: {
            jobId: job.id,
            jobExecutionId: executionId,
            workerId,
            level: 'ERROR',
            message: `Job exhausted all ${attemptNumber} attempts and was moved to Dead Letter Queue. Error: ${error.message}`,
          },
        });

        if (job.batchId) {
          await tx.jobBatch.update({
            where: { id: job.batchId },
            data: {
              failedJobs: { increment: 1 },
              pendingJobs: { decrement: 1 },
            },
          });
        }

        // Workflow Dependencies: Cascade failure to dependent child jobs
        await tx.job.updateMany({
          where: {
            parentJobId: job.id,
            status: 'SCHEDULED',
          },
          data: {
            status: 'CANCELLED',
            completedAt: new Date(),
            errorDetails: {
              message: `Prerequisite parent job ${job.id} permanently failed into DLQ`,
              code: 'DEPENDENCY_FAILED',
            },
          },
        });
      });
    }
  }
}

export const jobExecutor = new JobExecutor();
