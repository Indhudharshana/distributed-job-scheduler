import os from 'os';
import { nanoid } from 'nanoid';
import { prisma, checkDatabaseHealth, disconnectPrisma, schedulerService, SchedulerService } from '@scheduler/database';
import { createLogger, WorkerStatus, WorkerStatusType } from '@scheduler/shared';
import { HeartbeatService } from './heartbeat.service.js';
import { QueuePoller } from './queue-poller.js';
import { StaleWorkerReaper, staleWorkerReaper } from './stale-worker-reaper.js';
import { JobExecutor, jobExecutor } from './job-executor.js';

const logger = createLogger({ name: 'worker-manager' });

export interface WorkerManagerOptions {
  workerId?: string;
  concurrency?: number;
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  staleWorkerTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  enableScheduler?: boolean;
  schedulerIntervalMs?: number;
  executor?: JobExecutor;
  scheduler?: SchedulerService;
}

export class WorkerManager {
  public readonly workerId: string;
  public readonly concurrency: number;
  public readonly pollIntervalMs: number;
  public readonly heartbeatIntervalMs: number;
  public readonly staleWorkerTimeoutMs: number;
  public readonly shutdownTimeoutMs: number;
  public readonly enableScheduler: boolean;
  public readonly schedulerIntervalMs: number;

  private status: WorkerStatusType = WorkerStatus.IDLE;
  private heartbeatService: HeartbeatService;
  private queuePoller: QueuePoller;
  private reaper: StaleWorkerReaper;
  private scheduler: SchedulerService;
  private isShuttingDown = false;

  constructor(options: WorkerManagerOptions = {}) {
    const hostname = os.hostname();
    this.workerId = options.workerId || `worker-${hostname}-${process.pid}-${nanoid(6)}`;
    this.concurrency = options.concurrency || 10;
    this.pollIntervalMs = options.pollIntervalMs || 500;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs || 5000;
    this.staleWorkerTimeoutMs = options.staleWorkerTimeoutMs || 30000;
    this.shutdownTimeoutMs = options.shutdownTimeoutMs || 15000;
    this.enableScheduler = options.enableScheduler ?? true;
    this.schedulerIntervalMs = options.schedulerIntervalMs || 1000;

    const executor = options.executor || jobExecutor;
    this.scheduler = options.scheduler || schedulerService;

    this.queuePoller = new QueuePoller(
      this.workerId,
      this.concurrency,
      () => this.status,
      executor,
    );

    this.heartbeatService = new HeartbeatService(
      this.workerId,
      () => this.queuePoller.getActiveJobsCount(),
      () => this.status,
    );

    this.reaper = staleWorkerReaper;
  }

  public getStatus(): WorkerStatusType {
    return this.status;
  }

  public getActiveJobsCount(): number {
    return this.queuePoller.getActiveJobsCount();
  }

  /**
   * Start worker: register in DB, start heartbeat, start reaper, start scheduler, start queue poller
   */
  public async start(): Promise<void> {
    logger.info(
      {
        workerId: this.workerId,
        concurrency: this.concurrency,
        hostname: os.hostname(),
        processId: process.pid,
      },
      'Initializing and registering worker daemon...',
    );

    // 1. Health check database
    const dbHealth = await checkDatabaseHealth();
    if (dbHealth.status === 'down') {
      logger.warn({ error: dbHealth.error }, 'Database connection not ready on startup; proceeding with retry loop');
    }

    // 2. Register worker row in database
    try {
      const existing = await prisma.worker.findUnique({ where: { id: this.workerId } });
      if (existing) {
        await prisma.worker.update({
          where: { id: this.workerId },
          data: {
            status: 'ACTIVE',
            lastHeartbeatAt: new Date(),
            stoppedAt: null,
          },
        });
      } else {
        await prisma.worker.create({
          data: {
            id: this.workerId,
            hostname: os.hostname(),
            processId: process.pid,
            status: 'ACTIVE',
            concurrencyLimit: this.concurrency,
            activeJobsCount: 0,
            startedAt: new Date(),
            lastHeartbeatAt: new Date(),
          },
        });
      }
      logger.info({ workerId: this.workerId }, 'Worker node registered in database');
    } catch (error) {
      logger.error({ workerId: this.workerId, error }, 'Failed to register worker in database');
    }

    // 3. Update internal state to ACTIVE
    this.status = WorkerStatus.ACTIVE;

    // 4. Start background subservices
    this.heartbeatService.start(this.heartbeatIntervalMs);
    this.reaper.start(15000, this.staleWorkerTimeoutMs);

    if (this.enableScheduler) {
      this.scheduler.start(this.schedulerIntervalMs);
    }

    this.queuePoller.start(this.pollIntervalMs);

    // 5. Attach process shutdown handlers
    this.setupSignalHandlers();

    logger.info({ workerId: this.workerId }, 'Worker daemon running and actively processing queue');
  }

  /**
   * Gracefully shut down worker node:
   * 1. Stop polling loop
   * 2. Mark worker as DRAINING
   * 3. Await in-flight jobs to complete up to timeout
   * 4. Mark worker as TERMINATED
   * 5. Stop heartbeat, reaper, and scheduler
   * 6. Disconnect database
   */
  public async shutdown(): Promise<void> {
    if (this.isShuttingDown) return;
    this.isShuttingDown = true;

    logger.info({ workerId: this.workerId }, 'Initiating graceful worker shutdown sequence...');
    this.status = WorkerStatus.DRAINING;

    // 1. Stop accepting new jobs & pause scheduler
    this.queuePoller.stop();
    if (this.enableScheduler) {
      this.scheduler.stop();
    }

    // 2. Update DB status to DRAINING
    try {
      await prisma.worker.update({
        where: { id: this.workerId },
        data: { status: 'DRAINING' },
      });
    } catch (err) {
      logger.debug({ error: err }, 'Could not update status to DRAINING');
    }

    // 3. Wait for in-flight jobs to finish cleanly
    await this.queuePoller.waitForActiveExecutions(this.shutdownTimeoutMs);

    // 4. Mark worker as TERMINATED in DB
    this.status = WorkerStatus.TERMINATED;
    try {
      await prisma.worker.update({
        where: { id: this.workerId },
        data: {
          status: 'TERMINATED',
          stoppedAt: new Date(),
          activeJobsCount: 0,
        },
      });
    } catch (err) {
      logger.debug({ error: err }, 'Could not update status to TERMINATED');
    }

    // 5. Stop auxiliary services
    this.heartbeatService.stop();
    this.reaper.stop();

    // 6. Close database connections
    await disconnectPrisma();

    logger.info({ workerId: this.workerId }, 'Worker gracefully terminated. Shutdown complete.');
  }

  private setupSignalHandlers(): void {
    const handleShutdown = async (signal: string) => {
      logger.info({ signal }, `Received ${signal} signal. Shutting down worker...`);
      await this.shutdown();
      process.exit(0);
    };

    process.on('SIGINT', () => void handleShutdown('SIGINT'));
    process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
  }
}
