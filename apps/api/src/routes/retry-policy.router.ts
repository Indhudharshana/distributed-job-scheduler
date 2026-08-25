import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '@scheduler/database';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { validateBody } from '../middleware/validation.middleware.js';
import { requireManagementAccess } from '../middleware/rbac.middleware.js';
import { CreateRetryPolicySchema, RetryPolicyDTO } from '@scheduler/shared';

export const retryPolicyRouter = Router();

retryPolicyRouter.use(authenticateToken);

/**
 * @route   GET /api/retry-policies
 * @desc    List retry policies across accessible organizations
 * @access  Private
 */
retryPolicyRouter.get(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const memberships = await prisma.organizationMember.findMany({
        where: { userId: req.user!.id },
        select: { organizationId: true },
      });

      const userOrgIds = memberships.map((m) => m.organizationId);

      const policies = await prisma.retryPolicy.findMany({
        where: {
          OR: [
            { projectId: null }, // Global policies
            { project: { organizationId: { in: userOrgIds } } },
          ],
        },
        orderBy: { name: 'asc' },
      });

      res.sendSuccess(policies);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/retry-policies
 * @desc    Create a new custom retry policy (requires Management Access)
 * @access  Private
 */
retryPolicyRouter.post(
  '/',
  requireManagementAccess(),
  validateBody(CreateRetryPolicySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = typeof req.body.projectId === 'string' ? req.body.projectId : undefined;

      const policy = await prisma.retryPolicy.create({
        data: {
          name: req.body.name,
          strategy: req.body.strategy,
          maxAttempts: req.body.maxAttempts || 3,
          initialDelayMs: req.body.initialDelayMs || 1000,
          maxDelayMs: req.body.maxDelayMs || 60000,
          backoffFactor: req.body.backoffFactor || 2.0,
          enableJitter: req.body.enableJitter ?? true,
          projectId,
        },
      });

      res.sendSuccess(policy, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);
