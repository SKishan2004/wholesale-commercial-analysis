import crypto from 'crypto';
import { prisma } from '../db/prismaClient';
import { getPermissionsForRole, isValidRole, UserRole } from '../security/rbac';
import { AuditActor, logAuditEvent } from './auditService';

export const SESSION_COOKIE_NAME = 'mobily_ws_session';
export const CSRF_COOKIE_NAME = 'mobily_ws_csrf';

export interface SafeUserDTO {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  authProvider: string;
  permissions: string[];
  lastLoginAt: string | null;
  createdAt: string;
}

/**
 * Industry-standard memory-hard password hashing using Node crypto.scryptSync
 * with per-user 16-byte CSPRNG salt and constant-time comparison.
 */
export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  const derived = crypto.scryptSync(plain, salt, 64, { N: 16384, r: 8, p: 1 });
  const storedBuf = Buffer.from(hexDigest, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function toSafeUser(user: {
  id: string;
  email: string;
  displayName: string;
  role: string;
  isActive: boolean;
  authProvider: string;
  lastLoginAt: Date | null;
  createdAt: Date;
}): SafeUserDTO {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: (isValidRole(user.role) ? user.role : 'VIEWER') as UserRole,
    isActive: user.isActive,
    authProvider: user.authProvider,
    permissions: getPermissionsForRole(user.role),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString()
  };
}

/**
 * Honest configurable SSO readiness descriptor (Entra ID / Okta / Generic OIDC).
 * Never claims SSO is active unless real provider configuration & verification exist.
 */
export function getSsoStatus() {
  const providerRaw = (process.env.SSO_PROVIDER || 'none').trim().toLowerCase();
  const issuerSet = Boolean((process.env.SSO_ISSUER_URL || '').trim());
  const clientIdSet = Boolean((process.env.SSO_CLIENT_ID || '').trim());
  const redirectSet = Boolean((process.env.SSO_REDIRECT_URI || '').trim());
  const configured = providerRaw !== 'none' && issuerSet && clientIdSet;

  return {
    provider: providerRaw,
    supportedProviders: ['entra_id', 'okta', 'oidc'],
    configured,
    connected: false, // Becomes true only after live IdP handshake verification
    requiredEnvKeys: ['SSO_PROVIDER', 'SSO_ISSUER_URL', 'SSO_CLIENT_ID', 'SSO_CLIENT_SECRET', 'SSO_TENANT_ID', 'SSO_REDIRECT_URI'],
    envChecklist: {
      SSO_PROVIDER: providerRaw !== 'none',
      SSO_ISSUER_URL: issuerSet,
      SSO_CLIENT_ID: clientIdSet,
      SSO_CLIENT_SECRET: Boolean((process.env.SSO_CLIENT_SECRET || '').trim()),
      SSO_REDIRECT_URI: redirectSet
    },
    message: configured
      ? `SSO provider "${providerRaw}" env keys detected. Live OIDC token exchange requires IdP metadata verification and certificate pinning before activation.`
      : 'No company Identity Provider (Microsoft Entra ID / Okta / OIDC) is configured. Using secure local scrypt authentication with session cookies and CSRF protection.'
  };
}

export async function getOrCreateSecurityPolicy() {
  const envDefaultTtl = Number(process.env.SESSION_TTL_MINUTES || 480);
  const ttl = Number.isFinite(envDefaultTtl) && envDefaultTtl >= 15 && envDefaultTtl <= 10080 ? envDefaultTtl : 480;

  return prisma.securityPolicy.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      preventSelfApproval: true,
      requireCommentOnReject: true,
      requireCommentOnChanges: true,
      sessionTtlMinutes: ttl
    }
  });
}

export async function isBootstrapRequired(): Promise<boolean> {
  const count = await prisma.user.count();
  return count === 0;
}

/**
 * Optional env-driven bootstrap administrator creation (only if BOTH env vars are explicitly set
 * AND the User table is completely empty). Never uses hardcoded credentials.
 */
export async function bootstrapAdminFromEnvIfConfigured() {
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';
  if (!email || !password || password.length < 10) return null;

  const existingCount = await prisma.user.count();
  if (existingCount > 0) return null;

  const user = await prisma.user.create({
    data: {
      email,
      displayName: (process.env.BOOTSTRAP_ADMIN_NAME || 'Platform Administrator').trim(),
      passwordHash: hashPassword(password),
      role: 'ADMINISTRATOR',
      isActive: true,
      authProvider: 'LOCAL'
    }
  });

  await logAuditEvent({
    actor: { userId: user.id, email: user.email, displayName: user.displayName, role: user.role },
    action: 'USER_BOOTSTRAP_ADMIN',
    entityType: 'USER',
    entityId: user.id,
    newValue: { email: user.email, role: user.role, source: 'ENV_BOOTSTRAP' }
  });

  return toSafeUser(user);
}

/**
 * First-run Administrator setup (only permitted when zero users exist in the database).
 */
export async function bootstrapFirstAdmin(params: {
  email: string;
  displayName: string;
  password: string;
  ipAddress?: string;
}) {
  const count = await prisma.user.count();
  if (count > 0) {
    const err: any = new Error('Initial administrator setup is already completed. Sign in or ask an Administrator to create your account.');
    err.statusCode = 403;
    throw err;
  }

  const email = params.email.trim().toLowerCase();
  const user = await prisma.user.create({
    data: {
      email,
      displayName: params.displayName.trim(),
      passwordHash: hashPassword(params.password),
      role: 'ADMINISTRATOR',
      isActive: true,
      authProvider: 'LOCAL'
    }
  });

  await logAuditEvent({
    actor: { userId: user.id, email: user.email, displayName: user.displayName, role: user.role, ipAddress: params.ipAddress },
    action: 'USER_BOOTSTRAP_ADMIN',
    entityType: 'USER',
    entityId: user.id,
    newValue: { email: user.email, displayName: user.displayName, role: user.role }
  });

  const session = await createSession(user.id, params.ipAddress);
  return { user: toSafeUser(user), ...session };
}

export async function createSession(userId: string, ipAddress?: string, userAgent?: string) {
  const policy = await getOrCreateSecurityPolicy();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + policy.sessionTtlMinutes * 60_000);

  await prisma.userSession.create({
    data: {
      userId,
      tokenHash,
      csrfToken,
      expiresAt,
      ipAddress: ipAddress || null,
      userAgent: (userAgent || '').slice(0, 240) || null
    }
  });

  return { rawToken, csrfToken, expiresAt };
}

export async function authenticateLocalUser(params: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || !verifyPassword(params.password, user.passwordHash)) {
    await logAuditEvent({
      actor: { email, displayName: email, role: 'UNKNOWN', ipAddress: params.ipAddress },
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'SESSION',
      metadata: { reason: 'Invalid credentials' }
    });
    const err: any = new Error('Invalid email or password.');
    err.statusCode = 401;
    throw err;
  }

  if (!user.isActive) {
    await logAuditEvent({
      actor: { userId: user.id, email: user.email, displayName: user.displayName, role: user.role, ipAddress: params.ipAddress },
      action: 'AUTH_LOGIN_BLOCKED',
      entityType: 'SESSION',
      metadata: { reason: 'Account deactivated' }
    });
    const err: any = new Error('Your account has been deactivated. Contact an Administrator.');
    err.statusCode = 403;
    throw err;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() }
  });

  const session = await createSession(user.id, params.ipAddress, params.userAgent);

  await logAuditEvent({
    actor: { userId: user.id, email: user.email, displayName: user.displayName, role: user.role, ipAddress: params.ipAddress },
    action: 'AUTH_LOGIN_SUCCESS',
    entityType: 'SESSION',
    metadata: { authProvider: user.authProvider, expiresAt: session.expiresAt.toISOString() }
  });

  return { user: toSafeUser({ ...user, lastLoginAt: new Date() }), ...session };
}

export async function resolveSession(rawToken: string) {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);
  const session = await prisma.userSession.findUnique({
    where: { tokenHash },
    include: { user: true }
  });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;
  if (!session.user.isActive) return null;

  return {
    sessionId: session.id,
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    user: toSafeUser(session.user)
  };
}

export async function revokeSession(rawToken: string, actor?: AuditActor) {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  const existing = await prisma.userSession.findUnique({ where: { tokenHash } });
  if (existing && !existing.revokedAt) {
    await prisma.userSession.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() }
    });
  }
  if (actor) {
    await logAuditEvent({
      actor,
      action: 'AUTH_LOGOUT',
      entityType: 'SESSION',
      entityId: existing?.id || null
    });
  }
}

export async function listUsers() {
  const users = await prisma.user.findMany({ orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }] });
  return users.map(toSafeUser);
}

export async function createUserByAdmin(
  actor: AuditActor,
  params: { email: string; displayName: string; password: string; role: UserRole }
) {
  const email = params.email.trim().toLowerCase();
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) {
    const err: any = new Error(`A user with email "${email}" already exists.`);
    err.statusCode = 409;
    throw err;
  }

  const created = await prisma.$transaction(async tx => {
    const u = await tx.user.create({
      data: {
        email,
        displayName: params.displayName.trim(),
        passwordHash: hashPassword(params.password),
        role: params.role,
        isActive: true,
        authProvider: 'LOCAL'
      }
    });
    return u;
  });

  await logAuditEvent({
    actor,
    action: 'USER_CREATED',
    entityType: 'USER',
    entityId: created.id,
    newValue: { email: created.email, displayName: created.displayName, role: created.role, isActive: created.isActive }
  });

  return toSafeUser(created);
}

export async function updateUserByAdmin(
  actor: AuditActor,
  userId: string,
  params: { displayName?: string; role?: UserRole; isActive?: boolean; newPassword?: string }
) {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    const err: any = new Error('User not found.');
    err.statusCode = 404;
    throw err;
  }

  // Prevent locking out the last active administrator
  if (
    existing.role === 'ADMINISTRATOR' &&
    existing.isActive &&
    ((params.role && params.role !== 'ADMINISTRATOR') || params.isActive === false)
  ) {
    const otherAdmins = await prisma.user.count({
      where: { role: 'ADMINISTRATOR', isActive: true, id: { not: existing.id } }
    });
    if (otherAdmins === 0) {
      const err: any = new Error('Cannot demote or deactivate the last active Administrator.');
      err.statusCode = 400;
      throw err;
    }
  }

  const updated = await prisma.$transaction(async tx => {
    const u = await tx.user.update({
      where: { id: userId },
      data: {
        displayName: params.displayName?.trim() || existing.displayName,
        role: params.role || existing.role,
        isActive: params.isActive !== undefined ? params.isActive : existing.isActive,
        passwordHash: params.newPassword ? hashPassword(params.newPassword) : existing.passwordHash
      }
    });

    // Revoke active sessions immediately if deactivated or password reset
    if (params.isActive === false || params.newPassword) {
      await tx.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    }
    return u;
  });

  await logAuditEvent({
    actor,
    action: existing.role !== updated.role ? 'USER_ROLE_CHANGED' : params.newPassword ? 'USER_PASSWORD_RESET' : 'USER_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    previousValue: { displayName: existing.displayName, role: existing.role, isActive: existing.isActive },
    newValue: { displayName: updated.displayName, role: updated.role, isActive: updated.isActive, passwordReset: Boolean(params.newPassword) }
  });

  return toSafeUser(updated);
}

export async function updateSecurityPolicy(
  actor: AuditActor,
  params: {
    preventSelfApproval?: boolean;
    requireCommentOnReject?: boolean;
    requireCommentOnChanges?: boolean;
    sessionTtlMinutes?: number;
  }
) {
  const previous = await getOrCreateSecurityPolicy();
  const updated = await prisma.securityPolicy.update({
    where: { id: 'default' },
    data: {
      preventSelfApproval: params.preventSelfApproval ?? previous.preventSelfApproval,
      requireCommentOnReject: params.requireCommentOnReject ?? previous.requireCommentOnReject,
      requireCommentOnChanges: params.requireCommentOnChanges ?? previous.requireCommentOnChanges,
      sessionTtlMinutes: params.sessionTtlMinutes ?? previous.sessionTtlMinutes,
      updatedByUserId: actor.userId || null
    }
  });

  await logAuditEvent({
    actor,
    action: 'SECURITY_POLICY_UPDATED',
    entityType: 'SECURITY_POLICY',
    entityId: 'default',
    previousValue: {
      preventSelfApproval: previous.preventSelfApproval,
      requireCommentOnReject: previous.requireCommentOnReject,
      requireCommentOnChanges: previous.requireCommentOnChanges,
      sessionTtlMinutes: previous.sessionTtlMinutes
    },
    newValue: {
      preventSelfApproval: updated.preventSelfApproval,
      requireCommentOnReject: updated.requireCommentOnReject,
      requireCommentOnChanges: updated.requireCommentOnChanges,
      sessionTtlMinutes: updated.sessionTtlMinutes
    }
  });

  return updated;
}
