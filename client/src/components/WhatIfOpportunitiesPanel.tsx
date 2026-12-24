import React, { useState, useEffect, useMemo, useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  Award,
  Plus,
  Trash2,
  Sliders,
  ArrowRight,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
  TrendingDown
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import {
  COLORS,
  CHART_LEGEND_BASE,
  CHART_TOOLTIP_BASE,
  buildRevenueWaterfallOption,
  fmtCompact
} from '../design-system/tokens';
import { ActionButton, ChartCard, StatusPill, SurfaceCard } from '../design-system/ui';

export interface WhatIfCorridorOption {
  id?: string;
  country: string;
  operator: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  incomingRevenueRate: number;
  outgoingRevenueRate: number;
  outgoingCostRate: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
  status: string;
  currency: string;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
}

interface ProposedDraft {
  id: string;
  name: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  incomingRevenueRate: number;
  outgoingRevenueRate: number;
  outgoingCostRate: number;
  outgoingShare: number;
  incomingShare: number;
}

interface MetricVariance {
  label: string;
  unit: 'mins' | 'currency' | 'pct';
  currentValue: number;
  proposedValue: number;
  absoluteDiff: number;
  percentageDiff: number | null;
}

interface ScenarioEvalResult {
  name: string;
  metrics: {
    incomingMinutes: number;
    outgoingMinutes: number;
    incomingRevenue: number;
    subscriberRevenue: number;
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
  variances: MetricVariance[];
}

interface WhatIfApiResponse {
  country: string;
  operator: string;
  currency: string;
  current: {
    metrics: ScenarioEvalResult['metrics'];
  };
  scenarios: ScenarioEvalResult[];
  mostProfitable: {
    name: string;
    netProfit: number;
    profitMarginPct: number;
    netProfitDeltaVsCurrent: number;
    marginDeltaPtsVsCurrent: number;
    explanation: string;
  };
  advisoryNotice: string;
}

interface WhatIfOpportunitiesPanelProps {
  corridors: WhatIfCorridorOption[];
  initialCorridorKey?: string;
  onOpenInSimulator: (country: string, operator: string, simId?: string) => void;
}

const fmtVal = (val: number, unit: 'mins' | 'currency' | 'pct', currency: string) => {
  if (unit === 'mins') return `${Math.round(val).toLocaleString('en-US')} mins`;
  if (unit === 'pct') return `${val.toFixed(2)}%`;
  return `${currency} ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

function buildDefaultProposals(c: WhatIfCorridorOption): ProposedDraft[] {
  const r2 = (n: number) => Math.max(0, Math.round(n * 100) / 100);
  return [
    {
      id: 'prop-a',
      name: 'Proposed A: Rate Optimization',
      incomingMinutes: c.incomingMinutes,
      outgoingMinutes: c.outgoingMinutes,
      incomingRevenueRate: r2(c.incomingRevenueRate * 1.05),
      outgoingRevenueRate: c.outgoingRevenueRate,
      outgoingCostRate: r2(c.outgoingCostRate * 0.9),
      outgoingShare: 100,
      incomingShare: 100
    },
    {
      id: 'prop-b',
      name: 'Proposed B: Traffic Growth (+15%)',
      incomingMinutes: Math.round(c.incomingMinutes * 1.15),
      outgoingMinutes: Math.round(c.outgoingMinutes * 1.15),
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingRevenueRate: c.outgoingRevenueRate,
      outgoingCostRate: r2(c.outgoingCostRate * 0.97),
      outgoingShare: 100,
      incomingShare: 100
    }
  ];
}

export const WhatIfOpportunitiesPanel: React.FC<WhatIfOpportunitiesPanelProps> = ({
  corridors,
  initialCorridorKey,
  onOpenInSimulator
}) => {
  const keyOf = (c: WhatIfCorridorOption) => `${c.country}::${c.operator}`;
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [proposals, setProposals] = useState<ProposedDraft[]>([]);
  const [result, setResult] = useState<WhatIfApiResponse | null>(null);
  const [activeVarianceIdx, setActiveVarianceIdx] = useState<number>(0);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync selected corridor when corridors or incoming jump target changes
  useEffect(() => {
    if (corridors.length === 0) {
      setSelectedKey('');
      setProposals([]);
      setResult(null);
      return;
    }
    const target =
      (initialCorridorKey && corridors.find(c => keyOf(c) === initialCorridorKey)) ||
      corridors.find(c => keyOf(c) === selectedKey) ||
      corridors[0];
    const nextKey = keyOf(target);
    if (nextKey !== selectedKey) {
      setSelectedKey(nextKey);
      setProposals(buildDefaultProposals(target));
      setActiveVarianceIdx(0);
    }
  }, [corridors, initialCorridorKey]);

  const selectedCorridor = useMemo(
    () => corridors.find(c => keyOf(c) === selectedKey) || corridors[0] || null,
    [corridors, selectedKey]
  );

  const handleSelectCorridor = (nextKey: string) => {
    const found = corridors.find(c => keyOf(c) === nextKey);
    if (!found) return;
    setSelectedKey(nextKey);
    setProposals(buildDefaultProposals(found));
    setActiveVarianceIdx(0);
  };

  const evaluate = useCallback(async () => {
    if (!selectedCorridor || proposals.length === 0) return;
    setEvaluating(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/intelligence/what-if', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country: selectedCorridor.country,
          operator: selectedCorridor.operator,
          currency: selectedCorridor.currency,
          current: {
            outgoingMinutes: selectedCorridor.outgoingMinutes,
            incomingMinutes: selectedCorridor.incomingMinutes,
            outgoingRevenueRate: selectedCorridor.outgoingRevenueRate,
            incomingRevenueRate: selectedCorridor.incomingRevenueRate,
            outgoingCostRate: selectedCorridor.outgoingCostRate,
            outgoingShare: 100,
            incomingShare: 100
          },
          proposedScenarios: proposals.map(p => ({
            name: p.name.trim() || 'Proposed Scenario',
            outgoingMinutes: Number(p.outgoingMinutes) || 0,
            incomingMinutes: Number(p.incomingMinutes) || 0,
            outgoingRevenueRate: Number(p.outgoingRevenueRate) || 0,
            incomingRevenueRate: Number(p.incomingRevenueRate) || 0,
            outgoingCostRate: Number(p.outgoingCostRate) || 0,
            outgoingShare: Number(p.outgoingShare) || 0,
            incomingShare: Number(p.incomingShare) || 0
          }))
        })
      });
      if (!res.ok) {
        const err = await safeParseJson(res, {});
        throw new Error(err.error || 'Failed to evaluate what-if scenarios.');
      }
      setResult(await safeParseJson<WhatIfApiResponse>(res));
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to compute what-if scenarios.');
    } finally {
      setEvaluating(false);
    }
  }, [selectedCorridor, proposals]);

  useEffect(() => {
    const timer = setTimeout(evaluate, 180);
    return () => clearTimeout(timer);
  }, [evaluate]);

  const updateProposal = (idx: number, field: keyof ProposedDraft, value: string | number) => {
    setProposals(prev => prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)));
  };

  const addProposal = () => {
    if (!selectedCorridor || proposals.length >= 4) return;
    const label = String.fromCharCode(65 + proposals.length);
    setProposals(prev => [
      ...prev,
      {
        id: `prop-${Date.now()}`,
        name: `Proposed ${label}: Custom`,
        incomingMinutes: selectedCorridor.incomingMinutes,
        outgoingMinutes: selectedCorridor.outgoingMinutes,
        incomingRevenueRate: selectedCorridor.incomingRevenueRate,
        outgoingRevenueRate: selectedCorridor.outgoingRevenueRate,
        outgoingCostRate: selectedCorridor.outgoingCostRate,
        outgoingShare: 100,
        incomingShare: 100
      }
    ]);
  };

  const removeProposal = (idx: number) => {
    if (proposals.length <= 1) return;
    setProposals(prev => prev.filter((_, i) => i !== idx));
    setActiveVarianceIdx(0);
  };

  const currency = result?.currency || selectedCorridor?.currency || 'SAR';
  const safeVarianceIdx = Math.min(activeVarianceIdx, Math.max(0, (result?.scenarios.length || 1) - 1));
  const activeVarianceScenario = result?.scenarios[safeVarianceIdx] || null;

  const comparisonBarOption = useMemo(() => {
    if (!result) return {};
    const names = ['Current', ...result.scenarios.map(s => s.name)];
    const items = [result.current.metrics, ...result.scenarios.map(s => s.metrics)];

    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        valueFormatter: (v: number) =>
          `${currency} ${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      },
      legend: {
        ...CHART_LEGEND_BASE,
        data: ['Total Revenue', 'Wholesale Cost', 'Net Profit']
      },
      grid: { left: 10, right: 16, top: 36, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 10, fontWeight: 600 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) }
      },
      series: [
        {
          name: 'Total Revenue',
          type: 'bar',
          barMaxWidth: 28,
          data: items.map(m => m.totalRevenue),
          itemStyle: { color: COLORS.blue, borderRadius: [4, 4, 0, 0] }
        },
        {
          name: 'Wholesale Cost',
          type: 'bar',
          barMaxWidth: 28,
          data: items.map(m => m.wholesaleCost),
          itemStyle: { color: COLORS.red, borderRadius: [4, 4, 0, 0] }
        },
        {
          name: 'Net Profit',
          type: 'bar',
          barMaxWidth: 28,
          data: items.map(m => ({
            value: m.netProfit,
            itemStyle: {
              color: m.netProfit >= 0 ? COLORS.green : COLORS.red,
              borderRadius: m.netProfit >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4]
            }
          }))
        }
      ]
    };
  }, [result, currency]);

  const waterfallOption = useMemo(() => {
    const m = activeVarianceScenario?.metrics || result?.current.metrics;
    if (!m) return {};
    return buildRevenueWaterfallOption({
      incomingRevenue: m.incomingRevenue,
      subscriberRevenue: m.subscriberRevenue,
      totalRevenue: m.totalRevenue,
      wholesaleCost: m.wholesaleCost,
      netProfit: m.netProfit,
      currency
    });
  }, [activeVarianceScenario, result, currency]);

  if (corridors.length === 0) {
    return (
      <SurfaceCard className="p-10 text-center space-y-2">
        <Sliders className="w-8 h-8 text-slate-300 mx-auto" />
        <h3 className="text-sm font-bold text-[#0f2942]">No corridors available for What-If Analysis</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Switch to Demo Showcase (Sample) or save at least one operator simulation in Operators &amp; Simulations to run What-If comparisons.
        </p>
      </SurfaceCard>
    );
  }

  return (
    <div className="space-y-5">
      {/* Corridor Selector + Actions */}
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
              Destination Corridor
            </label>
            <select
              value={selectedKey}
              onChange={(e) => handleSelectCorridor(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-[#0f2942] min-w-[260px]"
            >
              {corridors.map(c => (
                <option key={keyOf(c)} value={keyOf(c)}>
                  {c.country} — {c.operator} ({c.profitMarginPct.toFixed(1)}%)
                </option>
              ))}
            </select>
          </div>
          {selectedCorridor && (
            <div className="pt-4">
              <StatusPill
                label={selectedCorridor.provenance}
                tone={
                  selectedCorridor.provenance === 'SAMPLE'
                    ? 'amber'
                    : selectedCorridor.provenance === 'ACTUAL'
                      ? 'green'
                      : 'blue'
                }
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ActionButton variant="secondary" onClick={addProposal} disabled={proposals.length >= 4}>
            <Plus className="w-3.5 h-3.5" /> Add Scenario
          </ActionButton>
          <ActionButton
            variant="secondary"
            onClick={() => selectedCorridor && setProposals(buildDefaultProposals(selectedCorridor))}
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Proposals
          </ActionButton>
          {selectedCorridor && selectedCorridor.provenance === 'SIMULATED' && (
            <ActionButton
              variant="primary"
              onClick={() =>
                onOpenInSimulator(selectedCorridor.country, selectedCorridor.operator, selectedCorridor.id)
              }
            >
              Open in Simulator <ArrowRight className="w-3.5 h-3.5" />
            </ActionButton>
          )}
        </div>
      </SurfaceCard>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Most Profitable Highlight */}
      {result && (
        <SurfaceCard className="p-4 border-l-4 border-l-emerald-600 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  Most Profitable Evaluated Option
                </span>
                {evaluating && <span className="text-[10px] text-slate-400">Recalculating…</span>}
              </div>
              <h4 className="text-sm font-bold text-[#0f2942] mt-0.5">{result.mostProfitable.name}</h4>
              <p className="text-xs text-slate-600 mt-0.5">{result.mostProfitable.explanation}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 text-right shrink-0">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">Net Profit</span>
              <span className={`text-lg font-bold tabular-nums ${result.mostProfitable.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {currency} {result.mostProfitable.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-500 block">Margin</span>
              <span className={`text-lg font-bold tabular-nums ${result.mostProfitable.profitMarginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {result.mostProfitable.profitMarginPct.toFixed(2)}%
              </span>
            </div>
          </div>
        </SurfaceCard>
      )}

      {/* Editable Proposed Scenarios Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {proposals.map((prop, idx) => (
          <SurfaceCard key={prop.id} className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <input
                type="text"
                value={prop.name}
                onChange={(e) => updateProposal(idx, 'name', e.target.value)}
                className="text-xs font-bold text-[#0f2942] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 flex-1"
              />
              {proposals.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeProposal(idx)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                  title="Remove scenario"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Inc Mins</label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={prop.incomingMinutes}
                  onChange={(e) => updateProposal(idx, 'incomingMinutes', Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums font-semibold text-[#0f2942]"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Out Mins</label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={prop.outgoingMinutes}
                  onChange={(e) => updateProposal(idx, 'outgoingMinutes', Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums font-semibold text-[#0f2942]"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Inc Rev ({currency}/m)</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={prop.incomingRevenueRate}
                  onChange={(e) => updateProposal(idx, 'incomingRevenueRate', Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums font-semibold text-teal-800"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Out Rev ({currency}/m)</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={prop.outgoingRevenueRate}
                  onChange={(e) => updateProposal(idx, 'outgoingRevenueRate', Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums font-semibold text-blue-800"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Out Cost ({currency}/m)</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={prop.outgoingCostRate}
                  onChange={(e) => updateProposal(idx, 'outgoingCostRate', Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums font-semibold text-rose-700"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Out / Inc Share %</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={prop.outgoingShare}
                    onChange={(e) => updateProposal(idx, 'outgoingShare', Number(e.target.value))}
                    className="w-1/2 px-2 py-1.5 border border-slate-200 rounded-lg tabular-nums font-semibold text-[#0f2942]"
                    title="Outgoing traffic share %"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={prop.incomingShare}
                    onChange={(e) => updateProposal(idx, 'incomingShare', Number(e.target.value))}
                    className="w-1/2 px-2 py-1.5 border border-slate-200 rounded-lg tabular-nums font-semibold text-teal-800"
                    title="Incoming traffic share %"
                  />
                </div>
              </div>
            </div>
          </SurfaceCard>
        ))}
      </div>

      {/* Charts Row: Scenario Comparison + Revenue-to-Profit Waterfall */}
      {result && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <ChartCard
            title="Current vs Proposed Financial Comparison"
            subtitle={`Calculated using existing multi-carrier engine (${currency})`}
            className="xl:col-span-7"
          >
            <ReactECharts option={comparisonBarOption} style={{ height: 270, width: '100%' }} notMerge />
          </ChartCard>

          <ChartCard
            title={`Revenue-to-Profit Waterfall — ${activeVarianceScenario?.name || 'Current'}`}
            subtitle="Bridge from incoming & outgoing revenue through wholesale cost to net profit"
            className="xl:col-span-5"
          >
            <ReactECharts option={waterfallOption} style={{ height: 270, width: '100%' }} notMerge />
          </ChartCard>
        </div>
      )}

      {/* Variance Table: Current | Proposed | Absolute Diff | Percentage Diff */}
      {result && activeVarianceScenario && (
        <SurfaceCard className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0f2942]">Financial Variance Breakdown</h3>
              <p className="text-[11px] text-slate-500">
                Exact difference between Current Baseline and selected proposed scenario.
              </p>
            </div>
            <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1 flex-wrap">
              {result.scenarios.map((s, idx) => (
                <button
                  key={s.name + idx}
                  type="button"
                  onClick={() => setActiveVarianceIdx(idx)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    idx === safeVarianceIdx ? 'bg-white text-[#0f2942] shadow-sm' : 'text-slate-600 hover:text-[#0f2942]'
                  }`}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[#0f2942] font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 px-4">Commercial Metric</th>
                  <th className="py-2.5 px-4 text-right">Current Value</th>
                  <th className="py-2.5 px-4 text-right">Proposed Value</th>
                  <th className="py-2.5 px-4 text-right">Absolute Difference</th>
                  <th className="py-2.5 px-4 text-right">Percentage Difference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeVarianceScenario.variances.map(v => {
                  const isCost = v.label === 'Wholesale Cost';
                  const isGood = isCost ? v.absoluteDiff <= 0 : v.absoluteDiff >= 0;
                  const neutral = Math.abs(v.absoluteDiff) < 0.001;
                  return (
                    <tr key={v.label} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-semibold text-[#0f2942]">{v.label}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-slate-600">
                        {fmtVal(v.currentValue, v.unit, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-[#0f2942]">
                        {fmtVal(v.proposedValue, v.unit, currency)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right tabular-nums font-bold ${
                          neutral ? 'text-slate-500' : isGood ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {v.absoluteDiff > 0 ? '+' : ''}
                        {fmtVal(v.absoluteDiff, v.unit, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums font-semibold">
                        {v.percentageDiff === null ? (
                          <span className="text-slate-400">N/A</span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded ${
                              neutral
                                ? 'bg-slate-100 text-slate-600'
                                : isGood
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {!neutral && (v.absoluteDiff > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />)}
                            {v.percentageDiff > 0 ? '+' : ''}
                            {v.percentageDiff.toFixed(2)}%
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>{result.advisoryNotice}</span>
          </div>
        </SurfaceCard>
      )}
    </div>
  );
};

export default WhatIfOpportunitiesPanel;
