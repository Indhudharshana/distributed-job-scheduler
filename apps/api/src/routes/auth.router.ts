import { Router, Request, Response, NextFunction } from 'express';
import { authService } from '../services/auth.service.js';
import { validateBody } from '../middleware/validation.middleware.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { authRateLimiter } from '../middleware/rate-limiter.middleware.js';
import { RegisterRequestSchema, LoginRequestSchema } from '@scheduler/shared';

export const authRouter = Router();

/**
 * @route   POST /api/auth/register
 * @desc    Register a new user, organization, and default project
 * @access  Public (Rate Limited)
 */
authRouter.post(
  '/register',
  authRateLimiter,
  validateBody(RegisterRequestSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.register(req.body);
      res.sendSuccess(result, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/auth/login
 * @desc    Authenticate user credentials and issue JWT
 * @access  Public (Rate Limited)
 */
authRouter.post(
  '/login',
  authRateLimiter,
  validateBody(LoginRequestSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.login(req.body);
      res.sendSuccess(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/auth/me
 * @desc    Get currently logged in user profile & memberships
 * @access  Private (Authenticated)
 */
authRouter.get(
  '/me',
  authenticateToken,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await authService.getMe(req.user!.id);
      res.sendSuccess(result);
    } catch (error) {
      next(error);
    }
  },
);
