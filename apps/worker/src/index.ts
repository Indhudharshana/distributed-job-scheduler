import { WorkerManager } from './services/worker-manager.js';
import { env } from './config/env.js';
import { createLogger } from '@scheduler/shared';

export * from './services/worker-manager.js';
export * from './services/job-executor.js';
export * from './services/queue-poller.js';
export * from './services/heartbeat.service.js';
export * from './services/stale-worker-reaper.js';
export * from './handlers/handler-registry.js';

const logger = createLogger({ name: 'worker-service' });

async function main(): Promise<void> {
  const workerManager = new WorkerManager({
    workerId: env.WORKER_ID,
    concurrency: env.WORKER_CONCURRENCY,
    pollIntervalMs: env.POLL_INTERVAL_MS,
    heartbeatIntervalMs: env.HEARTBEAT_INTERVAL_MS,
    staleWorkerTimeoutMs: env.STALE_WORKER_TIMEOUT_MS,
  });

  await workerManager.start();

  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled rejection in worker process');
  });

  process.on('uncaughtException', (error) => {
    logger.fatal({ error }, 'Uncaught exception in worker process');
    process.exit(1);
  });
}

// Only start when directly invoked (not when imported in tests)
if (process.env.NODE_ENV !== 'test') {
  main().catch((error) => {
    logger.fatal({ error }, 'Fatal error during worker bootstrap');
    process.exit(1);
  });
}
