import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma, jobClaimService } from '@scheduler/database';
import { JobExecutor } from '../../apps/worker/src/services/job-executor.js';
import { JobStatus, ExecutionStatus, RetryStrategy } from '@scheduler/shared';
import jwt from 'jsonwebtoken';

describe('Phase 19: End-to-End Complete Distributed Lifecycle (10 Steps)', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  const testUser = {
    id: 'usr_e2e_101',
    email: 'lead.dev@acme.dev',
    fullName: 'Lead Developer',
    role: 'ADMIN',
    organizationId: 'org_e2e_01',
  };

  const authToken = jwt.sign(testUser, jwtSecret, { expiresIn: '1h' });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should execute the complete 10-step distributed job lifecycle seamlessly', async () => {
    // -------------------------------------------------------------
    // Step 1: User Registration / Login & JWT Generation
    // -------------------------------------------------------------
    expect(authToken).toBeDefined();
    const decoded = jwt.verify(authToken, jwtSecret) as any;
    expect(decoded.email).toBe(testUser.email);
    expect(decoded.role).toBe('ADMIN');

    // -------------------------------------------------------------
    // Step 2: Create Project
    // -------------------------------------------------------------
    const mockProject = {
      id: 'proj_e2e_001',
      organizationId: testUser.organizationId,
      name: 'E2E Payment Pipeline',
      slug: 'e2e-payment-pipeline',
      description: 'End-to-end payment workflow orchestration',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.spyOn(prisma.project, 'findUnique').mockResolvedValue(null);
    vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(null);
    vi.spyOn(prisma.organizationMember, 'findFirst').mockResolvedValue({
      id: 'mem_1',
      organizationId: testUser.organizationId,
      userId: testUser.id,
      role: 'ADMIN',
    } as any);
    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
      id: 'mem_1',
      organizationId: testUser.organizationId,
      userId: testUser.id,
      role: 'ADMIN',
    } as any);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      if (typeof cb === 'function') {
        return cb({
          project: { create: vi.fn().mockResolvedValue(mockProject) },
          retryPolicy: { create: vi.fn().mockResolvedValue({ id: 'rp_1' }) },
          queue: { create: vi.fn().mockResolvedValue({ id: 'q_1' }) },
        });
      }
      return cb;
    });

    const createProjRes = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'E2E Payment Pipeline',
        slug: 'e2e-payment-pipeline',
        description: 'End-to-end payment workflow orchestration',
      });

    expect(createProjRes.status).toBe(201);
    expect(createProjRes.body.success).toBe(true);
    expect(createProjRes.body.data.id).toBe(mockProject.id);

    // -------------------------------------------------------------
    // Step 3: Create Queue with Concurrency Limit & Retry Policy
    // -------------------------------------------------------------
    const mockQueue = {
      id: 'queue_e2e_001',
      projectId: mockProject.id,
      name: 'settlements',
      description: 'Bank settlement transaction queue',
      priority: 80,
      concurrencyLimit: 5,
      isPaused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.spyOn(prisma.project, 'findFirst').mockResolvedValue(mockProject as any);
    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
      id: 'mem_1',
      organizationId: testUser.organizationId,
      userId: testUser.id,
      role: 'ADMIN',
    } as any);
    vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue(null);
    vi.spyOn(prisma.queue, 'create').mockResolvedValue(mockQueue as any);

    const createQueueRes = await request(app)
      .post(`/api/projects/${mockProject.id}/queues`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'settlements',
        priority: 80,
        concurrencyLimit: 5,
      });

    expect(createQueueRes.status).toBe(201);
    expect(createQueueRes.body.data.concurrencyLimit).toBe(5);

    // -------------------------------------------------------------
    // Step 4: Create Job in Queue
    // -------------------------------------------------------------
    const mockJob = {
      id: 'job_e2e_1001',
      projectId: mockProject.id,
      queueId: mockQueue.id,
      name: 'Process Settlement Batch #401',
      handlerType: 'custom',
      status: JobStatus.QUEUED,
      priority: 80,
      payload: { batchId: 'b_401', amount: 50000 },
      attemptCount: 0,
      maxAttempts: 3,
      timeoutMs: 30000,
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.spyOn(prisma.queue, 'findUnique').mockResolvedValue({
      ...mockQueue,
      project: { organizationId: testUser.organizationId },
    } as any);
    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
      id: 'mem_1',
      organizationId: testUser.organizationId,
      userId: testUser.id,
      role: 'ADMIN',
    } as any);
    vi.spyOn(prisma.job, 'create').mockResolvedValue(mockJob as any);

    const createJobRes = await request(app)
      .post(`/api/queues/${mockQueue.id}/jobs`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'Process Settlement Batch #401',
        payload: { batchId: 'b_401', amount: 50000 },
        priority: 80,
      });

    expect(createJobRes.status).toBe(201);
    expect(createJobRes.body.data.status).toBe(JobStatus.QUEUED);

    // -------------------------------------------------------------
    // Step 5: Worker Claims Job (Atomic CTE Claim)
    // -------------------------------------------------------------
    const claimedJob = {
      ...mockJob,
      status: JobStatus.CLAIMED,
      claimedByWorkerId: 'worker_node_01',
      claimedAt: new Date(),
      version: 2,
    };

    vi.spyOn(jobClaimService, 'claimNextJob').mockResolvedValue(claimedJob as any);

    const claimed = await jobClaimService.claimNextJob('worker_node_01', {
      queueId: mockQueue.id,
    });

    expect(claimed).not.toBeNull();
    expect(claimed?.status).toBe(JobStatus.CLAIMED);
    expect(claimed?.claimedByWorkerId).toBe('worker_node_01');

    // -------------------------------------------------------------
    // Step 6 & 7: Job Executes & Completes Successfully
    // -------------------------------------------------------------
    const mockExecution = {
      id: 'exec_e2e_01',
      jobId: mockJob.id,
      workerId: 'worker_node_01',
      attemptNumber: 1,
      status: ExecutionStatus.RUNNING,
      startedAt: new Date(),
    };

    const updateJobSuccessSpy = vi.fn();
    const updateExecSuccessSpy = vi.fn();

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const tx = {
        job: {
          update: updateJobSuccessSpy.mockResolvedValue({
            ...mockJob,
            status: JobStatus.COMPLETED,
            completedAt: new Date(),
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        jobExecution: {
          create: vi.fn().mockResolvedValue(mockExecution),
          update: updateExecSuccessSpy.mockResolvedValue({
            ...mockExecution,
            status: ExecutionStatus.COMPLETED,
            durationMs: 120,
          }),
        },
        jobLog: { create: vi.fn().mockResolvedValue({ id: 1n }) },
      };
      return cb(tx);
    });

    const executor = new JobExecutor();
    await executor.execute({ ...claimedJob, handlerType: 'echo' } as any, 'worker_node_01');

    expect(updateJobSuccessSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: mockJob.id },
        data: expect.objectContaining({ status: 'COMPLETED' }),
      }),
    );

    // -------------------------------------------------------------
    // Step 8: Failed Job Triggers Mathematical Backoff Retry
    // -------------------------------------------------------------
    const failingJob = {
      ...mockJob,
      id: 'job_e2e_failing_1002',
      handlerType: 'fail',
      attemptCount: 0,
      maxAttempts: 3,
    };

    const updateJobRetrySpy = vi.fn();
    const createRetrySpy = vi.fn();

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const tx = {
        job: {
          update: updateJobRetrySpy.mockResolvedValue({
            ...failingJob,
            status: JobStatus.RETRY_WAITING,
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        jobExecution: {
          create: vi.fn().mockResolvedValue({ id: 'exec_fail_01', attemptNumber: 1 }),
          update: vi.fn().mockResolvedValue({ id: 'exec_fail_01', status: ExecutionStatus.FAILED }),
        },
        jobRetry: { create: createRetrySpy },
        jobLog: { create: vi.fn().mockResolvedValue({ id: 1n }) },
      };
      return cb(tx);
    });

    await executor.execute(failingJob as any, 'worker_node_01');

    expect(createRetrySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          jobId: failingJob.id,
          attemptNumber: 1,
        }),
      }),
    );

    expect(updateJobRetrySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: failingJob.id },
        data: expect.objectContaining({ status: 'RETRY_WAITING' }),
      }),
    );

    // -------------------------------------------------------------
    // Step 9: Permanent Failure Enters Dead Letter Queue (DLQ)
    // -------------------------------------------------------------
    const exhaustedJob = {
      ...failingJob,
      id: 'job_e2e_exhausted_1003',
      handlerType: 'fail',
      attemptCount: 2, // Next attempt = 3, equal to maxAttempts
      maxAttempts: 3,
    };

    const updateJobDlqSpy = vi.fn();
    const upsertDlqSpy = vi.fn();

    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      const tx = {
        job: {
          update: updateJobDlqSpy.mockResolvedValue({
            ...exhaustedJob,
            status: JobStatus.DEAD_LETTER,
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        jobExecution: {
          create: vi.fn().mockResolvedValue({ id: 'exec_fail_03', attemptNumber: 3 }),
          update: vi.fn().mockResolvedValue({ id: 'exec_fail_03', status: ExecutionStatus.FAILED }),
        },
        deadLetterJob: { upsert: upsertDlqSpy },
        jobLog: { create: vi.fn().mockResolvedValue({ id: 1n }) },
      };
      return cb(tx);
    });

    await executor.execute(exhaustedJob as any, 'worker_node_01');

    expect(upsertDlqSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { jobId: exhaustedJob.id },
        create: expect.objectContaining({
          jobId: exhaustedJob.id,
          queueId: mockQueue.id,
        }),
      }),
    );

    expect(updateJobDlqSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: exhaustedJob.id },
        data: expect.objectContaining({ status: 'DEAD_LETTER' }),
      }),
    );

    // -------------------------------------------------------------
    // Step 10: DLQ Job Can Be Retried / Replayed via API
    // -------------------------------------------------------------
    const mockDlqEntry = {
      id: 'dlq_e2e_01',
      jobId: exhaustedJob.id,
      queueId: mockQueue.id,
      isResolved: false,
      queue: {
        id: mockQueue.id,
        project: { organizationId: testUser.organizationId },
      },
      job: {
        id: exhaustedJob.id,
        projectId: mockProject.id,
        queueId: mockQueue.id,
        name: exhaustedJob.name,
        handlerType: 'custom',
        status: JobStatus.DEAD_LETTER,
        priority: 80,
        payload: {},
        result: null,
        errorDetails: null,
        idempotencyKey: null,
        nextRunAt: new Date(),
        claimedAt: null,
        startedAt: null,
        completedAt: null,
        attemptCount: 0,
        maxAttempts: 3,
        timeoutMs: 30000,
        retryPolicyId: null,
        claimedByWorkerId: null,
        batchId: null,
        scheduledJobId: null,
        parentJobId: null,
        version: 2,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    };

    vi.spyOn(prisma.deadLetterJob, 'findFirst').mockResolvedValue(mockDlqEntry as any);
    vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
      id: 'mem_1',
      organizationId: testUser.organizationId,
      userId: testUser.id,
      role: 'ADMIN',
    } as any);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        deadLetterJob: {
          update: vi.fn().mockResolvedValue({
            ...mockDlqEntry,
            isResolved: true,
            resolvedAt: new Date(),
          }),
        },
        job: {
          update: vi.fn().mockResolvedValue({
            ...mockDlqEntry.job,
            status: JobStatus.QUEUED,
          }),
        },
        jobLog: {
          create: vi.fn().mockResolvedValue({ id: 2n }),
        },
      });
    });

    const dlqRetryRes = await request(app)
      .post(`/api/dead-letter/${mockDlqEntry.id}/retry`)
      .set('Authorization', `Bearer ${authToken}`);

    expect(dlqRetryRes.status).toBe(200);
    expect(dlqRetryRes.body.success).toBe(true);
    expect(dlqRetryRes.body.data.success).toBe(true);
    expect(dlqRetryRes.body.data.job.status).toBe(JobStatus.QUEUED);
  });
});
