import React, { useState, useEffect, useCallback } from 'react';
import {
  Award,
  TrendingUp,
  Eye,
  Trash2,
  Search,
  RotateCcw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Info,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { getCountryFlag } from '../utils/countryFlags';

type PerformanceStatus = 'Strong' | 'Healthy' | 'Low Margin' | 'Loss-Making';
type RankByField = 'profitMarginPct' | 'netProfit';
type SortField =
  | 'country'
  | 'operator'
  | 'incomingMinutes'
  | 'outgoingMinutes'
  | 'totalRevenue'
  | 'wholesaleCost'
  | 'netProfit'
  | 'profitMarginPct';

interface RankedOperatorRow {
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
  updatedAt?: string;
  scenarioName?: string;
  marginRank?: number;
  netProfitRank?: number;
}

interface RankingsResponse {
  meta: {
    sourceOperator: string;
    sourceCountry: string;
    reportingCurrency: string;
    provenance: 'SIMULATED';
    lastUpdated: string | null;
    duplicateCorridorCount: number;
    rankBy: RankByField;
    sortBy: SortField;
    sortDir: 'asc' | 'desc';
    totalRecords: number;
  };
  totals: {
    incomingMinutes: number;
    outgoingMinutes: number;
    incomingRevenue: number;
    subscriberRevenue: number;
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
  filterOptions: {
    countries: string[];
    operators: string[];
  };
  rankings: RankedOperatorRow[];
}

interface CompareOperatorsWholesaleViewProps {
  onViewSimulation?: (sim: {
    id?: string;
    destinationCountry: string;
    destinationOperator: string;
    name: string;
  }) => void;
  activeTab?: string;
}

function StatusBadge({ status }: { status: PerformanceStatus }) {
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
}

export const CompareOperatorsWholesaleView: React.FC<CompareOperatorsWholesaleViewProps> = ({
  onViewSimulation,
  activeTab
}) => {
  const [data, setData] = useState<RankingsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState<string>('');
  const [countryFilter, setCountryFilter] = useState<string>('');
  const [operatorFilter, setOperatorFilter] = useState<string>('');
  const [rankBy, setRankBy] = useState<RankByField>('profitMarginPct');
  const [sortBy, setSortBy] = useState<SortField>('profitMarginPct');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  const fetchRankings = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        rankBy,
        sortBy,
        sortDir
      });
      if (countryFilter) params.set('country', countryFilter);
      if (operatorFilter) params.set('operator', operatorFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/rankings/operators?${params.toString()}`);
      if (!res.ok) {
        const err = await safeParseJson(res, {});
        throw new Error(err.error || 'Failed to load profitability rankings.');
      }
      const payload = await safeParseJson<RankingsResponse>(res);
      setData(payload);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load saved simulations for ranking.');
    } finally {
      setLoading(false);
    }
  }, [rankBy, sortBy, sortDir, countryFilter, operatorFilter, search]);

  useEffect(() => {
    fetchRankings();
  }, [fetchRankings, activeTab]);

  useEffect(() => {
    const refresh = () => fetchRankings();
    window.addEventListener('focus', refresh);
    window.addEventListener('simulationSaved', refresh);
    window.addEventListener('dataImported', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('simulationSaved', refresh);
      window.removeEventListener('dataImported', refresh);
    };
  }, [fetchRankings]);

  const handleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir(prev => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'country' || field === 'operator' ? 'asc' : 'desc');
    }
  };

  const handleRankByChange = (nextRankBy: RankByField) => {
    setRankBy(nextRankBy);
    setSortBy(nextRankBy);
    setSortDir('desc');
  };

  const handleDeleteSimulation = async (id?: string) => {
    if (!id) return;
    if (!window.confirm('Permanently delete this saved operator simulation?')) return;
    try {
      const res = await fetch(`/api/simulations/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await safeParseJson(res, {});
        throw new Error(err.error || 'Unable to delete simulation.');
      }
      window.dispatchEvent(new Event('simulationSaved'));
      fetchRankings();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to delete simulation.');
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setCountryFilter('');
    setOperatorFilter('');
    setRankBy('profitMarginPct');
    setSortBy('profitMarginPct');
    setSortDir('desc');
  };

  const renderSortIcon = (field: SortField) => {
    if (sortBy !== field) return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-600" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-600" />
    );
  };

  const currency = data?.meta.reportingCurrency || 'SAR';
  const rows = data?.rankings || [];
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const hasActiveFilters = Boolean(search.trim() || countryFilter || operatorFilter);

  return (
    <div className="space-y-5">
      {/* Header & Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-100">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#0f2942] tracking-tight">
                Operator Profitability Ranking
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Saved operator simulations from fixed source <strong>Mobily (Saudi Arabia)</strong>. Deterministic sample previews and unsaved drafts are strictly excluded.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200 text-xs font-semibold">
              <span className="px-2 text-[11px] text-slate-500">Rank By:</span>
              <button
                type="button"
                onClick={() => handleRankByChange('profitMarginPct')}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  rankBy === 'profitMarginPct' ? 'bg-white text-[#0f2942] shadow-sm' : 'text-slate-600 hover:text-[#0f2942]'
                }`}
              >
                Profit Margin %
              </button>
              <button
                type="button"
                onClick={() => handleRankByChange('netProfit')}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  rankBy === 'netProfit' ? 'bg-white text-[#0f2942] shadow-sm' : 'text-slate-600 hover:text-[#0f2942]'
                }`}
              >
                Net Profit ({currency})
              </button>
            </div>

            <button
              type="button"
              onClick={fetchRankings}
              disabled={loading}
              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer disabled:opacity-50"
              title="Refresh rankings"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Reconciled Totals Strip */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-4 border-t border-slate-100">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Corridors Ranked</span>
              <span className="text-lg font-bold text-[#0f2942] tabular-nums">{data.meta.totalRecords}</span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Total Revenue</span>
              <span className="text-lg font-bold text-[#0f2942] tabular-nums">
                {currency} {data.totals.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Wholesale Cost</span>
              <span className="text-lg font-bold text-rose-700 tabular-nums">
                {currency} {data.totals.wholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Net Profit</span>
              <span className={`text-lg font-bold tabular-nums ${data.totals.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {currency} {data.totals.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Weighted Margin</span>
              <span className={`text-lg font-bold tabular-nums ${data.totals.profitMarginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {data.totals.profitMarginPct.toFixed(2)}%
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)] flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search country, operator, or scenario..."
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>

        <select
          value={countryFilter}
          onChange={(e) => {
            setCountryFilter(e.target.value);
            setOperatorFilter('');
          }}
          aria-label="Filter rankings by country"
          className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          <option value="">All Countries ({data?.filterOptions.countries.length ?? 0})</option>
          {(data?.filterOptions.countries || []).map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          value={operatorFilter}
          onChange={(e) => setOperatorFilter(e.target.value)}
          aria-label="Filter rankings by operator"
          className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          <option value="">All Operators ({data?.filterOptions.operators.length ?? 0})</option>
          {(data?.filterOptions.operators || []).map(op => (
            <option key={op} value={op}>{op}</option>
          ))}
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-[#0f2942] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filters
          </button>
        )}

        <div className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
          <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
          <span>Source: Saved Simulations Only · {currency} Nominal</span>
        </div>
      </div>

      {/* Info Banner */}
      <div className="px-4 py-2.5 bg-blue-50/70 border border-blue-200/80 rounded-xl text-[11px] text-[#0f2942] flex items-start gap-2">
        <Info className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
        <span>
          Rankings refresh immediately when simulations are saved or updated. Values reflect validated multi-carrier engine outputs stored in the database; no FX conversion feed is configured, so numeric values are shown in default reporting currency <strong>{currency}</strong>.
        </span>
      </div>

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Ranking Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,41,66,0.04)] overflow-hidden">
        {loading && !data ? (
          <div className="p-12 text-center">
            <div className="inline-block animate-spin rounded-full h-7 w-7 border-3 border-blue-600 border-t-transparent mb-2" />
            <p className="text-xs font-semibold text-slate-500">Loading Profitability Rankings…</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Award className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-[#0f2942]">No saved operator simulations found</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {hasActiveFilters
                ? 'No saved simulations match the active search or filter criteria. Try resetting filters.'
                : 'Open the Operators & Simulations section, enter commercial inputs for a corridor, and click "Save Simulation" to populate rankings.'}
            </p>
          </div>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[#0f2942] font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4 whitespace-nowrap">
                    {rankBy === 'netProfit' ? 'Profit Rank' : 'Margin Rank'}
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('country')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold">
                      Destination Country {renderSortIcon('country')}
                    </button>
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('operator')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold">
                      Destination Operator {renderSortIcon('operator')}
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('incomingMinutes')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold ml-auto">
                      Incoming Mins {renderSortIcon('incomingMinutes')}
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('outgoingMinutes')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold ml-auto">
                      Outgoing Mins {renderSortIcon('outgoingMinutes')}
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('totalRevenue')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold ml-auto">
                      Revenue ({currency}) {renderSortIcon('totalRevenue')}
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('wholesaleCost')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold ml-auto">
                      Wholesale Cost ({currency}) {renderSortIcon('wholesaleCost')}
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('netProfit')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold ml-auto">
                      Net Profit ({currency}) {renderSortIcon('netProfit')}
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => handleSort('profitMarginPct')} className="inline-flex items-center gap-1 cursor-pointer uppercase font-bold ml-auto">
                      Profit Margin {renderSortIcon('profitMarginPct')}
                    </button>
                  </th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">Performance Status</th>
                  <th className="py-3 px-4 text-center whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRows.map((row, idx) => {
                  const activeRank = rankBy === 'netProfit' ? row.netProfitRank : row.marginRank;
                  const altRank = rankBy === 'netProfit' ? row.marginRank : row.netProfitRank;
                  const isTop = activeRank === 1;

                  return (
                    <tr
                      key={row.id || idx}
                      className={`even:bg-slate-50/40 hover:bg-blue-50/40 transition-colors ${isTop ? 'bg-emerald-50/25' : ''}`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {isTop ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                              <Award className="w-3 h-3" /> #1
                            </span>
                          ) : (
                            <span className="font-bold text-[#0f2942] tabular-nums">#{activeRank ?? idx + 1}</span>
                          )}
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            ({rankBy === 'netProfit' ? 'M' : 'P'}#{altRank ?? '-'})
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#071a38] whitespace-nowrap">
                        <span className="mr-1.5">{getCountryFlag(row.country)}</span>
                        {row.country}
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() =>
                            onViewSimulation &&
                            onViewSimulation({
                              id: row.id,
                              destinationCountry: row.country,
                              destinationOperator: row.operator,
                              name: row.scenarioName || row.operator
                            })
                          }
                          className="font-semibold text-blue-700 hover:text-blue-900 hover:underline text-left cursor-pointer"
                        >
                          {row.operator}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 font-medium">
                        {row.incomingMinutes.toLocaleString('en-US')}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-700 font-medium">
                        {row.outgoingMinutes.toLocaleString('en-US')}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#0f2942]">
                        {row.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-rose-700">
                        {row.wholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className={`py-3 px-3 text-right tabular-nums font-bold ${row.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {row.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className={`py-3 px-3 text-right tabular-nums font-bold ${row.profitMarginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {row.profitMarginPct.toFixed(2)}%
                      </td>
                      <td className="py-3 px-3 text-center">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onViewSimulation &&
                              onViewSimulation({
                                id: row.id,
                                destinationCountry: row.country,
                                destinationOperator: row.operator,
                                name: row.scenarioName || row.operator
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3 h-3" />
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSimulation(row.id)}
                            className="p-1.5 bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 hover:border-rose-200 rounded-lg transition-colors cursor-pointer"
                            title="Delete Saved Simulation"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > 0 && (
            <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-2 py-1 bg-white border border-slate-200 rounded-md text-xs font-semibold text-[#0f2942]"
                >
                  {[10, 25, 50].map(sz => (
                    <option key={sz} value={sz}>{sz}</option>
                  ))}
                </select>
                <span className="text-slate-500 tabular-nums">
                  Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, rows.length)} of {rows.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-semibold text-[#0f2942] hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <span className="px-2 tabular-nums font-semibold">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-md font-semibold text-[#0f2942] hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
};

export default CompareOperatorsWholesaleView;
