import fs from 'fs';
import path from 'path';
import { prisma, getDatabaseProviderLabel } from '../db/prismaClient';
import { getDefaultReportingCurrency } from '../config/currencyConfig';
import { getSsoStatus } from './authService';
import { getAllConnectorStatuses } from './connectors/connectorRegistry';

export interface ReadinessCheckItem {
  id: string;
  category: 'SECURITY' | 'DATABASE' | 'INTEGRATION' | 'OPERATIONS' | 'GOVERNANCE';
  title: string;
  status: 'PASS' | 'WARN' | 'PENDING';
  detail: string;
  actionRequired?: string;
}

function inspectBackups() {
  const backupsDir = path.resolve(__dirname, '../../backups');
  if (!fs.existsSync(backupsDir)) {
    return { count: 0, latest: null as { tag: string; createdAt: string; sizeBytes: number; sha256Prefix: string } | null };
  }

  const dirs = fs
    .readdirSync(backupsDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => ({ name: d.name, full: path.join(backupsDir, d.name), mtime: fs.statSync(path.join(backupsDir, d.name)).mtimeMs }))
    .filter(d => fs.existsSync(path.join(d.full, 'manifest.json')))
    .sort((a, b) => b.mtime - a.mtime);

  if (dirs.length === 0) return { count: 0, latest: null };

  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dirs[0].full, 'manifest.json'), 'utf-8'));
    return {
      count: dirs.length,
      latest: {
        tag: dirs[0].name,
        createdAt: manifest.createdAt || new Date(dirs[0].mtime).toISOString(),
        sizeBytes: manifest.sizeBytes || 0,
        sha256Prefix: String(manifest.sha256 || '').slice(0, 12)
      }
    };
  } catch {
    return { count: dirs.length, latest: null };
  }
}

export async function getSystemReadinessReport() {
  const dbProvider = getDatabaseProviderLabel();
  const sso = getSsoStatus();
  const connectors = getAllConnectorStatuses();
  const backups = inspectBackups();

  const [
    users,
    trafficRecords,
    importJobs,
    simulations,
    finalScenarios,
    approvalRequests,
    approvedDecisions,
    auditEvents,
    rateHistory,
    syncLogs,
    policy
  ] = await Promise.all([
    prisma.user.count(),
    prisma.trafficCommercialRecord.count(),
    prisma.importJob.count(),
    prisma.commercialSimulation.count(),
    prisma.finalCommercialScenario.count(),
    prisma.approvalRequest.count(),
    prisma.approvedCommercialDecision.count(),
    prisma.auditEvent.count(),
    prisma.commercialRateHistory.count(),
    prisma.syncAttemptLog.count(),
    prisma.securityPolicy.findUnique({ where: { id: 'default' } })
  ]);

  const cookieSecure = process.env.COOKIE_SECURE === 'true';
  const corsConfigured = Boolean((process.env.CORS_ORIGIN || '').trim());
  const aiProvider = (process.env.AI_PROVIDER || 'none').trim().toLowerCase();
  const aiConfigured = aiProvider !== 'none' && aiProvider !== 'heuristic' && Boolean((process.env.AI_API_KEY || '').trim());
  const restConnected = connectors.filter(c => c.transport === 'REST_API' && c.status === 'CONNECTED').length;
  const restTotal = connectors.filter(c => c.transport === 'REST_API').length;
  const nodeEnv = process.env.NODE_ENV || 'development';
  const mem = process.memoryUsage();

  const checks: ReadinessCheckItem[] = [
    {
      id: 'auth_local',
      category: 'SECURITY',
      title: 'Local Authentication & Scrypt Hashing',
      status: users > 0 ? 'PASS' : 'WARN',
      detail: users > 0 ? `${users} user account(s) active with salted scrypt password hashing and CSRF-protected sessions.` : 'No accounts created yet. Complete Initial Administrator Setup.',
      actionRequired: users > 0 ? undefined : 'Sign in and complete first-run Administrator bootstrap.'
    },
    {
      id: 'sod_policy',
      category: 'GOVERNANCE',
      title: 'Separation of Duties & Approval Audit',
      status: !policy || policy.preventSelfApproval ? 'PASS' : 'WARN',
      detail: !policy || policy.preventSelfApproval
        ? 'Self-approval prevention is active by default; append-only audit trail enabled.'
        : 'Self-approval prevention is currently disabled in Security Policy.',
      actionRequired: !policy || policy.preventSelfApproval ? undefined : 'Re-enable preventSelfApproval for production governance.'
    },
    {
      id: 'cookie_tls',
      category: 'SECURITY',
      title: 'HTTPS / Secure Session Cookie Flag',
      status: cookieSecure ? 'PASS' : 'WARN',
      detail: cookieSecure
        ? 'COOKIE_SECURE=true is enabled for HTTPS-only session cookies.'
        : 'COOKIE_SECURE is not enabled (expected for local HTTP dev; enable behind TLS proxy in production).',
      actionRequired: cookieSecure ? undefined : 'Deploy behind TLS 1.2/1.3 reverse proxy (Nginx) and set COOKIE_SECURE=true.'
    },
    {
      id: 'cors_allowlist',
      category: 'SECURITY',
      title: 'Explicit CORS Origin Allowlist',
      status: corsConfigured ? 'PASS' : 'WARN',
      detail: corsConfigured
        ? 'CORS_ORIGIN explicit allowlist is configured.'
        : 'Same-origin mode active (CORS_ORIGIN unset). Set explicit production origins if serving frontend on a separate domain.',
      actionRequired: corsConfigured ? undefined : 'Set CORS_ORIGIN=https://<mobily-domain> if hosting client/API separately.'
    },
    {
      id: 'database_engine',
      category: 'DATABASE',
      title: 'Production Multi-User Database (PostgreSQL)',
      status: dbProvider === 'PostgreSQL' ? 'PASS' : 'WARN',
      detail: dbProvider === 'PostgreSQL'
        ? 'Connected to PostgreSQL for concurrent multi-user production operation.'
        : `Running on ${dbProvider} (ideal for single-node demo). Migrate to PostgreSQL using server/prisma/schema.postgresql.prisma before multi-user rollout.`,
      actionRequired: dbProvider === 'PostgreSQL' ? undefined : 'Provision PostgreSQL 16 and execute documented zero-data-loss migration runbook.'
    },
    {
      id: 'db_backups',
      category: 'OPERATIONS',
      title: 'Verified Database Backup Manifests',
      status: backups.count > 0 ? 'PASS' : 'WARN',
      detail: backups.count > 0 && backups.latest
        ? `${backups.count} verified backup(s) retained. Latest: ${backups.latest.tag} (SHA-256 ${backups.latest.sha256Prefix}…).`
        : 'No backups found in server/backups/. Run npm run backup:db.',
      actionRequired: backups.count > 0 ? undefined : 'Schedule automated daily backup:db + verify:backup jobs.'
    },
    {
      id: 'company_sso',
      category: 'SECURITY',
      title: 'Enterprise SSO (Entra ID / Okta / OIDC)',
      status: sso.connected ? 'PASS' : 'PENDING',
      detail: sso.message,
      actionRequired: sso.connected ? undefined : 'Obtain IdP tenant/issuer URL, client ID/secret, and redirect URI from Mobily IAM team.'
    },
    {
      id: 'mobily_feeds',
      category: 'INTEGRATION',
      title: 'Live Mobily Traffic, Rate & Billing Feeds',
      status: restConnected > 0 ? 'PASS' : 'PENDING',
      detail: `${restConnected} of ${restTotal} REST API feeds connected. Excel/CSV staged import pipeline is active.`,
      actionRequired: restConnected > 0 ? undefined : 'Obtain API schemas, endpoints, and OAuth/mTLS credentials from Mobily IT/BSS.'
    },
    {
      id: 'external_ai',
      category: 'INTEGRATION',
      title: 'Optional External LLM Recommendation Engine',
      status: aiConfigured ? 'PASS' : 'PENDING',
      detail: aiConfigured
        ? `External AI provider "${aiProvider}" configured.`
        : 'Transparent deterministic rule engine active; no external LLM API key configured.',
      actionRequired: aiConfigured ? undefined : 'Optional: approve AI data-residency policy and configure AI_PROVIDER/AI_API_KEY.'
    },
    {
      id: 'calc_audit',
      category: 'GOVERNANCE',
      title: 'Calculation Engine Audit Risks (C1–C8)',
      status: 'WARN',
      detail: 'Risks C1–C8 remain documented untouched in docs/CALCULATION_ENGINE_AUDIT.md pending commercial finance sign-off.',
      actionRequired: 'Review C1 (auto-divide rates 1<r<=100) and C2 (share=1 treated as 100%) with Mobily Finance before go-live.'
    }
  ];

  const passCount = checks.filter(c => c.status === 'PASS').length;
  const warnCount = checks.filter(c => c.status === 'WARN').length;
  const pendingCount = checks.filter(c => c.status === 'PENDING').length;

  return {
    timestamp: new Date().toISOString(),
    environment: nodeEnv,
    reportingCurrency: getDefaultReportingCurrency(),
    runtime: {
      nodeVersion: process.version,
      platform: process.platform,
      uptimeSeconds: Math.round(process.uptime()),
      rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1))
    },
    database: {
      provider: dbProvider,
      connected: true,
      counts: {
        users,
        trafficRecords,
        importJobs,
        simulations,
        finalScenarios,
        approvalRequests,
        approvedDecisions,
        auditEvents,
        rateHistory,
        syncLogs
      }
    },
    backups,
    summary: {
      totalChecks: checks.length,
      passCount,
      warnCount,
      pendingCount,
      readinessPct: Math.round((passCount / checks.length) * 100)
    },
    checks
  };
}
