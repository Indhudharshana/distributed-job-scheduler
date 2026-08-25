import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import jwt from 'jsonwebtoken';

describe('Dead Letter Queue (DLQ) & Retry History APIs', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  const userAToken = jwt.sign(
    {
      userId: 'user-a-uuid',
      email: 'engineer@acme.dev',
      role: 'ADMIN',
      fullName: 'Lead Engineer',
      organizationId: 'org-a-uuid',
    },
    jwtSecret,
  );

  const userBToken = jwt.sign(
    {
      userId: 'user-b-uuid',
      email: 'external@othercorp.dev',
      role: 'MEMBER',
      fullName: 'External Member',
      organizationId: 'org-b-uuid',
    },
    jwtSecret,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('GET /api/dead-letter (List DLQ items)', () => {
    it('should list dead letter jobs with pagination metadata', async () => {
      vi.spyOn(prisma.organizationMember, 'findMany').mockResolvedValue([
        { organizationId: 'org-a-uuid' } as any,
      ]);

      vi.spyOn(prisma.deadLetterJob, 'count').mockResolvedValue(1);
      vi.spyOn(prisma.deadLetterJob, 'findMany').mockResolvedValue([
        {
          id: 'dlq-1',
          jobId: 'job-1',
          queueId: 'q-1',
          originalError: { message: 'Third-party API 500 error' },
          attemptsCount: 3,
          payloadSnapshot: { orderId: 1001 },
          failedAt: new Date(),
          isResolved: false,
          resolvedAt: null,
          resolvedByUserId: null,
          resolutionNotes: null,
          createdAt: new Date(),
          job: { name: 'sync-order', handlerType: 'order.sync', priority: 50 },
          queue: { name: 'orders' },
        } as any,
      ]);

      const response = await request(app)
        .get('/api/dead-letter')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].jobId).toBe('job-1');
      expect(response.body.meta.pagination.total).toBe(1);
    });
  });

  describe('GET /api/dead-letter/:id (DLQ Details & Execution Trace)', () => {
    it('should return complete DLQ entry with executions and retry history', async () => {
      const mockDlq = {
        id: 'dlq-1',
        jobId: 'job-1',
        queueId: 'q-1',
        originalError: { message: 'Fatal error' },
        attemptsCount: 3,
        payloadSnapshot: {},
        failedAt: new Date(),
        isResolved: false,
        resolvedAt: null,
        createdAt: new Date(),
        queue: { project: { organizationId: 'org-a-uuid' } },
        job: { id: 'job-1', name: 'process-payment' },
      };

      vi.spyOn(prisma.deadLetterJob, 'findFirst').mockResolvedValue(mockDlq as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.jobExecution, 'findMany').mockResolvedValue([
        { id: 'exec-1', attemptNumber: 1, status: 'FAILED' },
        { id: 'exec-2', attemptNumber: 2, status: 'FAILED' },
        { id: 'exec-3', attemptNumber: 3, status: 'FAILED' },
      ] as any);

      vi.spyOn(prisma.jobRetry, 'findMany').mockResolvedValue([
        { id: 'retry-1', attemptNumber: 1, calculatedDelayMs: 1000 },
        { id: 'retry-2', attemptNumber: 2, calculatedDelayMs: 2000 },
      ] as any);

      const response = await request(app)
        .get('/api/dead-letter/dlq-1')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe('dlq-1');
      expect(response.body.data.executions).toHaveLength(3);
      expect(response.body.data.retries).toHaveLength(2);
    });

    it('should prevent IDOR by returning 404 when User B accesses User A DLQ entry', async () => {
      const mockDlq = {
        id: 'dlq-secret',
        jobId: 'job-secret',
        queueId: 'q-1',
        queue: { project: { organizationId: 'org-a-uuid' } },
      };

      vi.spyOn(prisma.deadLetterJob, 'findFirst').mockResolvedValue(mockDlq as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null); // User B not member

      const response = await request(app)
        .get('/api/dead-letter/dlq-secret')
        .set('Authorization', `Bearer ${userBToken}`);

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('POST /api/dead-letter/:id/retry (Replay DLQ Job)', () => {
    it('should mark DLQ entry resolved and re-queue job to QUEUED status', async () => {
      const mockDlq = {
        id: 'dlq-1',
        jobId: 'job-1',
        queueId: 'q-1',
        queue: { project: { organizationId: 'org-a-uuid' } },
        job: { id: 'job-1' },
      };

      const mockRetriedJob = {
        id: 'job-1',
        projectId: 'proj-1',
        queueId: 'q-1',
        name: 'sync-order',
        handlerType: 'custom',
        status: 'QUEUED',
        priority: 50,
        payload: {},
        attemptCount: 3,
        maxAttempts: 3,
        timeoutMs: 300000,
        nextRunAt: new Date(),
        version: 2,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(prisma.deadLetterJob, 'findFirst').mockResolvedValue(mockDlq as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const tx = {
          deadLetterJob: { update: vi.fn() },
          job: { update: vi.fn().mockResolvedValue(mockRetriedJob) },
          jobLog: { create: vi.fn() },
        };
        return cb(tx);
      });

      const response = await request(app)
        .post('/api/dead-letter/dlq-1/retry')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.job.status).toBe('QUEUED');
    });
  });

  describe('POST /api/dead-letter/:id/resolve (Acknowledge / Dismiss DLQ Job)', () => {
    it('should mark DLQ entry resolved without re-queueing the job', async () => {
      const mockDlq = {
        id: 'dlq-1',
        jobId: 'job-1',
        queueId: 'q-1',
        queue: { project: { organizationId: 'org-a-uuid' } },
      };

      vi.spyOn(prisma.deadLetterJob, 'findFirst').mockResolvedValue(mockDlq as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.deadLetterJob, 'update').mockResolvedValue({
        ...mockDlq,
        isResolved: true,
        resolvedAt: new Date(),
        resolvedByUserId: 'user-a-uuid',
        resolutionNotes: 'Dismissed as invalid payload',
        createdAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/dead-letter/dlq-1/resolve')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ notes: 'Dismissed as invalid payload' });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.deadLetterJob.isResolved).toBe(true);
      expect(response.body.data.deadLetterJob.resolutionNotes).toBe('Dismissed as invalid payload');
    });
  });

  describe('GET /api/jobs/:id/retries (Job Retry Telemetry)', () => {
    it('should return chronological retry calculations and reasons for a job', async () => {
      const mockJob = {
        id: 'job-1',
        project: { organizationId: 'org-a-uuid' },
      };

      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(mockJob as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.jobRetry, 'findMany').mockResolvedValue([
        {
          id: 'retry-1',
          jobId: 'job-1',
          attemptNumber: 1,
          strategy: 'EXPONENTIAL',
          calculatedDelayMs: 1000,
          scheduledAt: new Date(),
          reason: 'Timeout',
          createdAt: new Date(),
        },
      ] as any);

      const response = await request(app)
        .get('/api/jobs/job-1/retries')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].strategy).toBe('EXPONENTIAL');
      expect(response.body.data[0].calculatedDelayMs).toBe(1000);
    });
  });
});
