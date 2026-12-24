import React, { useState, useEffect, useCallback } from 'react';
import {
  ClipboardCheck,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Plus,
  Eye,
  X,
  Send,
  RefreshCw,
  GitBranch,
  ShieldCheck,
  FileCheck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { safeParseJson } from '../utils/apiUtils';
import { formatCurrency } from '../utils/currencyUtils';
import { ActionButton, KpiCard, StatusPill, SurfaceCard } from '../design-system/ui';

type ApprovalStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'CHANGES_REQUESTED';

interface ApprovalEventItem {
  id: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  actorName: string;
  actorRole: string;
  comment: string | null;
  version: number;
  createdAt: string;
}

interface ApprovalRequestItem {
  id: string;
  scenarioName: string;
  sourceSimulationName: string | null;
  destinationCountry: string | null;
  destinationOperator: string | null;
  version: number;
  status: ApprovalStatus;
  submittedByUserId: string;
  submittedByName: string;
  submittedByRole: string;
  assignedApproverName: string | null;
  reviewedByName: string | null;
  reviewedByRole: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decisionComment: string | null;
  submissionNotes: string | null;
  snapshotHash: string;
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingRevenueRate: number;
  totalIncomingRevenue: number;
  totalSubscriberRevenue: number;
  totalRevenue: number;
  totalWholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
  baselineVarianceProfit: number | null;
  currency: string;
  carriers: any[];
  approvedDecisionId: string | null;
  ageingHours: number;
  ageingDays: number;
  createdAt: string;
  events: ApprovalEventItem[];
}

function statusPillTone(status: ApprovalStatus): 'slate' | 'blue' | 'amber' | 'green' | 'red' {
  if (status === 'APPROVED') return 'green';
  if (status === 'REJECTED') return 'red';
  if (status === 'CHANGES_REQUESTED') return 'amber';
  if (status === 'UNDER_REVIEW' || status === 'SUBMITTED') return 'blue';
  return 'slate';
}

export const ApprovalManagementView: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const canSubmit = hasPermission('approvals:submit');
  const canDecide = hasPermission('approvals:decide');

  const [data, setData] = useState<{
    summary: any;
    filterOptions: { countries: string[]; owners: string[] };
    availableApprovers: { id: string; displayName: string; role: string }[];
    requests: ApprovalRequestItem[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [operatorFilter, setOperatorFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Detail review modal
  const [selected, setSelected] = useState<ApprovalRequestItem | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Submit new request modal
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [savedSims, setSavedSims] = useState<any[]>([]);
  const [finalScenario, setFinalScenario] = useState<any | null>(null);
  const [sourceChoice, setSourceChoice] = useState<string>('final');
  const [assignedApproverId, setAssignedApproverId] = useState<string>('');
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [submitImmediately, setSubmitImmediately] = useState(true);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (statusFilter !== 'ALL') p.set('status', statusFilter);
      if (countryFilter !== 'ALL') p.set('country', countryFilter);
      if (ownerFilter.trim()) p.set('owner', ownerFilter.trim());
      if (operatorFilter.trim()) p.set('operator', operatorFilter.trim());
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const res = await fetch(`/api/approvals/requests?${p.toString()}`);
      setData(await safeParseJson(res, null));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, countryFilter, ownerFilter, operatorFilter, fromDate, toDate]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const openSubmitModal = async () => {
    setNotice(null);
    setSubmitModalOpen(true);
    try {
      const [simRes, finalRes] = await Promise.all([
        fetch('/api/simulations'),
        fetch('/api/final-scenario')
      ]);
      const sd = await safeParseJson(simRes, { simulations: [] });
      const fd = await safeParseJson(finalRes, { finalScenario: null });
      setSavedSims((sd.simulations || []).filter((s: any) => s.isSaved));
      setFinalScenario(fd.finalScenario || null);
    } catch {
      // ignore
    }
  };

  const handleSubmitNewScenario = async () => {
    setActionBusy(true);
    setNotice(null);
    try {
      let payload: any = null;
      if (sourceChoice === 'final' && finalScenario) {
        payload = {
          scenarioRefId: finalScenario.id,
          scenarioName: finalScenario.name || 'Final Commercial Scenario',
          sourceSimulationName: 'Final Scenario',
          destinationCountry: finalScenario.destinationCountry || 'GLOBAL',
          destinationOperator: finalScenario.destinationOperator || 'Consolidated',
          outgoingMinutes: finalScenario.outgoingMinutes,
          incomingMinutes: finalScenario.incomingMinutes,
          outgoingRevenueRate: finalScenario.outgoingRevenueRate,
          carriers: (finalScenario.carrierResults || []).map((c: any) => ({
            carrierName: c.carrierName,
            outgoingShare: c.outgoingSharePct,
            incomingShare: c.incomingSharePct,
            incomingRevenueRate: c.incomingRevenueRate,
            outgoingCostRate: c.outgoingCostRate
          }))
        };
      } else {
        const sim = savedSims.find(s => s.id === sourceChoice);
        if (!sim) throw new Error('Please choose a valid scenario source.');
        payload = {
          scenarioRefId: sim.id,
          scenarioName: sim.name,
          sourceSimulationName: sim.name,
          destinationCountry: sim.destinationCountry || 'UNSPECIFIED',
          destinationOperator: sim.destinationOperator || sim.name,
          outgoingMinutes: sim.outgoingMinutes,
          incomingMinutes: sim.incomingMinutes,
          outgoingRevenueRate: sim.outgoingRevenueRate,
          carriers: (sim.carrierResults || []).map((c: any) => ({
            carrierName: c.carrierName,
            outgoingShare: c.outgoingSharePct,
            incomingShare: c.incomingSharePct,
            incomingRevenueRate: c.incomingRevenueRate,
            outgoingCostRate: c.outgoingCostRate
          }))
        };
      }

      const res = await fetch('/api/approvals/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          assignedApproverId: assignedApproverId || null,
          submissionNotes: submissionNotes.trim() || undefined,
          submitImmediately
        })
      });
      const resData = await safeParseJson(res, null);
      if (!res.ok) throw new Error(resData?.error || 'Failed to submit approval request.');

      setSubmitModalOpen(false);
      setSubmissionNotes('');
      setNotice({
        type: 'success',
        text: `${submitImmediately ? 'Submitted' : 'Created draft'} "${resData.request.scenarioName}" (v${resData.request.version}) with frozen snapshot hash.`
      });
      await loadRequests();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Submission failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleDecision = async (action: 'START_REVIEW' | 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES') => {
    if (!selected) return;
    setActionBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/approvals/requests/${selected.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, comment: decisionComment.trim() || undefined })
      });
      const resData = await safeParseJson(res, null);
      if (!res.ok) throw new Error(resData?.error || 'Action failed.');
      setSelected(resData.request);
      setDecisionComment('');
      setNotice({
        type: 'success',
        text: `Decision recorded: ${resData.request.status.replace(/_/g, ' ')}${resData.request.approvedDecisionId ? ' (logged to Approval History)' : ''}.`
      });
      await loadRequests();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Decision failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmitDraft = async (id: string) => {
    setActionBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/approvals/requests/${id}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const resData = await safeParseJson(res, null);
      if (!res.ok) throw new Error(resData?.error || 'Submit failed.');
      setSelected(resData.request);
      setNotice({ type: 'success', text: `Scenario submitted for approval (v${resData.request.version}).` });
      await loadRequests();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Submit failed.' });
    } finally {
      setActionBusy(false);
    }
  };

  const handleNewVersion = async (id: string) => {
    setActionBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/approvals/requests/${id}/new-version`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submissionNotes: decisionComment.trim() || undefined, submitImmediately: false })
      });
      const resData = await safeParseJson(res, null);
      if (!res.ok) throw new Error(resData?.error || 'Failed to create new version.');
      setSelected(resData.request);
      setDecisionComment('');
      setNotice({ type: 'success', text: `Created new editable draft v${resData.request.version} (previous snapshot preserved intact).` });
      await loadRequests();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Failed to create new version.' });
    } finally {
      setActionBusy(false);
    }
  };

  const s = data?.summary || { pending: 0, submitted: 0, underReview: 0, approved: 0, rejected: 0, changesRequested: 0, avgPendingAgeingHours: 0 };

  return (
    <div className="space-y-5">
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 shrink-0">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0f2942]">Commercial Approval Management</h2>
              <StatusPill label={`Role: ${user?.role || ''}`} tone="blue" />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Immutable snapshot-based approval lifecycle (Draft → Submitted → Under Review → Approved / Rejected / Changes Requested). Separation of duties & audit logging enforced on backend.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ActionButton variant="secondary" onClick={loadRequests}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </ActionButton>
          {canSubmit && (
            <ActionButton variant="primary" onClick={openSubmitModal}>
              <Plus className="w-3.5 h-3.5" /> Submit Scenario
            </ActionButton>
          )}
        </div>
      </SurfaceCard>

      {notice && (
        <div className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${notice.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] underline cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <KpiCard title="Pending Queue" value={String(s.pending)} subtitle={`Submitted ${s.submitted} · Review ${s.underReview}`} icon={<Clock className="w-4 h-4" />} iconTone="blue" />
        <KpiCard title="Avg Pending Ageing" value={`${s.avgPendingAgeingHours}h`} subtitle="Hours since submission" icon={<Clock className="w-4 h-4" />} iconTone="amber" />
        <KpiCard title="Submitted" value={String(s.submitted)} subtitle="Awaiting reviewer" icon={<Send className="w-4 h-4" />} iconTone="navy" />
        <KpiCard title="Approved" value={String(s.approved)} subtitle="Synced to Approval History" icon={<CheckCircle2 className="w-4 h-4" />} iconTone="green" valueTone="green" />
        <KpiCard title="Changes Req." value={String(s.changesRequested)} subtitle="Needs new version" icon={<AlertTriangle className="w-4 h-4" />} iconTone="amber" valueTone="amber" />
        <KpiCard title="Rejected" value={String(s.rejected)} subtitle="Declined with comment" icon={<XCircle className="w-4 h-4" />} iconTone="red" valueTone={s.rejected > 0 ? 'red' : 'default'} />
      </div>

      {/* Filters */}
      <SurfaceCard className="p-4 flex flex-wrap items-center gap-3 text-xs">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white font-semibold">
          <option value="ALL">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="SUBMITTED">Submitted</option>
          <option value="UNDER_REVIEW">Under Review</option>
          <option value="APPROVED">Approved</option>
          <option value="CHANGES_REQUESTED">Changes Requested</option>
          <option value="REJECTED">Rejected</option>
        </select>
        <select value={countryFilter} onChange={e => setCountryFilter(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white font-semibold">
          <option value="ALL">All Countries</option>
          {(data?.filterOptions.countries || []).map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <input type="text" value={operatorFilter} onChange={e => setOperatorFilter(e.target.value)} placeholder="Destination operator…" className="px-3 py-1.5 border border-slate-200 rounded-lg" />
        <input type="text" value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)} placeholder="Scenario owner…" className="px-3 py-1.5 border border-slate-200 rounded-lg" />
        <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
        <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="px-2.5 py-1.5 border border-slate-200 rounded-lg" />
      </SurfaceCard>

      {/* Queue Table */}
      <SurfaceCard className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse tabular-nums">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-3">Scenario / Ver</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Owner / Approver</th>
                <th className="py-3 px-3">Ageing</th>
                <th className="py-3 px-3 text-right">Revenue</th>
                <th className="py-3 px-3 text-right">Cost</th>
                <th className="py-3 px-3 text-right">Net Profit (Margin)</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(!data || data.requests.length === 0) ? (
                <tr><td colSpan={8} className="py-8 text-center text-slate-400">No approval requests found. Commercial Managers or Administrators can submit a scenario above.</td></tr>
              ) : data.requests.map(r => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-3">
                    <div className="font-bold text-[#0f2942]">{r.scenarioName} <span className="text-[10px] font-mono text-blue-700">v{r.version}</span></div>
                    <div className="text-[10px] text-slate-500">{r.destinationCountry || 'GLOBAL'} / {r.destinationOperator || 'Consolidated'}</div>
                  </td>
                  <td className="py-3 px-3">
                    <StatusPill label={r.status.replace(/_/g, ' ')} tone={statusPillTone(r.status)} />
                    <div className="text-[9px] text-slate-400 mt-0.5">{r.submittedAt ? new Date(r.submittedAt).toLocaleDateString('en-US') : 'Not submitted'}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-[#0f2942]">{r.submittedByName}</div>
                    <div className="text-[10px] text-slate-500">Approver: {r.assignedApproverName || r.reviewedByName || 'Unassigned'}</div>
                  </td>
                  <td className="py-3 px-3 font-semibold text-slate-600">
                    {r.ageingDays >= 1 ? `${r.ageingDays}d` : `${r.ageingHours}h`}
                  </td>
                  <td className="py-3 px-3 text-right font-semibold text-[#0f2942]">{formatCurrency(r.totalRevenue, r.currency as any)}</td>
                  <td className="py-3 px-3 text-right text-rose-700 font-semibold">{formatCurrency(r.totalWholesaleCost, r.currency as any)}</td>
                  <td className="py-3 px-3 text-right">
                    <span className={`font-bold ${r.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatCurrency(r.netProfit, r.currency as any)}</span>
                    <span className="block text-[10px] text-slate-500">{r.profitMarginPct.toFixed(2)}% margin</span>
                  </td>
                  <td className="py-3 px-3 text-right">
                    <ActionButton variant="secondary" onClick={() => { setSelected(r); setDecisionComment(''); }}>
                      <Eye className="w-3.5 h-3.5" /> Review
                    </ActionButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SurfaceCard>

      {/* Submit Scenario Modal */}
      {submitModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <SurfaceCard className="w-full max-w-lg p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-[#0f2942]">Submit Scenario for Formal Approval</h3>
              <button type="button" onClick={() => setSubmitModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Source Scenario Snapshot</label>
                <select value={sourceChoice} onChange={e => setSourceChoice(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-semibold">
                  {finalScenario && <option value="final">Active Final Scenario — {finalScenario.name}</option>}
                  {savedSims.map(sim => (
                    <option key={sim.id} value={sim.id}>Saved Simulation — {sim.name} ({sim.destinationCountry})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Assign Approver (Optional)</label>
                <select value={assignedApproverId} onChange={e => setAssignedApproverId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-semibold">
                  <option value="">Any authorized Approver / Admin</option>
                  {(data?.availableApprovers || []).map(a => (
                    <option key={a.id} value={a.id}>{a.displayName} ({a.role})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Submission Notes</label>
                <textarea rows={3} value={submissionNotes} onChange={e => setSubmissionNotes(e.target.value)} placeholder="Explain commercial rationale, rate negotiations, or routing notes…" className="w-full px-3 py-2 border border-slate-200 rounded-lg" />
              </div>
              <label className="inline-flex items-center gap-2 font-semibold text-[#0f2942] cursor-pointer">
                <input type="checkbox" checked={submitImmediately} onChange={e => setSubmitImmediately(e.target.checked)} className="rounded border-slate-300 text-blue-600" />
                Submit immediately (otherwise save as DRAFT)
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <ActionButton variant="secondary" onClick={() => setSubmitModalOpen(false)}>Cancel</ActionButton>
              <ActionButton variant="primary" disabled={actionBusy} onClick={handleSubmitNewScenario}>
                <Send className="w-3.5 h-3.5" /> {submitImmediately ? 'Submit Snapshot' : 'Save Draft'}
              </ActionButton>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* Detailed Scenario Review Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <SurfaceCard className="w-full max-w-4xl p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#0f2942]">{selected.scenarioName} (v{selected.version})</h3>
                  <StatusPill label={selected.status.replace(/_/g, ' ')} tone={statusPillTone(selected.status)} />
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Owner: <strong>{selected.submittedByName}</strong> ({selected.submittedByRole}) · Frozen SHA-256: <code className="text-[10px]">{selected.snapshotHash.slice(0, 16)}…</code>
                </p>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Revenue</span>
                <span className="text-sm font-bold text-blue-700">{formatCurrency(selected.totalRevenue, selected.currency as any)}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Wholesale Cost</span>
                <span className="text-sm font-bold text-rose-700">{formatCurrency(selected.totalWholesaleCost, selected.currency as any)}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Net Profit</span>
                <span className={`text-sm font-black ${selected.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatCurrency(selected.netProfit, selected.currency as any)}</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Profit Margin</span>
                <span className="text-sm font-bold text-[#0f2942]">{selected.profitMarginPct.toFixed(2)}%</span>
              </div>
            </div>

            {/* Frozen Carriers Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-2 px-3">Operator</th>
                    <th className="py-2 px-3 text-right">Out % / Inc %</th>
                    <th className="py-2 px-3 text-right">Inc Rate / Out Cost</th>
                    <th className="py-2 px-3 text-right">Revenue</th>
                    <th className="py-2 px-3 text-right">Cost</th>
                    <th className="py-2 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selected.carriers.map((c: any, idx: number) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 font-bold text-[#0f2942]">{c.carrierName}</td>
                      <td className="py-2 px-3 text-right">{c.outgoingSharePct}% / {c.incomingSharePct}%</td>
                      <td className="py-2 px-3 text-right font-mono">{Number(c.incomingRevenueRate).toFixed(4)} / {Number(c.outgoingCostRate).toFixed(4)}</td>
                      <td className="py-2 px-3 text-right">{formatCurrency(c.totalRevenue, selected.currency as any)}</td>
                      <td className="py-2 px-3 text-right text-rose-700">{formatCurrency(c.wholesaleCost, selected.currency as any)}</td>
                      <td className={`py-2 px-3 text-right font-bold ${c.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatCurrency(c.netProfit, selected.currency as any)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Event Timeline */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Approval Audit Timeline</h4>
              <div className="space-y-2">
                {selected.events.map(ev => (
                  <div key={ev.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex flex-wrap justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#0f2942]">{ev.actorName}</span> <span className="text-[10px] text-slate-500">({ev.actorRole})</span> → <StatusPill label={ev.action} tone={ev.action === 'APPROVED' ? 'green' : ev.action === 'REJECTED' ? 'red' : 'blue'} />
                      {ev.comment && <p className="text-[11px] text-slate-600 mt-1 italic">“{ev.comment}”</p>}
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">{new Date(ev.createdAt).toLocaleString('en-US')}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Action Panel */}
            <div className="pt-3 border-t border-slate-100 space-y-3">
              <textarea
                rows={2}
                value={decisionComment}
                onChange={e => setDecisionComment(e.target.value)}
                placeholder="Decision comment (required when rejecting or requesting changes)…"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {canSubmit && (selected.status === 'DRAFT' || selected.status === 'CHANGES_REQUESTED') && (
                    <ActionButton variant="primary" disabled={actionBusy} onClick={() => handleSubmitDraft(selected.id)}>
                      <Send className="w-3.5 h-3.5" /> Submit for Review
                    </ActionButton>
                  )}
                  {canSubmit && (selected.status === 'REJECTED' || selected.status === 'CHANGES_REQUESTED' || selected.status === 'APPROVED') && (
                    <ActionButton variant="secondary" disabled={actionBusy} onClick={() => handleNewVersion(selected.id)}>
                      <GitBranch className="w-3.5 h-3.5" /> Create New Version (v{selected.version + 1})
                    </ActionButton>
                  )}
                </div>

                {canDecide && (selected.status === 'SUBMITTED' || selected.status === 'UNDER_REVIEW') && (
                  <div className="flex flex-wrap items-center gap-2">
                    {selected.status === 'SUBMITTED' && (
                      <ActionButton variant="secondary" disabled={actionBusy} onClick={() => handleDecision('START_REVIEW')}>
                        <ShieldCheck className="w-3.5 h-3.5" /> Start Review
                      </ActionButton>
                    )}
                    <ActionButton variant="danger" disabled={actionBusy} onClick={() => handleDecision('REJECT')}>
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </ActionButton>
                    <ActionButton variant="secondary" disabled={actionBusy} onClick={() => handleDecision('REQUEST_CHANGES')}>
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Request Changes
                    </ActionButton>
                    <ActionButton variant="success" disabled={actionBusy} onClick={() => handleDecision('APPROVE')}>
                      <FileCheck className="w-3.5 h-3.5" /> Approve
                    </ActionButton>
                  </div>
                )}
              </div>
            </div>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
};

export default ApprovalManagementView;
