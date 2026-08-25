import { Router, Request, Response, NextFunction } from 'express';
import { queueService } from '../services/queue.service.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { validateBody } from '../middleware/validation.middleware.js';
import { requireManagementAccess, requireAdminAccess } from '../middleware/rbac.middleware.js';
import { CreateQueueSchema, UpdateQueueSchema } from '@scheduler/shared';

// Router for `/api/queues/*`
export const queueRouter = Router();

// Router for `/api/projects/:projectId/queues/*`
export const projectQueueRouter = Router({ mergeParams: true });

// Apply JWT authentication
queueRouter.use(authenticateToken);
projectQueueRouter.use(authenticateToken);

// ==========================================
// Project-Scoped Queue Routes (/api/projects/:projectId/queues)
// ==========================================

/**
 * @route   POST /api/projects/:projectId/queues
 * @desc    Create a new queue within a project (requires ADMIN or PROJECT_MANAGER)
 * @access  Private
 */
projectQueueRouter.post(
  '/',
  requireManagementAccess(),
  validateBody(CreateQueueSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = Array.isArray(req.params.projectId) ? req.params.projectId[0] : req.params.projectId;
      const queue = await queueService.createQueue(req.user!.id, projectId, req.body);
      res.sendSuccess(queue, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/projects/:projectId/queues
 * @desc    List all queues for a project with aggregated backlog metrics
 * @access  Private
 */
projectQueueRouter.get(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = Array.isArray(req.params.projectId) ? req.params.projectId[0] : req.params.projectId;
      const queues = await queueService.listQueues(req.user!.id, projectId);
      res.sendSuccess(queues);
    } catch (error) {
      next(error);
    }
  },
);

// ==========================================
// Direct Queue Resource Routes (/api/queues/:queueId)
// ==========================================

/**
 * @route   GET /api/queues/:queueId
 * @desc    Get queue configuration and attached retry policy
 * @access  Private
 */
queueRouter.get(
  '/:queueId',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const queue = await queueService.getQueueById(req.user!.id, queueId);
      res.sendSuccess(queue);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   PATCH /api/queues/:queueId
 * @desc    Update queue configuration (requires ADMIN or PROJECT_MANAGER)
 * @access  Private
 */
queueRouter.patch(
  '/:queueId',
  requireManagementAccess(),
  validateBody(UpdateQueueSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const queue = await queueService.updateQueue(req.user!.id, queueId, req.body);
      res.sendSuccess(queue);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   DELETE /api/queues/:queueId
 * @desc    Delete a queue and its associated jobs (requires ADMIN)
 * @access  Private
 */
queueRouter.delete(
  '/:queueId',
  requireAdminAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const result = await queueService.deleteQueue(req.user!.id, queueId);
      res.sendSuccess(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/queues/:queueId/pause
 * @desc    Pause queue job claiming (requires ADMIN or PROJECT_MANAGER)
 * @access  Private
 */
queueRouter.post(
  '/:queueId/pause',
  requireManagementAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const queue = await queueService.pauseQueue(req.user!.id, queueId);
      res.sendSuccess(queue);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/queues/:queueId/resume
 * @desc    Resume queue job claiming (requires ADMIN or PROJECT_MANAGER)
 * @access  Private
 */
queueRouter.post(
  '/:queueId/resume',
  requireManagementAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const queue = await queueService.resumeQueue(req.user!.id, queueId);
      res.sendSuccess(queue);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/queues/:queueId/stats
 * @desc    Fetch real-time queue performance and status telemetry
 * @access  Private
 */
queueRouter.get(
  '/:queueId/stats',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const queueId = Array.isArray(req.params.queueId) ? req.params.queueId[0] : req.params.queueId;
      const stats = await queueService.getQueueStats(req.user!.id, queueId);
      res.sendSuccess(stats);
    } catch (error) {
      next(error);
    }
  },
);
