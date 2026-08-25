import os from 'os';
import { createLogger, WorkerStatus, WorkerStatusType } from '@scheduler/shared';
import { checkDatabaseHealth, disconnectPrisma } from '@scheduler/database';

export interface WorkerOptions {
  workerId: string;
  concurrency: number;
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
}

export class WorkerEngine {
  public readonly id: string;
  public readonly concurrency: number;
  public readonly pollIntervalMs: number;
  public readonly heartbeatIntervalMs: number;

  private status: WorkerStatusType = WorkerStatus.IDLE;
  private activeJobsCount = 0;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private logger = createLogger({ name: 'worker-engine' });
  private isShuttingDown = false;

  constructor(options: WorkerOptions) {
    this.id = options.workerId;
    this.concurrency = options.concurrency;
    this.pollIntervalMs = options.pollIntervalMs;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs;
  }

  public getStatus(): WorkerStatusType {
    return this.status;
  }

  public getActiveJobsCount(): number {
    return this.activeJobsCount;
  }

  public async start(): Promise<void> {
    this.logger.info(
      {
        workerId: this.id,
        concurrency: this.concurrency,
        hostname: os.hostname(),
        pid: process.pid,
      },
      'Starting worker engine...',
    );

    // 1. Verify Database connectivity
    const dbHealth = await checkDatabaseHealth();
    if (dbHealth.status === 'down') {
      this.logger.warn({ error: dbHealth.error }, 'Database connection not available yet on worker startup. Will retry.');
    } else {
      this.logger.info({ latencyMs: dbHealth.latencyMs }, 'Worker successfully connected to database');
    }

    // 2. Transition to ACTIVE status
    this.status = WorkerStatus.ACTIVE;

    // 3. Start Heartbeat Timer
    this.startHeartbeat();

    this.logger.info({ workerId: this.id }, 'Worker engine started and ready for execution');
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = setInterval(async () => {
      await this.sendHeartbeat();
    }, this.heartbeatIntervalMs);

    // Initial heartbeat
    void this.sendHeartbeat();
  }

  public async sendHeartbeat(): Promise<void> {
    if (this.status === WorkerStatus.TERMINATED) return;

    try {
      const memoryUsage = process.memoryUsage();
      this.logger.debug(
        {
          workerId: this.id,
          status: this.status,
          activeJobs: this.activeJobsCount,
          rssMb: Math.round(memoryUsage.rss / 1024 / 1024),
        },
        'Worker heartbeat emitted',
      );
    } catch (error) {
      this.logger.error({ error }, 'Failed to emit heartbeat');
    }
  }

  public async shutdown(timeoutMs = 15000): Promise<void> {
    if (this.isShuttingDown) return;
    this.isShuttingDown = true;

    this.logger.info({ workerId: this.id }, 'Initiating graceful worker shutdown...');
    this.status = WorkerStatus.DRAINING;

    // Stop heartbeat timer
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    // Wait for in-flight jobs to complete or timeout
    const startTime = Date.now();
    while (this.activeJobsCount > 0 && Date.now() - startTime < timeoutMs) {
      this.logger.info(
        { remainingJobs: this.activeJobsCount },
        'Waiting for running jobs to finish before stopping...',
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    if (this.activeJobsCount > 0) {
      this.logger.warn(
        { remainingJobs: this.activeJobsCount },
        'Shutdown timeout reached with active jobs still in flight',
      );
    }

    this.status = WorkerStatus.TERMINATED;
    await disconnectPrisma();

    this.logger.info({ workerId: this.id }, 'Worker shutdown complete.');
  }
}
