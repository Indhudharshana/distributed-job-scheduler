import { prisma } from './client.js';
import { createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'distributed-lock' });

export class DistributedLockService {
  /**
   * Acquire a cluster-wide non-blocking distributed lock using PostgreSQL Advisory Locks
   * @param lockKey Arbitrary unique string identifier for the critical section
   * @param action Async callback to execute exclusively under the lock
   */
  public static async withLock<T>(
    lockKey: string,
    action: () => Promise<T>,
  ): Promise<{ acquired: boolean; result?: T }> {
    // Convert string key into a stable 64-bit integer hash for PostgreSQL advisory locks
    let lockAcquired = false;

    try {
      const lockQuery = await prisma.$queryRaw<Array<{ pg_try_advisory_lock: boolean }>>`
        SELECT pg_try_advisory_lock(hashtext(${lockKey}))
      `;

      lockAcquired = lockQuery[0]?.pg_try_advisory_lock ?? false;

      if (!lockAcquired) {
        logger.debug({ lockKey }, 'Distributed lock is already held by another instance; skipping execution');
        return { acquired: false };
      }

      logger.debug({ lockKey }, 'Acquired cluster-wide distributed lock');
      const result = await action();
      return { acquired: true, result };
    } finally {
      if (lockAcquired) {
        try {
          await prisma.$queryRaw`
            SELECT pg_advisory_unlock(hashtext(${lockKey}))
          `;
          logger.debug({ lockKey }, 'Released cluster-wide distributed lock');
        } catch (unlockErr) {
          logger.error({ unlockErr, lockKey }, 'Error releasing PostgreSQL advisory lock');
        }
      }
    }
  }
}
