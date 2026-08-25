import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { prisma } from '@scheduler/database';
import { env } from '../config/env.js';
import {
  ConflictError,
  UnauthorizedError,
  NotFoundError,
  RegisterRequest,
  LoginRequest,
  AuthResponseDTO,
  UserDTO,
  AuthTokenPayload,
  createLogger,
} from '@scheduler/shared';

const logger = createLogger({ name: 'auth-service' });

export class AuthService {
  /**
   * Register a new user, create their default organization & project, and issue a JWT
   */
  public async register(input: RegisterRequest): Promise<AuthResponseDTO> {
    const existingUser = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
    });

    if (existingUser) {
      logger.warn({ email: input.email }, 'Registration failed: Email already registered');
      throw new ConflictError('An account with this email address already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const orgSlug = input.organizationName
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `org-${Date.now()}`;

    // Execute atomic provisioning inside a database transaction
    const result = await prisma.$transaction(async (tx) => {
      // 1. Create User
      const user = await tx.user.create({
        data: {
          email: input.email.toLowerCase(),
          passwordHash,
          fullName: input.fullName,
          role: 'ADMIN',
        },
      });

      // 2. Create Organization (ensure unique slug)
      let uniqueSlug = orgSlug;
      const existingOrg = await tx.organization.findUnique({ where: { slug: uniqueSlug } });
      if (existingOrg) {
        uniqueSlug = `${orgSlug}-${user.id.slice(0, 8)}`;
      }

      const organization = await tx.organization.create({
        data: {
          name: input.organizationName,
          slug: uniqueSlug,
          members: {
            create: {
              userId: user.id,
              role: 'ADMIN',
            },
          },
        },
      });

      // 3. Create Default Project
      const project = await tx.project.create({
        data: {
          organizationId: organization.id,
          name: 'Default Project',
          slug: 'default-project',
          description: 'Primary project workspace for background job orchestration',
        },
      });

      // 4. Create Default Retry Policy
      const retryPolicy = await tx.retryPolicy.create({
        data: {
          projectId: project.id,
          name: 'exponential-default',
          strategy: 'EXPONENTIAL',
          maxAttempts: 3,
          initialDelayMs: 1000,
          maxDelayMs: 60000,
          backoffFactor: 2.0,
          enableJitter: true,
        },
      });

      // 5. Create Default Queue
      await tx.queue.create({
        data: {
          projectId: project.id,
          name: 'default',
          description: 'Default general-purpose job queue',
          priority: 50,
          concurrencyLimit: 10,
          retryPolicyId: retryPolicy.id,
        },
      });

      return { user, organization };
    });

    const token = this.generateJwtToken({
      userId: result.user.id,
      email: result.user.email,
      role: result.user.role,
      fullName: result.user.fullName,
      organizationId: result.organization.id,
    });

    logger.info({ userId: result.user.id, orgId: result.organization.id }, 'User registered successfully');

    return {
      token,
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        role: result.user.role,
        createdAt: result.user.createdAt,
        updatedAt: result.user.updatedAt,
      },
      organization: {
        id: result.organization.id,
        name: result.organization.name,
        slug: result.organization.slug,
        createdAt: result.organization.createdAt,
        updatedAt: result.organization.updatedAt,
      },
    };
  }

  /**
   * Authenticate with email & password and return a JWT access token
   */
  public async login(input: LoginRequest): Promise<AuthResponseDTO> {
    const user = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
      include: {
        memberships: {
          include: {
            organization: true,
          },
        },
      },
    });

    if (!user) {
      logger.warn({ email: input.email }, 'Login failed: User not found');
      throw new UnauthorizedError('Invalid email or password provided');
    }

    const isPasswordValid = await bcrypt.compare(input.password, user.passwordHash);
    if (!isPasswordValid) {
      logger.warn({ userId: user.id }, 'Login failed: Password mismatch');
      throw new UnauthorizedError('Invalid email or password provided');
    }

    const primaryOrg = user.memberships[0]?.organization || {
      id: '',
      name: 'Default Org',
      slug: 'default-org',
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };

    const token = this.generateJwtToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      organizationId: primaryOrg.id,
    });

    logger.info({ userId: user.id }, 'User logged in successfully');

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      organization: {
        id: primaryOrg.id,
        name: primaryOrg.name,
        slug: primaryOrg.slug,
        createdAt: primaryOrg.createdAt,
        updatedAt: primaryOrg.updatedAt,
      },
    };
  }

  /**
   * Retrieve currently authenticated user profile with organization memberships
   */
  public async getMe(userId: string): Promise<{
    user: UserDTO;
    organizations: Array<{ id: string; name: string; slug: string; role: string }>;
  }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: {
            organization: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundError('User', userId);
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      organizations: user.memberships.map((m) => ({
        id: m.organization.id,
        name: m.organization.name,
        slug: m.organization.slug,
        role: m.role,
      })),
    };
  }

  private generateJwtToken(payload: AuthTokenPayload): string {
    return jwt.sign(payload, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    });
  }
}

export const authService = new AuthService();
