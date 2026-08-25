import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prisma } from '@scheduler/database';
import { JobService } from '../../apps/api/src/services/job.service.js';

describe('Workflow Dependencies & Prerequisite Directed Acyclic Graph (DAG)', () => {
  const jobService = new JobService();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should initialize child job in SCHEDULED state if prerequisite parent job is still pending', async () => {
    vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue({
      id: 'queue-dag-1',
      projectId: 'proj-dag-1',
      priority: 50,
      retryPolicyId: null,
      project: { organizationId: 'org-dag-1' },
    } as any);

    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
      id: 'mem-1',
      organizationId: 'org-dag-1',
      userId: 'user-dag-1',
    } as any);

    vi.spyOn(prisma.job, 'findUnique').mockResolvedValue({
      id: 'parent-job-1',
      status: 'RUNNING',
    } as any);

    const createSpy = vi.spyOn(prisma.job, 'create').mockImplementation(async (args: any) => ({
      ...args.data,
      id: 'child-job-1',
      result: null,
      errorDetails: null,
      attemptCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const child = await jobService.createImmediateJob('user-dag-1', 'queue-dag-1', {
      name: 'child-step-2',
      parentJobId: 'parent-job-1',
      payload: { step: 2 },
    });

    expect(child.parentJobId).toBe('parent-job-1');
    expect(child.status).toBe('SCHEDULED');
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'SCHEDULED',
          parentJobId: 'parent-job-1',
        }),
      }),
    );
  });

  it('should initialize child job in QUEUED state if prerequisite parent job is already COMPLETED', async () => {
    vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue({
      id: 'queue-dag-1',
      projectId: 'proj-dag-1',
      priority: 50,
      retryPolicyId: null,
      project: { organizationId: 'org-dag-1' },
    } as any);

    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
      id: 'mem-1',
      organizationId: 'org-dag-1',
      userId: 'user-dag-1',
    } as any);

    vi.spyOn(prisma.job, 'findUnique').mockResolvedValue({
      id: 'parent-job-1',
      status: 'COMPLETED',
    } as any);

    vi.spyOn(prisma.job, 'create').mockImplementation(async (args: any) => ({
      ...args.data,
      id: 'child-job-2',
      result: null,
      errorDetails: null,
      attemptCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const child = await jobService.createImmediateJob('user-dag-1', 'queue-dag-1', {
      name: 'child-step-3',
      parentJobId: 'parent-job-1',
      payload: { step: 3 },
    });

    expect(child.status).toBe('QUEUED');
  });
});
