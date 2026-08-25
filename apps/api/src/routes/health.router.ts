import { Router, Request, Response } from 'express';
import { checkDatabaseHealth } from '@scheduler/database';
import { HealthCheckResponse } from '@scheduler/shared';

export const healthRouter = Router();

healthRouter.get('/health', async (req: Request, res: Response) => {
  const dbHealth = await checkDatabaseHealth();
  const isHealthy = dbHealth.status === 'up';

  const healthData: HealthCheckResponse = {
    status: isHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
    version: '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    services: {
      database: {
        status: dbHealth.status,
        latencyMs: dbHealth.latencyMs,
        error: dbHealth.error,
      },
      worker: {
        status: 'up',
        activeWorkers: 1,
      },
    },
  };

  const statusCode = isHealthy ? 200 : 503;
  return res.sendSuccess(healthData, undefined, statusCode);
});

healthRouter.get('/health/live', (req: Request, res: Response) => {
  return res.sendSuccess({ status: 'alive', uptime: process.uptime() });
});

healthRouter.get('/health/ready', async (req: Request, res: Response) => {
  const dbHealth = await checkDatabaseHealth();
  if (dbHealth.status === 'up') {
    return res.sendSuccess({ ready: true, database: 'connected' });
  }
  return res.sendError(new Error('Database not ready'), 503);
});
