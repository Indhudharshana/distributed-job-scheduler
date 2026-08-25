import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { prisma } from '@scheduler/database';
import jwt from 'jsonwebtoken';

describe('Observability, Execution History, Logs & Metrics APIs', () => {
  const app = createApp();
  const jwtSecret = process.env.JWT_SECRET || 'test-secret-must-be-at-least-32-characters-long-key';

  const userToken = jwt.sign(
    {
      userId: 'user-obs-uuid',
      email: 'sre@acme.dev',
      role: 'ADMIN',
      fullName: 'Site Reliability Engineer',
      organizationId: 'org-obs-uuid',
    },
    jwtSecret,
  );

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. GET /api/jobs/:id/executions', () => {
    it('should return chronological execution attempts with duration and worker details', async () => {
      const mockJob = {
        id: 'job-obs-1',
        project: { organizationId: 'org-obs-uuid' },
        queue: { name: 'analytics' },
      };

      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(mockJob as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-obs-uuid',
        userId: 'user-obs-uuid',
      } as any);

      vi.spyOn(prisma.jobExecution, 'findMany').mockResolvedValue([
        {
          id: 'exec-1',
          jobId: 'job-obs-1',
          workerId: 'worker-node-1',
          attemptNumber: 1,
          status: 'COMPLETED',
          startedAt: new Date(Date.now() - 5000),
          completedAt: new Date(),
          durationMs: 420,
          errorDetails: null,
          memoryUsageBytes: BigInt(45000000),
          createdAt: new Date(),
        },
      ] as any);

      const response = await request(app)
        .get('/api/jobs/job-obs-1/executions')
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(1);
      expect(response.body.data[0].workerId).toBe('worker-node-1');
      expect(response.body.data[0].durationMs).toBe(420);
      expect(response.body.data[0].attemptNumber).toBe(1);
    });
  });

  describe('2. GET /api/jobs/:id/logs', () => {
    it('should return execution logs with level filtering support', async () => {
      const mockJob = {
        id: 'job-obs-1',
        project: { organizationId: 'org-obs-uuid' },
        queue: { name: 'analytics' },
      };

      vi.spyOn(prisma.job, 'findUnique').mockResolvedValue(mockJob as any);
      vi.spyOn(prisma.organizationMember, 'findUnique').mockResolvedValue({
        id: 'mem-1',
        organizationId: 'org-obs-uuid',
        userId: 'user-obs-uuid',
      } as any);

      vi.spyOn(prisma.jobLog, 'findMany').mockResolvedValue([
        {
          id: 1,
          jobId: 'job-obs-1',
          jobExecutionId: 'exec-1',
          workerId: 'worker-node-1',
          level: 'INFO',
          message: 'Job started execution',
          metadata: { attempt: 1 },
          timestamp: new Date(),
        },
        {
          id: 2,
          jobId: 'job-obs-1',
          jobExecutionId: 'exec-1',
          workerId: 'worker-node-1',
          level: 'WARN',
          message: 'Retrying external request',
          metadata: { retryCount: 1 },
          timestamp: new Date(),
        },
      ] as any);

      const response = await request(app)
        .get('/api/jobs/job-obs-1/logs?level=WARN')
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.data[0].message).toBe('Job started execution');
    });
  });

  describe('3. GET /api/metrics/overview', () => {
    it('should return aggregated cluster telemetry, queue depth, throughput, and error classifications', async () => {
      vi.spyOn(prisma.organizationMember, 'findMany').mockResolvedValue([
        { organizationId: 'org-obs-uuid' } as any,
      ]);

      vi.spyOn(prisma.job, 'count')
        .mockResolvedValueOnce(100) // totalJobs
        .mockResolvedValueOnce(85)  // completedJobs
        .mockResolvedValueOnce(5)   // failedJobs
        .mockResolvedValueOnce(2)   // deadLetterJobs
        .mockResolvedValueOnce(3)   // queuedJobs
        .mockResolvedValueOnce(2)   // runningJobs
        .mockResolvedValueOnce(3)   // scheduledJobs
        .mockResolvedValueOnce(30)  // recentCompletedJobs (past hour)
        .mockResolvedValueOnce(12); // retriedJobsCount

      vi.spyOn(prisma.jobExecution, 'aggregate').mockResolvedValue({
        _avg: { durationMs: 250 },
      } as any);

      vi.spyOn(prisma.worker, 'count')
        .mockResolvedValueOnce(4) // activeWorkers
        .mockResolvedValueOnce(1); // staleWorkers

      vi.spyOn(prisma.jobExecution, 'findMany').mockResolvedValue([
        { status: 'TIMED_OUT', errorDetails: { message: 'Timeout' } },
        { status: 'FAILED', errorDetails: { message: 'Invalid payload schema validation error' } },
        { status: 'FAILED', errorDetails: { message: 'ECONNREFUSED database connection failed' } },
      ] as any);

      const response = await request(app)
        .get('/api/metrics/overview')
        .set('Authorization', `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.totalJobs).toBe(100);
      expect(response.body.data.completedJobs).toBe(85);
      expect(response.body.data.queueDepth).toBe(5); // 3 queued + 2 running
      expect(response.body.data.averageExecutionDurationMs).toBe(250);
      expect(response.body.data.activeWorkers).toBe(4);
      expect(response.body.data.staleWorkers).toBe(1);
      expect(response.body.data.successRatePercent).toBe(92.39); // 85 / (85+5+2) = 92.39%
      expect(response.body.data.errorClassifications.TIMEOUT).toBe(1);
      expect(response.body.data.errorClassifications.VALIDATION_ERROR).toBe(1);
      expect(response.body.data.errorClassifications.INFRASTRUCTURE_ERROR).toBe(1);
    });
  });
});
