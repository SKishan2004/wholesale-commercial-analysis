import React, { useState, useEffect, useCallback } from 'react';
import {
  FlaskConical,
  Search,
  RotateCcw,
  RefreshCw,
  Database,
  Clock,
  Info,
  AlertTriangle,
  BarChart3,
  TrendingUp,
  TrendingDown,
  Lightbulb,
  Target,
  Activity
} from 'lucide-react';
import { safeParseJson } from '../../utils/apiUtils';
import { getCountryFlag } from '../../utils/countryFlags';

export type ExecutiveDataMode = 'saved_simulations' | 'actual_records' | 'demo_sample';
export type TrafficDirectionFilter = 'BOTH' | 'INCOMING' | 'OUTGOING';
export type PerformanceStatus = 'Strong' | 'Healthy' | 'Low Margin' | 'Loss-Making';
export type PerformanceFilter = 'ALL' | PerformanceStatus;

export interface AnalyticsFilterState {
  mode: ExecutiveDataMode;
  country: string;
  operator: string;
  period: string;
  direction: TrafficDirectionFilter;
  performance: PerformanceFilter;
  search: string;
}

export const DEFAULT_ANALYTICS_FILTERS: AnalyticsFilterState = {
  mode: 'saved_simulations',
  country: '',
  operator: '',
  period: '',
  direction: 'BOTH',
  performance: 'ALL',
  search: ''
};

export interface AnalyticsOperatorRow {
  id?: string;
  country: string;
  operator: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalTrafficMinutes: number;
  trafficSharePct: number;
  incomingSharePct: number;
  outgoingSharePct: number;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  revenueSharePct: number;
  wholesaleCost: number;
  costSharePct: number;
  netProfit: number;
  profitMarginPct: number;
  incomingRatePerMin: number;
  outgoingRatePerMin: number;
  outgoingCostRatePerMin: number;
  status: PerformanceStatus;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
  currency: string;
  scenarioName?: string;
}

export interface AnalyticsCountryRow {
  country: string;
  operatorCount: number;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalTrafficMinutes: number;
  trafficSharePct: number;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  revenueSharePct: number;
  wholesaleCost: number;
  costSharePct: number;
  netProfit: number;
  profitMarginPct: number;
}

export interface TrendPoint {
  period: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

export interface CommercialInsightItem {
  id: string;
  category: string;
  severity: 'positive' | 'info' | 'warning' | 'negative';
  title: string;
  metricLabel: string;
  description: string;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
}

export interface TrafficRevenueResponse {
  meta: {
    mode: ExecutiveDataMode;
    direction: TrafficDirectionFilter;
    performance: PerformanceFilter;
    activePeriod: string | null;
    provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
    isDemoData: boolean;
    sourceOperator: string;
    sourceCountry: string;
    reportingCurrency: string;
    lastUpdated: string | null;
    dataSourceLabel: string;
    recordCount: number;
    hasHistoricalTrend: boolean;
    currencyBreakdown: { currency: string; recordCount: number }[];
    warnings: string[];
  };
  kpis: {
    incomingMinutes: number;
    outgoingMinutes: number;
    totalTrafficMinutes: number;
    incomingTrafficSharePct: number;
    outgoingTrafficSharePct: number;
    incomingRevenue: number;
    subscriberRevenue: number;
    incomingRevenueSharePct: number;
    outgoingRevenueSharePct: number;
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
  trends: { points: TrendPoint[] };
  byCountry: AnalyticsCountryRow[];
  byOperator: AnalyticsOperatorRow[];
  sankey: {
    nodes: { name: string; depth?: number }[];
    links: { source: string; target: string; value: number }[];
  };
  insights: CommercialInsightItem[];
  filterOptions: {
    countries: string[];
    operators: string[];
    periods: string[];
  };
}

export const fmtNum = (n: number) => Math.round(n).toLocaleString('en-US');
export const fmtShort = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(Math.round(n));
};
export const fmtMoney = (val: number, currency: string) =>
  `${currency} ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function getDisplayCurrency(data: TrafficRevenueResponse | null): string {
  if (!data) return 'SAR';
  if (data.meta.mode === 'actual_records' && data.meta.currencyBreakdown.length === 1) {
    return data.meta.currencyBreakdown[0].currency;
  }
  if (data.meta.mode === 'actual_records' && data.meta.currencyBreakdown.length > 1) {
    return 'MIXED';
  }
  return data.meta.reportingCurrency || 'SAR';
}

export function useTrafficRevenueData(filters: AnalyticsFilterState) {
  const [data, setData] = useState<TrafficRevenueResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        mode: filters.mode,
        direction: filters.direction,
        performance: filters.performance
      });
      if (filters.country) params.set('country', filters.country);
      if (filters.operator) params.set('operator', filters.operator);
      if (filters.period) params.set('period', filters.period);
      if (filters.search.trim()) params.set('search', filters.search.trim());

      const res = await fetch(`/api/analytics/traffic-revenue?${params.toString()}`);
      if (!res.ok) {
        const err = await safeParseJson(res, {});
        throw new Error(err.error || 'Failed to load analytics data.');
      }
      const payload = await safeParseJson<TrafficRevenueResponse>(res);
      setData(payload);
    } catch (err: any) {
      setErrorMsg(err.message || 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    const refresh = () => fetchAnalytics();
    window.addEventListener('simulationSaved', refresh);
    window.addEventListener('dataImported', refresh);
    return () => {
      window.removeEventListener('simulationSaved', refresh);
      window.removeEventListener('dataImported', refresh);
    };
  }, [fetchAnalytics]);

  return { data, loading, errorMsg, refresh: fetchAnalytics };
}

export const StatusBadge: React.FC<{ status: PerformanceStatus }> = ({ status }) => {
  const styles: Record<PerformanceStatus, string> = {
    Strong: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Healthy: 'bg-blue-50 text-blue-700 border-blue-200',
    'Low Margin': 'bg-amber-50 text-amber-800 border-amber-200',
    'Loss-Making': 'bg-rose-50 text-rose-700 border-rose-200'
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${styles[status]}`}>
      {status}
    </span>
  );
};

export const EmptyAnalyticsChart: React.FC<{
  title: string;
  message: string;
  height?: number;
  onSwitchDemo?: () => void;
}> = ({ title, message, height = 270, onSwitchDemo }) => (
  <div
    style={{ height }}
    className="flex flex-col items-center justify-center text-center px-6 bg-slate-50/70 rounded-xl border border-dashed border-slate-200"
  >
    <BarChart3 className="w-7 h-7 text-slate-300 mb-2" />
    <p className="text-xs font-semibold text-[#0f2942]">{title}</p>
    <p className="text-[11px] text-slate-500 mt-1 max-w-sm leading-relaxed">{message}</p>
    {onSwitchDemo && (
      <button
        type="button"
        onClick={onSwitchDemo}
        className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer"
      >
        <FlaskConical className="w-3.5 h-3.5" />
        Preview Demo Showcase (Sample)
      </button>
    )}
  </div>
);

export const AnalyticsFilterBar: React.FC<{
  title: string;
  subtitle: string;
  filters: AnalyticsFilterState;
  onChange: (next: AnalyticsFilterState) => void;
  data: TrafficRevenueResponse | null;
  loading: boolean;
  onRefresh: () => void;
}> = ({ title, subtitle, filters, onChange, data, loading, onRefresh }) => {
  const activeFilterCount = [
    filters.country,
    filters.operator,
    filters.period,
    filters.direction !== 'BOTH' ? filters.direction : '',
    filters.performance !== 'ALL' ? filters.performance : '',
    filters.search.trim()
  ].filter(Boolean).length;

  const setMode = (mode: ExecutiveDataMode) =>
    onChange({
      ...DEFAULT_ANALYTICS_FILTERS,
      mode
    });

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0f2942] tracking-tight">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setMode('saved_simulations')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              filters.mode === 'saved_simulations'
                ? 'bg-white text-[#0f2942] shadow-sm'
                : 'text-slate-600 hover:text-[#0f2942]'
            }`}
          >
            Saved Simulations
          </button>
          <button
            type="button"
            onClick={() => setMode('actual_records')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              filters.mode === 'actual_records'
                ? 'bg-white text-[#0f2942] shadow-sm'
                : 'text-slate-600 hover:text-[#0f2942]'
            }`}
          >
            Actual Records
          </button>
          <button
            type="button"
            onClick={() => setMode('demo_sample')}
            className={`px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              filters.mode === 'demo_sample'
                ? 'bg-[#0044b8] text-white'
                : 'text-slate-600 hover:text-[#071a38]'
            }`}
          >
            Portfolio (Sample)
          </button>
        </div>
      </div>

      {/* Filters Row */}
      <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-slate-100">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            placeholder="Search country or operator..."
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>

        <select
          value={filters.country}
          onChange={(e) => onChange({ ...filters, country: e.target.value, operator: '' })}
          aria-label="Filter by destination country"
          className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          <option value="">All Countries ({data?.filterOptions.countries.length ?? 0})</option>
          {(data?.filterOptions.countries || []).map(c => (
            <option key={c} value={c}>{getCountryFlag(c)} {c}</option>
          ))}
        </select>

        <select
          value={filters.operator}
          onChange={(e) => onChange({ ...filters, operator: e.target.value })}
          aria-label="Filter by destination operator"
          className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          <option value="">All Operators ({data?.filterOptions.operators.length ?? 0})</option>
          {(data?.filterOptions.operators || []).map(op => (
            <option key={op} value={op}>{op}</option>
          ))}
        </select>

        {(data?.filterOptions.periods.length || 0) > 0 && (
          <select
            value={filters.period}
            onChange={(e) => onChange({ ...filters, period: e.target.value })}
            aria-label="Filter by reporting period"
            className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          >
            <option value="">{filters.mode === 'demo_sample' ? 'Latest Period (Dec 2026)' : 'All Periods'}</option>
            {(data?.filterOptions.periods || []).map(p => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        )}

        <select
          value={filters.direction}
          onChange={(e) => onChange({ ...filters, direction: e.target.value as TrafficDirectionFilter })}
          aria-label="Filter by traffic direction"
          className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          <option value="BOTH">Incoming &amp; Outgoing</option>
          <option value="INCOMING">Incoming Only</option>
          <option value="OUTGOING">Outgoing Only</option>
        </select>

        <select
          value={filters.performance}
          onChange={(e) => onChange({ ...filters, performance: e.target.value as PerformanceFilter })}
          aria-label="Filter by commercial performance"
          className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          <option value="ALL">All Performance</option>
          <option value="Strong">Strong (≥ 40%)</option>
          <option value="Healthy">Healthy (15–39%)</option>
          <option value="Low Margin">Low Margin (0–14%)</option>
          <option value="Loss-Making">Loss-Making (&lt; 0%)</option>
        </select>

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_ANALYTICS_FILTERS, mode: filters.mode })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-[#0f2942] hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset ({activeFilterCount})
          </button>
        )}

        <div className="ml-auto flex items-center gap-2.5 text-[11px] text-slate-500">
          <span className="hidden md:inline-flex items-center gap-1">
            <Database className="w-3.5 h-3.5 text-slate-400" />
            {data?.meta.dataSourceLabel || 'Loading…'}
          </span>
          <span className="hidden xl:inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            {data?.meta.lastUpdated
              ? `Updated ${new Date(data.meta.lastUpdated).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
              : 'No live sync'}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer disabled:opacity-50"
            title="Refresh analytics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  );
};

export const ProvenanceBanners: React.FC<{ data: TrafficRevenueResponse | null }> = ({ data }) => {
  if (!data) return null;
  if (data.meta.isDemoData) {
    return (
      <div className="flex items-center justify-end">
        <span className="px-2 py-0.5 bg-[#eff4ff] border border-[#b2ccff] text-[#0044b8] text-[9px] font-bold uppercase tracking-wider">
          Sample Data
        </span>
      </div>
    );
  }

  if (data.meta.warnings.length === 0) return null;
  return (
    <div className="px-4 py-2.5 bg-blue-50/70 border border-blue-200/80 rounded-xl text-[11px] text-[#0f2942] space-y-1">
      {data.meta.warnings.map((w, i) => (
        <div key={i} className="flex items-start gap-2">
          {w.toLowerCase().includes('mismatch') ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{w}</span>
        </div>
      ))}
    </div>
  );
};

export const CommercialInsightsGrid: React.FC<{
  insights: CommercialInsightItem[];
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
}> = ({ insights, provenance }) => {
  if (insights.length === 0) return null;

  const badgeStyles: Record<string, string> = {
    positive: 'border-emerald-200 bg-emerald-50/40',
    info: 'border-blue-200/80 bg-white',
    warning: 'border-amber-200 bg-amber-50/40',
    negative: 'border-rose-200 bg-rose-50/40'
  };

  const iconFor = (category: string, severity: string) => {
    if (category === 'TOP_PROFIT_OPERATOR') return <TrendingUp className="w-4 h-4 text-emerald-700" />;
    if (category === 'LOW_OR_NEGATIVE_MARGIN')
      return severity === 'negative' ? (
        <TrendingDown className="w-4 h-4 text-rose-700" />
      ) : (
        <AlertTriangle className="w-4 h-4 text-amber-700" />
      );
    if (category === 'TRAFFIC_CONCENTRATION') return <Activity className="w-4 h-4 text-blue-700" />;
    if (category === 'COMMERCIAL_OPPORTUNITY') return <Lightbulb className="w-4 h-4 text-amber-700" />;
    return <Target className="w-4 h-4 text-[#0f2942]" />;
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#0f2942]">Commercial Insights</h3>
          <p className="text-[11px] text-slate-500">
            Deterministic observations derived strictly from the active filtered dataset (no AI or forecasts applied).
          </p>
        </div>
        <span
          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
            provenance === 'SAMPLE'
              ? 'bg-amber-50 text-amber-800 border-amber-300'
              : provenance === 'ACTUAL'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-blue-50 text-blue-700 border-blue-200'
          }`}
        >
          {provenance} DATA
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {insights.map(item => (
          <div
            key={item.id}
            className={`rounded-xl border p-4 space-y-1.5 ${badgeStyles[item.severity] || badgeStyles.info}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="shrink-0">{iconFor(item.category, item.severity)}</span>
                <h4 className="text-xs font-bold text-[#0f2942] leading-snug">{item.title}</h4>
              </div>
            </div>
            <div className="text-[11px] font-bold text-blue-800 tabular-nums pl-6">{item.metricLabel}</div>
            <p className="text-[11px] text-slate-600 leading-relaxed pl-6">{item.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
};
