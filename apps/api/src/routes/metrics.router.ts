import { Router, Request, Response, NextFunction } from 'express';
import { metricsService } from '../services/metrics.service.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { metricsTelemetryRateLimiter } from '../middleware/rate-limiter.middleware.js';

export const metricsRouter = Router();

metricsRouter.use(authenticateToken);

/**
 * @route   GET /api/metrics/overview
 * @desc    Get real-time system metrics, backlogs, throughput, and error classifications
 * @access  Private (Rate Limited)
 */
metricsRouter.get(
  '/overview',
  metricsTelemetryRateLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const metrics = await metricsService.getSystemMetricsOverview(req.user!.id);
      res.sendSuccess(metrics);
    } catch (error) {
      next(error);
    }
  },
);
