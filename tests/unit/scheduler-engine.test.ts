import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SchedulerService } from '../../packages/database/src/scheduler.service.js';

describe('Dedicated Scheduling Engine (Delayed, One-Time, Recurring Cron)', () => {
  let mockPrisma: any;
  let scheduler: SchedulerService;

  beforeEach(() => {
    vi.restoreAllMocks();

    mockPrisma = {
      $queryRaw: vi.fn(),
      $transaction: vi.fn(),
      job: {
        findFirst: vi.fn(),
        create: vi.fn(),
        count: vi.fn(),
      },
      scheduledJob: {
        update: vi.fn(),
        count: vi.fn(),
      },
    };

    scheduler = new SchedulerService(mockPrisma);
  });

  describe('1. Delayed & Scheduled Job Promotion (promoteDueScheduledJobs)', () => {
    it('should promote due SCHEDULED jobs to QUEUED status via row-level locks', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        { id: 'job-delayed-1' },
        { id: 'job-scheduled-2' },
      ]);

      const count = await scheduler.promoteDueScheduledJobs(100);

      expect(count).toBe(2);
      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it('should return 0 when no scheduled jobs are due', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([]);

      const count = await scheduler.promoteDueScheduledJobs(100);

      expect(count).toBe(0);
    });
  });

  describe('2. Recurring Cron Schedule Triggering (triggerDueRecurringSchedules)', () => {
    it('should trigger a recurring cron schedule, create a child job, and advance nextRunAt', async () => {
      const mockSchedule = {
        id: 'sched-cron-1',
        projectId: 'proj-1',
        queueId: 'queue-1',
        name: 'nightly-backup',
        cronExpression: '0 0 * * *', // Daily at midnight
        timezone: 'UTC',
        handlerType: 'backup.run',
        payload: { snapshot: true },
        lastRunAt: new Date(Date.now() - 86400000),
        nextRunAt: new Date(Date.now() - 1000), // Due in the past
      };

      mockPrisma.$queryRaw.mockResolvedValue([mockSchedule]);

      const createJobSpy = vi.fn().mockResolvedValue({ id: 'job-spawned-1' });
      const updateScheduleSpy = vi.fn().mockResolvedValue({ id: 'sched-cron-1' });

      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        const tx = {
          job: {
            findFirst: vi.fn().mockResolvedValue(null), // No existing duplicate job
            create: createJobSpy,
          },
          scheduledJob: {
            update: updateScheduleSpy,
          },
        };
        return cb(tx);
      });

      const triggered = await scheduler.triggerDueRecurringSchedules(50);

      expect(triggered).toBe(1);
      expect(createJobSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 'proj-1',
            queueId: 'queue-1',
            scheduledJobId: 'sched-cron-1',
            status: 'QUEUED',
            idempotencyKey: expect.stringContaining('cron_sched-cron-1_'),
          }),
        }),
      );

      expect(updateScheduleSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sched-cron-1' },
          data: expect.objectContaining({
            lastRunAt: expect.any(Date),
            nextRunAt: expect.any(Date),
          }),
        }),
      );
    });

    it('should prevent duplicate job creation when same cron execution timestamp was already created', async () => {
      const mockSchedule = {
        id: 'sched-cron-1',
        projectId: 'proj-1',
        queueId: 'queue-1',
        name: 'hourly-sync',
        cronExpression: '0 * * * *',
        timezone: 'UTC',
        handlerType: 'sync',
        payload: {},
        lastRunAt: new Date(),
        nextRunAt: new Date(Date.now() - 1000),
      };

      mockPrisma.$queryRaw.mockResolvedValue([mockSchedule]);

      const createJobSpy = vi.fn();
      const updateScheduleSpy = vi.fn();

      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        const tx = {
          job: {
            findFirst: vi.fn().mockResolvedValue({ id: 'already-existing-job' }), // Existing duplicate found!
            create: createJobSpy,
          },
          scheduledJob: {
            update: updateScheduleSpy,
          },
        };
        return cb(tx);
      });

      const triggered = await scheduler.triggerDueRecurringSchedules(50);

      expect(triggered).toBe(0);
      expect(createJobSpy).not.toHaveBeenCalled(); // Safely skipped duplicate insertion
      expect(updateScheduleSpy).toHaveBeenCalled(); // Advanced schedule anyway
    });

    it('should disable recurring schedule if cron expression is invalid', async () => {
      const invalidSchedule = {
        id: 'sched-corrupt',
        projectId: 'proj-1',
        queueId: 'queue-1',
        name: 'corrupt-cron',
        cronExpression: 'invalid-cron-string',
        timezone: 'UTC',
        handlerType: 'custom',
        payload: {},
        nextRunAt: new Date(Date.now() - 1000),
      };

      mockPrisma.$queryRaw.mockResolvedValue([invalidSchedule]);

      const updateScheduleSpy = vi.fn();

      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        const tx = {
          job: { findFirst: vi.fn(), create: vi.fn() },
          scheduledJob: { update: updateScheduleSpy },
        };
        return cb(tx);
      });

      const triggered = await scheduler.triggerDueRecurringSchedules(50);

      expect(triggered).toBe(0);
      expect(updateScheduleSpy).toHaveBeenCalledWith({
        where: { id: 'sched-corrupt' },
        data: { isEnabled: false },
      });
    });
  });

  describe('3. Multi-Instance Scheduler Concurrency (SKIP LOCKED)', () => {
    it('should allow multiple scheduler instances to tick simultaneously without collisions', async () => {
      const mockPrismaA = {
        $queryRaw: vi.fn()
          .mockResolvedValueOnce([{ id: 'job-instance-a' }]) // Instance A promoted job
          .mockResolvedValueOnce([]),                         // Instance A cron query
      };

      const mockPrismaB = {
        $queryRaw: vi.fn()
          .mockResolvedValueOnce([{ id: 'job-instance-b' }]) // Instance B promoted job
          .mockResolvedValueOnce([]),                         // Instance B cron query
      };

      const schedulerInstanceA = new SchedulerService(mockPrismaA as any);
      const schedulerInstanceB = new SchedulerService(mockPrismaB as any);

      const [resA, resB] = await Promise.all([
        schedulerInstanceA.tick(),
        schedulerInstanceB.tick(),
      ]);

      expect(resA.promotedJobs).toBe(1);
      expect(resB.promotedJobs).toBe(1);
    });
  });

  describe('4. Observability & Telemetry', () => {
    it('should report pending scheduled backlog and active recurring schedule counts', async () => {
      mockPrisma.job.count.mockResolvedValue(5);
      mockPrisma.scheduledJob.count.mockResolvedValue(2);

      const metrics = await scheduler.getObservabilityMetrics();

      expect(metrics.dueScheduledCount).toBe(5);
      expect(metrics.activeRecurringCount).toBe(2);
    });
  });
});
