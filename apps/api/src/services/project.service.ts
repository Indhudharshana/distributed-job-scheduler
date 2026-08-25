import { prisma } from '@scheduler/database';
import {
  NotFoundError,
  ConflictError,
  ForbiddenError,
  CreateProjectInput,
  UpdateProjectInput,
  PaginationQuery,
  ProjectDTO,
  createLogger,
} from '@scheduler/shared';

const logger = createLogger({ name: 'project-service' });

export class ProjectService {
  /**
   * Create a new project within an organization
   */
  public async createProject(userId: string, input: CreateProjectInput): Promise<ProjectDTO> {
    // 1. Determine target organization
    let organizationId = input.organizationId;

    if (!organizationId) {
      const membership = await prisma.organizationMember.findFirst({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });

      if (!membership) {
        throw new ForbiddenError('User does not belong to any organization');
      }
      organizationId = membership.organizationId;
    } else {
      const membership = await prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId,
          },
        },
      });

      if (!membership) {
        throw new ForbiddenError('User is not a member of the specified organization');
      }
    }

    // 2. Check slug uniqueness in this organization
    const existingProject = await prisma.project.findUnique({
      where: {
        organizationId_slug: {
          organizationId,
          slug: input.slug,
        },
      },
    });

    if (existingProject) {
      throw new ConflictError(`A project with slug '${input.slug}' already exists in this organization`);
    }

    // 3. Create Project with default Queue and RetryPolicy in a transaction
    const project = await prisma.$transaction(async (tx) => {
      const newProject = await tx.project.create({
        data: {
          organizationId: organizationId!,
          name: input.name,
          slug: input.slug,
          description: input.description,
        },
      });

      const retryPolicy = await tx.retryPolicy.create({
        data: {
          projectId: newProject.id,
          name: 'exponential-default',
          strategy: 'EXPONENTIAL',
          maxAttempts: 3,
          initialDelayMs: 1000,
          maxDelayMs: 60000,
          backoffFactor: 2.0,
          enableJitter: true,
        },
      });

      await tx.queue.create({
        data: {
          projectId: newProject.id,
          name: 'default',
          description: 'Default general-purpose job queue',
          priority: 50,
          concurrencyLimit: 10,
          retryPolicyId: retryPolicy.id,
        },
      });

      return newProject;
    });

    logger.info({ projectId: project.id, organizationId, userId }, 'Project created successfully');

    return {
      id: project.id,
      organizationId: project.organizationId,
      name: project.name,
      slug: project.slug,
      description: project.description,
      apiKeyHash: project.apiKeyHash,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
  }

  /**
   * List all projects the user has access to via organization memberships
   */
  public async listProjects(
    userId: string,
    query: PaginationQuery,
  ): Promise<{
    projects: Array<ProjectDTO & { queuesCount: number; jobsCount: number }>;
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasNextPage: boolean;
      hasPrevPage: boolean;
    };
  }> {
    const memberships = await prisma.organizationMember.findMany({
      where: { userId },
      select: { organizationId: true },
    });

    const orgIds = memberships.map((m) => m.organizationId);

    const where: Record<string, unknown> = {
      organizationId: { in: orgIds },
    };

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { slug: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const total = await prisma.project.count({ where });
    const page = Math.max(1, query.page);
    const limit = Math.max(1, Math.min(100, query.limit));
    const skip = (page - 1) * limit;

    const projects = await prisma.project.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [query.sortBy || 'createdAt']: query.sortOrder || 'desc' },
      include: {
        _count: {
          select: {
            queues: true,
            jobs: true,
          },
        },
      },
    });

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      projects: projects.map((p) => ({
        id: p.id,
        organizationId: p.organizationId,
        name: p.name,
        slug: p.slug,
        description: p.description,
        apiKeyHash: p.apiKeyHash,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        queuesCount: p._count.queues,
        jobsCount: p._count.jobs,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * Retrieve a single project by ID or slug, validating user membership
   */
  public async getProjectById(userId: string, projectId: string): Promise<ProjectDTO & { queues: unknown[] }> {
    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: projectId }, { slug: projectId }],
      },
      include: {
        queues: {
          select: {
            id: true,
            name: true,
            priority: true,
            concurrencyLimit: true,
            isPaused: true,
            createdAt: true,
            _count: {
              select: { jobs: true },
            },
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundError('Project', projectId);
    }

    // IDOR protection: Check user is member of project's organization
    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: project.organizationId,
          userId,
        },
      },
    });

    if (!membership) {
      // Return 404 to avoid leaking existence of unauthorized projects
      throw new NotFoundError('Project', projectId);
    }

    return {
      id: project.id,
      organizationId: project.organizationId,
      name: project.name,
      slug: project.slug,
      description: project.description,
      apiKeyHash: project.apiKeyHash,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      queues: project.queues,
    };
  }

  /**
   * Update project details
   */
  public async updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<ProjectDTO> {
    const existing = await this.getProjectById(userId, projectId);

    const updated = await prisma.project.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
    });

    logger.info({ projectId: updated.id, userId }, 'Project updated successfully');

    return {
      id: updated.id,
      organizationId: updated.organizationId,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      apiKeyHash: updated.apiKeyHash,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Delete a project and its nested entities
   */
  public async deleteProject(userId: string, projectId: string): Promise<{ deleted: boolean }> {
    const existing = await this.getProjectById(userId, projectId);

    // Verify user is an ADMIN in the organization
    const membership = await prisma.organizationMember.findUnique({
      where: {
        organizationId_userId: {
          organizationId: existing.organizationId,
          userId,
        },
      },
    });

    if (!membership || membership.role !== 'ADMIN') {
      throw new ForbiddenError('Only Organization Admins can delete projects');
    }

    await prisma.project.delete({
      where: { id: existing.id },
    });

    logger.info({ projectId: existing.id, userId }, 'Project deleted successfully');

    return { deleted: true };
  }
}

export const projectService = new ProjectService();
