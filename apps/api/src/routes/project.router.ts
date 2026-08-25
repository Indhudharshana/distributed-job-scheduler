import { Router, Request, Response, NextFunction } from 'express';
import { projectService } from '../services/project.service.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { validateBody, validateQuery } from '../middleware/validation.middleware.js';
import { requireManagementAccess, requireAdminAccess } from '../middleware/rbac.middleware.js';
import {
  CreateProjectSchema,
  UpdateProjectSchema,
  PaginationQuerySchema,
} from '@scheduler/shared';

export const projectRouter = Router();

// Protect all project endpoints with JWT authentication
projectRouter.use(authenticateToken);

/**
 * @route   POST /api/projects
 * @desc    Create a new project workspace (requires ADMIN or PROJECT_MANAGER)
 * @access  Private
 */
projectRouter.post(
  '/',
  requireManagementAccess(),
  validateBody(CreateProjectSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await projectService.createProject(req.user!.id, req.body);
      res.sendSuccess(project, undefined, 201);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/projects
 * @desc    List projects accessible to the authenticated user
 * @access  Private
 */
projectRouter.get(
  '/',
  validateQuery(PaginationQuerySchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await projectService.listProjects(req.user!.id, req.query as unknown as Parameters<typeof projectService.listProjects>[1]);
      res.sendSuccess(result.projects, { pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   GET /api/projects/:id
 * @desc    Get project details by ID or slug
 * @access  Private
 */
projectRouter.get(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const project = await projectService.getProjectById(req.user!.id, projectId);
      res.sendSuccess(project);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   PATCH /api/projects/:id
 * @desc    Update project metadata (requires ADMIN or PROJECT_MANAGER)
 * @access  Private
 */
projectRouter.patch(
  '/:id',
  requireManagementAccess(),
  validateBody(UpdateProjectSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const project = await projectService.updateProject(req.user!.id, projectId, req.body);
      res.sendSuccess(project);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * @route   DELETE /api/projects/:id
 * @desc    Delete project (requires ADMIN role)
 * @access  Private
 */
projectRouter.delete(
  '/:id',
  requireAdminAccess(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await projectService.deleteProject(req.user!.id, projectId);
      res.sendSuccess(result);
    } catch (error) {
      next(error);
    }
  },
);
