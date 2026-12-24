import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  TrendingUp,
  Activity,
  DollarSign,
  Wallet,
  Scale,
  Percent,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FlaskConical,
  Info,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Lightbulb,
  ArrowRight,
  ShieldCheck,
  Search
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { COLORS, CHART_LEGEND_BASE, CHART_TOOLTIP_BASE, fmtCompact } from '../design-system/tokens';
import { ActionButton, ChartCard, EmptyChartState, KpiCard, StatusPill, SurfaceCard } from '../design-system/ui';

type ForecastMode = 'actual_records' | 'demo_sample';
type ForecastHorizon = 3 | 6 | 12;
type ForecastModel = 'auto' | 'moving_average' | 'exponential_smoothing' | 'linear_trend' | 'seasonal';
type ForecastScenario = 'conservative' | 'base' | 'optimistic';
type Direction = 'BOTH' | 'INCOMING' | 'OUTGOING';
type OpportunityPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

interface SeriesPoint {
  period: string;
  segment: 'HISTORICAL' | 'FORECAST';
  incomingMinutes: number;
  outgoingMinutes: number;
  totalMinutes: number;
  incomingLower80: number | null;
  incomingUpper80: number | null;
  outgoingLower80: number | null;
  outgoingUpper80: number | null;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  revenueLower80: number | null;
  revenueUpper80: number | null;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

interface CountryForecastRow {
  country: string;
  latestMonthlyTraffic: number;
  forecastMonthlyAvgTraffic: number;
  trafficGrowthPct: number | null;
  latestMonthlyRevenue: number;
  forecastMonthlyAvgRevenue: number;
  latestMonthlyProfit: number;
  forecastMonthlyAvgProfit: number;
}

interface OperatorForecastRow {
  country: string;
  operator: string;
  latestMonthlyTraffic: number;
  forecastMonthlyAvgTraffic: number;
  trafficGrowthPct: number | null;
  latestMonthlyRevenue: number;
  forecastMonthlyAvgRevenue: number;
  forecastMonthlyAvgCost: number;
  latestMonthlyProfit: number;
  forecastMonthlyAvgProfit: number;
  forecastMarginPct: number;
}

interface OpportunityItem {
  id: string;
  ruleId: string;
  country: string;
  operator: string;
  category: string;
  categoryLabel: string;
  priority: OpportunityPriority;
  supportingMetrics: { label: string; value: string }[];
  potentialImpact: string;
  recommendedAction: string;
  evidence: string;
  provenance: 'ACTUAL' | 'SAMPLE';
}

interface ForecastPayload {
  meta: {
    mode: ForecastMode;
    provenance: 'ACTUAL' | 'SAMPLE';
    isDemoData: boolean;
    reportingCurrency: string;
    direction: Direction;
    horizon: ForecastHorizon;
    scenario: ForecastScenario;
    scenarioLabel: string;
    requestedModel: ForecastModel;
    modelUsed: string;
    modelLabel: string;
    readinessSufficient: boolean;
    availablePeriods: number;
    minimumRequiredPeriods: number;
    recommendedSeasonalPeriods: number;
    forecastStartPeriod: string | null;
    lastHistoricalPeriod: string | null;
    lastUpdated: string | null;
    assumptions: string[];
    warnings: string[];
  };
  reliability: {
    level: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';
    note: string;
    maeMinutes: number | null;
    mapePct: number | null;
  };
  kpis: {
    horizonMonths: number;
    forecastIncomingMinutes: number;
    forecastOutgoingMinutes: number;
    forecastTotalMinutes: number;
    projectedTrafficGrowthPct: number | null;
    forecastIncomingRevenue: number;
    forecastOutgoingRevenue: number;
    forecastTotalRevenue: number;
    forecastWholesaleCost: number;
    forecastNetProfit: number;
    forecastProfitMarginPct: number;
    latestMonthlyTraffic: number;
    latestMonthlyRevenue: number;
    latestMonthlyProfit: number;
    effectiveRates: {
      incomingRevPerMin: number;
      outgoingRevPerMin: number;
      outgoingCostPerMin: number;
    };
  };
  series: SeriesPoint[];
  trafficShareTrend: {
    countries: string[];
    points: { period: string; segment: 'HISTORICAL' | 'FORECAST'; shares: Record<string, number> }[];
  };
  byCountry: CountryForecastRow[];
  byOperator: OperatorForecastRow[];
  opportunities: OpportunityItem[];
  opportunitySummary: {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  filterOptions: { countries: string[]; operators: string[]; periods: string[] };
}

interface ForecastingDashboardViewProps {
  onOpenInSimulator: (country: string, operatorName: string) => void;
}

const SHARE_PALETTE = [COLORS.navy, COLORS.blue, COLORS.teal, COLORS.green, '#3b82f6', '#64748b'];
const fmtNum = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtMoney = (n: number, c: string) =>
  `${c} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ForecastingDashboardView: React.FC<ForecastingDashboardViewProps> = ({
  onOpenInSimulator
}) => {
  const [subTab, setSubTab] = useState<'traffic' | 'revenue' | 'opportunities'>('traffic');
  const [mode, setMode] = useState<ForecastMode>('demo_sample');
  const [horizon, setHorizon] = useState<ForecastHorizon>(6);
  const [model, setModel] = useState<ForecastModel>('auto');
  const [scenario, setScenario] = useState<ForecastScenario>('base');
  const [direction, setDirection] = useState<Direction>('BOTH');
  const [country, setCountry] = useState<string>('');
  const [operator, setOperator] = useState<string>('');

  const [oppCategory, setOppCategory] = useState<string>('ALL');
  const [oppPriority, setOppPriority] = useState<string>('ALL');
  const [oppSearch, setOppSearch] = useState<string>('');

  const [data, setData] = useState<ForecastPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const buildQueryString = useCallback(() => {
    const p = new URLSearchParams({
      mode,
      horizon: String(horizon),
      model,
      scenario,
      direction
    });
    if (country) p.set('country', country);
    if (operator) p.set('operator', operator);
    return p.toString();
  }, [mode, horizon, model, scenario, direction, country, operator]);

  const fetchForecast = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/forecasting/overview?${buildQueryString()}`);
      if (!res.ok) {
        const err = await safeParseJson(res, {});
        throw new Error(err.error || 'Failed to load forecasting analytics.');
      }
      setData(await safeParseJson<ForecastPayload>(res));
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to compute forecasts.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    fetchForecast();
  }, [fetchForecast]);

  useEffect(() => {
    const refresh = () => fetchForecast();
    window.addEventListener('dataImported', refresh);
    return () => window.removeEventListener('dataImported', refresh);
  }, [fetchForecast]);

  const handleExport = (format: 'csv' | 'xlsx') => {
    window.open(`/api/forecasting/export?${buildQueryString()}&format=${format}`, '_blank');
  };

  const currency = data?.meta.reportingCurrency || 'SAR';

  // Bridge last historical point into forecast series so dashed line connects smoothly with zero visual gap
  const trafficChartOption = useMemo(() => {
    if (!data) return {};
    const pts = data.series;
    const periods = pts.map(p => p.period);
    const lastHistIdx = pts.reduce((acc, p, i) => (p.segment === 'HISTORICAL' ? i : acc), -1);

    const incHist = pts.map((p, i) => (i <= lastHistIdx ? p.incomingMinutes : null));
    const incFc = pts.map((p, i) => (i >= lastHistIdx ? p.incomingMinutes : null));
    const outHist = pts.map((p, i) => (i <= lastHistIdx ? p.outgoingMinutes : null));
    const outFc = pts.map((p, i) => (i >= lastHistIdx ? p.outgoingMinutes : null));

    const incLower = pts.map(p => p.incomingLower80);
    const incBand = pts.map(p =>
      p.incomingLower80 !== null && p.incomingUpper80 !== null ? p.incomingUpper80 - p.incomingLower80 : null
    );

    const markLine = data.meta.forecastStartPeriod
      ? {
          symbol: ['none', 'none'],
          label: { show: true, formatter: 'Forecast Start', fontSize: 10, color: COLORS.amberText, fontWeight: 700 },
          lineStyle: { color: COLORS.amber, type: 'dashed', width: 1.5 },
          data: [{ xAxis: data.meta.forecastStartPeriod }]
        }
      : undefined;

    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        valueFormatter: (v: any) => (v === null || v === undefined ? '—' : `${fmtNum(Number(v))} mins`)
      },
      legend: {
        ...CHART_LEGEND_BASE,
        data: ['Incoming (History)', 'Incoming (Forecast)', 'Outgoing (History)', 'Outgoing (Forecast)']
      },
      grid: { left: 10, right: 16, top: 40, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: periods,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) }
      },
      series: [
        {
          name: 'Inc80Low',
          type: 'line',
          stack: 'incBand',
          symbol: 'none',
          silent: true,
          lineStyle: { opacity: 0 },
          tooltip: { show: false },
          data: incLower
        },
        {
          name: 'Inc 80% Band',
          type: 'line',
          stack: 'incBand',
          symbol: 'none',
          silent: true,
          lineStyle: { opacity: 0 },
          areaStyle: { color: 'rgba(13, 148, 136, 0.14)' },
          tooltip: { show: false },
          data: incBand
        },
        {
          name: 'Incoming (History)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, color: COLORS.teal },
          itemStyle: { color: COLORS.teal },
          markLine,
          data: incHist
        },
        {
          name: 'Incoming (Forecast)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, type: 'dashed', color: COLORS.teal },
          itemStyle: { color: COLORS.teal },
          data: incFc
        },
        {
          name: 'Outgoing (History)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, color: COLORS.navy },
          itemStyle: { color: COLORS.navy },
          data: outHist
        },
        {
          name: 'Outgoing (Forecast)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, type: 'dashed', color: COLORS.blue },
          itemStyle: { color: COLORS.blue },
          data: outFc
        }
      ]
    };
  }, [data]);

  const revenueChartOption = useMemo(() => {
    if (!data) return {};
    const pts = data.series;
    const periods = pts.map(p => p.period);
    const lastHistIdx = pts.reduce((acc, p, i) => (p.segment === 'HISTORICAL' ? i : acc), -1);

    const revHist = pts.map((p, i) => (i <= lastHistIdx ? p.totalRevenue : null));
    const revFc = pts.map((p, i) => (i >= lastHistIdx ? p.totalRevenue : null));
    const costHist = pts.map((p, i) => (i <= lastHistIdx ? p.wholesaleCost : null));
    const costFc = pts.map((p, i) => (i >= lastHistIdx ? p.wholesaleCost : null));
    const revLow = pts.map(p => p.revenueLower80);
    const revBand = pts.map(p =>
      p.revenueLower80 !== null && p.revenueUpper80 !== null ? p.revenueUpper80 - p.revenueLower80 : null
    );

    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        valueFormatter: (v: any) => (v === null || v === undefined ? '—' : fmtMoney(Number(v), currency))
      },
      legend: {
        ...CHART_LEGEND_BASE,
        data: ['Revenue (History)', 'Revenue (Forecast)', 'Cost (History)', 'Cost (Forecast)']
      },
      grid: { left: 10, right: 16, top: 40, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: periods,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) }
      },
      series: [
        {
          name: 'Rev80Low',
          type: 'line',
          stack: 'revBand',
          symbol: 'none',
          silent: true,
          lineStyle: { opacity: 0 },
          tooltip: { show: false },
          data: revLow
        },
        {
          name: 'Rev 80% Band',
          type: 'line',
          stack: 'revBand',
          symbol: 'none',
          silent: true,
          lineStyle: { opacity: 0 },
          areaStyle: { color: 'rgba(37, 99, 235, 0.12)' },
          tooltip: { show: false },
          data: revBand
        },
        {
          name: 'Revenue (History)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, color: COLORS.blue },
          itemStyle: { color: COLORS.blue },
          markLine: data.meta.forecastStartPeriod
            ? {
                symbol: ['none', 'none'],
                label: { show: true, formatter: 'Forecast Start', fontSize: 10, color: COLORS.amberText, fontWeight: 700 },
                lineStyle: { color: COLORS.amber, type: 'dashed', width: 1.5 },
                data: [{ xAxis: data.meta.forecastStartPeriod }]
              }
            : undefined,
          data: revHist
        },
        {
          name: 'Revenue (Forecast)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, type: 'dashed', color: COLORS.blue },
          itemStyle: { color: COLORS.blue },
          data: revFc
        },
        {
          name: 'Cost (History)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, color: COLORS.red },
          itemStyle: { color: COLORS.red },
          data: costHist
        },
        {
          name: 'Cost (Forecast)',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2.5, type: 'dashed', color: COLORS.red },
          itemStyle: { color: COLORS.red },
          data: costFc
        }
      ]
    };
  }, [data, currency]);

  const profitForecastOption = useMemo(() => {
    if (!data) return {};
    const pts = data.series;
    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis'
      },
      legend: {
        ...CHART_LEGEND_BASE,
        data: ['Net Profit', 'Margin %']
      },
      grid: { left: 10, right: 16, top: 38, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: pts.map(p => p.period),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 10 }
      },
      yAxis: [
        {
          type: 'value',
          splitLine: { lineStyle: { color: COLORS.gridLine } },
          axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) }
        },
        {
          type: 'value',
          splitLine: { show: false },
          axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => `${v}%` }
        }
      ],
      series: [
        {
          name: 'Net Profit',
          type: 'bar',
          barMaxWidth: 32,
          data: pts.map(p => {
            const isFc = p.segment === 'FORECAST';
            const color = p.netProfit >= 0 ? COLORS.green : COLORS.red;
            return {
              value: p.netProfit,
              itemStyle: {
                color,
                opacity: isFc ? 0.5 : 1,
                borderColor: color,
                borderWidth: isFc ? 1.5 : 0,
                borderType: isFc ? 'dashed' : 'solid',
                borderRadius: p.netProfit >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4]
              }
            };
          })
        },
        {
          name: 'Margin %',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2, color: COLORS.navy },
          itemStyle: { color: COLORS.navy },
          data: pts.map(p => p.profitMarginPct)
        }
      ]
    };
  }, [data]);

  const shareTrendOption = useMemo(() => {
    const t = data?.trafficShareTrend;
    if (!t || t.countries.length === 0) return {};
    return {
      color: SHARE_PALETTE,
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        valueFormatter: (v: number) => `${Number(v || 0).toFixed(1)}%`
      },
      legend: { ...CHART_LEGEND_BASE, type: 'scroll' },
      grid: { left: 10, right: 16, top: 38, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: t.points.map(p => p.period),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 10 }
      },
      yAxis: {
        type: 'value',
        max: 100,
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: '{value}%' }
      },
      series: t.countries.map(c => ({
        name: c,
        type: 'line',
        stack: 'share',
        smooth: true,
        areaStyle: { opacity: 0.25 },
        symbolSize: 4,
        data: t.points.map(p => p.shares[c] || 0)
      }))
    };
  }, [data]);

  const countryComparisonOption = useMemo(() => {
    const rows = data?.byCountry || [];
    return {
      tooltip: { ...CHART_TOOLTIP_BASE, trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { ...CHART_LEGEND_BASE, data: ['Latest Monthly', 'Forecast Monthly Avg'] },
      grid: { left: 10, right: 18, top: 36, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map(r => r.country),
        axisLabel: { color: COLORS.navy, fontSize: 10, fontWeight: 600, rotate: rows.length > 4 ? 18 : 0 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) }
      },
      series: [
        {
          name: 'Latest Monthly',
          type: 'bar',
          barMaxWidth: 26,
          data: rows.map(r => (subTab === 'traffic' ? r.latestMonthlyTraffic : r.latestMonthlyRevenue)),
          itemStyle: { color: COLORS.navy, borderRadius: [4, 4, 0, 0] }
        },
        {
          name: 'Forecast Monthly Avg',
          type: 'bar',
          barMaxWidth: 26,
          data: rows.map(r => (subTab === 'traffic' ? r.forecastMonthlyAvgTraffic : r.forecastMonthlyAvgRevenue)),
          itemStyle: {
            color: subTab === 'traffic' ? COLORS.teal : COLORS.blue,
            opacity: 0.72,
            borderRadius: [4, 4, 0, 0]
          }
        }
      ]
    };
  }, [data, subTab]);

  const operatorComparisonOption = useMemo(() => {
    const rows = data?.byOperator || [];
    return {
      tooltip: { ...CHART_TOOLTIP_BASE, trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { ...CHART_LEGEND_BASE, data: ['Latest Monthly', 'Forecast Monthly Avg'] },
      grid: { left: 10, right: 20, top: 36, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) }
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: rows.map(r => (r.operator.length > 20 ? `${r.operator.slice(0, 20)}…` : r.operator)),
        axisLabel: { color: COLORS.navy, fontSize: 11, fontWeight: 600 }
      },
      series: [
        {
          name: 'Latest Monthly',
          type: 'bar',
          barMaxWidth: 14,
          data: rows.map(r => (subTab === 'traffic' ? r.latestMonthlyTraffic : r.latestMonthlyProfit)),
          itemStyle: { color: COLORS.navy, borderRadius: [0, 4, 4, 0] }
        },
        {
          name: 'Forecast Monthly Avg',
          type: 'bar',
          barMaxWidth: 14,
          data: rows.map(r => {
            const val = subTab === 'traffic' ? r.forecastMonthlyAvgTraffic : r.forecastMonthlyAvgProfit;
            return {
              value: val,
              itemStyle: {
                color: subTab === 'traffic' ? COLORS.teal : val >= 0 ? COLORS.green : COLORS.red,
                opacity: 0.72,
                borderRadius: val >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4]
              }
            };
          })
        }
      ]
    };
  }, [data, subTab]);

  const filteredOpportunities = useMemo(() => {
    const list = data?.opportunities || [];
    return list.filter(o => {
      if (oppCategory !== 'ALL' && o.category !== oppCategory) return false;
      if (oppPriority !== 'ALL' && o.priority !== oppPriority) return false;
      if (oppSearch.trim()) {
        const q = oppSearch.trim().toLowerCase();
        return (
          o.country.toLowerCase().includes(q) ||
          o.operator.toLowerCase().includes(q) ||
          o.categoryLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data, oppCategory, oppPriority, oppSearch]);

  const reliabilityTone = (lvl: string) => {
    if (lvl === 'HIGH') return 'green' as const;
    if (lvl === 'MEDIUM') return 'blue' as const;
    if (lvl === 'LOW') return 'amber' as const;
    return 'slate' as const;
  };

  const priorityTone = (p: OpportunityPriority) => {
    if (p === 'CRITICAL') return 'red' as const;
    if (p === 'HIGH') return 'amber' as const;
    if (p === 'MEDIUM') return 'blue' as const;
    return 'slate' as const;
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls Bar */}
      <SurfaceCard className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-100">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#0f2942] tracking-tight">
                Forecasting &amp; Commercial Opportunities
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Statistical projections (solid history vs dashed forecast + 80% uncertainty bands) and opportunity discovery for Mobily (Saudi Arabia).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1">
              <button
                type="button"
                onClick={() => {
                  setMode('actual_records');
                  setCountry('');
                  setOperator('');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mode === 'actual_records' ? 'bg-white text-[#0f2942] shadow-sm' : 'text-slate-600 hover:text-[#0f2942]'
                }`}
              >
                Actual Records
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('demo_sample');
                  setCountry('');
                  setOperator('');
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  mode === 'demo_sample'
                    ? 'bg-amber-50 text-amber-900 border border-amber-200 shadow-sm'
                    : 'text-slate-600 hover:text-amber-800'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                Demo Forecast (Sample)
              </button>
            </div>

            <ActionButton variant="secondary" onClick={() => handleExport('csv')} disabled={!data?.series.length}>
              <Download className="w-3.5 h-3.5" /> CSV
            </ActionButton>
            <ActionButton variant="secondary" onClick={() => handleExport('xlsx')} disabled={!data?.series.length}>
              <Download className="w-3.5 h-3.5" /> Excel
            </ActionButton>
            <ActionButton variant="secondary" onClick={fetchForecast} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </ActionButton>
          </div>
        </div>

        {/* Sub-Tabs + Forecast Parameters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-5 -mb-4 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSubTab('traffic')}
              className={`pb-3.5 border-b-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'traffic' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-[#0f2942]'
              }`}
            >
              <Activity className="w-4 h-4" />
              Traffic Forecasting
            </button>
            <button
              type="button"
              onClick={() => setSubTab('revenue')}
              className={`pb-3.5 border-b-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'revenue' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-[#0f2942]'
              }`}
            >
              <DollarSign className="w-4 h-4" />
              Revenue &amp; Profit Forecasting
            </button>
            <button
              type="button"
              onClick={() => setSubTab('opportunities')}
              className={`pb-3.5 border-b-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === 'opportunities' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-[#0f2942]'
              }`}
            >
              <Lightbulb className="w-4 h-4" />
              Commercial Opportunities ({data?.opportunitySummary.total ?? 0})
            </button>
          </div>

          {data && (
            <div className="flex items-center gap-2 text-[11px] pb-1">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              <span className="font-semibold text-[#0f2942]">Reliability:</span>
              <StatusPill label={data.reliability.level} tone={reliabilityTone(data.reliability.level)} />
            </div>
          )}
        </div>

        {/* Filter Row */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-slate-100">
          <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200 text-xs font-semibold">
            {([3, 6, 12] as ForecastHorizon[]).map(h => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  horizon === h ? 'bg-white text-[#0f2942] shadow-sm' : 'text-slate-600'
                }`}
              >
                +{h}M
              </button>
            ))}
          </div>

          <select
            value={model}
            onChange={(e) => setModel(e.target.value as ForecastModel)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
          >
            <option value="auto">Model: Auto Select</option>
            <option value="moving_average">Moving Average (3M)</option>
            <option value="exponential_smoothing">Exponential Smoothing (Holt)</option>
            <option value="linear_trend">Linear Trend (OLS)</option>
            <option value="seasonal">Seasonal (≥12M req.)</option>
          </select>

          <select
            value={scenario}
            onChange={(e) => setScenario(e.target.value as ForecastScenario)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
          >
            <option value="conservative">Scenario: Conservative</option>
            <option value="base">Scenario: Base</option>
            <option value="optimistic">Scenario: Optimistic</option>
          </select>

          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as Direction)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
          >
            <option value="BOTH">Incoming &amp; Outgoing</option>
            <option value="INCOMING">Incoming Only</option>
            <option value="OUTGOING">Outgoing Only</option>
          </select>

          <select
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setOperator('');
            }}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
          >
            <option value="">All Countries</option>
            {(data?.filterOptions.countries || []).map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={operator}
            onChange={(e) => setOperator(e.target.value)}
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
          >
            <option value="">All Operators</option>
            {(data?.filterOptions.operators || []).map(op => (
              <option key={op} value={op}>{op}</option>
            ))}
          </select>

          {(country || operator || direction !== 'BOTH' || model !== 'auto' || scenario !== 'base') && (
            <ActionButton
              variant="secondary"
              onClick={() => {
                setCountry('');
                setOperator('');
                setDirection('BOTH');
                setModel('auto');
                setScenario('base');
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </ActionButton>
          )}
        </div>
      </SurfaceCard>

      {/* Banners */}
      {data?.meta.isDemoData && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <FlaskConical className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>Demonstration Forecast (SAMPLE ONLY):</strong> Computed from the isolated 6-month showcase dataset — NOT actual Mobily forecasts or ML predictions. {data.reliability.note}
            </span>
          </div>
          <StatusPill label="SAMPLE" tone="amber" />
        </div>
      )}

      {data && !data.meta.isDemoData && data.meta.warnings.length > 0 && (
        <div className="px-4 py-3 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-[#0f2942] space-y-1">
          {data.meta.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2">
              {w.toLowerCase().includes('insufficient') || w.toLowerCase().includes('mismatch') ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              )}
              <span>{w}</span>
            </div>
          ))}
          {!data.meta.readinessSufficient && (
            <div className="pt-2">
              <ActionButton variant="secondary" onClick={() => setMode('demo_sample')}>
                <FlaskConical className="w-3.5 h-3.5 text-amber-600" />
                Preview Demo Forecast (Sample)
              </ActionButton>
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Sub-Tab Content */}
      {data && subTab === 'traffic' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              title={`Forecast Incoming (${horizon}M)`}
              value={data.meta.readinessSufficient ? fmtNum(data.kpis.forecastIncomingMinutes) : '—'}
              subtitle="Projected minutes (cumulative)"
              icon={<ArrowDownLeft className="w-4 h-4" />}
              iconTone="teal"
            />
            <KpiCard
              title={`Forecast Outgoing (${horizon}M)`}
              value={data.meta.readinessSufficient ? fmtNum(data.kpis.forecastOutgoingMinutes) : '—'}
              subtitle="Projected minutes (cumulative)"
              icon={<ArrowUpRight className="w-4 h-4" />}
              iconTone="navy"
            />
            <KpiCard
              title="Projected Avg Growth"
              value={
                data.kpis.projectedTrafficGrowthPct !== null
                  ? `${data.kpis.projectedTrafficGrowthPct >= 0 ? '+' : ''}${data.kpis.projectedTrafficGrowthPct.toFixed(2)}%`
                  : '—'
              }
              subtitle="Forecast avg / mo vs latest month"
              icon={<TrendingUp className="w-4 h-4" />}
              iconTone={
                data.kpis.projectedTrafficGrowthPct !== null && data.kpis.projectedTrafficGrowthPct >= 0
                  ? 'green'
                  : 'amber'
              }
              valueTone={
                data.kpis.projectedTrafficGrowthPct === null
                  ? 'default'
                  : data.kpis.projectedTrafficGrowthPct >= 0
                    ? 'green'
                    : 'red'
              }
            />
            <KpiCard
              title="Forecast Model"
              value={data.meta.modelUsed === 'none' ? 'Gated' : data.reliability.level}
              subtitle={
                data.reliability.mapePct !== null
                  ? `${data.meta.modelUsed.replace(/_/g, ' ')} · MAPE ${data.reliability.mapePct.toFixed(1)}%`
                  : data.meta.modelLabel
              }
              icon={<ShieldCheck className="w-4 h-4" />}
              iconTone="blue"
            />
          </div>

          <ChartCard
            title="Historical vs Forecast Incoming & Outgoing Traffic"
            subtitle="Solid lines = historical · Dashed lines = forecast · Shaded = 80% uncertainty band"
            badge={data.meta.isDemoData ? <StatusPill label="SAMPLE" tone="amber" /> : undefined}
          >
            {data.meta.readinessSufficient ? (
              <ReactECharts option={trafficChartOption} style={{ height: 320, width: '100%' }} notMerge />
            ) : (
              <EmptyChartState
                title="Forecasting gated — insufficient historical periods"
                message={`Found ${data.meta.availablePeriods} period(s). Import at least ${data.meta.minimumRequiredPeriods} consecutive monthly periods to unlock projections.`}
                height={300}
                action={
                  <ActionButton variant="secondary" onClick={() => setMode('demo_sample')}>
                    <FlaskConical className="w-3.5 h-3.5 text-amber-600" /> Preview Demo Forecast (Sample)
                  </ActionButton>
                }
              />
            )}
          </ChartCard>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <ChartCard
              title="Country-Level Traffic Forecast Comparison"
              subtitle="Latest monthly actual/sample volume vs average projected month"
            >
              {data.meta.readinessSufficient && data.byCountry.length > 0 ? (
                <ReactECharts option={countryComparisonOption} style={{ height: 270, width: '100%' }} notMerge />
              ) : (
                <EmptyChartState title="Country forecast unavailable" message="Requires ≥ 3 historical periods." height={270} />
              )}
            </ChartCard>

            <ChartCard
              title="Projected Country Traffic Share Trend (%)"
              subtitle="Stacked share distribution across historical and forecast periods"
            >
              {data.meta.readinessSufficient && data.trafficShareTrend.countries.length > 0 ? (
                <ReactECharts option={shareTrendOption} style={{ height: 270, width: '100%' }} notMerge />
              ) : (
                <EmptyChartState title="Share trend unavailable" message="Requires ≥ 3 historical periods." height={270} />
              )}
            </ChartCard>
          </div>

          <ChartCard
            title="Operator-Level Traffic Forecast Comparison"
            subtitle="Latest monthly minutes vs projected monthly average"
          >
            {data.meta.readinessSufficient && data.byOperator.length > 0 ? (
              <ReactECharts
                option={operatorComparisonOption}
                style={{ height: Math.max(260, data.byOperator.length * 32), width: '100%' }}
                notMerge
              />
            ) : (
              <EmptyChartState title="Operator forecast unavailable" message="Requires ≥ 3 historical periods." height={260} />
            )}
          </ChartCard>
        </>
      )}

      {data && subTab === 'revenue' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <KpiCard
              title={`Incoming Rev (${horizon}M)`}
              value={data.meta.readinessSufficient ? data.kpis.forecastIncomingRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'}
              subtitle={currency}
              icon={<ArrowDownLeft className="w-4 h-4" />}
              iconTone="teal"
            />
            <KpiCard
              title={`Outgoing Rev (${horizon}M)`}
              value={data.meta.readinessSufficient ? data.kpis.forecastOutgoingRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'}
              subtitle={currency}
              icon={<ArrowUpRight className="w-4 h-4" />}
              iconTone="blue"
            />
            <KpiCard
              title={`Total Revenue (${horizon}M)`}
              value={data.meta.readinessSufficient ? data.kpis.forecastTotalRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'}
              subtitle={currency}
              icon={<DollarSign className="w-4 h-4" />}
              iconTone="blue"
            />
            <KpiCard
              title={`Wholesale Cost (${horizon}M)`}
              value={data.meta.readinessSufficient ? data.kpis.forecastWholesaleCost.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'}
              subtitle={currency}
              icon={<Wallet className="w-4 h-4" />}
              iconTone="red"
            />
            <KpiCard
              title={`Net Profit (${horizon}M)`}
              value={data.meta.readinessSufficient ? data.kpis.forecastNetProfit.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'}
              subtitle={currency}
              icon={<Scale className="w-4 h-4" />}
              iconTone={data.kpis.forecastNetProfit >= 0 ? 'green' : 'red'}
              valueTone={!data.meta.readinessSufficient ? 'default' : data.kpis.forecastNetProfit >= 0 ? 'green' : 'red'}
            />
            <KpiCard
              title="Forecast Margin"
              value={data.meta.readinessSufficient ? `${data.kpis.forecastProfitMarginPct.toFixed(2)}%` : '—'}
              subtitle="Net / Revenue"
              icon={<Percent className="w-4 h-4" />}
              iconTone={data.kpis.forecastProfitMarginPct >= 0 ? 'green' : 'red'}
              valueTone={!data.meta.readinessSufficient ? 'default' : data.kpis.forecastProfitMarginPct >= 0 ? 'green' : 'red'}
            />
          </div>

          <ChartCard
            title="Historical vs Forecast Revenue & Wholesale Cost"
            subtitle={`Solid = history · Dashed = forecast · Shaded = 80% revenue band (${currency})`}
            badge={data.meta.isDemoData ? <StatusPill label="SAMPLE" tone="amber" /> : undefined}
          >
            {data.meta.readinessSufficient ? (
              <ReactECharts option={revenueChartOption} style={{ height: 320, width: '100%' }} notMerge />
            ) : (
              <EmptyChartState
                title="Revenue forecast gated — insufficient historical periods"
                message={`Found ${data.meta.availablePeriods} period(s). Import ≥ 3 periods to generate revenue and cost projections.`}
                height={300}
              />
            )}
          </ChartCard>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <ChartCard
              title="Net Profit & Margin Forecast"
              subtitle="Solid bars = historical · Translucent dashed bars = forecast"
            >
              {data.meta.readinessSufficient ? (
                <ReactECharts option={profitForecastOption} style={{ height: 280, width: '100%' }} notMerge />
              ) : (
                <EmptyChartState title="Profit forecast unavailable" message="Requires ≥ 3 historical periods." height={280} />
              )}
            </ChartCard>

            <ChartCard
              title="Operator Monthly Profit: Latest vs Forecast Avg"
              subtitle={`Sorted by forecasted profitability (${currency})`}
            >
              {data.meta.readinessSufficient && data.byOperator.length > 0 ? (
                <ReactECharts
                  option={operatorComparisonOption}
                  style={{ height: Math.max(280, data.byOperator.length * 30), width: '100%' }}
                  notMerge
                />
              ) : (
                <EmptyChartState title="Operator profit comparison unavailable" message="Requires ≥ 3 historical periods." height={280} />
              )}
            </ChartCard>
          </div>

          {/* Model Assumptions + Historical vs Forecast Table */}
          <SurfaceCard className="overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Historical vs Forecast Schedule</h3>
                <p className="text-[11px] text-slate-500">
                  {data.meta.modelLabel} · {data.meta.scenarioLabel}
                </p>
              </div>
              <StatusPill label={`${data.series.length} Periods`} tone="navy" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#0f2942] font-bold uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 px-4">Period</th>
                    <th className="py-2.5 px-3">Segment</th>
                    <th className="py-2.5 px-3 text-right">Incoming Mins</th>
                    <th className="py-2.5 px-3 text-right">Outgoing Mins</th>
                    <th className="py-2.5 px-3 text-right">Total Revenue</th>
                    <th className="py-2.5 px-3 text-right">Wholesale Cost</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                    <th className="py-2.5 px-3 text-right">Margin %</th>
                    <th className="py-2.5 px-4 text-right">80% Rev Range</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.series.map(p => (
                    <tr
                      key={p.period}
                      className={p.segment === 'FORECAST' ? 'bg-blue-50/25 hover:bg-blue-50/50' : 'hover:bg-slate-50/70'}
                    >
                      <td className="py-2.5 px-4 font-bold text-[#0f2942]">{p.period}</td>
                      <td className="py-2.5 px-3">
                        <StatusPill
                          label={p.segment === 'FORECAST' ? 'FORECAST' : data.meta.isDemoData ? 'SAMPLE HISTORY' : 'ACTUAL'}
                          tone={p.segment === 'FORECAST' ? 'blue' : data.meta.isDemoData ? 'amber' : 'green'}
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-teal-800">{fmtNum(p.incomingMinutes)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#0f2942]">{fmtNum(p.outgoingMinutes)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#0f2942]">
                        {fmtMoney(p.totalRevenue, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-rose-700">
                        {fmtMoney(p.wholesaleCost, currency)}
                      </td>
                      <td className={`py-2.5 px-3 text-right tabular-nums font-bold ${p.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {fmtMoney(p.netProfit, currency)}
                      </td>
                      <td className={`py-2.5 px-3 text-right tabular-nums font-semibold ${p.profitMarginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {p.profitMarginPct.toFixed(2)}%
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-slate-500 text-[11px]">
                        {p.revenueLower80 !== null && p.revenueUpper80 !== null
                          ? `${p.revenueLower80.toLocaleString('en-US', { maximumFractionDigits: 0 })} – ${p.revenueUpper80.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 space-y-0.5">
              {data.meta.assumptions.map((a, i) => (
                <div key={i}>• {a}</div>
              ))}
            </div>
          </SurfaceCard>
        </>
      )}

      {data && subTab === 'opportunities' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              title="Total Opportunities"
              value={String(data.opportunitySummary.total)}
              subtitle={`${filteredOpportunities.length} matching filters`}
              icon={<Lightbulb className="w-4 h-4" />}
              iconTone="blue"
            />
            <KpiCard
              title="Critical Priority"
              value={String(data.opportunitySummary.critical)}
              subtitle="Immediate commercial review"
              icon={<AlertTriangle className="w-4 h-4" />}
              iconTone="red"
              valueTone={data.opportunitySummary.critical > 0 ? 'red' : 'green'}
            />
            <KpiCard
              title="High Priority"
              value={String(data.opportunitySummary.high)}
              subtitle="Traffic, yield & cost levers"
              icon={<TrendingUp className="w-4 h-4" />}
              iconTone="amber"
            />
            <KpiCard
              title="Medium / Low"
              value={String(data.opportunitySummary.medium + data.opportunitySummary.low)}
              subtitle="Growth & monitoring opportunities"
              icon={<ShieldCheck className="w-4 h-4" />}
              iconTone="green"
            />
          </div>

          <SurfaceCard className="p-4 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={oppSearch}
                onChange={(e) => setOppSearch(e.target.value)}
                placeholder="Search opportunities..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
              />
            </div>
            <select
              value={oppCategory}
              onChange={(e) => setOppCategory(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
            >
              <option value="ALL">All Categories</option>
              {Array.from(new Set(data.opportunities.map(o => o.category))).map(cat => {
                const lbl = data.opportunities.find(o => o.category === cat)?.categoryLabel || cat;
                return <option key={cat} value={cat}>{lbl}</option>;
              })}
            </select>
            <select
              value={oppPriority}
              onChange={(e) => setOppPriority(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
            >
              <option value="ALL">All Priorities</option>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </SurfaceCard>

          {filteredOpportunities.length === 0 ? (
            <SurfaceCard className="p-10 text-center space-y-2">
              <Lightbulb className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-[#0f2942]">No commercial opportunities detected</p>
              <p className="text-xs text-slate-500">
                Try switching to Demo Forecast (Sample) or clearing opportunity filters.
              </p>
            </SurfaceCard>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {filteredOpportunities.map(opp => (
                <SurfaceCard
                  key={opp.id}
                  className={`p-5 space-y-3 border-l-4 ${
                    opp.priority === 'CRITICAL'
                      ? 'border-l-rose-600'
                      : opp.priority === 'HIGH'
                        ? 'border-l-amber-500'
                        : 'border-l-blue-600'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill label={opp.categoryLabel} tone="navy" />
                        <StatusPill label={opp.priority} tone={priorityTone(opp.priority)} />
                        <StatusPill label={opp.provenance} tone={opp.provenance === 'SAMPLE' ? 'amber' : 'green'} />
                      </div>
                      <h3 className="text-sm font-bold text-[#0f2942] pt-0.5">
                        {opp.country} · <span className="text-blue-700">{opp.operator}</span>
                      </h3>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">{opp.ruleId}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {opp.supportingMetrics.map(m => (
                      <div key={m.label} className="bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-2">
                        <span className="text-[10px] text-slate-500 font-medium block">{m.label}</span>
                        <span className="text-xs font-bold text-[#0f2942] tabular-nums">{m.value}</span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1 text-xs">
                    <p className="text-slate-600"><strong className="text-[#0f2942]">Evidence:</strong> {opp.evidence}</p>
                    <p className="text-slate-700"><strong className="text-[#0f2942]">Potential Impact:</strong> {opp.potentialImpact}</p>
                    <p className="text-slate-700"><strong className="text-[#0f2942]">Recommended Action:</strong> {opp.recommendedAction}</p>
                  </div>

                  {opp.operator !== 'Country Aggregate' && (
                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                      <ActionButton
                        variant="primary"
                        onClick={() => onOpenInSimulator(opp.country, opp.operator)}
                      >
                        Open in Simulator <ArrowRight className="w-3.5 h-3.5" />
                      </ActionButton>
                    </div>
                  )}
                </SurfaceCard>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ForecastingDashboardView;
