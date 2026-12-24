import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  Database,
  Upload,
  ShieldCheck,
  RefreshCw,
  Clock,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Radio,
  FileSpreadsheet,
  ArrowRight,
  Download,
  History,
  Layers,
  Lock,
  Play,
  RotateCcw,
  ChevronDown,
  Save,
  Info,
  FolderArchive
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { formatCurrency, DEFAULT_REPORTING_CURRENCY } from '../utils/currencyUtils';
import { COLORS, CHART_LEGEND_BASE, CHART_TOOLTIP_BASE } from '../design-system/tokens';
import { ActionButton, ChartCard, EmptyChartState, KpiCard, StatusPill, SurfaceCard } from '../design-system/ui';

type HubTab = 'hub' | 'import' | 'quality' | 'history' | 'repository';
type RepoSubTab = 'traffic' | 'revenue' | 'cost' | 'rates' | 'countries' | 'operators' | 'periods' | 'imports';
type ScheduleInterval = 'MANUAL' | 'HOURLY' | 'DAILY' | 'WEEKLY';
type ImportStrategy = 'VERSION_HISTORY' | 'SKIP_DUPLICATES' | 'APPEND_ONLY';

interface SourceItem {
  connectorId: string;
  name: string;
  kind: string;
  transport: string;
  connectionStatus: string;
  configured: boolean;
  isLiveMobilyIntegration: boolean;
  provenance: string;
  endpointEnvKey: string | null;
  requiredEnvKeys: string[];
  message: string;
  scheduleInterval: ScheduleInterval;
  enabled: boolean;
  maxRetries: number;
  retryCount: number;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  nextScheduledAt: string | null;
  notes: string | null;
}

interface SyncLogItem {
  id: string;
  connectorId: string;
  sourceName: string;
  triggerType: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  recordsReceived: number;
  recordsProcessed: number;
  recordsSkipped: number;
  recordsFailed: number;
  warningCount: number;
  attemptNumber: number;
  errorMessage: string | null;
  importJobId: string | null;
}

interface ExternalApiSpec {
  connectorId: string;
  name: string;
  kind: string;
  expectedMethod: string;
  suggestedPath: string;
  envKeys: string[];
  requiredFields: string[];
  refreshCadence: string;
  authProtocol: string;
  status: string;
}

interface IntegrationOverview {
  timestamp: string;
  liveMobilyConnected: boolean;
  disclaimer: string;
  summary: {
    totalSources: number;
    connectedSources: number;
    notConfiguredSources: number;
    failedImports: number;
    totalImportJobs: number;
    recordsReceived: number;
    recordsProcessed: number;
    recordsSkipped: number;
    recordsAttention: number;
    recordsFailed: number;
    latestCompletenessPct: number | null;
    lastValidationTime: string | null;
  };
  sources: SourceItem[];
  externalApiSpecs: ExternalApiSpec[];
  recentLogs: SyncLogItem[];
}

interface CanonicalField {
  key: string;
  label: string;
  required: boolean;
}

interface StagedUploadResponse {
  stageId: string;
  fileName: string;
  fileSize: number;
  fileFormat: string;
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  totalRows: number;
  canonicalFields: CanonicalField[];
  suggestedMapping: Record<string, string>;
  previewRows: { rowNumber: number; values: Record<string, string | number | null> }[];
}

interface StagedIssue {
  rowNumber: number;
  column: string;
  value: unknown;
  category: string;
  severity: 'ERROR' | 'WARNING';
  message: string;
}

interface StagedPreviewRow {
  rowNumber: number;
  raw: Record<string, string | number | null>;
  mapped: Record<string, string | number | null>;
  status: 'VALID' | 'WARNING' | 'ERROR';
  isDuplicateInFile: boolean;
  isDuplicateInDb: boolean;
  recordKey: string;
  issues: StagedIssue[];
  calculated?: {
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
}

interface StagedValidationResponse {
  stageId: string;
  fileName: string;
  fileFormat: string;
  columnMapping: Record<string, string>;
  totalRows: number;
  validRows: number;
  attentionRows: number;
  failedRows: number;
  duplicateInFileCount: number;
  duplicateInDbCount: number;
  missingValueCount: number;
  completenessPct: number;
  checkedAt: string;
  issues: StagedIssue[];
  rows: StagedPreviewRow[];
  canCommit: boolean;
}

function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

function connectorTone(status: string): 'green' | 'amber' | 'red' | 'slate' {
  if (status === 'CONNECTED' || status === 'SUCCESS') return 'green';
  if (status === 'CONFIGURED_UNVERIFIED' || status === 'DEGRADED' || status === 'PARTIAL' || status === 'SKIPPED_NOT_CONFIGURED') return 'amber';
  if (status === 'ERROR' || status === 'FAILED') return 'red';
  return 'slate';
}

export const DataIntegrationHubView: React.FC = () => {
  const [hubTab, setHubTab] = useState<HubTab>('hub');
  const [repoSubTab, setRepoSubTab] = useState<RepoSubTab>('traffic');

  // Overview state
  const [overview, setOverview] = useState<IntegrationOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState<boolean>(true);
  const [apiSpecsOpen, setApiSpecsOpen] = useState<boolean>(false);
  const [syncBusyId, setSyncBusyId] = useState<string | null>(null);
  const [hubNotice, setHubNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // Import Wizard state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadStep, setUploadStep] = useState<1 | 2 | 3 | 4>(1);
  const [uploadBusy, setUploadBusy] = useState<boolean>(false);
  const [stagedMeta, setStagedMeta] = useState<StagedUploadResponse | null>(null);
  const [colMapping, setColMapping] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<StagedValidationResponse | null>(null);
  const [rowOverrides, setRowOverrides] = useState<Record<string, Record<string, string | number>>>({});
  const [importStrategy, setImportStrategy] = useState<ImportStrategy>('VERSION_HISTORY');
  const [importProvenance, setImportProvenance] = useState<'ACTUAL' | 'MANUAL' | 'ESTIMATED' | 'IMPORTED'>('ACTUAL');
  const [commitResult, setCommitResult] = useState<any | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Data Quality state
  const [quality, setQuality] = useState<any | null>(null);
  const [qualityLoading, setQualityLoading] = useState<boolean>(false);
  const [qualitySeverityFilter, setQualitySeverityFilter] = useState<'ALL' | 'ERROR' | 'WARNING'>('ALL');

  // Sync History state
  const [historyData, setHistoryData] = useState<{ syncLogs: SyncLogItem[]; importJobs: any[] } | null>(null);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');

  // Central Repository state
  const [repoData, setRepoData] = useState<any | null>(null);
  const [showHistoricalVersions, setShowHistoricalVersions] = useState<boolean>(false);
  const [repoCountryFilter, setRepoCountryFilter] = useState<string>('');
  const [repoPeriodFilter, setRepoPeriodFilter] = useState<string>('');

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await fetch('/api/integrations/overview');
      const data = await safeParseJson<IntegrationOverview>(res);
      setOverview(data);
    } catch {
      setHubNotice({ type: 'error', text: 'Failed to load integration hub overview.' });
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadQuality = useCallback(async () => {
    setQualityLoading(true);
    try {
      const res = await fetch('/api/data-quality/dashboard');
      setQuality(await safeParseJson(res, null));
    } finally {
      setQualityLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    const params = new URLSearchParams();
    if (historyStatusFilter !== 'ALL') params.set('status', historyStatusFilter);
    const res = await fetch(`/api/integrations/sync-history?${params.toString()}`);
    setHistoryData(await safeParseJson(res, null));
  }, [historyStatusFilter]);

  const loadRepo = useCallback(async () => {
    const params = new URLSearchParams();
    if (showHistoricalVersions) params.set('includeHistory', 'true');
    if (repoCountryFilter) params.set('country', repoCountryFilter);
    if (repoPeriodFilter) params.set('period', repoPeriodFilter);
    const res = await fetch(`/api/data-repository?${params.toString()}`);
    setRepoData(await safeParseJson(res, null));
  }, [showHistoricalVersions, repoCountryFilter, repoPeriodFilter]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (hubTab === 'quality') loadQuality();
    if (hubTab === 'history') loadHistory();
    if (hubTab === 'repository') loadRepo();
  }, [hubTab, loadQuality, loadHistory, loadRepo]);

  const handleScheduleChange = async (connectorId: string, scheduleInterval: ScheduleInterval, enabled: boolean) => {
    setSyncBusyId(connectorId);
    setHubNotice(null);
    try {
      const res = await fetch(`/api/integrations/sources/${connectorId}/schedule`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduleInterval, enabled })
      });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Failed to update schedule');
      setHubNotice({ type: 'success', text: `Updated schedule for ${connectorId}: ${scheduleInterval}${enabled ? ' (Enabled)' : ' (Disabled)'}.` });
      await loadOverview();
    } catch (err: any) {
      setHubNotice({ type: 'error', text: err?.message || 'Error updating schedule' });
    } finally {
      setSyncBusyId(null);
    }
  };

  const handleManualSync = async (connectorId: string) => {
    setSyncBusyId(connectorId);
    setHubNotice(null);
    try {
      const res = await fetch(`/api/integrations/sources/${connectorId}/sync`, { method: 'POST' });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Sync request failed');
      const status = data?.log?.status;
      setHubNotice({
        type: status === 'SUCCESS' ? 'success' : status === 'FAILED' ? 'error' : 'warning',
        text: `${data?.log?.sourceName}: ${status}${data?.log?.errorMessage ? ` — ${data.log.errorMessage}` : ''}`
      });
      await loadOverview();
      if (hubTab === 'history') await loadHistory();
    } catch (err: any) {
      setHubNotice({ type: 'error', text: err?.message || 'Sync error' });
    } finally {
      setSyncBusyId(null);
    }
  };

  const handleRetryLog = async (logId: string) => {
    setSyncBusyId(logId);
    try {
      const res = await fetch(`/api/integrations/sync-logs/${logId}/retry`, { method: 'POST' });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Retry failed');
      setHubNotice({
        type: data?.log?.status === 'SUCCESS' ? 'success' : 'warning',
        text: `Retry #${data?.log?.attemptNumber} completed with status ${data?.log?.status}.`
      });
      await Promise.all([loadOverview(), loadHistory()]);
    } catch (err: any) {
      setHubNotice({ type: 'error', text: err?.message || 'Retry error' });
    } finally {
      setSyncBusyId(null);
    }
  };

  // Import Wizard Handlers
  const handleFileUpload = async (file: File) => {
    setUploadBusy(true);
    setImportError(null);
    setCommitResult(null);
    setValidation(null);
    setRowOverrides({});
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/import/staged/upload', { method: 'POST', body: form });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Upload inspection failed');
      setStagedMeta(data);
      setColMapping(data.suggestedMapping || {});
      setUploadStep(2);
    } catch (err: any) {
      setImportError(err?.message || 'Failed to parse uploaded file');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleValidateStaged = async (overrides?: Record<string, Record<string, string | number>>, persistAudit = false) => {
    if (!stagedMeta) return;
    setUploadBusy(true);
    setImportError(null);
    try {
      const res = await fetch('/api/import/staged/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageId: stagedMeta.stageId,
          columnMapping: colMapping,
          rowOverrides: overrides ?? rowOverrides,
          persistAudit
        })
      });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Validation failed');
      setValidation(data);
      setUploadStep(3);
    } catch (err: any) {
      setImportError(err?.message || 'Error validating staged file');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleInlineOverride = (rowNumber: number, field: string, value: string) => {
    const key = String(rowNumber);
    setRowOverrides(prev => ({
      ...prev,
      [key]: { ...(prev[key] || {}), [field]: value }
    }));
  };

  const handleCommitStaged = async () => {
    if (!stagedMeta) return;
    setUploadBusy(true);
    setImportError(null);
    try {
      const res = await fetch('/api/import/staged/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageId: stagedMeta.stageId,
          strategy: importStrategy,
          provenance: importProvenance
        })
      });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Import commit failed');
      setCommitResult(data);
      setUploadStep(4);
      // Broadcast automatic dashboard refresh across all modules without full reload!
      window.dispatchEvent(new Event('dataImported'));
      await loadOverview();
    } catch (err: any) {
      setImportError(err?.message || 'Commit failed (rolled back cleanly)');
    } finally {
      setUploadBusy(false);
    }
  };

  const resetWizard = () => {
    setUploadStep(1);
    setStagedMeta(null);
    setColMapping({});
    setValidation(null);
    setRowOverrides({});
    setCommitResult(null);
    setImportError(null);
  };

  // Quality charts
  const qualityDonutOption = useMemo(() => {
    if (!quality) return null;
    const s = quality.summary;
    return {
      tooltip: { ...CHART_TOOLTIP_BASE, trigger: 'item' },
      legend: { ...CHART_LEGEND_BASE, bottom: 0, top: undefined, right: 'center' },
      series: [
        {
          type: 'pie',
          radius: ['52%', '74%'],
          center: ['50%', '44%'],
          label: { show: false },
          data: [
            { name: 'Valid Records', value: s.validRecords, itemStyle: { color: COLORS.green } },
            { name: 'Attention Required', value: s.attentionRecords, itemStyle: { color: COLORS.amber } },
            { name: 'Failed Records', value: s.failedRecords, itemStyle: { color: COLORS.red } }
          ]
        }
      ]
    };
  }, [quality]);

  const qualityIssuesBarOption = useMemo(() => {
    if (!quality || !quality.categoryBreakdown?.length) return null;
    const rows = quality.categoryBreakdown;
    return {
      tooltip: { ...CHART_TOOLTIP_BASE, trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 10, right: 20, top: 18, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map((r: any) => r.category.replace(/_/g, ' ')),
        axisLabel: { color: COLORS.navy, fontSize: 10, fontWeight: 600, interval: 0, rotate: rows.length > 3 ? 16 : 0 }
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11 }
      },
      series: [
        {
          name: 'Issues',
          type: 'bar',
          barMaxWidth: 36,
          itemStyle: { color: COLORS.blue, borderRadius: [4, 4, 0, 0] },
          data: rows.map((r: any) => r.count)
        }
      ]
    };
  }, [quality]);

  const filteredQualityIssues = useMemo(() => {
    const list = quality?.issues || [];
    if (qualitySeverityFilter === 'ALL') return list;
    return list.filter((i: any) => i.severity === qualitySeverityFilter);
  }, [quality, qualitySeverityFilter]);

  return (
    <div className="space-y-5">
      {/* Top Banner Card */}
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0f2942]">
                Data Integration & Automated Data Management
              </h2>
              <StatusPill label="Mobily REST APIs: Not Connected" tone="slate" />
              <StatusPill label="Excel / CSV Pipeline: Active" tone="green" />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Fixed Source: <strong className="text-[#0f2942]">Mobily (Saudi Arabia)</strong> · Staged file ingestion, scheduled sync adapter contracts, strict data-quality validation, non-destructive version history, and automatic dashboard refresh.
            </p>
          </div>
        </div>
        <ActionButton
          variant="secondary"
          onClick={() => {
            loadOverview();
            if (hubTab === 'quality') loadQuality();
            if (hubTab === 'history') loadHistory();
            if (hubTab === 'repository') loadRepo();
          }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
          Refresh Status
        </ActionButton>
      </SurfaceCard>

      {/* Honest Live Connection Disclaimer */}
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
        <Radio className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#0f2942]">Integration Transparency Notice: </span>
          {overview?.disclaimer || 'External Mobily REST API credentials are not provisioned yet. File-based Excel/CSV imports are active and persist to SQLite with full version history. Live Mobily connections are never simulated.'}
        </div>
      </div>

      {hubNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            hubNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : hubNotice.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{hubNotice.text}</span>
          <button type="button" onClick={() => setHubNotice(null)} className="text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {(
          [
            { id: 'hub', label: 'Integration Hub', icon: Radio },
            { id: 'import', label: 'Import Wizard (Excel / CSV)', icon: Upload },
            { id: 'quality', label: 'Data Quality Dashboard', icon: ShieldCheck },
            { id: 'history', label: 'Sync & Import History', icon: History },
            { id: 'repository', label: 'Central Data Repository', icon: FolderArchive }
          ] as { id: HubTab; label: string; icon: React.FC<{ className?: string }> }[]
        ).map(t => {
          const Icon = t.icon;
          const active = hubTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setHubTab(t.id)}
              className={`pb-3 px-1 border-b-2 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                active ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-[#0f2942]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: INTEGRATION HUB & SYNC SCHEDULER */}
      {hubTab === 'hub' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <KpiCard
              title="Connected Pipelines"
              value={`${overview?.summary.connectedSources ?? 0} / ${overview?.summary.totalSources ?? 0}`}
              subtitle="File & reference adapters active"
              icon={<CheckCircle2 className="w-4 h-4" />}
              iconTone="green"
            />
            <KpiCard
              title="REST APIs Pending"
              value={String(overview?.summary.notConfiguredSources ?? 4)}
              subtitle="Awaiting Mobily credentials"
              icon={<Lock className="w-4 h-4" />}
              iconTone="navy"
            />
            <KpiCard
              title="Records Received / Proc."
              value={`${overview?.summary.recordsReceived ?? 0} / ${overview?.summary.recordsProcessed ?? 0}`}
              subtitle="Across recent sync logs"
              icon={<Layers className="w-4 h-4" />}
              iconTone="blue"
            />
            <KpiCard
              title="Failed / Attention"
              value={`${overview?.summary.failedImports ?? 0} / ${overview?.summary.recordsAttention ?? 0}`}
              subtitle="Runs failed · rows flagged"
              icon={<AlertTriangle className="w-4 h-4" />}
              iconTone={(overview?.summary.failedImports ?? 0) > 0 ? 'red' : 'amber'}
            />
            <KpiCard
              title="Import Jobs Retained"
              value={String(overview?.summary.totalImportJobs ?? 0)}
              subtitle={overview?.summary.latestCompletenessPct !== null && overview?.summary.latestCompletenessPct !== undefined ? `Completeness ${overview.summary.latestCompletenessPct}%` : 'Audit history preserved'}
              icon={<FileSpreadsheet className="w-4 h-4" />}
              iconTone="teal"
            />
          </div>

          {/* Data Sources Grid */}
          <SurfaceCard className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Configured Data Sources & Sync Scheduler</h3>
                <p className="text-[11px] text-slate-500">
                  Green = Active/Successful · Amber = Attention/Unverified · Red = Failed · Grey = Not Configured.
                </p>
              </div>
              <ActionButton variant="secondary" onClick={() => setApiSpecsOpen(prev => !prev)}>
                <Info className="w-3.5 h-3.5" />
                {apiSpecsOpen ? 'Hide' : 'View'} Future Mobily API Specs
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${apiSpecsOpen ? 'rotate-180' : ''}`} />
              </ActionButton>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3">Data Source</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Transport / Env</th>
                    <th className="py-2.5 px-3">Schedule</th>
                    <th className="py-2.5 px-3">Last Sync</th>
                    <th className="py-2.5 px-3">Next Scheduled</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(overview?.sources || []).map(src => (
                    <tr key={src.connectorId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 max-w-[260px]">
                        <div className="font-bold text-[#0f2942]">{src.name}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">{src.message}</div>
                      </td>
                      <td className="py-3 px-3">
                        <StatusPill label={src.connectionStatus.replace(/_/g, ' ')} tone={connectorTone(src.connectionStatus)} />
                        <span className="block text-[9px] font-bold uppercase text-slate-400 mt-1">{src.provenance}</span>
                      </td>
                      <td className="py-3 px-3 text-[11px]">
                        <span className="font-semibold text-[#0f2942]">{src.transport}</span>
                        {src.endpointEnvKey && (
                          <code className="block text-[10px] text-slate-500 mt-0.5">{src.endpointEnvKey}</code>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <select
                            value={src.scheduleInterval}
                            disabled={syncBusyId === src.connectorId}
                            onChange={e => handleScheduleChange(src.connectorId, e.target.value as ScheduleInterval, src.enabled)}
                            className="px-2 py-1 text-[11px] font-semibold border border-slate-200 rounded-md bg-white text-[#0f2942]"
                          >
                            <option value="MANUAL">Manual Only</option>
                            <option value="HOURLY">Hourly</option>
                            <option value="DAILY">Daily</option>
                            <option value="WEEKLY">Weekly</option>
                          </select>
                          <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={src.enabled}
                              onChange={e => handleScheduleChange(src.connectorId, src.scheduleInterval, e.target.checked)}
                              className="rounded border-slate-300 text-blue-600"
                            />
                            On
                          </label>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-600 whitespace-nowrap">
                        <div>{fmtDateTime(src.lastSyncAt)}</div>
                        {src.lastSyncStatus && (
                          <StatusPill label={src.lastSyncStatus} tone={connectorTone(src.lastSyncStatus)} />
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                        {src.nextScheduledAt ? fmtDateTime(src.nextScheduledAt) : 'Manual Only'}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {src.connectorId === 'excel-csv-upload' ? (
                          <ActionButton variant="primary" onClick={() => setHubTab('import')}>
                            <Upload className="w-3 h-3" /> Import File
                          </ActionButton>
                        ) : (
                          <ActionButton
                            variant="secondary"
                            disabled={syncBusyId === src.connectorId}
                            onClick={() => handleManualSync(src.connectorId)}
                          >
                            <Play className="w-3 h-3" /> Sync Now
                          </ActionButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {apiSpecsOpen && overview?.externalApiSpecs && (
              <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                {overview.externalApiSpecs.map(spec => (
                  <div key={spec.connectorId} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#0f2942]">{spec.name}</span>
                      <StatusPill label="Pending Access" tone="slate" />
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <strong>Suggested Contract:</strong> <code>{spec.expectedMethod} {spec.suggestedPath}</code>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <strong>Auth Protocol:</strong> {spec.authProtocol} · <strong>Cadence:</strong> {spec.refreshCadence}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <strong>Required Env Keys (no secrets stored in UI):</strong> {spec.envKeys.join(', ')}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      <strong>Payload Fields:</strong> {spec.requiredFields.join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* TAB 2: STAGED EXCEL / CSV IMPORT WIZARD */}
      {hubTab === 'import' && (
        <div className="space-y-5">
          {/* Wizard Step Indicator */}
          <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
              {[
                { step: 1, label: '1. Upload File' },
                { step: 2, label: '2. Map Columns' },
                { step: 3, label: '3. Validate & Fix' },
                { step: 4, label: '4. Committed' }
              ].map((s, idx) => (
                <React.Fragment key={s.step}>
                  <span
                    className={`px-3 py-1 rounded-full border ${
                      uploadStep === s.step
                        ? 'bg-blue-600 text-white border-blue-600'
                        : uploadStep > s.step
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    {s.label}
                  </span>
                  {idx < 3 && <ArrowRight className="w-3.5 h-3.5 text-slate-300" />}
                </React.Fragment>
              ))}
            </div>
            {uploadStep > 1 && (
              <ActionButton variant="secondary" onClick={resetWizard}>
                <RotateCcw className="w-3.5 h-3.5" /> Start New Import
              </ActionButton>
            )}
          </SurfaceCard>

          {importError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{importError}</span>
            </div>
          )}

          {/* Step 1: Upload */}
          {uploadStep === 1 && (
            <SurfaceCard className="p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center mx-auto">
                <Upload className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Upload Wholesale Traffic, Rate or Financial File</h3>
                <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto">
                  Supports <strong>.xlsx</strong>, <strong>.xls</strong>, and <strong>.csv</strong> (max 25 MB). Files are staged for column mapping, validation, duplicate detection, and inline error correction before anything touches the database.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) handleFileUpload(f);
                }}
              />
              <ActionButton variant="primary" size="md" disabled={uploadBusy} onClick={() => fileInputRef.current?.click()}>
                <FileSpreadsheet className="w-4 h-4" />
                {uploadBusy ? 'Inspecting File…' : 'Select Excel or CSV File'}
              </ActionButton>
            </SurfaceCard>
          )}

          {/* Step 2: Column Mapping */}
          {uploadStep === 2 && stagedMeta && (
            <SurfaceCard className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0f2942]">Column Mapping — {stagedMeta.fileName}</h3>
                  <p className="text-[11px] text-slate-500">
                    {stagedMeta.fileFormat} · {stagedMeta.totalRows} data rows detected · Auto-mapped {Object.keys(stagedMeta.suggestedMapping).length} fields. Verify required mappings below.
                  </p>
                </div>
                <ActionButton variant="primary" size="md" disabled={uploadBusy} onClick={() => handleValidateStaged(rowOverrides, false)}>
                  Validate & Preview Rows
                  <ArrowRight className="w-4 h-4" />
                </ActionButton>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {stagedMeta.canonicalFields.map(field => (
                  <div key={field.key} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/60">
                    <label className="text-[10px] font-bold uppercase text-slate-600 flex items-center justify-between mb-1">
                      <span>{field.label}</span>
                      {field.required && <span className="text-rose-600">Required</span>}
                    </label>
                    <select
                      value={colMapping[field.key] || ''}
                      onChange={e => setColMapping(prev => ({ ...prev, [field.key]: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-md border border-slate-200 bg-white text-[#0f2942]"
                    >
                      <option value="">— Not Mapped —</option>
                      {stagedMeta.headers.map(h => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          )}

          {/* Step 3: Validate, Inline Fix & Confirm Import */}
          {uploadStep === 3 && validation && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <KpiCard title="Total Rows" value={String(validation.totalRows)} subtitle={validation.fileFormat} icon={<Layers className="w-4 h-4" />} iconTone="navy" />
                <KpiCard title="Valid" value={String(validation.validRows)} subtitle="Ready to import" icon={<CheckCircle2 className="w-4 h-4" />} iconTone="green" valueTone="green" />
                <KpiCard title="Attention" value={String(validation.attentionRows)} subtitle="Warnings / duplicates" icon={<AlertTriangle className="w-4 h-4" />} iconTone="amber" valueTone="amber" />
                <KpiCard title="Failed" value={String(validation.failedRows)} subtitle="Blocked until fixed" icon={<XCircle className="w-4 h-4" />} iconTone="red" valueTone={validation.failedRows > 0 ? 'red' : 'default'} />
                <KpiCard title="Duplicates" value={String(validation.duplicateInFileCount + validation.duplicateInDbCount)} subtitle={`File ${validation.duplicateInFileCount} · DB ${validation.duplicateInDbCount}`} icon={<History className="w-4 h-4" />} iconTone="blue" />
                <KpiCard title="Completeness" value={`${validation.completenessPct}%`} subtitle={`${validation.missingValueCount} missing cells`} icon={<ShieldCheck className="w-4 h-4" />} iconTone="teal" />
              </div>

              <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Duplicate / Update Strategy</label>
                    <select
                      value={importStrategy}
                      onChange={e => setImportStrategy(e.target.value as ImportStrategy)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-[#0f2942]"
                    >
                      <option value="VERSION_HISTORY">Version History (Recommended — keeps old v1 intact)</option>
                      <option value="SKIP_DUPLICATES">Skip Existing Duplicates (Insert new keys only)</option>
                      <option value="APPEND_ONLY">Append All Valid Rows</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Data Provenance Label</label>
                    <select
                      value={importProvenance}
                      onChange={e => setImportProvenance(e.target.value as any)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-[#0f2942]"
                    >
                      <option value="ACTUAL">ACTUAL (Verified Operator Data)</option>
                      <option value="IMPORTED">IMPORTED (Source Unverified)</option>
                      <option value="MANUAL">MANUAL (Analyst Entry)</option>
                      <option value="ESTIMATED">ESTIMATED (Provisional)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/import/staged/${validation.stageId}/error-report`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0f2942]"
                  >
                    <Download className="w-3.5 h-3.5" /> Error Report (.xlsx)
                  </a>
                  <ActionButton variant="secondary" disabled={uploadBusy} onClick={() => handleValidateStaged(rowOverrides, true)}>
                    <RefreshCw className={`w-3.5 h-3.5 ${uploadBusy ? 'animate-spin' : ''}`} /> Re-Validate Edits
                  </ActionButton>
                  <ActionButton variant="success" size="md" disabled={uploadBusy || !validation.canCommit} onClick={handleCommitStaged}>
                    <Save className="w-4 h-4" /> Confirm & Commit Valid Rows
                  </ActionButton>
                </div>
              </SurfaceCard>

              <SurfaceCard className="p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0f2942]">Preview & Inline Correction Table</h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-[420px]">
                  <table className="w-full text-left text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-2">Row</th>
                        <th className="py-2 px-2">Status</th>
                        <th className="py-2 px-2">Date</th>
                        <th className="py-2 px-2">Country / Operator</th>
                        <th className="py-2 px-2">Inc Mins</th>
                        <th className="py-2 px-2">Out Mins</th>
                        <th className="py-2 px-2">Out Cost/m</th>
                        <th className="py-2 px-2">Currency</th>
                        <th className="py-2 px-2">Issues</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {validation.rows.slice(0, 100).map(r => (
                        <tr key={r.rowNumber} className={r.status === 'ERROR' ? 'bg-rose-50/40' : r.status === 'WARNING' ? 'bg-amber-50/30' : ''}>
                          <td className="py-2 px-2 font-mono text-slate-500">{r.rowNumber}</td>
                          <td className="py-2 px-2">
                            <StatusPill label={r.status} tone={r.status === 'VALID' ? 'green' : r.status === 'WARNING' ? 'amber' : 'red'} />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              defaultValue={String(rowOverrides[r.rowNumber]?.date ?? r.mapped.date ?? '')}
                              onBlur={e => handleInlineOverride(r.rowNumber, 'date', e.target.value)}
                              className="w-24 px-1.5 py-0.5 text-[11px] border border-slate-200 rounded bg-white"
                            />
                          </td>
                          <td className="py-2 px-2 font-semibold text-[#0f2942]">
                            {String(r.mapped.dest_country || '—')} / {String(r.mapped.operator_name || '—')}
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              defaultValue={String(rowOverrides[r.rowNumber]?.incoming_mins ?? r.mapped.incoming_mins ?? '')}
                              onBlur={e => handleInlineOverride(r.rowNumber, 'incoming_mins', e.target.value)}
                              className="w-20 px-1.5 py-0.5 text-[11px] border border-slate-200 rounded bg-white text-right"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              defaultValue={String(rowOverrides[r.rowNumber]?.outgoing_mins ?? r.mapped.outgoing_mins ?? '')}
                              onBlur={e => handleInlineOverride(r.rowNumber, 'outgoing_mins', e.target.value)}
                              className="w-20 px-1.5 py-0.5 text-[11px] border border-slate-200 rounded bg-white text-right"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              defaultValue={String(rowOverrides[r.rowNumber]?.out_cost_rate ?? r.mapped.out_cost_rate ?? '')}
                              onBlur={e => handleInlineOverride(r.rowNumber, 'out_cost_rate', e.target.value)}
                              className="w-16 px-1.5 py-0.5 text-[11px] border border-slate-200 rounded bg-white text-right"
                            />
                          </td>
                          <td className="py-2 px-2 font-bold text-slate-700">{String(r.mapped.currency || '')}</td>
                          <td className="py-2 px-2 text-[10px] text-slate-600 max-w-[260px]">
                            {r.issues.length === 0 ? 'OK' : r.issues.map(i => i.message).join(' | ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            </div>
          )}

          {/* Step 4: Committed */}
          {uploadStep === 4 && commitResult && (
            <SurfaceCard className="p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0f2942]">Import Committed Safely</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Processed <strong>{commitResult.processedCount}</strong> row(s) · Skipped <strong>{commitResult.skippedCount}</strong> duplicate(s) · Strategy: <strong>{commitResult.strategy}</strong> · Provenance: <strong>{commitResult.provenance}</strong>.
                  All dashboards received an automatic refresh event without reloading the page.
                </p>
              </div>
              <div className="flex justify-center gap-3">
                <ActionButton variant="primary" onClick={() => setHubTab('repository')}>
                  View Central Data Repository
                </ActionButton>
                <ActionButton variant="secondary" onClick={resetWizard}>
                  Import Another File
                </ActionButton>
              </div>
            </SurfaceCard>
          )}
        </div>
      )}

      {/* TAB 3: DATA QUALITY DASHBOARD */}
      {hubTab === 'quality' && (
        <div className="space-y-5">
          {qualityLoading && !quality ? (
            <SurfaceCard className="p-10 text-center text-xs text-slate-500">Scanning live data quality…</SurfaceCard>
          ) : quality ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
                <KpiCard title="Active Records" value={String(quality.summary.totalRecords)} subtitle="Latest versioned facts" icon={<Database className="w-4 h-4" />} iconTone="navy" />
                <KpiCard title="Valid Records" value={String(quality.summary.validRecords)} subtitle="Passed all checks" icon={<CheckCircle2 className="w-4 h-4" />} iconTone="green" valueTone="green" />
                <KpiCard title="Attention Req." value={String(quality.summary.attentionRecords)} subtitle="Warnings detected" icon={<AlertTriangle className="w-4 h-4" />} iconTone="amber" valueTone="amber" />
                <KpiCard title="Failed Records" value={String(quality.summary.failedRecords)} subtitle="Blocking defects" icon={<XCircle className="w-4 h-4" />} iconTone="red" valueTone={quality.summary.failedRecords > 0 ? 'red' : 'default'} />
                <KpiCard title="Completeness" value={`${quality.summary.completenessPct}%`} subtitle={`${quality.summary.missingValueCount} missing items`} icon={<ShieldCheck className="w-4 h-4" />} iconTone="teal" />
                <KpiCard title="Last Validation" value={new Date(quality.checkedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })} subtitle={new Date(quality.checkedAt).toLocaleDateString('en-US')} icon={<Clock className="w-4 h-4" />} iconTone="blue" />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <ChartCard title="Record Quality Distribution" subtitle="Active latest records in SQLite (excluding superseded historical versions)">
                  {quality.summary.totalRecords > 0 && qualityDonutOption ? (
                    <ReactECharts option={qualityDonutOption} style={{ height: 260 }} />
                  ) : (
                    <EmptyChartState title="No imported records" message="Upload an Excel/CSV file to monitor quality." />
                  )}
                </ChartCard>

                <ChartCard title="Quality Issues by Category" subtitle="Checks include rates, traffic, currencies, duplicates, periods & 100% share sums">
                  {qualityIssuesBarOption ? (
                    <ReactECharts option={qualityIssuesBarOption} style={{ height: 260 }} />
                  ) : (
                    <EmptyChartState title="No quality issues detected" message="All active records and simulations passed quality validation." />
                  )}
                </ChartCard>
              </div>

              <SurfaceCard className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0f2942]">Active Validation Findings ({filteredQualityIssues.length})</h3>
                  <div className="inline-flex bg-slate-100 p-1 rounded-lg gap-1">
                    {(['ALL', 'ERROR', 'WARNING'] as const).map(sev => (
                      <button
                        key={sev}
                        type="button"
                        onClick={() => setQualitySeverityFilter(sev)}
                        className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                          qualitySeverityFilter === sev ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        {sev}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                        <th className="py-2.5 px-3">Severity</th>
                        <th className="py-2.5 px-3">Source</th>
                        <th className="py-2.5 px-3">Category</th>
                        <th className="py-2.5 px-3">Corridor / Key</th>
                        <th className="py-2.5 px-3">Finding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredQualityIssues.length === 0 ? (
                        <tr><td colSpan={5} className="py-6 text-center text-slate-400">No findings matching filter.</td></tr>
                      ) : filteredQualityIssues.map((i: any) => (
                        <tr key={i.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3"><StatusPill label={i.severity} tone={i.severity === 'ERROR' ? 'red' : 'amber'} /></td>
                          <td className="py-2.5 px-3 font-semibold text-slate-600">{i.source}</td>
                          <td className="py-2.5 px-3 font-mono text-[10px] text-[#0f2942]">{i.category}</td>
                          <td className="py-2.5 px-3 font-semibold text-[#0f2942]">{i.corridor}</td>
                          <td className="py-2.5 px-3 text-slate-600">{i.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 4: SYNC & IMPORT HISTORY */}
      {hubTab === 'history' && (
        <div className="space-y-5">
          <SurfaceCard className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0f2942]">Synchronisation Attempt Audit Log</h3>
              <select
                value={historyStatusFilter}
                onChange={e => setHistoryStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0f2942]"
              >
                <option value="ALL">All Statuses</option>
                <option value="SUCCESS">Success</option>
                <option value="PARTIAL">Partial</option>
                <option value="SKIPPED_NOT_CONFIGURED">Skipped (Not Configured)</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 px-3">Time</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Trigger</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Recv / Proc / Skip / Fail</th>
                    <th className="py-2.5 px-3">Attempt</th>
                    <th className="py-2.5 px-3">Details</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(!historyData || historyData.syncLogs.length === 0) ? (
                    <tr><td colSpan={8} className="py-6 text-center text-slate-400">No sync attempts logged yet. Click “Sync Now” in Integration Hub or commit an import.</td></tr>
                  ) : historyData.syncLogs.map(log => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">{fmtDateTime(log.startedAt)}</td>
                      <td className="py-2.5 px-3 font-bold text-[#0f2942]">{log.sourceName}</td>
                      <td className="py-2.5 px-3 text-[10px] font-semibold text-slate-500">{log.triggerType}</td>
                      <td className="py-2.5 px-3"><StatusPill label={log.status} tone={connectorTone(log.status)} /></td>
                      <td className="py-2.5 px-3 text-right font-mono">{log.recordsReceived} / {log.recordsProcessed} / {log.recordsSkipped} / {log.recordsFailed}</td>
                      <td className="py-2.5 px-3 font-mono">#{log.attemptNumber}</td>
                      <td className="py-2.5 px-3 text-[10px] text-slate-500 max-w-[260px]">{log.errorMessage || 'OK'}</td>
                      <td className="py-2.5 px-3 text-right">
                        {log.connectorId !== 'excel-csv-upload' && (
                          <ActionButton variant="secondary" disabled={syncBusyId === log.id} onClick={() => handleRetryLog(log.id)}>
                            <RotateCcw className="w-3 h-3" /> Retry
                          </ActionButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0f2942]">Historical File Import Jobs ({historyData?.importJobs.length ?? 0} latest shown)</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-[340px]">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3">Uploaded</th>
                    <th className="py-2.5 px-3">Filename</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3 text-right">Valid</th>
                    <th className="py-2.5 px-3 text-right">Rejected</th>
                    <th className="py-2.5 px-3 text-right">Warnings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(historyData?.importJobs || []).map((j: any) => (
                    <tr key={j.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 whitespace-nowrap text-slate-600">{fmtDateTime(j.uploadedAt)}</td>
                      <td className="py-2 px-3 font-semibold text-[#0f2942]">{j.originalFilename}</td>
                      <td className="py-2 px-3"><StatusPill label={j.status} tone={j.status === 'COMMITTED' ? 'green' : j.status === 'FAILED' ? 'red' : 'amber'} /></td>
                      <td className="py-2 px-3 text-right">{j.totalRows}</td>
                      <td className="py-2 px-3 text-right text-emerald-700 font-semibold">{j.validRows}</td>
                      <td className="py-2 px-3 text-right text-rose-700">{j.rejectedRows}</td>
                      <td className="py-2 px-3 text-right text-amber-700">{j.warningCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* TAB 5: CENTRAL COMMERCIAL DATA REPOSITORY */}
      {hubTab === 'repository' && (
        <SurfaceCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0f2942]">Central Commercial Data Repository</h3>
              <p className="text-[11px] text-slate-500">
                Source Operator locked to <strong>Mobily (Saudi Arabia)</strong> · Superseded historical versions preserved: <strong>{repoData?.historicalVersionsCount ?? 0}</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 font-semibold text-[#0f2942] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showHistoricalVersions}
                  onChange={e => setShowHistoricalVersions(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Show Historical Versions
              </label>
              <select value={repoCountryFilter} onChange={e => setRepoCountryFilter(e.target.value)} className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white font-semibold">
                <option value="">All Countries</option>
                {(repoData?.countries || []).map((c: any) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
              <select value={repoPeriodFilter} onChange={e => setRepoPeriodFilter(e.target.value)} className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white font-semibold">
                <option value="">All Periods</option>
                {(repoData?.periods || []).map((p: string) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['traffic', 'Traffic Records'],
                ['revenue', 'Revenue Records'],
                ['cost', 'Cost Records'],
                ['rates', 'Commercial Rates & History'],
                ['countries', 'Countries'],
                ['operators', 'Destination Operators'],
                ['periods', 'Reporting Periods'],
                ['imports', 'Import History']
              ] as [RepoSubTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRepoSubTab(id)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                  repoSubTab === id ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {!repoData ? (
            <div className="py-8 text-center text-xs text-slate-400">Loading repository…</div>
          ) : (repoSubTab === 'traffic' || repoSubTab === 'revenue' || repoSubTab === 'cost') ? (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 px-3">Period</th>
                    <th className="py-2.5 px-3">Source → Destination</th>
                    <th className="py-2.5 px-3">Provenance / Ver</th>
                    {repoSubTab === 'traffic' && <><th className="py-2.5 px-3 text-right">Inc Mins</th><th className="py-2.5 px-3 text-right">Out Mins</th><th className="py-2.5 px-3 text-right">Shares (Inc/Out)</th></>}
                    {repoSubTab === 'revenue' && <><th className="py-2.5 px-3 text-right">Inc Rev</th><th className="py-2.5 px-3 text-right">Out Rev</th><th className="py-2.5 px-3 text-right">Total Rev</th></>}
                    {repoSubTab === 'cost' && <><th className="py-2.5 px-3 text-right">Out Cost/m</th><th className="py-2.5 px-3 text-right">Wholesale Cost</th><th className="py-2.5 px-3 text-right">Net Profit</th></>}
                    <th className="py-2.5 px-3 text-center">Currency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {repoData.records.map((r: any) => (
                    <tr key={r.id} className={r.isLatest ? 'hover:bg-slate-50/70' : 'bg-slate-50 text-slate-400'}>
                      <td className="py-2 px-3 font-mono">{r.reportingPeriod}</td>
                      <td className="py-2 px-3 font-semibold text-[#0f2942]">Mobily → {r.destinationCountry} / {r.destinationOperator}</td>
                      <td className="py-2 px-3">
                        <StatusPill label={`${r.provenance} v${r.version}${r.isLatest ? '' : ' (HIST)'}`} tone={r.isLatest ? 'blue' : 'slate'} />
                        <span className="block text-[9px] text-slate-400 mt-0.5">{r.dataSource}</span>
                      </td>
                      {repoSubTab === 'traffic' && <><td className="py-2 px-3 text-right text-teal-700 font-semibold">{r.incomingMinutes.toLocaleString('en-US')}</td><td className="py-2 px-3 text-right text-blue-700 font-semibold">{r.outgoingMinutes.toLocaleString('en-US')}</td><td className="py-2 px-3 text-right">{r.incomingShare}% / {r.outgoingShare}%</td></>}
                      {repoSubTab === 'revenue' && <><td className="py-2 px-3 text-right">{formatCurrency(r.incomingRevenue, r.currency)}</td><td className="py-2 px-3 text-right">{formatCurrency(r.subscriberRevenue, r.currency)}</td><td className="py-2 px-3 text-right font-bold text-[#0f2942]">{formatCurrency(r.totalRevenue, r.currency)}</td></>}
                      {repoSubTab === 'cost' && <><td className="py-2 px-3 text-right font-mono">{r.outgoingCostRate.toFixed(4)}</td><td className="py-2 px-3 text-right font-bold text-rose-700">{formatCurrency(r.wholesaleCost, r.currency)}</td><td className={`py-2 px-3 text-right font-bold ${r.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatCurrency(r.netProfit, r.currency)}</td></>}
                      <td className="py-2 px-3 text-center font-bold">{r.currency}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : repoSubTab === 'rates' ? (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 px-3">Effective</th>
                    <th className="py-2.5 px-3">Destination</th>
                    <th className="py-2.5 px-3">Direction</th>
                    <th className="py-2.5 px-3 text-right">Previous Rate</th>
                    <th className="py-2.5 px-3 text-right">Current Rate</th>
                    <th className="py-2.5 px-3 text-right">Δ %</th>
                    <th className="py-2.5 px-3">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {repoData.rateHistory.length === 0 ? (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-400">Rate changes will appear here automatically after staged Excel/CSV imports.</td></tr>
                  ) : repoData.rateHistory.map((rh: any) => (
                    <tr key={rh.id}>
                      <td className="py-2 px-3 font-mono">{rh.effectiveDate}</td>
                      <td className="py-2 px-3 font-semibold text-[#0f2942]">{rh.destinationCountry} / {rh.destinationOperator}</td>
                      <td className="py-2 px-3"><StatusPill label={rh.direction} tone="navy" /></td>
                      <td className="py-2 px-3 text-right font-mono">{rh.previousRate !== null ? rh.previousRate.toFixed(4) : '—'}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#0f2942]">{rh.ratePerMinute.toFixed(4)} {rh.currency}</td>
                      <td className={`py-2 px-3 text-right font-bold ${rh.changePct > 0 ? 'text-amber-700' : rh.changePct < 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {rh.changePct !== null ? `${rh.changePct > 0 ? '+' : ''}${rh.changePct}%` : 'New'}
                      </td>
                      <td className="py-2 px-3 text-[10px] text-slate-500">{rh.dataSource} ({rh.provenance})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : repoSubTab === 'countries' ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {repoData.countries.map((c: any) => (
                <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="font-bold text-[#0f2942]">{c.name}</div>
                  <div className="text-[10px] text-slate-500">{c.region}</div>
                </div>
              ))}
            </div>
          ) : repoSubTab === 'operators' ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {repoData.operators.map((o: any) => (
                <div key={o.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="font-bold text-[#0f2942]">{o.name}</div>
                  <div className="text-[10px] font-mono text-slate-500">{o.code}</div>
                </div>
              ))}
            </div>
          ) : repoSubTab === 'periods' ? (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 px-3">Period</th>
                    <th className="py-2.5 px-3 text-right">Records</th>
                    <th className="py-2.5 px-3 text-right">Inc Mins</th>
                    <th className="py-2.5 px-3 text-right">Out Mins</th>
                    <th className="py-2.5 px-3 text-right">Total Revenue</th>
                    <th className="py-2.5 px-3 text-right">Wholesale Cost</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {repoData.periodSummaries.map((p: any) => (
                    <tr key={p.period}>
                      <td className="py-2 px-3 font-mono font-bold text-[#0f2942]">{p.period}</td>
                      <td className="py-2 px-3 text-right">{p.recordCount}</td>
                      <td className="py-2 px-3 text-right">{p.incomingMinutes.toLocaleString('en-US')}</td>
                      <td className="py-2 px-3 text-right">{p.outgoingMinutes.toLocaleString('en-US')}</td>
                      <td className="py-2 px-3 text-right font-semibold">{formatCurrency(p.totalRevenue, DEFAULT_REPORTING_CURRENCY)}</td>
                      <td className="py-2 px-3 text-right text-rose-700">{formatCurrency(p.totalCost, DEFAULT_REPORTING_CURRENCY)}</td>
                      <td className={`py-2 px-3 text-right font-bold ${p.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatCurrency(p.netProfit, DEFAULT_REPORTING_CURRENCY)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 px-3">Uploaded</th>
                    <th className="py-2.5 px-3">Filename</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Valid / Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {repoData.importJobs.map((j: any) => (
                    <tr key={j.id}>
                      <td className="py-2 px-3 whitespace-nowrap text-slate-600">{fmtDateTime(j.uploadedAt)}</td>
                      <td className="py-2 px-3 font-semibold text-[#0f2942]">{j.originalFilename}</td>
                      <td className="py-2 px-3"><StatusPill label={j.status} tone={j.status === 'COMMITTED' ? 'green' : 'amber'} /></td>
                      <td className="py-2 px-3 text-right">{j.validRows} / {j.totalRows}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      )}
    </div>
  );
};

export default DataIntegrationHubView;
