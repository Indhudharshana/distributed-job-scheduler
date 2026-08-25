import { PrismaClient, Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from './client.js';
import { JobDTO, createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'job-claim-service' });

export interface ClaimOptions {
  queueId?: string;
  queueIds?: string[];
}

export class JobClaimService {
  private prisma: PrismaClient;

  constructor(prismaClient: PrismaClient = defaultPrisma) {
    this.prisma = prismaClient;
  }

  /**
   * Atomically claims the highest priority eligible job using PostgreSQL SELECT ... FOR UPDATE SKIP LOCKED
   */
  public async claimNextJob(workerId: string, options: ClaimOptions = {}): Promise<JobDTO | null> {
    const queueId = options.queueId || null;
    const queueIds = options.queueIds && options.queueIds.length > 0 ? options.queueIds : null;

    let queueFilterSql: Prisma.Sql;
    if (queueId) {
      queueFilterSql = Prisma.sql`AND q.id = ${queueId}`;
    } else if (queueIds && queueIds.length > 0) {
      queueFilterSql = Prisma.sql`AND q.id IN (${Prisma.join(queueIds)})`;
    } else {
      queueFilterSql = Prisma.empty;
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const candidateJobs = await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT j.id
          FROM "Job" j
          JOIN "Queue" q ON j."queueId" = q.id
          WHERE q."isPaused" = false
            ${queueFilterSql}
            AND (
              j."status" = 'QUEUED'
              OR (j."status" IN ('SCHEDULED', 'RETRY_WAITING') AND j."nextRunAt" <= NOW())
            )
            AND j."nextRunAt" <= NOW()
          ORDER BY j."priority" DESC, j."nextRunAt" ASC, j."createdAt" ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        `);

        if (!candidateJobs || candidateJobs.length === 0) {
          return null;
        }

        const targetId = candidateJobs[0].id;
        const claimedJob = await tx.job.update({
          where: { id: targetId },
          data: {
            status: 'CLAIMED',
            claimedByWorkerId: workerId,
            claimedAt: new Date(),
            version: { increment: 1 },
          },
        });

        logger.debug(
          { jobId: claimedJob.id, queueId: claimedJob.queueId, workerId, priority: claimedJob.priority },
          'Job successfully claimed with row lock',
        );

        return this.mapToJobDTO(claimedJob);
      });
    } catch (err) {
      logger.error({ error: err, workerId }, 'Error claiming next job');
      return null;
    }
  }

  /**
   * Atomically claims a batch of up to `batchSize` eligible jobs
   */
  public async claimBatch(
    workerId: string,
    batchSize = 5,
    options: ClaimOptions = {},
  ): Promise<JobDTO[]> {
    const queueId = options.queueId || null;
    const queueIds = options.queueIds && options.queueIds.length > 0 ? options.queueIds : null;
    const limit = Math.max(1, Math.min(50, batchSize));

    let queueFilterSql: Prisma.Sql;
    if (queueId) {
      queueFilterSql = Prisma.sql`AND q.id = ${queueId}`;
    } else if (queueIds && queueIds.length > 0) {
      queueFilterSql = Prisma.sql`AND q.id IN (${Prisma.join(queueIds)})`;
    } else {
      queueFilterSql = Prisma.empty;
    }

    const query = Prisma.sql`
      WITH active_queue_counts AS (
        SELECT "queueId", COUNT(*)::int AS active_count
        FROM "Job"
        WHERE "status" IN ('CLAIMED', 'RUNNING')
        GROUP BY "queueId"
      ),
      eligible_queues AS (
        SELECT q.id, (q."concurrencyLimit" - COALESCE(aqc.active_count, 0)) AS available_slots
        FROM "Queue" q
        LEFT JOIN active_queue_counts aqc ON q.id = aqc."queueId"
        WHERE q."isPaused" = false
          ${queueFilterSql}
          AND COALESCE(aqc.active_count, 0) < q."concurrencyLimit"
      ),
      selected_jobs AS (
        SELECT j.id
        FROM "Job" j
        JOIN eligible_queues eq ON j."queueId" = eq.id
        WHERE (
            j."status" = 'QUEUED'
            OR (j."status" IN ('SCHEDULED', 'RETRY_WAITING') AND j."nextRunAt" <= NOW())
          )
          AND j."nextRunAt" <= NOW()
        ORDER BY j."priority" DESC, j."nextRunAt" ASC, j."createdAt" ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "Job"
      SET
        "status" = 'CLAIMED',
        "claimedByWorkerId" = ${workerId},
        "claimedAt" = NOW(),
        "updatedAt" = NOW(),
        "version" = "Job"."version" + 1
      WHERE "Job".id IN (SELECT id FROM selected_jobs)
      RETURNING *;
    `;

    const results = await this.prisma.$queryRaw<any[]>(query);
    if (!results || results.length === 0) {
      return [];
    }

    return results.map((j) => this.mapToJobDTO(j));
  }

  /**
   * Release a claimed job back to QUEUED if worker fails or disconnects before running
   */
  public async releaseClaim(jobId: string, workerId: string): Promise<boolean> {
    const updated = await this.prisma.job.updateMany({
      where: {
        id: jobId,
        claimedByWorkerId: workerId,
        status: 'CLAIMED',
      },
      data: {
        status: 'QUEUED',
        claimedByWorkerId: null,
        claimedAt: null,
        updatedAt: new Date(),
      },
    });

    return updated.count > 0;
  }

  private mapToJobDTO(job: any): JobDTO {
    return {
      id: job.id,
      projectId: job.projectId,
      queueId: job.queueId,
      name: job.name,
      handlerType: job.handlerType,
      status: job.status,
      priority: job.priority,
      payload: typeof job.payload === 'string' ? JSON.parse(job.payload) : (job.payload || {}),
      result: typeof job.result === 'string' ? JSON.parse(job.result) : job.result,
      errorDetails: job.errorDetails,
      idempotencyKey: job.idempotencyKey,
      nextRunAt: new Date(job.nextRunAt),
      claimedAt: job.claimedAt ? new Date(job.claimedAt) : null,
      startedAt: job.startedAt ? new Date(job.startedAt) : null,
      completedAt: job.completedAt ? new Date(job.completedAt) : null,
      attemptCount: job.attemptCount,
      maxAttempts: job.maxAttempts,
      timeoutMs: job.timeoutMs,
      retryPolicyId: job.retryPolicyId,
      claimedByWorkerId: job.claimedByWorkerId,
      batchId: job.batchId,
      scheduledJobId: job.scheduledJobId,
      parentJobId: job.parentJobId,
      version: job.version,
      createdAt: new Date(job.createdAt),
      updatedAt: new Date(job.updatedAt),
    };
  }
}

export const jobClaimService = new JobClaimService();
