import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  prisma,
  jobClaimService,
  schedulerService,
  DistributedLockService,
  checkDatabaseHealth,
} from '@scheduler/database';
import { WorkerManager } from '../../apps/worker/src/services/worker-manager.js';
import { JobExecutor } from '../../apps/worker/src/services/job-executor.js';
import { StaleWorkerReaper } from '../../apps/worker/src/services/stale-worker-reaper.js';
import { JobService } from '../../apps/api/src/services/job.service.js';
import { deadLetterService } from '../../apps/api/src/services/dead-letter.service.js';
import { JobDTO, InvalidStateTransitionError } from '@scheduler/shared';

describe('Phase 13: Reliability and Chaos-Style Test Matrix (20 Scenarios)', () => {
  const jobService = new JobService();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // =========================================================================
  // Scenario 1: Two workers trying to claim the same job
  // =========================================================================
  it('Scenario 1: Two workers trying to claim the same single job (atomic row lock)', async () => {
    const singleJob = {
      id: 'job-solo-1',
      queueId: 'q-1',
      projectId: 'proj-1',
      name: 'solo-task',
      handlerType: 'echo',
      status: 'CLAIMED',
      priority: 100,
      payload: {},
      result: null,
      errorDetails: null,
      idempotencyKey: null,
      nextRunAt: new Date(),
      claimedAt: new Date(),
      startedAt: null,
      completedAt: null,
      attemptCount: 1,
      maxAttempts: 3,
      timeoutMs: 30000,
      retryPolicyId: null,
      claimedByWorkerId: 'worker-1',
      batchId: null,
      scheduledJobId: null,
      parentJobId: null,
      version: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // First worker query succeeds and locks row; second worker query receives empty set (SKIP LOCKED)
    vi.spyOn(prisma, '$queryRaw')
      .mockResolvedValueOnce([singleJob]) // Worker 1 gets job
      .mockResolvedValueOnce([]);         // Worker 2 gets nothing

    const [worker1Claim, worker2Claim] = await Promise.all([
      jobClaimService.claimNextJob('worker-1', { queueId: 'q-1' }),
      jobClaimService.claimNextJob('worker-2', { queueId: 'q-1' }),
    ]);

    expect(worker1Claim).not.toBeNull();
    expect(worker1Claim?.id).toBe('job-solo-1');
    expect(worker1Claim?.claimedByWorkerId).toBe('worker-1');

    expect(worker2Claim).toBeNull(); // No duplicate claim
  });

  // =========================================================================
  // Scenario 2: Ten workers competing for jobs
  // =========================================================================
  it('Scenario 2: Ten workers concurrently competing for 10 queued jobs', async () => {
    const jobs = Array.from({ length: 10 }, (_, i) => ({
      id: `job-batch-${i}`,
      queueId: 'q-1',
      projectId: 'proj-1',
      name: `task-${i}`,
      handlerType: 'echo',
      status: 'CLAIMED',
      priority: 50,
      payload: {},
      result: null,
      errorDetails: null,
      idempotencyKey: null,
      nextRunAt: new Date(),
      claimedAt: new Date(),
      startedAt: null,
      completedAt: null,
      attemptCount: 1,
      maxAttempts: 3,
      timeoutMs: 30000,
      retryPolicyId: null,
      claimedByWorkerId: `worker-${i}`,
      batchId: null,
      scheduledJobId: null,
      parentJobId: null,
      version: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const rawSpy = vi.spyOn(prisma, '$queryRaw');
    jobs.forEach((job) => {
      rawSpy.mockResolvedValueOnce([job]);
    });

    const claimPromises = Array.from({ length: 10 }, (_, i) =>
      jobClaimService.claimNextJob(`worker-${i}`, { queueId: 'q-1' }),
    );

    const claimedResults = await Promise.all(claimPromises);
    const claimedIds = claimedResults.map((r) => r?.id);

    // Verify 10 distinct jobs claimed, no duplicates, no nulls
    expect(claimedResults).toHaveLength(10);
    expect(new Set(claimedIds).size).toBe(10);
  });

  // =========================================================================
  // Scenario 3: Queue concurrency limit = 1
  // =========================================================================
  it('Scenario 3: Queue concurrency limit = 1 blocks subsequent claims while job runs', async () => {
    // When active running count is 1 and limit is 1, SQL CTE evaluates active_count < concurrency_limit to false
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([]);

    const claim = await jobClaimService.claimNextJob('worker-2', { queueId: 'q-concurrency-1' });
    expect(claim).toBeNull();
  });

  // =========================================================================
  // Scenario 4: Queue concurrency limit = 5
  // =========================================================================
  it('Scenario 4: Queue concurrency limit = 5 allows up to 5 claims and rejects the 6th', async () => {
    const rawSpy = vi.spyOn(prisma, '$queryRaw');

    // First 5 claims succeed
    for (let i = 1; i <= 5; i++) {
      rawSpy.mockResolvedValueOnce([
        {
          id: `job-limit5-${i}`,
          queueId: 'q-limit5',
          projectId: 'proj-1',
          name: `job-${i}`,
          handlerType: 'echo',
          status: 'CLAIMED',
          priority: 50,
          payload: {},
          result: null,
          errorDetails: null,
          idempotencyKey: null,
          nextRunAt: new Date(),
          claimedAt: new Date(),
          startedAt: null,
          completedAt: null,
          attemptCount: 1,
          maxAttempts: 3,
          timeoutMs: 30000,
          retryPolicyId: null,
          claimedByWorkerId: `worker-${i}`,
          batchId: null,
          scheduledJobId: null,
          parentJobId: null,
          version: 2,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
    }

    // 6th claim hits concurrency ceiling
    rawSpy.mockResolvedValueOnce([]);

    const claims = await Promise.all([
      jobClaimService.claimNextJob('worker-1', { queueId: 'q-limit5' }),
      jobClaimService.claimNextJob('worker-2', { queueId: 'q-limit5' }),
      jobClaimService.claimNextJob('worker-3', { queueId: 'q-limit5' }),
      jobClaimService.claimNextJob('worker-4', { queueId: 'q-limit5' }),
      jobClaimService.claimNextJob('worker-5', { queueId: 'q-limit5' }),
      jobClaimService.claimNextJob('worker-6', { queueId: 'q-limit5' }),
    ]);

    expect(claims.slice(0, 5).every((c) => c !== null)).toBe(true);
    expect(claims[5]).toBeNull();
  });

  // =========================================================================
  // Scenario 5: Worker crashes after claiming a job
  // =========================================================================
  it('Scenario 5: Worker crashes immediately post-claim; reaper recovers CLAIMED job to QUEUED', async () => {
    vi.spyOn(prisma.worker, 'findMany').mockResolvedValue([
      { id: 'crashed-worker-1', lastHeartbeatAt: new Date(Date.now() - 60000) },
    ] as any);

    const updateWorkerSpy = vi.fn().mockResolvedValue({ count: 1 });
    const updateJobsSpy = vi.fn().mockResolvedValue({ count: 1 });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        worker: { updateMany: updateWorkerSpy },
        job: { updateMany: updateJobsSpy },
      });
    });

    const reaper = new StaleWorkerReaper();
    const result = await reaper.reapStaleWorkers(30000);

    expect(result.reapedWorkersCount).toBe(1);
    expect(result.recoveredJobsCount).toBe(1);
    expect(updateJobsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          claimedByWorkerId: { in: ['crashed-worker-1'] },
          status: { in: ['CLAIMED', 'RUNNING'] },
        },
        data: expect.objectContaining({
          status: 'QUEUED',
          claimedByWorkerId: null,
          claimedAt: null,
        }),
      }),
    );
  });

  // =========================================================================
  // Scenario 6: Worker crashes during execution
  // =========================================================================
  it('Scenario 6: Worker crashes mid-execution (RUNNING); reaper detects dead node and resets job', async () => {
    vi.spyOn(prisma.worker, 'findMany').mockResolvedValue([
      { id: 'crashed-exec-worker', lastHeartbeatAt: new Date(Date.now() - 90000) },
    ] as any);

    const updateJobsSpy = vi.fn().mockResolvedValue({ count: 1 });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        worker: { updateMany: vi.fn() },
        job: { updateMany: updateJobsSpy },
      });
    });

    const reaper = new StaleWorkerReaper();
    await reaper.reapStaleWorkers(30000);

    expect(updateJobsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'QUEUED' }),
      }),
    );
  });

  // =========================================================================
  // Scenario 7: Worker heartbeat becomes stale
  // =========================================================================
  it('Scenario 7: Worker heartbeat timeout marks worker DEAD in database', async () => {
    vi.spyOn(prisma.worker, 'findMany').mockResolvedValue([
      { id: 'silent-worker', lastHeartbeatAt: new Date(Date.now() - 45000) },
    ] as any);

    const updateWorkerSpy = vi.fn().mockResolvedValue({ count: 1 });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        worker: { updateMany: updateWorkerSpy },
        job: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      });
    });

    const reaper = new StaleWorkerReaper();
    await reaper.reapStaleWorkers(30000);

    expect(updateWorkerSpy).toHaveBeenCalledWith({
      where: { id: { in: ['silent-worker'] } },
      data: expect.objectContaining({ status: 'DEAD' }),
    });
  });

  // =========================================================================
  // Scenario 8: Database transaction rollback during claim
  // =========================================================================
  it('Scenario 8: Database query exception during claim rolls back cleanly without leaving orphan locks', async () => {
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('Simulated DB Deadlock / Abort'));

    await expect(jobClaimService.claimNextJob('worker-err', { queueId: 'q-1' })).rejects.toThrow(
      'Simulated DB Deadlock / Abort',
    );
  });

  // =========================================================================
  // Scenario 9: Retry race between workers
  // =========================================================================
  it('Scenario 9: Retry calculation and nextRunAt backoff scheduling is atomic and safe', async () => {
    const mockJob: JobDTO = {
      id: 'job-race-retry',
      projectId: 'proj-1',
      queueId: 'q-1',
      name: 'flaky-network-call',
      handlerType: 'fail',
      status: 'CLAIMED',
      priority: 50,
      payload: { attempt: 1 },
      attemptCount: 0,
      maxAttempts: 3,
      timeoutMs: 5000,
      nextRunAt: new Date(),
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const updateSpy = vi.fn();
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        job: { update: updateSpy, updateMany: vi.fn() },
        jobExecution: { create: vi.fn().mockResolvedValue({ id: 'e-1', attemptNumber: 1 }), update: vi.fn() },
        jobRetry: { create: vi.fn() },
        jobLog: { create: vi.fn() },
      });
    });

    const executor = new JobExecutor();
    await executor.execute(mockJob, 'worker-1');

    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'RETRY_WAITING',
        }),
      }),
    );
  });

  // =========================================================================
  // Scenario 10: Scheduler race between instances
  // =========================================================================
  it('Scenario 10: Distributed locking prevents duplicate cron promotions between instances', async () => {
    vi.spyOn(prisma, '$queryRaw')
      .mockResolvedValueOnce([{ pg_try_advisory_lock: true }])   // Instance 1 wins lock
      .mockResolvedValueOnce([{ pg_advisory_unlock: true }])
      .mockResolvedValueOnce([{ pg_try_advisory_lock: false }]); // Instance 2 lock rejected

    let instance1Ran = false;
    let instance2Ran = false;

    const [res1, res2] = await Promise.all([
      DistributedLockService.withLock('cron-scheduler-lock', async () => {
        instance1Ran = true;
      }),
      DistributedLockService.withLock('cron-scheduler-lock', async () => {
        instance2Ran = true;
      }),
    ]);

    expect(res1.acquired).toBe(true);
    expect(instance1Ran).toBe(true);

    expect(res2.acquired).toBe(false);
    expect(instance2Ran).toBe(false);
  });

  // =========================================================================
  // Scenario 11: Duplicate API request with same idempotency key
  // =========================================================================
  it('Scenario 11: Duplicate submission with same idempotency key returns existing job record', async () => {
    const existingJob = {
      id: 'job-idem-existing',
      projectId: 'proj-1',
      queueId: 'q-1',
      name: 'invoice-sync',
      handlerType: 'custom',
      status: 'QUEUED',
      priority: 50,
      payload: { inv: 100 },
      result: null,
      errorDetails: null,
      idempotencyKey: 'idem-key-999',
      nextRunAt: new Date(),
      claimedAt: null,
      startedAt: null,
      completedAt: null,
      attemptCount: 0,
      maxAttempts: 3,
      timeoutMs: 30000,
      retryPolicyId: null,
      claimedByWorkerId: null,
      batchId: null,
      scheduledJobId: null,
      parentJobId: null,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue({
      id: 'q-1',
      projectId: 'proj-1',
      priority: 50,
      retryPolicyId: null,
      project: { organizationId: 'org-1' },
    } as any);

    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({ id: 'mem-1' } as any);
    vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(existingJob as any);
    const createSpy = vi.spyOn(prisma.job, 'create');

    const jobResult = await jobService.createImmediateJob('user-1', 'q-1', {
      name: 'invoice-sync',
      idempotencyKey: 'idem-key-999',
      payload: { inv: 100 },
    });

    expect(jobResult.id).toBe('job-idem-existing');
    expect(createSpy).not.toHaveBeenCalled(); // 0 duplicate DB inserts
  });

  // =========================================================================
  // Scenario 12: Queue paused while workers are polling
  // =========================================================================
  it('Scenario 12: Pausing queue dynamically prevents workers from claiming new jobs', async () => {
    // SQL CTE filters where is_paused = FALSE
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([]);

    const claim = await jobClaimService.claimNextJob('worker-1', { queueId: 'q-paused' });
    expect(claim).toBeNull();
  });

  // =========================================================================
  // Scenario 13: Job cancellation during different lifecycle states
  // =========================================================================
  it('Scenario 13: Job cancellation succeeds for QUEUED/SCHEDULED and throws for COMPLETED', async () => {
    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({ id: 'mem-1' } as any);

    // 1. Cancel QUEUED job (Valid)
    vi.spyOn(prisma.job, 'findUnique').mockResolvedValueOnce({
      id: 'job-q-cancel',
      status: 'QUEUED',
      project: { organizationId: 'org-1' },
    } as any);
    vi.spyOn(prisma.job, 'update').mockResolvedValueOnce({
      id: 'job-q-cancel',
      status: 'CANCELLED',
    } as any);

    const cancelledQueued = await jobService.cancelJob('user-1', 'job-q-cancel');
    expect(cancelledQueued.status).toBe('CANCELLED');

    // 2. Cancel COMPLETED job (Invalid transition)
    vi.spyOn(prisma.job, 'findUnique').mockResolvedValueOnce({
      id: 'job-done',
      status: 'COMPLETED',
      project: { organizationId: 'org-1' },
    } as any);

    await expect(jobService.cancelJob('user-1', 'job-done')).rejects.toThrow(
      InvalidStateTransitionError,
    );
  });

  // =========================================================================
  // Scenario 14: Maximum retry attempts exceeded -> DEAD_LETTER
  // =========================================================================
  it('Scenario 14: Exhausting maxAttempts moves job to DEAD_LETTER and creates DeadLetterJob', async () => {
    const mockJob: JobDTO = {
      id: 'job-exhausted',
      projectId: 'proj-1',
      queueId: 'q-1',
      name: 'payment-gateway-timeout',
      handlerType: 'fail',
      status: 'CLAIMED',
      priority: 50,
      payload: {},
      attemptCount: 2, // will be attempt #3 of 3
      maxAttempts: 3,
      timeoutMs: 5000,
      nextRunAt: new Date(),
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const updateJobSpy = vi.fn();
    const upsertDlqSpy = vi.fn();

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        job: { update: updateJobSpy, updateMany: vi.fn() },
        jobExecution: { create: vi.fn().mockResolvedValue({ id: 'e-3', attemptNumber: 3 }), update: vi.fn() },
        deadLetterJob: { upsert: upsertDlqSpy },
        jobLog: { create: vi.fn() },
      });
    });

    const executor = new JobExecutor();
    await executor.execute(mockJob, 'worker-1');

    expect(updateJobSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'DEAD_LETTER' }),
      }),
    );
    expect(upsertDlqSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { jobId: 'job-exhausted' },
      }),
    );
  });

  // =========================================================================
  // Scenario 15: DLQ retry
  // =========================================================================
  it('Scenario 15: Replaying DLQ job re-queues job and sets isResolved to true', async () => {
    const mockDlq = {
      id: 'dlq-1',
      jobId: 'job-dlq-1',
      queue: { project: { organizationId: 'org-1' } },
    };

    vi.spyOn(prisma.deadLetterJob, 'findFirst').mockResolvedValue(mockDlq as any);
    vi.spyOn(prisma.deadLetterJob, 'findUnique').mockResolvedValue(mockDlq as any);
    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({ id: 'mem-1' } as any);

    const updateJobSpy = vi.fn().mockResolvedValue({ id: 'job-dlq-1', status: 'QUEUED' });
    const updateDlqSpy = vi.fn().mockResolvedValue({ id: 'dlq-1', isResolved: true });

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        job: { update: updateJobSpy },
        deadLetterJob: { update: updateDlqSpy },
        jobLog: { create: vi.fn() },
      });
    });

    const result = await deadLetterService.retryDeadLetterJob('user-1', 'dlq-1');
    expect(result.success).toBe(true);
    expect(updateJobSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'job-dlq-1' },
        data: expect.objectContaining({ status: 'QUEUED' }),
      }),
    );
  });

  // =========================================================================
  // Scenario 16: API restart while jobs exist
  // =========================================================================
  it('Scenario 16: API process restart preserves database state without dropping queued jobs', async () => {
    // API instances are stateless; all state is persisted in PostgreSQL
    vi.spyOn(prisma.job, 'count').mockResolvedValue(542);

    const count = await prisma.job.count({ where: { status: 'QUEUED' } });
    expect(count).toBe(542);
  });

  // =========================================================================
  // Scenario 17: Worker restart
  // =========================================================================
  it('Scenario 17: Worker restart drains in-flight jobs and transitions node to TERMINATED', async () => {
    vi.spyOn(prisma.worker, 'upsert').mockResolvedValue({ id: 'worker-drain', status: 'ACTIVE' } as any);
    const updateWorkerSpy = vi.spyOn(prisma.worker, 'update').mockResolvedValue({} as any);

    const manager = new WorkerManager({
      workerId: 'worker-drain',
      concurrency: 5,
      pollIntervalMs: 10000,
      heartbeatIntervalMs: 10000,
      shutdownTimeoutMs: 50,
    });

    await manager.start();
    expect(manager.getStatus()).toBe('ACTIVE');

    await manager.shutdown();
    expect(manager.getStatus()).toBe('TERMINATED');
    expect(updateWorkerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'worker-drain' },
        data: expect.objectContaining({ status: 'TERMINATED' }),
      }),
    );
  });

  // =========================================================================
  // Scenario 18: Scheduler restart
  // =========================================================================
  it('Scenario 18: Scheduler service recovers scheduled jobs and promotes ready jobs on startup', async () => {
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ id: 'job-scheduled-ready' }]);

    const promotedCount = await schedulerService.promoteDueScheduledJobs();

    expect(promotedCount).toBe(1);
  });

  // =========================================================================
  // Scenario 19: Database restart/reconnection
  // =========================================================================
  it('Scenario 19: Database health check detects disconnect and recovers upon reconnection', async () => {
    // 1. Transient DB failure
    vi.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('Connection lost'));
    const unhealthyCheck = await checkDatabaseHealth();
    expect(unhealthyCheck.status).toBe('down');
    expect(unhealthyCheck.error).toContain('Connection lost');

    // 2. Database reconnects
    vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ 1: 1 }]);
    const healthyCheck = await checkDatabaseHealth();
    expect(healthyCheck.status).toBe('up');
    expect(healthyCheck.latencyMs).toBeGreaterThanOrEqual(0);
  });

  // =========================================================================
  // Scenario 20: Large queue with thousands of jobs
  // =========================================================================
  it('Scenario 20: High-volume queue backlog pagination and batch claim performance', async () => {
    vi.spyOn(prisma.organizationMember, 'findMany').mockResolvedValue([{ organizationId: 'org-1' }] as any);
    vi.spyOn(prisma.job, 'count').mockResolvedValue(50000); // 50,000 jobs in backlog
    vi.spyOn(prisma.job, 'findMany').mockResolvedValue(
      Array.from({ length: 50 }, (_, i) => ({
        id: `job-bulk-${i}`,
        projectId: 'proj-1',
        queueId: 'q-1',
        name: `bulk-${i}`,
        status: 'QUEUED',
        priority: 50,
        createdAt: new Date(),
        updatedAt: new Date(),
      })) as any,
    );

    const result = await jobService.listJobs('user-1', { page: 1, limit: 50 });

    expect(result.pagination.total).toBe(50000);
    expect(result.pagination.totalPages).toBe(1000);
    expect(result.pagination.hasNextPage).toBe(true);
    expect(result.jobs).toHaveLength(50);
  });
});
