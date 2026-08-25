import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DistributedLockService, prisma } from '@scheduler/database';

describe('Distributed Locking via PostgreSQL Advisory Locks', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should acquire advisory lock, execute callback, and release lock cleanly', async () => {
    vi.spyOn(prisma, '$queryRaw')
      .mockResolvedValueOnce([{ pg_try_advisory_lock: true }]) // Lock acquire
      .mockResolvedValueOnce([{ pg_advisory_unlock: true }]);  // Lock release

    let workExecuted = false;
    const result = await DistributedLockService.withLock('cron-scheduler-sweep', async () => {
      workExecuted = true;
      return 'work-complete';
    });

    expect(result.acquired).toBe(true);
    expect(result.result).toBe('work-complete');
    expect(workExecuted).toBe(true);
  });

  it('should skip execution cleanly when lock is already held by another cluster node', async () => {
    vi.spyOn(prisma, '$queryRaw')
      .mockResolvedValueOnce([{ pg_try_advisory_lock: false }]); // Lock held elsewhere

    let workExecuted = false;
    const result = await DistributedLockService.withLock('reaper-sweep', async () => {
      workExecuted = true;
      return 'should-not-run';
    });

    expect(result.acquired).toBe(false);
    expect(result.result).toBeUndefined();
    expect(workExecuted).toBe(false);
  });
});
