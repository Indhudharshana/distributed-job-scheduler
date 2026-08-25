import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { correlationIdMiddleware } from './middleware/correlation-id.middleware.js';
import { requestLoggerMiddleware } from './middleware/request-logger.middleware.js';
import { responseMiddleware } from './middleware/response.middleware.js';
import { errorHandlerMiddleware } from './middleware/error-handler.middleware.js';
import { healthRouter } from './routes/health.router.js';
import { authRouter } from './routes/auth.router.js';
import { projectRouter } from './routes/project.router.js';
import { organizationRouter } from './routes/organization.router.js';
import { queueRouter, projectQueueRouter } from './routes/queue.router.js';
import { jobRouter, queueJobRouter } from './routes/job.router.js';
import { deadLetterRouter } from './routes/dead-letter.router.js';
import { metricsRouter } from './routes/metrics.router.js';
import { workerRouter } from './routes/worker.router.js';
import { retryPolicyRouter } from './routes/retry-policy.router.js';
import { openApiSpec } from './docs/openapi.js';
import { NotFoundError } from '@scheduler/shared';

export function createApp(): Express {
  const app = express();

  // Basic security and parsing
  app.use(
    helmet({
      contentSecurityPolicy: false, // Allow Swagger UI inline assets in development
    }),
  );
  const corsOrigin = process.env.CORS_ORIGIN;
  const parsedCorsOrigin = corsOrigin
    ? corsOrigin.includes(',')
      ? corsOrigin.split(',').map((s) => s.trim())
      : corsOrigin === '*'
        ? '*'
        : corsOrigin
    : '*';

  app.use(
    cors({
      origin: parsedCorsOrigin,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Custom diagnostic & tracing middlewares
  app.use(correlationIdMiddleware);
  app.use(responseMiddleware);
  app.use(requestLoggerMiddleware);

  // OpenAPI Specification JSON & Interactive Swagger UI
  app.get('/api/openapi.json', (req: Request, res: Response) => {
    res.json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Mount API routes
  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/projects', projectRouter);
  app.use('/api/projects/:projectId/queues', projectQueueRouter);
  app.use('/api/organizations', organizationRouter);
  app.use('/api/queues', queueRouter);
  app.use('/api/queues/:queueId/jobs', queueJobRouter);
  app.use('/api/jobs', jobRouter);
  app.use('/api/dead-letter', deadLetterRouter);
  app.use('/api/metrics', metricsRouter);
  app.use('/api/workers', workerRouter);
  app.use('/api/retry-policies', retryPolicyRouter);

  // Root welcome route
  app.get('/', (req: Request, res: Response) => {
    res.sendSuccess({
      service: 'Distributed Job Scheduler API',
      version: '1.0.0',
      status: 'operational',
      documentation: '/api/docs',
      openapi: '/api/openapi.json',
      endpoints: {
        health: '/api/health',
        auth: '/api/auth',
        projects: '/api/projects',
        organizations: '/api/organizations',
        queues: '/api/queues',
        jobs: '/api/jobs',
        deadLetter: '/api/dead-letter',
        metrics: '/api/metrics/overview',
        workers: '/api/workers',
        retryPolicies: '/api/retry-policies',
      },
    });
  });

  // Handle 404 Not Found
  app.use((req: Request, res: Response, next) => {
    next(new NotFoundError(`Route ${req.method} ${req.originalUrl}`));
  });

  // Centralized Error Handler
  app.use(errorHandlerMiddleware);

  return app;
}
