/**
 * Role-Based Access Control (RBAC) — Single source of truth for backend enforcement
 * and frontend permission-aware UI visibility.
 */

export const USER_ROLES = [
  'ADMINISTRATOR',
  'ANALYST',
  'COMMERCIAL_MANAGER',
  'APPROVER',
  'VIEWER'
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export type Permission =
  | 'dashboard:read'
  | 'analytics:read'
  | 'intelligence:read'
  | 'forecasting:read'
  | 'optimisation:use'
  | 'simulations:read'
  | 'simulations:write'
  | 'simulations:delete'
  | 'final_scenario:write'
  | 'data:read'
  | 'data:import'
  | 'integrations:manage'
  | 'approvals:read'
  | 'approvals:submit'
  | 'approvals:decide'
  | 'audit:read'
  | 'users:manage'
  | 'security:manage';

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMINISTRATOR: 'Administrator',
  ANALYST: 'Analyst',
  COMMERCIAL_MANAGER: 'Commercial Manager',
  APPROVER: 'Approver',
  VIEWER: 'Viewer'
};

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  ADMINISTRATOR: [
    'dashboard:read',
    'analytics:read',
    'intelligence:read',
    'forecasting:read',
    'optimisation:use',
    'simulations:read',
    'simulations:write',
    'simulations:delete',
    'final_scenario:write',
    'data:read',
    'data:import',
    'integrations:manage',
    'approvals:read',
    'approvals:submit',
    'approvals:decide',
    'audit:read',
    'users:manage',
    'security:manage'
  ],
  ANALYST: [
    'dashboard:read',
    'analytics:read',
    'intelligence:read',
    'forecasting:read',
    'optimisation:use',
    'simulations:read',
    'simulations:write',
    'data:read',
    'data:import',
    'approvals:read'
  ],
  COMMERCIAL_MANAGER: [
    'dashboard:read',
    'analytics:read',
    'intelligence:read',
    'forecasting:read',
    'optimisation:use',
    'simulations:read',
    'simulations:write',
    'simulations:delete',
    'final_scenario:write',
    'data:read',
    'data:import',
    'approvals:read',
    'approvals:submit',
    'audit:read'
  ],
  APPROVER: [
    'dashboard:read',
    'analytics:read',
    'intelligence:read',
    'forecasting:read',
    'simulations:read',
    'data:read',
    'approvals:read',
    'approvals:decide',
    'audit:read'
  ],
  VIEWER: [
    'dashboard:read',
    'analytics:read',
    'intelligence:read',
    'forecasting:read',
    'simulations:read',
    'data:read',
    'approvals:read'
  ]
};

export function isValidRole(role: string): role is UserRole {
  return (USER_ROLES as readonly string[]).includes(role);
}

export function getPermissionsForRole(role: string): Permission[] {
  if (!isValidRole(role)) return [];
  return [...ROLE_PERMISSIONS[role]];
}

export function hasPermission(role: string, permission: Permission): boolean {
  if (!isValidRole(role)) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}
