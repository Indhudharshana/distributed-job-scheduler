import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import jwt from 'jsonwebtoken';

describe('Job Ingestion APIs, Lifecycle Transitions & Idempotency', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  const userToken = jwt.sign(
    {
      userId: 'user-a-uuid',
      email: 'engineer@acme.dev',
      role: 'ADMIN',
      fullName: 'Lead Engineer',
      organizationId: 'org-a-uuid',
    },
    jwtSecret,
  );

  const mockQueue = {
    id: 'queue-uuid-1',
    projectId: 'proj-uuid-1',
    priority: 50,
    retryPolicyId: 'rp-uuid-1',
    project: { organizationId: 'org-a-uuid' },
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Immediate Jobs (POST /api/queues/:queueId/jobs)', () => {
    it('should create an immediate job with QUEUED status and nextRunAt = NOW()', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.job, 'create').mockResolvedValue({
        id: 'job-imm-1',
        projectId: 'proj-uuid-1',
        queueId: 'queue-uuid-1',
        name: 'send-welcome-email',
        handlerType: 'email.welcome',
        payload: { userId: 42, email: 'alex@example.com' },
        status: 'QUEUED',
        priority: 50,
        nextRunAt: new Date(),
        timeoutMs: 300000,
        maxAttempts: 3,
        idempotencyKey: null,
        retryPolicyId: 'rp-uuid-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'send-welcome-email',
          handlerType: 'email.welcome',
          payload: { userId: 42, email: 'alex@example.com' },
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.name).toBe('send-welcome-email');
      expect(response.body.data.status).toBe('QUEUED');
      expect(response.body.data.nextRunAt).toBeDefined();
    });

    it('should deduplicate submissions with duplicate idempotencyKey', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const existingJob = {
        id: 'job-existing-1',
        projectId: 'proj-uuid-1',
        queueId: 'queue-uuid-1',
        name: 'invoice-gen-99',
        status: 'QUEUED',
        idempotencyKey: 'idem-inv-99',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(existingJob as any);
      const createSpy = vi.spyOn(prisma.job, 'create');

      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'invoice-gen-99',
          idempotencyKey: 'idem-inv-99',
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe('job-existing-1');
      expect(createSpy).not.toHaveBeenCalled(); // No duplicate row created
    });
  });

  describe('2. Delayed Jobs (POST /api/queues/:queueId/jobs/delayed)', () => {
    it('should schedule a delayed job with SCHEDULED status and future nextRunAt', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const futureDate = new Date(Date.now() + 60000);
      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(null);
      vi.spyOn(prisma.job, 'create').mockResolvedValue({
        id: 'job-delay-1',
        projectId: 'proj-uuid-1',
        queueId: 'queue-uuid-1',
        name: 'cleanup-session',
        status: 'SCHEDULED',
        nextRunAt: futureDate,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs/delayed')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'cleanup-session',
          delaySeconds: 60,
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('SCHEDULED');
    });
  });

  describe('3. Scheduled Jobs (POST /api/queues/:queueId/jobs/scheduled)', () => {
    it('should schedule a job for a specified future ISO timestamp', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const scheduledAt = new Date(Date.now() + 3600000).toISOString();
      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(null);
      vi.spyOn(prisma.job, 'create').mockResolvedValue({
        id: 'job-sched-1',
        projectId: 'proj-uuid-1',
        queueId: 'queue-uuid-1',
        name: 'generate-monthly-report',
        status: 'SCHEDULED',
        nextRunAt: new Date(scheduledAt),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs/scheduled')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'generate-monthly-report',
          scheduledAt,
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('SCHEDULED');
    });

    it('should reject scheduled timestamps in the past (400 ValidationError)', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const pastTimestamp = new Date(Date.now() - 3600000).toISOString();

      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs/scheduled')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'invalid-past-job',
          scheduledAt: pastTimestamp,
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });
  });

  describe('4. Recurring Cron Jobs (POST /api/queues/:queueId/jobs/recurring)', () => {
    it('should register a recurring cron schedule with valid 5-part cron syntax', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.scheduledJob, 'create').mockResolvedValue({
        id: 'sched-job-1',
        projectId: 'proj-uuid-1',
        queueId: 'queue-uuid-1',
        name: 'nightly-reconciliation',
        cronExpression: '0 2 * * *',
        timezone: 'UTC',
        handlerType: 'finance.reconcile',
        payload: {},
        isEnabled: true,
        nextRunAt: new Date(Date.now() + 86400000),
        lastRunAt: null,
        totalRuns: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs/recurring')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'nightly-reconciliation',
          cronExpression: '0 2 * * *',
          timezone: 'UTC',
          handlerType: 'finance.reconcile',
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.cronExpression).toBe('0 2 * * *');
      expect(response.body.data.isEnabled).toBe(true);
      expect(response.body.data.nextRunAt).toBeDefined();
    });

    it('should reject invalid cron expressions with 400 ValidationError', async () => {
      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs/recurring')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'invalid-cron-schedule',
          cronExpression: 'every five minutes invalid format',
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('5. Batch Job Ingestion (POST /api/queues/:queueId/jobs/batch)', () => {
    it('should ingest up to 1,000 jobs atomically with a parent JobBatch entity', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const mockBatch = {
        id: 'batch-uuid-1',
        projectId: 'proj-uuid-1',
        name: 'Data-Export-Batch',
        totalJobs: 3,
        pendingJobs: 3,
        runningJobs: 0,
        completedJobs: 0,
        failedJobs: 0,
        status: 'PENDING',
        createdAt: new Date(),
        completedAt: null,
      };

      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const tx = {
          jobBatch: { create: vi.fn().mockResolvedValue(mockBatch) },
          job: { createMany: vi.fn().mockResolvedValue({ count: 3 }) },
        };
        return cb(tx);
      });

      const response = await request(app)
        .post('/api/queues/queue-uuid-1/jobs/batch')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          batchName: 'Data-Export-Batch',
          jobs: [
            { name: 'chunk-001', payload: { start: 0, end: 100 } },
            { name: 'chunk-002', payload: { start: 100, end: 200 } },
            { name: 'chunk-003', payload: { start: 200, end: 300 } },
          ],
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.batch.totalJobs).toBe(3);
      expect(response.body.data.jobsCount).toBe(3);
    });
  });

  describe('6. State Machine, Cancellation & Manual Retry', () => {
    it('should cancel a QUEUED job successfully', async () => {
      const mockJob = {
        id: 'job-to-cancel',
        projectId: 'proj-uuid-1',
        status: 'QUEUED',
        project: { organizationId: 'org-a-uuid' },
        queue: { name: 'default' },
      };

      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(mockJob as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.job, 'update').mockResolvedValue({
        ...mockJob,
        status: 'CANCELLED',
        completedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/jobs/job-to-cancel/cancel')
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('CANCELLED');
    });

    it('should reject invalid cancellation on already COMPLETED job (409 Conflict)', async () => {
      const mockJob = {
        id: 'job-completed',
        projectId: 'proj-uuid-1',
        status: 'COMPLETED',
        project: { organizationId: 'org-a-uuid' },
        queue: { name: 'default' },
      };

      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(mockJob as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const response = await request(app)
        .post('/api/jobs/job-completed/cancel')
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('CONFLICT');
      expect(response.body.error.message).toContain('Illegal job state transition');
    });

    it('should manually retry a FAILED job and transition to QUEUED', async () => {
      const mockFailedJob = {
        id: 'job-failed-1',
        projectId: 'proj-uuid-1',
        status: 'FAILED',
        project: { organizationId: 'org-a-uuid' },
        queue: { name: 'default' },
      };

      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(mockFailedJob as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const tx = {
          job: {
            update: vi.fn().mockResolvedValue({
              ...mockFailedJob,
              status: 'QUEUED',
              nextRunAt: new Date(),
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
          },
          deadLetterJob: { updateMany: vi.fn() },
        };
        return cb(tx);
      });

      const response = await request(app)
        .post('/api/jobs/job-failed-1/retry')
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('QUEUED');
    });
  });

  describe('7. Job Listing & Filtering (GET /api/jobs)', () => {
    it('should filter jobs by queue and status with pagination metadata', async () => {
      vi.spyOn(prisma.organizationMember, 'findMany').mockResolvedValue([
        { organizationId: 'org-a-uuid' } as any,
      ]);

      vi.spyOn(prisma.job, 'count').mockResolvedValue(1);
      vi.spyOn(prisma.job, 'findMany').mockResolvedValue([
        {
          id: 'job-1',
          projectId: 'proj-uuid-1',
          queueId: 'queue-uuid-1',
          name: 'export-csv',
          status: 'QUEUED',
          priority: 50,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as any,
      ]);

      const response = await request(app)
        .get('/api/jobs?queueId=queue-uuid-1&status=QUEUED&page=1&limit=10')
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.meta.pagination.page).toBe(1);
      expect(response.body.meta.pagination.total).toBe(1);
    });
  });
});
