import React, { useState } from 'react';
import { SimulationContext } from './components/CarrierSimulationWorkspace';
import { OperatorsView } from './components/OperatorsView';
import { CompareOperatorsWholesaleView } from './components/CompareOperatorsWholesaleView';
import { CarriersView } from './components/CarriersView';
import { Building2, Scale, Globe } from 'lucide-react';

export function App() {
  const [activeTab, setActiveTab] = useState<'operators' | 'compare' | 'carriers'>(() => {
    const saved = localStorage.getItem('wholesale_active_tab');
    return (saved as any) || 'operators';
  });

  const [simulationContext, setSimulationContext] = useState<SimulationContext | null>(() => {
    try {
      const savedCtx = localStorage.getItem('wholesale_simulation_context');
      return savedCtx ? JSON.parse(savedCtx) : null;
    } catch {
      return null;
    }
  });

  const updateTab = (tab: 'operators' | 'compare' | 'carriers') => {
    setActiveTab(tab);
    localStorage.setItem('wholesale_active_tab', tab);
  };

  const handleSelectOperator = (country: string, operatorName: string) => {
    const ctx: SimulationContext = {
      sourceOperatorData: { operatorName: 'Mobily' },
      sourceOperator: 'Mobily',
      country,
      operator: operatorName,
      destinationCountry: country,
      destinationOperator: operatorName
    };
    setSimulationContext(ctx);
    localStorage.setItem('wholesale_selected_country', country);
    localStorage.setItem('wholesale_simulation_context', JSON.stringify(ctx));
    updateTab('operators');
  };

  const handleClearContext = () => {
    setSimulationContext(null);
    localStorage.removeItem('wholesale_simulation_context');
  };

  const handleViewSimulationFromCompare = (sim: any) => {
    const country = sim.destinationCountry || (sim as any).country || 'Market';
    const operator = sim.destinationOperator || (sim as any).operator || sim.name;
    const ctx: SimulationContext = {
      simId: sim.id,
      sourceOperatorData: { operatorName: 'Mobily' },
      sourceOperator: 'Mobily',
      country,
      operator,
      destinationCountry: country,
      destinationOperator: operator
    } as any;
    setSimulationContext(ctx);
    localStorage.setItem('wholesale_selected_country', country);
    localStorage.setItem('wholesale_simulation_context', JSON.stringify(ctx));
    updateTab('operators');
  };

  const handleSelectRouteSimulation = (context: {
    country: string;
    operator: string;
    destinationCountry?: string;
    carrier?: string;
  }) => {
    const country = context.destinationCountry || context.country || 'Market';
    const operator = context.carrier || context.operator || 'Operator';
    const ctx: SimulationContext = {
      ...context,
      sourceOperator: 'Mobily',
      destinationCountry: country,
      destinationOperator: operator
    };
    setSimulationContext(ctx);
    localStorage.setItem('wholesale_selected_country', country);
    localStorage.setItem('wholesale_simulation_context', JSON.stringify(ctx));
    updateTab('operators');
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col overflow-x-hidden">
      {/* Header Bar */}
      <header className="w-full bg-slate-900 border-b border-slate-800 text-white shadow-md sticky top-0 z-40">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-3 flex flex-wrap items-center justify-between gap-4">

          {/* Logo & Application Title */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center font-black text-white text-base shadow-sm">
              W
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white flex items-center gap-2">
                Wholesale Commercial Analysis
              </h1>
              <p className="text-[11px] text-slate-400">
                Mobily Wholesale Commercial Analysis & Operator Corridor Dashboard
              </p>
            </div>
          </div>

          {/* Top Navigation Tabs: OPERATORS | CARRIERS */}
          <nav className="flex items-center gap-1.5 bg-slate-800/90 p-1.5 rounded-xl border border-slate-700/80 shadow-inner">
            <button
              onClick={() => updateTab('operators')}
              className={`px-4 py-2 rounded-lg font-extrabold text-xs flex items-center gap-2 transition-all cursor-pointer ${activeTab === 'operators'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
                }`}
            >
              <Building2 className="w-4 h-4" />
              Operators
            </button>

            <button
              onClick={() => updateTab('carriers')}
              className={`px-4 py-2 rounded-lg font-extrabold text-xs flex items-center gap-2 transition-all cursor-pointer ${activeTab === 'carriers'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
                }`}
            >
              <Globe className="w-4 h-4" />
              Carriers
            </button>
          </nav>
        </div>
      </header>

      {/* Main Page Container */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        <div className={activeTab === 'operators' ? 'block' : 'hidden'}>
          <OperatorsView
            selectedContext={simulationContext}
            onSelectOperator={handleSelectOperator}
            onClearContext={() => setSimulationContext(null)}
          />
        </div>

        <div className={activeTab === 'compare' ? 'block' : 'hidden'}>
          <CompareOperatorsWholesaleView
            onViewSimulation={handleViewSimulationFromCompare}
            activeTab={activeTab}
          />
        </div>

        <div className={activeTab === 'carriers' ? 'block' : 'hidden'}>
          <CarriersView onSelectRouteSimulation={handleSelectRouteSimulation} />
        </div>
      </main>
    </div>
  );
}

export default App;
