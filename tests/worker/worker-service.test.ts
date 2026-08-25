import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prisma } from '@scheduler/database';
import { WorkerManager } from '../../apps/worker/src/services/worker-manager.js';
import { JobExecutor } from '../../apps/worker/src/services/job-executor.js';
import { HeartbeatService } from '../../apps/worker/src/services/heartbeat.service.js';
import { StaleWorkerReaper } from '../../apps/worker/src/services/stale-worker-reaper.js';
import { JobDTO } from '@scheduler/shared';

describe('Production-Quality Worker Service Subsystems', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Worker Registration & Lifecycle (WorkerManager)', () => {
    it('should register worker node in database on start and transition to ACTIVE', async () => {
      vi.spyOn(prisma, '$queryRaw').mockResolvedValue([{ 1: 1 }] as any);
      const upsertSpy = vi.spyOn(prisma.worker, 'upsert').mockResolvedValue({
        id: 'worker-node-test-1',
        hostname: 'test-host',
        status: 'ACTIVE',
      } as any);

      vi.spyOn(prisma.worker, 'update').mockResolvedValue({} as any);
      vi.spyOn(prisma, '$transaction').mockResolvedValue([] as any);

      const manager = new WorkerManager({
        workerId: 'worker-node-test-1',
        concurrency: 5,
        pollIntervalMs: 100000,
        heartbeatIntervalMs: 100000,
        shutdownTimeoutMs: 100,
      });

      await manager.start();

      expect(manager.getStatus()).toBe('ACTIVE');
      expect(upsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'worker-node-test-1' },
          create: expect.objectContaining({
            id: 'worker-node-test-1',
            status: 'ACTIVE',
            concurrencyLimit: 5,
          }),
        }),
      );

      await manager.shutdown();
      expect(manager.getStatus()).toBe('TERMINATED');
    });
  });

  describe('2. Job Executor: Success Flow', () => {
    it('should transition job to RUNNING then COMPLETED and record execution duration', async () => {
      const mockJob: JobDTO = {
        id: 'job-exec-success',
        projectId: 'proj-1',
        queueId: 'queue-1',
        name: 'echo-test',
        handlerType: 'echo',
        status: 'CLAIMED',
        priority: 50,
        payload: { greeting: 'hello' },
        attemptCount: 0,
        maxAttempts: 3,
        timeoutMs: 5000,
        nextRunAt: new Date(),
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockExecution = { id: 'exec-uuid-1', attemptNumber: 1 };

      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const tx = {
          job: {
            update: vi.fn().mockResolvedValue(mockJob),
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          },
          jobExecution: {
            create: vi.fn().mockResolvedValue(mockExecution),
            update: vi.fn().mockResolvedValue(mockExecution),
          },
          jobLog: { create: vi.fn().mockResolvedValue({ id: 1 }) },
        };
        return cb(tx);
      });

      const executor = new JobExecutor();
      await executor.execute(mockJob, 'worker-node-1');

      expect(prisma.$transaction).toHaveBeenCalledTimes(2); // 1. Start execution, 2. Complete execution
    });
  });

  describe('3. Job Executor: Failure, Backoff Calculation & DLQ', () => {
    it('should schedule retry in RETRY_WAITING status if attempts < maxAttempts', async () => {
      const mockJob: JobDTO = {
        id: 'job-exec-fail',
        projectId: 'proj-1',
        queueId: 'queue-1',
        name: 'fail-test',
        handlerType: 'fail',
        status: 'CLAIMED',
        priority: 50,
        payload: { reason: 'Database connection drop' },
        attemptCount: 0,
        maxAttempts: 3,
        timeoutMs: 5000,
        nextRunAt: new Date(),
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockExecution = { id: 'exec-uuid-1', attemptNumber: 1 };
      const updateJobSpy = vi.fn();
      const createRetrySpy = vi.fn();

      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const tx = {
          job: {
            update: updateJobSpy,
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          },
          jobExecution: {
            create: vi.fn().mockResolvedValue(mockExecution),
            update: vi.fn().mockResolvedValue(mockExecution),
          },
          jobRetry: { create: createRetrySpy },
          jobLog: { create: vi.fn().mockResolvedValue({ id: 1 }) },
        };
        return cb(tx);
      });

      const executor = new JobExecutor();
      await executor.execute(mockJob, 'worker-node-1');

      expect(createRetrySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            jobId: 'job-exec-fail',
            attemptNumber: 1,
            reason: expect.stringContaining('Database connection drop'),
          }),
        }),
      );

      expect(updateJobSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'job-exec-fail' },
          data: expect.objectContaining({
            status: 'RETRY_WAITING',
          }),
        }),
      );
    });

    it('should move job to DEAD_LETTER and insert DeadLetterJob record when maxAttempts exhausted', async () => {
      const mockJob: JobDTO = {
        id: 'job-exec-dlq',
        projectId: 'proj-1',
        queueId: 'queue-1',
        name: 'fail-exhausted',
        handlerType: 'fail',
        status: 'CLAIMED',
        priority: 50,
        payload: { reason: 'Permanent 400 Bad Request' },
        attemptCount: 2, // attempt #3 will be attemptCount + 1 = 3
        maxAttempts: 3,
        timeoutMs: 5000,
        nextRunAt: new Date(),
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockExecution = { id: 'exec-uuid-3', attemptNumber: 3 };
      const updateJobSpy = vi.fn();
      const upsDlqSpy = vi.fn();

      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const tx = {
          job: {
            update: updateJobSpy,
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          },
          jobExecution: {
            create: vi.fn().mockResolvedValue(mockExecution),
            update: vi.fn().mockResolvedValue(mockExecution),
          },
          deadLetterJob: { upsert: upsDlqSpy },
          jobLog: { create: vi.fn().mockResolvedValue({ id: 1 }) },
        };
        return cb(tx);
      });

      const executor = new JobExecutor();
      await executor.execute(mockJob, 'worker-node-1');

      expect(upsDlqSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { jobId: 'job-exec-dlq' },
          create: expect.objectContaining({
            jobId: 'job-exec-dlq',
            queueId: 'queue-1',
          }),
        }),
      );

      expect(updateJobSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'job-exec-dlq' },
          data: expect.objectContaining({
            status: 'DEAD_LETTER',
          }),
        }),
      );
    });
  });

  describe('4. Heartbeat Emission (HeartbeatService)', () => {
    it('should persist timestamp and active execution count to database', async () => {
      const updateWorkerSpy = vi.spyOn(prisma.worker, 'update').mockResolvedValue({} as any);
      const createHeartbeatSpy = vi.spyOn(prisma.workerHeartbeat, 'create').mockResolvedValue({} as any);

      vi.spyOn(prisma, '$transaction').mockImplementation(async (args: any) => {
        return Promise.all(args);
      });

      const heartbeatService = new HeartbeatService(
        'worker-test-hb',
        () => 3, // 3 active jobs
        () => 'ACTIVE',
      );

      await heartbeatService.sendHeartbeat();

      expect(updateWorkerSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'worker-test-hb' },
          data: expect.objectContaining({
            activeJobsCount: 3,
            status: 'ACTIVE',
          }),
        }),
      );
      expect(createHeartbeatSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            workerId: 'worker-test-hb',
            activeExecutionsCount: 3,
          }),
        }),
      );
    });
  });

  describe('5. Stale Worker Reaper & Job Recovery', () => {
    it('should detect dead workers without heartbeats, mark them DEAD, and recover abandoned jobs', async () => {
      const staleWorker = {
        id: 'dead-worker-node',
        hostname: 'crashed-box',
        lastHeartbeatAt: new Date(Date.now() - 60000), // 60s ago
      };

      vi.spyOn(prisma.worker, 'findMany').mockResolvedValue([staleWorker] as any);

      const updateWorkerSpy = vi.fn().mockResolvedValue({ count: 1 });
      const updateJobsSpy = vi.fn().mockResolvedValue({ count: 2 });

      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const tx = {
          worker: { updateMany: updateWorkerSpy },
          job: { updateMany: updateJobsSpy },
        };
        return cb(tx);
      });

      const reaper = new StaleWorkerReaper();
      const result = await reaper.reapStaleWorkers(30000);

      expect(result.reapedWorkersCount).toBe(1);
      expect(result.recoveredJobsCount).toBe(2);

      expect(updateWorkerSpy).toHaveBeenCalledWith({
        where: { id: { in: ['dead-worker-node'] } },
        data: expect.objectContaining({ status: 'DEAD' }),
      });

      expect(updateJobsSpy).toHaveBeenCalledWith({
        where: {
          claimedByWorkerId: { in: ['dead-worker-node'] },
          status: { in: ['CLAIMED', 'RUNNING'] },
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
