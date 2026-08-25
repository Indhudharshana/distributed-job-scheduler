import { Router, Request, Response, NextFunction } from 'express';
import { deadLetterService } from '../services/dead-letter.service.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validation.middleware.js';
import { requireManagementAccess } from '../middleware/rbac.middleware.js';
import { PaginationQuerySchema } from '@scheduler/shared';

export const deadLetterRouter = Router();

deadLetterRouter.use(authenticateToken);

/**
 * @route   GET /api/dead-letter
 * @desc    List dead letter jobs with pagination and filter support
 * @access  Private
 */
deadLetterRouter.get(
  '/',
  validateQuery(PaginationQuerySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = typeof req.query.queueId === 'string' ? req.query.queueId : undefined;
      const isResolved = req.query.isResolved !== undefined ? req.query.isResolved === 'true' : undefined;

      const result = await deadLetterService.listDeadLetterJobs(req.user!.id, {
        ...(req.query as any),
        queueId,
        isResolved,
      });

      res.sendSuccess(result.deadLetterJobs, { pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/dead-letter/:id
 * @desc    Get detailed Dead Letter Queue entry with error trace and execution history
 * @access  Private
 */
deadLetterRouter.get(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dlqId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const dlq = await deadLetterService.getDeadLetterJobById(req.user!.id, dlqId);
      res.sendSuccess(dlq);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/dead-letter/:id/retry
 * @desc    Replay / manual retry a Dead Letter Queue job back to QUEUED status (requires Management Access)
 * @access  Private
 */
deadLetterRouter.post(
  '/:id/retry',
  requireManagementAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dlqId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await deadLetterService.retryDeadLetterJob(req.user!.id, dlqId);
      res.sendSuccess(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/dead-letter/:id/resolve
 * @desc    Resolve / dismiss a Dead Letter Queue entry without re-queueing (requires Management Access)
 * @access  Private
 */
deadLetterRouter.post(
  '/:id/resolve',
  requireManagementAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dlqId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const notes = req.body?.notes;
      const result = await deadLetterService.resolveDeadLetterJob(req.user!.id, dlqId, notes);
      res.sendSuccess(result);
    } catch (error) {
      next(error);
    }
  },
);
