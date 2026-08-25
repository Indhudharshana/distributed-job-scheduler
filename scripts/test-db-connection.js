import { prisma } from '../packages/database/dist/index.js';

async function test() {
  console.log('Testing Prisma query against localhost:5432...');
  try {
    const user = await prisma.user.findUnique({
      where: { email: 'admin@acme.dev' },
    });
    console.log('✅ Found user:', user);

    console.log('Testing organizationMember.findMany...');
    const members = await prisma.organizationMember.findMany({
      where: { userId: user.id },
      select: { organizationId: true },
    });
    console.log('✅ Found members:', members);

    console.log('Testing full metrics queries from metrics.service.ts...');
    const userOrgIds = members.map((m) => m.organizationId);
    const projectFilter = {
      project: {
        organizationId: { in: userOrgIds },
      },
    };

    const oneHourAgo = new Date(Date.now() - 3600000);
    const staleThreshold = new Date(Date.now() - 30000);

    const [
      totalJobs,
      completedJobs,
      failedJobs,
      deadLetterJobs,
      queuedJobs,
      runningJobs,
      scheduledJobs,
      recentCompletedJobs,
      durationAggregate,
      activeWorkers,
      staleWorkers,
      retriedJobsCount,
      failedExecutions,
    ] = await Promise.all([
      prisma.job.count({ where: projectFilter }),
      prisma.job.count({ where: { ...projectFilter, status: 'COMPLETED' } }),
      prisma.job.count({ where: { ...projectFilter, status: 'FAILED' } }),
      prisma.job.count({ where: { ...projectFilter, status: 'DEAD_LETTER' } }),
      prisma.job.count({ where: { ...projectFilter, status: 'QUEUED' } }),
      prisma.job.count({ where: { ...projectFilter, status: { in: ['CLAIMED', 'RUNNING'] } } }),
      prisma.job.count({ where: { ...projectFilter, status: 'SCHEDULED' } }),
      prisma.job.count({
        where: {
          ...projectFilter,
          status: 'COMPLETED',
          completedAt: { gte: oneHourAgo },
        },
      }),
      prisma.jobExecution.aggregate({
        where: {
          job: projectFilter,
          status: 'COMPLETED',
          durationMs: { not: null },
        },
        _avg: { durationMs: true },
      }),
      prisma.worker.count({
        where: {
          status: 'ACTIVE',
          lastHeartbeatAt: { gte: staleThreshold },
        },
      }),
      prisma.worker.count({
        where: {
          status: 'ACTIVE',
          lastHeartbeatAt: { lt: staleThreshold },
        },
      }),
      prisma.job.count({
        where: {
          ...projectFilter,
          attemptCount: { gt: 0 },
        },
      }),
      prisma.jobExecution.findMany({
        where: {
          job: projectFilter,
          status: { in: ['FAILED', 'TIMED_OUT'] },
        },
        take: 200,
        select: { status: true, errorDetails: true },
      }),
    ]);

    console.log('✅ ALL METRICS AGGREGATIONS SUCCEEDED:', {
      totalJobs,
      completedJobs,
      failedJobs,
      deadLetterJobs,
      queuedJobs,
      runningJobs,
      scheduledJobs,
      recentCompletedJobs,
      activeWorkers,
      staleWorkers,
      retriedJobsCount,
      failedExecutionsCount: failedExecutions.length,
    });
  } catch (err) {
    console.error('❌ Prisma query error:', err);
  } finally {
    await prisma.$disconnect();
  }
}

test();

