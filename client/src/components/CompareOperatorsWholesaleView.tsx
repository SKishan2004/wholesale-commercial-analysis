import React, { useState, useEffect } from 'react';
import {
  Scale,
  Award,
  Building2,
  Eye,
  Sparkles,
  Trash2,
  CheckCircle2,
  TrendingUp,
  DollarSign
} from 'lucide-react';
import { SimulationModel } from './CarrierSimulationWorkspace';

interface CompareOperatorsWholesaleViewProps {
  onViewSimulation?: (sim: SimulationModel) => void;
  activeTab?: string;
}

export const CompareOperatorsWholesaleView: React.FC<CompareOperatorsWholesaleViewProps> = ({
  onViewSimulation,
  activeTab
}) => {
  const [simulations, setSimulations] = useState<SimulationModel[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Operator 1 and Operator 2 selection state for side-by-side comparison
  const [selectedOp1Id, setSelectedOp1Id] = useState<string>('');
  const [selectedOp2Id, setSelectedOp2Id] = useState<string>('');

  const fetchSimulations = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/simulations');
      const data = await res.json();
      if (data.simulations) {
        setSimulations(data.simulations);
      }
    } catch (err) {
      console.error('Failed to fetch simulations for comparison:', err);
      setErrorMsg('Failed to load saved simulations.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSimulation = async (id?: string) => {
    if (!id) return;
    if (!window.confirm('Are you sure you want to permanently delete this saved simulation?')) return;
    try {
      const res = await fetch(`/api/simulations/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setSimulations(prev => prev.filter(s => s.id !== id));
      }
    } catch (err) {
      console.error('Failed to delete simulation:', err);
    }
  };

  useEffect(() => {
    fetchSimulations();
    const handleFocus = () => fetchSimulations();
    const handleSaved = () => fetchSimulations();

    window.addEventListener('focus', handleFocus);
    window.addEventListener('simulationSaved', handleSaved);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('simulationSaved', handleSaved);
    };
  }, [activeTab]);

  const getSimOperatorName = (sim: SimulationModel) => {
    return (sim as any).destinationOperator || (sim as any).operator || sim.name;
  };

  const getSimCountryName = (sim: SimulationModel) => {
    return (sim as any).destinationCountry || (sim as any).country || 'Unknown Market';
  };

  // Filter ALL saved/approved simulations for table display
  const savedSimulations = simulations.filter(
    (s) => (s as any).isSaved !== false
  );

  // Deduplicate by operator corridor (destinationCountry + destinationOperator) so only 1 row per operator is displayed
  const uniqueSimulationsMap = new Map<string, SimulationModel>();
  for (const sim of savedSimulations) {
    const country = getSimCountryName(sim);
    const operator = getSimOperatorName(sim);
    const key = `${country.trim().toLowerCase()}::${operator.trim().toLowerCase()}`;
    if (!uniqueSimulationsMap.has(key)) {
      uniqueSimulationsMap.set(key, sim);
    }
  }

  // Sort simulations by Profit Margin DESCENDING
  const sortedSimulations = Array.from(uniqueSimulationsMap.values()).sort((a, b) => {
    const marginA = a.totals?.profitMarginPct ?? 0;
    const marginB = b.totals?.profitMarginPct ?? 0;
    return marginB - marginA;
  });

  // Auto-assign default selection for Operator 1 and Operator 2 if available
  useEffect(() => {
    if (sortedSimulations.length > 0 && !selectedOp1Id) {
      setSelectedOp1Id(sortedSimulations[0].id || '');
    }
    if (sortedSimulations.length > 1 && !selectedOp2Id) {
      setSelectedOp2Id(sortedSimulations[1].id || '');
    } else if (sortedSimulations.length > 0 && !selectedOp2Id) {
      setSelectedOp2Id(sortedSimulations[0].id || '');
    }
  }, [sortedSimulations]);

  const op1 = sortedSimulations.find(s => s.id === selectedOp1Id) || sortedSimulations[0];
  const op2 = sortedSimulations.find(s => s.id === selectedOp2Id && s.id !== selectedOp1Id) || sortedSimulations.find(s => s.id !== op1?.id) || sortedSimulations[1];

  // Preferred Operator determination (higher profit margin, with commercial reason)
  let preferredOp: SimulationModel | null = null;
  let secondaryOp: SimulationModel | null = null;
  if (op1 && op2 && op1.id !== op2.id) {
    const margin1 = op1.totals?.profitMarginPct ?? 0;
    const margin2 = op2.totals?.profitMarginPct ?? 0;
    if (margin1 >= margin2) {
      preferredOp = op1;
      secondaryOp = op2;
    } else {
      preferredOp = op2;
      secondaryOp = op1;
    }
  } else if (op1) {
    preferredOp = op1;
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl p-12 text-center border border-slate-200 shadow-sm my-6">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3"></div>
        <p className="text-sm font-semibold text-slate-600">Loading Compare Operators Wholesale...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* SAVED SIMULATION LIST (SORTED BY PROFIT MARGIN DESC) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-blue-600" />
              Saved Operator Simulations
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatically sorted by Profit Margin (Descending).
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
            {sortedSimulations.length} Saved Simulation{sortedSimulations.length !== 1 ? 's' : ''}
          </span>
        </div>

        {sortedSimulations.length === 0 ? (
          <div className="p-8 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs font-semibold text-slate-500">
            No saved operator simulations found. Select an operator in the Operators tab, configure the simulation, and click "Save Simulation" to view it here.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 font-extrabold uppercase border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Rank</th>
                  <th className="p-3.5">Destination Country</th>
                  <th className="p-3.5">Destination Operator</th>
                  <th className="p-3.5 text-right">Total Revenue</th>
                  <th className="p-3.5 text-right">Subscriber Revenue</th>
                  <th className="p-3.5 text-right">Wholesale Cost</th>
                  <th className="p-3.5 text-right">Net Profit</th>
                  <th className="p-3.5 text-right text-emerald-700">Profit Margin</th>
                  <th className="p-3.5 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-semibold">
                {sortedSimulations.map((sim, idx) => {
                  const country = getSimCountryName(sim);
                  const operator = getSimOperatorName(sim);
                  const isTopRank = idx === 0;

                  return (
                    <tr
                      key={sim.id || idx}
                      className={`hover:bg-slate-50 transition-colors ${
                        isTopRank ? 'bg-emerald-50/20 font-bold' : ''
                      }`}
                    >
                      <td className="p-3.5 text-slate-500">
                        {isTopRank ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-black">
                            <Award className="w-3.5 h-3.5" /> #1
                          </span>
                        ) : (
                          `#${idx + 1}`
                        )}
                      </td>
                      <td className="p-3.5 font-extrabold text-slate-900">{country}</td>
                      <td className="p-3.5 font-extrabold text-blue-900">{operator}</td>
                      <td className="p-3.5 text-right text-slate-800">
                        ${sim.totals?.totalRevenue?.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3.5 text-right text-slate-700">
                        ${sim.totals?.totalSubscriberRevenue?.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3.5 text-right text-rose-700">
                        ${sim.totals?.totalWholesaleCost?.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3.5 text-right font-extrabold text-slate-900">
                        ${sim.totals?.netProfit?.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-3.5 text-right font-black text-emerald-700 text-sm">
                        {sim.totals?.profitMarginPct?.toFixed(2)}%
                      </td>
                      <td className="p-3.5 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => onViewSimulation && onViewSimulation(sim)}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all cursor-pointer shadow-2xs flex items-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View Simulation
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSimulation(sim.id)}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg transition-all cursor-pointer shadow-2xs"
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
        )}
      </div>
    </div>
  );
};

export default CompareOperatorsWholesaleView;

