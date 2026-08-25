import { prisma } from '@scheduler/database';
import { createLogger, WorkerStatusType } from '@scheduler/shared';

const logger = createLogger({ name: 'heartbeat-service' });

export class HeartbeatService {
  private timer: NodeJS.Timeout | null = null;
  private workerId: string;
  private getActiveJobsCount: () => number;
  private getStatus: () => WorkerStatusType;

  constructor(
    workerId: string,
    getActiveJobsCount: () => number,
    getStatus: () => WorkerStatusType,
  ) {
    this.workerId = workerId;
    this.getActiveJobsCount = getActiveJobsCount;
    this.getStatus = getStatus;
  }

  public start(intervalMs = 5000): void {
    if (this.timer) return;

    this.timer = setInterval(async () => {
      await this.sendHeartbeat();
    }, intervalMs);

    // Send immediate initial heartbeat
    void this.sendHeartbeat();
    logger.debug({ workerId: this.workerId, intervalMs }, 'Heartbeat service started');
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.debug({ workerId: this.workerId }, 'Heartbeat service stopped');
    }
  }

  public async sendHeartbeat(): Promise<void> {
    const activeJobsCount = this.getActiveJobsCount();
    const status = this.getStatus();
    const memory = process.memoryUsage();
    const memoryBytes = BigInt(memory.heapUsed);

    try {
      await prisma.$transaction([
        prisma.worker.update({
          where: { id: this.workerId },
          data: {
            lastHeartbeatAt: new Date(),
            activeJobsCount,
            status,
          },
        }),
        prisma.workerHeartbeat.create({
          data: {
            workerId: this.workerId,
            activeExecutionsCount: activeJobsCount,
            memoryUsageBytes: memoryBytes,
            cpuUsagePercent: 0.0, // CPU metric placeholder
          },
        }),
      ]);

      logger.debug(
        { workerId: this.workerId, status, activeJobsCount, memoryMb: Math.round(Number(memoryBytes) / 1024 / 1024) },
        'Heartbeat successfully written to database',
      );
    } catch (error) {
      logger.warn({ workerId: this.workerId, error }, 'Failed to record worker heartbeat');
    }
  }
}
