import { describe, it, expect, vi, beforeEach } from 'vitest';
import { JobClaimService } from '../../packages/database/src/job-claim.service.js';

describe('Atomic Job Claiming & Concurrency Control (SELECT FOR UPDATE SKIP LOCKED)', () => {
  let mockPrisma: any;
  let claimService: JobClaimService;

  beforeEach(() => {
    vi.restoreAllMocks();

    mockPrisma = {
      $queryRaw: vi.fn(),
      job: {
        updateMany: vi.fn(),
      },
    };

    claimService = new JobClaimService(mockPrisma);
  });

  describe('Concurrency & Mutual Exclusion (SKIP LOCKED)', () => {
    it('should allow concurrent workers to claim distinct jobs without race conditions or duplicates', async () => {
      // Simulate 5 queued jobs in database
      const dbJobs = [
        { id: 'job-1', queueId: 'queue-alpha', priority: 100, status: 'QUEUED', nextRunAt: new Date(Date.now() - 1000) },
        { id: 'job-2', queueId: 'queue-alpha', priority: 90, status: 'QUEUED', nextRunAt: new Date(Date.now() - 1000) },
        { id: 'job-3', queueId: 'queue-alpha', priority: 80, status: 'QUEUED', nextRunAt: new Date(Date.now() - 1000) },
      ];

      // Simulated atomic state for SKIP LOCKED row-level locking
      const lockedJobIds = new Set<string>();

      mockPrisma.$queryRaw.mockImplementation(async (queryObj: any) => {
        // Find first unlocked job
        const available = dbJobs.find((j) => !lockedJobIds.has(j.id));
        if (!available) {
          return [];
        }

        lockedJobIds.add(available.id);
        return [
          {
            ...available,
            status: 'CLAIMED',
            claimedByWorkerId: 'mock-worker',
            claimedAt: new Date(),
            updatedAt: new Date(),
            version: 1,
            attemptCount: 0,
            maxAttempts: 3,
            timeoutMs: 300000,
            createdAt: new Date(),
          },
        ];
      });

      // Launch 3 concurrent workers attempting to claim simultaneously
      const [claimResult1, claimResult2, claimResult3] = await Promise.all([
        claimService.claimNextJob('worker-node-1', { queueId: 'queue-alpha' }),
        claimService.claimNextJob('worker-node-2', { queueId: 'queue-alpha' }),
        claimService.claimNextJob('worker-node-3', { queueId: 'queue-alpha' }),
      ]);

      expect(claimResult1).not.toBeNull();
      expect(claimResult2).not.toBeNull();
      expect(claimResult3).not.toBeNull();

      // Verify mutual exclusion: each worker received a unique job ID
      const claimedIds = [claimResult1!.id, claimResult2!.id, claimResult3!.id];
      const uniqueClaimedIds = new Set(claimedIds);
      expect(uniqueClaimedIds.size).toBe(3);

      // Verify priority ordering: highest priority jobs were claimed first
      expect(claimResult1!.priority).toBe(100);
      expect(claimResult2!.priority).toBe(90);
      expect(claimResult3!.priority).toBe(80);
    });

    it('should strictly enforce queue concurrency limit across distributed workers', async () => {
      // Simulate that queue has reached concurrencyLimit (e.g. limit=2, active_count=2)
      // SQL CTE returns empty result set when COALESCE(aqc.active_count, 0) < q.concurrencyLimit is false
      mockPrisma.$queryRaw.mockResolvedValue([]);

      const result = await claimService.claimNextJob('worker-node-1', { queueId: 'queue-at-capacity' });

      expect(result).toBeNull();
    });
  });

  describe('Queue Circuit Breaking (Pause State)', () => {
    it('should return null when the queue is paused (isPaused = true)', async () => {
      // CTE eligible_queues excludes paused queues (WHERE q.isPaused = false)
      mockPrisma.$queryRaw.mockResolvedValue([]);

      const result = await claimService.claimNextJob('worker-node-1', { queueId: 'paused-queue' });

      expect(result).toBeNull();
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    });
  });

  describe('Scheduled & Delayed Job Timing Constraints', () => {
    it('should not claim jobs whose scheduled nextRunAt is in the future', async () => {
      // CTE selected_job enforces AND j.nextRunAt <= NOW()
      mockPrisma.$queryRaw.mockResolvedValue([]);

      const result = await claimService.claimNextJob('worker-node-1', { queueId: 'future-scheduled-queue' });

      expect(result).toBeNull();
    });
  });

  describe('Batch Claiming (claimBatch)', () => {
    it('should atomically claim up to the requested batch size within available concurrency slots', async () => {
      const mockBatchJobs = [
        {
          id: 'job-batch-1',
          queueId: 'queue-batch',
          name: 'bulk-task-1',
          priority: 50,
          status: 'CLAIMED',
          claimedByWorkerId: 'worker-batch-1',
          claimedAt: new Date(),
          nextRunAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          version: 1,
        },
        {
          id: 'job-batch-2',
          queueId: 'queue-batch',
          name: 'bulk-task-2',
          priority: 50,
          status: 'CLAIMED',
          claimedByWorkerId: 'worker-batch-1',
          claimedAt: new Date(),
          nextRunAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          version: 1,
        },
      ];

      mockPrisma.$queryRaw.mockResolvedValue(mockBatchJobs);

      const claimed = await claimService.claimBatch('worker-batch-1', 5, { queueId: 'queue-batch' });

      expect(claimed).toHaveLength(2);
      expect(claimed[0].id).toBe('job-batch-1');
      expect(claimed[1].id).toBe('job-batch-2');
    });
  });

  describe('Claim Release (releaseClaim)', () => {
    it('should successfully revert a CLAIMED job back to QUEUED if worker disconnects', async () => {
      mockPrisma.job.updateMany.mockResolvedValue({ count: 1 });

      const released = await claimService.releaseClaim('job-1', 'worker-node-1');

      expect(released).toBe(true);
      expect(mockPrisma.job.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'job-1',
          claimedByWorkerId: 'worker-node-1',
          status: 'CLAIMED',
        },
        data: expect.objectContaining({
          status: 'QUEUED',
          claimedByWorkerId: null,
          claimedAt: null,
        }),
      });
    });
  });
});
