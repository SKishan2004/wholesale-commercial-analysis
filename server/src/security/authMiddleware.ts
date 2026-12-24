import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { hasPermission, Permission } from './rbac';
import { parseCookies } from './securityMiddleware';
import { resolveSession, SafeUserDTO, SESSION_COOKIE_NAME } from '../services/authService';
import { AuditActor, logAuditEvent } from '../services/auditService';

export interface AuthenticatedRequest extends Request {
  authUser?: SafeUserDTO;
  authSessionId?: string;
  authCsrfToken?: string;
  authMethod?: 'cookie' | 'bearer';
  rawSessionToken?: string;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function safeCompare(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function extractAuthToken(req: Request): { token: string; method: 'cookie' | 'bearer' } | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, method: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], method: 'cookie' };
  }
  return null;
}

export function actorFromReq(req: AuthenticatedRequest): AuditActor {
  if (req.authUser) {
    return {
      userId: req.authUser.id,
      email: req.authUser.email,
      displayName: req.authUser.displayName,
      role: req.authUser.role,
      ipAddress: req.ip || req.socket.remoteAddress || null
    };
  }
  return {
    email: 'anonymous',
    displayName: 'Anonymous',
    role: 'NONE',
    ipAddress: req.ip || req.socket.remoteAddress || null
  };
}

/**
 * Verifies active non-expired session and enforces double-submit CSRF token
 * on cookie-authenticated mutating requests.
 */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const extracted = extractAuthToken(req);
    if (!extracted) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const resolved = await resolveSession(extracted.token);
    if (!resolved) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    // CSRF protection for browser cookie sessions on state-changing HTTP verbs
    if (extracted.method === 'cookie' && MUTATING_METHODS.has(req.method.toUpperCase())) {
      const headerToken = String(req.headers['x-csrf-token'] || '');
      if (!headerToken || !safeCompare(headerToken, resolved.csrfToken)) {
        return res.status(403).json({ error: 'Invalid or missing CSRF token. Refresh the page and retry.' });
      }
    }

    req.authUser = resolved.user;
    req.authSessionId = resolved.sessionId;
    req.authCsrfToken = resolved.csrfToken;
    req.authMethod = extracted.method;
    req.rawSessionToken = extracted.token;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Backend RBAC enforcement middleware. Logs denied access attempts to AuditEvent.
 */
export function requirePermission(permission: Permission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!hasPermission(req.authUser.role, permission)) {
      logAuditEvent({
        actor: actorFromReq(req),
        action: 'ACCESS_DENIED',
        entityType: 'API',
        entityId: `${req.method} ${req.path}`,
        metadata: { requiredPermission: permission }
      }).catch(() => {});
      return res.status(403).json({
        error: `Access denied. Role "${req.authUser.role}" lacks required permission "${permission}".`
      });
    }
    next();
  };
}
