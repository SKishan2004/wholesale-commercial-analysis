import crypto from 'crypto';
import { prisma } from '../db/prismaClient';
import { calculateMultiCarrierSimulation } from '../calculation/calculationEngine';
import { getDefaultReportingCurrency } from '../config/currencyConfig';
import { AuditActor, logAuditEvent } from './auditService';
import { getOrCreateSecurityPolicy } from './authService';

export const APPROVAL_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'CHANGES_REQUESTED'
] as const;

export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export interface SubmitApprovalCarrier {
  carrierName: string;
  outgoingShare: number;
  incomingShare: number;
  incomingRevenueRate: number;
  outgoingCostRate: number;
}

export interface CreateApprovalRequestInput {
  scenarioRefId?: string;
  scenarioName: string;
  sourceSimulationName?: string;
  destinationCountry?: string;
  destinationOperator?: string;
  assignedApproverId?: string | null;
  submissionNotes?: string;
  baselineVarianceProfit?: number | null;
  currency?: string;
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingRevenueRate: number;
  carriers: SubmitApprovalCarrier[];
  submitImmediately?: boolean;
}

function computeSnapshotHash(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function formatRequestDTO(r: any) {
  let carriers: any[] = [];
  try {
    carriers = JSON.parse(r.frozenCarriersJson || '[]');
  } catch {
    carriers = [];
  }

  const refDate = r.submittedAt || r.createdAt;
  const endDate = r.decidedAt || new Date();
  const ageingHours = Math.max(0, Number(((endDate.getTime() - new Date(refDate).getTime()) / 3_600_000).toFixed(1)));
  const ageingDays = Number((ageingHours / 24).toFixed(1));

  return {
    id: r.id,
    scenarioRefId: r.scenarioRefId,
    scenarioName: r.scenarioName,
    sourceSimulationName: r.sourceSimulationName,
    destinationCountry: r.destinationCountry,
    destinationOperator: r.destinationOperator,
    version: r.version,
    parentRequestId: r.parentRequestId,
    status: r.status as ApprovalStatus,
    submittedByUserId: r.submittedByUserId,
    submittedByName: r.submittedByName,
    submittedByRole: r.submittedByRole,
    assignedApproverId: r.assignedApproverId,
    assignedApproverName: r.assignedApproverName,
    reviewedByUserId: r.reviewedByUserId,
    reviewedByName: r.reviewedByName,
    reviewedByRole: r.reviewedByRole,
    submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
    reviewStartedAt: r.reviewStartedAt ? r.reviewStartedAt.toISOString() : null,
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    decisionComment: r.decisionComment,
    submissionNotes: r.submissionNotes,
    snapshotHash: r.snapshotHash,
    outgoingMinutes: r.outgoingMinutes,
    incomingMinutes: r.incomingMinutes,
    outgoingRevenueRate: r.outgoingRevenueRate,
    totalIncomingRevenue: r.totalIncomingRevenue,
    totalSubscriberRevenue: r.totalSubscriberRevenue,
    totalRevenue: r.totalRevenue,
    totalWholesaleCost: r.totalWholesaleCost,
    netProfit: r.netProfit,
    profitMarginPct: r.profitMarginPct,
    baselineVarianceProfit: r.baselineVarianceProfit,
    currency: r.currency,
    carriers,
    approvedDecisionId: r.approvedDecisionId,
    ageingHours,
    ageingDays,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    events: (r.events || []).map((ev: any) => ({
      ...ev,
      createdAt: ev.createdAt.toISOString()
    }))
  };
}

export async function createOrSubmitApprovalRequest(actor: AuditActor, input: CreateApprovalRequestInput) {
  if (!input.carriers || input.carriers.length === 0) {
    const err: any = new Error('At least one destination operator allocation is required.');
    err.statusCode = 400;
    throw err;
  }

  let assignedApproverName: string | null = null;
  if (input.assignedApproverId) {
    const approver = await prisma.user.findUnique({ where: { id: input.assignedApproverId } });
    if (!approver || !approver.isActive) {
      const err: any = new Error('Assigned approver account not found or inactive.');
      err.statusCode = 400;
      throw err;
    }
    assignedApproverName = approver.displayName;
  }

  const calculated = calculateMultiCarrierSimulation({
    name: input.scenarioName,
    destinationCountry: input.destinationCountry,
    destinationOperator: input.destinationOperator,
    outgoingMinutes: input.outgoingMinutes,
    incomingMinutes: input.incomingMinutes,
    outgoingRevenueRate: input.outgoingRevenueRate,
    carriers: input.carriers
  });

  const frozenCarriers = calculated.carrierResults;
  const currency = input.currency || getDefaultReportingCurrency();
  const snapshotHash = computeSnapshotHash({
    scenarioName: input.scenarioName,
    destinationCountry: input.destinationCountry || null,
    destinationOperator: input.destinationOperator || null,
    outgoingMinutes: calculated.outgoingMinutes,
    incomingMinutes: calculated.incomingMinutes,
    outgoingRevenueRate: calculated.outgoingRevenueRate,
    carriers: frozenCarriers,
    currency
  });

  const initialStatus: ApprovalStatus = input.submitImmediately ? 'SUBMITTED' : 'DRAFT';
  const now = new Date();

  const created = await prisma.$transaction(async tx => {
    const reqRec = await tx.approvalRequest.create({
      data: {
        scenarioRefId: input.scenarioRefId || null,
        scenarioName: input.scenarioName.trim(),
        sourceSimulationName: input.sourceSimulationName || input.scenarioName,
        destinationCountry: input.destinationCountry ? input.destinationCountry.toUpperCase() : null,
        destinationOperator: input.destinationOperator || null,
        version: 1,
        status: initialStatus,
        submittedByUserId: actor.userId || actor.email,
        submittedByName: actor.displayName,
        submittedByRole: actor.role,
        assignedApproverId: input.assignedApproverId || null,
        assignedApproverName,
        submittedAt: input.submitImmediately ? now : null,
        submissionNotes: input.submissionNotes || null,
        snapshotHash,
        outgoingMinutes: calculated.outgoingMinutes,
        incomingMinutes: calculated.incomingMinutes,
        outgoingRevenueRate: calculated.outgoingRevenueRate,
        totalIncomingRevenue: calculated.totals.totalIncomingRevenue,
        totalSubscriberRevenue: calculated.totals.totalSubscriberRevenue,
        totalRevenue: calculated.totals.totalRevenue,
        totalWholesaleCost: calculated.totals.totalWholesaleCost,
        netProfit: calculated.totals.netProfit,
        profitMarginPct: calculated.totals.profitMarginPct,
        baselineVarianceProfit: input.baselineVarianceProfit ?? null,
        currency,
        frozenCarriersJson: JSON.stringify(frozenCarriers)
      }
    });

    await tx.approvalEvent.create({
      data: {
        requestId: reqRec.id,
        action: input.submitImmediately ? 'SUBMITTED' : 'CREATED',
        fromStatus: null,
        toStatus: initialStatus,
        actorUserId: actor.userId || actor.email,
        actorName: actor.displayName,
        actorRole: actor.role,
        comment: input.submissionNotes || (input.submitImmediately ? 'Submitted scenario snapshot for approval.' : 'Created draft approval request.'),
        version: 1
      }
    });

    return tx.approvalRequest.findUnique({
      where: { id: reqRec.id },
      include: { events: { orderBy: { createdAt: 'asc' } } }
    });
  });

  await logAuditEvent({
    actor,
    action: input.submitImmediately ? 'APPROVAL_SUBMITTED' : 'APPROVAL_DRAFT_CREATED',
    entityType: 'APPROVAL_REQUEST',
    entityId: created!.id,
    entityVersion: 1,
    newValue: {
      scenarioName: created!.scenarioName,
      status: created!.status,
      netProfit: created!.netProfit,
      profitMarginPct: created!.profitMarginPct,
      snapshotHash
    }
  });

  return formatRequestDTO(created!);
}

export async function listApprovalRequests(params: {
  status?: string;
  country?: string;
  operator?: string;
  owner?: string;
  fromDate?: string;
  toDate?: string;
}) {
  const where: any = {};
  if (params.status && params.status !== 'ALL') where.status = params.status;
  if (params.country && params.country !== 'ALL') where.destinationCountry = params.country.toUpperCase();
  if (params.operator && params.operator.trim()) {
    where.destinationOperator = { contains: params.operator.trim() };
  }
  if (params.owner && params.owner.trim()) {
    where.submittedByName = { contains: params.owner.trim() };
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

  const [allForSummary, filteredRows, approvers] = await Promise.all([
    prisma.approvalRequest.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.approvalRequest.findMany({
      where,
      include: { events: { orderBy: { createdAt: 'asc' } } },
      orderBy: { updatedAt: 'desc' }
    }),
    prisma.user.findMany({
      where: { isActive: true, role: { in: ['APPROVER', 'ADMINISTRATOR'] } },
      select: { id: true, displayName: true, email: true, role: true }
    })
  ]);

  const counts = {
    total: allForSummary.length,
    draft: 0,
    submitted: 0,
    underReview: 0,
    approved: 0,
    rejected: 0,
    changesRequested: 0,
    pending: 0
  };
  let pendingAgeSum = 0;
  let pendingAgeCount = 0;

  for (const r of allForSummary) {
    if (r.status === 'DRAFT') counts.draft++;
    else if (r.status === 'SUBMITTED') {
      counts.submitted++;
      counts.pending++;
    } else if (r.status === 'UNDER_REVIEW') {
      counts.underReview++;
      counts.pending++;
    } else if (r.status === 'APPROVED') counts.approved++;
    else if (r.status === 'REJECTED') counts.rejected++;
    else if (r.status === 'CHANGES_REQUESTED') counts.changesRequested++;

    if (r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW') {
      const start = (r.submittedAt || r.createdAt).getTime();
      pendingAgeSum += (Date.now() - start) / 3_600_000;
      pendingAgeCount++;
    }
  }

  const countries = Array.from(new Set(allForSummary.map(r => r.destinationCountry).filter(Boolean))).sort() as string[];
  const owners = Array.from(new Set(allForSummary.map(r => r.submittedByName))).sort();

  return {
    summary: {
      ...counts,
      avgPendingAgeingHours: pendingAgeCount > 0 ? Number((pendingAgeSum / pendingAgeCount).toFixed(1)) : 0
    },
    filterOptions: { countries, owners },
    availableApprovers: approvers,
    requests: filteredRows.map(formatRequestDTO)
  };
}

export async function getApprovalRequestById(id: string) {
  const row = await prisma.approvalRequest.findUnique({
    where: { id },
    include: { events: { orderBy: { createdAt: 'asc' } } }
  });
  return row ? formatRequestDTO(row) : null;
}

export async function submitDraftApprovalRequest(actor: AuditActor, id: string, comment?: string) {
  const existing = await prisma.approvalRequest.findUnique({ where: { id } });
  if (!existing) {
    const err: any = new Error('Approval request not found.');
    err.statusCode = 404;
    throw err;
  }
  if (existing.status !== 'DRAFT' && existing.status !== 'CHANGES_REQUESTED') {
    const err: any = new Error(`Only DRAFT or CHANGES_REQUESTED scenarios can be submitted (current: ${existing.status}).`);
    err.statusCode = 400;
    throw err;
  }

  const updated = await prisma.$transaction(async tx => {
    const u = await tx.approvalRequest.update({
      where: { id },
      data: {
        status: 'SUBMITTED',
        submittedAt: new Date(),
        submissionNotes: comment || existing.submissionNotes
      }
    });
    await tx.approvalEvent.create({
      data: {
        requestId: id,
        action: 'SUBMITTED',
        fromStatus: existing.status,
        toStatus: 'SUBMITTED',
        actorUserId: actor.userId || actor.email,
        actorName: actor.displayName,
        actorRole: actor.role,
        comment: comment || 'Submitted for approver review.',
        version: existing.version
      }
    });
    return tx.approvalRequest.findUnique({ where: { id }, include: { events: { orderBy: { createdAt: 'asc' } } } });
  });

  await logAuditEvent({
    actor,
    action: 'APPROVAL_SUBMITTED',
    entityType: 'APPROVAL_REQUEST',
    entityId: id,
    entityVersion: existing.version,
    previousValue: { status: existing.status },
    newValue: { status: 'SUBMITTED' }
  });

  return formatRequestDTO(updated!);
}

export async function performApprovalDecision(
  actor: AuditActor,
  id: string,
  action: 'START_REVIEW' | 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES',
  comment?: string
) {
  const policy = await getOrCreateSecurityPolicy();
  const existing = await prisma.approvalRequest.findUnique({ where: { id } });
  if (!existing) {
    const err: any = new Error('Approval request not found.');
    err.statusCode = 404;
    throw err;
  }

  if (existing.status !== 'SUBMITTED' && existing.status !== 'UNDER_REVIEW') {
    const err: any = new Error(`Cannot perform "${action}" when request status is "${existing.status}".`);
    err.statusCode = 400;
    throw err;
  }

  // Separation of duties: prevent self-approval when policy is enabled
  if (
    policy.preventSelfApproval &&
    (action === 'APPROVE' || action === 'REJECT' || action === 'REQUEST_CHANGES') &&
    existing.submittedByUserId === (actor.userId || actor.email)
  ) {
    await logAuditEvent({
      actor,
      action: 'APPROVAL_SELF_APPROVAL_BLOCKED',
      entityType: 'APPROVAL_REQUEST',
      entityId: id,
      entityVersion: existing.version,
      metadata: { attemptedAction: action }
    });
    const err: any = new Error('Separation of Duties policy prevents approving, rejecting, or deciding on your own submitted scenario.');
    err.statusCode = 403;
    throw err;
  }

  const trimmedComment = (comment || '').trim();
  if (action === 'REJECT' && policy.requireCommentOnReject && !trimmedComment) {
    const err: any = new Error('A comment explaining the reason is required when rejecting a scenario.');
    err.statusCode = 400;
    throw err;
  }
  if (action === 'REQUEST_CHANGES' && policy.requireCommentOnChanges && !trimmedComment) {
    const err: any = new Error('A comment specifying required revisions is required when requesting changes.');
    err.statusCode = 400;
    throw err;
  }

  const nextStatus: ApprovalStatus =
    action === 'START_REVIEW'
      ? 'UNDER_REVIEW'
      : action === 'APPROVE'
        ? 'APPROVED'
        : action === 'REJECT'
          ? 'REJECTED'
          : 'CHANGES_REQUESTED';

  const eventAction = action === 'START_REVIEW' ? 'REVIEW_STARTED' : action === 'REQUEST_CHANGES' ? 'CHANGES_REQUESTED' : action === 'APPROVE' ? 'APPROVED' : 'REJECTED';

  const updated = await prisma.$transaction(async tx => {
    let approvedDecisionId: string | null = existing.approvedDecisionId;

    // Preserve seamless integration with existing ApprovedCommercialDecision history & PDF exports
    if (action === 'APPROVE') {
      const frozenCarriers: any[] = JSON.parse(existing.frozenCarriersJson || '[]');
      const approved = await tx.approvedCommercialDecision.create({
        data: {
          scenarioId: existing.scenarioRefId || existing.id,
          scenarioName: `${existing.scenarioName} (v${existing.version})`,
          sourceSimulationName: existing.sourceSimulationName || 'Approval Workflow',
          status: 'Approved',
          approvalTimestamp: new Date(),
          outgoingMinutes: existing.outgoingMinutes,
          incomingMinutes: existing.incomingMinutes,
          outgoingRevenueRate: existing.outgoingRevenueRate,
          totalIncomingTraffic: frozenCarriers.reduce((s, c) => s + (c.calculatedIncomingTraffic || 0), 0),
          totalOutgoingTraffic: frozenCarriers.reduce((s, c) => s + (c.calculatedOutgoingTraffic || 0), 0),
          totalIncomingRevenue: existing.totalIncomingRevenue,
          totalSubscriberRevenue: existing.totalSubscriberRevenue,
          totalRevenue: existing.totalRevenue,
          totalWholesaleCost: existing.totalWholesaleCost,
          netProfit: existing.netProfit,
          profitMarginPct: existing.profitMarginPct,
          carrierAllocations: {
            create: frozenCarriers.map(c => ({
              carrierName: c.carrierName,
              outgoingSharePct: c.outgoingSharePct,
              incomingSharePct: c.incomingSharePct,
              incomingRevenueRate: c.incomingRevenueRate,
              outgoingCostRate: c.outgoingCostRate,
              calculatedOutgoingTraffic: c.calculatedOutgoingTraffic,
              calculatedIncomingTraffic: c.calculatedIncomingTraffic,
              incomingRevenue: c.incomingRevenue,
              subscriberRevenue: c.subscriberRevenue,
              totalRevenue: c.totalRevenue,
              wholesaleCost: c.wholesaleCost,
              netProfit: c.netProfit,
              profitMarginPct: c.profitMarginPct
            }))
          }
        }
      });
      approvedDecisionId = approved.id;
    }

    await tx.approvalRequest.update({
      where: { id },
      data: {
        status: nextStatus,
        reviewedByUserId: actor.userId || actor.email,
        reviewedByName: actor.displayName,
        reviewedByRole: actor.role,
        reviewStartedAt: action === 'START_REVIEW' ? new Date() : existing.reviewStartedAt || new Date(),
        decidedAt: action === 'START_REVIEW' ? null : new Date(),
        decisionComment: trimmedComment || existing.decisionComment,
        approvedDecisionId
      }
    });

    await tx.approvalEvent.create({
      data: {
        requestId: id,
        action: eventAction,
        fromStatus: existing.status,
        toStatus: nextStatus,
        actorUserId: actor.userId || actor.email,
        actorName: actor.displayName,
        actorRole: actor.role,
        comment: trimmedComment || null,
        version: existing.version
      }
    });

    return tx.approvalRequest.findUnique({ where: { id }, include: { events: { orderBy: { createdAt: 'asc' } } } });
  });

  await logAuditEvent({
    actor,
    action: `APPROVAL_${eventAction}`,
    entityType: 'APPROVAL_REQUEST',
    entityId: id,
    entityVersion: existing.version,
    previousValue: { status: existing.status },
    newValue: { status: nextStatus, comment: trimmedComment || null, approvedDecisionId: updated!.approvedDecisionId }
  });

  return formatRequestDTO(updated!);
}

/**
 * Preserves the exact previous version untouched and clones a new editable DRAFT version (v+1).
 */
export async function createNewVersionFromRequest(
  actor: AuditActor,
  id: string,
  overrides?: {
    outgoingMinutes?: number;
    incomingMinutes?: number;
    outgoingRevenueRate?: number;
    carriers?: SubmitApprovalCarrier[];
    submissionNotes?: string;
    submitImmediately?: boolean;
  }
) {
  const existing = await prisma.approvalRequest.findUnique({ where: { id } });
  if (!existing) {
    const err: any = new Error('Approval request not found.');
    err.statusCode = 404;
    throw err;
  }

  const oldCarriers: any[] = JSON.parse(existing.frozenCarriersJson || '[]');
  const carriersToUse: SubmitApprovalCarrier[] =
    overrides?.carriers && overrides.carriers.length > 0
      ? overrides.carriers
      : oldCarriers.map(c => ({
          carrierName: c.carrierName,
          outgoingShare: c.outgoingSharePct,
          incomingShare: c.incomingSharePct,
          incomingRevenueRate: c.incomingRevenueRate,
          outgoingCostRate: c.outgoingCostRate
        }));

  const calculated = calculateMultiCarrierSimulation({
    name: existing.scenarioName,
    destinationCountry: existing.destinationCountry || undefined,
    destinationOperator: existing.destinationOperator || undefined,
    outgoingMinutes: overrides?.outgoingMinutes ?? existing.outgoingMinutes,
    incomingMinutes: overrides?.incomingMinutes ?? existing.incomingMinutes,
    outgoingRevenueRate: overrides?.outgoingRevenueRate ?? existing.outgoingRevenueRate,
    carriers: carriersToUse
  });

  const nextVersion = existing.version + 1;
  const nextStatus: ApprovalStatus = overrides?.submitImmediately ? 'SUBMITTED' : 'DRAFT';
  const snapshotHash = computeSnapshotHash({
    scenarioName: existing.scenarioName,
    version: nextVersion,
    outgoingMinutes: calculated.outgoingMinutes,
    incomingMinutes: calculated.incomingMinutes,
    outgoingRevenueRate: calculated.outgoingRevenueRate,
    carriers: calculated.carrierResults
  });

  const created = await prisma.$transaction(async tx => {
    const rec = await tx.approvalRequest.create({
      data: {
        scenarioRefId: existing.scenarioRefId,
        scenarioName: existing.scenarioName,
        sourceSimulationName: existing.sourceSimulationName,
        destinationCountry: existing.destinationCountry,
        destinationOperator: existing.destinationOperator,
        version: nextVersion,
        parentRequestId: existing.id,
        status: nextStatus,
        submittedByUserId: actor.userId || actor.email,
        submittedByName: actor.displayName,
        submittedByRole: actor.role,
        assignedApproverId: existing.assignedApproverId,
        assignedApproverName: existing.assignedApproverName,
        submittedAt: overrides?.submitImmediately ? new Date() : null,
        submissionNotes: overrides?.submissionNotes || `Revised version v${nextVersion} based on v${existing.version}.`,
        snapshotHash,
        outgoingMinutes: calculated.outgoingMinutes,
        incomingMinutes: calculated.incomingMinutes,
        outgoingRevenueRate: calculated.outgoingRevenueRate,
        totalIncomingRevenue: calculated.totals.totalIncomingRevenue,
        totalSubscriberRevenue: calculated.totals.totalSubscriberRevenue,
        totalRevenue: calculated.totals.totalRevenue,
        totalWholesaleCost: calculated.totals.totalWholesaleCost,
        netProfit: calculated.totals.netProfit,
        profitMarginPct: calculated.totals.profitMarginPct,
        baselineVarianceProfit: calculated.totals.netProfit - existing.netProfit,
        currency: existing.currency,
        frozenCarriersJson: JSON.stringify(calculated.carrierResults)
      }
    });

    await tx.approvalEvent.create({
      data: {
        requestId: rec.id,
        action: 'NEW_VERSION',
        fromStatus: existing.status,
        toStatus: nextStatus,
        actorUserId: actor.userId || actor.email,
        actorName: actor.displayName,
        actorRole: actor.role,
        comment: overrides?.submissionNotes || `Cloned new version v${nextVersion} from v${existing.version} (previous snapshot preserved).`,
        version: nextVersion
      }
    });

    return tx.approvalRequest.findUnique({ where: { id: rec.id }, include: { events: { orderBy: { createdAt: 'asc' } } } });
  });

  await logAuditEvent({
    actor,
    action: 'APPROVAL_NEW_VERSION',
    entityType: 'APPROVAL_REQUEST',
    entityId: created!.id,
    entityVersion: nextVersion,
    previousValue: { parentRequestId: existing.id, version: existing.version, netProfit: existing.netProfit },
    newValue: { version: nextVersion, status: nextStatus, netProfit: created!.netProfit, snapshotHash }
  });

  return formatRequestDTO(created!);
}
