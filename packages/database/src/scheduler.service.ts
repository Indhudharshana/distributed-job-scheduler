import { PrismaClient, Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from './client.js';
import {
  createLogger,
  getNextCronExecution,
  isValidCronExpression,
} from '@scheduler/shared';

const logger = createLogger({ name: 'scheduler-service' });

export class SchedulerService {
  private prisma: PrismaClient;
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;

  constructor(prismaClient: PrismaClient = defaultPrisma) {
    this.prisma = prismaClient;
  }

  /**
   * Promote due delayed / timestamp-scheduled jobs from SCHEDULED to QUEUED status
   * Uses PostgreSQL row locks (FOR UPDATE SKIP LOCKED) to prevent duplicate promotions across clusters
   */
  public async promoteDueScheduledJobs(batchSize = 100): Promise<number> {
    const limit = Math.max(1, Math.min(500, batchSize));

    try {
      return await this.prisma.$transaction(async (tx) => {
        const dueJobs = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT id
          FROM "Job"
          WHERE "status" = 'SCHEDULED'
            AND "nextRunAt" <= NOW()
          ORDER BY "nextRunAt" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        `);

        if (!dueJobs || dueJobs.length === 0) {
          return 0;
        }

        const ids = dueJobs.map((j) => j.id);
        const updateRes = await tx.job.updateMany({
          where: { id: { in: ids } },
          data: {
            status: 'QUEUED',
            updatedAt: new Date(),
            version: { increment: 1 },
          },
        });

        const count = updateRes.count;
        if (count > 0) {
          logger.info({ count }, `Promoted ${count} scheduled jobs to QUEUED status`);
        }

        return count;
      });
    } catch (error) {
      logger.error({ error }, 'Error promoting due scheduled jobs');
      return 0;
    }
  }

  /**
   * Find due recurring schedules, create a concrete QUEUED job instance with idempotency key,
   * and advance nextRunAt to the next cron interval
   */
  public async triggerDueRecurringSchedules(batchSize = 50): Promise<number> {
    const limit = Math.max(1, Math.min(200, batchSize));
    let triggeredCount = 0;

    try {
      // 1. Lock due recurring schedules
      const dueSchedules = await this.prisma.$queryRaw<any[]>(Prisma.sql`
        SELECT s.id, s."queueId", s."name", s."cronExpression", s."timezone",
               s."handlerType", s."payload", s."lastRunAt", s."nextRunAt", q."projectId"
        FROM "ScheduledJob" s
        JOIN "Queue" q ON s."queueId" = q.id
        WHERE s."isEnabled" = true
          AND s."nextRunAt" <= NOW()
        ORDER BY s."nextRunAt" ASC
        LIMIT ${limit}
      `);

      if (!dueSchedules || dueSchedules.length === 0) {
        return 0;
      }

      for (const schedule of dueSchedules) {
        try {
          await this.prisma.$transaction(async (tx) => {
            // Validate cron expression
            if (!isValidCronExpression(schedule.cronExpression)) {
              logger.warn({ scheduleId: schedule.id, cron: schedule.cronExpression }, 'Invalid cron format; disabling schedule');
              await tx.scheduledJob.update({
                where: { id: schedule.id },
                data: { isEnabled: false },
              });
              return;
            }

            // Calculate next subsequent execution
            const nextExecution = getNextCronExecution(schedule.cronExpression, schedule.timezone);

            // Construct deterministic idempotency key for this specific cron run
            const scheduledTimestampStr = new Date(schedule.nextRunAt).toISOString();
            const idempotencyKey = `cron_${schedule.id}_${scheduledTimestampStr}`;

            // Check if job already exists (idempotency safety)
            const existingJob = await tx.job.findFirst({
              where: {
                projectId: schedule.projectId,
                queueId: schedule.queueId,
                idempotencyKey,
              },
            });

            if (!existingJob) {
              // Ingest new child job
              await tx.job.create({
                data: {
                  projectId: schedule.projectId,
                  queueId: schedule.queueId,
                  scheduledJobId: schedule.id,
                  name: `${schedule.name} (${scheduledTimestampStr})`,
                  handlerType: schedule.handlerType,
                  payload: typeof schedule.payload === 'string' ? JSON.parse(schedule.payload) : (schedule.payload || {}),
                  status: 'QUEUED',
                  priority: 50,
                  idempotencyKey,
                  nextRunAt: new Date(),
                },
              });
              triggeredCount++;
            }

            // Advance schedule to next interval
            await tx.scheduledJob.update({
              where: { id: schedule.id },
              data: {
                lastRunAt: new Date(),
                nextRunAt: nextExecution,
                totalRuns: { increment: 1 },
              },
            });

            logger.info(
              { scheduleId: schedule.id, name: schedule.name, nextExecution: nextExecution.toISOString() },
              'Recurring cron job triggered and schedule advanced',
            );
          });
        } catch (scheduleErr) {
          logger.error({ scheduleId: schedule.id, error: scheduleErr }, 'Failed to trigger recurring schedule instance');
        }
      }

      return triggeredCount;
    } catch (error) {
      logger.error({ error }, 'Error processing due recurring schedules');
      return 0;
    }
  }

  /**
   * Execute a single scheduler evaluation pass (delayed + recurring)
   */
  public async tick(): Promise<{ promotedJobs: number; triggeredRecurring: number }> {
    if (this.isTicking) {
      return { promotedJobs: 0, triggeredRecurring: 0 };
    }

    this.isTicking = true;
    try {
      const promotedJobs = await this.promoteDueScheduledJobs();
      const triggeredRecurring = await this.triggerDueRecurringSchedules();
      return { promotedJobs, triggeredRecurring };
    } finally {
      this.isTicking = false;
    }
  }

  /**
   * Start recurring polling loop
   */
  public start(intervalMs = 1000): void {
    if (this.timer) return;

    this.timer = setInterval(async () => {
      await this.tick();
    }, intervalMs);

    // Initial immediate tick
    void this.tick();
    logger.debug({ intervalMs }, 'Scheduler service background timer started');
  }

  /**
   * Stop background scheduler loop
   */
  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.debug('Scheduler service stopped');
    }
  }

  /**
   * Return observability metrics for scheduled backlog and recurring definitions
   */
  public async getObservabilityMetrics(): Promise<{
    dueScheduledCount: number;
    activeRecurringCount: number;
  }> {
    const [dueScheduledCount, activeRecurringCount] = await Promise.all([
      this.prisma.job.count({
        where: {
          status: 'SCHEDULED',
          nextRunAt: { lte: new Date() },
        },
      }),
      this.prisma.scheduledJob.count({
        where: { isEnabled: true },
      }),
    ]);

    return { dueScheduledCount, activeRecurringCount };
  }
}

export const schedulerService = new SchedulerService();
