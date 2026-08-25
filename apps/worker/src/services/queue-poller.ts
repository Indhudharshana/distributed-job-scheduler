import { jobClaimService } from '@scheduler/database';
import { createLogger, WorkerStatusType, WorkerStatus } from '@scheduler/shared';
import { JobExecutor, jobExecutor } from './job-executor.js';

const logger = createLogger({ name: 'queue-poller' });

export class QueuePoller {
  private timer: NodeJS.Timeout | null = null;
  private isPolling = false;
  private workerId: string;
  private concurrency: number;
  private getStatus: () => WorkerStatusType;
  private activeExecutions = new Set<Promise<void>>();
  private executor: JobExecutor;

  constructor(
    workerId: string,
    concurrency: number,
    getStatus: () => WorkerStatusType,
    executor: JobExecutor = jobExecutor,
  ) {
    this.workerId = workerId;
    this.concurrency = concurrency;
    this.getStatus = getStatus;
    this.executor = executor;
  }

  public getActiveJobsCount(): number {
    return this.activeExecutions.size;
  }

  public start(pollIntervalMs = 500): void {
    if (this.timer) return;

    this.timer = setInterval(async () => {
      await this.pollOnce();
    }, pollIntervalMs);

    // Initial immediate poll
    void this.pollOnce();
    logger.debug({ workerId: this.workerId, pollIntervalMs, concurrency: this.concurrency }, 'Queue poller started');
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.debug({ workerId: this.workerId }, 'Queue poller stopped');
    }
  }

  /**
   * Single polling pass claiming available jobs up to concurrency limit
   */
  public async pollOnce(): Promise<number> {
    if (this.isPolling) return 0;
    if (this.getStatus() !== WorkerStatus.ACTIVE) return 0;

    const availableSlots = this.concurrency - this.activeExecutions.size;
    if (availableSlots <= 0) {
      return 0;
    }

    this.isPolling = true;
    let claimedCount = 0;

    try {
      // Claim jobs up to available slots
      for (let i = 0; i < availableSlots; i++) {
        if (this.getStatus() !== WorkerStatus.ACTIVE) break;

        const claimedJob = await jobClaimService.claimNextJob(this.workerId);
        if (!claimedJob) {
          // No more eligible jobs or queue concurrency reached
          break;
        }

        claimedCount++;
        const executionPromise = this.executor.execute(claimedJob, this.workerId)
          .catch((err) => {
            logger.error({ jobId: claimedJob.id, error: err }, 'Unhandled error in job executor');
          })
          .finally(() => {
            this.activeExecutions.delete(executionPromise);
          });

        this.activeExecutions.add(executionPromise);
      }
    } catch (error) {
      logger.error({ workerId: this.workerId, error }, 'Error occurred during queue poll');
    } finally {
      this.isPolling = false;
    }

    return claimedCount;
  }

  /**
   * Wait for all currently running executions to settle (used during graceful shutdown)
   */
  public async waitForActiveExecutions(timeoutMs = 15000): Promise<void> {
    const startTime = Date.now();

    while (this.activeExecutions.size > 0 && Date.now() - startTime < timeoutMs) {
      logger.info(
        { activeJobs: this.activeExecutions.size, elapsedMs: Date.now() - startTime },
        'Waiting for active in-flight jobs to complete before shutdown...',
      );
      await Promise.race([
        Promise.all(Array.from(this.activeExecutions)),
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
    }

    if (this.activeExecutions.size > 0) {
      logger.warn(
        { remainingJobs: this.activeExecutions.size },
        'Graceful shutdown timeout reached while active jobs were still executing',
      );
    }
  }
}
