import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import jwt from 'jsonwebtoken';

describe('Phase 12: Role-Based Access Control (RBAC) & API Rate Limiting', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  const makeToken = (role: string, userId = `user-${role.toLowerCase()}`) =>
    jwt.sign(
      {
        userId,
        email: `${role.toLowerCase()}@acme.dev`,
        role,
        fullName: `${role} User`,
        organizationId: 'org-test-uuid',
      },
      jwtSecret,
    );

  const adminToken = makeToken('ADMIN');
  const pmToken = makeToken('PROJECT_MANAGER');
  const devToken = makeToken('DEVELOPER');
  const viewerToken = makeToken('VIEWER');

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Server-Side RBAC Enforcement', () => {
    it('ADMIN role should be permitted to delete a project', async () => {
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-test-uuid',
        userId: 'user-admin',
        role: 'ADMIN',
      } as any);

      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue({
        id: 'proj-1',
        organizationId: 'org-test-uuid',
        name: 'Infra',
        slug: 'infra',
        description: 'Infra',
        apiKeyHash: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        queues: [],
      } as any);

      vi.spyOn(prisma.project, 'findUnique').mockResolvedValue({
        id: 'proj-1',
        organizationId: 'org-test-uuid',
        name: 'Infra',
      } as any);

      vi.spyOn(prisma.project, 'delete').mockResolvedValue({
        id: 'proj-1',
      } as any);

      const response = await request(app)
        .delete('/api/projects/proj-1')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });

    it('DEVELOPER role should be forbidden (403) from deleting a project', async () => {
      const response = await request(app)
        .delete('/api/projects/proj-1')
        .set('Authorization', `Bearer ${devToken}`);

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });

    it('VIEWER role should be forbidden (403) from creating or enqueuing jobs', async () => {
      const response = await request(app)
        .post('/api/queues/queue-1/jobs')
        .set('Authorization', `Bearer ${viewerToken}`)
        .send({
          name: 'test-job',
          payload: { foo: 'bar' },
        });

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });

    it('DEVELOPER role should be permitted to create and submit jobs', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue({
        id: 'queue-1',
        projectId: 'proj-1',
        priority: 50,
        retryPolicyId: null,
        project: { organizationId: 'org-test-uuid' },
      } as any);

      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-test-uuid',
        userId: 'user-developer',
      } as any);

      vi.spyOn(prisma.job, 'create').mockResolvedValue({
        id: 'job-dev-1',
        projectId: 'proj-1',
        queueId: 'queue-1',
        name: 'developer-job',
        handlerType: 'custom',
        status: 'QUEUED',
        priority: 50,
        payload: { task: 1 },
        result: null,
        errorDetails: null,
        idempotencyKey: null,
        nextRunAt: new Date(),
        claimedAt: null,
        startedAt: null,
        completedAt: null,
        attemptCount: 0,
        maxAttempts: 3,
        timeoutMs: 300000,
        retryPolicyId: null,
        claimedByWorkerId: null,
        batchId: null,
        scheduledJobId: null,
        parentJobId: null,
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .post('/api/queues/queue-1/jobs')
        .set('Authorization', `Bearer ${devToken}`)
        .send({
          name: 'developer-job',
          payload: { task: 1 },
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
    });
  });

  describe('2. Rate Limiting Headers & Thresholds', () => {
    it('should include rate limiting headers on authentication endpoints', async () => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ email: 'bad@domain.com', password: 'wrong' });

      expect(response.headers['x-ratelimit-limit']).toBeDefined();
      expect(response.headers['x-ratelimit-remaining']).toBeDefined();
    });
  });
});
