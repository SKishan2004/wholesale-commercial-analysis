import React, { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import { ArrowDownLeft, ArrowUpRight, Activity, PieChart, GitFork } from 'lucide-react';
import {
  AnalyticsFilterBar,
  AnalyticsFilterState,
  CommercialInsightsGrid,
  EmptyAnalyticsChart,
  ProvenanceBanners,
  StatusBadge,
  fmtNum,
  fmtShort,
  useTrafficRevenueData
} from './analytics/analyticsShared';

interface TrafficAnalyticsViewProps {
  filters: AnalyticsFilterState;
  onFiltersChange: (next: AnalyticsFilterState) => void;
  onNavigateToOperator: (country: string, operatorName: string, simId?: string) => void;
}

const DONUT_PALETTE = ['#0f2942', '#2563eb', '#0d9488', '#3b82f6', '#0284c7', '#64748b', '#059669', '#6366f1', '#94a3b8', '#475569'];

export const TrafficAnalyticsView: React.FC<TrafficAnalyticsViewProps> = ({
  filters,
  onFiltersChange,
  onNavigateToOperator
}) => {
  const { data, loading, errorMsg, refresh } = useTrafficRevenueData(filters);

  const sankeyOption = useMemo(() => {
    const sankey = data?.sankey || { nodes: [], links: [] };
    const totalTraffic = data?.kpis.totalTrafficMinutes || 0;
    const nodeColors = ['#0f2942', '#2563eb', '#0d9488'];

    return {
      tooltip: {
        trigger: 'item',
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        formatter: (params: any) => {
          if (params.dataType === 'edge') {
            const pct = totalTraffic > 0 ? ((params.data.value / totalTraffic) * 100).toFixed(1) : '0.0';
            return `<strong>${params.data.source} → ${params.data.target}</strong><br/>Traffic: <strong>${fmtNum(params.data.value)} mins</strong> (${pct}%)`;
          }
          const pct = totalTraffic > 0 ? ((params.value / totalTraffic) * 100).toFixed(1) : '0.0';
          return `<strong>${params.name}</strong><br/>Traffic: <strong>${fmtNum(params.value)} mins</strong> (${pct}%)`;
        }
      },
      series: [
        {
          type: 'sankey',
          left: 16,
          right: 175,
          top: 12,
          bottom: 12,
          nodeWidth: 16,
          nodeGap: 14,
          emphasis: { focus: 'adjacency' },
          data: sankey.nodes.map(n => ({
            ...n,
            itemStyle: { color: nodeColors[n.depth ?? 1] || '#2563eb', borderColor: '#ffffff', borderWidth: 1 }
          })),
          links: sankey.links,
          lineStyle: { color: 'source', curveness: 0.45, opacity: 0.25 },
          label: { color: '#0f2942', fontSize: 11, fontWeight: 600 }
        }
      ]
    };
  }, [data]);

  const countryStackedOption = useMemo(() => {
    const rows = data?.byCountry || [];
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        valueFormatter: (v: number) => `${fmtNum(Number(v || 0))} mins`
      },
      legend: {
        data: ['Incoming Minutes', 'Outgoing Minutes'],
        top: 0,
        right: 0,
        textStyle: { color: '#475569', fontSize: 11, fontWeight: 600 }
      },
      grid: { left: 10, right: 18, top: 36, bottom: 8, containLabel: true },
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
          name: 'Incoming Minutes',
          type: 'bar',
          stack: 'traffic',
          barMaxWidth: 42,
          data: rows.map(r => r.incomingMinutes),
          itemStyle: { color: '#0d9488' }
        },
        {
          name: 'Outgoing Minutes',
          type: 'bar',
          stack: 'traffic',
          barMaxWidth: 42,
          data: rows.map(r => r.outgoingMinutes),
          itemStyle: { color: '#1e3a5f', borderRadius: [4, 4, 0, 0] }
        }
      ]
    };
  }, [data]);

  const operatorStackedOption = useMemo(() => {
    const rows = [...(data?.byOperator || [])].sort((a, b) => b.totalTrafficMinutes - a.totalTrafficMinutes);
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        valueFormatter: (v: number) => `${fmtNum(Number(v || 0))} mins`
      },
      legend: {
        data: ['Incoming Minutes', 'Outgoing Minutes'],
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
          name: 'Incoming Minutes',
          type: 'bar',
          stack: 'opTraffic',
          barMaxWidth: 20,
          data: rows.map(r => r.incomingMinutes),
          itemStyle: { color: '#0d9488' }
        },
        {
          name: 'Outgoing Minutes',
          type: 'bar',
          stack: 'opTraffic',
          barMaxWidth: 20,
          data: rows.map(r => r.outgoingMinutes),
          itemStyle: { color: '#2563eb', borderRadius: [0, 4, 4, 0] }
        }
      ]
    };
  }, [data]);

  const operatorShareDonutOption = useMemo(() => {
    const rows = [...(data?.byOperator || [])].sort((a, b) => b.totalTrafficMinutes - a.totalTrafficMinutes);
    return {
      color: DONUT_PALETTE,
      tooltip: {
        trigger: 'item',
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        formatter: (p: any) => `<strong>${p.name}</strong><br/>${fmtNum(p.value)} mins (${p.percent}%)`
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
          name: 'Operator Share',
          type: 'pie',
          radius: ['50%', '76%'],
          center: ['36%', '50%'],
          itemStyle: { borderColor: '#ffffff', borderWidth: 2 },
          label: { show: false },
          data: rows.map(r => ({ name: r.operator, value: r.totalTrafficMinutes }))
        }
      ]
    };
  }, [data]);

  const directionDonutOption = useMemo(() => {
    const inc = data?.kpis.incomingMinutes || 0;
    const out = data?.kpis.outgoingMinutes || 0;
    return {
      color: ['#0d9488', '#1e3a5f'],
      tooltip: {
        trigger: 'item',
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        formatter: (p: any) => `<strong>${p.name}</strong><br/>${fmtNum(p.value)} mins (${p.percent}%)`
      },
      legend: {
        bottom: 4,
        textStyle: { color: '#475569', fontSize: 11, fontWeight: 600 }
      },
      series: [
        {
          name: 'Direction Split',
          type: 'pie',
          radius: ['52%', '76%'],
          center: ['50%', '44%'],
          itemStyle: { borderColor: '#ffffff', borderWidth: 2 },
          label: {
            show: true,
            formatter: '{d}%',
            fontSize: 12,
            fontWeight: 700,
            color: '#0f2942'
          },
          data: [
            { name: 'Incoming Traffic', value: inc },
            { name: 'Outgoing Traffic', value: out }
          ].filter(d => d.value > 0)
        }
      ]
    };
  }, [data]);

  const trafficTrendOption = useMemo(() => {
    const pts = data?.trends.points || [];
    return {
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#ffffff',
        borderColor: '#e2e8f0',
        textStyle: { color: '#0f2942', fontSize: 12 },
        valueFormatter: (v: number) => `${fmtNum(Number(v || 0))} mins`
      },
      legend: {
        data: ['Incoming Minutes', 'Outgoing Minutes'],
        top: 0,
        right: 0,
        textStyle: { color: '#475569', fontSize: 11, fontWeight: 600 }
      },
      grid: { left: 10, right: 16, top: 36, bottom: 8, containLabel: true },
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
          name: 'Incoming Minutes',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: pts.map(p => p.incomingMinutes),
          lineStyle: { width: 2.5, color: '#0d9488' },
          itemStyle: { color: '#0d9488' },
          areaStyle: { color: 'rgba(13, 148, 136, 0.08)' }
        },
        {
          name: 'Outgoing Minutes',
          type: 'line',
          smooth: true,
          symbolSize: 7,
          data: pts.map(p => p.outgoingMinutes),
          lineStyle: { width: 2.5, color: '#1e3a5f' },
          itemStyle: { color: '#1e3a5f' },
          areaStyle: { color: 'rgba(30, 58, 95, 0.07)' }
        }
      ]
    };
  }, [data]);

  const sortedByTraffic = useMemo(
    () => [...(data?.byOperator || [])].sort((a, b) => b.totalTrafficMinutes - a.totalTrafficMinutes),
    [data]
  );

  const operatorBarHeight = Math.max(270, sortedByTraffic.length * 34);

  return (
    <div className="space-y-5">
      <AnalyticsFilterBar
        title="Traffic Analytics"
        subtitle="Mobily (Saudi Arabia) incoming and outgoing traffic distribution, operator share, Sankey flows, and volume trends."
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-200 skeleton-shimmer" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* 5 Traffic KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Incoming Traffic</span>
                <div className="p-1.5 rounded-lg bg-teal-50 text-teal-700"><ArrowDownLeft className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-2xl font-bold text-[#0f2942] tabular-nums mt-2">{fmtNum(data.kpis.incomingMinutes)}</div>
              <div className="text-[11px] text-slate-500 mt-1">Minutes</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Outgoing Traffic</span>
                <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700"><ArrowUpRight className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-2xl font-bold text-[#0f2942] tabular-nums mt-2">{fmtNum(data.kpis.outgoingMinutes)}</div>
              <div className="text-[11px] text-slate-500 mt-1">Minutes</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total Volume</span>
                <div className="p-1.5 rounded-lg bg-slate-100 text-[#0f2942]"><Activity className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-2xl font-bold text-[#0f2942] tabular-nums mt-2">{fmtNum(data.kpis.totalTrafficMinutes)}</div>
              <div className="text-[11px] text-slate-500 mt-1">{data.byOperator.length} corridor(s)</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Incoming Share</span>
                <div className="p-1.5 rounded-lg bg-teal-50 text-teal-700"><PieChart className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-2xl font-bold text-teal-700 tabular-nums mt-2">{data.kpis.incomingTrafficSharePct.toFixed(1)}%</div>
              <div className="text-[11px] text-slate-500 mt-1">Of filtered volume</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Outgoing Share</span>
                <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700"><PieChart className="w-3.5 h-3.5" /></div>
              </div>
              <div className="text-2xl font-bold text-[#0f2942] tabular-nums mt-2">{data.kpis.outgoingTrafficSharePct.toFixed(1)}%</div>
              <div className="text-[11px] text-slate-500 mt-1">Of filtered volume</div>
            </div>
          </div>

          {/* Sankey Traffic Flow */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942] flex items-center gap-1.5">
                  <GitFork className="w-4 h-4 text-blue-700" />
                  Mobily Network Traffic Flow (Sankey)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Mobily (KSA) → Destination Country → Destination Operator ({filters.direction === 'BOTH' ? 'Incoming + Outgoing' : `${filters.direction} Only`})
                </p>
              </div>
              {data.meta.isDemoData && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">SAMPLE</span>
              )}
            </div>
            {data.sankey.links.length > 0 ? (
              <ReactECharts option={sankeyOption} style={{ height: Math.max(290, sortedByTraffic.length * 30), width: '100%' }} notMerge />
            ) : (
              <EmptyAnalyticsChart title="No traffic flows available" message="Adjust filters or add traffic data to render the Sankey flow." />
            )}
          </div>

          {/* Stacked Bar Charts: Country & Operator */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-[#0f2942]">Traffic by Destination Country (Stacked)</h3>
                <p className="text-[11px] text-slate-500">Incoming and outgoing minutes combined per country</p>
              </div>
              {data.byCountry.length > 0 ? (
                <ReactECharts option={countryStackedOption} style={{ height: 280, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart title="No country traffic data" message="No countries match the active filters." />
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-3">
                <h3 className="text-sm font-bold text-[#0f2942]">Traffic by Destination Operator (Stacked)</h3>
                <p className="text-[11px] text-slate-500">Directional traffic volume ranked largest to smallest</p>
              </div>
              {sortedByTraffic.length > 0 ? (
                <ReactECharts option={operatorStackedOption} style={{ height: operatorBarHeight, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart title="No operator traffic data" message="No operators match the active filters." />
              )}
            </div>
          </div>

          {/* Donut Charts + Traffic Trend Line Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-2">
                <h3 className="text-sm font-bold text-[#0f2942]">Traffic Share % by Operator</h3>
                <p className="text-[11px] text-slate-500">Proportional share of total filtered minutes</p>
              </div>
              {sortedByTraffic.length > 0 && data.kpis.totalTrafficMinutes > 0 ? (
                <ReactECharts option={operatorShareDonutOption} style={{ height: 260, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart title="No operator shares" message="Requires positive traffic volume." height={260} />
              )}
            </div>

            <div className="xl:col-span-3 bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="mb-2">
                <h3 className="text-sm font-bold text-[#0f2942]">Direction Split</h3>
                <p className="text-[11px] text-slate-500">Incoming vs outgoing share</p>
              </div>
              {data.kpis.totalTrafficMinutes > 0 ? (
                <ReactECharts option={directionDonutOption} style={{ height: 260, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart title="No directional volume" message="Adjust filters to view split." height={260} />
              )}
            </div>

            <div className="lg:col-span-2 xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] min-w-0">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0f2942]">Traffic Trend Over Time</h3>
                  <p className="text-[11px] text-slate-500">Historical volume line chart (≥ 2 periods required)</p>
                </div>
                {data.meta.isDemoData && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">SAMPLE</span>
                )}
              </div>
              {data.meta.hasHistoricalTrend ? (
                <ReactECharts option={trafficTrendOption} style={{ height: 260, width: '100%' }} notMerge />
              ) : (
                <EmptyAnalyticsChart
                  title="Historical traffic trend unavailable"
                  message="Only a single snapshot or reporting period is available. No synthetic trend lines are generated."
                  height={260}
                  onSwitchDemo={filters.mode !== 'demo_sample' ? () => onFiltersChange({ ...filters, mode: 'demo_sample', country: '', operator: '', period: '' }) : undefined}
                />
              )}
            </div>
          </div>

          {/* Commercial Insights */}
          <CommercialInsightsGrid insights={data.insights} provenance={data.meta.provenance} />

          {/* Structured Traffic Table */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,41,66,0.04)] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Operator Traffic Distribution Breakdown</h3>
                <p className="text-[11px] text-slate-500">Reconciles directly with KPI cards and Sankey flow totals above.</p>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">{sortedByTraffic.length} corridor(s)</span>
            </div>
            {sortedByTraffic.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">No operator traffic rows match the active filters.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[#0f2942] font-bold uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-4">Country</th>
                      <th className="py-2.5 px-4">Destination Operator</th>
                      <th className="py-2.5 px-3 text-right">Incoming Mins</th>
                      <th className="py-2.5 px-3 text-right">Inc Share %</th>
                      <th className="py-2.5 px-3 text-right">Outgoing Mins</th>
                      <th className="py-2.5 px-3 text-right">Out Share %</th>
                      <th className="py-2.5 px-3 text-right">Total Mins</th>
                      <th className="py-2.5 px-3 text-right">Total Share %</th>
                      <th className="py-2.5 px-4 text-center">Performance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedByTraffic.map((row, idx) => (
                      <tr
                        key={row.id || `${row.country}-${row.operator}-${idx}`}
                        onClick={() => data.meta.mode === 'saved_simulations' && onNavigateToOperator(row.country, row.operator, row.id)}
                        className={`hover:bg-blue-50/40 transition-colors ${data.meta.mode === 'saved_simulations' ? 'cursor-pointer' : ''}`}
                      >
                        <td className="py-2.5 px-4 font-semibold text-[#0f2942] whitespace-nowrap">{row.country}</td>
                        <td className="py-2.5 px-4 font-semibold text-blue-800">{row.operator}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-teal-800">{fmtNum(row.incomingMinutes)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">{row.incomingSharePct.toFixed(1)}%</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#0f2942]">{fmtNum(row.outgoingMinutes)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">{row.outgoingSharePct.toFixed(1)}%</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#0f2942]">{fmtNum(row.totalTrafficMinutes)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-blue-700">{row.trafficSharePct.toFixed(2)}%</td>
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

export default TrafficAnalyticsView;
