import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '@scheduler/database';
import { authenticateToken } from '../middleware/auth.middleware.js';

export const workerRouter = Router();

workerRouter.use(authenticateToken);

/**
 * @route   GET /api/workers
 * @desc    List all registered workers, status, concurrency limits, and last heartbeat
 * @access  Private
 */
workerRouter.get(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const workers = await prisma.worker.findMany({
        orderBy: { lastHeartbeatAt: 'desc' },
        include: {
          heartbeats: {
            orderBy: { timestamp: 'desc' },
            take: 1,
          },
        },
      });

      const staleThreshold = new Date(Date.now() - 30000);

      const mapped = workers.map((w) => {
        const isStale = w.status === 'ACTIVE' && w.lastHeartbeatAt < staleThreshold;
        return {
          id: w.id,
          hostname: w.hostname,
          processId: w.processId,
          status: isStale ? 'STALE' : w.status,
          rawStatus: w.status,
          concurrencyLimit: w.concurrencyLimit,
          activeJobsCount: w.activeJobsCount,
          startedAt: w.startedAt,
          lastHeartbeatAt: w.lastHeartbeatAt,
          stoppedAt: w.stoppedAt,
          lastHeartbeat: w.heartbeats[0]
            ? {
                timestamp: w.heartbeats[0].timestamp,
                memoryUsageBytes: w.heartbeats[0].memoryUsageBytes
                  ? Number(w.heartbeats[0].memoryUsageBytes)
                  : null,
                cpuUsagePercent: w.heartbeats[0].cpuUsagePercent,
              }
            : null,
          createdAt: w.createdAt,
        };
      });

      res.sendSuccess(mapped);
    } catch (error) {
      next(error);
    }
  },
);
