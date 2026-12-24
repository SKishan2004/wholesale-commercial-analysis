import React, { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import { DollarSign, Wallet, Scale, Percent, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import {
  AnalyticsFilterBar,
  AnalyticsFilterState,
  CommercialInsightsGrid,
  EmptyAnalyticsChart,
  ProvenanceBanners,
  StatusBadge,
  fmtMoney,
  fmtShort,
  getDisplayCurrency,
  useTrafficRevenueData
} from './analytics/analyticsShared';

interface RevenueAnalyticsViewProps {
  filters: AnalyticsFilterState;
  onFiltersChange: (next: AnalyticsFilterState) => void;
  onNavigateToOperator: (country: string, operatorName: string, simId?: string) => void;
}

const COST_PALETTE = ['#be123c', '#e11d48', '#f43f5e', '#0f2942', '#475569', '#64748b', '#94a3b8', '#2563eb', '#0d9488'];

export const RevenueAnalyticsView: React.FC<RevenueAnalyticsViewProps> = ({
  filters,
  onFiltersChange,
  onNavigateToOperator
}) => {
  const { data, loading, errorMsg, refresh } = useTrafficRevenueData(filters);
  const currency = getDisplayCurrency(data);

  const countryRevenueOption = useMemo(() => {
    const rows = data?.byCountry || [];
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        valueFormatter: (v: number) => fmtMoney(Number(v || 0), currency)
      },
      legend: {
        data: ['Incoming Revenue', 'Outgoing Revenue', 'Wholesale Cost'],
        top: 0,
        right: 0,
        textStyle: { color: '#475569', fontSize: 11, fontWeight: 600 }
      },
      grid: { left: 10, right: 18, top: 38, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map(r => r.country),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#0f2942', fontSize: 10, fontWeight: 600, interval: 0, rotate: rows.length > 4 ? 18 : 0 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { color: '#64748b', fontSize: 11, formatter: (v: number) => fmtShort(v) }
      },
      series: [
        {
          name: 'Incoming Revenue',
          type: 'bar',
          stack: 'rev',
          barMaxWidth: 32,
          data: rows.map(r => r.incomingRevenue),
          itemStyle: { color: '#0d9488' }
        },
        {
          name: 'Outgoing Revenue',
          type: 'bar',
          stack: 'rev',
          barMaxWidth: 32,
          data: rows.map(r => r.subscriberRevenue),
          itemStyle: { color: '#2563eb', borderRadius: [4, 4, 0, 0] }
        },
        {
          name: 'Wholesale Cost',
          type: 'bar',
          barMaxWidth: 28,
          data: rows.map(r => r.wholesaleCost),
          itemStyle: { color: '#be123c', borderRadius: [4, 4, 0, 0] }
        }
      ]
    };
  }, [data, currency]);

  const operatorRevVsCostOption = useMemo(() => {
    const rows = data?.byOperator || [];
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        valueFormatter: (v: number) => fmtMoney(Number(v || 0), currency)
      },
      legend: {
        data: ['Total Revenue', 'Wholesale Cost'],
        top: 0,
        right: 0,
        textStyle: { color: '#475569', fontSize: 11, fontWeight: 600 }
      },
      grid: { left: 10, right: 20, top: 36, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { color: '#64748b', fontSize: 11, formatter: (v: number) => fmtShort(v) }
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: rows.map(r => (r.operator.length > 22 ? `${r.operator.slice(0, 22)}…` : r.operator)),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#0f2942', fontSize: 11, fontWeight: 600 }
      },
      series: [
        {
          name: 'Total Revenue',
          type: 'bar',
          barMaxWidth: 14,
          data: rows.map(r => r.totalRevenue),
          itemStyle: { color: '#2563eb', borderRadius: [0, 4, 4, 0] }
        },
        {
          name: 'Wholesale Cost',
          type: 'bar',
          barMaxWidth: 14,
          data: rows.map(r => r.wholesaleCost),
          itemStyle: { color: '#e11d48', borderRadius: [0, 4, 4, 0] }
        }
      ]
    };
  }, [data, currency]);

  const costDonutOption = useMemo(() => {
    const rows = [...(data?.byOperator || [])]
      .filter(r => r.wholesaleCost > 0)
      .sort((a, b) => b.wholesaleCost - a.wholesaleCost);
    return {
      color: COST_PALETTE,
      tooltip: {
        trigger: 'item',
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        formatter: (p: any) => `<strong>${p.name}</strong><br/>${fmtMoney(Number(p.value || 0), currency)} (${p.percent}%)`
      },
      legend: {
        type: 'scroll',
        orient: 'vertical',
        right: 4,
        top: 'middle',
        textStyle: { color: '#475569', fontSize: 11 }
      },
      series: [
        {
          name: 'Cost Contribution',
          type: 'pie',
          radius: ['50%', '76%'],
          center: ['36%', '50%'],
          itemStyle: { borderColor: '#ffffff', borderWidth: 2 },
          label: { show: false },
          data: rows.map(r => ({ name: r.operator, value: r.wholesaleCost }))
        }
      ]
    };
  }, [data, currency]);

  const profitComparisonOption = useMemo(() => {
    const rows = [...(data?.byOperator || [])].sort((a, b) => b.netProfit - a.netProfit);
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        formatter: (params: any[]) => {
          const item = params[0];
          const row = rows[item.dataIndex];
          if (!row) return '';
          return `
            <div style="font-weight:700;color:#0f2942;margin-bottom:4px;">${row.operator}</div>
            <div style="font-size:11px;color:#64748b;margin-bottom:4px;">${row.country}</div>
            <div style="font-size:11px;">Net Profit: <strong>${fmtMoney(row.netProfit, row.currency)}</strong></div>
            <div style="font-size:11px;">Margin: <strong>${row.profitMarginPct.toFixed(2)}%</strong></div>
          `;
        }
      },
      grid: { left: 10, right: 24, top: 20, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { color: '#64748b', fontSize: 11, formatter: (v: number) => fmtShort(v) }
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: rows.map(r => (r.operator.length > 22 ? `${r.operator.slice(0, 22)}…` : r.operator)),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#0f2942', fontSize: 11, fontWeight: 600 }
      },
      series: [
        {
          name: 'Net Profit',
          type: 'bar',
          barMaxWidth: 20,
          data: rows.map(r => ({
            value: r.netProfit,
            itemStyle: {
              color: r.netProfit >= 0 ? '#059669' : '#e11d48',
              borderRadius: r.netProfit >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4]
            }
          }))
        }
      ]
    };
  }, [data]);

  const financialTrendOption = useMemo(() => {
    const pts = data?.trends.points || [];
    return {
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        valueFormatter: (v: number) => fmtMoney(Number(v || 0), currency)
      },
      legend: {
        data: ['Total Revenue', 'Wholesale Cost', 'Net Profit'],
        top: 0,
        right: 0,
        textStyle: { color: '#475569', fontSize: 11, fontWeight: 600 }
      },
      grid: { left: 10, right: 16, top: 38, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: pts.map(p => p.period),
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#475569', fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#f1f5f9' } },
        axisLabel: { color: '#64748b', fontSize: 11, formatter: (v: number) => fmtShort(v) }
      },
      series: [
        {
          name: 'Total Revenue',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: pts.map(p => p.totalRevenue),
          lineStyle: { width: 2.5, color: '#2563eb' },
          itemStyle: { color: '#2563eb' }
        },
        {
          name: 'Wholesale Cost',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: pts.map(p => p.wholesaleCost),
          lineStyle: { width: 2.5, color: '#e11d48' },
          itemStyle: { color: '#e11d48' }
        },
        {
          name: 'Net Profit',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: pts.map(p => p.netProfit),
          lineStyle: { width: 2.5, color: '#059669' },
          itemStyle: { color: '#059669' },
          areaStyle: { color: 'rgba(5, 150, 105, 0.08)' }
        }
      ]
    };
  }, [data, currency]);

  const opChartHeight = Math.max(270, (data?.byOperator.length || 0) * 34);

  return (
    <div className="space-y-5">
      <AnalyticsFilterBar
        title="Revenue & Cost Analytics"
        subtitle="Incoming/outgoing revenue contribution, wholesale cost breakdown, net profitability comparisons, and historical trends."
        filters={filters}
        onChange={onFiltersChange}
        data={data}
        loading={loading}
        onRefresh={refresh}
      />

      <ProvenanceBanners data={data} />

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-200 skeleton-shimmer" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* 6 Financial KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Incoming Rev</span>
                <div className="p-1.5 rounded-lg bg-teal-50 text-teal-700"><ArrowDownLeft className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-xl font-bold text-[#0f2942] tabular-nums mt-2">
                {data.kpis.incomingRevenue.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{currency} · {data.kpis.incomingRevenueSharePct.toFixed(1)}%</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Outgoing Rev</span>
                <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700"><ArrowUpRight className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-xl font-bold text-[#0f2942] tabular-nums mt-2">
                {data.kpis.subscriberRevenue.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{currency} · {data.kpis.outgoingRevenueSharePct.toFixed(1)}%</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total Revenue</span>
                <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700"><DollarSign className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-xl font-bold text-[#0f2942] tabular-nums mt-2">
                {data.kpis.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{currency}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Wholesale Cost</span>
                <div className="p-1.5 rounded-lg bg-rose-50 text-rose-700"><Wallet className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-xl font-bold text-rose-700 tabular-nums mt-2">
                {data.kpis.wholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{currency}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Net Profit</span>
                <div className={`p-1.5 rounded-lg ${data.kpis.netProfit >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                  <Scale className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className={`text-xl font-bold tabular-nums mt-2 ${data.kpis.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {data.kpis.netProfit.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{currency}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Profit Margin</span>
                <div className={`p-1.5 rounded-lg ${data.kpis.profitMarginPct >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                  <Percent className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className={`text-xl font-bold tabular-nums mt-2 ${data.kpis.profitMarginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {data.kpis.profitMarginPct.toFixed(2)}%
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Net / Revenue</div>
            </div>
          </div>

          {/* Country Revenue Breakdown + Historical Financial Trend */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-[#0f2942]">Revenue Contribution vs Cost by Country</h3>
                <p className="text-[11px] text-slate-500">Stacked incoming + outgoing revenue compared against wholesale cost ({currency})</p>
              </div>
              {data.byCountry.length > 0 ? (
                <ReactECharts option={countryRevenueOption} style={{ height: 280, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart title="No country financial records" message="Adjust filters to inspect country revenue contribution." />
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0f2942]">Revenue, Cost &amp; Net Profit Trend</h3>
                  <p className="text-[11px] text-slate-500">Historical financial performance ({currency})</p>
                </div>
                {data.meta.isDemoData && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">SAMPLE</span>
                )}
              </div>
              {data.meta.hasHistoricalTrend ? (
                <ReactECharts option={financialTrendOption} style={{ height: 280, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart
                  title="Historical financial trend unavailable"
                  message="At least 2 reporting periods are required to render revenue, cost, and profit trend lines."
                  height={280}
                  onSwitchDemo={filters.mode !== 'demo_sample' ? () => onFiltersChange({ ...filters, mode: 'demo_sample', country: '', operator: '', period: '' }) : undefined}
                />
              )}
            </div>
          </div>

          {/* Operator Revenue vs Cost + Cost Share Donut + Net Profit Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-2">
                <h3 className="text-sm font-bold text-[#0f2942]">Revenue vs Cost by Operator</h3>
                <p className="text-[11px] text-slate-500">Side-by-side financial comparison ({currency})</p>
              </div>
              {data.byOperator.length > 0 ? (
                <ReactECharts option={operatorRevVsCostOption} style={{ height: opChartHeight, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart title="No operator financials" message="No operators match active filters." />
              )}
            </div>

            <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-2">
                <h3 className="text-sm font-bold text-[#0f2942]">Cost Contribution by Operator</h3>
                <p className="text-[11px] text-slate-500">Share of total outgoing wholesale cost</p>
              </div>
              {data.kpis.wholesaleCost > 0 ? (
                <ReactECharts option={costDonutOption} style={{ height: opChartHeight, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart
                  title="No outgoing wholesale cost"
                  message={filters.direction === 'INCOMING' ? 'Wholesale cost applies to outgoing traffic only.' : 'Positive wholesale cost required to display cost share.'}
                  height={opChartHeight}
                />
              )}
            </div>

            <div className="lg:col-span-2 xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-2">
                <h3 className="text-sm font-bold text-[#0f2942]">Net Profit Comparison</h3>
                <p className="text-[11px] text-slate-500">Green = profitable · Red = loss-making</p>
              </div>
              {data.byOperator.length > 0 ? (
                <ReactECharts option={profitComparisonOption} style={{ height: opChartHeight, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart title="No profit comparisons" message="No operators match active filters." />
              )}
            </div>
          </div>

          {/* Commercial Insights */}
          <CommercialInsightsGrid insights={data.insights} provenance={data.meta.provenance} />

          {/* Analytical Financial Table */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,41,66,0.04)] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Operator Revenue, Cost &amp; Margin Breakdown</h3>
                <p className="text-[11px] text-slate-500">Reconciles directly with KPI cards and charts above ({currency}).</p>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">{data.byOperator.length} corridor(s)</span>
            </div>
            {data.byOperator.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">No financial records match the active filters.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[#0f2942] font-bold uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-4">Country</th>
                      <th className="py-2.5 px-4">Destination Operator</th>
                      <th className="py-2.5 px-3 text-right">Incoming Rev</th>
                      <th className="py-2.5 px-3 text-right">Outgoing Rev</th>
                      <th className="py-2.5 px-3 text-right">Total Revenue</th>
                      <th className="py-2.5 px-3 text-right">Rev Share %</th>
                      <th className="py-2.5 px-3 text-right">Wholesale Cost</th>
                      <th className="py-2.5 px-3 text-right">Cost Share %</th>
                      <th className="py-2.5 px-3 text-right">Net Profit</th>
                      <th className="py-2.5 px-3 text-right">Margin %</th>
                      <th className="py-2.5 px-4 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.byOperator.map((row, idx) => (
                      <tr
                        key={row.id || `${row.country}-${row.operator}-${idx}`}
                        onClick={() => data.meta.mode === 'saved_simulations' && onNavigateToOperator(row.country, row.operator, row.id)}
                        className={`hover:bg-blue-50/40 transition-colors ${data.meta.mode === 'saved_simulations' ? 'cursor-pointer' : ''}`}
                      >
                        <td className="py-2.5 px-4 font-semibold text-[#0f2942] whitespace-nowrap">{row.country}</td>
                        <td className="py-2.5 px-4 font-semibold text-blue-800">{row.operator}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-teal-800">{fmtMoney(row.incomingRevenue, row.currency)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#0f2942]">{fmtMoney(row.subscriberRevenue, row.currency)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#0f2942]">{fmtMoney(row.totalRevenue, row.currency)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">{row.revenueSharePct.toFixed(1)}%</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-rose-700">{fmtMoney(row.wholesaleCost, row.currency)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">{row.costSharePct.toFixed(1)}%</td>
                        <td className={`py-2.5 px-3 text-right tabular-nums font-bold ${row.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {fmtMoney(row.netProfit, row.currency)}
                        </td>
                        <td className={`py-2.5 px-3 text-right tabular-nums font-bold ${row.profitMarginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {row.profitMarginPct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-4 text-center"><StatusBadge status={row.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};

export default RevenueAnalyticsView;
