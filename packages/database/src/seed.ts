import { prisma } from './client.js';
import bcrypt from 'bcrypt';
import { createLogger } from '@scheduler/shared';

const logger = createLogger({ name: 'db-seed' });

export async function seed(): Promise<void> {
  logger.info('🌱 Starting comprehensive database seeding...');

  // 1. Create / Upsert Users (2 Users)
  const passwordHash = await bcrypt.hash('password123', 10);

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@acme.dev' },
    update: {},
    create: {
      email: 'admin@acme.dev',
      passwordHash,
      fullName: 'Sarah Chen (Lead Platform Architect)',
      role: 'ADMIN',
    },
  });

  const devUser = await prisma.user.upsert({
    where: { email: 'developer@acme.dev' },
    update: {},
    create: {
      email: 'developer@acme.dev',
      passwordHash,
      fullName: 'Alex Miller (Senior Software Engineer)',
      role: 'DEVELOPER',
    },
  });

  logger.info({ adminId: adminUser.id, devId: devUser.id }, 'Users created/verified');

  // 2. Create / Upsert Organization (1 Organization)
  const org = await prisma.organization.upsert({
    where: { slug: 'acme-engineering-corp' },
    update: {},
    create: {
      name: 'Acme Engineering Corp',
      slug: 'acme-engineering-corp',
      members: {
        create: [
          { userId: adminUser.id, role: 'ADMIN' },
          { userId: devUser.id, role: 'DEVELOPER' },
        ],
      },
    },
  });

  logger.info({ orgId: org.id }, 'Organization created/verified');

  // 3. Create / Upsert Projects (2 Projects)
  const infraProject = await prisma.project.upsert({
    where: {
      organizationId_slug: {
        organizationId: org.id,
        slug: 'infra-core-engine',
      },
    },
    update: {},
    create: {
      organizationId: org.id,
      name: 'Infrastructure & Core Engine',
      slug: 'infra-core-engine',
      description: 'Mission-critical distributed orchestration engine',
      apiKeyHash: 'ak_live_infra_core_9876543210abcdef',
    },
  });

  const analyticsProject = await prisma.project.upsert({
    where: {
      organizationId_slug: {
        organizationId: org.id,
        slug: 'customer-analytics',
      },
    },
    update: {},
    create: {
      organizationId: org.id,
      name: 'Customer Analytics Platform',
      slug: 'customer-analytics',
      description: 'Real-time event processing and cohort telemetry',
      apiKeyHash: 'ak_live_analytics_1234567890abcdef',
    },
  });

  logger.info({ infraProjectId: infraProject.id, analyticsProjectId: analyticsProject.id }, 'Projects created/verified');

  // 4. Create Standard Retry Policies (3 Policies)
  const expPolicy = await prisma.retryPolicy.create({
    data: {
      projectId: infraProject.id,
      name: 'exponential-standard',
      strategy: 'EXPONENTIAL',
      maxAttempts: 4,
      initialDelayMs: 1000,
      maxDelayMs: 60000,
      backoffFactor: 2.0,
      enableJitter: true,
    },
  });

  const linearPolicy = await prisma.retryPolicy.create({
    data: {
      projectId: infraProject.id,
      name: 'linear-fast',
      strategy: 'LINEAR',
      maxAttempts: 3,
      initialDelayMs: 500,
      maxDelayMs: 10000,
      enableJitter: false,
    },
  });

  const fixedPolicy = await prisma.retryPolicy.create({
    data: {
      projectId: analyticsProject.id,
      name: 'fixed-retry',
      strategy: 'FIXED',
      maxAttempts: 3,
      initialDelayMs: 2000,
      maxDelayMs: 2000,
      enableJitter: false,
    },
  });

  // 5. Create Several Queues across Projects (4 Queues)
  const criticalQueue = await prisma.queue.upsert({
    where: {
      projectId_name: {
        projectId: infraProject.id,
        name: 'critical-tasks',
      },
    },
    update: {},
    create: {
      projectId: infraProject.id,
      name: 'critical-tasks',
      description: 'High-priority transactional tasks and payment syncs',
      priority: 90,
      concurrencyLimit: 15,
      retryPolicyId: expPolicy.id,
    },
  });

  const notifQueue = await prisma.queue.upsert({
    where: {
      projectId_name: {
        projectId: infraProject.id,
        name: 'notifications',
      },
    },
    update: {},
    create: {
      projectId: infraProject.id,
      name: 'notifications',
      description: 'Customer notification dispatches (Email/SMS/Webhook)',
      priority: 50,
      concurrencyLimit: 25,
      retryPolicyId: linearPolicy.id,
    },
  });

  const batchQueue = await prisma.queue.upsert({
    where: {
      projectId_name: {
        projectId: infraProject.id,
        name: 'batch-processing',
      },
    },
    update: {},
    create: {
      projectId: infraProject.id,
      name: 'batch-processing',
      description: 'Bulk data migrations and file imports',
      priority: 30,
      concurrencyLimit: 10,
      retryPolicyId: expPolicy.id,
    },
  });

  const analyticsQueue = await prisma.queue.upsert({
    where: {
      projectId_name: {
        projectId: analyticsProject.id,
        name: 'analytics-events',
      },
    },
    update: {},
    create: {
      projectId: analyticsProject.id,
      name: 'analytics-events',
      description: 'Telemetry aggregation and report generation',
      priority: 20,
      concurrencyLimit: 5,
      retryPolicyId: fixedPolicy.id,
    },
  });

  // 6. Create Sample Worker Node & Heartbeats
  const sampleWorker = await prisma.worker.upsert({
    where: { id: 'worker-alpha-01' },
    update: {
      status: 'ACTIVE',
      lastHeartbeatAt: new Date(),
    },
    create: {
      id: 'worker-alpha-01',
      hostname: 'node-us-east-prod-1.scheduler.internal',
      ipAddress: '10.0.4.12',
      processId: 10452,
      status: 'ACTIVE',
      concurrencyLimit: 10,
      activeJobsCount: 1,
      queuesSubscribed: ['critical-tasks', 'notifications', 'batch-processing'],
      systemMetadata: {
        os: 'Linux 6.1.0-amd64',
        nodeVersion: 'v20.18.0',
        cpuCores: 8,
        totalMemoryBytes: 17179869184,
      },
    },
  });

  await prisma.workerHeartbeat.create({
    data: {
      workerId: sampleWorker.id,
      cpuUsagePercent: 12.4,
      memoryUsageBytes: BigInt(256 * 1024 * 1024),
      activeExecutionsCount: 1,
      timestamp: new Date(),
    },
  });

  logger.info({ workerId: sampleWorker.id }, 'Sample worker and heartbeat created');

  // 7. Create Recurring Scheduled Job (Cron)
  const cronJob = await prisma.scheduledJob.create({
    data: {
      projectId: infraProject.id,
      queueId: criticalQueue.id,
      name: 'Daily Database Health & Partition Prune',
      cronExpression: '0 2 * * *',
      timezone: 'UTC',
      handlerType: 'custom',
      payload: { action: 'prune_old_records', retentionDays: 90 },
      isEnabled: true,
      nextRunAt: new Date(Date.now() + 86400000),
      totalRuns: 14,
    },
  });

  // 8. Create Sample Jobs across all Lifecycle States

  // Job 1: QUEUED (Immediate)
  await prisma.job.create({
    data: {
      projectId: infraProject.id,
      queueId: criticalQueue.id,
      name: 'Sync Stripe Invoices',
      handlerType: 'http',
      status: 'QUEUED',
      priority: 95,
      payload: { customerId: 'cus_N871aG6', amountCents: 4999, currency: 'usd' },
      idempotencyKey: 'idem_stripe_inv_2026_001',
      nextRunAt: new Date(),
      maxAttempts: 4,
      timeoutMs: 30000,
    },
  });

  // Job 2: SCHEDULED (Delayed execution 2 hours in future)
  await prisma.job.create({
    data: {
      projectId: infraProject.id,
      queueId: notifQueue.id,
      name: 'Send Customer Re-Engagement Email',
      handlerType: 'email',
      status: 'SCHEDULED',
      priority: 50,
      payload: { recipient: 'alex.test@example.com', templateId: 'welcome_d2' },
      idempotencyKey: 'idem_email_reengage_8821',
      nextRunAt: new Date(Date.now() + 7200000), // +2 hours
      maxAttempts: 3,
    },
  });

  // Job 3: RUNNING (With active execution and log entries)
  const runningJob = await prisma.job.create({
    data: {
      projectId: infraProject.id,
      queueId: criticalQueue.id,
      name: 'Process High-Value Wire Transfer',
      handlerType: 'custom',
      status: 'RUNNING',
      priority: 100,
      payload: { transactionId: 'tx_wire_991823', amount: 250000 },
      claimedAt: new Date(Date.now() - 5000),
      startedAt: new Date(Date.now() - 4500),
      claimedByWorkerId: sampleWorker.id,
      attemptCount: 1,
      maxAttempts: 3,
      version: 2,
    },
  });

  const runningExec = await prisma.jobExecution.create({
    data: {
      jobId: runningJob.id,
      workerId: sampleWorker.id,
      attemptNumber: 1,
      status: 'RUNNING',
      startedAt: new Date(Date.now() - 4500),
    },
  });

  await prisma.jobLog.createMany({
    data: [
      {
        jobId: runningJob.id,
        jobExecutionId: runningExec.id,
        workerId: sampleWorker.id,
        level: 'INFO',
        message: 'Claimed transaction lock tx_wire_991823',
      },
      {
        jobId: runningJob.id,
        jobExecutionId: runningExec.id,
        workerId: sampleWorker.id,
        level: 'INFO',
        message: 'Validating KYC compliance thresholds...',
      },
    ],
  });

  // Job 4: COMPLETED (With completed execution, duration, and output result)
  const completedJob = await prisma.job.create({
    data: {
      projectId: infraProject.id,
      queueId: notifQueue.id,
      name: 'Send Password Reset OTP',
      handlerType: 'email',
      status: 'COMPLETED',
      priority: 80,
      payload: { email: 'user.security@company.com', code: '891023' },
      nextRunAt: new Date(Date.now() - 60000),
      startedAt: new Date(Date.now() - 55000),
      completedAt: new Date(Date.now() - 54880),
      claimedByWorkerId: sampleWorker.id,
      attemptCount: 1,
      result: { delivered: true, provider: 'SendGrid', messageId: 'msg_sg_81923' },
    },
  });

  await prisma.jobExecution.create({
    data: {
      jobId: completedJob.id,
      workerId: sampleWorker.id,
      attemptNumber: 1,
      status: 'COMPLETED',
      startedAt: new Date(Date.now() - 55000),
      completedAt: new Date(Date.now() - 54880),
      durationMs: 120,
      memoryUsageBytes: BigInt(12 * 1024 * 1024),
    },
  });

  // Job 5: RETRY_WAITING (Failed attempt 1, scheduled for next retry backoff)
  const retryWaitingJob = await prisma.job.create({
    data: {
      projectId: infraProject.id,
      queueId: criticalQueue.id,
      name: 'Webhook Dispatch to Payment Gateway',
      handlerType: 'webhook',
      status: 'RETRY_WAITING',
      priority: 60,
      payload: { endpoint: 'https://api.partner.com/webhooks/payout', eventId: 'evt_9912' },
      nextRunAt: new Date(Date.now() + 4000), // Backoff in 4s
      attemptCount: 1,
      maxAttempts: 4,
      retryPolicyId: expPolicy.id,
      errorDetails: { message: 'HTTP 503 Service Temporarily Unavailable', code: 'UPSTREAM_503' },
    },
  });

  const failedExec1 = await prisma.jobExecution.create({
    data: {
      jobId: retryWaitingJob.id,
      workerId: sampleWorker.id,
      attemptNumber: 1,
      status: 'FAILED',
      startedAt: new Date(Date.now() - 10000),
      completedAt: new Date(Date.now() - 9800),
      durationMs: 200,
      errorDetails: { message: 'HTTP 503 Service Temporarily Unavailable', code: 'UPSTREAM_503' },
    },
  });

  await prisma.jobRetry.create({
    data: {
      jobId: retryWaitingJob.id,
      jobExecutionId: failedExec1.id,
      attemptNumber: 1,
      retryPolicyId: expPolicy.id,
      strategy: 'EXPONENTIAL',
      calculatedDelayMs: 4000,
      scheduledAt: new Date(Date.now() + 4000),
      reason: 'Upstream gateway returned 503. Applying exponential backoff.',
    },
  });

  // Job 6: DEAD_LETTER (Max attempts exceeded, routed to DeadLetterJob table)
  const deadLetterJob = await prisma.job.create({
    data: {
      projectId: infraProject.id,
      queueId: criticalQueue.id,
      name: 'Sync Salesforce CRM Lead',
      handlerType: 'http',
      status: 'DEAD_LETTER',
      priority: 40,
      payload: { leadId: 'lead_sf_corrupted_192', email: 'invalid-email-syntax@@domain..com' },
      attemptCount: 4,
      maxAttempts: 4,
      errorDetails: { message: 'CRM API Error: Malformed email payload rejected permanently by CRM', code: 'INVALID_PAYLOAD' },
    },
  });

  await prisma.deadLetterJob.create({
    data: {
      jobId: deadLetterJob.id,
      queueId: criticalQueue.id,
      originalError: {
        message: 'CRM API Error: Malformed email payload rejected permanently by CRM',
        code: 'INVALID_PAYLOAD',
        statusCode: 422,
      },
      attemptsCount: 4,
      payloadSnapshot: { leadId: 'lead_sf_corrupted_192', email: 'invalid-email-syntax@@domain..com' },
      failedAt: new Date(Date.now() - 120000),
      isResolved: false,
    },
  });

  // Job 7: Batch of Jobs (JobBatch)
  const batch = await prisma.jobBatch.create({
    data: {
      projectId: infraProject.id,
      name: 'Bulk User Avatar Re-encode Batch',
      totalJobs: 3,
      pendingJobs: 1,
      runningJobs: 1,
      completedJobs: 1,
      failedJobs: 0,
      status: 'PROCESSING',
    },
  });

  await prisma.job.createMany({
    data: [
      {
        projectId: infraProject.id,
        queueId: batchQueue.id,
        batchId: batch.id,
        name: 'Resize Avatar: user_101.png',
        status: 'COMPLETED',
        payload: { file: 'user_101.png', sizes: [64, 128, 256] },
        attemptCount: 1,
      },
      {
        projectId: infraProject.id,
        queueId: batchQueue.id,
        batchId: batch.id,
        name: 'Resize Avatar: user_102.png',
        status: 'RUNNING',
        payload: { file: 'user_102.png', sizes: [64, 128, 256] },
        claimedByWorkerId: sampleWorker.id,
        attemptCount: 1,
      },
      {
        projectId: infraProject.id,
        queueId: batchQueue.id,
        batchId: batch.id,
        name: 'Resize Avatar: user_103.png',
        status: 'QUEUED',
        payload: { file: 'user_103.png', sizes: [64, 128, 256] },
        attemptCount: 0,
      },
    ],
  });

  logger.info('🎉 Database seeding completed successfully with full relational integrity.');
}

if (process.argv[1]?.includes('seed.ts')) {
  seed()
    .catch((error) => {
      logger.error({ error }, 'Error running seed script');
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
