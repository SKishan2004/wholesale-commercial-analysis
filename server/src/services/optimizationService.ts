import Decimal from 'decimal.js';
import { calculateMultiCarrierSimulation } from '../calculation/calculationEngine';
import {
  DEFAULT_SOURCE_COUNTRY,
  DEFAULT_SOURCE_OPERATOR,
  getDefaultReportingCurrency
} from '../config/currencyConfig';
import { round2 } from './executiveAnalyticsService';

export interface CarrierConstraintInput {
  carrierName: string;
  currentOutgoingShare: number;
  currentIncomingShare: number;
  incomingRevenueRate: number;
  outgoingCostRate: number;
  minOutgoingShare?: number;
  maxOutgoingShare?: number;
  minIncomingShare?: number;
  maxIncomingShare?: number;
}

export type OptimizationObjective = 'MAX_NET_PROFIT' | 'MIN_WHOLESALE_COST' | 'BALANCED_DIVERSIFIED';

export interface TrafficOptimizationInput {
  country: string;
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingRevenueRate: number;
  currency?: string;
  objective?: OptimizationObjective;
  maxShiftPct?: number; // Optional routing-stability cap per operator (±%)
  constraintsConfigured?: boolean; // False => clearly label as theoretical commercial scenario
  carriers: CarrierConstraintInput[];
}

export interface AllocatedCarrierResult {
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

function pctDiff(base: number, next: number): number | null {
  if (base === 0) return null;
  return new Decimal(next - base).dividedBy(Math.abs(base)).times(100).toDecimalPlaces(2).toNumber();
}

/**
 * Exact globally optimal solver for separable linear allocation over a bounded simplex:
 *   maximize sum(score[i] * x[i])
 *   subject to sum(x[i]) = 100, lower[i] <= x[i] <= upper[i]
 *
 * Returns exact allocations summing to 100.00 (within 0.00 rounding via Decimal.js).
 */
function solveBoundedSimplex(
  items: { idx: number; lower: number; upper: number; score: number }[]
): {
  feasible: boolean;
  reason?: string;
  allocations: number[];
  binding: ('MIN' | 'MAX' | 'FREE')[];
} {
  const n = items.length;
  if (n === 0) {
    return { feasible: false, reason: 'At least one destination operator is required.', allocations: [], binding: [] };
  }

  for (const item of items) {
    if (item.lower < 0 || item.upper > 100 || item.lower > item.upper) {
      return {
        feasible: false,
        reason: `Invalid share bounds detected (min ${item.lower}%, max ${item.upper}%). Ensure 0 ≤ min ≤ max ≤ 100.`,
        allocations: [],
        binding: []
      };
    }
  }

  const sumLower = items.reduce((s, x) => s.plus(x.lower), new Decimal(0));
  const sumUpper = items.reduce((s, x) => s.plus(x.upper), new Decimal(0));

  if (sumLower.gt(100.0001)) {
    return {
      feasible: false,
      reason: `Infeasible constraints: minimum shares sum to ${sumLower.toDecimalPlaces(2).toNumber()}%, which exceeds 100%.`,
      allocations: [],
      binding: []
    };
  }
  if (sumUpper.lt(99.9999)) {
    return {
      feasible: false,
      reason: `Infeasible constraints: maximum shares sum to ${sumUpper.toDecimalPlaces(2).toNumber()}%, which is below 100%.`,
      allocations: [],
      binding: []
    };
  }

  const alloc = items.map(it => new Decimal(it.lower));
  let remaining = new Decimal(100).minus(sumLower);

  // Fill remaining slack in descending order of objective score (exact greedy water-filling)
  const ordered = [...items].sort((a, b) => b.score - a.score || a.idx - b.idx);
  for (const it of ordered) {
    if (remaining.lte(0)) break;
    const headroom = new Decimal(it.upper).minus(it.lower);
    const add = Decimal.min(headroom, remaining);
    alloc[it.idx] = alloc[it.idx].plus(add);
    remaining = remaining.minus(add);
  }

  const rounded = alloc.map(v => v.toDecimalPlaces(2).toNumber());
  // Fix tiny 0.01 rounding residual on last non-tight item (or first item with headroom)
  const residual = new Decimal(100).minus(rounded.reduce((s, v) => s.plus(v), new Decimal(0)));
  if (!residual.isZero()) {
    for (const it of ordered) {
      const candidate = new Decimal(rounded[it.idx]).plus(residual);
      if (candidate.gte(it.lower) && candidate.lte(it.upper)) {
        rounded[it.idx] = candidate.toDecimalPlaces(2).toNumber();
        break;
      }
    }
  }

  const binding: ('MIN' | 'MAX' | 'FREE')[] = items.map((it, i) => {
    const v = rounded[i];
    if (Math.abs(v - it.lower) < 0.005 && Math.abs(v - it.upper) >= 0.005) return 'MIN';
    if (Math.abs(v - it.upper) < 0.005 && Math.abs(v - it.lower) >= 0.005) return 'MAX';
    return 'FREE';
  });

  return { feasible: true, allocations: rounded, binding };
}

function buildEffectiveBounds(c: CarrierConstraintInput, maxShiftPct?: number) {
  let minOut = Math.max(0, Math.min(100, c.minOutgoingShare ?? 0));
  let maxOut = Math.max(0, Math.min(100, c.maxOutgoingShare ?? 100));
  let minInc = Math.max(0, Math.min(100, c.minIncomingShare ?? 0));
  let maxInc = Math.max(0, Math.min(100, c.maxIncomingShare ?? 100));

  if (maxShiftPct !== undefined && maxShiftPct >= 0 && maxShiftPct <= 100) {
    minOut = Math.max(minOut, c.currentOutgoingShare - maxShiftPct);
    maxOut = Math.min(maxOut, c.currentOutgoingShare + maxShiftPct);
    minInc = Math.max(minInc, c.currentIncomingShare - maxShiftPct);
    maxInc = Math.min(maxInc, c.currentIncomingShare + maxShiftPct);
  }

  return {
    minOut: round2(minOut),
    maxOut: round2(maxOut),
    minInc: round2(minInc),
    maxInc: round2(maxInc)
  };
}

function buildScenarioResult(
  name: string,
  description: string,
  input: TrafficOptimizationInput,
  outShares: number[],
  incShares: number[],
  currentTotals: ReturnType<typeof calculateMultiCarrierSimulation>['totals'],
  outBinding?: ('MIN' | 'MAX' | 'FREE')[],
  incBinding?: ('MIN' | 'MAX' | 'FREE')[],
  boundsList?: ReturnType<typeof buildEffectiveBounds>[]
) {
  const sim = calculateMultiCarrierSimulation({
    name,
    description,
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    destinationCountry: input.country,
    outgoingMinutes: input.outgoingMinutes,
    incomingMinutes: input.incomingMinutes,
    outgoingRevenueRate: input.outgoingRevenueRate,
    carriers: input.carriers.map((c, idx) => ({
      carrierName: c.carrierName,
      outgoingShare: outShares[idx],
      incomingShare: incShares[idx],
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingCostRate: c.outgoingCostRate
    }))
  });

  const carrierDetails: AllocatedCarrierResult[] = input.carriers.map((c, idx) => {
    const cr = sim.carrierResults[idx];
    const b = boundsList ? boundsList[idx] : buildEffectiveBounds(c, input.maxShiftPct);
    const unitOutProfitPerPct = new Decimal(input.outgoingMinutes)
      .dividedBy(100)
      .times(new Decimal(input.outgoingRevenueRate).minus(c.outgoingCostRate))
      .toDecimalPlaces(2)
      .toNumber();
    const unitIncRevenuePerPct = new Decimal(input.incomingMinutes)
      .dividedBy(100)
      .times(c.incomingRevenueRate)
      .toDecimalPlaces(2)
      .toNumber();

    return {
      carrierName: c.carrierName,
      currentOutgoingShare: round2(c.currentOutgoingShare),
      optimizedOutgoingShare: round2(outShares[idx]),
      outgoingShareDelta: round2(outShares[idx] - c.currentOutgoingShare),
      currentIncomingShare: round2(c.currentIncomingShare),
      optimizedIncomingShare: round2(incShares[idx]),
      incomingShareDelta: round2(incShares[idx] - c.currentIncomingShare),
      effectiveMinOut: b.minOut,
      effectiveMaxOut: b.maxOut,
      effectiveMinInc: b.minInc,
      effectiveMaxInc: b.maxInc,
      bindingOutConstraint: outBinding ? outBinding[idx] : 'FREE',
      bindingIncConstraint: incBinding ? incBinding[idx] : 'FREE',
      unitOutProfitPerPct,
      unitIncRevenuePerPct,
      calculatedOutgoingTraffic: Math.round(cr.calculatedOutgoingTraffic),
      calculatedIncomingTraffic: Math.round(cr.calculatedIncomingTraffic),
      totalRevenue: round2(cr.totalRevenue),
      wholesaleCost: round2(cr.wholesaleCost),
      netProfit: round2(cr.netProfit),
      profitMarginPct: round2(cr.profitMarginPct)
    };
  });

  const maxOutConcentration = Math.max(0, ...outShares);
  const risks: string[] = [];
  if (sim.totals.netProfit < 0) risks.push('Negative net profit under proposed allocation.');
  if (sim.totals.totalRevenue > 0 && sim.totals.profitMarginPct < 10) {
    risks.push(`Low profit margin (${sim.totals.profitMarginPct.toFixed(2)}% < 10% threshold).`);
  }
  if (!sim.validation.isOutgoingShare100) {
    risks.push(`Outgoing share total is ${sim.validation.totalOutgoingSharePct}% (expected 100%).`);
  }
  if (!sim.validation.isIncomingShare100) {
    risks.push(`Incoming share total is ${sim.validation.totalIncomingSharePct}% (expected 100%).`);
  }
  if (input.carriers.length >= 2 && maxOutConcentration >= 80) {
    risks.push(`High concentration risk: single operator holds ${maxOutConcentration.toFixed(1)}% of outgoing traffic.`);
  }

  return {
    name,
    description,
    validation: sim.validation,
    totals: sim.totals,
    carrierDetails,
    variancesVsCurrent: {
      revenueDiff: round2(sim.totals.totalRevenue - currentTotals.totalRevenue),
      revenueDiffPct: pctDiff(currentTotals.totalRevenue, sim.totals.totalRevenue),
      costDiff: round2(sim.totals.totalWholesaleCost - currentTotals.totalWholesaleCost),
      costDiffPct: pctDiff(currentTotals.totalWholesaleCost, sim.totals.totalWholesaleCost),
      netProfitDiff: round2(sim.totals.netProfit - currentTotals.netProfit),
      netProfitDiffPct: pctDiff(currentTotals.netProfit, sim.totals.netProfit),
      marginPctDiff: round2(sim.totals.profitMarginPct - currentTotals.profitMarginPct)
    },
    risks
  };
}

export function optimizeTrafficDistribution(input: TrafficOptimizationInput) {
  const currency = input.currency || getDefaultReportingCurrency();
  const isTheoretical = !input.constraintsConfigured;

  // Compute baseline current scenario using existing engine
  const currentSim = calculateMultiCarrierSimulation({
    name: 'Current Allocation',
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    destinationCountry: input.country,
    outgoingMinutes: input.outgoingMinutes,
    incomingMinutes: input.incomingMinutes,
    outgoingRevenueRate: input.outgoingRevenueRate,
    carriers: input.carriers.map(c => ({
      carrierName: c.carrierName,
      outgoingShare: c.currentOutgoingShare,
      incomingShare: c.currentIncomingShare,
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingCostRate: c.outgoingCostRate
    }))
  });

  const boundsList = input.carriers.map(c => buildEffectiveBounds(c, input.maxShiftPct));
  const currentOutShares = input.carriers.map(c => c.currentOutgoingShare);
  const currentIncShares = input.carriers.map(c => c.currentIncomingShare);

  // 1. Constrained Optimal (Max Net Profit)
  const outProfitItems = input.carriers.map((c, idx) => ({
    idx,
    lower: boundsList[idx].minOut,
    upper: boundsList[idx].maxOut,
    // Higher outgoingRevenueRate - outgoingCostRate = higher profit per outgoing minute
    score: input.outgoingRevenueRate - c.outgoingCostRate
  }));
  const incProfitItems = input.carriers.map((c, idx) => ({
    idx,
    lower: boundsList[idx].minInc,
    upper: boundsList[idx].maxInc,
    score: c.incomingRevenueRate
  }));

  const optOutSol = solveBoundedSimplex(outProfitItems);
  const optIncSol = solveBoundedSimplex(incProfitItems);

  if (!optOutSol.feasible || !optIncSol.feasible) {
    return {
      feasible: false,
      reason: !optOutSol.feasible ? `Outgoing: ${optOutSol.reason}` : `Incoming: ${optIncSol.reason}`,
      isTheoreticalScenario: isTheoretical,
      advisoryOnly: true,
      currency,
      country: input.country,
      sourceOperator: DEFAULT_SOURCE_OPERATOR,
      sourceCountry: DEFAULT_SOURCE_COUNTRY
    };
  }

  // 2. Lowest-Cost Allocation (minimizes outgoing wholesale cost within constraints; incoming keeps profit-optimal or current)
  const outMinCostItems = input.carriers.map((c, idx) => ({
    idx,
    lower: boundsList[idx].minOut,
    upper: boundsList[idx].maxOut,
    score: -c.outgoingCostRate
  }));
  const lowCostOutSol = solveBoundedSimplex(outMinCostItems);

  // 3. Balanced / Diversified Allocation (caps any single operator at max(60%, ceil(100/n)+15%) when feasible)
  const n = input.carriers.length;
  const diversificationCap = n >= 2 ? Math.min(60, Math.ceil(100 / n) + 15) : 100;
  const balOutItems = input.carriers.map((c, idx) => ({
    idx,
    lower: boundsList[idx].minOut,
    upper: Math.min(boundsList[idx].maxOut, Math.max(boundsList[idx].minOut, diversificationCap)),
    score: input.outgoingRevenueRate - c.outgoingCostRate
  }));
  const balIncItems = input.carriers.map((c, idx) => ({
    idx,
    lower: boundsList[idx].minInc,
    upper: Math.min(boundsList[idx].maxInc, Math.max(boundsList[idx].minInc, diversificationCap)),
    score: c.incomingRevenueRate
  }));
  const balOutSol = solveBoundedSimplex(balOutItems);
  const balIncSol = solveBoundedSimplex(balIncItems);

  const currentScenario = buildScenarioResult(
    'Current Allocation',
    'Baseline destination operator shares and commercial rates.',
    input,
    currentOutShares,
    currentIncShares,
    currentSim.totals,
    undefined,
    undefined,
    boundsList
  );

  const optimalScenario = buildScenarioResult(
    'Optimised Allocation (Max Net Profit)',
    isTheoretical
      ? 'Theoretical globally optimal allocation subject to configured min/max share & shift bounds (no live OSS routing constraints loaded).'
      : 'Globally optimal allocation honoring configured contractual and routing share constraints.',
    input,
    optOutSol.allocations,
    optIncSol.allocations,
    currentSim.totals,
    optOutSol.binding,
    optIncSol.binding,
    boundsList
  );

  const lowestCostScenario = buildScenarioResult(
    'Lowest-Cost Allocation',
    'Minimizes outgoing wholesale cost while keeping incoming shares aligned to revenue-optimal bounds.',
    input,
    lowCostOutSol.feasible ? lowCostOutSol.allocations : optOutSol.allocations,
    optIncSol.allocations,
    currentSim.totals,
    lowCostOutSol.feasible ? lowCostOutSol.binding : optOutSol.binding,
    optIncSol.binding,
    boundsList
  );

  const balancedScenario =
    balOutSol.feasible && balIncSol.feasible
      ? buildScenarioResult(
          'Balanced Diversified Allocation',
          `Reduces concentration risk by capping individual operator share at ≤ ${diversificationCap}% within user constraints.`,
          input,
          balOutSol.allocations,
          balIncSol.allocations,
          currentSim.totals,
          balOutSol.binding,
          balIncSol.binding,
          boundsList
        )
      : null;

  const scenarios = [
    currentScenario,
    optimalScenario,
    lowestCostScenario,
    ...(balancedScenario ? [balancedScenario] : [])
  ];

  // Build concise optimization recommendations
  const byProfit = [...scenarios].sort((a, b) => b.totals.netProfit - a.totals.netProfit);
  const byMargin = [...scenarios].sort((a, b) => b.totals.profitMarginPct - a.totals.profitMarginPct);
  const byCost = [...scenarios].sort((a, b) => a.totals.totalWholesaleCost - b.totals.totalWholesaleCost);
  const byRev = [...scenarios].sort((a, b) => b.totals.totalRevenue - a.totals.totalRevenue);
  const highRisk = scenarios.filter(s => s.risks.length > 0);

  const shiftsExplanation = optimalScenario.carrierDetails
    .filter(c => Math.abs(c.outgoingShareDelta) >= 0.5 || Math.abs(c.incomingShareDelta) >= 0.5)
    .map(
      c =>
        `${c.carrierName}: out ${c.outgoingShareDelta >= 0 ? '+' : ''}${c.outgoingShareDelta.toFixed(1)} pts, inc ${c.incomingShareDelta >= 0 ? '+' : ''}${c.incomingShareDelta.toFixed(1)} pts`
    );

  const explanation =
    optimalScenario.variancesVsCurrent.netProfitDiff > 0
      ? `Reallocating shares within the specified bounds increases Net Profit by ${currency} ${optimalScenario.variancesVsCurrent.netProfitDiff.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${optimalScenario.variancesVsCurrent.marginPctDiff >= 0 ? '+' : ''}${optimalScenario.variancesVsCurrent.marginPctDiff.toFixed(2)} pts margin). Key shifts: ${shiftsExplanation.join('; ') || 'minimal adjustment'}.`
      : 'Current allocation already achieves the maximum feasible net profit under the active min/max share and shift bounds.';

  return {
    feasible: true,
    isTheoreticalScenario: isTheoretical,
    statusLabel: 'PROPOSED — NOT APPROVED',
    advisoryOnly: true,
    methodology: 'Exact Bounded-Simplex Linear Optimization (Decimal.js Greedy Water-Filling)',
    currency,
    country: input.country,
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    sourceCountry: DEFAULT_SOURCE_COUNTRY,
    explanation,
    scenarios,
    recommendations: {
      highestProfit: byProfit[0],
      bestMargin: byMargin[0],
      lowestCost: byCost[0],
      bestRevenue: byRev[0],
      highRiskScenarios: highRisk
    },
    constraintsNotice: isTheoretical
      ? 'Actual contractual, capacity, and network routing constraints are not loaded from a live OSS/BSS source. Results represent a theoretical commercial scenario based solely on the bounds entered above.'
      : 'Evaluated against user-configured contractual min/max share and routing-shift constraints. Live network routing is never modified automatically.'
  };
}

export interface RateSensitivityInput {
  country: string;
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingRevenueRate: number;
  currency?: string;
  carriers: {
    carrierName: string;
    outgoingShare: number;
    incomingShare: number;
    incomingRevenueRate: number;
    outgoingCostRate: number;
  }[];
  deltasPct?: number[]; // Defaults to [-20, -15, -10, -5, 0, 5, 10, 15, 20]
}

export function analyzeRateSensitivity(input: RateSensitivityInput) {
  const currency = input.currency || getDefaultReportingCurrency();
  const deltas = input.deltasPct && input.deltasPct.length > 0 ? input.deltasPct : [-20, -15, -10, -5, 0, 5, 10, 15, 20];

  const evalWithDeltas = (incRevDeltaPct: number, outCostDeltaPct: number, outRevDeltaPct: number) => {
    const incFactor = 1 + incRevDeltaPct / 100;
    const costFactor = 1 + outCostDeltaPct / 100;
    const outRevFactor = 1 + outRevDeltaPct / 100;

    const sim = calculateMultiCarrierSimulation({
      name: 'Sensitivity Run',
      sourceOperator: DEFAULT_SOURCE_OPERATOR,
      destinationCountry: input.country,
      outgoingMinutes: input.outgoingMinutes,
      incomingMinutes: input.incomingMinutes,
      outgoingRevenueRate: Math.max(0, new Decimal(input.outgoingRevenueRate).times(outRevFactor).toNumber()),
      carriers: input.carriers.map(c => ({
        carrierName: c.carrierName,
        outgoingShare: c.outgoingShare,
        incomingShare: c.incomingShare,
        incomingRevenueRate: Math.max(0, new Decimal(c.incomingRevenueRate).times(incFactor).toNumber()),
        outgoingCostRate: Math.max(0, new Decimal(c.outgoingCostRate).times(costFactor).toNumber())
      }))
    });
    return sim.totals;
  };

  const baseline = evalWithDeltas(0, 0, 0);

  const mapRow = (deltaPct: number, t: ReturnType<typeof evalWithDeltas>) => ({
    deltaPct,
    totalRevenue: round2(t.totalRevenue),
    wholesaleCost: round2(t.totalWholesaleCost),
    netProfit: round2(t.netProfit),
    profitMarginPct: round2(t.profitMarginPct),
    revenueImpact: round2(t.totalRevenue - baseline.totalRevenue),
    costImpact: round2(t.totalWholesaleCost - baseline.totalWholesaleCost),
    netProfitImpact: round2(t.netProfit - baseline.netProfit),
    marginImpactPts: round2(t.profitMarginPct - baseline.profitMarginPct)
  });

  const incomingRateCurve = deltas.map(d => mapRow(d, evalWithDeltas(d, 0, 0)));
  const outgoingCostCurve = deltas.map(d => mapRow(d, evalWithDeltas(0, d, 0)));
  const outgoingRevenueCurve = deltas.map(d => mapRow(d, evalWithDeltas(0, 0, d)));

  // Combined 5x5 heatmap matrix: incoming rev rate Δ% vs outgoing cost rate Δ%
  const matrixSteps = [-20, -10, 0, 10, 20];
  const combinedMatrix = matrixSteps.map(incD =>
    matrixSteps.map(costD => {
      const t = evalWithDeltas(incD, costD, 0);
      return {
        incomingDeltaPct: incD,
        outgoingCostDeltaPct: costD,
        netProfit: round2(t.netProfit),
        profitMarginPct: round2(t.profitMarginPct),
        netProfitImpact: round2(t.netProfit - baseline.netProfit)
      };
    })
  );

  // Break-even outgoing cost rate increase % (when Net Profit falls to 0)
  const breakEvenCostIncreasePct =
    baseline.totalWholesaleCost > 0
      ? round2((baseline.netProfit / baseline.totalWholesaleCost) * 100)
      : null;

  return {
    country: input.country,
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    currency,
    baseline: {
      totalRevenue: round2(baseline.totalRevenue),
      wholesaleCost: round2(baseline.totalWholesaleCost),
      netProfit: round2(baseline.netProfit),
      profitMarginPct: round2(baseline.profitMarginPct)
    },
    deltasPct: deltas,
    incomingRateCurve,
    outgoingCostCurve,
    outgoingRevenueCurve,
    matrixSteps,
    combinedMatrix,
    breakEvenCostIncreasePct,
    advisoryNotice:
      'Rate sensitivity curves hold traffic volumes and shares constant using existing calculationEngine.ts formulas. No live rates are modified.'
  };
}
