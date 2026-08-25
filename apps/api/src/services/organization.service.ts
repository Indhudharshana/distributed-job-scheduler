import { prisma } from '@scheduler/database';
import {
  NotFoundError,
  ConflictError,
  CreateOrganizationInput,
  OrganizationDTO,
  createLogger,
} from '@scheduler/shared';

const logger = createLogger({ name: 'org-service' });

export class OrganizationService {
  /**
   * List all organizations the user belongs to
   */
  public async listUserOrganizations(userId: string): Promise<Array<OrganizationDTO & { role: string; projectsCount: number }>> {
    const memberships = await prisma.organizationMember.findMany({
      where: { userId },
      include: {
        organization: {
          include: {
            _count: {
              select: { projects: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      createdAt: m.organization.createdAt,
      updatedAt: m.organization.updatedAt,
      role: m.role,
      projectsCount: m.organization._count.projects,
    }));
  }

  /**
   * Create a new organization and assign creator as ADMIN
   */
  public async createOrganization(userId: string, input: CreateOrganizationInput): Promise<OrganizationDTO> {
    const existing = await prisma.organization.findUnique({
      where: { slug: input.slug },
    });

    if (existing) {
      throw new ConflictError(`An organization with slug '${input.slug}' already exists`);
    }

    const org = await prisma.organization.create({
      data: {
        name: input.name,
        slug: input.slug,
        members: {
          create: {
            userId,
            role: 'ADMIN',
          },
        },
      },
    });

    logger.info({ orgId: org.id, userId }, 'Organization created successfully');

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      createdAt: org.createdAt,
      updatedAt: org.updatedAt,
    };
  }
}

export const organizationService = new OrganizationService();
