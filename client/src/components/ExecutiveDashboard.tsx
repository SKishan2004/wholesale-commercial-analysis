import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  DollarSign,
  Percent,
  Wallet,
  Scale,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  ChevronRight
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { getCountryFlag } from '../utils/countryFlags';
import { COLORS, CHART_LEGEND_BASE, CHART_TOOLTIP_BASE, fmtCompact } from '../design-system/tokens';
import { KpiCard, ChartCard, EmptyChartState, StatusPill, SurfaceCard } from '../design-system/ui';

export type ExecutiveDataMode = 'saved_simulations' | 'actual_records' | 'demo_sample';
export type PerformanceStatus = 'Strong' | 'Healthy' | 'Low Margin' | 'Loss-Making';

interface OperatorMetricRow {
  id?: string;
  country: string;
  operator: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
  status: PerformanceStatus;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
  currency: string;
}

interface CountryMetricRow {
  country: string;
  operatorCount: number;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

interface TrendPoint {
  period: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

interface ExecutiveOverviewPayload {
  meta: {
    mode: ExecutiveDataMode;
    provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
    isDemoData: boolean;
    reportingCurrency: string;
    lastUpdated: string | null;
    recordCount: number;
    hasHistoricalTrend: boolean;
  };
  kpis: {
    incomingMinutes: number;
    outgoingMinutes: number;
    incomingRevenue: number;
    subscriberRevenue: number;
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
    deltas: {
      incomingMinutesPct: number | null;
      outgoingMinutesPct: number | null;
      totalRevenuePct: number | null;
      wholesaleCostPct: number | null;
      netProfitPct: number | null;
      profitMarginDiffPts: number | null;
    } | null;
  };
  trends: { points: TrendPoint[] };
  byCountry: CountryMetricRow[];
  byOperator: OperatorMetricRow[];
  filterOptions: { countries: string[]; operators: string[]; periods: string[] };
}

interface ExecutiveDashboardProps {
  externalCountry?: string;
  onExternalCountryChange?: (country: string) => void;
  onNavigateToOperator: (country: string, operatorName: string, simId?: string) => void;
  onNavigateToCountry: (country: string) => void;
  onNavigateToRanking: () => void;
}

function fmtMoney(v: number, currency: string): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${currency} ${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${currency} ${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${currency} ${abs.toFixed(0)}`;
}

function DeltaTag({ val, unit = '%', invert = false }: { val: number | null | undefined; unit?: string; invert?: boolean }) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const good = invert ? val <= 0 : val >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[9px] font-bold tabular-nums ${good ? 'text-[#067647]' : 'text-[#b42318]'}`}>
      {val >= 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
      {val >= 0 ? '+' : ''}{val.toFixed(unit === 'pts' ? 1 : 1)}{unit}
    </span>
  );
}

const FOCUS_QUICK_FILTERS = [
  { key: '', label: 'All Markets' },
  { key: 'MALAYSIA', label: 'Malaysia' },
  { key: 'AUSTRALIA', label: 'Australia' },
  { key: 'SINGAPORE', label: 'Singapore' },
  { key: 'UNITED KINGDOM', label: 'UK' },
  { key: 'UNITED ARAB EMIRATES', label: 'UAE' }
];

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  externalCountry = '',
  onExternalCountryChange,
  onNavigateToOperator,
  onNavigateToRanking
}) => {
  const [mode, setMode] = useState<ExecutiveDataMode>('demo_sample');
  const [selectedCountry, setSelectedCountry] = useState<string>(externalCountry);
  const [selectedPeriod, setSelectedPeriod] = useState<string>('');
  const [data, setData] = useState<ExecutiveOverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCountry(externalCountry);
  }, [externalCountry]);

  const setCountryBoth = (c: string) => {
    setSelectedCountry(c);
    onExternalCountryChange?.(c);
  };

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({ mode });
      if (selectedCountry) params.set('country', selectedCountry);
      if (selectedPeriod) params.set('period', selectedPeriod);
      const res = await fetch(`/api/executive/overview?${params.toString()}`);
      if (!res.ok) throw new Error('Unable to load dashboard metrics.');
      setData(await safeParseJson<ExecutiveOverviewPayload>(res));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error loading data.');
    } finally {
      setLoading(false);
    }
  }, [mode, selectedCountry, selectedPeriod]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    const refresh = () => fetchOverview();
    window.addEventListener('simulationSaved', refresh);
    window.addEventListener('dataImported', refresh);
    return () => {
      window.removeEventListener('simulationSaved', refresh);
      window.removeEventListener('dataImported', refresh);
    };
  }, [fetchOverview]);

  const currency = data?.meta.reportingCurrency || 'SAR';

  // Chart 1: Crisp straight-line Revenue vs Cost & Net Profit trend
  const trendOption = useMemo(() => {
    const pts = data?.trends.points || [];
    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: '#0044b8', type: 'solid' } }
      },
      legend: { ...CHART_LEGEND_BASE },
      grid: { left: 8, right: 12, top: 28, bottom: 6, containLabel: true },
      xAxis: {
        type: 'category',
        data: pts.map(p => p.period),
        axisLine: { lineStyle: { color: '#9fb3ce' } },
        axisTick: { show: false },
        axisLabel: { color: COLORS.navy, fontSize: 10, fontWeight: 600 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 10, formatter: (v: number) => fmtCompact(v) }
      },
      series: [
        {
          name: 'Revenue',
          type: 'line',
          smooth: false,
          symbol: 'rect',
          symbolSize: 6,
          lineStyle: { color: COLORS.blue, width: 2.5 },
          itemStyle: { color: COLORS.blue },
          data: pts.map(p => p.totalRevenue)
        },
        {
          name: 'Wholesale Cost',
          type: 'line',
          smooth: false,
          symbol: 'rect',
          symbolSize: 6,
          lineStyle: { color: COLORS.red, width: 2 },
          itemStyle: { color: COLORS.red },
          data: pts.map(p => p.wholesaleCost)
        },
        {
          name: 'Net Profit',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: { color: COLORS.green, borderRadius: 0 },
          data: pts.map(p => p.netProfit)
        }
      ]
    };
  }, [data]);

  // Chart 2: Sharp rectangular horizontal bar — Operator Net Profit
  const operatorBarOption = useMemo(() => {
    const ops = [...(data?.byOperator || [])]
      .sort((a, b) => b.netProfit - a.netProfit)
      .slice(0, 8)
      .reverse();
    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' }
      },
      grid: { left: 8, right: 18, top: 10, bottom: 6, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 10, formatter: (v: number) => fmtCompact(v) }
      },
      yAxis: {
        type: 'category',
        data: ops.map(o => `${getCountryFlag(o.country)} ${o.operator.replace(' (merged)', '').replace(' (Vodafone AU)', '')}`),
        axisLine: { lineStyle: { color: '#9fb3ce' } },
        axisTick: { show: false },
        axisLabel: { color: COLORS.navy, fontSize: 10, fontWeight: 600 }
      },
      series: [
        {
          name: `Net Profit (${currency})`,
          type: 'bar',
          barMaxWidth: 16,
          data: ops.map(o => ({
            value: o.netProfit,
            itemStyle: { color: o.netProfit >= 0 ? COLORS.blue : COLORS.red, borderRadius: 0 }
          }))
        }
      ]
    };
  }, [data, currency]);

  const sortedCountries = useMemo(() => {
    return [...(data?.byCountry || [])].sort((a, b) => b.netProfit - a.netProfit);
  }, [data]);

  const topOperators = useMemo(() => {
    return [...(data?.byOperator || [])]
      .sort((a, b) => b.netProfit - a.netProfit)
      .slice(0, 8);
  }, [data]);

  const k = data?.kpis;
  const d = k?.deltas;

  return (
    <div className="space-y-3">
      {/* Slim Single-Row Filter & Source Bar */}
      <SurfaceCard className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {FOCUS_QUICK_FILTERS.map(f => {
            const active = selectedCountry === f.key;
            return (
              <button
                key={f.key || 'ALL'}
                type="button"
                onClick={() => setCountryBoth(f.key)}
                className={`px-2.5 py-1 text-[11px] font-semibold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#071a38] text-white border-[#071a38]'
                    : 'bg-white text-[#071a38] border-[#c9d4e3] hover:bg-[#eff4ff] hover:border-[#0044b8]'
                }`}
              >
                {f.key ? `${getCountryFlag(f.key)} ${f.label}` : f.label}
              </button>
            );
          })}

          {data?.filterOptions.periods && data.filterOptions.periods.length > 0 && (
            <select
              value={selectedPeriod}
              onChange={e => setSelectedPeriod(e.target.value)}
              className="ml-1 px-2 py-1 text-[11px] font-semibold border border-[#c9d4e3] bg-white text-[#071a38]"
            >
              <option value="">All Months</option>
              {data.filterOptions.periods.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          {mode === 'demo_sample' && <StatusPill label="Sample Data" tone="blue" />}
          <div className="inline-flex border border-[#9fb3ce] bg-[#f4f7fb]">
            {(
              [
                { id: 'demo_sample', label: 'Portfolio' },
                { id: 'saved_simulations', label: 'Saved' },
                { id: 'actual_records', label: 'Imported' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setSelectedPeriod('');
                }}
                className={`px-2 py-1 text-[10px] font-bold uppercase cursor-pointer ${
                  mode === tab.id ? 'bg-[#0044b8] text-white' : 'text-[#071a38] hover:bg-[#e6edf7]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={fetchOverview}
            className="p-1 border border-[#9fb3ce] bg-white hover:bg-[#eff4ff] text-[#071a38] cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </SurfaceCard>

      {errorMsg && (
        <div className="p-2.5 bg-[#fef3f2] border border-[#fecdca] text-xs font-semibold text-[#912018]">{errorMsg}</div>
      )}

      {/* ROW 1: 6 Crisp Sharp KPI Tiles in ONE Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        <KpiCard
          title="Incoming Traffic"
          value={fmtCompact(k?.incomingMinutes ?? 0)}
          subtitle="minutes"
          icon={<ArrowDownLeft className="w-3.5 h-3.5" />}
          iconTone="teal"
          trailing={<DeltaTag val={d?.incomingMinutesPct} />}
        />
        <KpiCard
          title="Outgoing Traffic"
          value={fmtCompact(k?.outgoingMinutes ?? 0)}
          subtitle="minutes"
          icon={<ArrowUpRight className="w-3.5 h-3.5" />}
          iconTone="navy"
          trailing={<DeltaTag val={d?.outgoingMinutesPct} />}
        />
        <KpiCard
          title="Total Revenue"
          value={fmtMoney(k?.totalRevenue ?? 0, currency)}
          subtitle={`${data?.byCountry.length ?? 0} markets`}
          icon={<DollarSign className="w-3.5 h-3.5" />}
          iconTone="blue"
          trailing={<DeltaTag val={d?.totalRevenuePct} />}
        />
        <KpiCard
          title="Wholesale Cost"
          value={fmtMoney(k?.wholesaleCost ?? 0, currency)}
          subtitle="termination"
          icon={<Wallet className="w-3.5 h-3.5" />}
          iconTone="red"
          trailing={<DeltaTag val={d?.wholesaleCostPct} invert />}
        />
        <KpiCard
          title="Net Profit"
          value={fmtMoney(k?.netProfit ?? 0, currency)}
          subtitle="net margin value"
          icon={<Scale className="w-3.5 h-3.5" />}
          iconTone={(k?.netProfit ?? 0) >= 0 ? 'green' : 'red'}
          valueTone={(k?.netProfit ?? 0) >= 0 ? 'green' : 'red'}
          trailing={<DeltaTag val={d?.netProfitPct} />}
        />
        <KpiCard
          title="Profit Margin"
          value={`${(k?.profitMarginPct ?? 0).toFixed(1)}%`}
          subtitle={`${data?.byOperator.length ?? 0} operators`}
          icon={<Percent className="w-3.5 h-3.5" />}
          iconTone={(k?.profitMarginPct ?? 0) >= 0 ? 'green' : 'red'}
          valueTone={(k?.profitMarginPct ?? 0) >= 0 ? 'green' : 'red'}
          trailing={<DeltaTag val={d?.profitMarginDiffPts} unit="pts" />}
        />
      </div>

      {/* ROW 2: Trend Chart (Left) + Country Summary Table with Flags (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5">
        <ChartCard
          title="Revenue, Cost & Net Profit Trend"
          subtitle={selectedCountry ? `${getCountryFlag(selectedCountry)} ${selectedCountry} — monthly performance (${currency})` : `All destination markets (${currency})`}
          className="xl:col-span-7"
        >
          {data?.meta.hasHistoricalTrend ? (
            <ReactECharts option={trendOption} style={{ height: 220 }} />
          ) : (
            <EmptyChartState title="No monthly trend" message="Switch to Portfolio to view 6-month trends." height={220} />
          )}
        </ChartCard>

        <SurfaceCard className="xl:col-span-5 p-3.5 flex flex-col">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[#e6ecf4]">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#071a38]">Country Performance</h3>
            <span className="text-[10px] font-semibold text-slate-500">Click row to filter</span>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="bg-[#f0f4fa] border-b border-[#c9d4e3] text-[9px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-1.5 px-2">Country</th>
                  <th className="py-1.5 px-2 text-right">Revenue</th>
                  <th className="py-1.5 px-2 text-right">Cost</th>
                  <th className="py-1.5 px-2 text-right">Profit</th>
                  <th className="py-1.5 px-2 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6ecf4]">
                {sortedCountries.map(c => {
                  const isActive = selectedCountry === c.country;
                  return (
                    <tr
                      key={c.country}
                      onClick={() => setCountryBoth(isActive ? '' : c.country)}
                      className={`cursor-pointer transition-colors ${isActive ? 'bg-[#eff4ff]' : 'hover:bg-[#f4f7fb]'}`}
                    >
                      <td className="py-1.5 px-2 font-semibold text-[#071a38] whitespace-nowrap">
                        <span className="mr-1.5">{getCountryFlag(c.country)}</span>
                        {c.country}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{fmtCompact(c.totalRevenue)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#b42318]">{fmtCompact(c.wholesaleCost)}</td>
                      <td className={`py-1.5 px-2 text-right tabular-nums font-bold ${c.netProfit >= 0 ? 'text-[#067647]' : 'text-[#b42318]'}`}>
                        {fmtCompact(c.netProfit)}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums font-bold text-[#071a38]">
                        {c.profitMarginPct.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      </div>

      {/* ROW 3: Operator Profit Chart (Left) + Top Operators Compact Table (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5">
        <ChartCard
          title="Net Profit by Operator"
          subtitle={`Top destination operators (${currency})`}
          className="xl:col-span-5"
        >
          {operatorBarOption && (data?.byOperator.length ?? 0) > 0 ? (
            <ReactECharts option={operatorBarOption} style={{ height: 225 }} />
          ) : (
            <EmptyChartState title="No operators" message="Clear filters to inspect operators." height={225} />
          )}
        </ChartCard>

        <SurfaceCard className="xl:col-span-7 p-3.5 flex flex-col">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[#e6ecf4]">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#071a38]">Operator Breakdown</h3>
            <button
              type="button"
              onClick={onNavigateToRanking}
              className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase text-[#0044b8] hover:underline cursor-pointer"
            >
              Full Ranking <ChevronRight className="w-3 h-3" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="bg-[#f0f4fa] border-b border-[#c9d4e3] text-[9px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-1.5 px-2">Market</th>
                  <th className="py-1.5 px-2">Operator</th>
                  <th className="py-1.5 px-2 text-right">Inc / Out Mins</th>
                  <th className="py-1.5 px-2 text-right">Revenue</th>
                  <th className="py-1.5 px-2 text-right">Profit</th>
                  <th className="py-1.5 px-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6ecf4]">
                {topOperators.map(op => (
                  <tr
                    key={`${op.country}-${op.operator}`}
                    onClick={() => onNavigateToOperator(op.country, op.operator, op.id)}
                    className="hover:bg-[#f4f7fb] cursor-pointer"
                  >
                    <td className="py-1.5 px-2 font-semibold text-[#071a38] whitespace-nowrap">
                      <span className="mr-1">{getCountryFlag(op.country)}</span>
                      {op.country}
                    </td>
                    <td className="py-1.5 px-2 font-bold text-[#0044b8] whitespace-nowrap">{op.operator}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {fmtCompact(op.incomingMinutes)} / {fmtCompact(op.outgoingMinutes)}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">{fmtCompact(op.totalRevenue)}</td>
                    <td className={`py-1.5 px-2 text-right tabular-nums font-bold ${op.netProfit >= 0 ? 'text-[#067647]' : 'text-[#b42318]'}`}>
                      {fmtCompact(op.netProfit)}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <StatusPill
                        label={`${op.profitMarginPct.toFixed(1)}%`}
                        tone={op.netProfit < 0 ? 'red' : op.profitMarginPct >= 40 ? 'green' : 'blue'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      </div>
    </div>
  );
};

export default ExecutiveDashboard;
