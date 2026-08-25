import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import jwt from 'jsonwebtoken';

describe('Phase 15: Complete Security Audit & Vulnerability Defenses', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  const makeToken = (role: string, orgId: string, userId: string) =>
    jwt.sign(
      {
        userId,
        email: `${userId}@acme.dev`,
        role,
        fullName: `${userId} Name`,
        organizationId: orgId,
      },
      jwtSecret,
      { expiresIn: '1h' },
    );

  const orgA_AdminToken = makeToken('ADMIN', 'org-a-uuid', 'user-a-admin');
  const orgA_DevToken = makeToken('DEVELOPER', 'org-a-uuid', 'user-a-dev');
  const orgA_ViewerToken = makeToken('VIEWER', 'org-a-uuid', 'user-a-viewer');
  const orgB_AdminToken = makeToken('ADMIN', 'org-b-uuid', 'user-b-admin');

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Authentication & JWT Security', () => {
    it('should reject unauthenticated requests with 401 Unauthorized', async () => {
      const response = await request(app).get('/api/projects');
      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('should reject malformed or forged JWT tokens with 401 Unauthorized', async () => {
      const response = await request(app)
        .get('/api/projects')
        .set('Authorization', 'Bearer forged.fake.token');

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    it('should reject expired JWT tokens with 401 Unauthorized', async () => {
      const expiredToken = jwt.sign(
        { userId: 'user-old', organizationId: 'org-a-uuid' },
        jwtSecret,
        { expiresIn: '-10s' }, // Expired 10s ago
      );

      const response = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${expiredToken}`);

      expect(response.status).toBe(401);
    });
  });

  describe('2. Insecure Direct Object Reference (IDOR) & Tenant Isolation', () => {
    it('should return 404 Not Found when User A attempts to access User B Project (IDOR defense)', async () => {
      // Project belongs to Org B
      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue({
        id: 'proj-b-secret',
        organizationId: 'org-b-uuid',
      } as any);

      // User A is NOT a member of Org B
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .get('/api/projects/proj-b-secret')
        .set('Authorization', `Bearer ${orgA_AdminToken}`);

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('should return 404 Not Found when User A attempts to query User B Queue (IDOR defense)', async () => {
      vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue({
        id: 'queue-b-secret',
        project: { organizationId: 'org-b-uuid' },
      } as any);

      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .get('/api/queues/queue-b-secret')
        .set('Authorization', `Bearer ${orgA_DevToken}`);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('should return 404 Not Found when User A attempts to view User B Job execution logs', async () => {
      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue({
        id: 'job-b-secret',
        project: { organizationId: 'org-b-uuid' },
      } as any);

      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .get('/api/jobs/job-b-secret/logs')
        .set('Authorization', `Bearer ${orgA_DevToken}`);

      expect(response.status).toBe(404);
    });

    it('should return 404 Not Found when User A attempts to trigger manual retry on User B Job', async () => {
      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue({
        id: 'job-b-secret',
        project: { organizationId: 'org-b-uuid' },
      } as any);

      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .post('/api/jobs/job-b-secret/retry')
        .set('Authorization', `Bearer ${orgA_DevToken}`);

      expect(response.status).toBe(404);
    });
  });

  describe('3. Server-Side RBAC Enforcement & Privilege Escalation Defenses', () => {
    it('VIEWER role should be forbidden (403) from enqueuing new jobs', async () => {
      const response = await request(app)
        .post('/api/queues/q-1/jobs')
        .set('Authorization', `Bearer ${orgA_ViewerToken}`)
        .send({ name: 'illegal-job', payload: {} });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });

    it('DEVELOPER role should be forbidden (403) from deleting projects', async () => {
      const response = await request(app)
        .delete('/api/projects/proj-1')
        .set('Authorization', `Bearer ${orgA_DevToken}`);

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });

    it('DEVELOPER role should be forbidden (403) from pausing/resuming queues', async () => {
      const response = await request(app)
        .post('/api/queues/q-1/pause')
        .set('Authorization', `Bearer ${orgA_DevToken}`);

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('4. Input Validation, Injection & Security Headers', () => {
    it('should reject invalid / negative concurrencyLimit (< 1) with 400 ValidationError', async () => {
      const response = await request(app)
        .post('/api/projects/proj-1/queues')
        .set('Authorization', `Bearer ${orgA_AdminToken}`)
        .send({
          name: 'negative-queue',
          concurrencyLimit: -10,
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should sanitize and set security headers via Helmet middleware', async () => {
      const response = await request(app).get('/');

      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBeDefined();
    });
  });

  describe('5. Error Masking & Stack Trace Protection', () => {
    it('should not leak internal error details when unexpected exceptions occur in production', async () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      try {
        // Trigger 500 error
        vi.spyOn(prisma.project, 'findMany').mockRejectedValueOnce(
          new Error('FATAL: internal connection string postgresql://user:pass@db:5432 failed'),
        );

        const response = await request(app)
          .get('/api/projects')
          .set('Authorization', `Bearer ${orgA_AdminToken}`);

        expect(response.status).toBe(500);
        expect(response.body.success).toBe(false);
        // Sensitive connection string must NOT be in client response message
        expect(response.body.error.message).toBe('An unexpected internal server error occurred');
        expect(response.body.error.details).toBeUndefined();
      } finally {
        process.env.NODE_ENV = originalEnv;
      }
    });
  });
});
