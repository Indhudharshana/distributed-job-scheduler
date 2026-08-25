import { Router, Request, Response, NextFunction } from 'express';
import { jobService } from '../services/job.service.js';
import { deadLetterService } from '../services/dead-letter.service.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { validateBody, validateQuery } from '../middleware/validation.middleware.js';
import { requireWriteAccess } from '../middleware/rbac.middleware.js';
import { jobCreationRateLimiter } from '../middleware/rate-limiter.middleware.js';
import {
  CreateImmediateJobSchema,
  CreateDelayedJobSchema,
  CreateScheduledTimeJobSchema,
  CreateRecurringJobSchema,
  CreateBatchJobsSchema,
  JobQueryFilterSchema,
} from '@scheduler/shared';

// Router for `/api/jobs/*`
export const jobRouter = Router();

// Router for `/api/queues/:queueId/jobs/*`
export const queueJobRouter = Router({ mergeParams: true });

// Protect all job endpoints with JWT authentication & rate limiting
jobRouter.use(authenticateToken);
queueJobRouter.use(authenticateToken);
queueJobRouter.use(jobCreationRateLimiter);

// ==========================================
// Queue-Scoped Job Ingestion Endpoints (/api/queues/:queueId/jobs/*)
// ==========================================

/**
 * @route   POST /api/queues/:queueId/jobs
 * @desc    Submit an immediate job to the queue
 * @access  Private (Requires Write Access)
 */
queueJobRouter.post(
  '/',
  requireWriteAccess(),
  validateBody(CreateImmediateJobSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const job = await jobService.createImmediateJob(req.user!.id, queueId, req.body);
      res.sendSuccess(job, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/queues/:queueId/jobs/delayed
 * @desc    Submit a delayed job (runs after delayMs or delaySeconds)
 * @access  Private (Requires Write Access)
 */
queueJobRouter.post(
  '/delayed',
  requireWriteAccess(),
  validateBody(CreateDelayedJobSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const job = await jobService.createDelayedJob(req.user!.id, queueId, req.body);
      res.sendSuccess(job, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/queues/:queueId/jobs/scheduled
 * @desc    Submit a scheduled job for a specific future ISO timestamp
 * @access  Private (Requires Write Access)
 */
queueJobRouter.post(
  '/scheduled',
  requireWriteAccess(),
  validateBody(CreateScheduledTimeJobSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const job = await jobService.createScheduledJob(req.user!.id, queueId, req.body);
      res.sendSuccess(job, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/queues/:queueId/jobs/recurring
 * @desc    Register a recurring cron schedule
 * @access  Private (Requires Write Access)
 */
queueJobRouter.post(
  '/recurring',
  requireWriteAccess(),
  validateBody(CreateRecurringJobSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const scheduledJob = await jobService.createRecurringJob(req.user!.id, queueId, req.body);
      res.sendSuccess(scheduledJob, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/queues/:queueId/jobs/batch
 * @desc    Submit an atomic batch of up to 1,000 jobs
 * @access  Private (Requires Write Access)
 */
queueJobRouter.post(
  '/batch',
  requireWriteAccess(),
  validateBody(CreateBatchJobsSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const result = await jobService.createBatchJobs(req.user!.id, queueId, req.body);
      res.sendSuccess(result, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

// ==========================================
// Direct Job Management Endpoints (/api/jobs/*)
// ==========================================

/**
 * @route   GET /api/jobs
 * @desc    List and filter jobs across accessible projects and queues
 * @access  Private
 */
jobRouter.get(
  '/',
  validateQuery(JobQueryFilterSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await jobService.listJobs(req.user!.id, req.query as any);
      res.sendSuccess(result.jobs, { pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/jobs/:id
 * @desc    Get job details, execution attempts, retry history, and logs
 * @access  Private
 */
jobRouter.get(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const job = await jobService.getJobById(req.user!.id, jobId);
      res.sendSuccess(job);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/jobs/:id/executions
 * @desc    Get all execution attempts for a job
 * @access  Private
 */
jobRouter.get(
  '/:id/executions',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const executions = await jobService.getJobExecutions(req.user!.id, jobId);
      res.sendSuccess(executions);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/jobs/:id/logs
 * @desc    Get append-only execution stream logs for a job
 * @access  Private
 */
jobRouter.get(
  '/:id/logs',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const level = typeof req.query.level === 'string' ? req.query.level : undefined;
      const logs = await jobService.getJobLogs(req.user!.id, jobId, level);
      res.sendSuccess(logs);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/jobs/:id/retries
 * @desc    Get complete retry calculation history for a job
 * @access  Private
 */
jobRouter.get(
  '/:id/retries',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const retries = await deadLetterService.listJobRetries(req.user!.id, jobId);
      res.sendSuccess(retries);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/jobs/:id/cancel
 * @desc    Cancel a pending or scheduled job (requires Write Access)
 * @access  Private
 */
jobRouter.post(
  '/:id/cancel',
  requireWriteAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const job = await jobService.cancelJob(req.user!.id, jobId);
      res.sendSuccess(job);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/jobs/:id/retry
 * @desc    Manually retry a failed, dead-lettered, or cancelled job (requires Write Access)
 * @access  Private
 */
jobRouter.post(
  '/:id/retry',
  requireWriteAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const jobId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const job = await jobService.retryJob(req.user!.id, jobId);
      res.sendSuccess(job);
    } catch (error) {
      next(error);
    }
  },
);
