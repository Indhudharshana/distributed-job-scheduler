import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

describe('Auth Endpoints & Security Validation', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('POST /api/auth/register', () => {
    it('should successfully register a new user, organization, and project', async () => {
      const mockUser = {
        id: 'user-uuid-1',
        email: 'sarah@example.com',
        fullName: 'Sarah Platform Lead',
        role: 'ADMIN',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const mockOrg = {
        id: 'org-uuid-1',
        name: 'Sarah Enterprises',
        slug: 'sarah-enterprises',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Mock user not existing
      vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(null);

      // Mock transaction provisioning
      vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
        const tx = {
          user: { create: vi.fn().mockResolvedValue(mockUser) },
          organization: {
            findUnique: vi.fn().mockResolvedValue(null),
            create: vi.fn().mockResolvedValue(mockOrg),
          },
          project: { create: vi.fn().mockResolvedValue({ id: 'proj-1', name: 'Default Project' }) },
          retryPolicy: { create: vi.fn().mockResolvedValue({ id: 'rp-1' }) },
          queue: { create: vi.fn().mockResolvedValue({ id: 'q-1' }) },
        };
        return callback(tx);
      });

      const response = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'sarah@example.com',
          password: 'Password123!',
          fullName: 'Sarah Platform Lead',
          organizationName: 'Sarah Enterprises',
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.token).toBeDefined();
      expect(response.body.data.user.email).toBe('sarah@example.com');
      expect(response.body.data.user.passwordHash).toBeUndefined(); // Never leak password hash
      expect(response.body.data.organization.name).toBe('Sarah Enterprises');
    });

    it('should reject registration if email is already taken (409 Conflict)', async () => {
      vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'existing-user-1',
        email: 'sarah@example.com',
      } as any);

      const response = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'sarah@example.com',
          password: 'Password123!',
          fullName: 'Sarah Duplicate',
          organizationName: 'Duplicate Org',
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('CONFLICT');
      expect(response.body.error.message).toContain('already exists');
    });

    it('should reject registration with invalid input payload (400 Bad Request)', async () => {
      const response = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'not-an-email',
          password: 'short', // < 8 characters
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /api/auth/login', () => {
    it('should successfully authenticate with valid credentials and return JWT', async () => {
      const hashedPassword = await bcrypt.hash('CorrectPassword123!', 10);
      const mockUser = {
        id: 'user-uuid-1',
        email: 'sarah@example.com',
        fullName: 'Sarah Platform Lead',
        role: 'ADMIN',
        passwordHash: hashedPassword,
        createdAt: new Date(),
        updatedAt: new Date(),
        memberships: [
          {
            organization: {
              id: 'org-uuid-1',
              name: 'Sarah Enterprises',
              slug: 'sarah-enterprises',
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          },
        ],
      };

      vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(mockUser as any);

      const response = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'sarah@example.com',
          password: 'CorrectPassword123!',
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.token).toBeDefined();
      expect(response.body.data.user.email).toBe('sarah@example.com');
      expect(response.body.data.user.passwordHash).toBeUndefined();
    });

    it('should return 401 Unauthorized for wrong password', async () => {
      const hashedPassword = await bcrypt.hash('CorrectPassword123!', 10);
      const mockUser = {
        id: 'user-uuid-1',
        email: 'sarah@example.com',
        passwordHash: hashedPassword,
        memberships: [],
      };

      vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(mockUser as any);

      const response = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'sarah@example.com',
          password: 'WrongPassword!',
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('should return 401 Unauthorized if user does not exist', async () => {
      vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(null);

      const response = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'AnyPassword123!',
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('GET /api/auth/me (Protected Route)', () => {
    it('should return user profile when valid Bearer token is provided', async () => {
      const token = jwt.sign(
        {
          userId: 'user-uuid-1',
          email: 'sarah@example.com',
          role: 'ADMIN',
          fullName: 'Sarah Platform Lead',
          organizationId: 'org-uuid-1',
        },
        process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key',
      );

      vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user-uuid-1',
        email: 'sarah@example.com',
        fullName: 'Sarah Platform Lead',
        role: 'ADMIN',
        createdAt: new Date(),
        updatedAt: new Date(),
        memberships: [
          {
            role: 'ADMIN',
            organization: {
              id: 'org-uuid-1',
              name: 'Sarah Enterprises',
              slug: 'sarah-enterprises',
            },
          },
        ],
      } as any);

      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.user.email).toBe('sarah@example.com');
      expect(response.body.data.organizations).toHaveLength(1);
    });

    it('should reject request without Authorization header (401 Unauthorized)', async () => {
      const response = await request(app).get('/api/auth/me');

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('should reject request with malformed or invalid JWT token (401 Unauthorized)', async () => {
      const response = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.token.value');

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });
  });
});
