import React, { useState, useEffect, useCallback } from 'react';
import { ScrollText, Search, RefreshCw, Eye, X, Lock, ChevronLeft, ChevronRight } from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { ActionButton, StatusPill, SurfaceCard } from '../design-system/ui';

interface AuditEventItem {
  id: string;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityVersion: number | null;
  previousValue: unknown;
  newValue: unknown;
  metadata: unknown;
  ipAddress: string | null;
  createdAt: string;
}

function actionTone(action: string): 'green' | 'blue' | 'amber' | 'red' | 'slate' | 'navy' {
  if (action.includes('APPROVED') || action.includes('SUCCESS') || action.includes('CREATED')) return 'green';
  if (action.includes('DENIED') || action.includes('FAILED') || action.includes('REJECTED') || action.includes('BLOCKED')) return 'red';
  if (action.includes('CHANGES') || action.includes('RESET') || action.includes('ROLE')) return 'amber';
  if (action.includes('SUBMIT') || action.includes('COMMIT')) return 'blue';
  return 'slate';
}

export const AuditLogView: React.FC = () => {
  const [data, setData] = useState<{
    total: number;
    page: number;
    totalPages: number;
    filterOptions: { actions: string[]; entityTypes: string[] };
    events: AuditEventItem[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('ALL');
  const [entityType, setEntityType] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditEventItem | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) p.set('search', search.trim());
      if (action !== 'ALL') p.set('action', action);
      if (entityType !== 'ALL') p.set('entityType', entityType);
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const res = await fetch(`/api/audit/events?${p.toString()}`);
      setData(await safeParseJson(res, null));
    } finally {
      setLoading(false);
    }
  }, [page, search, action, entityType, fromDate, toDate]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  return (
    <div className="space-y-5">
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-slate-100 text-[#0f2942] shrink-0">
            <ScrollText className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[#0f2942]">Platform Audit Trail</h2>
              <StatusPill label="Append-Only" tone="navy" />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Immutable record of logins, user/role changes, imports, simulations, approval decisions, and configuration changes. No edit or delete actions exist.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            {data?.total ?? 0} Events
          </span>
          <ActionButton variant="secondary" onClick={loadEvents}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </ActionButton>
        </div>
      </SurfaceCard>

      <SurfaceCard className="p-4 flex flex-wrap items-center gap-3 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={e => { setPage(1); setSearch(e.target.value); }}
            placeholder="Search actor, email, action, record ID…"
            className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={action}
          onChange={e => { setPage(1); setAction(e.target.value); }}
          className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white font-semibold"
        >
          <option value="ALL">All Actions</option>
          {(data?.filterOptions.actions || []).map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <select
          value={entityType}
          onChange={e => { setPage(1); setEntityType(e.target.value); }}
          className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white font-semibold"
        >
          <option value="ALL">All Entities</option>
          {(data?.filterOptions.entityTypes || []).map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <input type="date" value={fromDate} onChange={e => { setPage(1); setFromDate(e.target.value); }} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
        <input type="date" value={toDate} onChange={e => { setPage(1); setToDate(e.target.value); }} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
      </SurfaceCard>

      <SurfaceCard className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Actor & Role</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Entity / Ver</th>
                <th className="py-2.5 px-3">Record ID</th>
                <th className="py-2.5 px-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(!data || data.events.length === 0) ? (
                <tr><td colSpan={6} className="py-8 text-center text-slate-400">No audit events match the active filters.</td></tr>
              ) : data.events.map(ev => (
                <tr key={ev.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                    {new Date(ev.createdAt).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'medium' })}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-[#0f2942]">{ev.actorName}</div>
                    <div className="text-[10px] text-slate-500">{ev.actorEmail} · {ev.actorRole}</div>
                  </td>
                  <td className="py-2.5 px-3"><StatusPill label={ev.action} tone={actionTone(ev.action)} /></td>
                  <td className="py-2.5 px-3 font-semibold text-slate-700">
                    {ev.entityType}
                    {ev.entityVersion !== null && <span className="ml-1 text-[10px] text-blue-700 font-mono">v{ev.entityVersion}</span>}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[10px] text-slate-500 max-w-[160px] truncate">{ev.entityId || '—'}</td>
                  <td className="py-2.5 px-3 text-right">
                    <ActionButton variant="secondary" onClick={() => setSelected(ev)}>
                      <Eye className="w-3 h-3" /> Inspect
                    </ActionButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {data && data.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Page {data.page} of {data.totalPages} ({data.total} total)</span>
            <div className="flex items-center gap-2">
              <ActionButton variant="secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </ActionButton>
              <ActionButton variant="secondary" disabled={page >= data.totalPages} onClick={() => setPage(p => p + 1)}>
                Next <ChevronRight className="w-3.5 h-3.5" />
              </ActionButton>
            </div>
          </div>
        )}
      </SurfaceCard>

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <SurfaceCard className="w-full max-w-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Audit Event Details</h3>
                <p className="text-[11px] text-slate-500 font-mono">{selected.id}</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Actor</span>
                <span className="font-bold text-[#0f2942]">{selected.actorName} ({selected.actorRole})</span>
                <span className="block text-[10px] text-slate-500">{selected.actorEmail}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Action & Timestamp</span>
                <StatusPill label={selected.action} tone={actionTone(selected.action)} />
                <span className="block text-[10px] font-mono text-slate-500 mt-1">{new Date(selected.createdAt).toISOString()}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">Previous Value</div>
                <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[10px] overflow-x-auto max-h-48">
                  {selected.previousValue !== null ? JSON.stringify(selected.previousValue, null, 2) : '—'}
                </pre>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">New Value</div>
                <pre className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200 text-[10px] overflow-x-auto max-h-48">
                  {selected.newValue !== null ? JSON.stringify(selected.newValue, null, 2) : '—'}
                </pre>
              </div>
            </div>

            {selected.metadata !== null && (
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">Metadata</div>
                <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[10px] overflow-x-auto">
                  {JSON.stringify(selected.metadata, null, 2)}
                </pre>
              </div>
            )}
          </SurfaceCard>
        </div>
      )}
    </div>
  );
};

export default AuditLogView;
