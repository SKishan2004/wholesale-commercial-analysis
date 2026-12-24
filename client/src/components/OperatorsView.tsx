import React, { useState, useEffect, useRef } from 'react';
import { Building2, Search, ArrowRight, ChevronDown, Check, Globe, Sparkles, Layers, Award, AlertTriangle, FlaskConical } from 'lucide-react';
import { CarrierSimulationWorkspace, SimulationContext, SimulationModel } from './CarrierSimulationWorkspace';
import { generateCountrySampleBaseline, CountrySampleBaseline } from '../utils/sampleDataGenerator';
import { safeParseJson } from '../utils/apiUtils';
import { getCountryFlag } from '../utils/countryFlags';

export interface MnoOperator {
  operatorName: string;
  subBase?: string;
  marketShare?: string;
  subscriberGrowth?: string;
  prepPost?: string;
  arpuGrowth?: string;
  fiveGPenetration?: string;
  revenueGrowth?: string;
  profitability?: string;
  capex?: string;
}

export interface MnoCountry {
  country: string;
  region?: string;
  subRegion?: string;
  operators: MnoOperator[];
}

interface OperatorsViewProps {
  selectedContext: SimulationContext | null;
  onSelectOperator: (country: string, operatorName: string) => void;
  onClearContext: () => void;
  onOpenOptimisationStudio?: (country?: string) => void;
}

export interface OperatorRowCalculated {
  operatorName: string;
  provenance: 'SAVED_SIMULATION' | 'SAMPLE_PREVIEW' | 'MISSING';
  isSaved: boolean;
  outgoingMins: number | null;
  incomingMins: number | null;
  outgoingShare: number | null;
  incomingShare: number | null;
  incomingRevenueRate: number | null;
  outgoingCostRate: number | null;
  outgoingRevenueRate: number | null;
  allocatedOutMins: number | null;
  allocatedIncMins: number | null;
  incomingRevenue: number | null;
  subscriberRevenue: number | null;
  totalRevenue: number | null;
  totalWholesaleCost: number | null;
  netProfit: number | null;
  profitMarginPct: number | null;
}

export const OperatorsView: React.FC<OperatorsViewProps> = ({
  selectedContext,
  onSelectOperator,
  onClearContext,
  onOpenOptimisationStudio
}) => {
  const [countries, setCountries] = useState<MnoCountry[]>([]);
  const [selectedCountry, setSelectedCountry] = useState<MnoCountry | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [savedSimulations, setSavedSimulations] = useState<SimulationModel[]>([]);
  const [showSamplePreview, setShowSamplePreview] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fetch saved simulations from backend repository
  const fetchSavedSimulations = async () => {
    try {
      const res = await fetch('/api/simulations');
      if (res.ok) {
        const data = await safeParseJson(res, { simulations: [] });
        if (data.simulations) {
          setSavedSimulations(data.simulations);
        }
      }
    } catch (err) {
      console.error('Failed to fetch saved simulations for OperatorsView:', err);
    }
  };

  // Restore stored country or default on mount & subscribe to save events
  useEffect(() => {
    const fetchMnoCountries = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/mno/countries');
        if (!res.ok) throw new Error('Failed to fetch MNO data');
        const data = await res.json();
        if (data.countries && data.countries.length > 0) {
          const upperCountries = data.countries.map((c: MnoCountry) => ({
            ...c,
            country: c.country.toUpperCase()
          }));
          const sorted = [...upperCountries].sort((a: MnoCountry, b: MnoCountry) =>
            a.country.localeCompare(b.country)
          );
          setCountries(sorted);

          // Restore previously selected country from localStorage or default to MALAYSIA
          const savedCountry = localStorage.getItem('wholesale_selected_country');
          const found = savedCountry
            ? sorted.find(c => c.country.toLowerCase() === savedCountry.toLowerCase())
            : sorted.find(c => c.country.toLowerCase() === 'malaysia') || sorted[0];

          if (found) {
            setSelectedCountry(found);
          }
        }
      } catch (err: any) {
        console.error('Error loading MNO dataset:', err);
        setErrorMsg('Failed to load MNO operator data from source.');
      } finally {
        setLoading(false);
      }
    };

    fetchMnoCountries();
    fetchSavedSimulations();

    const handleSavedEvent = () => fetchSavedSimulations();
    const handleFocus = () => fetchSavedSimulations();

    window.addEventListener('simulationSaved', handleSavedEvent);
    window.addEventListener('dataImported', handleSavedEvent);
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('simulationSaved', handleSavedEvent);
      window.removeEventListener('dataImported', handleSavedEvent);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleCountrySelect = (c: MnoCountry) => {
    setSelectedCountry(c);
    localStorage.setItem('wholesale_selected_country', c.country);
    setDropdownOpen(false);
    fetchSavedSimulations();
  };

  const filteredCountries = countries.filter((c) =>
    c.country.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Match ONLY explicitly saved simulations for selected country
  const countrySims = selectedCountry
    ? savedSimulations.filter(
        s =>
          (s as any).isSaved === true &&
          (s as any).destinationCountry?.trim().toLowerCase() === selectedCountry.country.trim().toLowerCase()
      )
    : [];

  // Calculate Operator Distribution Rows WITHOUT silently blending sample data into saved records
  let operatorRows: OperatorRowCalculated[] = [];
  let savedCount = 0;
  let samplePreviewCount = 0;
  let missingCount = 0;
  let hasMixedBaselines = false;

  let countryTotalOutgoingMins = 0;
  let countryTotalIncomingMins = 0;
  let countryTotalIncomingRev = 0;
  let countryTotalSubscriberRev = 0;
  let countryTotalRev = 0;
  let countryTotalCost = 0;
  let countryNetProfit = 0;
  let countryProfitMarginPct = 0;

  if (selectedCountry) {
    const sampleBaseline: CountrySampleBaseline | null = showSamplePreview
      ? generateCountrySampleBaseline(selectedCountry.country, selectedCountry.operators)
      : null;

    const baselineSignatures = new Set<string>();

    operatorRows = selectedCountry.operators.map((op) => {
      const savedSim = countrySims.find(
        s => (s as any).destinationOperator?.trim().toLowerCase() === op.operatorName.trim().toLowerCase()
      );

      if (savedSim) {
        savedCount++;
        const carrier = savedSim.carrierResults?.[0];
        const outgoingMins = savedSim.outgoingMinutes ?? 0;
        const incomingMins = savedSim.incomingMinutes ?? 0;
        baselineSignatures.add(`${outgoingMins}::${incomingMins}`);

        const outgoingShare = carrier?.outgoingSharePct ?? 0;
        const incomingShare = carrier?.incomingSharePct ?? 0;
        const incomingRevenueRate = carrier?.incomingRevenueRate ?? 0;
        const outgoingCostRate = carrier?.outgoingCostRate ?? 0;
        const outgoingRevenueRate = savedSim.outgoingRevenueRate ?? 0;

        const allocatedOutMins = savedSim.totals?.totalOutgoingTraffic ?? outgoingMins * (outgoingShare / 100);
        const allocatedIncMins = savedSim.totals?.totalIncomingTraffic ?? incomingMins * (incomingShare / 100);
        const incomingRevenue = savedSim.totals?.totalIncomingRevenue ?? allocatedIncMins * incomingRevenueRate;
        const subscriberRevenue = savedSim.totals?.totalSubscriberRevenue ?? allocatedOutMins * outgoingRevenueRate;
        const totalRevenue = savedSim.totals?.totalRevenue ?? incomingRevenue + subscriberRevenue;
        const totalWholesaleCost = savedSim.totals?.totalWholesaleCost ?? allocatedOutMins * outgoingCostRate;
        const netProfit = savedSim.totals?.netProfit ?? totalRevenue - totalWholesaleCost;
        const profitMarginPct = savedSim.totals?.profitMarginPct ?? (totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0);

        return {
          operatorName: op.operatorName,
          provenance: 'SAVED_SIMULATION',
          isSaved: true,
          outgoingMins,
          incomingMins,
          outgoingShare,
          incomingShare,
          incomingRevenueRate,
          outgoingCostRate,
          outgoingRevenueRate,
          allocatedOutMins,
          allocatedIncMins,
          incomingRevenue,
          subscriberRevenue,
          totalRevenue,
          totalWholesaleCost,
          netProfit,
          profitMarginPct
        };
      }

      if (showSamplePreview && sampleBaseline) {
        samplePreviewCount++;
        const sampleOp = sampleBaseline.operators.find(
          s => s.operatorName.trim().toLowerCase() === op.operatorName.trim().toLowerCase()
        );
        const outgoingMins = sampleBaseline.totalOutgoingMinutes;
        const incomingMins = sampleBaseline.totalIncomingMinutes;
        const outgoingShare = sampleOp?.outgoingShare ?? 0;
        const incomingShare = sampleOp?.incomingShare ?? 0;
        const incomingRevenueRate = sampleOp?.incomingRevenueRate ?? 0;
        const outgoingCostRate = sampleOp?.outgoingCostRate ?? 0;
        const outgoingRevenueRate = sampleOp?.outgoingRevenueRate ?? sampleBaseline.outgoingRevenueRate;

        const allocatedOutMins = outgoingMins * (outgoingShare / 100);
        const allocatedIncMins = incomingMins * (incomingShare / 100);
        const incomingRevenue = allocatedIncMins * incomingRevenueRate;
        const subscriberRevenue = allocatedOutMins * outgoingRevenueRate;
        const totalRevenue = incomingRevenue + subscriberRevenue;
        const totalWholesaleCost = allocatedOutMins * outgoingCostRate;
        const netProfit = totalRevenue - totalWholesaleCost;
        const profitMarginPct = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

        return {
          operatorName: op.operatorName,
          provenance: 'SAMPLE_PREVIEW',
          isSaved: false,
          outgoingMins,
          incomingMins,
          outgoingShare,
          incomingShare,
          incomingRevenueRate,
          outgoingCostRate,
          outgoingRevenueRate,
          allocatedOutMins,
          allocatedIncMins,
          incomingRevenue,
          subscriberRevenue,
          totalRevenue,
          totalWholesaleCost,
          netProfit,
          profitMarginPct
        };
      }

      missingCount++;
      return {
        operatorName: op.operatorName,
        provenance: 'MISSING',
        isSaved: false,
        outgoingMins: null,
        incomingMins: null,
        outgoingShare: null,
        incomingShare: null,
        incomingRevenueRate: null,
        outgoingCostRate: null,
        outgoingRevenueRate: null,
        allocatedOutMins: null,
        allocatedIncMins: null,
        incomingRevenue: null,
        subscriberRevenue: null,
        totalRevenue: null,
        totalWholesaleCost: null,
        netProfit: null,
        profitMarginPct: null
      };
    });

    hasMixedBaselines = baselineSignatures.size > 1;

    // Country summary aggregates ONLY rows with data (saved simulations; never silently includes sample data unless toggle is ON)
    const rowsToAggregate = showSamplePreview
      ? operatorRows.filter(r => r.provenance !== 'MISSING')
      : operatorRows.filter(r => r.provenance === 'SAVED_SIMULATION');

    countryTotalOutgoingMins = rowsToAggregate.reduce((acc, r) => acc + (r.allocatedOutMins || 0), 0);
    countryTotalIncomingMins = rowsToAggregate.reduce((acc, r) => acc + (r.allocatedIncMins || 0), 0);
    countryTotalIncomingRev = rowsToAggregate.reduce((acc, r) => acc + (r.incomingRevenue || 0), 0);
    countryTotalSubscriberRev = rowsToAggregate.reduce((acc, r) => acc + (r.subscriberRevenue || 0), 0);
    countryTotalRev = countryTotalIncomingRev + countryTotalSubscriberRev;
    countryTotalCost = rowsToAggregate.reduce((acc, r) => acc + (r.totalWholesaleCost || 0), 0);
    countryNetProfit = countryTotalRev - countryTotalCost;
    countryProfitMarginPct = countryTotalRev > 0 ? (countryNetProfit / countryTotalRev) * 100 : 0;
  }

  // IF SIMULATION CONTEXT IS ACTIVE: SHOW EMBEDDED SIMULATION WORKSPACE FOR THIS OPERATOR
  if (selectedContext) {
    return (
      <CarrierSimulationWorkspace
        selectedContext={selectedContext}
        onClearContext={onClearContext}
        onOpenOptimisationStudio={onOpenOptimisationStudio}
      />
    );
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl p-12 text-center border border-slate-200 shadow-sm my-6">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3"></div>
        <p className="text-sm font-semibold text-slate-600">Loading Operators Directory...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Main Grid: Left Side (Country + Operators) & Right Side (Present Distribution & Revenue Split) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* LEFT COLUMN: Source Operator + Country Selector + Destination Operators */}
        <div className="lg:col-span-4 space-y-6">

          {/* Source & Destination Selection Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">

            {/* Fixed Source Operator Box */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                  Source Operator (Fixed)
                </span>
                <span className="text-sm font-black text-blue-900 flex items-center gap-1.5 mt-0.5">
                  <Building2 className="w-4 h-4 text-blue-600" />
                  Mobily
                </span>
              </div>
              <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                KSA Source
              </span>
            </div>

            {/* Country Selection Dropdown */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-blue-600" />
                Choose Destination Country
              </label>

              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="w-full bg-white hover:bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-left text-sm font-semibold text-slate-800 flex items-center justify-between transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
                >
                  <span className="font-bold text-[#071a38]">
                    {selectedCountry ? `${getCountryFlag(selectedCountry.country)} ${selectedCountry.country}` : 'Select Country...'}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 mt-2 bg-white border border-slate-200 rounded-xl shadow-xl z-50 p-2 space-y-2 max-h-72 flex flex-col">
                    <div className="relative sticky top-0 bg-white z-10">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search country..."
                        autoFocus
                        className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div className="overflow-y-auto flex-1 divide-y divide-slate-50 pr-1">
                      {filteredCountries.length === 0 ? (
                        <div className="p-3 text-xs text-slate-400 text-center font-medium">No countries found</div>
                      ) : (
                        filteredCountries.map((c) => {
                          const isSelected = selectedCountry?.country === c.country;
                          return (
                            <button
                              key={c.country}
                              type="button"
                              onClick={() => handleCountrySelect(c)}
                              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${isSelected
                                  ? 'bg-blue-50 text-blue-900'
                                  : 'text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                              <span>{getCountryFlag(c.country)} {c.country}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Destination Operators List */}
          {selectedCountry && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  Destination Operators
                  <span className="text-xs font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full">
                    {selectedCountry.operators.length}
                  </span>
                </h3>
                <span className="text-[11px] font-semibold text-slate-400">
                  {selectedCountry.country}
                </span>
              </div>

              {selectedCountry.operators.length === 0 ? (
                <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs font-semibold text-slate-500">
                  No operators registered for {selectedCountry.country}
                </div>
              ) : (
                <div className="space-y-3">
                  {selectedCountry.operators.map((op, idx) => {
                    const hasSim = countrySims.some(
                      s => (s as any).destinationOperator?.trim().toLowerCase() === op.operatorName.trim().toLowerCase()
                    );

                    return (
                      <div
                        key={idx}
                        className="bg-white border border-slate-200 hover:border-blue-400 rounded-xl p-4 shadow-2xs hover:shadow-xs transition-all flex items-center justify-between gap-3 group"
                      >
                        <div className="space-y-1">
                          <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">
                            Destination Operator
                          </span>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-black text-slate-900 group-hover:text-blue-600 transition-colors">
                              {op.operatorName}
                            </h4>
                            {hasSim && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                <Check className="w-3 h-3" /> Saved Sim
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectOperator(selectedCountry.country, op.operatorName)}
                          className="py-2 px-3.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs shrink-0"
                        >
                          <span>Go to Simulation</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Full-width Open All Simulations button & description */}
              <div className="pt-4 border-t border-slate-100 space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 text-center">
                  Open separate simulation scenario tabs for every destination operator in {selectedCountry.country}.
                </p>
                <button
                  type="button"
                  onClick={() => onSelectOperator(selectedCountry.country, 'OPEN_ALL')}
                  className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                >
                  <span>Open All Simulations</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Present Distribution & Revenue Split Table + Overall Country Summary */}
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-5">

            {/* Header & Create Overall Simulation Button */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <Layers className="w-5 h-5 text-blue-600" />
                  Present Distribution & Revenue Split
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Commercial baseline & latest saved simulation values per operator corridor in {selectedCountry ? selectedCountry.country : 'selected country'}.
                </p>
              </div>

              {selectedCountry && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSamplePreview(prev => !prev)}
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                      showSamplePreview
                        ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                    title="Opt-in preview of deterministic sample baselines for unconfigured operators"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>{showSamplePreview ? 'Hide Sample Preview' : 'Preview Sample Data'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectOperator(selectedCountry.country, 'Overall')}
                    className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl transition-all flex items-center gap-2 cursor-pointer shadow-2xs"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Create Overall Simulation</span>
                  </button>
                </div>
              )}
            </div>

            {/* Data Provenance & Coverage Banner */}
            {selectedCountry && (
              <div className="space-y-2">
                {showSamplePreview && samplePreviewCount > 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-900 flex items-start gap-2">
                    <FlaskConical className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Sample Preview Active:</strong> {savedCount} operator{savedCount !== 1 ? 's' : ''} showing saved simulations, and {samplePreviewCount} operator{samplePreviewCount !== 1 ? 's' : ''} showing deterministic <strong>SAMPLE</strong> demonstration figures (not saved &amp; not live traffic).
                    </span>
                  </div>
                ) : missingCount > 0 ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <span>
                      Showing <strong>{savedCount} of {selectedCountry.operators.length}</strong> operators with saved simulations. {missingCount} operator{missingCount !== 1 ? 's have' : ' has'} no commercial data configured yet — no sample values are silently blended.
                    </span>
                  </div>
                ) : null}

                {hasMixedBaselines && (
                  <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs font-semibold text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Saved simulations in {selectedCountry.country} use different baseline traffic totals. Review individual operator minutes before comparing shares.
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Present Distribution Data Table */}
            {!selectedCountry ? (
              <div className="p-8 text-center bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-500">
                Please select a country to view Present Distribution &amp; Revenue Split.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 font-extrabold uppercase border-b border-slate-200 text-[10px]">
                      <tr>
                        <th className="p-2.5">Destination Operator</th>
                        <th className="p-2.5 text-center">Status / Source</th>
                        <th className="p-2.5 text-center">Out Mins</th>
                        <th className="p-2.5 text-center">Inc Mins</th>
                        <th className="p-2.5 text-center">Out %</th>
                        <th className="p-2.5 text-center">Inc %</th>
                        <th className="p-2.5 text-right">Inc Rev</th>
                        <th className="p-2.5 text-right">Out Cost</th>
                        <th className="p-2.5 text-right">Out Rev</th>
                        <th className="p-2.5 text-right">Wholesale Profitability</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-semibold text-[11px]">
                      {operatorRows.map((row, idx) => (
                        <tr
                          key={idx}
                          className={`hover:bg-slate-50 transition-colors ${
                            row.provenance === 'SAVED_SIMULATION'
                              ? 'bg-emerald-50/20'
                              : row.provenance === 'SAMPLE_PREVIEW'
                                ? 'bg-amber-50/30'
                                : ''
                          }`}
                        >
                          <td className="p-2.5 font-extrabold text-slate-900">
                            {row.operatorName}
                          </td>
                          <td className="p-2.5 text-center">
                            {row.provenance === 'SAVED_SIMULATION' ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Saved Sim
                              </span>
                            ) : row.provenance === 'SAMPLE_PREVIEW' ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                Sample
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
                                No Data
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-center text-blue-900 font-bold">
                            {row.allocatedOutMins !== null ? Math.round(row.allocatedOutMins).toLocaleString('en-US') : '—'}
                          </td>
                          <td className="p-2.5 text-center text-teal-900 font-bold">
                            {row.allocatedIncMins !== null ? Math.round(row.allocatedIncMins).toLocaleString('en-US') : '—'}
                          </td>
                          <td className="p-2.5 text-center font-bold text-blue-700">
                            {row.outgoingShare !== null ? `${row.outgoingShare}%` : '—'}
                          </td>
                          <td className="p-2.5 text-center font-bold text-teal-700">
                            {row.incomingShare !== null ? `${row.incomingShare}%` : '—'}
                          </td>
                          <td className="p-2.5 text-right text-slate-800">
                            {row.incomingRevenueRate !== null ? `$${row.incomingRevenueRate.toFixed(2)}/m` : '—'}
                          </td>
                          <td className="p-2.5 text-right text-rose-700">
                            {row.outgoingCostRate !== null ? `$${row.outgoingCostRate.toFixed(2)}/m` : '—'}
                          </td>
                          <td className="p-2.5 text-right text-slate-800">
                            {row.outgoingRevenueRate !== null ? `$${row.outgoingRevenueRate.toFixed(2)}/m` : '—'}
                          </td>
                          <td className="p-2.5 text-right">
                            {row.netProfit !== null && row.profitMarginPct !== null && row.totalRevenue !== null && row.totalWholesaleCost !== null ? (
                              <div className="space-y-0.5">
                                <div className={`font-extrabold ${row.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                  Profit: ${row.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  Margin: <span className="font-bold text-slate-800">{row.profitMarginPct.toFixed(2)}%</span>
                                </div>
                                <div className="text-[9px] text-slate-400">
                                  Rev: ${row.totalRevenue.toLocaleString('en-US', { maximumFractionDigits: 0 })} | Cost: ${row.totalWholesaleCost.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[10px] font-medium text-slate-400 italic">Not configured</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* OVERALL COUNTRY WHOLESALE SUMMARY BOX - Light Theme */}
          {selectedCountry && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span className="text-[10px] font-extrabold text-blue-600 uppercase tracking-wider block">
                    Aggregated Commercial Analytics — {selectedCountry.country}
                  </span>
                  <h3 className="text-lg font-black text-slate-900 flex items-center gap-2 mt-0.5">
                    <Award className="w-5 h-5 text-blue-600" />
                    Overall Country Wholesale Summary
                  </h3>
                </div>
                <span className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                  showSamplePreview && samplePreviewCount > 0
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : savedCount > 0
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}>
                  {showSamplePreview && samplePreviewCount > 0
                    ? `Mixed: ${savedCount} Saved + ${samplePreviewCount} Sample`
                    : savedCount > 0
                      ? `Saved Simulations (${savedCount}/${selectedCountry.operators.length})`
                      : 'No Saved Data'}
                </span>
              </div>

              {!showSamplePreview && savedCount === 0 ? (
                <div className="p-6 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-1">
                  <p className="text-xs font-bold text-slate-700">No saved commercial simulations for {selectedCountry.country} yet.</p>
                  <p className="text-[11px] text-slate-500">
                    Click &ldquo;Go to Simulation&rdquo; on an operator to configure and save real commercial figures, or toggle &ldquo;Preview Sample Data&rdquo; for demonstration figures.
                  </p>
                </div>
              ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Total Outgoing Mins
                  </span>
                  <span className="text-base font-black text-blue-700">
                    {Math.round(countryTotalOutgoingMins).toLocaleString('en-US')}
                  </span>
                </div>

                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Total Incoming Mins
                  </span>
                  <span className="text-base font-black text-teal-700">
                    {Math.round(countryTotalIncomingMins).toLocaleString('en-US')}
                  </span>
                </div>

                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Incoming Revenue
                  </span>
                  <span className="text-base font-black text-slate-900">
                    ${countryTotalIncomingRev.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Subscriber Revenue
                  </span>
                  <span className="text-base font-black text-slate-900">
                    ${countryTotalSubscriberRev.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Total Revenue
                  </span>
                  <span className="text-base font-black text-blue-900">
                    ${countryTotalRev.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Total Wholesale Cost
                  </span>
                  <span className="text-base font-black text-rose-700">
                    ${countryTotalCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Net Commercial Profit
                  </span>
                  <span className={`text-base font-black ${countryNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    ${countryNetProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 space-y-1">
                  <span className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider block">
                    Overall Profit Margin
                  </span>
                  <span className={`text-base font-black ${countryProfitMarginPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {countryProfitMarginPct.toFixed(2)}%
                  </span>
                </div>
              </div>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};
