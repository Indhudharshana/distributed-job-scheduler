import { Request, Response, NextFunction } from 'express';
import { ForbiddenError, UserRole, UserRoleType } from '@scheduler/shared';

/**
 * RBAC Role Hierarchy & Capability Matrix
 */
const ROLE_HIERARCHY: Record<UserRoleType, number> = {
  [UserRole.ADMIN]: 4,
  [UserRole.PROJECT_MANAGER]: 3,
  [UserRole.DEVELOPER]: 2,
  [UserRole.VIEWER]: 1,
};

/**
 * Middleware to require a minimum role level or one of the allowed explicit roles
 */
export function requireRole(allowedRoles: UserRoleType[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new ForbiddenError('Authentication required to verify permissions'));
    }

    const userRole = (req.user.role as UserRoleType) || UserRole.DEVELOPER;

    if (!allowedRoles.includes(userRole)) {
      return next(
        new ForbiddenError(
          `Action requires one of [${allowedRoles.join(', ')}] permissions. Current role: '${userRole}'`,
        ),
      );
    }

    next();
  };
}

/**
 * Enforce write permission for non-VIEWER users
 */
export function requireWriteAccess() {
  return requireRole([UserRole.ADMIN, UserRole.PROJECT_MANAGER, UserRole.DEVELOPER]);
}

/**
 * Enforce administrative/manager permission (e.g. circuit breakers, project creation)
 */
export function requireManagementAccess() {
  return requireRole([UserRole.ADMIN, UserRole.PROJECT_MANAGER]);
}

/**
 * Enforce strictly ADMIN role
 */
export function requireAdminAccess() {
  return requireRole([UserRole.ADMIN]);
}
