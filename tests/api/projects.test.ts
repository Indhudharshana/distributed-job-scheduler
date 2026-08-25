import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import jwt from 'jsonwebtoken';

describe('Project CRUD & IDOR Security Isolation', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  // User A (Member of Org A)
  const userAToken = jwt.sign(
    {
      userId: 'user-a-uuid',
      email: 'userA@company.com',
      role: 'ADMIN',
      fullName: 'User Alpha',
      organizationId: 'org-a-uuid',
    },
    jwtSecret,
  );

  // User B (Member of Org B)
  const userBToken = jwt.sign(
    {
      userId: 'user-b-uuid',
      email: 'userB@othercorp.com',
      role: 'MEMBER',
      fullName: 'User Beta',
      organizationId: 'org-b-uuid',
    },
    jwtSecret,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /api/projects', () => {
    it('should create a new project within user active organization', async () => {
      const mockProject = {
        id: 'proj-new-uuid',
        organizationId: 'org-a-uuid',
        name: 'Analytics Pipeline',
        slug: 'analytics-pipeline',
        description: 'Real-time telemetry',
        apiKeyHash: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Mock organization lookup and slug uniqueness
      vi.spyOn(prisma.organizationMember, 'findFirst').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
        role: 'ADMIN',
      } as any);

      vi.spyOn(prisma.project, 'findUnique').mockResolvedValue(null);

      vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
        const tx = {
          project: { create: vi.fn().mockResolvedValue(mockProject) },
          retryPolicy: { create: vi.fn().mockResolvedValue({ id: 'rp-1' }) },
          queue: { create: vi.fn().mockResolvedValue({ id: 'q-1' }) },
        };
        return callback(tx);
      });

      const response = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          name: 'Analytics Pipeline',
          slug: 'analytics-pipeline',
          description: 'Real-time telemetry',
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.name).toBe('Analytics Pipeline');
      expect(response.body.data.slug).toBe('analytics-pipeline');
    });

    it('should reject creation if project slug already exists in organization (409 Conflict)', async () => {
      vi.spyOn(prisma.organizationMember, 'findFirst').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
        role: 'ADMIN',
      } as any);

      vi.spyOn(prisma.project, 'findUnique').mockResolvedValue({
        id: 'existing-proj',
        slug: 'analytics-pipeline',
      } as any);

      const response = await request(app)
        .post('/api/projects')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          name: 'Analytics Pipeline',
          slug: 'analytics-pipeline',
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('CONFLICT');
    });
  });

  describe('GET /api/projects (Listing)', () => {
    it('should list projects scoped strictly to organizations user belongs to', async () => {
      vi.spyOn(prisma.organizationMember, 'findMany').mockResolvedValue([
        { organizationId: 'org-a-uuid' } as any,
      ]);

      vi.spyOn(prisma.project, 'count').mockResolvedValue(1);
      vi.spyOn(prisma.project, 'findMany').mockResolvedValue([
        {
          id: 'proj-a-1',
          organizationId: 'org-a-uuid',
          name: 'Core Engine',
          slug: 'core-engine',
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { queues: 2, jobs: 10 },
        } as any,
      ]);

      const response = await request(app)
        .get('/api/projects')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].name).toBe('Core Engine');
      expect(response.body.meta.pagination).toBeDefined();
    });
  });

  describe('GET /api/projects/:id (IDOR Security Test)', () => {
    it('should permit access to project for valid organization member', async () => {
      const mockProject = {
        id: 'proj-a-1',
        organizationId: 'org-a-uuid',
        name: 'Core Engine',
        slug: 'core-engine',
        description: null,
        apiKeyHash: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        queues: [],
      };

      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(mockProject as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      const response = await request(app)
        .get('/api/projects/proj-a-1')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe('proj-a-1');
    });

    it('should deny access (404 Not Found) when User B attempts to access User A project (IDOR Protection)', async () => {
      const mockProjectA = {
        id: 'proj-a-1',
        organizationId: 'org-a-uuid',
        name: 'Confidential Core Engine',
        slug: 'core-engine',
      };

      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(mockProjectA as any);

      // User B is NOT a member of org-a-uuid
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .get('/api/projects/proj-a-1')
        .set('Authorization', `Bearer ${userBToken}`);

      // Returns 404 to avoid leaking existence of private project across tenants
      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('PATCH /api/projects/:id', () => {
    it('should successfully update project metadata', async () => {
      const existingProject = {
        id: 'proj-a-1',
        organizationId: 'org-a-uuid',
        name: 'Old Name',
        slug: 'old-name',
        queues: [],
      };

      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(existingProject as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
      } as any);

      vi.spyOn(prisma.project, 'update').mockResolvedValue({
        ...existingProject,
        name: 'Updated Engine Name',
        description: 'New Description',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const response = await request(app)
        .patch('/api/projects/proj-a-1')
        .set('Authorization', `Bearer ${userAToken}`)
        .send({
          name: 'Updated Engine Name',
          description: 'New Description',
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.name).toBe('Updated Engine Name');
      expect(response.body.data.description).toBe('New Description');
    });
  });

  describe('DELETE /api/projects/:id', () => {
    it('should delete project if user is ADMIN in the organization', async () => {
      const existingProject = {
        id: 'proj-a-1',
        organizationId: 'org-a-uuid',
        name: 'Project to Delete',
        slug: 'to-delete',
        queues: [],
      };

      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(existingProject as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-a-uuid',
        userId: 'user-a-uuid',
        role: 'ADMIN',
      } as any);

      vi.spyOn(prisma.project, 'delete').mockResolvedValue(existingProject as any);

      const response = await request(app)
        .delete('/api/projects/proj-a-1')
        .set('Authorization', `Bearer ${userAToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.deleted).toBe(true);
    });

    it('should reject deletion (403 Forbidden) if user is not ADMIN', async () => {
      const existingProject = {
        id: 'proj-b-1',
        organizationId: 'org-b-uuid',
        name: 'Member Project',
        slug: 'member-proj',
        queues: [],
      };

      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(existingProject as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-2',
        organizationId: 'org-b-uuid',
        userId: 'user-b-uuid',
        role: 'MEMBER', // Not ADMIN
      } as any);

      const response = await request(app)
        .delete('/api/projects/proj-b-1')
        .set('Authorization', `Bearer ${userBToken}`);

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });
  });
});
