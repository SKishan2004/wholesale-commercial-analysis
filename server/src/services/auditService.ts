import { prisma } from '../db/prismaClient';
import { redactSensitive } from '../security/securityMiddleware';

export interface AuditActor {
  userId?: string | null;
  email: string;
  displayName: string;
  role: string;
  ipAddress?: string | null;
}

export interface LogAuditParams {
  actor: AuditActor;
  action: string;
  entityType: string;
  entityId?: string | null;
  entityVersion?: number | null;
  previousValue?: unknown;
  newValue?: unknown;
  metadata?: unknown;
}

/**
 * Append-only audit log writer. Never exposes update or delete operations.
 */
export async function logAuditEvent(params: LogAuditParams) {
  try {
    return await prisma.auditEvent.create({
      data: {
        actorUserId: params.actor.userId || null,
        actorEmail: params.actor.email,
        actorName: params.actor.displayName,
        actorRole: params.actor.role,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId || null,
        entityVersion: params.entityVersion ?? null,
        previousValueJson: params.previousValue !== undefined ? JSON.stringify(redactSensitive(params.previousValue)) : null,
        newValueJson: params.newValue !== undefined ? JSON.stringify(redactSensitive(params.newValue)) : null,
        metadataJson: params.metadata !== undefined ? JSON.stringify(redactSensitive(params.metadata)) : null,
        ipAddress: params.actor.ipAddress || null
      }
    });
  } catch (err) {
    console.error('⚠️ Failed to write AuditEvent:', (err as Error)?.message);
    return null;
  }
}

export async function queryAuditEvents(params: {
  search?: string;
  action?: string;
  entityType?: string;
  actorEmail?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(200, Math.max(1, Number(params.limit || 25)));
  const skip = (page - 1) * limit;

  const where: any = {};
  if (params.action && params.action !== 'ALL') where.action = params.action;
  if (params.entityType && params.entityType !== 'ALL') where.entityType = params.entityType;
  if (params.actorEmail && params.actorEmail.trim()) {
    where.actorEmail = { contains: params.actorEmail.trim() };
  }
  if (params.fromDate || params.toDate) {
    where.createdAt = {};
    if (params.fromDate) where.createdAt.gte = new Date(params.fromDate);
    if (params.toDate) {
      const end = new Date(params.toDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }
  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    where.OR = [
      { action: { contains: q } },
      { entityType: { contains: q } },
      { entityId: { contains: q } },
      { actorEmail: { contains: q } },
      { actorName: { contains: q } },
      { metadataJson: { contains: q } }
    ];
  }

  const [total, events, distinctActions, distinctTypes] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit
    }),
    prisma.auditEvent.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
    prisma.auditEvent.findMany({ distinct: ['entityType'], select: { entityType: true }, orderBy: { entityType: 'asc' } })
  ]);

  const safeParse = (s: string | null) => {
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch {
      return s;
    }
  };

  return {
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    filterOptions: {
      actions: distinctActions.map(a => a.action),
      entityTypes: distinctTypes.map(t => t.entityType)
    },
    events: events.map(e => ({
      id: e.id,
      actorUserId: e.actorUserId,
      actorEmail: e.actorEmail,
      actorName: e.actorName,
      actorRole: e.actorRole,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      entityVersion: e.entityVersion,
      previousValue: safeParse(e.previousValueJson),
      newValue: safeParse(e.newValueJson),
      metadata: safeParse(e.metadataJson),
      ipAddress: e.ipAddress,
      createdAt: e.createdAt.toISOString()
    }))
  };
}
