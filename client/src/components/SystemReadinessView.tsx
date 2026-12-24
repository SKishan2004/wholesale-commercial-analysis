import React, { useState, useEffect, useCallback } from 'react';
import {
  Server,
  ShieldCheck,
  Database,
  HardDrive,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Cpu
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { ActionButton, KpiCard, StatusPill, SurfaceCard } from '../design-system/ui';

interface ReadinessCheck {
  id: string;
  category: string;
  title: string;
  status: 'PASS' | 'WARN' | 'PENDING';
  detail: string;
  actionRequired?: string;
}

interface ReadinessReport {
  timestamp: string;
  environment: string;
  reportingCurrency: string;
  runtime: {
    nodeVersion: string;
    platform: string;
    uptimeSeconds: number;
    rssMb: number;
    heapUsedMb: number;
  };
  database: {
    provider: string;
    connected: boolean;
    counts: Record<string, number>;
  };
  backups: {
    count: number;
    latest: {
      tag: string;
      createdAt: string;
      sizeBytes: number;
      sha256Prefix: string;
    } | null;
  };
  summary: {
    totalChecks: number;
    passCount: number;
    warnCount: number;
    pendingCount: number;
    readinessPct: number;
  };
  checks: ReadinessCheck[];
}

function fmtUptime(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export const SystemReadinessView: React.FC = () => {
  const [report, setReport] = useState<ReadinessReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/system-readiness');
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Failed to load system readiness.');
      setReport(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to inspect system readiness.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  return (
    <div className="space-y-5">
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-slate-100 text-[#0f2942] shrink-0">
            <Server className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0f2942]">Production Deployment & System Readiness</h2>
              {report && (
                <StatusPill label={`ENV: ${report.environment.toUpperCase()}`} tone={report.environment === 'production' ? 'green' : 'amber'} />
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Live runtime telemetry, database inventory, backup integrity manifests, and honest pre-production go-live checklist.
            </p>
          </div>
        </div>
        <ActionButton variant="secondary" onClick={loadReport} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Diagnostics
        </ActionButton>
      </SurfaceCard>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">{errorMsg}</div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <KpiCard
              title="Readiness Score"
              value={`${report.summary.readinessPct}%`}
              subtitle={`${report.summary.passCount} Pass · ${report.summary.warnCount} Warn · ${report.summary.pendingCount} Pending`}
              icon={<ShieldCheck className="w-4 h-4" />}
              iconTone="blue"
            />
            <KpiCard
              title="Database Engine"
              value={report.database.provider}
              subtitle={report.database.connected ? 'Ping healthy' : 'Offline'}
              icon={<Database className="w-4 h-4" />}
              iconTone={report.database.provider === 'PostgreSQL' ? 'green' : 'amber'}
            />
            <KpiCard
              title="Backup Manifests"
              value={String(report.backups.count)}
              subtitle={report.backups.latest ? `SHA ${report.backups.latest.sha256Prefix}…` : 'None found'}
              icon={<HardDrive className="w-4 h-4" />}
              iconTone={report.backups.count > 0 ? 'green' : 'red'}
            />
            <KpiCard
              title="Node Runtime"
              value={report.runtime.nodeVersion}
              subtitle={`Uptime ${fmtUptime(report.runtime.uptimeSeconds)}`}
              icon={<Clock className="w-4 h-4" />}
              iconTone="navy"
            />
            <KpiCard
              title="Memory (RSS / Heap)"
              value={`${report.runtime.rssMb} MB`}
              subtitle={`Heap used ${report.runtime.heapUsedMb} MB`}
              icon={<Cpu className="w-4 h-4" />}
              iconTone="teal"
            />
          </div>

          {/* Go-Live Readiness Checklist */}
          <SurfaceCard className="p-5 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#0f2942]">Go-Live Readiness Checklist</h3>
              <p className="text-[11px] text-slate-500">
                Honest status reporting: PENDING items require Mobily IT, IAM, or Finance provisioning before full enterprise rollout.
              </p>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Check</th>
                    <th className="py-2.5 px-3">Current Status & Required Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.checks.map(chk => (
                    <tr key={chk.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusPill
                          label={chk.status}
                          tone={chk.status === 'PASS' ? 'green' : chk.status === 'WARN' ? 'amber' : 'slate'}
                        />
                      </td>
                      <td className="py-3 px-3 text-[10px] font-bold uppercase text-slate-500">{chk.category}</td>
                      <td className="py-3 px-3 font-bold text-[#0f2942] whitespace-nowrap">{chk.title}</td>
                      <td className="py-3 px-3 text-slate-600">
                        <div className="flex items-start gap-1.5">
                          {chk.status === 'PASS' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${chk.status === 'WARN' ? 'text-amber-600' : 'text-slate-400'}`} />
                          )}
                          <div>
                            <span>{chk.detail}</span>
                            {chk.actionRequired && (
                              <span className="block text-[11px] font-semibold text-[#0f2942] mt-0.5">
                                Next: {chk.actionRequired}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SurfaceCard>

          {/* Database Inventory + Latest Backup Details */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <SurfaceCard className="lg:col-span-2 p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0f2942]">Database Record Inventory</h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
                {Object.entries(report.database.counts).map(([k, v]) => (
                  <div key={k} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block truncate">{k}</span>
                    <span className="text-base font-bold text-[#0f2942]">{v.toLocaleString('en-US')}</span>
                  </div>
                ))}
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0f2942]">Latest Verified Backup</h3>
              {report.backups.latest ? (
                <div className="space-y-2 text-xs">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                    <div className="font-bold text-emerald-900 break-all">{report.backups.latest.tag}</div>
                    <div className="text-[11px] text-emerald-800">{new Date(report.backups.latest.createdAt).toLocaleString('en-US')}</div>
                    <div className="text-[10px] font-mono text-emerald-700">
                      {(report.backups.latest.sizeBytes / 1024).toFixed(1)} KB · SHA-256 {report.backups.latest.sha256Prefix}…
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Run <code className="text-[#0f2942]">npm run backup:db</code>, <code className="text-[#0f2942]">npm run verify:backup</code>, or <code className="text-[#0f2942]">npm run export:pg</code> from repo root for automated maintenance & migration prep.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">No backups detected yet.</p>
              )}
            </SurfaceCard>
          </div>
        </>
      )}
    </div>
  );
};

export default SystemReadinessView;
