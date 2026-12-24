import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { calculateCommercialPerformance, calculateMultiCarrierSimulation } from './calculation/calculationEngine';
import {
  getAllSimulations,
  getSimulationById,
  createSimulation,
  updateSimulation,
  duplicateSimulation,
  deleteSimulation,
  auditInvalidSimulations
} from './services/simulationRepository';
import { prisma, getDatabaseProviderLabel } from './db/prismaClient';
import { getCurrencySummary } from './config/currencyConfig';
import { getAllConnectorStatuses } from './services/connectors/connectorRegistry';
import { escapeHtml } from './utils/htmlEscape';
import {
  multiCarrierSimulationSchema,
  approveScenarioSchema,
  singleSimulationSchema,
  executiveOverviewQuerySchema,
  rankingsQuerySchema,
  trafficRevenueQuerySchema,
  intelligenceQuerySchema,
  whatIfRequestSchema,
  forecastQuerySchema,
  trafficOptimizationSchema,
  rateSensitivitySchema,
  dataSourceScheduleSchema,
  stagedValidateSchema,
  stagedCommitSchema,
  bootstrapAdminSchema,
  loginSchema,
  createUserSchema,
  updateUserSchema,
  securityPolicySchema,
  approvalSubmitSchema,
  approvalDecisionSchema,
  approvalNewVersionSchema,
  formatZodError
} from './validation/schemas';
import {
  securityHeadersMiddleware,
  createRateLimiter,
  safeErrorHandler,
  parseCookies
} from './security/securityMiddleware';
import {
  requireAuth,
  requirePermission,
  actorFromReq,
  AuthenticatedRequest
} from './security/authMiddleware';
import { ROLE_PERMISSIONS, USER_ROLES, ROLE_LABELS } from './security/rbac';
import {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  isBootstrapRequired,
  bootstrapAdminFromEnvIfConfigured,
  bootstrapFirstAdmin,
  authenticateLocalUser,
  revokeSession,
  resolveSession,
  getSsoStatus,
  listUsers,
  createUserByAdmin,
  updateUserByAdmin,
  getOrCreateSecurityPolicy,
  updateSecurityPolicy
} from './services/authService';
import { logAuditEvent, queryAuditEvents } from './services/auditService';
import {
  createOrSubmitApprovalRequest,
  listApprovalRequests,
  getApprovalRequestById,
  submitDraftApprovalRequest,
  performApprovalDecision,
  createNewVersionFromRequest
} from './services/approvalWorkflowService';
import {
  getIntegrationOverview,
  updateDataSourceSchedule,
  triggerConnectorSync,
  retrySyncAttempt,
  getSyncHistory,
  startSyncScheduler,
  stopSyncScheduler
} from './services/dataIntegrationService';
import { getSystemReadinessReport } from './services/systemReadinessService';
import {
  inspectUploadedImportFile,
  validateStagedImport,
  commitStagedImport,
  getStagedValidationErrors
} from './services/stagedImportService';
import {
  getDataQualityDashboard,
  getCentralDataRepository
} from './services/dataQualityService';
import {
  getExecutiveOverview,
  getOperatorProfitabilityRanking
} from './services/executiveAnalyticsService';
import { getTrafficRevenueAnalytics } from './services/trafficRevenueAnalyticsService';
import {
  getCommercialIntelligence,
  evaluateWhatIfOpportunities
} from './services/commercialIntelligenceService';
import {
  getForecastOverview,
  generateForecastCsv,
  generateForecastExcel,
  ForecastHorizonMonths
} from './services/forecastingService';
import {
  optimizeTrafficDistribution,
  analyzeRateSensitivity
} from './services/optimizationService';
import {
  getFinalScenario,
  updateFinalScenario,
  copySimulationToFinalScenario
} from './services/finalScenarioRepository';
import {
  getAllApprovedDecisions,
  getApprovedDecisionById,
  approveFinalScenario
} from './services/approvalRepository';
import { getAiSimulationRecommendation } from './services/aiRecommendationService';
import {
  processAndValidateExcel,
  generateValidationReportExcel
} from './services/excelImportService';
import { generateExportExcel, generateExportCsv } from './services/exportService';
import {
  commitImportToDatabase,
  seedDatabaseIfEmpty,
  getDbDashboardSummary,
  getDbDashboardTraffic,
  getDbDashboardRevenueCost,
  getDbDashboardProfitability,
  getDbPaginatedRecords,
  getDbFilterOptions,
  getDbExportRecords,
  getDbImportHistory,
  STORAGE_UPLOADS_DIR
} from './services/dbRepository';

import { parseMnoExcel, getMnoRoutes, getCustomRoutePair } from './services/mnoDataService';

dotenv.config();

const app = express();
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);

const corsOrigin = (process.env.CORS_ORIGIN || '').trim();
app.use(
  cors({
    origin: corsOrigin ? corsOrigin.split(',').map(s => s.trim()) : false,
    credentials: true
  })
);
app.use(express.json({ limit: '5mb' }));

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'auth',
  message: 'Too many authentication attempts. Please wait 15 minutes before retrying.'
});
const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 300,
  keyPrefix: 'api',
  message: 'API rate limit exceeded. Please slow down.'
});
app.use('/api', apiRateLimiter);

function setSessionCookies(res: express.Response, rawToken: string, csrfToken: string, expiresAt: Date) {
  const secureFlag = process.env.COOKIE_SECURE === 'true';
  const maxAgeSec = Math.max(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const common = `Path=/; Max-Age=${maxAgeSec}; SameSite=Lax${secureFlag ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; ${common}`,
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}; ${common}`
  ]);
}

function clearSessionCookies(res: express.Response) {
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`,
    `${CSRF_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`
  ]);
}

const PORT = process.env.PORT || 5000;

// Configure Multer File Upload Storage (temp directory with size/type guard)
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const ALLOWED_IMPORT_EXTS = new Set(['.xlsx', '.xls', '.csv']);
const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_IMPORT_EXTS.has(ext)) {
      return cb(new Error(`Unsupported file type "${ext}". Allowed: .xlsx, .xls, .csv.`));
    }
    cb(null, true);
  }
});

// Session state for pending validation preview (prior to user commit)
let pendingValidatedRecords: any[] = [];
let pendingUploadMeta: {
  tempFilePath: string;
  originalFilename: string;
  fileSize: number;
} | null = null;

let currentErrorReport: any[] = [];

// -----------------------------------------------------------------
// HEALTH, CURRENCY & INTEGRATION STATUS ENDPOINTS (Phase 0)
// -----------------------------------------------------------------

app.get('/api/health/live', (_req, res) => {
  res.json({
    status: 'alive',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime())
  });
});

app.get('/api/health/ready', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ready',
      timestamp: new Date().toISOString(),
      database: { provider: getDatabaseProviderLabel(), connected: true }
    });
  } catch {
    res.status(503).json({
      status: 'not_ready',
      timestamp: new Date().toISOString(),
      database: { provider: getDatabaseProviderLabel(), connected: false }
    });
  }
});

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const [trafficRecords, importJobs, savedSimulations, approvedDecisions] = await Promise.all([
      prisma.trafficCommercialRecord.count(),
      prisma.importJob.count(),
      prisma.commercialSimulation.count(),
      prisma.approvedCommercialDecision.count()
    ]);

    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: {
        provider: getDatabaseProviderLabel(),
        connected: true,
        counts: { trafficRecords, importJobs, savedSimulations, approvedDecisions }
      },
      currency: getCurrencySummary(),
      dataConnectors: getAllConnectorStatuses()
    });
  } catch (err: any) {
    console.error('Health check failed:', err);
    res.status(503).json({
      status: 'degraded',
      timestamp: new Date().toISOString(),
      database: { provider: getDatabaseProviderLabel(), connected: false },
      error: 'Database connectivity check failed'
    });
  }
});

app.get('/api/config/currency', (_req, res) => {
  res.json(getCurrencySummary());
});

// -----------------------------------------------------------------
// PHASE 7: PUBLIC AUTH, BOOTSTRAP & SSO STATUS ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/auth/status', async (_req, res) => {
  try {
    const bootstrapRequired = await isBootstrapRequired();
    res.json({
      bootstrapRequired,
      sso: getSsoStatus(),
      roles: USER_ROLES.map(r => ({ role: r, label: ROLE_LABELS[r] }))
    });
  } catch {
    res.status(500).json({ error: 'Failed to inspect authentication status.' });
  }
});

app.get('/api/auth/sso/status', (_req, res) => {
  res.json(getSsoStatus());
});

app.post('/api/auth/bootstrap', authRateLimiter, async (req, res, next) => {
  const parsed = bootstrapAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const result = await bootstrapFirstAdmin({
      ...parsed.data,
      ipAddress: req.ip || req.socket.remoteAddress
    });
    setSessionCookies(res, result.rawToken, result.csrfToken, result.expiresAt);
    res.status(201).json({
      user: result.user,
      csrfToken: result.csrfToken,
      expiresAt: result.expiresAt.toISOString(),
      token: result.rawToken
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', authRateLimiter, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const result = await authenticateLocalUser({
      ...parsed.data,
      ipAddress: req.ip || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });
    setSessionCookies(res, result.rawToken, result.csrfToken, result.expiresAt);
    res.json({
      user: result.user,
      csrfToken: result.csrfToken,
      expiresAt: result.expiresAt.toISOString(),
      token: result.rawToken
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', async (req: AuthenticatedRequest, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    const rawToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : cookies[SESSION_COOKIE_NAME] || '';
    if (rawToken) {
      const resolved = await resolveSession(rawToken);
      await revokeSession(
        rawToken,
        resolved
          ? {
              userId: resolved.user.id,
              email: resolved.user.email,
              displayName: resolved.user.displayName,
              role: resolved.user.role,
              ipAddress: req.ip || req.socket.remoteAddress
            }
          : undefined
      );
    }
    clearSessionCookies(res);
    res.json({ success: true });
  } catch {
    clearSessionCookies(res);
    res.json({ success: true });
  }
});

// -----------------------------------------------------------------
// GLOBAL AUTHENTICATION GATE — EVERY /api/* ROUTE BELOW IS PROTECTED
// -----------------------------------------------------------------
app.use('/api', requireAuth);

app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
  res.json({
    user: req.authUser,
    csrfToken: req.authCsrfToken
  });
});

// Role-based access guards on sensitive mutating / admin endpoints
app.use('/api/integrations/sources', (req, res, next) =>
  req.method === 'GET' ? next() : requirePermission('integrations:manage')(req as AuthenticatedRequest, res, next)
);
app.use('/api/integrations/sync-logs', requirePermission('integrations:manage'));
app.use('/api/import/staged/upload', requirePermission('data:import'));
app.use('/api/import/staged/validate', requirePermission('data:import'));
app.use('/api/import/staged/commit', requirePermission('data:import'));
app.use('/api/import/excel', requirePermission('data:import'));
app.use('/api/import/commit', requirePermission('data:import'));
app.use('/api/simulations', (req, res, next) => {
  if (req.method === 'GET') return requirePermission('simulations:read')(req as AuthenticatedRequest, res, next);
  if (req.method === 'DELETE') return requirePermission('simulations:delete')(req as AuthenticatedRequest, res, next);
  if (req.path === '/recommendation') return requirePermission('simulations:read')(req as AuthenticatedRequest, res, next);
  return requirePermission('simulations:write')(req as AuthenticatedRequest, res, next);
});
app.use('/api/final-scenario', (req, res, next) =>
  req.method === 'GET'
    ? requirePermission('simulations:read')(req as AuthenticatedRequest, res, next)
    : requirePermission('final_scenario:write')(req as AuthenticatedRequest, res, next)
);
app.use('/api/optimization', requirePermission('optimisation:use'));
app.use('/api/approval/approve', requirePermission('approvals:decide'));

// -----------------------------------------------------------------
// PHASE 7: ADMIN USER MANAGEMENT, SECURITY POLICY & AUDIT LOG APIS
// -----------------------------------------------------------------

app.get('/api/admin/users', requirePermission('users:manage'), async (_req, res, next) => {
  try {
    const users = await listUsers();
    res.json({
      users,
      roleMatrix: USER_ROLES.map(role => ({
        role,
        label: ROLE_LABELS[role],
        permissions: ROLE_PERMISSIONS[role]
      }))
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/users', requirePermission('users:manage'), async (req: AuthenticatedRequest, res, next) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const user = await createUserByAdmin(actorFromReq(req), parsed.data);
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/users/:id', requirePermission('users:manage'), async (req: AuthenticatedRequest, res, next) => {
  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const user = await updateUserByAdmin(actorFromReq(req), req.params.id, parsed.data);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/security-policy', requirePermission('security:manage'), async (_req, res, next) => {
  try {
    const policy = await getOrCreateSecurityPolicy();
    res.json({ policy, sso: getSsoStatus() });
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/security-policy', requirePermission('security:manage'), async (req: AuthenticatedRequest, res, next) => {
  const parsed = securityPolicySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const policy = await updateSecurityPolicy(actorFromReq(req), parsed.data);
    res.json({ policy });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/system-readiness', requirePermission('security:manage'), async (_req, res, next) => {
  try {
    const report = await getSystemReadinessReport();
    res.json(report);
  } catch (err) {
    next(err);
  }
});

// Append-only Audit Log — intentionally NO PUT/PATCH/DELETE endpoints
app.get('/api/audit/events', requirePermission('audit:read'), async (req, res, next) => {
  try {
    const data = await queryAuditEvents({
      search: req.query.search ? String(req.query.search) : undefined,
      action: req.query.action ? String(req.query.action) : undefined,
      entityType: req.query.entityType ? String(req.query.entityType) : undefined,
      actorEmail: req.query.actorEmail ? String(req.query.actorEmail) : undefined,
      fromDate: req.query.fromDate ? String(req.query.fromDate) : undefined,
      toDate: req.query.toDate ? String(req.query.toDate) : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 25
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------
// PHASE 7: MULTI-STAGE COMMERCIAL APPROVAL WORKFLOW ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/approvals/requests', requirePermission('approvals:read'), async (req, res, next) => {
  try {
    const data = await listApprovalRequests({
      status: req.query.status ? String(req.query.status) : undefined,
      country: req.query.country ? String(req.query.country) : undefined,
      operator: req.query.operator ? String(req.query.operator) : undefined,
      owner: req.query.owner ? String(req.query.owner) : undefined,
      fromDate: req.query.fromDate ? String(req.query.fromDate) : undefined,
      toDate: req.query.toDate ? String(req.query.toDate) : undefined
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.get('/api/approvals/requests/:id', requirePermission('approvals:read'), async (req, res, next) => {
  try {
    const request = await getApprovalRequestById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Approval request not found.' });
    res.json({ request });
  } catch (err) {
    next(err);
  }
});

app.post('/api/approvals/requests', requirePermission('approvals:submit'), async (req: AuthenticatedRequest, res, next) => {
  const parsed = approvalSubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const created = await createOrSubmitApprovalRequest(actorFromReq(req), parsed.data);
    res.status(201).json({ request: created });
  } catch (err) {
    next(err);
  }
});

app.post('/api/approvals/requests/:id/submit', requirePermission('approvals:submit'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const updated = await submitDraftApprovalRequest(actorFromReq(req), req.params.id, req.body?.comment ? String(req.body.comment) : undefined);
    res.json({ request: updated });
  } catch (err) {
    next(err);
  }
});

app.post('/api/approvals/requests/:id/decision', requirePermission('approvals:decide'), async (req: AuthenticatedRequest, res, next) => {
  const parsed = approvalDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const updated = await performApprovalDecision(actorFromReq(req), req.params.id, parsed.data.action, parsed.data.comment);
    res.json({ request: updated });
  } catch (err) {
    next(err);
  }
});

app.post('/api/approvals/requests/:id/new-version', requirePermission('approvals:submit'), async (req: AuthenticatedRequest, res, next) => {
  const parsed = approvalNewVersionSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const created = await createNewVersionFromRequest(actorFromReq(req), req.params.id, parsed.data);
    res.status(201).json({ request: created });
  } catch (err) {
    next(err);
  }
});

app.get('/api/integrations/status', (_req, res) => {
  res.json({
    timestamp: new Date().toISOString(),
    connectors: getAllConnectorStatuses()
  });
});

app.get('/api/simulations/audit/incomplete', async (_req, res) => {
  try {
    const audit = await auditInvalidSimulations();
    res.json(audit);
  } catch (err) {
    console.error('Failed to audit incomplete simulations:', err);
    res.status(500).json({ error: 'Failed to audit simulations' });
  }
});

// -----------------------------------------------------------------
// PHASE 1: EXECUTIVE DASHBOARD & PROFITABILITY RANKING ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/executive/overview', async (req, res) => {
  const parsed = executiveOverviewQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const overview = await getExecutiveOverview(parsed.data);
    res.json(overview);
  } catch (err: any) {
    console.error('Failed to generate executive overview:', err);
    res.status(500).json({ error: 'Failed to generate executive overview' });
  }
});

app.get('/api/rankings/operators', async (req, res) => {
  const parsed = rankingsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const ranking = await getOperatorProfitabilityRanking(parsed.data);
    res.json(ranking);
  } catch (err: any) {
    console.error('Failed to generate operator profitability ranking:', err);
    res.status(500).json({ error: 'Failed to generate operator profitability ranking' });
  }
});

// -----------------------------------------------------------------
// PHASE 2: ADVANCED TRAFFIC & REVENUE ANALYTICS ENDPOINT
// -----------------------------------------------------------------

app.get('/api/analytics/traffic-revenue', async (req, res) => {
  const parsed = trafficRevenueQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const analytics = await getTrafficRevenueAnalytics(parsed.data);
    res.json(analytics);
  } catch (err: any) {
    console.error('Failed to generate traffic & revenue analytics:', err);
    res.status(500).json({ error: 'Failed to generate traffic & revenue analytics' });
  }
});

// -----------------------------------------------------------------
// PHASE 3: AI / RULE-BASED COMMERCIAL INTELLIGENCE & WHAT-IF ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/intelligence/recommendations', async (req, res) => {
  const parsed = intelligenceQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const result = await getCommercialIntelligence(parsed.data);
    res.json(result);
  } catch (err: any) {
    console.error('Failed to generate commercial intelligence:', err);
    res.status(500).json({ error: 'Failed to generate commercial intelligence' });
  }
});

app.post('/api/intelligence/what-if', (req, res) => {
  const parsed = whatIfRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const result = evaluateWhatIfOpportunities(parsed.data);
    res.json(result);
  } catch (err: any) {
    console.error('Failed to evaluate what-if scenarios:', err);
    res.status(400).json({ error: err.message || 'Failed to evaluate what-if scenarios' });
  }
});

// -----------------------------------------------------------------
// PHASE 4: ADVANCED FORECASTING & COMMERCIAL OPPORTUNITIES ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/forecasting/overview', async (req, res) => {
  const parsed = forecastQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const overview = await getForecastOverview({
      ...parsed.data,
      horizon: parsed.data.horizon as ForecastHorizonMonths | undefined
    });
    res.json(overview);
  } catch (err: any) {
    console.error('Failed to generate forecast overview:', err);
    res.status(500).json({ error: 'Failed to generate forecast overview' });
  }
});

app.get('/api/forecasting/export', async (req, res) => {
  const parsed = forecastQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  const format = parsed.data.format || 'xlsx';
  const query = {
    ...parsed.data,
    horizon: parsed.data.horizon as ForecastHorizonMonths | undefined
  };

  try {
    if (format === 'csv') {
      const csv = await generateForecastCsv(query);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="Mobily_Wholesale_Forecast.csv"');
      return res.send(csv);
    }
    const buf = await generateForecastExcel(query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Mobily_Wholesale_Forecast.xlsx"');
    return res.send(buf);
  } catch (err: any) {
    console.error('Failed to export forecast report:', err);
    res.status(500).json({ error: 'Failed to export forecast report' });
  }
});

// -----------------------------------------------------------------
// PHASE 5: CONSTRAINED OPTIMISATION & RATE SENSITIVITY ENDPOINTS
// -----------------------------------------------------------------

app.post('/api/optimization/traffic-distribution', (req, res) => {
  const parsed = trafficOptimizationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const result = optimizeTrafficDistribution(parsed.data);
    res.json(result);
  } catch (err: any) {
    console.error('Traffic distribution optimization failed:', err);
    res.status(400).json({ error: err.message || 'Optimization failed' });
  }
});

app.post('/api/optimization/rate-sensitivity', (req, res) => {
  const parsed = rateSensitivitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const result = analyzeRateSensitivity(parsed.data);
    res.json(result);
  } catch (err: any) {
    console.error('Rate sensitivity analysis failed:', err);
    res.status(400).json({ error: err.message || 'Sensitivity analysis failed' });
  }
});

// -----------------------------------------------------------------
// PHASE 6: REAL-TIME DATA INTEGRATION, SYNC, STAGED IMPORT & QUALITY
// -----------------------------------------------------------------

app.get('/api/integrations/overview', async (_req, res) => {
  try {
    const overview = await getIntegrationOverview();
    res.json(overview);
  } catch (err: any) {
    console.error('Failed to fetch integration overview:', err);
    res.status(500).json({ error: 'Failed to fetch integration overview' });
  }
});

// Audit hooks on key data mutations
app.put('/api/integrations/sources/:connectorId/schedule', async (req: AuthenticatedRequest, res) => {
  const parsed = dataSourceScheduleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const updated = await updateDataSourceSchedule(req.params.connectorId, parsed.data);
    await logAuditEvent({
      actor: actorFromReq(req),
      action: 'INTEGRATION_SCHEDULE_UPDATED',
      entityType: 'DATA_SOURCE',
      entityId: req.params.connectorId,
      newValue: parsed.data
    });
    res.json({ source: updated });
  } catch (err: any) {
    res.status(err?.statusCode || 400).json({ error: err.message || 'Failed to update schedule' });
  }
});

app.post('/api/integrations/sources/:connectorId/sync', async (req, res) => {
  try {
    const result = await triggerConnectorSync(req.params.connectorId, 'MANUAL');
    res.json(result);
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err.message || 'Sync trigger failed' });
  }
});

app.post('/api/integrations/sync-logs/:logId/retry', async (req, res) => {
  try {
    const result = await retrySyncAttempt(req.params.logId);
    res.json(result);
  } catch (err: any) {
    res.status(err?.statusCode || 500).json({ error: err.message || 'Retry failed' });
  }
});

app.get('/api/integrations/sync-history', async (req, res) => {
  try {
    const history = await getSyncHistory({
      limit: Number(req.query.limit || 50),
      connectorId: req.query.connectorId ? String(req.query.connectorId) : undefined,
      status: req.query.status ? String(req.query.status) : undefined
    });
    res.json(history);
  } catch (err: any) {
    console.error('Failed to load sync history:', err);
    res.status(500).json({ error: 'Failed to load sync history' });
  }
});

app.post('/api/import/staged/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No Excel or CSV file provided.' });
  }
  try {
    const result = await inspectUploadedImportFile({
      tempFilePath: req.file.path,
      originalFilename: req.file.originalname,
      fileSize: req.file.size,
      sheetName: req.body?.sheetName ? String(req.body.sheetName) : undefined
    });
    res.json(result);
  } catch (err: any) {
    console.error('Staged upload inspection failed:', err);
    res.status(422).json({ error: err.message || 'Failed to parse uploaded file' });
  }
});

app.post('/api/import/staged/validate', async (req, res) => {
  const parsed = stagedValidateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const result = await validateStagedImport(parsed.data);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Validation failed' });
  }
});

app.post('/api/import/staged/commit', async (req: AuthenticatedRequest, res) => {
  const parsed = stagedCommitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  try {
    const result = await commitStagedImport(parsed.data);
    await logAuditEvent({
      actor: actorFromReq(req),
      action: 'DATA_IMPORT_COMMITTED',
      entityType: 'IMPORT_JOB',
      entityId: result.importJob.id,
      newValue: { strategy: result.strategy, processedCount: result.processedCount, skippedCount: result.skippedCount, provenance: result.provenance }
    });
    res.json(result);
  } catch (err: any) {
    console.error('Staged commit failed (rolled back):', err);
    res.status(400).json({ error: err.message || 'Import commit failed' });
  }
});

app.get('/api/import/staged/:stageId/error-report', async (req, res) => {
  try {
    const issues = getStagedValidationErrors(req.params.stageId);
    const buffer = await generateValidationReportExcel(
      issues.map(i => ({
        rowNumber: i.rowNumber,
        column: i.column,
        value: i.value,
        message: `[${i.category}] ${i.message}`,
        severity: i.severity
      }))
    );
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Staged_Import_Quality_Report.xlsx"');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: 'Failed to export quality error report' });
  }
});

app.get('/api/data-quality/dashboard', async (_req, res) => {
  try {
    const dashboard = await getDataQualityDashboard();
    res.json(dashboard);
  } catch (err: any) {
    console.error('Failed to load data quality dashboard:', err);
    res.status(500).json({ error: 'Failed to load data quality metrics' });
  }
});

app.get('/api/data-repository', async (req, res) => {
  try {
    const data = await getCentralDataRepository({
      includeHistory: String(req.query.includeHistory || '').toLowerCase() === 'true',
      country: req.query.country ? String(req.query.country) : undefined,
      operator: req.query.operator ? String(req.query.operator) : undefined,
      period: req.query.period ? String(req.query.period) : undefined
    });
    res.json(data);
  } catch (err: any) {
    console.error('Failed to fetch central data repository:', err);
    res.status(500).json({ error: 'Failed to load central data repository' });
  }
});

// -----------------------------------------------------------------
// EXPORT ANALYTICS API ENDPOINT
// -----------------------------------------------------------------

app.get('/api/export', async (req, res) => {
  const format = String(req.query.format || 'xlsx').toLowerCase();

  try {
    const records = await getDbExportRecords(req.query);

    if (format === 'csv') {
      const csvData = generateExportCsv(records);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="Commercial_Analysis_Export.csv"');
      return res.send(csvData);
    } else {
      const excelBuffer = await generateExportExcel(records);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Commercial_Analysis_Export.xlsx"');
      return res.send(excelBuffer);
    }
  } catch (err) {
    console.error('Export failed:', err);
    res.status(500).json({ error: 'Failed to generate export file' });
  }
});

// -----------------------------------------------------------------
// EXCEL IMPORT API ENDPOINTS
// -----------------------------------------------------------------

// 1. Upload & Validate Excel Workbook Endpoint (Retains original file in storage)
app.post('/api/import/excel', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No Excel file provided' });
  }

  try {
    const filePath = req.file.path;
    const originalName = req.file.originalname;

    console.log(`📥 Processing Excel upload: ${originalName} (${req.file.size} bytes)...`);

    const result = await processAndValidateExcel(filePath);

    // Retain upload state for atomic database transaction commit
    pendingValidatedRecords = result.validRecords;
    pendingUploadMeta = {
      tempFilePath: filePath,
      originalFilename: originalName,
      fileSize: req.file.size
    };
    currentErrorReport = result.report.errors;

    res.json({
      fileName: originalName,
      fileSize: req.file.size,
      sheetNames: result.sheetNames,
      totalRows: result.totalRows,
      validRows: result.report.validRows,
      invalidRows: result.report.invalidRows,
      warningCount: result.report.warningCount,
      duplicateCount: result.report.duplicateCount,
      errors: result.report.errors,
      canCommit: result.validRecords.length > 0
    });
  } catch (err: any) {
    console.error('❌ Excel upload processing failed:', err);
    res.status(422).json({
      error: err.message || 'Failed to parse Excel workbook'
    });
  }
});

// 2. Commit Validated Import to Database (Atomic Transaction)
app.post('/api/import/commit', async (req, res) => {
  const { fileName, replaceExisting = false } = req.body;

  if (pendingValidatedRecords.length === 0 || !pendingUploadMeta) {
    return res.status(400).json({ error: 'No validated records available to commit' });
  }

  try {
    const dbLabel = getDatabaseProviderLabel();
    console.log(`💾 Executing ${dbLabel} atomic transaction for commit...`);

    const importJob = await commitImportToDatabase({
      originalFilename: pendingUploadMeta.originalFilename || String(fileName || 'Uploaded_Dataset.xlsx'),
      tempFilePath: pendingUploadMeta.tempFilePath,
      fileSize: pendingUploadMeta.fileSize,
      totalRows: pendingValidatedRecords.length + currentErrorReport.filter(e => e.severity === 'ERROR').length,
      validRows: pendingValidatedRecords.length,
      rejectedRows: currentErrorReport.filter(e => e.severity === 'ERROR').length,
      warningCount: currentErrorReport.filter(e => e.severity === 'WARNING').length,
      replaceExisting,
      validRecords: pendingValidatedRecords
    });

    // Clean up temp upload file after copying to permanent storage
    fs.unlink(pendingUploadMeta.tempFilePath, () => { });

    pendingValidatedRecords = [];
    pendingUploadMeta = null;

    console.log(`✅ Successfully committed import job ${importJob.id} to ${dbLabel} database.`);

    res.json({
      success: true,
      message: `Successfully imported ${importJob.validRows} records into ${dbLabel} database.`,
      importJob
    });
  } catch (err: any) {
    console.error('❌ Database transaction commit failed (rolled back):', err);
    res.status(500).json({ error: 'Database transaction failed and was rolled back cleanly.' });
  }
});

// 3. Download Validation Error Report Endpoint
app.get('/api/import/download-report', async (req, res) => {
  try {
    const buffer = await generateValidationReportExcel(currentErrorReport);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Validation_Error_Report.xlsx"');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate error report' });
  }
});

// 4. Fetch Import History Log from Database
app.get('/api/import/history', async (req, res) => {
  try {
    const history = await getDbImportHistory();
    res.json({ history });
  } catch (err) {
    console.error('Failed to fetch import history:', err);
    res.status(500).json({ history: [] });
  }
});

// -----------------------------------------------------------------
// PERSISTENT DASHBOARD ANALYTICS API ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/filter-options', async (req, res) => {
  try {
    const options = await getDbFilterOptions();
    res.json(options);
  } catch (err) {
    res.status(500).json({ operators: [], carriers: [], customers: [], countries: [], routes: [] });
  }
});

app.get('/api/dashboard/summary', async (req, res) => {
  try {
    const summary = await getDbDashboardSummary(req.query);
    res.json(summary);
  } catch (err) {
    console.error('Failed to query dashboard summary:', err);
    res.status(500).json({ error: 'Failed to fetch dashboard summary' });
  }
});

app.get('/api/dashboard/traffic', async (req, res) => {
  try {
    const traffic = await getDbDashboardTraffic(req.query);
    res.json(traffic);
  } catch (err) {
    res.status(500).json({ trafficTrend: [], byOperator: [], operatorShare: [] });
  }
});

app.get('/api/dashboard/revenue-cost', async (req, res) => {
  try {
    const revCost = await getDbDashboardRevenueCost(req.query);
    res.json(revCost);
  } catch (err) {
    res.status(500).json({ revenueVsCostTrend: [], revContributionByOperator: [], costContributionByOperator: [], costCategoryBreakdown: [] });
  }
});

app.get('/api/dashboard/profitability', async (req, res) => {
  try {
    const prof = await getDbDashboardProfitability(req.query);
    res.json(prof);
  } catch (err) {
    res.status(500).json({ profitByOperator: [], profitByRoute: [] });
  }
});

app.get('/api/records', async (req, res) => {
  try {
    const paginated = await getDbPaginatedRecords(req.query);
    res.json(paginated);
  } catch (err) {
    console.error('Failed to fetch paginated records:', err);
    res.status(500).json({ total: 0, page: 1, limit: 10, totalPages: 1, records: [] });
  }
});

app.post('/api/simulation', (req, res) => {
  const parsed = singleSimulationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  const result = calculateCommercialPerformance(parsed.data);
  res.json(result);
});

// -----------------------------------------------------------------
// DYNAMIC MULTI-CARRIER COMMERCIAL SIMULATION API ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/simulations', async (req, res) => {
  try {
    const simulations = await getAllSimulations();
    res.json({ simulations });
  } catch (err: any) {
    console.error('Failed to fetch simulations:', err);
    res.status(500).json({ error: 'Failed to fetch commercial simulations' });
  }
});

app.get('/api/simulations/:id', async (req, res) => {
  try {
    const simulation = await getSimulationById(req.params.id);
    if (!simulation) {
      return res.status(404).json({ error: 'Simulation not found' });
    }
    res.json({ simulation });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch simulation' });
  }
});

app.post('/api/simulations', async (req: AuthenticatedRequest, res) => {
  const parsed = multiCarrierSimulationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const simulation = await createSimulation({
      ...parsed.data,
      destinationCountry: parsed.data.destinationCountry ?? undefined,
      destinationOperator: parsed.data.destinationOperator ?? undefined,
      carriers: parsed.data.carriers || []
    });
    await logAuditEvent({
      actor: actorFromReq(req),
      action: 'SIMULATION_CREATED',
      entityType: 'SIMULATION',
      entityId: simulation.id || null,
      newValue: { name: simulation.name, country: simulation.destinationCountry, operator: simulation.destinationOperator, netProfit: simulation.totals.netProfit }
    });
    res.status(201).json({ simulation });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to create simulation' });
  }
});

app.put('/api/simulations/:id', async (req: AuthenticatedRequest, res) => {
  const parsed = multiCarrierSimulationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const prev = await getSimulationById(req.params.id);
    const simulation = await updateSimulation(req.params.id, {
      ...parsed.data,
      destinationCountry: parsed.data.destinationCountry ?? undefined,
      destinationOperator: parsed.data.destinationOperator ?? undefined,
      carriers: parsed.data.carriers || []
    });
    await logAuditEvent({
      actor: actorFromReq(req),
      action: 'SIMULATION_UPDATED',
      entityType: 'SIMULATION',
      entityId: req.params.id,
      previousValue: prev ? { outgoingMinutes: prev.outgoingMinutes, incomingMinutes: prev.incomingMinutes, netProfit: prev.totals.netProfit } : undefined,
      newValue: { outgoingMinutes: simulation.outgoingMinutes, incomingMinutes: simulation.incomingMinutes, netProfit: simulation.totals.netProfit }
    });
    res.json({ simulation });
  } catch (err: any) {
    const status = err?.statusCode === 404 ? 404 : 400;
    res.status(status).json({ error: err.message || 'Failed to update simulation' });
  }
});

app.post('/api/simulations/:id/duplicate', async (req, res) => {
  try {
    const simulation = await duplicateSimulation(req.params.id);
    res.status(201).json({ simulation });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to duplicate simulation' });
  }
});

app.delete('/api/simulations/:id', async (req, res) => {
  try {
    await deleteSimulation(req.params.id);
    res.json({ success: true, message: 'Simulation deleted' });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to delete simulation' });
  }
});

app.post('/api/simulation/multi-carrier', (req, res) => {
  try {
    const output = calculateMultiCarrierSimulation(req.body);
    res.json(output);
  } catch (err: any) {
    res.status(400).json({ error: 'Invalid calculation input' });
  }
});

app.post('/api/simulations/recommendation', async (req, res) => {
  try {
    let sims = req.body?.simulations;
    if (!Array.isArray(sims) || sims.length === 0) {
      sims = await getAllSimulations();
    }
    const recommendation = await getAiSimulationRecommendation(sims);
    res.json(recommendation);
  } catch (err: any) {
    console.error('AI recommendation endpoint error:', err);
    res.json({ available: false, message: 'AI recommendation unavailable' });
  }
});

// -----------------------------------------------------------------
// PHASE 2: FINAL COMMERCIAL SCENARIO & VARIANCE API ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/final-scenario', async (req, res) => {
  try {
    const finalScenario = await getFinalScenario();
    res.json({ finalScenario });
  } catch (err: any) {
    console.error('Failed to fetch final scenario:', err);
    res.status(500).json({ error: 'Failed to fetch final scenario' });
  }
});

app.put('/api/final-scenario', async (req, res) => {
  try {
    const finalScenario = await updateFinalScenario(req.body);
    res.json({ finalScenario });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to update final scenario' });
  }
});

app.post('/api/final-scenario/copy-from-simulation/:id', async (req, res) => {
  try {
    const finalScenario = await copySimulationToFinalScenario(req.params.id);
    res.json({ finalScenario });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to copy simulation to final scenario' });
  }
});

// -----------------------------------------------------------------
// PHASE 3: FINAL DECISION & APPROVAL WORKFLOW API ENDPOINTS
// -----------------------------------------------------------------

app.get('/api/approval/history', async (req, res) => {
  try {
    const history = await getAllApprovedDecisions();
    res.json({ history });
  } catch (err: any) {
    console.error('Failed to fetch approval history:', err);
    res.status(500).json({ error: 'Failed to fetch approval history' });
  }
});

app.get('/api/approval/history/:id', async (req, res) => {
  try {
    const decision = await getApprovedDecisionById(req.params.id);
    if (!decision) {
      return res.status(404).json({ error: 'Approved decision not found' });
    }
    res.json({ decision });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch approved decision details' });
  }
});

app.post('/api/approval/approve', async (req: AuthenticatedRequest, res) => {
  const parsed = approveScenarioSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  try {
    const decision = await approveFinalScenario(parsed.data);
    await logAuditEvent({
      actor: actorFromReq(req),
      action: 'APPROVAL_LEGACY_DIRECT_APPROVED',
      entityType: 'APPROVED_DECISION',
      entityId: decision.id,
      newValue: { scenarioName: decision.scenarioName, netProfit: decision.totals.netProfit, profitMarginPct: decision.totals.profitMarginPct }
    });
    res.status(201).json({ decision });
  } catch (err: any) {
    console.error('Failed to approve scenario:', err);
    res.status(400).json({ error: err.message || 'Failed to approve traffic allocation' });
  }
});

app.get('/api/approval/export-pdf/:id', async (req, res) => {
  try {
    const decision = await getApprovedDecisionById(req.params.id);
    if (!decision) {
      return res.status(404).send('Approved decision not found');
    }

    const approvalDate = escapeHtml(
      new Date(decision.approvalTimestamp).toLocaleString('en-US', {
        dateStyle: 'full',
        timeStyle: 'medium'
      })
    );
    const safeScenarioName = escapeHtml(decision.scenarioName);

    const carrierRows = (decision.carrierAllocations || []).map((c, idx) => `
      <tr>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${idx + 1}. ${escapeHtml(c.carrierName)}</td>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: center; color: #0d9488; font-weight: bold;">${c.incomingSharePct}%</td>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: center; color: #2563eb; font-weight: bold;">${c.outgoingSharePct}%</td>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace;">${c.calculatedIncomingTraffic.toLocaleString('en-US')}</td>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-family: monospace;">${c.calculatedOutgoingTraffic.toLocaleString('en-US')}</td>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: bold;">$${c.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: #e11d48;">$${c.wholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
        <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: ${c.netProfit >= 0 ? '#059669' : '#e11d48'};">$${c.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
      </tr>
    `).join('');

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>Traffic Allocation PDF Report - ${safeScenarioName}</title>
        <style>
          @page { size: A4 portrait; margin: 15mm; }
          body { font-family: system-ui, sans-serif; color: #0f172a; padding: 20px; }
          .header { display: flex; justify-content: space-between; border-bottom: 3px solid #2563eb; padding-bottom: 14px; margin-bottom: 20px; }
          .title { font-size: 20px; font-weight: 900; text-transform: uppercase; }
          .badge { background: #dcfce7; color: #166534; padding: 6px 12px; border-radius: 20px; font-weight: bold; font-size: 12px; }
          .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; padding: 12px; border-radius: 8px; margin-bottom: 20px; font-size: 12px; }
          .kpi-grid { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 10px; margin-bottom: 20px; }
          .kpi { border: 1px solid #e2e8f0; padding: 12px; border-radius: 8px; }
          .kpi.green { background: #f0fdf4; border-color: #bbf7d0; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 30px; }
          th { background: #0f172a; color: #fff; padding: 10px; text-align: left; font-size: 10px; text-transform: uppercase; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 15px; text-align: right;">
          <button onclick="window.print()" style="padding: 8px 16px; background: #2563eb; color: #fff; border: none; border-radius: 6px; font-weight: bold; cursor: pointer;">Print / Save as PDF</button>
        </div>
        <div class="header">
          <div>
            <div class="title">Wholesale Commercial Analysis</div>
            <div style="font-size: 12px; color: #64748b;">Official Approved Commercial Traffic Allocation Report</div>
          </div>
          <div class="badge">✓ Formally Approved</div>
        </div>
        <div class="grid">
          <div><strong>Scenario:</strong><br/>${safeScenarioName}</div>
          <div><strong>Approved Date:</strong><br/>${approvalDate}</div>
          <div><strong>Status:</strong><br/><span style="color: #059669;">Approved</span></div>
          <div><strong>Carriers:</strong><br/>${decision.carrierAllocations?.length || 0} Carriers</div>
        </div>
        <div class="kpi-grid">
          <div class="kpi green">
            <div style="font-size: 10px; font-weight: bold; color: #64748b;">NET COMMERCIAL PROFIT</div>
            <div style="font-size: 22px; font-weight: 900; color: #059669;">$${decision.totals.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            <div style="font-size: 11px; font-weight: bold; color: #059669;">Margin: ${decision.totals.profitMarginPct.toFixed(2)}%</div>
          </div>
          <div class="kpi">
            <div style="font-size: 10px; font-weight: bold; color: #64748b;">TOTAL REVENUE</div>
            <div style="font-size: 18px; font-weight: 900; color: #2563eb;">$${decision.totals.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
          </div>
          <div class="kpi">
            <div style="font-size: 10px; font-weight: bold; color: #64748b;">WHOLESALE COST</div>
            <div style="font-size: 18px; font-weight: 900; color: #e11d48;">$${decision.totals.totalWholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
          </div>
        </div>
        <div style="font-size: 13px; font-weight: bold; margin-bottom: 10px; text-transform: uppercase;">Approved Carrier Distribution</div>
        <table>
          <thead>
            <tr>
              <th>Carrier</th>
              <th style="text-align: center;">Inc Share</th>
              <th style="text-align: center;">Out Share</th>
              <th style="text-align: right;">Inc Traffic (mins)</th>
              <th style="text-align: right;">Out Traffic (mins)</th>
              <th style="text-align: right;">Total Revenue</th>
              <th style="text-align: right;">Wholesale Cost</th>
              <th style="text-align: right;">Net Profit</th>
            </tr>
          </thead>
          <tbody>
            ${carrierRows}
          </tbody>
        </table>
        <div style="margin-top: 40px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; font-size: 11px;">
          <div style="border-top: 1px dashed #94a3b8; padding-top: 8px;">Prepared By: Commercial Analyst</div>
          <div style="border-top: 1px dashed #94a3b8; padding-top: 8px;">Approved By: Wholesale Business Director</div>
        </div>
        <script>window.onload = function() { setTimeout(function() { window.print(); }, 300); };</script>
      </body>
      </html>
    `;
    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (err: any) {
    res.status(500).send('Failed to generate PDF report');
  }
});

// -----------------------------------------------------------------
// MNO DATASET API ENDPOINTS (From Global_Telecom_MNO_Verified.xlsx)
// -----------------------------------------------------------------

app.get('/api/mno/countries', async (req, res) => {
  try {
    const countries = await parseMnoExcel();
    res.json({ success: true, count: countries.length, countries });
  } catch (err: any) {
    console.error('Failed to load MNO countries:', err);
    res.status(500).json({ error: err.message || 'Failed to parse MNO dataset' });
  }
});

app.get('/api/mno/routes', async (req, res) => {
  try {
    const routes = await getMnoRoutes();
    res.json({ success: true, count: routes.length, routes });
  } catch (err: any) {
    console.error('Failed to load MNO routes:', err);
    res.status(500).json({ error: err.message || 'Failed to parse MNO routes' });
  }
});

app.get('/api/mno/route-pair', async (req, res) => {
  const source = String(req.query.source || 'Saudi Arabia');
  const destination = String(req.query.destination || 'Malaysia');

  try {
    const routePair = await getCustomRoutePair(source, destination);
    if (!routePair) {
      return res.status(404).json({ error: `Source country ${source} not found` });
    }
    res.json({ success: true, route: routePair });
  } catch (err: any) {
    console.error('Failed to load route pair:', err);
    res.status(500).json({ error: err.message || 'Failed to parse route pair' });
  }
});

// Serve static client production build if available
const clientDistPath = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDistPath)) {
  console.log(`📁 Serving static production frontend from: ${clientDistPath}`);
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Safe global error handler (must follow all API routes)
app.use(safeErrorHandler);

export { app };

// Start Server & Initialize Database Persistence
if (require.main === module && process.env.DISABLE_AUTO_LISTEN !== 'true') {
  const httpServer = app.listen(PORT, async () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    try {
      await seedDatabaseIfEmpty();
      await bootstrapAdminFromEnvIfConfigured();
      startSyncScheduler();
    } catch (err) {
      console.error('⚠️ Database initialization error:', err);
    }
  });

  const gracefulShutdown = async (signal: string) => {
    console.log(`🛑 Received ${signal}, draining connections cleanly...`);
    stopSyncScheduler();
    httpServer.close(async () => {
      await prisma.$disconnect().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref?.();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}
