import { Router, Request, Response, NextFunction } from 'express';
import { organizationService } from '../services/organization.service.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { validateBody } from '../middleware/validation.middleware.js';
import { CreateOrganizationSchema } from '@scheduler/shared';

export const organizationRouter = Router();

// Protect all organization endpoints with JWT authentication
organizationRouter.use(authenticateToken);

/**
 * @route   GET /api/organizations
 * @desc    List all organizations the user belongs to
 * @access  Private
 */
organizationRouter.get(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const orgs = await organizationService.listUserOrganizations(req.user!.id);
      res.sendSuccess(orgs);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   POST /api/organizations
 * @desc    Create a new organization
 * @access  Private
 */
organizationRouter.post(
  '/',
  validateBody(CreateOrganizationSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const org = await organizationService.createOrganization(req.user!.id, req.body);
      res.sendSuccess(org, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);
