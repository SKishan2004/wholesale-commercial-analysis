import React, { useState, useEffect, useMemo, useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  Sliders,
  TrendingUp,
  DollarSign,
  Wallet,
  Scale,
  Percent,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Award,
  Plus,
  Trash2,
  Save,
  Send,
  RefreshCw,
  FlaskConical,
  Columns,
  Activity,
  Info,
  ArrowRight,
  Lock
} from 'lucide-react';
import { safeParseJson } from '../utils/apiUtils';
import { DEFAULT_REPORTING_CURRENCY, formatCurrency } from '../utils/currencyUtils';
import { COLORS, CHART_LEGEND_BASE, CHART_TOOLTIP_BASE, fmtCompact } from '../design-system/tokens';
import { ActionButton, ChartCard, EmptyChartState, KpiCard, StatusPill, SurfaceCard } from '../design-system/ui';

type StudioTab = 'traffic' | 'sensitivity' | 'comparison' | 'governance';
type DataPreset = 'demo_malaysia' | 'demo_australia' | 'demo_pakistan' | 'demo_uae' | 'saved_country' | 'manual';

interface CarrierRow {
  carrierName: string;
  currentOutgoingShare: number;
  currentIncomingShare: number;
  incomingRevenueRate: number;
  outgoingCostRate: number;
  minOutgoingShare: number;
  maxOutgoingShare: number;
  minIncomingShare: number;
  maxIncomingShare: number;
}

interface AllocatedCarrierResult {
  carrierName: string;
  currentOutgoingShare: number;
  optimizedOutgoingShare: number;
  outgoingShareDelta: number;
  currentIncomingShare: number;
  optimizedIncomingShare: number;
  incomingShareDelta: number;
  effectiveMinOut: number;
  effectiveMaxOut: number;
  effectiveMinInc: number;
  effectiveMaxInc: number;
  bindingOutConstraint: 'MIN' | 'MAX' | 'FREE';
  bindingIncConstraint: 'MIN' | 'MAX' | 'FREE';
  unitOutProfitPerPct: number;
  unitIncRevenuePerPct: number;
  calculatedOutgoingTraffic: number;
  calculatedIncomingTraffic: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

interface OptScenario {
  name: string;
  description: string;
  validation: {
    isValid: boolean;
    totalOutgoingSharePct: number;
    totalIncomingSharePct: number;
    isOutgoingShare100: boolean;
    isIncomingShare100: boolean;
    errors: string[];
    warnings: string[];
  };
  totals: {
    totalIncomingTraffic: number;
    totalOutgoingTraffic: number;
    totalIncomingRevenue: number;
    totalSubscriberRevenue: number;
    totalRevenue: number;
    totalWholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
  carrierDetails: AllocatedCarrierResult[];
  variancesVsCurrent: {
    revenueDiff: number;
    revenueDiffPct: number | null;
    costDiff: number;
    costDiffPct: number | null;
    netProfitDiff: number;
    netProfitDiffPct: number | null;
    marginPctDiff: number;
  };
  risks: string[];
}

interface OptimizationResponse {
  feasible: boolean;
  reason?: string;
  isTheoreticalScenario: boolean;
  statusLabel?: string;
  advisoryOnly: boolean;
  methodology?: string;
  currency: string;
  country: string;
  sourceOperator: string;
  explanation?: string;
  constraintsNotice?: string;
  scenarios?: OptScenario[];
  recommendations?: {
    highestProfit: OptScenario;
    bestMargin: OptScenario;
    lowestCost: OptScenario;
    bestRevenue: OptScenario;
    highRiskScenarios: OptScenario[];
  };
}

interface SensitivityCurveRow {
  deltaPct: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
  revenueImpact: number;
  costImpact: number;
  netProfitImpact: number;
  marginImpactPts: number;
}

interface SensitivityResponse {
  country: string;
  sourceOperator: string;
  currency: string;
  baseline: {
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
  deltasPct: number[];
  incomingRateCurve: SensitivityCurveRow[];
  outgoingCostCurve: SensitivityCurveRow[];
  outgoingRevenueCurve: SensitivityCurveRow[];
  matrixSteps: number[];
  combinedMatrix: {
    incomingDeltaPct: number;
    outgoingCostDeltaPct: number;
    netProfit: number;
    profitMarginPct: number;
    netProfitImpact: number;
  }[][];
  breakEvenCostIncreasePct: number | null;
  advisoryNotice: string;
}

interface DemoPresetConfig {
  label: string;
  country: string;
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingRevenueRate: number;
  carriers: CarrierRow[];
}

const DEMO_PRESETS: Record<'demo_malaysia' | 'demo_australia' | 'demo_pakistan' | 'demo_uae', DemoPresetConfig> = {
  demo_malaysia: {
    label: '🇲🇾 MALAYSIA (3 Operators)',
    country: 'MALAYSIA',
    outgoingMinutes: 1440000,
    incomingMinutes: 1790000,
    outgoingRevenueRate: 1.03,
    carriers: [
      { carrierName: 'CelcomDigi (merged)', currentOutgoingShare: 42, currentIncomingShare: 44, incomingRevenueRate: 0.49, outgoingCostRate: 0.56, minOutgoingShare: 20, maxOutgoingShare: 65, minIncomingShare: 20, maxIncomingShare: 65 },
      { carrierName: 'Maxis', currentOutgoingShare: 34, currentIncomingShare: 34, incomingRevenueRate: 0.53, outgoingCostRate: 0.58, minOutgoingShare: 15, maxOutgoingShare: 60, minIncomingShare: 15, maxIncomingShare: 60 },
      { carrierName: 'U Mobile', currentOutgoingShare: 24, currentIncomingShare: 22, incomingRevenueRate: 0.44, outgoingCostRate: 0.69, minOutgoingShare: 10, maxOutgoingShare: 45, minIncomingShare: 10, maxIncomingShare: 45 }
    ]
  },
  demo_australia: {
    label: '🇦🇺 AUSTRALIA (3 Operators)',
    country: 'AUSTRALIA',
    outgoingMinutes: 1180000,
    incomingMinutes: 1520000,
    outgoingRevenueRate: 1.1,
    carriers: [
      { carrierName: 'Telstra', currentOutgoingShare: 44, currentIncomingShare: 45, incomingRevenueRate: 0.56, outgoingCostRate: 0.59, minOutgoingShare: 20, maxOutgoingShare: 70, minIncomingShare: 20, maxIncomingShare: 70 },
      { carrierName: 'Optus (Singtel)', currentOutgoingShare: 33, currentIncomingShare: 34, incomingRevenueRate: 0.51, outgoingCostRate: 0.64, minOutgoingShare: 15, maxOutgoingShare: 60, minIncomingShare: 15, maxIncomingShare: 60 },
      { carrierName: 'TPG Telecom (Vodafone AU)', currentOutgoingShare: 23, currentIncomingShare: 21, incomingRevenueRate: 0.46, outgoingCostRate: 0.74, minOutgoingShare: 10, maxOutgoingShare: 45, minIncomingShare: 10, maxIncomingShare: 45 }
    ]
  },
  demo_pakistan: {
    label: 'Demo · PAKISTAN (3 Operators)',
    country: 'PAKISTAN',
    outgoingMinutes: 420000,
    incomingMinutes: 610000,
    outgoingRevenueRate: 0.92,
    carriers: [
      {
        carrierName: 'Jazz (Mobilink)',
        currentOutgoingShare: 40,
        currentIncomingShare: 42,
        incomingRevenueRate: 0.56,
        outgoingCostRate: 1.12, // Loss-making outgoing leg in demo showcase
        minOutgoingShare: 15,
        maxOutgoingShare: 65,
        minIncomingShare: 15,
        maxIncomingShare: 65
      },
      {
        carrierName: 'Telenor Pakistan',
        currentOutgoingShare: 35,
        currentIncomingShare: 33,
        incomingRevenueRate: 0.64,
        outgoingCostRate: 0.54,
        minOutgoingShare: 15,
        maxOutgoingShare: 70,
        minIncomingShare: 15,
        maxIncomingShare: 70
      },
      {
        carrierName: 'Zong (CMPak)',
        currentOutgoingShare: 25,
        currentIncomingShare: 25,
        incomingRevenueRate: 0.71,
        outgoingCostRate: 0.48,
        minOutgoingShare: 10,
        maxOutgoingShare: 60,
        minIncomingShare: 10,
        maxIncomingShare: 60
      }
    ]
  },
  demo_uae: {
    label: 'Demo · UAE (2 Operators)',
    country: 'UAE',
    outgoingMinutes: 350000,
    incomingMinutes: 480000,
    outgoingRevenueRate: 0.96,
    carriers: [
      {
        carrierName: 'e& (Etisalat)',
        currentOutgoingShare: 58,
        currentIncomingShare: 60,
        incomingRevenueRate: 0.74,
        outgoingCostRate: 0.46,
        minOutgoingShare: 25,
        maxOutgoingShare: 80,
        minIncomingShare: 25,
        maxIncomingShare: 80
      },
      {
        carrierName: 'du (EITC)',
        currentOutgoingShare: 42,
        currentIncomingShare: 40,
        incomingRevenueRate: 0.66,
        outgoingCostRate: 0.58,
        minOutgoingShare: 20,
        maxOutgoingShare: 75,
        minIncomingShare: 20,
        maxIncomingShare: 75
      }
    ]
  }
};

function fmtSignedMoney(val: number, currency: string): string {
  const prefix = val > 0 ? '+' : val < 0 ? '−' : '';
  return `${prefix}${formatCurrency(Math.abs(val), currency as any)}`;
}

function fmtSignedPts(val: number): string {
  const prefix = val > 0 ? '+' : val < 0 ? '−' : '';
  return `${prefix}${Math.abs(val).toFixed(2)} pts`;
}

export interface OptimisationEngineViewProps {
  initialCountry?: string | null;
  onNavigateToOperators?: (country?: string) => void;
}

export const OptimisationEngineView: React.FC<OptimisationEngineViewProps> = ({
  initialCountry,
  onNavigateToOperators
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>('traffic');
  const [preset, setPreset] = useState<DataPreset>('demo_malaysia');
  const [country, setCountry] = useState<string>(DEMO_PRESETS.demo_malaysia.country);
  const [outgoingMinutes, setOutgoingMinutes] = useState<number>(DEMO_PRESETS.demo_malaysia.outgoingMinutes);
  const [incomingMinutes, setIncomingMinutes] = useState<number>(DEMO_PRESETS.demo_malaysia.incomingMinutes);
  const [outgoingRevenueRate, setOutgoingRevenueRate] = useState<number>(DEMO_PRESETS.demo_malaysia.outgoingRevenueRate);
  const [maxShiftPct, setMaxShiftPct] = useState<number>(20);
  const [constraintsConfigured, setConstraintsConfigured] = useState<boolean>(false);
  const [carriers, setCarriers] = useState<CarrierRow[]>(DEMO_PRESETS.demo_malaysia.carriers);

  // Saved simulations / approvals for Governance & Preset dropdown
  const [savedSims, setSavedSims] = useState<any[]>([]);
  const [approvedCount, setApprovedCount] = useState<number>(0);
  const [selectedSavedCountry, setSelectedSavedCountry] = useState<string>('');

  // Results
  const [optResult, setOptResult] = useState<OptimizationResponse | null>(null);
  const [optLoading, setOptLoading] = useState<boolean>(false);
  const [optError, setOptError] = useState<string | null>(null);

  const [sensResult, setSensResult] = useState<SensitivityResponse | null>(null);
  const [sensLoading, setSensLoading] = useState<boolean>(false);
  const [sensError, setSensError] = useState<string | null>(null);
  const [activeCurve, setActiveCurve] = useState<'incoming' | 'cost' | 'outRev'>('cost');

  // Custom Proposed Scenario adjustments (for Scenario Comparison tab)
  const [proposedIncRateDelta, setProposedIncRateDelta] = useState<number>(5);
  const [proposedOutCostDelta, setProposedOutCostDelta] = useState<number>(-5);
  const [proposedOutRevDelta, setProposedOutRevDelta] = useState<number>(0);
  const [proposedTrafficGrowth, setProposedTrafficGrowth] = useState<number>(5);

  // Save & Send to Approval state
  const [selectedCandidateKey, setSelectedCandidateKey] = useState<string>('Optimised Allocation (Max Net Profit)');
  const [customSaveName, setCustomSaveName] = useState<string>('');
  const [govBusy, setGovBusy] = useState<boolean>(false);
  const [govMsg, setGovMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isDemoPreset = preset === 'demo_malaysia' || preset === 'demo_australia' || preset === 'demo_pakistan' || preset === 'demo_uae';

  const loadGovernanceCounts = useCallback(async () => {
    try {
      const [simRes, appRes] = await Promise.all([
        fetch('/api/simulations'),
        fetch('/api/approval/history')
      ]);
      const simData = await safeParseJson(simRes, { simulations: [] });
      const appData = await safeParseJson(appRes, { history: [] });
      const list = Array.isArray(simData.simulations) ? simData.simulations : [];
      setSavedSims(list);
      setApprovedCount(Array.isArray(appData.history) ? appData.history.length : 0);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    loadGovernanceCounts();
    const onSaved = () => loadGovernanceCounts();
    window.addEventListener('simulationSaved', onSaved);
    return () => window.removeEventListener('simulationSaved', onSaved);
  }, [loadGovernanceCounts]);

  const savedCountries = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const s of savedSims) {
      if (!s.isSaved) continue;
      const c = String(s.destinationCountry || '').trim().toUpperCase();
      if (!c) continue;
      if (!map.has(c)) map.set(c, []);
      map.get(c)!.push(s);
    }
    return Array.from(map.entries()).map(([name, sims]) => ({ name, sims }));
  }, [savedSims]);

  const applySavedCountryCorridor = useCallback((countryName: string, list: any[]) => {
    const match = list.filter(s => s.isSaved && String(s.destinationCountry || '').trim().toUpperCase() === countryName.toUpperCase());
    if (match.length === 0) return;

    // Prefer a multi-carrier simulation if one exists, otherwise aggregate individual operator sims
    const multiSim = match.find(s => (s.carrierResults || []).length > 1);
    if (multiSim) {
      setCountry(countryName.toUpperCase());
      setOutgoingMinutes(multiSim.outgoingMinutes || 0);
      setIncomingMinutes(multiSim.incomingMinutes || 0);
      setOutgoingRevenueRate(multiSim.outgoingRevenueRate || 0);
      setCarriers(
        multiSim.carrierResults.map((cr: any) => ({
          carrierName: cr.carrierName,
          currentOutgoingShare: cr.outgoingSharePct,
          currentIncomingShare: cr.incomingSharePct,
          incomingRevenueRate: cr.incomingRevenueRate,
          outgoingCostRate: cr.outgoingCostRate,
          minOutgoingShare: 0,
          maxOutgoingShare: 100,
          minIncomingShare: 0,
          maxIncomingShare: 100
        }))
      );
      return;
    }

    const totalOut = match.reduce((s, sim) => s + (sim.totals?.totalOutgoingTraffic || sim.outgoingMinutes || 0), 0);
    const totalInc = match.reduce((s, sim) => s + (sim.totals?.totalIncomingTraffic || sim.incomingMinutes || 0), 0);
    const weightedOutRev = totalOut > 0
      ? match.reduce((s, sim) => s + (sim.totals?.totalSubscriberRevenue || 0), 0) / totalOut
      : match[0]?.outgoingRevenueRate || 0;

    let runningOut = 0;
    let runningInc = 0;
    const rows: CarrierRow[] = match.map((sim, idx) => {
      const cr = sim.carrierResults?.[0];
      const opOut = sim.totals?.totalOutgoingTraffic || sim.outgoingMinutes || 0;
      const opInc = sim.totals?.totalIncomingTraffic || sim.incomingMinutes || 0;
      const isLast = idx === match.length - 1;
      const outShare = totalOut > 0
        ? (isLast ? Number(Math.max(0, 100 - runningOut).toFixed(2)) : Number(((opOut / totalOut) * 100).toFixed(2)))
        : Number((100 / match.length).toFixed(2));
      const incShare = totalInc > 0
        ? (isLast ? Number(Math.max(0, 100 - runningInc).toFixed(2)) : Number(((opInc / totalInc) * 100).toFixed(2)))
        : Number((100 / match.length).toFixed(2));
      runningOut += outShare;
      runningInc += incShare;

      return {
        carrierName: cr?.carrierName || sim.destinationOperator || sim.name,
        currentOutgoingShare: outShare,
        currentIncomingShare: incShare,
        incomingRevenueRate: cr?.incomingRevenueRate ?? 0,
        outgoingCostRate: cr?.outgoingCostRate ?? 0,
        minOutgoingShare: 0,
        maxOutgoingShare: 100,
        minIncomingShare: 0,
        maxIncomingShare: 100
      };
    });

    setCountry(countryName.toUpperCase());
    setOutgoingMinutes(Math.round(totalOut));
    setIncomingMinutes(Math.round(totalInc));
    setOutgoingRevenueRate(Number(weightedOutRev.toFixed(4)));
    setCarriers(rows);
  }, []);

  // Optional hand-off from CarrierSimulationWorkspace ("Optimise in Studio")
  useEffect(() => {
    if (!initialCountry || savedSims.length === 0) return;
    const upper = initialCountry.toUpperCase();
    const hasMatch = savedSims.some(s => s.isSaved && String(s.destinationCountry || '').toUpperCase() === upper);
    if (hasMatch) {
      setPreset('saved_country');
      setSelectedSavedCountry(upper);
      applySavedCountryCorridor(upper, savedSims);
    }
  }, [initialCountry, savedSims, applySavedCountryCorridor]);

  const handlePresetChange = (next: DataPreset) => {
    setPreset(next);
    setGovMsg(null);
    if (next === 'demo_malaysia' || next === 'demo_australia' || next === 'demo_pakistan' || next === 'demo_uae') {
      const cfg = DEMO_PRESETS[next];
      setCountry(cfg.country);
      setOutgoingMinutes(cfg.outgoingMinutes);
      setIncomingMinutes(cfg.incomingMinutes);
      setOutgoingRevenueRate(cfg.outgoingRevenueRate);
      setCarriers(cfg.carriers.map(c => ({ ...c })));
      setConstraintsConfigured(false);
    } else if (next === 'saved_country') {
      const target = selectedSavedCountry || savedCountries[0]?.name || '';
      if (target) {
        setSelectedSavedCountry(target);
        applySavedCountryCorridor(target, savedSims);
      }
      setConstraintsConfigured(false);
    }
  };

  const outShareSum = carriers.reduce((s, c) => s + (Number(c.currentOutgoingShare) || 0), 0);
  const incShareSum = carriers.reduce((s, c) => s + (Number(c.currentIncomingShare) || 0), 0);
  const isOutSum100 = Math.abs(outShareSum - 100) < 0.05;
  const isIncSum100 = Math.abs(incShareSum - 100) < 0.05;

  const normalizeSharesTo100 = () => {
    const oTotal = outShareSum;
    const iTotal = incShareSum;
    let rOut = 0;
    let rInc = 0;
    setCarriers(prev =>
      prev.map((c, idx) => {
        const isLast = idx === prev.length - 1;
        const nextOut = oTotal > 0
          ? (isLast ? Number(Math.max(0, 100 - rOut).toFixed(2)) : Number(((c.currentOutgoingShare / oTotal) * 100).toFixed(2)))
          : Number((100 / prev.length).toFixed(2));
        const nextInc = iTotal > 0
          ? (isLast ? Number(Math.max(0, 100 - rInc).toFixed(2)) : Number(((c.currentIncomingShare / iTotal) * 100).toFixed(2)))
          : Number((100 / prev.length).toFixed(2));
        rOut += nextOut;
        rInc += nextInc;
        return { ...c, currentOutgoingShare: nextOut, currentIncomingShare: nextInc };
      })
    );
  };

  const updateCarrier = (idx: number, field: keyof CarrierRow, value: string | number) => {
    setCarriers(prev => prev.map((c, i) => (i === idx ? { ...c, [field]: value } : c)));
  };

  const addCarrierRow = () => {
    setCarriers(prev => [
      ...prev,
      {
        carrierName: `Operator ${prev.length + 1}`,
        currentOutgoingShare: 0,
        currentIncomingShare: 0,
        incomingRevenueRate: 0.5,
        outgoingCostRate: 0.55,
        minOutgoingShare: 0,
        maxOutgoingShare: 100,
        minIncomingShare: 0,
        maxIncomingShare: 100
      }
    ]);
  };

  const removeCarrierRow = (idx: number) => {
    if (carriers.length <= 1) return;
    setCarriers(prev => prev.filter((_, i) => i !== idx));
  };

  const runOptimization = useCallback(async () => {
    if (carriers.length === 0) return;
    setOptLoading(true);
    setOptError(null);
    try {
      const res = await fetch('/api/optimization/traffic-distribution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country: country || 'MARKET',
          outgoingMinutes,
          incomingMinutes,
          outgoingRevenueRate,
          currency: DEFAULT_REPORTING_CURRENCY,
          maxShiftPct,
          constraintsConfigured,
          carriers
        })
      });
      const data = await safeParseJson(res, null);
      if (!res.ok) {
        setOptError(data?.error || 'Failed to run traffic optimisation');
        setOptResult(null);
        return;
      }
      setOptResult(data);
    } catch (err: any) {
      setOptError(err?.message || 'Network error while running optimisation');
    } finally {
      setOptLoading(false);
    }
  }, [country, outgoingMinutes, incomingMinutes, outgoingRevenueRate, maxShiftPct, constraintsConfigured, carriers]);

  const runSensitivity = useCallback(async () => {
    if (carriers.length === 0) return;
    setSensLoading(true);
    setSensError(null);
    try {
      const res = await fetch('/api/optimization/rate-sensitivity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country: country || 'MARKET',
          outgoingMinutes,
          incomingMinutes,
          outgoingRevenueRate,
          currency: DEFAULT_REPORTING_CURRENCY,
          carriers: carriers.map(c => ({
            carrierName: c.carrierName,
            outgoingShare: c.currentOutgoingShare,
            incomingShare: c.currentIncomingShare,
            incomingRevenueRate: c.incomingRevenueRate,
            outgoingCostRate: c.outgoingCostRate
          }))
        })
      });
      const data = await safeParseJson(res, null);
      if (!res.ok) {
        setSensError(data?.error || 'Failed to compute rate sensitivity');
        setSensResult(null);
        return;
      }
      setSensResult(data);
    } catch (err: any) {
      setSensError(err?.message || 'Network error while computing sensitivity');
    } finally {
      setSensLoading(false);
    }
  }, [country, outgoingMinutes, incomingMinutes, outgoingRevenueRate, carriers]);

  // Initial load & re-run on preset switch
  useEffect(() => {
    runOptimization();
    runSensitivity();
  }, [preset, selectedSavedCountry]); // eslint-disable-line react-hooks/exhaustive-deps

  // Custom Proposed Scenario computed client-side with identical commercial formula
  const customProposedScenario = useMemo<OptScenario | null>(() => {
    const baseOpt = optResult?.scenarios?.find(s => s.name === 'Optimised Allocation (Max Net Profit)');
    const current = optResult?.scenarios?.find(s => s.name === 'Current Allocation');
    if (!baseOpt || !current) return null;

    const growthFactor = 1 + proposedTrafficGrowth / 100;
    const incRateFactor = Math.max(0, 1 + proposedIncRateDelta / 100);
    const outCostFactor = Math.max(0, 1 + proposedOutCostDelta / 100);
    const outRevFactor = Math.max(0, 1 + proposedOutRevDelta / 100);

    const pOutMins = outgoingMinutes * growthFactor;
    const pIncMins = incomingMinutes * growthFactor;
    const pOutRevRate = outgoingRevenueRate * outRevFactor;

    let totalIncRev = 0;
    let totalSubRev = 0;
    let totalCost = 0;
    let totalOutTraffic = 0;
    let totalIncTraffic = 0;

    const details: AllocatedCarrierResult[] = baseOpt.carrierDetails.map((cd, i) => {
      const src = carriers[i];
      const incRate = (src?.incomingRevenueRate ?? 0) * incRateFactor;
      const costRate = (src?.outgoingCostRate ?? 0) * outCostFactor;
      const cOut = pOutMins * (cd.optimizedOutgoingShare / 100);
      const cInc = pIncMins * (cd.optimizedIncomingShare / 100);
      const incRev = cInc * incRate;
      const subRev = cOut * pOutRevRate;
      const rev = incRev + subRev;
      const cost = cOut * costRate;
      const profit = rev - cost;
      const margin = rev > 0 ? (profit / rev) * 100 : 0;

      totalIncRev += incRev;
      totalSubRev += subRev;
      totalCost += cost;
      totalOutTraffic += cOut;
      totalIncTraffic += cInc;

      return {
        ...cd,
        calculatedOutgoingTraffic: Math.round(cOut),
        calculatedIncomingTraffic: Math.round(cInc),
        totalRevenue: Number(rev.toFixed(2)),
        wholesaleCost: Number(cost.toFixed(2)),
        netProfit: Number(profit.toFixed(2)),
        profitMarginPct: Number(margin.toFixed(2))
      };
    });

    const totalRevenue = totalIncRev + totalSubRev;
    const netProfit = totalRevenue - totalCost;
    const profitMarginPct = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;
    const pct = (b: number, n: number) => (b === 0 ? null : Number((((n - b) / Math.abs(b)) * 100).toFixed(2)));
    const risks: string[] = [];
    if (netProfit < 0) risks.push('Negative net profit under custom rate/growth assumptions.');
    if (totalRevenue > 0 && profitMarginPct < 10) risks.push(`Low margin (${profitMarginPct.toFixed(2)}% < 10%).`);

    return {
      name: 'Custom Proposed Scenario',
      description: `Optimised shares + Traffic ${proposedTrafficGrowth >= 0 ? '+' : ''}${proposedTrafficGrowth}%, Inc Rate ${proposedIncRateDelta >= 0 ? '+' : ''}${proposedIncRateDelta}%, Out Cost ${proposedOutCostDelta >= 0 ? '+' : ''}${proposedOutCostDelta}%, Out Rev ${proposedOutRevDelta >= 0 ? '+' : ''}${proposedOutRevDelta}%.`,
      validation: baseOpt.validation,
      totals: {
        totalIncomingTraffic: Math.round(totalIncTraffic),
        totalOutgoingTraffic: Math.round(totalOutTraffic),
        totalIncomingRevenue: Number(totalIncRev.toFixed(2)),
        totalSubscriberRevenue: Number(totalSubRev.toFixed(2)),
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalWholesaleCost: Number(totalCost.toFixed(2)),
        netProfit: Number(netProfit.toFixed(2)),
        profitMarginPct: Number(profitMarginPct.toFixed(2))
      },
      carrierDetails: details,
      variancesVsCurrent: {
        revenueDiff: Number((totalRevenue - current.totals.totalRevenue).toFixed(2)),
        revenueDiffPct: pct(current.totals.totalRevenue, totalRevenue),
        costDiff: Number((totalCost - current.totals.totalWholesaleCost).toFixed(2)),
        costDiffPct: pct(current.totals.totalWholesaleCost, totalCost),
        netProfitDiff: Number((netProfit - current.totals.netProfit).toFixed(2)),
        netProfitDiffPct: pct(current.totals.netProfit, netProfit),
        marginPctDiff: Number((profitMarginPct - current.totals.profitMarginPct).toFixed(2))
      },
      risks
    };
  }, [optResult, carriers, outgoingMinutes, incomingMinutes, outgoingRevenueRate, proposedTrafficGrowth, proposedIncRateDelta, proposedOutCostDelta, proposedOutRevDelta]);

  const allComparisonScenarios = useMemo<OptScenario[]>(() => {
    const base = optResult?.scenarios || [];
    return customProposedScenario ? [...base, customProposedScenario] : base;
  }, [optResult, customProposedScenario]);

  const currentScen = optResult?.scenarios?.find(s => s.name === 'Current Allocation');
  const optimalScen = optResult?.scenarios?.find(s => s.name === 'Optimised Allocation (Max Net Profit)');
  const lowCostScen = optResult?.scenarios?.find(s => s.name === 'Lowest-Cost Allocation');
  const balancedScen = optResult?.scenarios?.find(s => s.name === 'Balanced Diversified Allocation');

  const currency = (optResult?.currency || DEFAULT_REPORTING_CURRENCY) as any;

  // Chart 1: Outgoing & Incoming Share Shift (Current vs Optimised)
  const shareShiftChartOption = useMemo(() => {
    if (!optimalScen) return null;
    const names = optimalScen.carrierDetails.map(c => c.carrierName);
    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' }
      },
      legend: { ...CHART_LEGEND_BASE },
      grid: { left: 12, right: 16, top: 34, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 11, fontWeight: 600 }
      },
      yAxis: {
        type: 'value',
        max: 100,
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: '{value}%' },
        splitLine: { lineStyle: { color: COLORS.gridLine } }
      },
      series: [
        {
          name: 'Current Out %',
          type: 'bar',
          barMaxWidth: 22,
          itemStyle: { color: COLORS.slateLight, borderRadius: [3, 3, 0, 0] },
          data: optimalScen.carrierDetails.map(c => c.currentOutgoingShare)
        },
        {
          name: 'Optimised Out %',
          type: 'bar',
          barMaxWidth: 22,
          itemStyle: { color: COLORS.blue, borderRadius: [3, 3, 0, 0] },
          data: optimalScen.carrierDetails.map(c => c.optimizedOutgoingShare)
        },
        {
          name: 'Current Inc %',
          type: 'bar',
          barMaxWidth: 22,
          itemStyle: { color: '#cbd5e1', borderRadius: [3, 3, 0, 0] },
          data: optimalScen.carrierDetails.map(c => c.currentIncomingShare)
        },
        {
          name: 'Optimised Inc %',
          type: 'bar',
          barMaxWidth: 22,
          itemStyle: { color: COLORS.teal, borderRadius: [3, 3, 0, 0] },
          data: optimalScen.carrierDetails.map(c => c.optimizedIncomingShare)
        }
      ]
    };
  }, [optimalScen]);

  // Chart 2: Scenario Financial Comparison (Revenue, Cost, Net Profit)
  const scenarioFinancialChartOption = useMemo(() => {
    if (allComparisonScenarios.length === 0) return null;
    const labels = allComparisonScenarios.map(s =>
      s.name.replace(' Allocation', '').replace(' (Max Net Profit)', '')
    );
    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' }
      },
      legend: { ...CHART_LEGEND_BASE },
      grid: { left: 12, right: 16, top: 34, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: labels,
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
          data: allComparisonScenarios.map(s => s.totals.totalRevenue)
        },
        {
          name: 'Wholesale Cost',
          type: 'bar',
          barMaxWidth: 28,
          itemStyle: { color: COLORS.red, borderRadius: [4, 4, 0, 0] },
          data: allComparisonScenarios.map(s => s.totals.totalWholesaleCost)
        },
        {
          name: 'Net Profit',
          type: 'bar',
          barMaxWidth: 28,
          itemStyle: {
            borderRadius: [4, 4, 0, 0],
            color: (p: any) => (Number(p.value) >= 0 ? COLORS.green : COLORS.red)
          },
          data: allComparisonScenarios.map(s => s.totals.netProfit)
        }
      ]
    };
  }, [allComparisonScenarios]);

  // Chart 3: Combined Rate Sensitivity Line Chart
  const sensitivityLineOption = useMemo(() => {
    if (!sensResult) return null;
    const x = sensResult.deltasPct.map(d => `${d > 0 ? '+' : ''}${d}%`);
    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        trigger: 'axis'
      },
      legend: { ...CHART_LEGEND_BASE },
      grid: { left: 12, right: 18, top: 36, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: x,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: COLORS.navy, fontSize: 11, fontWeight: 600 }
      },
      yAxis: {
        type: 'value',
        name: `Net Profit (${sensResult.currency})`,
        nameTextStyle: { color: COLORS.slateMuted, fontSize: 10 },
        axisLabel: { color: COLORS.slateMuted, fontSize: 11, formatter: (v: number) => fmtCompact(v) },
        splitLine: { lineStyle: { color: COLORS.gridLine } }
      },
      series: [
        {
          name: 'Incoming Rev Rate Δ%',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { color: COLORS.teal, width: 2.5 },
          itemStyle: { color: COLORS.teal },
          data: sensResult.incomingRateCurve.map(r => r.netProfit)
        },
        {
          name: 'Outgoing Cost Rate Δ%',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { color: COLORS.red, width: 2.5 },
          itemStyle: { color: COLORS.red },
          data: sensResult.outgoingCostCurve.map(r => r.netProfit)
        },
        {
          name: 'Outgoing Rev Rate Δ%',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          lineStyle: { color: COLORS.blue, width: 2.5 },
          itemStyle: { color: COLORS.blue },
          data: sensResult.outgoingRevenueCurve.map(r => r.netProfit)
        }
      ]
    };
  }, [sensResult]);

  // Chart 4: 5x5 Combined Rate Sensitivity Heatmap
  const heatmapOption = useMemo(() => {
    if (!sensResult) return null;
    const steps = sensResult.matrixSteps.map(s => `${s > 0 ? '+' : ''}${s}%`);
    const flat: [number, number, number][] = [];
    let minVal = Infinity;
    let maxVal = -Infinity;
    sensResult.combinedMatrix.forEach((row, yIdx) => {
      row.forEach((cell, xIdx) => {
        flat.push([xIdx, yIdx, cell.netProfit]);
        if (cell.netProfit < minVal) minVal = cell.netProfit;
        if (cell.netProfit > maxVal) maxVal = cell.netProfit;
      });
    });

    return {
      tooltip: {
        ...CHART_TOOLTIP_BASE,
        position: 'top',
        formatter: (p: any) => {
          const xStep = steps[p.data[0]];
          const yStep = steps[p.data[1]];
          const val = Number(p.data[2]);
          return `<strong>Inc Rev ${yStep} × Out Cost ${xStep}</strong><br/>Net Profit: <strong>${formatCurrency(val, sensResult.currency as any)}</strong>`;
        }
      },
      grid: { left: 74, right: 24, top: 18, bottom: 52 },
      xAxis: {
        type: 'category',
        data: steps,
        name: 'Outgoing Cost Rate Δ%',
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: { color: COLORS.navy, fontSize: 11, fontWeight: 700 },
        axisLabel: { color: COLORS.navy, fontWeight: 600, fontSize: 11 }
      },
      yAxis: {
        type: 'category',
        data: steps,
        name: 'Inc Rev Δ%',
        nameTextStyle: { color: COLORS.navy, fontSize: 11, fontWeight: 700 },
        axisLabel: { color: COLORS.navy, fontWeight: 600, fontSize: 11 }
      },
      visualMap: {
        min: Math.min(minVal, 0),
        max: Math.max(maxVal, 1),
        show: false,
        inRange: {
          color: ['#fecdd3', '#fee2e2', '#fef3c7', '#d1fae5', '#6ee7b7', '#059669']
        }
      },
      series: [
        {
          name: 'Net Profit',
          type: 'heatmap',
          data: flat,
          label: {
            show: true,
            fontSize: 10,
            fontWeight: 700,
            color: COLORS.navy,
            formatter: (p: any) => fmtCompact(Number(p.data[2]))
          },
          itemStyle: {
            borderColor: '#ffffff',
            borderWidth: 2,
            borderRadius: 4
          }
        }
      ]
    };
  }, [sensResult]);

  const activeCurveRows = useMemo<SensitivityCurveRow[]>(() => {
    if (!sensResult) return [];
    if (activeCurve === 'incoming') return sensResult.incomingRateCurve;
    if (activeCurve === 'outRev') return sensResult.outgoingRevenueCurve;
    return sensResult.outgoingCostCurve;
  }, [sensResult, activeCurve]);

  const selectedCandidate = useMemo<OptScenario | undefined>(() => {
    return allComparisonScenarios.find(s => s.name === selectedCandidateKey) || optimalScen;
  }, [allComparisonScenarios, selectedCandidateKey, optimalScen]);

  const buildCandidatePayload = (cand: OptScenario) => {
    const isCustom = cand.name === 'Custom Proposed Scenario';
    const gFactor = isCustom ? 1 + proposedTrafficGrowth / 100 : 1;
    const iFactor = isCustom ? Math.max(0, 1 + proposedIncRateDelta / 100) : 1;
    const cFactor = isCustom ? Math.max(0, 1 + proposedOutCostDelta / 100) : 1;
    const rFactor = isCustom ? Math.max(0, 1 + proposedOutRevDelta / 100) : 1;

    return {
      outgoingMinutes: Math.round(outgoingMinutes * gFactor),
      incomingMinutes: Math.round(incomingMinutes * gFactor),
      outgoingRevenueRate: Number((outgoingRevenueRate * rFactor).toFixed(4)),
      carriers: cand.carrierDetails.map((cd, idx) => ({
        carrierName: cd.carrierName,
        outgoingShare: cd.optimizedOutgoingShare,
        incomingShare: cd.optimizedIncomingShare,
        incomingRevenueRate: Number(((carriers[idx]?.incomingRevenueRate ?? 0) * iFactor).toFixed(4)),
        outgoingCostRate: Number(((carriers[idx]?.outgoingCostRate ?? 0) * cFactor).toFixed(4))
      }))
    };
  };

  const handleSaveCandidateSimulation = async () => {
    if (!selectedCandidate) return;
    setGovBusy(true);
    setGovMsg(null);
    try {
      const targetName =
        customSaveName.trim() ||
        `Mobily → ${country} [${selectedCandidate.name.replace(' Allocation', '')}]`;
      const existing = savedSims.find(
        s => s.isSaved && String(s.name || '').trim().toLowerCase() === targetName.toLowerCase()
      );
      const payload = buildCandidatePayload(selectedCandidate);
      const method = existing?.id ? 'PUT' : 'POST';
      const url = existing?.id ? `/api/simulations/${existing.id}` : '/api/simulations';
      const provenanceTag = isDemoPreset
        ? 'SAMPLE DEMO — Theoretical, Not Approved'
        : constraintsConfigured
          ? 'CONSTRAINED OPTIMISATION — Proposed, Not Approved'
          : 'THEORETICAL SCENARIO — Proposed, Not Approved';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: targetName,
          description: `${provenanceTag}. ${selectedCandidate.description}`,
          sourceOperator: 'Mobily',
          destinationCountry: country.toUpperCase(),
          destinationOperator: 'Overall',
          isSaved: true,
          ...payload
        })
      });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Failed to save simulation');
      window.dispatchEvent(new Event('simulationSaved'));
      await loadGovernanceCounts();
      setGovMsg({
        type: 'success',
        text: `${existing?.id ? 'Updated existing' : 'Saved new'} scenario "${targetName}" (${provenanceTag}). Approved decisions remain unchanged.`
      });
    } catch (err: any) {
      setGovMsg({ type: 'error', text: err?.message || 'Error saving scenario' });
    } finally {
      setGovBusy(false);
    }
  };

  const handleStageToFinalScenario = async () => {
    if (!selectedCandidate) return;
    setGovBusy(true);
    setGovMsg(null);
    try {
      const targetName =
        customSaveName.trim() ||
        `Final Candidate — Mobily → ${country} (${selectedCandidate.name.replace(' Allocation', '')})`;
      const payload = buildCandidatePayload(selectedCandidate);
      const res = await fetch('/api/final-scenario', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: targetName,
          description: `[PROPOSED — NOT APPROVED] Staged from Optimisation Studio. ${isDemoPreset ? 'Contains demo sample rates.' : 'Review contractual routing feasibility before approval.'}`,
          ...payload
        })
      });
      const data = await safeParseJson(res, null);
      if (!res.ok) throw new Error(data?.error || 'Failed to stage Final Scenario');
      setGovMsg({
        type: 'success',
        text: `Staged "${targetName}" to Final Scenario as UNAPPROVED. Open Operators & Simulations → Final Decision & Approval to formally review and approve.`
      });
    } catch (err: any) {
      setGovMsg({ type: 'error', text: err?.message || 'Error staging Final Scenario' });
    } finally {
      setGovBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Control Bar */}
      <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 shrink-0">
            <Sliders className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#0f2942]">
                Commercial Simulation & Optimisation Studio
              </h2>
              <StatusPill label="PROPOSED — NOT APPROVED" tone="amber" />
              <StatusPill
                label={isDemoPreset ? 'SAMPLE DEMO DATA' : preset === 'saved_country' ? 'SAVED SIMULATIONS' : 'MANUAL ENTRY'}
                tone={isDemoPreset ? 'amber' : preset === 'saved_country' ? 'blue' : 'slate'}
              />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Fixed Source: <strong className="text-[#0f2942]">Mobily (Saudi Arabia)</strong> · Exact bounded-simplex linear optimisation & rate sensitivity analysis. Advisory only — live network routing and commercial rates are never auto-modified.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={preset}
            onChange={e => handlePresetChange(e.target.value as DataPreset)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="demo_malaysia">🇲🇾 MALAYSIA (3 Ops · Focus Market)</option>
            <option value="demo_australia">🇦🇺 AUSTRALIA (3 Ops · Focus Market)</option>
            <option value="demo_pakistan">🇵🇰 PAKISTAN (3 Ops · Loss-Making Alert)</option>
            <option value="demo_uae">🇦🇪 UAE (2 Ops)</option>
            <option value="saved_country" disabled={savedCountries.length === 0}>
              Saved Simulations ({savedCountries.length} {savedCountries.length === 1 ? 'Country' : 'Countries'})
            </option>
            <option value="manual">Manual Custom Corridor</option>
          </select>

          {preset === 'saved_country' && savedCountries.length > 0 && (
            <select
              value={selectedSavedCountry}
              onChange={e => {
                setSelectedSavedCountry(e.target.value);
                applySavedCountryCorridor(e.target.value, savedSims);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {savedCountries.map(c => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.sims.length} sim{c.sims.length === 1 ? '' : 's'})
                </option>
              ))}
            </select>
          )}

          <ActionButton
            variant="primary"
            onClick={() => {
              runOptimization();
              runSensitivity();
            }}
            disabled={optLoading || sensLoading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${optLoading || sensLoading ? 'animate-spin' : ''}`} />
            Run Analysis
          </ActionButton>
        </div>
      </SurfaceCard>

      {/* Theoretical / Governance Banner */}
      {!constraintsConfigured ? (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
          <FlaskConical className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">THEORETICAL COMMERCIAL SCENARIO — Advisory Only.</span>{' '}
            Actual OSS/BSS routing capacity and contractual commitment constraints are not connected. Results below reflect only the mathematical min/max share and shift bounds entered in this studio{isDemoPreset ? ' using clearly labelled demonstration data' : ''}.
          </div>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex items-start gap-2.5 text-xs text-blue-900">
          <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">User-Configured Constrained Scenario — Proposed Only.</span>{' '}
            Exact optimisation enforces your entered min/max share limits and ±{maxShiftPct}% shift cap. Live routing and approved commercial decisions remain untouched.
          </div>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {(
          [
            { id: 'traffic', label: 'Traffic Optimisation', icon: Scale },
            { id: 'sensitivity', label: 'Rate Sensitivity', icon: Activity },
            { id: 'comparison', label: 'Scenario Comparison & Recs', icon: Columns },
            { id: 'governance', label: 'Save & Send to Approval', icon: ShieldCheck }
          ] as { id: StudioTab; label: string; icon: React.FC<{ className?: string }> }[]
        ).map(t => {
          const Icon = t.icon;
          const active = studioTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setStudioTab(t.id)}
              className={`pb-3 px-1 border-b-2 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                active
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-[#0f2942]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: TRAFFIC DISTRIBUTION OPTIMISATION */}
      {studioTab === 'traffic' && (
        <div className="space-y-5">
          {/* Corridor Parameters & Constraints Controls */}
          <SurfaceCard className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Corridor Volume, Constraints & Operator Bounds</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Traffic shares must total 100% per direction. Set contractual min/max bounds and optional shift cap before running optimisation.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0f2942] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={constraintsConfigured}
                    onChange={e => setConstraintsConfigured(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Contractual constraints verified
                </label>
                <ActionButton variant="secondary" onClick={normalizeSharesTo100}>
                  Normalize Shares to 100%
                </ActionButton>
                <ActionButton variant="secondary" onClick={addCarrierRow}>
                  <Plus className="w-3.5 h-3.5" />
                  Add Operator
                </ActionButton>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Destination Country</label>
                <input
                  type="text"
                  value={country}
                  onChange={e => setCountry(e.target.value.toUpperCase())}
                  className="w-full px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-lg text-[#0f2942] focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Total Outgoing Mins</label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={outgoingMinutes}
                  onChange={e => setOutgoingMinutes(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-lg text-blue-700 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Total Incoming Mins</label>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={incomingMinutes}
                  onChange={e => setIncomingMinutes(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-lg text-teal-700 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Out Rev Rate ({currency}/m)</label>
                <input
                  type="number"
                  min={0}
                  step={0.02}
                  value={outgoingRevenueRate}
                  onChange={e => setOutgoingRevenueRate(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-lg text-[#0f2942] tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold uppercase text-slate-500">Max Shift Cap</label>
                  <span className="text-[11px] font-bold text-blue-700 tabular-nums">±{maxShiftPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={maxShiftPct}
                  onChange={e => setMaxShiftPct(Number(e.target.value))}
                  className="w-full accent-blue-600 mt-1"
                />
              </div>
            </div>

            {/* Share Validation Pills */}
            <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
              <span className={`inline-flex items-center gap-1.5 font-semibold ${isOutSum100 ? 'text-emerald-700' : 'text-amber-700'}`}>
                {isOutSum100 ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                Current Outgoing Share: <span className="tabular-nums font-bold">{outShareSum.toFixed(2)}%</span>
              </span>
              <span className={`inline-flex items-center gap-1.5 font-semibold ${isIncSum100 ? 'text-emerald-700' : 'text-amber-700'}`}>
                {isIncSum100 ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                Current Incoming Share: <span className="tabular-nums font-bold">{incShareSum.toFixed(2)}%</span>
              </span>
            </div>

            {/* Operator Constraints Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3">Operator</th>
                    <th className="py-2.5 px-2 text-center">Curr Out %</th>
                    <th className="py-2.5 px-2 text-center">Curr Inc %</th>
                    <th className="py-2.5 px-2 text-center">Inc Rev/m</th>
                    <th className="py-2.5 px-2 text-center">Out Cost/m</th>
                    <th className="py-2.5 px-2 text-center">Min Out %</th>
                    <th className="py-2.5 px-2 text-center">Max Out %</th>
                    <th className="py-2.5 px-2 text-center">Min Inc %</th>
                    <th className="py-2.5 px-2 text-center">Max Inc %</th>
                    <th className="py-2.5 px-2 w-9"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {carriers.map((c, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 min-w-[140px]">
                        <input
                          type="text"
                          value={c.carrierName}
                          onChange={e => updateCarrier(idx, 'carrierName', e.target.value)}
                          className="w-full px-2 py-1 text-xs font-semibold text-[#0f2942] border border-slate-200 rounded-md"
                        />
                      </td>
                      {(['currentOutgoingShare', 'currentIncomingShare'] as const).map(f => (
                        <td key={f} className="py-2 px-1.5 w-20">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            value={c[f]}
                            onChange={e => updateCarrier(idx, f, Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                            className={`w-full text-center px-1.5 py-1 text-xs font-bold border border-slate-200 rounded-md tabular-nums ${
                              f === 'currentOutgoingShare' ? 'text-blue-700' : 'text-teal-700'
                            }`}
                          />
                        </td>
                      ))}
                      {(['incomingRevenueRate', 'outgoingCostRate'] as const).map(f => (
                        <td key={f} className="py-2 px-1.5 w-24">
                          <input
                            type="number"
                            min={0}
                            step={0.02}
                            value={c[f]}
                            onChange={e => updateCarrier(idx, f, Math.max(0, Number(e.target.value) || 0))}
                            className={`w-full text-center px-1.5 py-1 text-xs font-bold border border-slate-200 rounded-md tabular-nums ${
                              f === 'outgoingCostRate' ? 'text-rose-700' : 'text-[#0f2942]'
                            }`}
                          />
                        </td>
                      ))}
                      {(['minOutgoingShare', 'maxOutgoingShare', 'minIncomingShare', 'maxIncomingShare'] as const).map(f => (
                        <td key={f} className="py-2 px-1.5 w-20">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={5}
                            value={c[f]}
                            onChange={e => updateCarrier(idx, f, Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                            className="w-full text-center px-1.5 py-1 text-xs font-semibold border border-slate-200 rounded-md tabular-nums text-slate-700 bg-slate-50/70"
                          />
                        </td>
                      ))}
                      <td className="py-2 px-2 text-right">
                        {carriers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeCarrierRow(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remove operator"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SurfaceCard>

          {/* Error / Infeasible notice */}
          {(optError || (optResult && !optResult.feasible)) && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Optimisation Infeasible / Validation Issue</div>
                <p className="mt-0.5">{optError || optResult?.reason}</p>
              </div>
            </div>
          )}

          {/* KPI Strip comparing Current, Optimised, Lowest-Cost, Balanced */}
          {optResult?.feasible && currentScen && optimalScen && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard
                  title="Current Net Profit"
                  value={formatCurrency(currentScen.totals.netProfit, currency)}
                  subtitle={`Margin ${currentScen.totals.profitMarginPct.toFixed(2)}% · Cost ${fmtCompact(currentScen.totals.totalWholesaleCost)}`}
                  icon={<DollarSign className="w-4 h-4" />}
                  iconTone="navy"
                  valueTone={currentScen.totals.netProfit >= 0 ? 'default' : 'red'}
                />
                <KpiCard
                  title="Optimised Net Profit"
                  value={formatCurrency(optimalScen.totals.netProfit, currency)}
                  subtitle={`Margin ${optimalScen.totals.profitMarginPct.toFixed(2)}% · Max Net Profit`}
                  icon={<TrendingUp className="w-4 h-4" />}
                  iconTone="green"
                  valueTone={optimalScen.totals.netProfit >= 0 ? 'green' : 'red'}
                  trailing={
                    <StatusPill
                      label={fmtSignedMoney(optimalScen.variancesVsCurrent.netProfitDiff, currency)}
                      tone={optimalScen.variancesVsCurrent.netProfitDiff >= 0 ? 'green' : 'red'}
                    />
                  }
                />
                <KpiCard
                  title="Lowest-Cost Total"
                  value={formatCurrency(lowCostScen?.totals.totalWholesaleCost ?? 0, currency)}
                  subtitle={`Profit ${formatCurrency(lowCostScen?.totals.netProfit ?? 0, currency)}`}
                  icon={<Wallet className="w-4 h-4" />}
                  iconTone="teal"
                  trailing={
                    lowCostScen && (
                      <StatusPill
                        label={fmtSignedMoney(lowCostScen.variancesVsCurrent.costDiff, currency)}
                        tone={lowCostScen.variancesVsCurrent.costDiff <= 0 ? 'green' : 'red'}
                      />
                    )
                  }
                />
                <KpiCard
                  title="Balanced Diversified"
                  value={balancedScen ? formatCurrency(balancedScen.totals.netProfit, currency) : 'Infeasible'}
                  subtitle={
                    balancedScen
                      ? `Margin ${balancedScen.totals.profitMarginPct.toFixed(2)}% · Risk-Capped`
                      : 'Diversification cap conflicts with min bounds'
                  }
                  icon={<Scale className="w-4 h-4" />}
                  iconTone="blue"
                  valueTone={balancedScen ? (balancedScen.totals.netProfit >= 0 ? 'green' : 'red') : 'amber'}
                />
              </div>

              {/* Solver Explanation */}
              {optResult.explanation && (
                <SurfaceCard className="p-4 flex items-start gap-3">
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-bold text-[#0f2942]">Optimisation Explanation: </span>
                    {optResult.explanation}
                    <span className="block text-[11px] text-slate-500 mt-1">
                      Solver: {optResult.methodology} · {optResult.constraintsNotice}
                    </span>
                  </div>
                </SurfaceCard>
              )}

              {/* Charts Grid */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <ChartCard
                  title="Current vs Optimised Traffic Share Allocation"
                  subtitle="Outgoing and incoming distribution percentages summing to 100%"
                  badge={<StatusPill label="PROPOSED" tone="amber" />}
                >
                  {shareShiftChartOption ? (
                    <ReactECharts option={shareShiftChartOption} style={{ height: 290 }} />
                  ) : (
                    <EmptyChartState title="No allocation chart" message="Run optimisation to compare shares." />
                  )}
                </ChartCard>

                <ChartCard
                  title="Scenario Financial Impact Comparison"
                  subtitle={`Revenue, Wholesale Cost & Net Profit (${currency})`}
                >
                  {scenarioFinancialChartOption ? (
                    <ReactECharts option={scenarioFinancialChartOption} style={{ height: 290 }} />
                  ) : (
                    <EmptyChartState title="No comparison chart" message="Run optimisation to compare financials." />
                  )}
                </ChartCard>
              </div>

              {/* Detailed Carrier Allocation & Binding Constraint Table */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#0f2942]">Optimised Operator Allocation & Binding Constraints</h3>
                    <p className="text-[11px] text-slate-500">
                      Displays exact proposed shifts, unit marginal value per 1% share, and tight constraint markers (MIN / MAX / FREE).
                    </p>
                  </div>
                  <StatusPill label="Sums to 100.00%" tone="green" />
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-3">Operator</th>
                        <th className="py-2.5 px-3 text-right">Out Share (Δ)</th>
                        <th className="py-2.5 px-3 text-center">Out Bound</th>
                        <th className="py-2.5 px-3 text-right">Inc Share (Δ)</th>
                        <th className="py-2.5 px-3 text-center">Inc Bound</th>
                        <th className="py-2.5 px-3 text-right">Unit Out Val/1%</th>
                        <th className="py-2.5 px-3 text-right">Revenue</th>
                        <th className="py-2.5 px-3 text-right">Cost</th>
                        <th className="py-2.5 px-3 text-right">Net Profit</th>
                        <th className="py-2.5 px-3 text-right">Margin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {optimalScen.carrierDetails.map(cd => (
                        <tr key={cd.carrierName} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-bold text-[#0f2942]">{cd.carrierName}</td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="font-bold text-blue-700">{cd.optimizedOutgoingShare.toFixed(2)}%</span>
                            <span className="block text-[10px] text-slate-500">
                              from {cd.currentOutgoingShare.toFixed(1)}% ({cd.outgoingShareDelta >= 0 ? '+' : ''}{cd.outgoingShareDelta.toFixed(1)})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <StatusPill
                              label={cd.bindingOutConstraint}
                              tone={cd.bindingOutConstraint === 'MAX' ? 'green' : cd.bindingOutConstraint === 'MIN' ? 'amber' : 'slate'}
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="font-bold text-teal-700">{cd.optimizedIncomingShare.toFixed(2)}%</span>
                            <span className="block text-[10px] text-slate-500">
                              from {cd.currentIncomingShare.toFixed(1)}% ({cd.incomingShareDelta >= 0 ? '+' : ''}{cd.incomingShareDelta.toFixed(1)})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <StatusPill
                              label={cd.bindingIncConstraint}
                              tone={cd.bindingIncConstraint === 'MAX' ? 'green' : cd.bindingIncConstraint === 'MIN' ? 'amber' : 'slate'}
                            />
                          </td>
                          <td className={`py-2.5 px-3 text-right font-semibold ${cd.unitOutProfitPerPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {fmtSignedMoney(cd.unitOutProfitPerPct, currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#0f2942]">
                            {formatCurrency(cd.totalRevenue, currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-rose-700">
                            {formatCurrency(cd.wholesaleCost, currency)}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold ${cd.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {formatCurrency(cd.netProfit, currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <StatusPill
                              label={`${cd.profitMarginPct.toFixed(2)}%`}
                              tone={cd.profitMarginPct >= 20 ? 'green' : cd.profitMarginPct >= 0 ? 'amber' : 'red'}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            </>
          )}
        </div>
      )}

      {/* TAB 2: RATE SENSITIVITY ANALYSIS */}
      {studioTab === 'sensitivity' && (
        <div className="space-y-5">
          {sensError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{sensError}</div>
          )}

          {sensResult && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard
                  title="Baseline Revenue"
                  value={formatCurrency(sensResult.baseline.totalRevenue, sensResult.currency as any)}
                  subtitle={`${country} · Current shares`}
                  icon={<DollarSign className="w-4 h-4" />}
                  iconTone="blue"
                />
                <KpiCard
                  title="Baseline Wholesale Cost"
                  value={formatCurrency(sensResult.baseline.wholesaleCost, sensResult.currency as any)}
                  subtitle="Held at constant volume"
                  icon={<Wallet className="w-4 h-4" />}
                  iconTone="red"
                />
                <KpiCard
                  title="Baseline Net Profit"
                  value={formatCurrency(sensResult.baseline.netProfit, sensResult.currency as any)}
                  subtitle={`Margin ${sensResult.baseline.profitMarginPct.toFixed(2)}%`}
                  icon={<Percent className="w-4 h-4" />}
                  iconTone={sensResult.baseline.netProfit >= 0 ? 'green' : 'red'}
                  valueTone={sensResult.baseline.netProfit >= 0 ? 'green' : 'red'}
                />
                <KpiCard
                  title="Break-Even Cost Increase"
                  value={sensResult.breakEvenCostIncreasePct !== null ? `${sensResult.breakEvenCostIncreasePct > 0 ? '+' : ''}${sensResult.breakEvenCostIncreasePct.toFixed(2)}%` : 'N/A'}
                  subtitle="Outgoing cost rise before profit = 0"
                  icon={<ShieldAlert className="w-4 h-4" />}
                  iconTone="amber"
                  valueTone={
                    sensResult.breakEvenCostIncreasePct !== null && sensResult.breakEvenCostIncreasePct < 15
                      ? 'red'
                      : 'default'
                  }
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <ChartCard
                  title="Net Profit Sensitivity Curves"
                  subtitle="Impact of ±20% shifts in Incoming Rev, Outgoing Cost, and Outgoing Rev rates"
                >
                  {sensitivityLineOption ? (
                    <ReactECharts option={sensitivityLineOption} style={{ height: 300 }} />
                  ) : (
                    <EmptyChartState title="No sensitivity curve" message="Click Run Analysis to compute curves." />
                  )}
                </ChartCard>

                <ChartCard
                  title="5×5 Combined Rate Sensitivity Heatmap"
                  subtitle={`Net Profit (${sensResult.currency}) · Incoming Rev Δ% vs Outgoing Cost Δ%`}
                >
                  {heatmapOption ? (
                    <ReactECharts option={heatmapOption} style={{ height: 300 }} />
                  ) : (
                    <EmptyChartState title="No heatmap data" message="Click Run Analysis to compute matrix." />
                  )}
                </ChartCard>
              </div>

              {/* Impact Table */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0f2942]">Rate Sensitivity Impact Table</h3>
                    <p className="text-[11px] text-slate-500">{sensResult.advisoryNotice}</p>
                  </div>
                  <div className="inline-flex bg-slate-100 p-1 rounded-lg gap-1">
                    {(
                      [
                        { id: 'cost', label: 'Outgoing Cost Δ%' },
                        { id: 'incoming', label: 'Incoming Rev Δ%' },
                        { id: 'outRev', label: 'Outgoing Rev Δ%' }
                      ] as const
                    ).map(btn => (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => setActiveCurve(btn.id)}
                        className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                          activeCurve === btn.id
                            ? 'bg-white text-blue-700 shadow-2xs'
                            : 'text-slate-600 hover:text-[#0f2942]'
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-3">Rate Shift</th>
                        <th className="py-2.5 px-3 text-right">Total Revenue</th>
                        <th className="py-2.5 px-3 text-right">Rev Impact</th>
                        <th className="py-2.5 px-3 text-right">Wholesale Cost</th>
                        <th className="py-2.5 px-3 text-right">Cost Impact</th>
                        <th className="py-2.5 px-3 text-right">Net Profit</th>
                        <th className="py-2.5 px-3 text-right">Profit Impact</th>
                        <th className="py-2.5 px-3 text-right">Margin</th>
                        <th className="py-2.5 px-3 text-right">Margin Δ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeCurveRows.map(row => (
                        <tr key={row.deltaPct} className={row.deltaPct === 0 ? 'bg-blue-50/50 font-bold' : 'hover:bg-slate-50/70'}>
                          <td className="py-2 px-3 font-bold text-[#0f2942]">
                            {row.deltaPct > 0 ? `+${row.deltaPct}%` : `${row.deltaPct}%`}
                            {row.deltaPct === 0 && <span className="ml-2 text-[10px] text-blue-700">(Base)</span>}
                          </td>
                          <td className="py-2 px-3 text-right">{formatCurrency(row.totalRevenue, sensResult.currency as any)}</td>
                          <td className={`py-2 px-3 text-right ${row.revenueImpact > 0 ? 'text-emerald-700' : row.revenueImpact < 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                            {fmtSignedMoney(row.revenueImpact, sensResult.currency)}
                          </td>
                          <td className="py-2 px-3 text-right">{formatCurrency(row.wholesaleCost, sensResult.currency as any)}</td>
                          <td className={`py-2 px-3 text-right ${row.costImpact < 0 ? 'text-emerald-700' : row.costImpact > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                            {fmtSignedMoney(row.costImpact, sensResult.currency)}
                          </td>
                          <td className={`py-2 px-3 text-right font-bold ${row.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {formatCurrency(row.netProfit, sensResult.currency as any)}
                          </td>
                          <td className={`py-2 px-3 text-right font-semibold ${row.netProfitImpact > 0 ? 'text-emerald-700' : row.netProfitImpact < 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                            {fmtSignedMoney(row.netProfitImpact, sensResult.currency)}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold">{row.profitMarginPct.toFixed(2)}%</td>
                          <td className={`py-2 px-3 text-right ${row.marginImpactPts > 0 ? 'text-emerald-700' : row.marginImpactPts < 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                            {fmtSignedPts(row.marginImpactPts)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            </>
          )}
        </div>
      )}

      {/* TAB 3: SCENARIO COMPARISON & RECOMMENDATIONS */}
      {studioTab === 'comparison' && (
        <div className="space-y-5">
          {/* Interactive Custom Proposed Sliders */}
          <SurfaceCard className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Custom Proposed Scenario Modeler</h3>
                <p className="text-[11px] text-slate-500">
                  Combine optimised traffic shares with target commercial negotiation & traffic growth assumptions to compare side-by-side.
                </p>
              </div>
              <ActionButton
                variant="secondary"
                onClick={() => {
                  setProposedIncRateDelta(0);
                  setProposedOutCostDelta(0);
                  setProposedOutRevDelta(0);
                  setProposedTrafficGrowth(0);
                }}
              >
                Reset Adjustments
              </ActionButton>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                { label: 'Incoming Rev Rate Δ%', val: proposedIncRateDelta, set: setProposedIncRateDelta, min: -25, max: 25, color: 'accent-teal-600' },
                { label: 'Outgoing Cost Rate Δ%', val: proposedOutCostDelta, set: setProposedOutCostDelta, min: -25, max: 25, color: 'accent-rose-600' },
                { label: 'Outgoing Rev Rate Δ%', val: proposedOutRevDelta, set: setProposedOutRevDelta, min: -25, max: 25, color: 'accent-blue-600' },
                { label: 'Traffic Growth Δ%', val: proposedTrafficGrowth, set: setProposedTrafficGrowth, min: -30, max: 40, color: 'accent-emerald-600' }
              ].map(s => (
                <div key={s.label} className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="flex justify-between text-xs font-semibold mb-1.5">
                    <span className="text-slate-600">{s.label}</span>
                    <span className={`font-bold tabular-nums ${s.val > 0 ? 'text-blue-700' : s.val < 0 ? 'text-rose-700' : 'text-slate-600'}`}>
                      {s.val > 0 ? `+${s.val}%` : `${s.val}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    step={1}
                    value={s.val}
                    onChange={e => s.set(Number(e.target.value))}
                    className={`w-full ${s.color}`}
                  />
                </div>
              ))}
            </div>
          </SurfaceCard>

          {/* 5 Optimisation Recommendation Cards */}
          {optResult?.recommendations && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
              {[
                {
                  title: 'Highest-Profit',
                  tone: 'green' as const,
                  icon: <Award className="w-4 h-4 text-emerald-700" />,
                  scen: optResult.recommendations.highestProfit,
                  extra: fmtSignedMoney(optResult.recommendations.highestProfit.variancesVsCurrent.netProfitDiff, currency)
                },
                {
                  title: 'Best Profit-Margin',
                  tone: 'blue' as const,
                  icon: <Percent className="w-4 h-4 text-blue-700" />,
                  scen: optResult.recommendations.bestMargin,
                  extra: `${optResult.recommendations.bestMargin.totals.profitMarginPct.toFixed(2)}% Margin`
                },
                {
                  title: 'Lowest-Cost',
                  tone: 'navy' as const,
                  icon: <Wallet className="w-4 h-4 text-[#0f2942]" />,
                  scen: optResult.recommendations.lowestCost,
                  extra: fmtSignedMoney(optResult.recommendations.lowestCost.variancesVsCurrent.costDiff, currency)
                },
                {
                  title: 'Best Revenue Opp',
                  tone: 'blue' as const,
                  icon: <TrendingUp className="w-4 h-4 text-teal-700" />,
                  scen: optResult.recommendations.bestRevenue,
                  extra: fmtSignedMoney(optResult.recommendations.bestRevenue.variancesVsCurrent.revenueDiff, currency)
                }
              ].map(card => (
                <SurfaceCard key={card.title} className="p-4 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{card.title}</span>
                      {card.icon}
                    </div>
                    <div className="text-xs font-bold text-[#0f2942] leading-snug">{card.scen.name}</div>
                    <p className="text-[10px] text-slate-500 mt-1 line-clamp-3">{card.scen.description}</p>
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1">
                    <StatusPill label={card.extra} tone={card.tone} />
                    <StatusPill label="NOT APPROVED" tone="amber" />
                  </div>
                </SurfaceCard>
              ))}

              <SurfaceCard className="p-4 flex flex-col justify-between gap-2 border-rose-200 bg-rose-50/40">
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Financial Risk Flags</span>
                    <ShieldAlert className="w-4 h-4 text-rose-600" />
                  </div>
                  {optResult.recommendations.highRiskScenarios.length === 0 ? (
                    <p className="text-xs text-emerald-700 font-semibold mt-1">
                      No critical loss, low-margin, or ≥80% concentration risks detected.
                    </p>
                  ) : (
                    <ul className="space-y-1 text-[10px] text-rose-900 mt-1">
                      {optResult.recommendations.highRiskScenarios.slice(0, 3).map(rs => (
                        <li key={rs.name}>
                          <strong>{rs.name.replace(' Allocation', '')}:</strong> {rs.risks[0]}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="pt-2 border-t border-rose-100">
                  <StatusPill
                    label={`${optResult.recommendations.highRiskScenarios.length} Flagged`}
                    tone={optResult.recommendations.highRiskScenarios.length > 0 ? 'red' : 'green'}
                  />
                </div>
              </SurfaceCard>
            </div>
          )}

          {/* Side-by-Side Comparison Matrix */}
          <SurfaceCard className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0f2942]">Side-by-Side Scenario Comparison Matrix</h3>
              <StatusPill label="All figures advisory — proposed only" tone="amber" />
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-[#0f2942]">
                    <th className="py-3 px-4">Commercial Metric</th>
                    {allComparisonScenarios.map(s => (
                      <th key={s.name} className="py-3 px-4 text-right min-w-[140px]">
                        <div>{s.name.replace(' Allocation', '')}</div>
                        <div className="text-[9px] font-semibold text-slate-400 normal-case mt-0.5">
                          {s.name === 'Current Allocation' ? 'Baseline' : 'Proposed'}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2.5 px-4 font-semibold text-slate-600">Outgoing Traffic (mins)</td>
                    {allComparisonScenarios.map(s => (
                      <td key={s.name} className="py-2.5 px-4 text-right text-blue-700 font-semibold">
                        {Math.round(s.totals.totalOutgoingTraffic).toLocaleString('en-US')}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-semibold text-slate-600">Incoming Traffic (mins)</td>
                    {allComparisonScenarios.map(s => (
                      <td key={s.name} className="py-2.5 px-4 text-right text-teal-700 font-semibold">
                        {Math.round(s.totals.totalIncomingTraffic).toLocaleString('en-US')}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-semibold text-slate-600">Total Revenue ({currency})</td>
                    {allComparisonScenarios.map(s => (
                      <td key={s.name} className="py-2.5 px-4 text-right font-bold text-[#0f2942]">
                        {formatCurrency(s.totals.totalRevenue, currency)}
                        {s.name !== 'Current Allocation' && (
                          <span className={`block text-[10px] ${s.variancesVsCurrent.revenueDiff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {fmtSignedMoney(s.variancesVsCurrent.revenueDiff, currency)}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-semibold text-slate-600">Wholesale Cost ({currency})</td>
                    {allComparisonScenarios.map(s => (
                      <td key={s.name} className="py-2.5 px-4 text-right font-bold text-rose-700">
                        {formatCurrency(s.totals.totalWholesaleCost, currency)}
                        {s.name !== 'Current Allocation' && (
                          <span className={`block text-[10px] ${s.variancesVsCurrent.costDiff <= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {fmtSignedMoney(s.variancesVsCurrent.costDiff, currency)}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr className="bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-[#0f2942]">Net Profit ({currency})</td>
                    {allComparisonScenarios.map(s => (
                      <td key={s.name} className="py-3 px-4 text-right">
                        <span className={`text-sm font-black ${s.totals.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {formatCurrency(s.totals.netProfit, currency)}
                        </span>
                        {s.name !== 'Current Allocation' && (
                          <span className={`block text-[10px] font-bold ${s.variancesVsCurrent.netProfitDiff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {fmtSignedMoney(s.variancesVsCurrent.netProfitDiff, currency)}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-semibold text-slate-600">Profit Margin %</td>
                    {allComparisonScenarios.map(s => (
                      <td key={s.name} className="py-2.5 px-4 text-right">
                        <StatusPill
                          label={`${s.totals.profitMarginPct.toFixed(2)}%`}
                          tone={s.totals.profitMarginPct >= 20 ? 'green' : s.totals.profitMarginPct >= 0 ? 'amber' : 'red'}
                        />
                        {s.name !== 'Current Allocation' && (
                          <span className={`block text-[10px] mt-0.5 ${s.variancesVsCurrent.marginPctDiff >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {fmtSignedPts(s.variancesVsCurrent.marginPctDiff)}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </SurfaceCard>

          <ChartCard
            title="Scenario Financial Comparison Chart"
            subtitle={`Visual comparison across Current, Optimised, Lowest-Cost, Balanced, and Custom Proposed (${currency})`}
          >
            {scenarioFinancialChartOption ? (
              <ReactECharts option={scenarioFinancialChartOption} style={{ height: 310 }} />
            ) : (
              <EmptyChartState title="No scenarios available" message="Run optimisation first to populate the matrix." />
            )}
          </ChartCard>
        </div>
      )}

      {/* TAB 4: SAVE, HISTORY & APPROVAL HAND-OFF */}
      {studioTab === 'governance' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <SurfaceCard className="lg:col-span-2 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#0f2942]">Save Candidate Scenario or Stage to Final Decision</h3>
                <p className="text-[11px] text-slate-500">
                  Proposed scenarios are stored separately from Approved Commercial Decisions. Upsert checks avoid duplicate scenario names.
                </p>
              </div>
              <StatusPill label="PROPOSED — NOT APPROVED" tone="amber" />
            </div>

            {govMsg && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                  govMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {govMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
                <span>{govMsg.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Candidate Scenario</label>
                <select
                  value={selectedCandidateKey}
                  onChange={e => setSelectedCandidateKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0f2942]"
                >
                  {allComparisonScenarios
                    .filter(s => s.name !== 'Current Allocation')
                    .map(s => (
                      <option key={s.name} value={s.name}>
                        {s.name} ({formatCurrency(s.totals.netProfit, currency)})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Scenario Name (Optional Override)</label>
                <input
                  type="text"
                  value={customSaveName}
                  onChange={e => setCustomSaveName(e.target.value)}
                  placeholder={`Mobily → ${country} [Optimised]`}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0f2942]"
                />
              </div>
            </div>

            {selectedCandidate && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs tabular-nums">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Revenue</span>
                  <span className="font-bold text-[#0f2942]">{formatCurrency(selectedCandidate.totals.totalRevenue, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Wholesale Cost</span>
                  <span className="font-bold text-rose-700">{formatCurrency(selectedCandidate.totals.totalWholesaleCost, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Net Profit</span>
                  <span className={`font-bold ${selectedCandidate.totals.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {formatCurrency(selectedCandidate.totals.netProfit, currency)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">Profit Margin</span>
                  <span className="font-bold text-[#0f2942]">{selectedCandidate.totals.profitMarginPct.toFixed(2)}%</span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ActionButton
                variant="primary"
                size="md"
                onClick={handleSaveCandidateSimulation}
                disabled={govBusy || !selectedCandidate}
              >
                <Save className="w-4 h-4" />
                Save Scenario (Upsert)
              </ActionButton>
              <ActionButton
                variant="secondary"
                size="md"
                onClick={handleStageToFinalScenario}
                disabled={govBusy || !selectedCandidate}
              >
                <Send className="w-4 h-4 text-blue-600" />
                Stage to Final Scenario (Unapproved)
              </ActionButton>
              {onNavigateToOperators && (
                <ActionButton
                  variant="secondary"
                  size="md"
                  onClick={() => onNavigateToOperators(country)}
                >
                  Open Final Decision & Approval
                  <ArrowRight className="w-3.5 h-3.5" />
                </ActionButton>
              )}
            </div>
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Lock className="w-4 h-4 text-[#0f2942]" />
              <h3 className="text-sm font-bold text-[#0f2942]">Governance Separation</h3>
            </div>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <span className="font-medium text-slate-600">Saved Simulations</span>
                <span className="font-bold text-[#0f2942] tabular-nums">{savedSims.filter(s => s.isSaved).length}</span>
              </div>
              <div className="flex justify-between items-center p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                <span className="font-medium text-emerald-800">Approved Decisions</span>
                <span className="font-bold text-emerald-800 tabular-nums">{approvedCount}</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Saving or staging an optimised scenario <strong>never</strong> creates or alters an Approved Decision record and <strong>never</strong> modifies live network routing or wholesale tariffs. Formal approval requires completing the review step inside <strong>Operators & Simulations → Final Decision & Approval</strong>.
              </p>
            </div>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
};

export default OptimisationEngineView;
