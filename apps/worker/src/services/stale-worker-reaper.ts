import { prisma } from '@scheduler/database';
import { createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'stale-worker-reaper' });

export class StaleWorkerReaper {
  private timer: NodeJS.Timeout | null = null;
  private isReaping = false;

  public start(intervalMs = 15000, timeoutMs = 30000): void {
    if (this.timer) return;

    this.timer = setInterval(async () => {
      await this.reapStaleWorkers(timeoutMs);
    }, intervalMs);

    logger.debug({ intervalMs, timeoutMs }, 'Stale worker reaper started');
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.debug('Stale worker reaper stopped');
    }
  }

  /**
   * Find workers that missed their heartbeat window, mark them DEAD, and recover abandoned jobs
   */
  public async reapStaleWorkers(timeoutMs = 30000): Promise<{ reapedWorkersCount: number; recoveredJobsCount: number }> {
    if (this.isReaping) return { reapedWorkersCount: 0, recoveredJobsCount: 0 };
    this.isReaping = true;

    try {
      const cutoffTime = new Date(Date.now() - timeoutMs);

      // 1. Find dead workers
      const staleWorkers = await prisma.worker.findMany({
        where: {
          status: { in: ['ACTIVE', 'DRAINING'] },
          lastHeartbeatAt: { lt: cutoffTime },
        },
        select: { id: true, hostname: true, lastHeartbeatAt: true },
      });

      if (staleWorkers.length === 0) {
        return { reapedWorkersCount: 0, recoveredJobsCount: 0 };
      }

      const deadWorkerIds = staleWorkers.map((w) => w.id);
      logger.warn(
        { deadWorkerIds, count: deadWorkerIds.length, cutoffTime },
        'Detected stale/dead worker nodes without heartbeats. Reaping and recovering jobs...',
      );

      // 2. Mark dead workers & recover abandoned jobs in transaction
      const result = await prisma.$transaction(async (tx) => {
        // Mark workers DEAD
        await tx.worker.updateMany({
          where: { id: { in: deadWorkerIds } },
          data: { status: 'DEAD', stoppedAt: new Date() },
        });

        // Re-queue abandoned jobs back to QUEUED
        const recovered = await tx.job.updateMany({
          where: {
            claimedByWorkerId: { in: deadWorkerIds },
            status: { in: ['CLAIMED', 'RUNNING'] },
          },
          data: {
            status: 'QUEUED',
            claimedByWorkerId: null,
            claimedAt: null,
            startedAt: null,
            nextRunAt: new Date(),
            version: { increment: 1 },
          },
        });

        return {
          reapedWorkersCount: deadWorkerIds.length,
          recoveredJobsCount: recovered.count,
        };
      });

      logger.info(result, 'Stale worker reaping and job recovery completed');
      return result;
    } catch (error) {
      logger.error({ error }, 'Error during stale worker reaping pass');
      return { reapedWorkersCount: 0, recoveredJobsCount: 0 };
    } finally {
      this.isReaping = false;
    }
  }
}

export const staleWorkerReaper = new StaleWorkerReaper();
