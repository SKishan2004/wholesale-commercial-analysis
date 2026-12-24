import React, { useState, useEffect } from 'react';
import { Globe, ArrowRight, MapPin, Lock, Info } from 'lucide-react';
import { MnoOperator, MnoCountry } from './OperatorsView';

export interface MnoRoute {
  id: string;
  sourceCountry: string;
  sourceRegion: string;
  sourceOperators: MnoOperator[];
  destinationCountry: string;
  destinationRegion: string;
  destinationOperators: MnoOperator[];
  outboundRoamingTrend: string;
  roamingComments: string;
}

interface CarriersViewProps {
  onSelectRouteSimulation: (context: {
    country: string;
    operator: string;
    destinationCountry?: string;
    carrier?: string;
    sourceOperatorData?: MnoOperator;
    destOperatorData?: MnoOperator;
  }) => void;
}

export const CarriersView: React.FC<CarriersViewProps> = ({ onSelectRouteSimulation }) => {
  const [countries, setCountries] = useState<MnoCountry[]>([]);
  const FIXED_SOURCE_COUNTRY = 'Saudi Arabia';
  const [selectedDestCountry, setSelectedDestCountry] = useState<string>('Malaysia');
  const [activeCustomRoute, setActiveCustomRoute] = useState<MnoRoute | null>(null);

  const [selectedDestOpIndex, setSelectedDestOpIndex] = useState<number>(0);

  const [loading, setLoading] = useState<boolean>(true);
  const [connecting, setConnecting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Load initial MNO countries sorted alphabetically
  useEffect(() => {
    const fetchCountries = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/mno/countries');
        const data = await res.json();

        if (data.countries) {
          const sorted = [...data.countries].sort((a: MnoCountry, b: MnoCountry) =>
            a.country.localeCompare(b.country)
          );
          setCountries(sorted);
        }

        // Fetch initial route pair (Fixed Source: Saudi Arabia / Mobily -> Malaysia)
        fetchPairRoute(FIXED_SOURCE_COUNTRY, 'Malaysia');
      } catch (err: any) {
        console.error('Error loading country data:', err);
        setErrorMsg('Failed to load country carrier data from server.');
      } finally {
        setLoading(false);
      }
    };

    fetchCountries();
  }, []);

  // Fetch route pair on destination selection change (source always fixed to Saudi Arabia / Mobily)
  const fetchPairRoute = async (source: string, dest: string) => {
    setConnecting(true);
    try {
      const res = await fetch(`/api/mno/route-pair?source=${encodeURIComponent(source)}&destination=${encodeURIComponent(dest)}`);
      const data = await res.json();
      if (data.route) {
        setActiveCustomRoute(data.route);
        setSelectedDestOpIndex(0);
      }
    } catch (err) {
      console.error('Failed to fetch route pair:', err);
    } finally {
      setConnecting(false);
    }
  };

  const handleDestChange = (dest: string) => {
    setSelectedDestCountry(dest);
    fetchPairRoute(FIXED_SOURCE_COUNTRY, dest);
  };

  const mobilySourceOp: MnoOperator =
    activeCustomRoute?.sourceOperators.find(op => op.operatorName.toLowerCase().includes('mobily')) || {
      operatorName: 'Mobily'
    };
  const selectedDestOp = activeCustomRoute?.destinationOperators[selectedDestOpIndex] || activeCustomRoute?.destinationOperators[0];

  if (loading) {
    return (
      <div className="card-panel rounded-2xl p-12 text-center bg-white border border-slate-200 shadow-sm my-6">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3"></div>
        <p className="text-sm font-semibold text-slate-600">Loading Carrier Matrix...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl p-6 shadow-[0_1px_2px_rgba(15,41,66,0.04)] border border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold border border-blue-200 mb-2">
              <Globe className="w-3.5 h-3.5" /> Carrier Roaming Corridor Analysis
            </div>
            <h2 className="text-lg font-bold tracking-tight text-[#0f2942] flex items-center gap-2">
              Carrier &amp; Route Connectivity Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Fixed source operator: Mobily (Saudi Arabia). Select a destination country and operator to inspect market context and launch a simulation.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-slate-50 px-4 py-2 rounded-xl border border-slate-200 text-center">
              <span className="block text-lg font-bold text-[#0f2942] tabular-nums">{countries.length}</span>
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Countries</span>
            </div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <span>
          <strong>Reference Data Notice:</strong> Operator market metadata below (subscribers, market share, 5G penetration) is loaded from the static workbook <code>Global_Telecom_MNO_Verified.xlsx</code>. It does not represent live traffic minutes, wholesale rates, or billing feeds.
        </span>
      </div>

      {/* CROSS-COUNTRY ROUTE SELECTOR BAR */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600" />
              Route Corridor Selector
            </h3>
            <p className="text-xs text-slate-500">
              Mobily (Saudi Arabia) is locked as the fixed source operator. Choose any destination market below.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Fixed Source Operator Indicator */}
            <div className="flex items-center gap-2 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2">
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-xs font-bold text-slate-600">Source:</span>
              <span className="text-xs font-extrabold text-blue-900">Mobily (Saudi Arabia)</span>
            </div>

            <ArrowRight className="w-4 h-4 text-slate-400 hidden sm:block" />

            {/* Destination Country Selector (Alphabetical) */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600">Destination:</span>
              <select
                value={selectedDestCountry}
                onChange={(e) => handleDestChange(e.target.value)}
                className="py-2 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
              >
                {countries.map(c => (
                  <option key={c.country} value={c.country}>{c.country}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* SIDE-BY-SIDE OPERATOR PANELS */}
        {connecting ? (
          <div className="p-8 text-center text-slate-500 text-xs font-semibold">
            <div className="inline-block animate-spin rounded-full h-5 w-5 border-2 border-blue-600 border-t-transparent mb-2"></div>
            <p>Loading operators for Mobily (Saudi Arabia) ➔ {selectedDestCountry}...</p>
          </div>
        ) : activeCustomRoute ? (
          <div className="space-y-6">
            
            {/* SIDE-BY-SIDE PANELS (FIXED MOBILY SOURCE vs DESTINATION OPERATORS) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              
              {/* LEFT PANEL: FIXED SOURCE OPERATOR (MOBILY, SAUDI ARABIA) */}
              <div className="bg-slate-50/60 border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-blue-600" />
                    <h4 className="text-sm font-bold text-slate-900">
                      Mobily — Saudi Arabia
                    </h4>
                  </div>
                  <span className="text-[10px] font-bold bg-blue-600 text-white px-2.5 py-0.5 rounded-md inline-flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5" /> Fixed Source
                  </span>
                </div>

                <div className="p-4 rounded-xl border bg-white border-blue-500 ring-2 ring-blue-500/20 shadow-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <h5 className="text-xs font-bold text-slate-900">{mobilySourceOp.operatorName}</h5>
                      <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
                        Fixed Source Operator
                      </span>
                    </div>
                    {mobilySourceOp.marketShare && (
                      <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md">
                        {mobilySourceOp.marketShare} Share
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                    <div>
                      <span className="text-[10px] text-slate-400 block font-medium">Subscribers</span>
                      <span className="font-bold text-slate-800">{mobilySourceOp.subBase ? `${mobilySourceOp.subBase} mln` : 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-medium">5G Penetration</span>
                      <span className="font-bold text-indigo-600">{mobilySourceOp.fiveGPenetration || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-medium">Sub Growth</span>
                      <span className="font-bold text-emerald-600">{mobilySourceOp.subscriberGrowth || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT PANEL: DESTINATION OPERATORS */}
              <div className="bg-slate-50/60 border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-indigo-600" />
                    <h4 className="text-sm font-bold text-slate-900">
                      {activeCustomRoute.destinationCountry} Operators ({activeCustomRoute.destinationOperators.length})
                    </h4>
                  </div>
                  <span className="text-[10px] font-bold bg-indigo-600 text-white px-2.5 py-0.5 rounded-md">
                    Destination
                  </span>
                </div>

                <div className="space-y-3">
                  {activeCustomRoute.destinationOperators.length === 0 ? (
                    <p className="text-xs text-slate-500 italic p-4 text-center">
                      No operators recorded for {activeCustomRoute.destinationCountry}.
                    </p>
                  ) : (
                    activeCustomRoute.destinationOperators.map((destOp, idx) => {
                      const isSelectedDest = selectedDestOpIndex === idx;
                      return (
                        <div
                          key={idx}
                          onClick={() => setSelectedDestOpIndex(idx)}
                          className={`p-4 rounded-xl border transition-all cursor-pointer space-y-2 ${
                            isSelectedDest
                              ? 'bg-white border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <h5 className="text-xs font-bold text-slate-900">{destOp.operatorName}</h5>
                              {isSelectedDest && (
                                <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                                  Selected Destination
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-md">
                              {destOp.marketShare} Share
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                            <div>
                              <span className="text-[10px] text-slate-400 block font-medium">Subscribers</span>
                              <span className="font-bold text-slate-800">{destOp.subBase ? `${destOp.subBase} mln` : 'N/A'}</span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block font-medium">5G Penetration</span>
                              <span className="font-bold text-indigo-600">{destOp.fiveGPenetration || 'N/A'}</span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block font-medium">Pre/Postpaid</span>
                              <span className="font-bold text-slate-800">{destOp.prepPost || 'N/A'}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

            </div>

            {/* DEDICATED SELECTED PAIR SUMMARY & GO TO SIMULATION ACTION BAR */}
            {selectedDestOp && (
              <div className="bg-blue-50/70 rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] flex flex-wrap items-center justify-between gap-4 border border-blue-200">
                <div>
                  <span className="text-[10px] font-bold text-blue-700 uppercase tracking-wider block">
                    Selected Route Corridor Pair
                  </span>
                  <h4 className="text-sm font-bold text-[#0f2942] flex flex-wrap items-center gap-2 mt-1">
                    <span className="bg-[#0f2942] text-white px-2.5 py-1 rounded-lg text-xs font-bold">
                      Mobily (Saudi Arabia)
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400" />
                    <span className="bg-white text-[#0f2942] border border-blue-200 px-2.5 py-1 rounded-lg text-xs font-bold">
                      {selectedDestOp.operatorName} ({activeCustomRoute.destinationCountry})
                    </span>
                  </h4>
                </div>

                <button
                  onClick={() =>
                    onSelectRouteSimulation({
                      country: FIXED_SOURCE_COUNTRY,
                      operator: 'Mobily',
                      destinationCountry: activeCustomRoute.destinationCountry,
                      carrier: selectedDestOp.operatorName,
                      sourceOperatorData: mobilySourceOp,
                      destOperatorData: selectedDestOp
                    })
                  }
                  className="py-2.5 px-5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center gap-2 cursor-pointer"
                >
                  <span>Go to Simulation</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
