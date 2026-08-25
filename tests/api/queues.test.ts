import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import jwt from 'jsonwebtoken';

describe('Queue Management, Pause/Resume & Stats Telemetry', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  // User A (Org A member & ADMIN)
  const userAToken = jwt.sign(
    {
      userId: 'user-a-uuid',
      email: 'userA@acme.dev',
      role: 'ADMIN',
      fullName: 'User Alpha',
      organizationId: 'org-a-uuid',
    },
    jwtSecret,
  );

  // User B (Org B member & PROJECT_MANAGER)
  const userBToken = jwt.sign(
    {
      userId: 'user-b-uuid',
      email: 'userB@external.dev',
      role: 'PROJECT_MANAGER',
      fullName: 'User Beta',
      organizationId: 'org-b-uuid',
    },
    jwtSecret,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /api/projects/:projectId/queues (Queue Creation & Validation)', () => {
    it('should successfully create a queue with valid parameters', async () => {
      const mockProject = { id: 'proj-a-1', organizationId: 'org-a-uuid' };
      const mockQueue = {
        id: 'q-critical-uuid',
        projectId: 'proj-a-1',
        name: 'critical-tasks',
        description: 'Payment sync queue',
        priority: 90,
        concurrencyLimit: 20,
        rateLimitPerMinute: null,
        isPaused: false,
        retryPolicyId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(mockProject as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(null);
      vi.spyOn(prisma.queue, 'create').mockResolvedValue(mockQueue as any);

      const response = await request(app)
        .post('/api/projects/proj-a-1/queues')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          name: 'critical-tasks',
          description: 'Payment sync queue',
          priority: 90,
          concurrencyLimit: 20,
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.name).toBe('critical-tasks');
      expect(response.body.data.concurrencyLimit).toBe(20);
      expect(response.body.data.priority).toBe(90);
      expect(response.body.data.isPaused).toBe(false);
    });

    it('should reject invalid concurrencyLimit (< 1 or > 1000) with 400 ValidationError', async () => {
      // Concurrency limit < 1
      const responseZero = await request(app)
        .post('/api/projects/proj-a-1/queues')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          name: 'invalid-queue-zero',
          concurrencyLimit: 0,
        });

      expect(responseZero.status).toBe(400);
      expect(responseZero.body.success).toBe(false);
      expect(responseZero.body.error.code).toBe('VALIDATION_ERROR');

      // Concurrency limit > 1000
      const responseOver = await request(app)
        .post('/api/projects/proj-a-1/queues')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          name: 'invalid-queue-over',
          concurrencyLimit: 5000,
        });

      expect(responseOver.status).toBe(400);
      expect(responseOver.body.success).toBe(false);
    });

    it('should reject duplicate queue name within the same project (409 Conflict)', async () => {
      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue({ id: 'proj-a-1', organizationId: 'org-a-uuid' } as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue({
        id: 'q-existing',
        name: 'critical-tasks',
      } as any);

      const response = await request(app)
        .post('/api/projects/proj-a-1/queues')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          name: 'critical-tasks',
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('CONFLICT');
    });
  });

  describe('GET /api/projects/:projectId/queues (Listing with metrics)', () => {
    it('should list all queues for project with aggregated status counts', async () => {
      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue({ id: 'proj-a-1', organizationId: 'org-a-uuid' } as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const mockQueues = [
        {
          id: 'q-1',
          projectId: 'proj-a-1',
          name: 'critical-tasks',
          priority: 90,
          concurrencyLimit: 15,
          isPaused: false,
          retryPolicy: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      vi.spyOn(prisma.queue, 'findMany').mockResolvedValue(mockQueues as any);
      vi.spyOn(prisma.job, 'groupBy').mockResolvedValue([
        { queueId: 'q-1', status: 'QUEUED', _count: { _all: 5 } },
        { queueId: 'q-1', status: 'RUNNING', _count: { _all: 2 } },
        { queueId: 'q-1', status: 'COMPLETED', _count: { _all: 100 } },
      ] as any);

      const response = await request(app)
        .get('/api/projects/proj-a-1/queues')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].metrics.queuedCount).toBe(5);
      expect(response.body.data[0].metrics.runningCount).toBe(2);
      expect(response.body.data[0].metrics.completedCount).toBe(100);
    });
  });

  describe('Pause and Resume Operations', () => {
    it('should pause a queue and set isPaused to true', async () => {
      const mockQueue = {
        id: 'q-1',
        projectId: 'proj-a-1',
        name: 'critical-tasks',
        isPaused: false,
        project: { organizationId: 'org-a-uuid' },
      };

      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.queue, 'update').mockResolvedValue({
        ...mockQueue,
        isPaused: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/queues/q-1/pause')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.isPaused).toBe(true);
    });

    it('should resume a paused queue and set isPaused to false', async () => {
      const mockQueue = {
        id: 'q-1',
        projectId: 'proj-a-1',
        name: 'critical-tasks',
        isPaused: true,
        project: { organizationId: 'org-a-uuid' },
      };

      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.queue, 'update').mockResolvedValue({
        ...mockQueue,
        isPaused: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/queues/q-1/resume')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.isPaused).toBe(false);
    });
  });

  describe('GET /api/queues/:queueId/stats (Telemetry & Performance Metrics)', () => {
    it('should compute status counts, average execution duration, and success rate accurately', async () => {
      const mockQueue = {
        id: 'q-1',
        name: 'critical-tasks',
        isPaused: false,
        concurrencyLimit: 15,
        priority: 90,
        project: { organizationId: 'org-a-uuid' },
      };

      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueue as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.job, 'groupBy').mockResolvedValue([
        { status: 'QUEUED', _count: { _all: 10 } },
        { status: 'RUNNING', _count: { _all: 3 } },
        { status: 'COMPLETED', _count: { _all: 90 } },
        { status: 'FAILED', _count: { _all: 5 } },
        { status: 'DEAD_LETTER', _count: { _all: 5 } },
      ] as any);

      vi.spyOn(prisma.jobExecution, 'aggregate').mockResolvedValue({
        _avg: { durationMs: 145.6 },
        _count: 90,
      } as any);

      vi.spyOn(prisma.job, 'count').mockResolvedValue(45);

      const response = await request(app)
        .get('/api/queues/q-1/stats')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.queueId).toBe('q-1');
      expect(response.body.data.counts.queued).toBe(10);
      expect(response.body.data.counts.running).toBe(3);
      expect(response.body.data.counts.completed).toBe(90);
      expect(response.body.data.counts.failed).toBe(5);
      expect(response.body.data.counts.deadLetter).toBe(5);
      expect(response.body.data.counts.total).toBe(113);
      expect(response.body.data.metrics.avgDurationMs).toBe(146);
      expect(response.body.data.metrics.throughputJobsPerHour).toBe(45);
      expect(response.body.data.metrics.successRatePercent).toBe(90); // 90 / (90 + 5 + 5) * 100 = 90%
    });
  });

  describe('IDOR Security Protection for Queues', () => {
    it('should return 404 Not Found when User B attempts to access User A queue', async () => {
      const mockQueueA = {
        id: 'q-a-secret',
        projectId: 'proj-a-1',
        project: { organizationId: 'org-a-uuid' },
      };

      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueueA as any);

      // User B is not in org-a-uuid
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .get('/api/queues/q-a-secret')
        .set('Authorization', `Bearer ${userBToken}`);

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('should return 404 Not Found when User B attempts to pause User A queue', async () => {
      const mockQueueA = {
        id: 'q-a-secret',
        project: { organizationId: 'org-a-uuid' },
      };

      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(mockQueueA as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .post('/api/queues/q-a-secret/pause')
        .set('Authorization', `Bearer ${userBToken}`);

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });
  });
});
