import React, { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import { Columns, ArrowRight } from 'lucide-react';
import { SimulationModel } from './CarrierSimulationWorkspace';
import { AiRecommendationBanner } from './AiRecommendationBanner';
import { COLORS, CHART_LEGEND_BASE, CHART_TOOLTIP_BASE, fmtCompact } from '../design-system/tokens';
import { StatusPill } from '../design-system/ui';

interface SimulationComparisonMatrixProps {
  simulations: SimulationModel[];
  onSelectSimulationToCopy?: (simId: string, simName: string) => void;
}

export const SimulationComparisonMatrix: React.FC<SimulationComparisonMatrixProps> = ({
  simulations,
  onSelectSimulationToCopy
}) => {
  if (!simulations || simulations.length === 0) return null;

  // Extract all unique carrier names across all simulations
  const allCarrierNames = Array.from(
    new Set(
      simulations.flatMap(sim =>
        (sim.carrierResults || []).map(c => c.carrierName)
      )
    )
  );

  const baseline = simulations[0];

  const getAvgRate = (sim: SimulationModel, field: 'incomingRevenueRate' | 'outgoingCostRate') => {
    const crs = sim.carrierResults || [];
    if (crs.length === 0) return 0;
    const key = field === 'incomingRevenueRate' ? 'calculatedIncomingTraffic' : 'calculatedOutgoingTraffic';
    const totalMins = crs.reduce((s, c) => s + (c[key] || 0), 0);
    if (totalMins <= 0) return crs.reduce((s, c) => s + (c[field] || 0), 0) / crs.length;
    return crs.reduce((s, c) => s + (c[field] || 0) * (c[key] || 0), 0) / totalMins;
  };

  const fmtDelta = (val: number, suffix = '') => {
    if (Math.abs(val) < 0.005) return '0.00' + suffix;
    const sign = val > 0 ? '+' : '−';
    return `${sign}${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${suffix}`;
  };

  const comparisonChartOption = useMemo(() => ({
    tooltip: {
      ...CHART_TOOLTIP_BASE,
      trigger: 'axis',
      axisPointer: { type: 'shadow' }
    },
    legend: { ...CHART_LEGEND_BASE },
    grid: { left: 10, right: 16, top: 34, bottom: 10, containLabel: true },
    xAxis: {
      type: 'category',
      data: simulations.map(s => s.name),
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      axisLabel: { color: COLORS.navy, fontSize: 11, fontWeight: 600 }
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) },
      splitLine: { lineStyle: { color: COLORS.gridLine } }
    },
    series: [
      {
        name: 'Total Revenue',
        type: 'bar',
        barMaxWidth: 28,
        itemStyle: { color: COLORS.blue, borderRadius: [4, 4, 0, 0] },
        data: simulations.map(s => s.totals.totalRevenue)
      },
      {
        name: 'Wholesale Cost',
        type: 'bar',
        barMaxWidth: 28,
        itemStyle: { color: COLORS.red, borderRadius: [4, 4, 0, 0] },
        data: simulations.map(s => s.totals.totalWholesaleCost)
      },
      {
        name: 'Net Profit',
        type: 'bar',
        barMaxWidth: 28,
        itemStyle: {
          borderRadius: [4, 4, 0, 0],
          color: (p: any) => (Number(p.value) >= 0 ? COLORS.green : COLORS.red)
        },
        data: simulations.map(s => s.totals.netProfit)
      }
    ]
  }), [simulations]);

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
            <Columns className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Commercial Simulation Comparison Matrix</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Side-by-side comparison of calculated financial performance across independent simulations
            </p>
          </div>
        </div>

        <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full border border-slate-200">
          Comparing {simulations.length} Scenarios
        </span>
      </div>

      {/* AI Recommendation Feature Banner */}
      <AiRecommendationBanner
        simulations={simulations}
        onUseSuggestedSimulation={(simId, simName) => {
          if (onSelectSimulationToCopy) {
            onSelectSimulationToCopy(simId, simName);
          }
        }}
      />

      {/* Side-by-Side Scenario Comparison Chart */}
      <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-bold text-[#0f2942]">Scenario Financial Comparison</h4>
          <span className="text-[10px] font-semibold text-slate-500">
            Baseline variance calculated against {baseline.name}
          </span>
        </div>
        <ReactECharts option={comparisonChartOption} style={{ height: 240 }} />
      </div>

      {/* Side-by-Side Summary Performance Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs border-collapse tabular-nums">
          <thead>
            <tr className="bg-slate-50 text-[#0f2942] border-b border-slate-200 font-bold uppercase tracking-wider text-[11px]">
              <th className="py-3 px-4 w-1/4">Commercial Metric</th>
              {simulations.map((sim, idx) => (
                <th key={sim.id || idx} className="py-3 px-4 text-right">
                  <div className="font-extrabold text-[#0f2942]">{sim.name}</div>
                  <div className="text-[10px] text-slate-500 font-normal uppercase tracking-normal flex items-center justify-end gap-1 mt-0.5">
                    <span>{sim.carrierResults?.length || 0} Carriers</span>
                    {idx === 0 && <StatusPill label="Baseline" tone="navy" />}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
            {/* Total Revenue */}
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-3 px-4 text-slate-600">Total Revenue (Δ vs Baseline)</td>
              {simulations.map((sim, idx) => {
                const diff = sim.totals.totalRevenue - baseline.totals.totalRevenue;
                return (
                  <td key={sim.id || idx} className="py-3 px-4 text-right">
                    <span className="font-bold text-blue-700">
                      ${sim.totals.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    {idx > 0 && (
                      <span className={`block text-[10px] font-semibold ${diff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {fmtDelta(diff)}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Total Wholesale Cost */}
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-3 px-4 text-slate-600">Total Wholesale Cost (Δ vs Baseline)</td>
              {simulations.map((sim, idx) => {
                const diff = sim.totals.totalWholesaleCost - baseline.totals.totalWholesaleCost;
                return (
                  <td key={sim.id || idx} className="py-3 px-4 text-right">
                    <span className="font-bold text-rose-600">
                      ${sim.totals.totalWholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    {idx > 0 && (
                      <span className={`block text-[10px] font-semibold ${diff <= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {fmtDelta(diff)}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Net Commercial Profit */}
            <tr className="bg-slate-50/80 hover:bg-slate-100 transition-colors">
              <td className="py-3.5 px-4 font-extrabold text-slate-900">Net Profit / Loss (Δ vs Baseline)</td>
              {simulations.map((sim, idx) => {
                const diff = sim.totals.netProfit - baseline.totals.netProfit;
                return (
                  <td key={sim.id || idx} className="py-3.5 px-4 text-right">
                    <span className={`text-sm font-black ${sim.totals.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      ${sim.totals.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    {idx > 0 && (
                      <span className={`block text-[10px] font-bold ${diff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {fmtDelta(diff)}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Profit Margin % */}
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-3 px-4 text-slate-600">Profit Margin % (Δ pts)</td>
              {simulations.map((sim, idx) => {
                const diff = sim.totals.profitMarginPct - baseline.totals.profitMarginPct;
                return (
                  <td key={sim.id || idx} className="py-3 px-4 text-right font-bold">
                    <span className={`inline-block px-2 py-0.5 rounded ${sim.totals.profitMarginPct >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                      {sim.totals.profitMarginPct.toFixed(2)}%
                    </span>
                    {idx > 0 && (
                      <span className={`block text-[10px] font-semibold mt-0.5 ${diff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {fmtDelta(diff, ' pts')}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Weighted Commercial Rates */}
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-2.5 px-4 text-slate-600">Outgoing Rev Rate / Min</td>
              {simulations.map((sim, idx) => (
                <td key={sim.id || idx} className="py-2.5 px-4 text-right font-mono text-[#0f2942]">
                  {sim.outgoingRevenueRate.toFixed(4)}
                </td>
              ))}
            </tr>
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-2.5 px-4 text-slate-600">Avg Incoming Rev Rate / Min</td>
              {simulations.map((sim, idx) => (
                <td key={sim.id || idx} className="py-2.5 px-4 text-right font-mono text-teal-700">
                  {getAvgRate(sim, 'incomingRevenueRate').toFixed(4)}
                </td>
              ))}
            </tr>
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-2.5 px-4 text-slate-600">Avg Outgoing Cost Rate / Min</td>
              {simulations.map((sim, idx) => (
                <td key={sim.id || idx} className="py-2.5 px-4 text-right font-mono text-rose-700">
                  {getAvgRate(sim, 'outgoingCostRate').toFixed(4)}
                </td>
              ))}
            </tr>

            {/* Outgoing Traffic */}
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-3 px-4 text-slate-600">Total Outgoing Traffic</td>
              {simulations.map((sim, idx) => (
                <td key={sim.id || idx} className="py-3 px-4 text-right font-mono text-blue-700">
                  {sim.totals.totalOutgoingTraffic.toLocaleString('en-US')} mins
                </td>
              ))}
            </tr>

            {/* Incoming Traffic */}
            <tr className="hover:bg-slate-50 transition-colors">
              <td className="py-3 px-4 text-slate-600">Total Incoming Traffic</td>
              {simulations.map((sim, idx) => (
                <td key={sim.id || idx} className="py-3 px-4 text-right font-mono text-teal-700">
                  {sim.totals.totalIncomingTraffic.toLocaleString('en-US')} mins
                </td>
              ))}
            </tr>

            {/* Quick Action Button Row */}
            {onSelectSimulationToCopy && (
              <tr className="bg-slate-50 border-t border-slate-200">
                <td className="py-3 px-4 font-bold text-slate-700">Consolidate to Final Scenario</td>
                {simulations.map((sim, idx) => (
                  <td key={sim.id || idx} className="py-3 px-4 text-right">
                    <button
                      onClick={() => onSelectSimulationToCopy(sim.id!, sim.name)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition-all cursor-pointer"
                    >
                      Use {sim.name} <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Carrier-Level Comparative Matrix Breakdown */}
      {allCarrierNames.length > 0 && (
        <div className="pt-4 border-t border-slate-100">
          <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
            Carrier-Level Comparative Breakdown
          </h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                  <th className="py-2.5 px-4">Carrier / Metric</th>
                  {simulations.map((sim, idx) => (
                    <th key={sim.id || idx} className="py-2.5 px-4 text-right">
                      {sim.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {allCarrierNames.map(carrierName => {
                  return (
                    <React.Fragment key={carrierName}>
                      <tr className="bg-slate-50/60 font-extrabold text-slate-900 border-t border-slate-200">
                        <td colSpan={simulations.length + 1} className="py-2 px-4 text-blue-700">
                          {carrierName}
                        </td>
                      </tr>
                      {/* Carrier Outgoing Traffic */}
                      <tr>
                        <td className="py-2 px-4 text-slate-500 pl-8">Outgoing Share & Traffic</td>
                        {simulations.map((sim, idx) => {
                          const cr = sim.carrierResults.find(c => c.carrierName === carrierName);
                          return (
                            <td key={sim.id || idx} className="py-2 px-4 text-right font-mono">
                              {cr ? `${cr.outgoingSharePct}% (${cr.calculatedOutgoingTraffic.toLocaleString('en-US')} mins)` : 'N/A'}
                            </td>
                          );
                        })}
                      </tr>
                      {/* Carrier Net Profit */}
                      <tr>
                        <td className="py-2 px-4 text-slate-500 pl-8">Net Profit ($)</td>
                        {simulations.map((sim, idx) => {
                          const cr = sim.carrierResults.find(c => c.carrierName === carrierName);
                          return (
                            <td key={sim.id || idx} className="py-2 px-4 text-right font-bold">
                              {cr ? (
                                <span className={cr.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                  ${cr.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                </span>
                              ) : 'N/A'}
                            </td>
                          );
                        })}
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default SimulationComparisonMatrix;
