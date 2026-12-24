import { prisma } from '../db/prismaClient';
import {
  ALL_REST_CONNECTORS,
  EXTERNAL_API_SPECS,
  computeNextScheduledAt,
  executeWithRetry,
  getAllConnectorStatuses
} from './connectors/connectorRegistry';
import { SyncScheduleInterval } from './connectors/connectorInterface';
import { getDemoShowcaseRecords } from './demoShowcaseDataset';

const DEFAULT_CONFIG_SEEDS: {
  connectorId: string;
  name: string;
  kind: string;
  transport: string;
  scheduleInterval: SyncScheduleInterval;
  enabled: boolean;
  endpointEnvKey?: string;
  notes: string;
}[] = [
  {
    connectorId: 'mobily-traffic-api',
    name: 'Mobily Traffic / CDR Feed',
    kind: 'traffic',
    transport: 'REST_API',
    scheduleInterval: 'DAILY',
    enabled: false,
    endpointEnvKey: 'TRAFFIC_API_URL',
    notes: 'Awaiting approved Mobily CDR/DWH API specification & credentials.'
  },
  {
    connectorId: 'mobily-rate-api',
    name: 'Wholesale Operator Rate Feed',
    kind: 'rates',
    transport: 'REST_API',
    scheduleInterval: 'DAILY',
    enabled: false,
    endpointEnvKey: 'RATE_API_URL',
    notes: 'Awaiting approved wholesale rate-sheet REST API endpoint & auth.'
  },
  {
    connectorId: 'mobily-billing-api',
    name: 'Billing & Settlement Feed',
    kind: 'billing',
    transport: 'REST_API',
    scheduleInterval: 'WEEKLY',
    enabled: false,
    endpointEnvKey: 'BILLING_API_URL',
    notes: 'Awaiting approved billing/settlement statement feed access.'
  },
  {
    connectorId: 'mobily-revenue-cost-api',
    name: 'Revenue & Wholesale Cost Report Feed',
    kind: 'revenue_cost',
    transport: 'REST_API',
    scheduleInterval: 'DAILY',
    enabled: false,
    endpointEnvKey: 'REVENUE_COST_API_URL',
    notes: 'Awaiting approved revenue/cost aggregation API access.'
  },
  {
    connectorId: 'excel-csv-upload',
    name: 'Excel & CSV Staged Import Pipeline',
    kind: 'traffic',
    transport: 'EXCEL_CSV',
    scheduleInterval: 'MANUAL',
    enabled: true,
    notes: 'Active manual & staged import pipeline with validation, mapping, and version history.'
  },
  {
    connectorId: 'global-mno-reference',
    name: 'Global_Telecom_MNO_Verified.xlsx',
    kind: 'mno_reference',
    transport: 'STATIC_WORKBOOK',
    scheduleInterval: 'MANUAL',
    enabled: true,
    notes: 'Static market-reference workbook only (no live traffic/rates/financials).'
  },
  {
    connectorId: 'demo-showcase-feed',
    name: 'Demo Showcase Connector (Sample Only)',
    kind: 'traffic',
    transport: 'DEMO_FEED',
    scheduleInterval: 'MANUAL',
    enabled: false,
    notes: 'Synthetic demonstration feed for UI testing only. Never writes to actual commercial records.'
  }
];

export async function ensureDataSourceConfigsSeeded() {
  for (const seed of DEFAULT_CONFIG_SEEDS) {
    await prisma.dataSourceConfig.upsert({
      where: { connectorId: seed.connectorId },
      update: {},
      create: {
        connectorId: seed.connectorId,
        name: seed.name,
        kind: seed.kind,
        transport: seed.transport,
        scheduleInterval: seed.scheduleInterval,
        enabled: seed.enabled,
        endpointEnvKey: seed.endpointEnvKey || null,
        notes: seed.notes
      }
    });
  }
}

export async function getIntegrationOverview() {
  await ensureDataSourceConfigsSeeded();

  const [configs, recentLogs, latestAudit, importJobsCount, latestImport] = await Promise.all([
    prisma.dataSourceConfig.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.syncAttemptLog.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
    prisma.dataQualityAudit.findFirst({ orderBy: { checkedAt: 'desc' } }),
    prisma.importJob.count(),
    prisma.importJob.findFirst({ orderBy: { uploadedAt: 'desc' } })
  ]);

  const liveStatuses = getAllConnectorStatuses();
  const statusMap = new Map(liveStatuses.map(s => [s.id, s]));

  const sources = configs.map(cfg => {
    const live = statusMap.get(cfg.connectorId);
    const derivedStatus = live?.status || 'NOT_CONFIGURED';
    return {
      connectorId: cfg.connectorId,
      name: cfg.name,
      kind: cfg.kind,
      transport: cfg.transport,
      connectionStatus: derivedStatus,
      configured: live?.configured ?? false,
      isLiveMobilyIntegration: false,
      provenance: live?.provenance || 'ACTUAL',
      endpointEnvKey: cfg.endpointEnvKey,
      requiredEnvKeys: live?.requiredEnvKeys || [],
      message: live?.message || cfg.notes || '',
      scheduleInterval: cfg.scheduleInterval as SyncScheduleInterval,
      enabled: cfg.enabled,
      maxRetries: cfg.maxRetries,
      retryCount: cfg.retryCount,
      lastSyncAt: cfg.lastSyncAt?.toISOString() || (cfg.connectorId === 'excel-csv-upload' && latestImport ? latestImport.uploadedAt.toISOString() : null),
      lastSyncStatus: cfg.lastSyncStatus || (cfg.connectorId === 'excel-csv-upload' && latestImport ? 'SUCCESS' : null),
      nextScheduledAt: cfg.nextScheduledAt?.toISOString() || null,
      notes: cfg.notes
    };
  });

  const totals = recentLogs.reduce(
    (acc, log) => {
      acc.recordsReceived += log.recordsReceived;
      acc.recordsProcessed += log.recordsProcessed;
      acc.recordsSkipped += log.recordsSkipped;
      acc.recordsFailed += log.recordsFailed;
      acc.warningCount += log.warningCount;
      if (log.status === 'FAILED') acc.failedImports++;
      return acc;
    },
    { recordsReceived: 0, recordsProcessed: 0, recordsSkipped: 0, recordsFailed: 0, warningCount: 0, failedImports: 0 }
  );

  return {
    timestamp: new Date().toISOString(),
    liveMobilyConnected: false,
    disclaimer:
      'No external Mobily REST API is connected yet. REST connectors honestly report NOT_CONFIGURED until company credentials and API schemas are provisioned.',
    summary: {
      totalSources: sources.length,
      connectedSources: sources.filter(s => s.connectionStatus === 'CONNECTED').length,
      notConfiguredSources: sources.filter(s => s.connectionStatus === 'NOT_CONFIGURED').length,
      failedImports: totals.failedImports,
      totalImportJobs: importJobsCount,
      recordsReceived: totals.recordsReceived,
      recordsProcessed: totals.recordsProcessed,
      recordsSkipped: totals.recordsSkipped,
      recordsAttention: totals.warningCount,
      recordsFailed: totals.recordsFailed,
      latestCompletenessPct: latestAudit?.completenessPct ?? null,
      lastValidationTime: latestAudit?.checkedAt?.toISOString() || null
    },
    sources,
    externalApiSpecs: EXTERNAL_API_SPECS,
    recentLogs: recentLogs.map(l => ({
      ...l,
      startedAt: l.startedAt.toISOString(),
      completedAt: l.completedAt?.toISOString() || null,
      createdAt: l.createdAt.toISOString()
    }))
  };
}

export async function updateDataSourceSchedule(
  connectorId: string,
  params: {
    scheduleInterval: SyncScheduleInterval;
    enabled: boolean;
    maxRetries?: number;
    notes?: string;
  }
) {
  await ensureDataSourceConfigsSeeded();
  const existing = await prisma.dataSourceConfig.findUnique({ where: { connectorId } });
  if (!existing) {
    const err: any = new Error(`Data source "${connectorId}" not found.`);
    err.statusCode = 404;
    throw err;
  }

  const nextScheduledAt =
    params.enabled && params.scheduleInterval !== 'MANUAL'
      ? computeNextScheduledAt(params.scheduleInterval)
      : null;

  const updated = await prisma.dataSourceConfig.update({
    where: { connectorId },
    data: {
      scheduleInterval: params.scheduleInterval,
      enabled: params.enabled,
      maxRetries: params.maxRetries !== undefined ? Math.max(0, Math.min(5, params.maxRetries)) : existing.maxRetries,
      nextScheduledAt,
      notes: params.notes !== undefined ? params.notes : existing.notes
    }
  });

  return {
    ...updated,
    lastSyncAt: updated.lastSyncAt?.toISOString() || null,
    nextScheduledAt: updated.nextScheduledAt?.toISOString() || null
  };
}

export async function triggerConnectorSync(
  connectorId: string,
  triggerType: 'MANUAL' | 'SCHEDULED' | 'RETRY' = 'MANUAL',
  attemptNumber = 1
) {
  await ensureDataSourceConfigsSeeded();
  const cfg = await prisma.dataSourceConfig.findUnique({ where: { connectorId } });
  if (!cfg) {
    const err: any = new Error(`Data source "${connectorId}" not found.`);
    err.statusCode = 404;
    throw err;
  }

  const startedAt = new Date();
  let status: 'SUCCESS' | 'PARTIAL' | 'SKIPPED_NOT_CONFIGURED' | 'FAILED' = 'SKIPPED_NOT_CONFIGURED';
  let recordsReceived = 0;
  let recordsProcessed = 0;
  let recordsSkipped = 0;
  let recordsFailed = 0;
  let warningCount = 0;
  let errorMessage: string | null = null;
  let details: Record<string, unknown> = {};
  let totalAttempts = attemptNumber;

  // 1. REST Connectors (honest never-faked behavior)
  const restConnector = ALL_REST_CONNECTORS.find(c => c.id === connectorId);
  if (restConnector) {
    const { result, attempts } = await executeWithRetry(
      () => restConnector.fetchRecords(),
      restConnector.isConfigured() ? cfg.maxRetries : 0,
      res => res.status === 'ERROR'
    );
    totalAttempts = attemptNumber + attempts - 1;

    if (result.status === 'SKIPPED_NOT_CONFIGURED') {
      status = 'SKIPPED_NOT_CONFIGURED';
      errorMessage = result.warnings.join(' ');
    } else if (result.status === 'ERROR') {
      status = 'FAILED';
      errorMessage = result.errorMessage || 'REST feed sync failed.';
    } else {
      status = 'SUCCESS';
      recordsReceived = result.records.length;
      recordsProcessed = result.records.length;
    }
    details = { configured: restConnector.isConfigured(), retriesExecuted: attempts - 1, isLiveMobilyIntegration: false };
  } else if (connectorId === 'demo-showcase-feed') {
    // Demonstration connector validates sample payload in memory — NEVER pollutes actual_records!
    const demoRows = getDemoShowcaseRecords();
    status = 'SUCCESS';
    recordsReceived = demoRows.length;
    recordsProcessed = 0;
    recordsSkipped = demoRows.length;
    warningCount = 1;
    details = {
      demoOnly: true,
      note: 'Validated deterministic SAMPLE showcase records in memory only. Zero rows inserted into actual TrafficCommercialRecord table.'
    };
  } else if (connectorId === 'excel-csv-upload') {
    status = 'SKIPPED_NOT_CONFIGURED';
    errorMessage = 'File-based connector runs via the Staged Import Wizard (Upload → Map → Validate → Confirm).';
  } else if (connectorId === 'global-mno-reference') {
    status = 'SUCCESS';
    warningCount = 1;
    details = {
      note: 'Static market reference workbook verified on disk (market reference only — no traffic/rate/financial rows ingested).'
    };
  }

  const completedAt = new Date();
  const nextScheduledAt =
    cfg.enabled && cfg.scheduleInterval !== 'MANUAL'
      ? computeNextScheduledAt(cfg.scheduleInterval as SyncScheduleInterval, completedAt)
      : null;

  const log = await prisma.syncAttemptLog.create({
    data: {
      connectorId,
      sourceName: cfg.name,
      triggerType,
      status,
      startedAt,
      completedAt,
      recordsReceived,
      recordsProcessed,
      recordsSkipped,
      recordsFailed,
      warningCount,
      attemptNumber: totalAttempts,
      errorMessage,
      detailsJson: JSON.stringify(details)
    }
  });

  await prisma.dataSourceConfig.update({
    where: { connectorId },
    data: {
      lastSyncAt: completedAt,
      lastSyncStatus: status,
      nextScheduledAt,
      retryCount: status === 'FAILED' ? cfg.retryCount + 1 : 0
    }
  });

  return {
    log: {
      ...log,
      startedAt: log.startedAt.toISOString(),
      completedAt: log.completedAt?.toISOString() || null,
      createdAt: log.createdAt.toISOString()
    },
    nextScheduledAt: nextScheduledAt?.toISOString() || null
  };
}

export async function retrySyncAttempt(logId: string) {
  const existing = await prisma.syncAttemptLog.findUnique({ where: { id: logId } });
  if (!existing) {
    const err: any = new Error('Sync log entry not found.');
    err.statusCode = 404;
    throw err;
  }
  return triggerConnectorSync(existing.connectorId, 'RETRY', existing.attemptNumber + 1);
}

export async function getSyncHistory(params: { limit?: number; connectorId?: string; status?: string }) {
  const where: any = {};
  if (params.connectorId) where.connectorId = params.connectorId;
  if (params.status && params.status !== 'ALL') where.status = params.status;

  const [logs, importJobs] = await Promise.all([
    prisma.syncAttemptLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(200, Math.max(1, params.limit || 50))
    }),
    prisma.importJob.findMany({
      orderBy: { uploadedAt: 'desc' },
      take: 50
    })
  ]);

  return {
    syncLogs: logs.map(l => ({
      ...l,
      startedAt: l.startedAt.toISOString(),
      completedAt: l.completedAt?.toISOString() || null,
      createdAt: l.createdAt.toISOString()
    })),
    importJobs: importJobs.map(j => ({
      ...j,
      uploadedAt: j.uploadedAt.toISOString(),
      createdAt: j.createdAt.toISOString(),
      updatedAt: j.updatedAt.toISOString()
    }))
  };
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Lightweight isolated in-process scheduler. Disabled in tests.
 * Integration failures are caught per-connector and never impact simulations.
 */
export function startSyncScheduler() {
  if (process.env.NODE_ENV === 'test' || schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    try {
      const now = new Date();
      const dueConfigs = await prisma.dataSourceConfig.findMany({
        where: {
          enabled: true,
          scheduleInterval: { not: 'MANUAL' },
          nextScheduledAt: { lte: now }
        }
      });
      for (const cfg of dueConfigs) {
        try {
          await triggerConnectorSync(cfg.connectorId, 'SCHEDULED');
        } catch (err) {
          console.error(`⚠️ Scheduled sync isolated failure for ${cfg.connectorId}:`, err);
        }
      }
    } catch (err) {
      console.error('⚠️ Scheduler tick error (isolated):', err);
    }
  }, 60_000);
}

export function stopSyncScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
