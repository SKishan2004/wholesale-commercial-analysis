import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  Sparkles,
  Sliders,
  AlertTriangle,
  TrendingUp,
  Search,
  RotateCcw,
  RefreshCw,
  FlaskConical,
  ShieldCheck,
  ArrowRight,
  Info,
  Lightbulb
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { ExecutiveDataMode } from './analytics/analyticsShared';
import { WhatIfCorridorOption, WhatIfOpportunitiesPanel } from './WhatIfOpportunitiesPanel';
import {
  COLORS,
  CHART_TOOLTIP_BASE,
  buildRevenueWaterfallOption
} from '../design-system/tokens';
import { ActionButton, ChartCard, EmptyChartState, KpiCard, StatusPill, SurfaceCard } from '../design-system/ui';

type RecCategory =
  | 'ALL'
  | 'INCREASE_PROFITABILITY'
  | 'REVIEW_WHOLESALE_RATES'
  | 'OPTIMISE_TRAFFIC_DISTRIBUTION'
  | 'INVESTIGATE_HIGH_COSTS'
  | 'IMPROVE_REVENUE_CONTRIBUTION'
  | 'MONITOR_COMMERCIAL_PERFORMANCE';

type RecSeverity = 'ALL' | 'critical' | 'warning' | 'opportunity' | 'info';

interface Recommendation {
  id: string;
  ruleId: string;
  category: Exclude<RecCategory, 'ALL'>;
  categoryLabel: string;
  severity: Exclude<RecSeverity, 'ALL'>;
  country: string;
  operator: string;
  scenarioId?: string;
  title: string;
  supportingMetrics: { label: string; value: string }[];
  suggestedAction: string;
  expectedFinancialImpact: {
    calculable: boolean;
    netProfitDelta: number | null;
    marginDeltaPts: number | null;
    currency: string;
    assumption: string;
  };
  evidenceLevel: 'HIGH' | 'MEDIUM' | 'LIMITED';
  explanation: string;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
}

interface IntelligencePayload {
  meta: {
    mode: ExecutiveDataMode;
    provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
    isDemoData: boolean;
    reportingCurrency: string;
    dataSourceLabel: string;
    warnings: string[];
    aiEngineStatus: {
      mode: 'rule_engine' | 'hybrid';
      externalLlmConfigured: boolean;
      provider: string;
      label: string;
      advisoryOnly: boolean;
    };
  };
  summary: {
    totalRecommendations: number;
    filteredCount: number;
    criticalCount: number;
    warningCount: number;
    opportunityCount: number;
    infoCount: number;
    riskCorridorCount: number;
    indicativeUpsideTotal: number;
    byCategory: { category: string; label: string; count: number }[];
  };
  waterfall: {
    incomingRevenue: number;
    subscriberRevenue: number;
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    currency: string;
  };
  corridors: WhatIfCorridorOption[];
  recommendations: Recommendation[];
  filterOptions: { countries: string[]; operators: string[]; periods: string[] };
}

interface AiCommercialIntelligenceViewProps {
  onOpenInSimulator: (country: string, operatorName: string, simId?: string) => void;
}

const CATEGORY_OPTIONS: { value: RecCategory; label: string }[] = [
  { value: 'ALL', label: 'All Categories' },
  { value: 'INCREASE_PROFITABILITY', label: 'Increase Profitability' },
  { value: 'REVIEW_WHOLESALE_RATES', label: 'Review Wholesale Rates' },
  { value: 'OPTIMISE_TRAFFIC_DISTRIBUTION', label: 'Optimise Traffic Distribution' },
  { value: 'INVESTIGATE_HIGH_COSTS', label: 'Investigate High Costs' },
  { value: 'IMPROVE_REVENUE_CONTRIBUTION', label: 'Improve Revenue Contribution' },
  { value: 'MONITOR_COMMERCIAL_PERFORMANCE', label: 'Monitor Commercial Performance' }
];

export const AiCommercialIntelligenceView: React.FC<AiCommercialIntelligenceViewProps> = ({
  onOpenInSimulator
}) => {
  const [subTab, setSubTab] = useState<'recommendations' | 'whatif'>('recommendations');
  const [mode, setMode] = useState<ExecutiveDataMode>('demo_sample');
  const [country, setCountry] = useState<string>('');
  const [operator, setOperator] = useState<string>('');
  const [category, setCategory] = useState<RecCategory>('ALL');
  const [severity, setSeverity] = useState<RecSeverity>('ALL');
  const [search, setSearch] = useState<string>('');
  const [whatIfTargetKey, setWhatIfTargetKey] = useState<string>('');

  const [data, setData] = useState<IntelligencePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchIntelligence = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({ mode, category, severity });
      if (country) params.set('country', country);
      if (operator) params.set('operator', operator);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/intelligence/recommendations?${params.toString()}`);
      if (!res.ok) {
        const err = await safeParseJson(res, {});
        throw new Error(err.error || 'Failed to load commercial recommendations.');
      }
      setData(await safeParseJson<IntelligencePayload>(res));
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to load commercial intelligence.');
    } finally {
      setLoading(false);
    }
  }, [mode, country, operator, category, severity, search]);

  useEffect(() => {
    fetchIntelligence();
  }, [fetchIntelligence]);

  useEffect(() => {
    const refresh = () => fetchIntelligence();
    window.addEventListener('simulationSaved', refresh);
    window.addEventListener('dataImported', refresh);
    return () => {
      window.removeEventListener('simulationSaved', refresh);
      window.removeEventListener('dataImported', refresh);
    };
  }, [fetchIntelligence]);

  const categoryChartOption = useMemo(() => {
    const list = data?.summary.byCategory || [];
    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' }
      },
      grid: { left: 10, right: 20, top: 10, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: COLORS.gridLine } },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11 }
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: list.map(i => i.label),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 11, fontWeight: 600 }
      },
      series: [
        {
          name: 'Recommendations',
          type: 'bar',
          barMaxWidth: 20,
          data: list.map(i => i.count),
          itemStyle: { color: COLORS.blue, borderRadius: [0, 4, 4, 0] }
        }
      ]
    };
  }, [data]);

  const waterfallOption = useMemo(() => {
    if (!data) return {};
    return buildRevenueWaterfallOption(data.waterfall);
  }, [data]);

  const handleJumpWhatIf = (rec: Recommendation) => {
    const matching = data?.corridors.find(
      c => c.country === rec.country && c.operator === rec.operator
    );
    if (matching) {
      setWhatIfTargetKey(`${matching.country}::${matching.operator}`);
    } else if (data?.corridors.length) {
      const byCountry = data.corridors.find(c => c.country === rec.country);
      if (byCountry) setWhatIfTargetKey(`${byCountry.country}::${byCountry.operator}`);
    }
    setSubTab('whatif');
  };

  const severityTone = (s: Recommendation['severity']) => {
    if (s === 'critical') return 'red' as const;
    if (s === 'warning') return 'amber' as const;
    if (s === 'opportunity') return 'green' as const;
    return 'blue' as const;
  };

  const cardBorderTone = (s: Recommendation['severity']) => {
    if (s === 'critical') return 'border-l-4 border-l-rose-600';
    if (s === 'warning') return 'border-l-4 border-l-amber-500';
    if (s === 'opportunity') return 'border-l-4 border-l-emerald-600';
    return 'border-l-4 border-l-blue-600';
  };

  const currency = data?.meta.reportingCurrency || 'SAR';
  const hasActiveFilters = Boolean(country || operator || category !== 'ALL' || severity !== 'ALL' || search.trim());

  return (
    <div className="space-y-5">
      {/* Header & Engine Transparency Strip */}
      <SurfaceCard className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-100">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#0f2942] tracking-tight">
                AI Commercial Intelligence
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Explainable commercial recommendations and What-If opportunity modeling for Mobily (Saudi Arabia).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1">
              <button
                type="button"
                onClick={() => setMode('saved_simulations')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mode === 'saved_simulations' ? 'bg-white text-[#0f2942] shadow-sm' : 'text-slate-600 hover:text-[#0f2942]'
                }`}
              >
                Saved Simulations
              </button>
              <button
                type="button"
                onClick={() => setMode('actual_records')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mode === 'actual_records' ? 'bg-white text-[#0f2942] shadow-sm' : 'text-slate-600 hover:text-[#0f2942]'
                }`}
              >
                Actual Records
              </button>
              <button
                type="button"
                onClick={() => setMode('demo_sample')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  mode === 'demo_sample'
                    ? 'bg-amber-50 text-amber-900 border border-amber-200 shadow-sm'
                    : 'text-slate-600 hover:text-amber-800'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                Demo Showcase (Sample)
              </button>
            </div>

            <ActionButton variant="secondary" onClick={fetchIntelligence} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </ActionButton>
          </div>
        </div>

        {/* Sub-Navigation Tabs + Honest Engine Status */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-5 -mb-4">
            <button
              type="button"
              onClick={() => setSubTab('recommendations')}
              className={`pb-3.5 border-b-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                subTab === 'recommendations'
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-[#0f2942]'
              }`}
            >
              <Lightbulb className="w-4 h-4" />
              Recommendations &amp; Evidence ({data?.summary.filteredCount ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('whatif')}
              className={`pb-3.5 border-b-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                subTab === 'whatif'
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-[#0f2942]'
              }`}
            >
              <Sliders className="w-4 h-4" />
              What-If Commercial Opportunities
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] pb-1">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
            <span className="font-semibold text-[#0f2942]">
              {data?.meta.aiEngineStatus.label || 'Deterministic Rule Engine'}
            </span>
            <StatusPill label="Advisory Only" tone="slate" />
          </div>
        </div>
      </SurfaceCard>

      {/* Honest Data Banner */}
      {data && data.meta.isDemoData && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Demonstration Data (SAMPLE):</strong> Recommendations below analyze the isolated 6-month showcase dataset. No live AI model is called, and no rates or routes are modified.
            </span>
          </div>
          <StatusPill label="SAMPLE" tone="amber" />
        </div>
      )}

      {data && !data.meta.isDemoData && data.meta.warnings.length > 0 && (
        <div className="px-4 py-2.5 bg-blue-50/70 border border-blue-200/80 rounded-xl text-[11px] text-[#0f2942] space-y-1">
          {data.meta.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {subTab === 'whatif' ? (
        <WhatIfOpportunitiesPanel
          corridors={data?.corridors || []}
          initialCorridorKey={whatIfTargetKey}
          onOpenInSimulator={onOpenInSimulator}
        />
      ) : (
        <>
          {/* Summary KPI Cards */}
          {data && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <KpiCard
                title="Recommendations"
                value={String(data.summary.totalRecommendations)}
                subtitle={`${data.summary.filteredCount} matching active filters`}
                icon={<Sparkles className="w-4 h-4" />}
                iconTone="blue"
              />
              <KpiCard
                title="Corridors Needing Review"
                value={String(data.summary.riskCorridorCount)}
                subtitle={`${data.summary.criticalCount} critical · ${data.summary.warningCount} warning`}
                icon={<AlertTriangle className="w-4 h-4" />}
                iconTone={data.summary.criticalCount > 0 ? 'red' : 'amber'}
                valueTone={data.summary.criticalCount > 0 ? 'red' : data.summary.riskCorridorCount > 0 ? 'amber' : 'green'}
              />
              <KpiCard
                title="Profit Opportunities"
                value={String(data.summary.opportunityCount)}
                subtitle="Explainable rule-based actions"
                icon={<TrendingUp className="w-4 h-4" />}
                iconTone="green"
                valueTone="green"
              />
              <KpiCard
                title="Indicative Upside"
                value={data.summary.indicativeUpsideTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                subtitle={`${currency} (sum of rule scenarios — non-additive)`}
                icon={<Lightbulb className="w-4 h-4" />}
                iconTone="teal"
              />
            </div>
          )}

          {/* Charts Row: Recommendations by Category + Portfolio Waterfall */}
          {data && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <ChartCard
                title="Recommendations by Category"
                subtitle="Distribution across the 6 commercial intelligence pillars"
                className="xl:col-span-6"
              >
                <ReactECharts option={categoryChartOption} style={{ height: 245, width: '100%' }} notMerge />
              </ChartCard>

              <ChartCard
                title="Revenue-to-Profit Waterfall"
                subtitle={`Portfolio bridge from revenue streams to net profit (${currency})`}
                className="xl:col-span-6"
              >
                {data.waterfall.totalRevenue > 0 ? (
                  <ReactECharts option={waterfallOption} style={{ height: 245, width: '100%' }} notMerge />
                ) : (
                  <EmptyChartState title="No financial bridge data" message="No corridors match the active filters." height={245} />
                )}
              </ChartCard>
            </div>
          )}

          {/* Filters Bar */}
          <SurfaceCard className="p-4 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search country or operator..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
              />
            </div>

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

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as RecCategory)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
            >
              {CATEGORY_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>

            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as RecSeverity)}
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942]"
            >
              <option value="ALL">All Priority Levels</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="opportunity">Opportunity</option>
              <option value="info">Info</option>
            </select>

            {hasActiveFilters && (
              <ActionButton
                variant="secondary"
                onClick={() => {
                  setCountry('');
                  setOperator('');
                  setCategory('ALL');
                  setSeverity('ALL');
                  setSearch('');
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </ActionButton>
            )}
          </SurfaceCard>

          {/* Recommendations Cards List */}
          {loading && !data ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-36 rounded-xl border border-slate-200 skeleton-shimmer" />
              ))}
            </div>
          ) : data && data.recommendations.length === 0 ? (
            <SurfaceCard className="p-10 text-center space-y-2">
              <Sparkles className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-[#0f2942]">No recommendations match active filters</p>
              <p className="text-xs text-slate-500">Reset filters or switch dataset mode to review recommendations.</p>
            </SurfaceCard>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {(data?.recommendations || []).map(rec => (
                <SurfaceCard key={rec.id} className={`p-5 space-y-3.5 ${cardBorderTone(rec.severity)}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill label={rec.categoryLabel} tone="navy" />
                        <StatusPill label={rec.severity.toUpperCase()} tone={severityTone(rec.severity)} />
                        <StatusPill label={`Evidence: ${rec.evidenceLevel}`} tone={rec.evidenceLevel === 'HIGH' ? 'green' : rec.evidenceLevel === 'MEDIUM' ? 'blue' : 'slate'} />
                        <StatusPill label={rec.provenance} tone={rec.provenance === 'SAMPLE' ? 'amber' : 'blue'} />
                      </div>
                      <h3 className="text-sm font-bold text-[#0f2942] pt-0.5">{rec.title}</h3>
                      <p className="text-[11px] font-semibold text-blue-700">
                        {rec.country} · {rec.operator}
                      </p>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">{rec.ruleId}</span>
                  </div>

                  {/* Supporting Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {rec.supportingMetrics.map(m => (
                      <div key={m.label} className="bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-2">
                        <span className="text-[10px] font-medium text-slate-500 block truncate">{m.label}</span>
                        <span className="text-xs font-bold text-[#0f2942] tabular-nums">{m.value}</span>
                      </div>
                    ))}
                  </div>

                  {/* Explanation & Action */}
                  <div className="space-y-1.5 text-xs">
                    <p className="text-slate-600 leading-relaxed">
                      <strong className="text-[#0f2942]">Why:</strong> {rec.explanation}
                    </p>
                    <p className="text-slate-700 leading-relaxed">
                      <strong className="text-[#0f2942]">Suggested Action:</strong> {rec.suggestedAction}
                    </p>
                  </div>

                  {/* Financial Impact + Actions */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-[11px]">
                      {rec.expectedFinancialImpact.calculable && rec.expectedFinancialImpact.netProfitDelta !== null ? (
                        <div>
                          <span className="text-slate-500 font-medium">Modeled Net Profit Impact: </span>
                          <span
                            className={`font-bold tabular-nums ${
                              rec.expectedFinancialImpact.netProfitDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {rec.expectedFinancialImpact.netProfitDelta >= 0 ? '+' : ''}
                            {rec.expectedFinancialImpact.currency}{' '}
                            {rec.expectedFinancialImpact.netProfitDelta.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2
                            })}
                          </span>
                          {rec.expectedFinancialImpact.marginDeltaPts !== null && rec.expectedFinancialImpact.marginDeltaPts !== 0 && (
                            <span className="ml-1.5 text-slate-500 tabular-nums">
                              ({rec.expectedFinancialImpact.marginDeltaPts >= 0 ? '+' : ''}
                              {rec.expectedFinancialImpact.marginDeltaPts.toFixed(2)} pts)
                            </span>
                          )}
                          <div className="text-[10px] text-slate-400 mt-0.5">{rec.expectedFinancialImpact.assumption}</div>
                        </div>
                      ) : (
                        <span className="text-slate-500 italic">{rec.expectedFinancialImpact.assumption}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <ActionButton variant="secondary" onClick={() => handleJumpWhatIf(rec)}>
                        <Sliders className="w-3.5 h-3.5" /> What-If
                      </ActionButton>
                      {rec.provenance === 'SIMULATED' && rec.scenarioId && (
                        <ActionButton
                          variant="primary"
                          onClick={() => onOpenInSimulator(rec.country, rec.operator, rec.scenarioId)}
                        >
                          Simulator <ArrowRight className="w-3.5 h-3.5" />
                        </ActionButton>
                      )}
                    </div>
                  </div>
                </SurfaceCard>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default AiCommercialIntelligenceView;
