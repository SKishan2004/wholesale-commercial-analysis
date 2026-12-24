import Decimal from 'decimal.js';
import ExcelJS from 'exceljs';
import { prisma } from '../db/prismaClient';
import {
  DEFAULT_SOURCE_COUNTRY,
  DEFAULT_SOURCE_OPERATOR,
  getDefaultReportingCurrency
} from '../config/currencyConfig';
import { getDemoShowcaseRecords } from './demoShowcaseDataset';
import { matchesText, round2 } from './executiveAnalyticsService';
import { TrafficDirectionFilter } from './trafficRevenueAnalyticsService';

export type ForecastDataMode = 'actual_records' | 'demo_sample';
export type ForecastHorizonMonths = 3 | 6 | 12;
export type ForecastModelChoice =
  | 'auto'
  | 'moving_average'
  | 'exponential_smoothing'
  | 'linear_trend'
  | 'seasonal';
export type ForecastScenario = 'conservative' | 'base' | 'optimistic';

export type OpportunityCategory =
  | 'GROWING_TRAFFIC_COUNTRY'
  | 'IMPROVING_PROFITABILITY_OPERATOR'
  | 'HIGH_TRAFFIC_LOW_REVENUE'
  | 'HIGH_WHOLESALE_COST'
  | 'DECLINING_MARGIN'
  | 'TRAFFIC_CONCENTRATION'
  | 'REVENUE_IMPROVEMENT'
  | 'RATE_REVIEW_REQUIRED';

export type OpportunityPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export const OPPORTUNITY_LABELS: Record<OpportunityCategory, string> = {
  GROWING_TRAFFIC_COUNTRY: 'Increasing Country Traffic',
  IMPROVING_PROFITABILITY_OPERATOR: 'Improving Operator Profitability',
  HIGH_TRAFFIC_LOW_REVENUE: 'High Traffic / Low Revenue Share',
  HIGH_WHOLESALE_COST: 'High Wholesale Cost',
  DECLINING_MARGIN: 'Declining Margin',
  TRAFFIC_CONCENTRATION: 'Significant Traffic Concentration',
  REVENUE_IMPROVEMENT: 'Revenue Improvement Opportunity',
  RATE_REVIEW_REQUIRED: 'Commercial Rate Review'
};

export interface ForecastQueryParams {
  mode?: ForecastDataMode;
  country?: string;
  operator?: string;
  direction?: TrafficDirectionFilter;
  horizon?: ForecastHorizonMonths;
  model?: ForecastModelChoice;
  scenario?: ForecastScenario;
}

interface RawHistoryRow {
  period: string; // YYYY-MM
  country: string;
  operator: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  incomingRevenue: number;
  subscriberRevenue: number;
  wholesaleCost: number;
  currency: string;
}

export interface SeriesForecastPoint {
  period: string;
  segment: 'HISTORICAL' | 'FORECAST';
  incomingMinutes: number;
  outgoingMinutes: number;
  totalMinutes: number;
  incomingLower80: number | null;
  incomingUpper80: number | null;
  outgoingLower80: number | null;
  outgoingUpper80: number | null;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  revenueLower80: number | null;
  revenueUpper80: number | null;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

export interface CommercialOpportunityItem {
  id: string;
  ruleId: string;
  country: string;
  operator: string;
  category: OpportunityCategory;
  categoryLabel: string;
  priority: OpportunityPriority;
  supportingMetrics: { label: string; value: string }[];
  potentialImpact: string;
  recommendedAction: string;
  evidence: string;
  provenance: 'ACTUAL' | 'SAMPLE';
}

const SCENARIO_MULTIPLIER: Record<ForecastScenario, number> = {
  conservative: 0.65,
  base: 1.0,
  optimistic: 1.25
};

const SCENARIO_LABELS: Record<ForecastScenario, string> = {
  conservative: 'Conservative (0.65× trend damping)',
  base: 'Base (1.00× modeled trend)',
  optimistic: 'Optimistic (1.25× trend momentum)'
};

function addMonths(period: string, count: number): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + count, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function pctChange(from: number, to: number): number | null {
  if (from === 0) return null;
  return new Decimal(to - from).dividedBy(Math.abs(from)).times(100).toDecimalPlaces(2).toNumber();
}

function resolveModel(requested: ForecastModelChoice, periodCount: number): {
  modelUsed: Exclude<ForecastModelChoice, 'auto'> | 'none';
  fallbackNote: string | null;
} {
  if (periodCount < 3) {
    return { modelUsed: 'none', fallbackNote: 'Fewer than 3 historical periods available.' };
  }
  if (requested === 'auto') {
    if (periodCount >= 12) return { modelUsed: 'seasonal', fallbackNote: null };
    if (periodCount >= 6) return { modelUsed: 'exponential_smoothing', fallbackNote: null };
    return { modelUsed: 'moving_average', fallbackNote: null };
  }
  if (requested === 'seasonal' && periodCount < 12) {
    return {
      modelUsed: 'exponential_smoothing',
      fallbackNote: `Seasonal model requires ≥ 12 monthly periods (${periodCount} available). Fell back to Holt damped exponential smoothing.`
    };
  }
  return { modelUsed: requested, fallbackNote: null };
}

function computeStats(actual: number[], fitted: number[]) {
  if (actual.length === 0 || actual.length !== fitted.length) {
    return { mae: null, mape: null, stdError: 0 };
  }
  let absSum = 0;
  let apeSum = 0;
  let apeCount = 0;
  let sqSum = 0;
  for (let i = 0; i < actual.length; i++) {
    const err = actual[i] - fitted[i];
    absSum += Math.abs(err);
    sqSum += err * err;
    if (actual[i] !== 0) {
      apeSum += Math.abs(err / actual[i]) * 100;
      apeCount++;
    }
  }
  const n = actual.length;
  const dof = Math.max(1, n - 2);
  return {
    mae: round2(absSum / n),
    mape: apeCount > 0 ? round2(apeSum / apeCount) : null,
    stdError: Math.sqrt(sqSum / dof)
  };
}

/**
 * Projects a single non-negative numeric time series using the selected statistical method.
 * Includes conservative damping and widens 80% uncertainty band with sqrt(horizonStep).
 */
function forecastNumericSeries(
  values: number[],
  horizon: number,
  model: Exclude<ForecastModelChoice, 'auto'> | 'none',
  scenario: ForecastScenario
): {
  forecasts: number[];
  lower80: number[];
  upper80: number[];
  mae: number | null;
  mape: number | null;
  stdError: number;
} {
  const n = values.length;
  if (n === 0 || model === 'none') {
    return { forecasts: [], lower80: [], upper80: [], mae: null, mape: null, stdError: 0 };
  }

  const mult = SCENARIO_MULTIPLIER[scenario];
  const fitted: number[] = [];
  const rawForecasts: number[] = [];

  if (model === 'moving_average') {
    const window = Math.min(3, n);
    for (let i = 0; i < n; i++) {
      const start = Math.max(0, i - window);
      const slice = i === 0 ? [values[0]] : values.slice(start, i);
      fitted.push(slice.reduce((a, b) => a + b, 0) / slice.length);
    }
    const tail = values.slice(n - window);
    const baseMean = tail.reduce((a, b) => a + b, 0) / tail.length;
    const stepGrowth = n >= 2 ? (values[n - 1] - values[n - 2]) * 0.25 : 0;
    let damp = 1;
    let prev = baseMean;
    for (let h = 1; h <= horizon; h++) {
      damp *= 0.85;
      const next = Math.max(0, prev + stepGrowth * damp * mult * (scenario === 'base' ? 0.5 : 1));
      rawForecasts.push(next);
      prev = next;
    }
  } else if (model === 'linear_trend') {
    // Ordinary Least Squares simple linear regression
    const meanX = (n - 1) / 2;
    const meanY = values.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (i - meanX) * (values[i] - meanY);
      den += (i - meanX) * (i - meanX);
    }
    const slope = den === 0 ? 0 : num / den;
    const intercept = meanY - slope * meanX;
    for (let i = 0; i < n; i++) {
      fitted.push(Math.max(0, intercept + slope * i));
    }
    const lastFit = intercept + slope * (n - 1);
    for (let h = 1; h <= horizon; h++) {
      rawForecasts.push(Math.max(0, lastFit + slope * h * mult));
    }
  } else if (model === 'exponential_smoothing') {
    // Holt Damped Double Exponential Smoothing (alpha=0.55, beta=0.25, phi=0.90)
    const alpha = 0.55;
    const beta = 0.25;
    const phi = 0.9;
    let level = values[0];
    let trend = n >= 2 ? values[1] - values[0] : 0;
    fitted.push(level);
    for (let i = 1; i < n; i++) {
      const prevLevel = level;
      fitted.push(Math.max(0, prevLevel + phi * trend));
      level = alpha * values[i] + (1 - alpha) * (prevLevel + phi * trend);
      trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
    }
    let phiSum = 0;
    for (let h = 1; h <= horizon; h++) {
      phiSum += Math.pow(phi, h);
      rawForecasts.push(Math.max(0, level + phiSum * trend * mult));
    }
  } else {
    // Seasonal multiplicative index over 12 months (only activated when n >= 12)
    const periodLen = 12;
    const overallMean = values.reduce((a, b) => a + b, 0) / n || 1;
    const indices: number[] = [];
    for (let s = 0; s < periodLen; s++) {
      const bucket: number[] = [];
      for (let i = s; i < n; i += periodLen) bucket.push(values[i]);
      const m = bucket.length > 0 ? bucket.reduce((a, b) => a + b, 0) / bucket.length : overallMean;
      indices.push(overallMean > 0 ? m / overallMean : 1);
    }
    const deseasonalized = values.map((v, i) => (indices[i % periodLen] > 0 ? v / indices[i % periodLen] : v));
    const trendRes = forecastNumericSeries(deseasonalized, horizon, 'linear_trend', scenario);
    for (let i = 0; i < n; i++) {
      // Smooth fitted value
      fitted.push(Math.max(0, deseasonalized[i] * indices[i % periodLen]));
    }
    for (let h = 1; h <= horizon; h++) {
      const idx = indices[(n + h - 1) % periodLen];
      rawForecasts.push(Math.max(0, trendRes.forecasts[h - 1] * idx));
    }
  }

  // Evaluate residual error excluding index 0 warmup
  const evalActual = n > 2 ? values.slice(1) : values;
  const evalFitted = n > 2 ? fitted.slice(1) : fitted;
  const { mae, mape, stdError } = computeStats(evalActual, evalFitted);
  // 80% normal z = 1.28; widen conservatively with sqrt(h) and apply floor of 3% volatility when fit is near-linear
  const z80 = 1.28;
  const lastVal = values[n - 1] || 0;
  const effectiveStd = Math.max(stdError, lastVal * 0.025);

  const forecasts = rawForecasts.map(v => Math.max(0, Math.round(v)));
  const lower80 = rawForecasts.map((v, idx) => Math.max(0, Math.round(v - z80 * effectiveStd * Math.sqrt(idx + 1))));
  const upper80 = rawForecasts.map((v, idx) => Math.max(0, Math.round(v + z80 * effectiveStd * Math.sqrt(idx + 1))));

  return { forecasts, lower80, upper80, mae, mape, stdError: round2(effectiveStd) };
}

function modelLabel(model: Exclude<ForecastModelChoice, 'auto'> | 'none'): string {
  switch (model) {
    case 'moving_average':
      return 'Moving Average (3-Period Window)';
    case 'exponential_smoothing':
      return 'Holt Damped Exponential Smoothing (α=0.55, β=0.25, φ=0.90)';
    case 'linear_trend':
      return 'OLS Linear Trend Regression';
    case 'seasonal':
      return 'Multiplicative Seasonal Index (12-Month) + Linear Trend';
    default:
      return 'None — Insufficient Historical Data';
  }
}

function reliabilityBand(periodCount: number, mape: number | null, isDemoData: boolean): {
  level: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNAVAILABLE';
  note: string;
} {
  if (periodCount < 3) {
    return { level: 'UNAVAILABLE', note: 'Minimum 3 consecutive historical periods required.' };
  }
  if (isDemoData) {
    return {
      level: 'LOW',
      note: 'Demonstration showcase dataset only — in-sample backtest does not measure real-world Mobily forecast accuracy.'
    };
  }
  if (periodCount >= 12 && mape !== null && mape <= 10) {
    return { level: 'HIGH', note: `In-sample MAPE ${mape.toFixed(1)}% across ${periodCount} periods (validate out-of-sample before budgeting).` };
  }
  if (periodCount >= 6 && mape !== null && mape <= 20) {
    return { level: 'MEDIUM', note: `In-sample MAPE ${mape.toFixed(1)}% across ${periodCount} periods (moderate historical depth).` };
  }
  return {
    level: 'LOW',
    note: `Only ${periodCount} historical periods available${mape !== null ? ` (in-sample MAPE ${mape.toFixed(1)}%)` : ''}. Collect 12+ months for stronger reliability.`
  };
}

async function loadRawHistory(mode: ForecastDataMode, defaultCurrency: string): Promise<{
  rows: RawHistoryRow[];
  currencyBreakdown: { currency: string; recordCount: number }[];
  lastUpdated: string | null;
}> {
  if (mode === 'demo_sample') {
    const demo = getDemoShowcaseRecords();
    const rows: RawHistoryRow[] = demo.map(r => ({
      period: r.period,
      country: r.country,
      operator: r.operator,
      incomingMinutes: r.incomingMinutes,
      outgoingMinutes: r.outgoingMinutes,
      incomingRevenue: round2(new Decimal(r.incomingMinutes).times(r.incomingRevenueRate)),
      subscriberRevenue: round2(new Decimal(r.outgoingMinutes).times(r.outgoingRevenueRate)),
      wholesaleCost: round2(new Decimal(r.outgoingMinutes).times(r.outgoingCostRate)),
      currency: defaultCurrency
    }));
    return {
      rows,
      currencyBreakdown: [{ currency: defaultCurrency, recordCount: rows.length }],
      lastUpdated: null
    };
  }

  const dbRows = await prisma.trafficCommercialRecord.findMany({
    where: { isLatest: true },
    include: { country: true, operator: true },
    orderBy: { recordDate: 'asc' }
  });

  const currCounts = new Map<string, number>();
  let latestMs = 0;
  const rows: RawHistoryRow[] = dbRows.map(r => {
    currCounts.set(r.currency, (currCounts.get(r.currency) || 0) + 1);
    if (r.updatedAt.getTime() > latestMs) latestMs = r.updatedAt.getTime();
    return {
      period: `${r.year}-${String(r.month).padStart(2, '0')}`,
      country: r.country.name.toUpperCase(),
      operator: r.operator.name,
      incomingMinutes: Math.round(r.calculatedIncomingTraffic),
      outgoingMinutes: Math.round(r.calculatedOutgoingTraffic),
      incomingRevenue: round2(r.incomingRevenue),
      subscriberRevenue: round2(r.subscriberRevenue),
      wholesaleCost: round2(r.wholesaleCost),
      currency: r.currency
    };
  });

  return {
    rows,
    currencyBreakdown: Array.from(currCounts.entries()).map(([currency, recordCount]) => ({
      currency,
      recordCount
    })),
    lastUpdated: latestMs > 0 ? new Date(latestMs).toISOString() : null
  };
}

function buildEntityOpportunities(params: {
  rows: RawHistoryRow[];
  periods: string[];
  model: Exclude<ForecastModelChoice, 'auto'> | 'none';
  horizon: number;
  scenario: ForecastScenario;
  direction: TrafficDirectionFilter;
  currency: string;
  provenance: 'ACTUAL' | 'SAMPLE';
}): CommercialOpportunityItem[] {
  const { rows, periods, model, horizon, scenario, direction, currency, provenance } = params;
  if (rows.length === 0 || periods.length === 0) return [];

  const fmtCurr = (v: number) =>
    `${currency} ${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const latestPeriod = periods[periods.length - 1];
  const firstPeriod = periods[0];

  // Roll up per operator per period
  const opByPeriod = new Map<
    string,
    {
      country: string;
      operator: string;
      byPeriod: Map<string, { inc: number; out: number; incRev: number; subRev: number; cost: number }>;
    }
  >();
  const countryByPeriod = new Map<
    string,
    Map<string, { inc: number; out: number; rev: number; cost: number }>
  >();

  for (const r of rows) {
    const inc = direction === 'OUTGOING' ? 0 : r.incomingMinutes;
    const out = direction === 'INCOMING' ? 0 : r.outgoingMinutes;
    const incRev = direction === 'OUTGOING' ? 0 : r.incomingRevenue;
    const subRev = direction === 'INCOMING' ? 0 : r.subscriberRevenue;
    const cost = direction === 'INCOMING' ? 0 : r.wholesaleCost;

    const opKey = `${r.country}::${r.operator}`;
    if (!opByPeriod.has(opKey)) {
      opByPeriod.set(opKey, { country: r.country, operator: r.operator, byPeriod: new Map() });
    }
    const opP = opByPeriod.get(opKey)!.byPeriod;
    const curOp = opP.get(r.period) || { inc: 0, out: 0, incRev: 0, subRev: 0, cost: 0 };
    curOp.inc += inc;
    curOp.out += out;
    curOp.incRev += incRev;
    curOp.subRev += subRev;
    curOp.cost += cost;
    opP.set(r.period, curOp);

    if (!countryByPeriod.has(r.country)) countryByPeriod.set(r.country, new Map());
    const cP = countryByPeriod.get(r.country)!;
    const curC = cP.get(r.period) || { inc: 0, out: 0, rev: 0, cost: 0 };
    curC.inc += inc;
    curC.out += out;
    curC.rev += incRev + subRev;
    curC.cost += cost;
    cP.set(r.period, curC);
  }

  // Totals in latest period for share percentages
  let totalLatestTraffic = 0;
  let totalLatestRev = 0;
  let totalLatestCost = 0;
  for (const [, entry] of opByPeriod.entries()) {
    const lp = entry.byPeriod.get(latestPeriod);
    if (!lp) continue;
    totalLatestTraffic += lp.inc + lp.out;
    totalLatestRev += lp.incRev + lp.subRev;
    totalLatestCost += lp.cost;
  }

  const opportunities: CommercialOpportunityItem[] = [];

  // 1. Countries with increasing traffic
  const countryGrowthList: {
    country: string;
    firstTraffic: number;
    latestTraffic: number;
    growthPct: number;
    sharePct: number;
  }[] = [];

  for (const [country, cP] of countryByPeriod.entries()) {
    const fp = cP.get(firstPeriod) || { inc: 0, out: 0, rev: 0, cost: 0 };
    const lp = cP.get(latestPeriod) || { inc: 0, out: 0, rev: 0, cost: 0 };
    const ft = fp.inc + fp.out;
    const lt = lp.inc + lp.out;
    const gp = pctChange(ft, lt) ?? 0;
    const sharePct = totalLatestTraffic > 0 ? round2((lt / totalLatestTraffic) * 100) : 0;
    countryGrowthList.push({ country, firstTraffic: ft, latestTraffic: lt, growthPct: gp, sharePct });
  }

  const growingCountry = [...countryGrowthList]
    .filter(c => c.growthPct > 0 && periods.length >= 2)
    .sort((a, b) => b.growthPct - a.growthPct)[0];

  if (growingCountry) {
    opportunities.push({
      id: `opp-grow-country-${growingCountry.country}`,
      ruleId: 'OPP_GROWING_TRAFFIC_COUNTRY',
      country: growingCountry.country,
      operator: 'Country Aggregate',
      category: 'GROWING_TRAFFIC_COUNTRY',
      categoryLabel: OPPORTUNITY_LABELS.GROWING_TRAFFIC_COUNTRY,
      priority: growingCountry.growthPct >= 15 ? 'HIGH' : 'MEDIUM',
      supportingMetrics: [
        { label: `Traffic (${firstPeriod})`, value: `${Math.round(growingCountry.firstTraffic).toLocaleString('en-US')} mins` },
        { label: `Traffic (${latestPeriod})`, value: `${Math.round(growingCountry.latestTraffic).toLocaleString('en-US')} mins` },
        { label: 'Growth', value: `+${growingCountry.growthPct.toFixed(1)}%` },
        { label: 'Portfolio Share', value: `${growingCountry.sharePct.toFixed(1)}%` }
      ],
      potentialImpact: 'Volume expansion strengthens negotiating leverage for committed termination rate discounts.',
      recommendedAction: `Review capacity and multi-operator allocation agreements in ${growingCountry.country} ahead of the ${horizon}-month forecast window.`,
      evidence: `${growingCountry.country} traffic grew from ${Math.round(growingCountry.firstTraffic).toLocaleString('en-US')} to ${Math.round(growingCountry.latestTraffic).toLocaleString('en-US')} minutes across ${periods.length} periods.`,
      provenance
    });
  }

  // 6. Countries with significant traffic concentration (>= 20% portfolio share)
  const topConcCountry = [...countryGrowthList].sort((a, b) => b.sharePct - a.sharePct)[0];
  if (topConcCountry && topConcCountry.sharePct >= 20 && countryGrowthList.length >= 2) {
    opportunities.push({
      id: `opp-conc-${topConcCountry.country}`,
      ruleId: 'OPP_TRAFFIC_CONCENTRATION',
      country: topConcCountry.country,
      operator: 'Country Aggregate',
      category: 'TRAFFIC_CONCENTRATION',
      categoryLabel: OPPORTUNITY_LABELS.TRAFFIC_CONCENTRATION,
      priority: topConcCountry.sharePct >= 35 ? 'HIGH' : 'MEDIUM',
      supportingMetrics: [
        { label: 'Traffic Share', value: `${topConcCountry.sharePct.toFixed(1)}%` },
        { label: 'Latest Traffic', value: `${Math.round(topConcCountry.latestTraffic).toLocaleString('en-US')} mins` }
      ],
      potentialImpact: 'Diversifying destination operator mix inside concentrated markets reduces single-corridor risk.',
      recommendedAction: `Maintain dual-carrier redundancy and review operator shares within ${topConcCountry.country}.`,
      evidence: `${topConcCountry.country} carries ${topConcCountry.sharePct.toFixed(1)}% of total filtered minutes in ${latestPeriod}.`,
      provenance
    });
  }

  // Operator-level opportunities (categories 2, 3, 4, 5, 7, 8)
  const opStats: {
    country: string;
    operator: string;
    latestTraffic: number;
    latestRev: number;
    latestCost: number;
    latestProfit: number;
    latestMargin: number;
    firstMargin: number;
    profitGrowthPct: number | null;
    marginDeltaPts: number;
    trafficShare: number;
    revShare: number;
    costShare: number;
    outCostRate: number;
    outRevRate: number;
    latestOutMins: number;
    projectedRevLift: number;
  }[] = [];

  for (const [, entry] of opByPeriod.entries()) {
    const fp = entry.byPeriod.get(firstPeriod) || { inc: 0, out: 0, incRev: 0, subRev: 0, cost: 0 };
    const lp = entry.byPeriod.get(latestPeriod) || { inc: 0, out: 0, incRev: 0, subRev: 0, cost: 0 };
    const fRev = fp.incRev + fp.subRev;
    const lRev = lp.incRev + lp.subRev;
    const fProfit = fRev - fp.cost;
    const lProfit = lRev - lp.cost;
    const fMargin = fRev > 0 ? round2((fProfit / fRev) * 100) : 0;
    const lMargin = lRev > 0 ? round2((lProfit / lRev) * 100) : 0;
    const lt = lp.inc + lp.out;

    const revSeries = periods.map(p => {
      const e = entry.byPeriod.get(p);
      return e ? e.incRev + e.subRev : 0;
    });
    const fc = model !== 'none' ? forecastNumericSeries(revSeries, horizon, model, scenario) : null;
    const projectedAvgRev =
      fc && fc.forecasts.length > 0
        ? fc.forecasts.reduce((a, b) => a + b, 0) / fc.forecasts.length
        : lRev;

    opStats.push({
      country: entry.country,
      operator: entry.operator,
      latestTraffic: lt,
      latestRev: round2(lRev),
      latestCost: round2(lp.cost),
      latestProfit: round2(lProfit),
      latestMargin: lMargin,
      firstMargin: fMargin,
      profitGrowthPct: pctChange(fProfit, lProfit),
      marginDeltaPts: round2(lMargin - fMargin),
      trafficShare: totalLatestTraffic > 0 ? round2((lt / totalLatestTraffic) * 100) : 0,
      revShare: totalLatestRev > 0 ? round2((lRev / totalLatestRev) * 100) : 0,
      costShare: totalLatestCost > 0 ? round2((lp.cost / totalLatestCost) * 100) : 0,
      outCostRate: lp.out > 0 ? round2(lp.cost / lp.out) : 0,
      outRevRate: lp.out > 0 ? round2(lp.subRev / lp.out) : 0,
      latestOutMins: lp.out,
      projectedRevLift: round2((projectedAvgRev - lRev) * horizon)
    });
  }

  // 2. Improving profitability operator
  const improvingOp = [...opStats]
    .filter(o => periods.length >= 2 && (o.profitGrowthPct || 0) > 0 && o.latestProfit > 0)
    .sort((a, b) => (b.profitGrowthPct || 0) - (a.profitGrowthPct || 0))[0];
  if (improvingOp) {
    opportunities.push({
      id: `opp-improve-profit-${improvingOp.country}-${improvingOp.operator}`,
      ruleId: 'OPP_IMPROVING_PROFITABILITY',
      country: improvingOp.country,
      operator: improvingOp.operator,
      category: 'IMPROVING_PROFITABILITY_OPERATOR',
      categoryLabel: OPPORTUNITY_LABELS.IMPROVING_PROFITABILITY_OPERATOR,
      priority: 'MEDIUM',
      supportingMetrics: [
        { label: 'Latest Net Profit', value: fmtCurr(improvingOp.latestProfit) },
        { label: 'Profit Growth', value: `+${(improvingOp.profitGrowthPct || 0).toFixed(1)}%` },
        { label: 'Margin Δ', value: `${improvingOp.marginDeltaPts >= 0 ? '+' : ''}${improvingOp.marginDeltaPts.toFixed(2)} pts` }
      ],
      potentialImpact: 'Strong momentum candidate for volume expansion simulations.',
      recommendedAction: `Evaluate allocating incremental growth minutes to ${improvingOp.operator} in the Commercial Simulator.`,
      evidence: `Profit expanded ${(improvingOp.profitGrowthPct || 0).toFixed(1)}% between ${firstPeriod} and ${latestPeriod}.`,
      provenance
    });
  }

  // 3. High traffic but low revenue contribution
  const underMonetized = [...opStats]
    .filter(o => o.trafficShare - o.revShare >= 1.5)
    .sort((a, b) => b.trafficShare - b.revShare - (a.trafficShare - a.revShare))[0];
  if (underMonetized) {
    opportunities.push({
      id: `opp-high-traffic-low-rev-${underMonetized.country}-${underMonetized.operator}`,
      ruleId: 'OPP_HIGH_TRAFFIC_LOW_REVENUE',
      country: underMonetized.country,
      operator: underMonetized.operator,
      category: 'HIGH_TRAFFIC_LOW_REVENUE',
      categoryLabel: OPPORTUNITY_LABELS.HIGH_TRAFFIC_LOW_REVENUE,
      priority: 'HIGH',
      supportingMetrics: [
        { label: 'Traffic Share', value: `${underMonetized.trafficShare.toFixed(1)}%` },
        { label: 'Revenue Share', value: `${underMonetized.revShare.toFixed(1)}%` },
        { label: 'Gap', value: `${(underMonetized.trafficShare - underMonetized.revShare).toFixed(1)} pts` }
      ],
      potentialImpact: 'Improving per-minute yield toward portfolio average unlocks meaningful revenue uplift.',
      recommendedAction: `Review incoming and outgoing pricing tiers for ${underMonetized.operator} against peer operators in ${underMonetized.country}.`,
      evidence: `${underMonetized.operator} handles ${underMonetized.trafficShare.toFixed(1)}% of traffic minutes but delivers only ${underMonetized.revShare.toFixed(1)}% of revenue.`,
      provenance
    });
  }

  // 4. High wholesale cost
  const highCost = [...opStats]
    .filter(o => o.latestCost > 0)
    .sort((a, b) => b.costShare - b.revShare - (a.costShare - a.revShare))[0];
  if (highCost && (highCost.costShare > highCost.revShare + 2 || highCost.costShare >= 15)) {
    const save5 = round2(highCost.latestCost * 0.05 * horizon);
    opportunities.push({
      id: `opp-high-cost-${highCost.country}-${highCost.operator}`,
      ruleId: 'OPP_HIGH_WHOLESALE_COST',
      country: highCost.country,
      operator: highCost.operator,
      category: 'HIGH_WHOLESALE_COST',
      categoryLabel: OPPORTUNITY_LABELS.HIGH_WHOLESALE_COST,
      priority: highCost.costShare > highCost.revShare + 4 ? 'HIGH' : 'MEDIUM',
      supportingMetrics: [
        { label: 'Monthly Cost', value: fmtCurr(highCost.latestCost) },
        { label: 'Cost Share', value: `${highCost.costShare.toFixed(1)}%` },
        { label: 'Out Cost / Min', value: fmtCurr(highCost.outCostRate) }
      ],
      potentialImpact: `A 5% cost-rate reduction saves ~${fmtCurr(save5)} over ${horizon} months at latest traffic.`,
      recommendedAction: `Initiate wholesale cost audit and termination renegotiation review with ${highCost.operator}.`,
      evidence: `${highCost.operator} consumes ${highCost.costShare.toFixed(1)}% of total wholesale cost vs ${highCost.revShare.toFixed(1)}% of revenue.`,
      provenance
    });
  }

  // 5. Declining or negative margin
  const decliningOps = [...opStats]
    .filter(o => o.latestMargin < 0 || (periods.length >= 2 && o.marginDeltaPts < -0.5))
    .sort((a, b) => a.latestMargin - b.latestMargin);
  for (const dm of decliningOps.slice(0, 2)) {
    opportunities.push({
      id: `opp-declining-margin-${dm.country}-${dm.operator}`,
      ruleId: dm.latestMargin < 0 ? 'OPP_NEGATIVE_MARGIN' : 'OPP_DECLINING_MARGIN',
      country: dm.country,
      operator: dm.operator,
      category: 'DECLINING_MARGIN',
      categoryLabel: OPPORTUNITY_LABELS.DECLINING_MARGIN,
      priority: dm.latestMargin < 0 ? 'CRITICAL' : 'HIGH',
      supportingMetrics: [
        { label: 'Latest Margin', value: `${dm.latestMargin.toFixed(2)}%` },
        { label: 'Margin Δ', value: `${dm.marginDeltaPts >= 0 ? '+' : ''}${dm.marginDeltaPts.toFixed(2)} pts` },
        { label: 'Latest Net Profit', value: fmtCurr(dm.latestProfit) }
      ],
      potentialImpact:
        dm.latestProfit < 0
          ? `Eliminating current monthly loss avoids ~${fmtCurr(Math.abs(dm.latestProfit) * horizon)} drag over ${horizon} months.`
          : 'Stabilizing margin prevents erosion over the forecast horizon.',
      recommendedAction: `Inspect cost-per-minute trend and test defensive rate scenarios for ${dm.operator} in the simulator.`,
      evidence:
        dm.latestMargin < 0
          ? `${dm.operator} is operating at a negative margin (${dm.latestMargin.toFixed(2)}%) in ${latestPeriod}.`
          : `Margin declined ${Math.abs(dm.marginDeltaPts).toFixed(2)} pts between ${firstPeriod} and ${latestPeriod}.`,
      provenance
    });
  }

  // 7. Revenue improvement opportunity (largest positive forecast lift)
  const revUpsideOp = [...opStats]
    .filter(o => o.projectedRevLift > 0)
    .sort((a, b) => b.projectedRevLift - a.projectedRevLift)[0];
  if (revUpsideOp) {
    opportunities.push({
      id: `opp-rev-upside-${revUpsideOp.country}-${revUpsideOp.operator}`,
      ruleId: 'OPP_REVENUE_IMPROVEMENT',
      country: revUpsideOp.country,
      operator: revUpsideOp.operator,
      category: 'REVENUE_IMPROVEMENT',
      categoryLabel: OPPORTUNITY_LABELS.REVENUE_IMPROVEMENT,
      priority: 'MEDIUM',
      supportingMetrics: [
        { label: `Current Rev (${latestPeriod})`, value: fmtCurr(revUpsideOp.latestRev) },
        { label: `${horizon}M Projected Lift`, value: `+${fmtCurr(revUpsideOp.projectedRevLift)}` },
        { label: 'Margin', value: `${revUpsideOp.latestMargin.toFixed(2)}%` }
      ],
      potentialImpact: `Projected cumulative incremental revenue of +${fmtCurr(revUpsideOp.projectedRevLift)} over ${horizon} months vs flat baseline.`,
      recommendedAction: `Protect service quality and commercial terms to capture forecasted growth on ${revUpsideOp.operator}.`,
      evidence: `Derived from ${modelLabel(model)} (${scenario} scenario) holding latest unit rates constant.`,
      provenance
    });
  }

  // 8. Commercial rate review required (cost >= 85% of outgoing rev or loss-making)
  const rateReviewOp = [...opStats]
    .filter(o => o.latestOutMins > 0 && o.outRevRate > 0 && (o.outCostRate / o.outRevRate >= 0.85 || o.latestMargin < 0))
    .sort((a, b) => b.outCostRate / b.outRevRate - a.outCostRate / a.outRevRate)[0];
  if (rateReviewOp) {
    opportunities.push({
      id: `opp-rate-review-${rateReviewOp.country}-${rateReviewOp.operator}`,
      ruleId: 'OPP_RATE_REVIEW_REQUIRED',
      country: rateReviewOp.country,
      operator: rateReviewOp.operator,
      category: 'RATE_REVIEW_REQUIRED',
      categoryLabel: OPPORTUNITY_LABELS.RATE_REVIEW_REQUIRED,
      priority: rateReviewOp.outCostRate >= rateReviewOp.outRevRate ? 'CRITICAL' : 'HIGH',
      supportingMetrics: [
        { label: 'Out Cost / Min', value: fmtCurr(rateReviewOp.outCostRate) },
        { label: 'Out Rev / Min', value: fmtCurr(rateReviewOp.outRevRate) },
        { label: 'Cost/Rev Ratio', value: `${((rateReviewOp.outCostRate / rateReviewOp.outRevRate) * 100).toFixed(1)}%` }
      ],
      potentialImpact: 'Rate renegotiation or retail repricing directly expands unit margin per outgoing minute.',
      recommendedAction: `Run What-If rate reduction proposals for ${rateReviewOp.operator}. Never modify live rates automatically.`,
      evidence: `Outgoing cost/min (${fmtCurr(rateReviewOp.outCostRate)}) is ${((rateReviewOp.outCostRate / rateReviewOp.outRevRate) * 100).toFixed(1)}% of outgoing revenue/min.`,
      provenance
    });
  }

  const order: Record<OpportunityPriority, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  return opportunities.sort((a, b) => order[a.priority] - order[b.priority]);
}

export async function getForecastOverview(params: ForecastQueryParams = {}) {
  const mode: ForecastDataMode = params.mode || 'actual_records';
  const direction: TrafficDirectionFilter = params.direction || 'BOTH';
  const horizon: ForecastHorizonMonths = params.horizon || 6;
  const requestedModel: ForecastModelChoice = params.model || 'auto';
  const scenario: ForecastScenario = params.scenario || 'base';
  const defaultCurrency = getDefaultReportingCurrency();

  const loaded = await loadRawHistory(mode, defaultCurrency);
  const allCountries = Array.from(new Set(loaded.rows.map(r => r.country))).sort();
  const allOperators = Array.from(
    new Set(
      loaded.rows
        .filter(r => matchesText(r.country, params.country))
        .map(r => r.operator)
    )
  ).sort();

  const filteredRows = loaded.rows.filter(
    r => matchesText(r.country, params.country) && matchesText(r.operator, params.operator)
  );

  const periods = Array.from(new Set(filteredRows.map(r => r.period))).sort();
  const { modelUsed, fallbackNote } = resolveModel(requestedModel, periods.length);
  const readinessSufficient = modelUsed !== 'none';
  const isDemoData = mode === 'demo_sample';
  const provenance: 'ACTUAL' | 'SAMPLE' = isDemoData ? 'SAMPLE' : 'ACTUAL';

  const displayCurrency =
    mode === 'actual_records' && loaded.currencyBreakdown.length === 1
      ? loaded.currencyBreakdown[0].currency
      : mode === 'actual_records' && loaded.currencyBreakdown.length > 1
        ? 'MIXED'
        : defaultCurrency;

  // Aggregate historical series
  const periodMap = new Map<
    string,
    { inc: Decimal; out: Decimal; incRev: Decimal; subRev: Decimal; cost: Decimal }
  >();
  for (const r of filteredRows) {
    const inc = direction === 'OUTGOING' ? 0 : r.incomingMinutes;
    const out = direction === 'INCOMING' ? 0 : r.outgoingMinutes;
    const incRev = direction === 'OUTGOING' ? 0 : r.incomingRevenue;
    const subRev = direction === 'INCOMING' ? 0 : r.subscriberRevenue;
    const cost = direction === 'INCOMING' ? 0 : r.wholesaleCost;

    const cur = periodMap.get(r.period) || {
      inc: new Decimal(0),
      out: new Decimal(0),
      incRev: new Decimal(0),
      subRev: new Decimal(0),
      cost: new Decimal(0)
    };
    cur.inc = cur.inc.plus(inc);
    cur.out = cur.out.plus(out);
    cur.incRev = cur.incRev.plus(incRev);
    cur.subRev = cur.subRev.plus(subRev);
    cur.cost = cur.cost.plus(cost);
    periodMap.set(r.period, cur);
  }

  const historicalPoints: SeriesForecastPoint[] = periods.map(period => {
    const p = periodMap.get(period)!;
    const inc = Math.round(p.inc.toNumber());
    const out = Math.round(p.out.toNumber());
    const incRev = round2(p.incRev);
    const subRev = round2(p.subRev);
    const rev = round2(p.incRev.plus(p.subRev));
    const cost = round2(p.cost);
    const profit = round2(new Decimal(rev).minus(cost));
    const margin = rev > 0 ? round2(new Decimal(profit).dividedBy(rev).times(100)) : 0;

    return {
      period,
      segment: 'HISTORICAL',
      incomingMinutes: inc,
      outgoingMinutes: out,
      totalMinutes: inc + out,
      incomingLower80: null,
      incomingUpper80: null,
      outgoingLower80: null,
      outgoingUpper80: null,
      incomingRevenue: incRev,
      subscriberRevenue: subRev,
      totalRevenue: rev,
      revenueLower80: null,
      revenueUpper80: null,
      wholesaleCost: cost,
      netProfit: profit,
      profitMarginPct: margin
    };
  });

  const warnings: string[] = [];
  if (isDemoData) {
    warnings.push(
      'DEMONSTRATION FORECAST — SAMPLE ONLY: Projections are calculated from the isolated 6-month showcase dataset, NOT real Mobily historical records.'
    );
  }
  if (!readinessSufficient) {
    warnings.push(
      `Insufficient historical data for forecasting: found ${periods.length} reporting period(s). At least 3 consecutive periods are required (12+ recommended for seasonal modeling). No synthetic projections were fabricated.`
    );
  }
  if (fallbackNote && readinessSufficient) warnings.push(fallbackNote);
  if (mode === 'actual_records') {
    const nonDefault = loaded.currencyBreakdown.filter(c => c.currency.toUpperCase() !== defaultCurrency);
    if (nonDefault.length > 0) {
      warnings.push(
        `Stored record currency mismatch: found ${nonDefault.map(c => `${c.recordCount} ${c.currency}`).join(', ')}. Displayed as stored without silent FX conversion to ${defaultCurrency}.`
      );
    }
  }
  if (direction !== 'BOTH') {
    warnings.push(`Direction filter active (${direction} Only): opposite-direction traffic and revenue are excluded.`);
  }

  let forecastPoints: SeriesForecastPoint[] = [];
  let effectiveIncRate = 0;
  let effectiveOutRevRate = 0;
  let effectiveOutCostRate = 0;
  let reliability = reliabilityBand(periods.length, null, isDemoData);
  let maeTraffic: number | null = null;
  let mapeTraffic: number | null = null;

  if (readinessSufficient && historicalPoints.length > 0) {
    const incSeries = historicalPoints.map(p => p.incomingMinutes);
    const outSeries = historicalPoints.map(p => p.outgoingMinutes);

    const incFc = direction === 'OUTGOING'
      ? { forecasts: Array(horizon).fill(0), lower80: Array(horizon).fill(0), upper80: Array(horizon).fill(0), mae: 0, mape: null, stdError: 0 }
      : forecastNumericSeries(incSeries, horizon, modelUsed, scenario);

    const outFc = direction === 'INCOMING'
      ? { forecasts: Array(horizon).fill(0), lower80: Array(horizon).fill(0), upper80: Array(horizon).fill(0), mae: 0, mape: null, stdError: 0 }
      : forecastNumericSeries(outSeries, horizon, modelUsed, scenario);

    // Effective unit rates anchored strictly to the latest observed period (transparent constant-rate assumption)
    const latest = historicalPoints[historicalPoints.length - 1];
    effectiveIncRate = latest.incomingMinutes > 0 ? new Decimal(latest.incomingRevenue).dividedBy(latest.incomingMinutes).toNumber() : 0;
    effectiveOutRevRate = latest.outgoingMinutes > 0 ? new Decimal(latest.subscriberRevenue).dividedBy(latest.outgoingMinutes).toNumber() : 0;
    effectiveOutCostRate = latest.outgoingMinutes > 0 ? new Decimal(latest.wholesaleCost).dividedBy(latest.outgoingMinutes).toNumber() : 0;

    for (let h = 1; h <= horizon; h++) {
      const idx = h - 1;
      const pLabel = addMonths(latest.period, h);
      const fInc = incFc.forecasts[idx];
      const fOut = outFc.forecasts[idx];

      // Exact calculationEngine financial definitions
      const fIncRev = round2(new Decimal(fInc).times(effectiveIncRate));
      const fSubRev = round2(new Decimal(fOut).times(effectiveOutRevRate));
      const fTotRev = round2(new Decimal(fIncRev).plus(fSubRev));
      const fCost = round2(new Decimal(fOut).times(effectiveOutCostRate));
      const fProfit = round2(new Decimal(fTotRev).minus(fCost));
      const fMargin = fTotRev > 0 ? round2(new Decimal(fProfit).dividedBy(fTotRev).times(100)) : 0;

      const revLow = round2(
        new Decimal(incFc.lower80[idx]).times(effectiveIncRate).plus(new Decimal(outFc.lower80[idx]).times(effectiveOutRevRate))
      );
      const revHigh = round2(
        new Decimal(incFc.upper80[idx]).times(effectiveIncRate).plus(new Decimal(outFc.upper80[idx]).times(effectiveOutRevRate))
      );

      forecastPoints.push({
        period: pLabel,
        segment: 'FORECAST',
        incomingMinutes: fInc,
        outgoingMinutes: fOut,
        totalMinutes: fInc + fOut,
        incomingLower80: incFc.lower80[idx],
        incomingUpper80: incFc.upper80[idx],
        outgoingLower80: outFc.lower80[idx],
        outgoingUpper80: outFc.upper80[idx],
        incomingRevenue: fIncRev,
        subscriberRevenue: fSubRev,
        totalRevenue: fTotRev,
        revenueLower80: revLow,
        revenueUpper80: revHigh,
        wholesaleCost: fCost,
        netProfit: fProfit,
        profitMarginPct: fMargin
      });
    }

    const activeMapes = [
      direction !== 'OUTGOING' ? incFc.mape : null,
      direction !== 'INCOMING' ? outFc.mape : null
    ].filter((x): x is number => x !== null);
    mapeTraffic = activeMapes.length > 0 ? round2(activeMapes.reduce((a, b) => a + b, 0) / activeMapes.length) : null;
    const activeMaes = [
      direction !== 'OUTGOING' ? incFc.mae : null,
      direction !== 'INCOMING' ? outFc.mae : null
    ].filter((x): x is number => x !== null);
    maeTraffic = activeMaes.length > 0 ? round2(activeMaes.reduce((a, b) => a + b, 0) / activeMaes.length) : null;
    reliability = reliabilityBand(periods.length, mapeTraffic, isDemoData);
  }

  // Country & Operator forecast comparisons (latest historical vs average monthly forecast)
  const latestPeriod = periods[periods.length - 1] || null;
  const byCountry = allCountries
    .filter(c => matchesText(c, params.country))
    .map(country => {
      const cRows = filteredRows.filter(r => r.country === country);
      const cMap = new Map<string, { inc: number; out: number; incRev: number; subRev: number; cost: number }>();
      for (const r of cRows) {
        const cur = cMap.get(r.period) || { inc: 0, out: 0, incRev: 0, subRev: 0, cost: 0 };
        cur.inc += direction === 'OUTGOING' ? 0 : r.incomingMinutes;
        cur.out += direction === 'INCOMING' ? 0 : r.outgoingMinutes;
        cur.incRev += direction === 'OUTGOING' ? 0 : r.incomingRevenue;
        cur.subRev += direction === 'INCOMING' ? 0 : r.subscriberRevenue;
        cur.cost += direction === 'INCOMING' ? 0 : r.wholesaleCost;
        cMap.set(r.period, cur);
      }
      const cPeriods = Array.from(cMap.keys()).sort();
      const latest = latestPeriod ? cMap.get(latestPeriod) : undefined;
      const latestTraffic = latest ? latest.inc + latest.out : 0;
      const latestRev = latest ? round2(latest.incRev + latest.subRev) : 0;
      const latestCost = latest ? round2(latest.cost) : 0;
      const latestProfit = round2(latestRev - latestCost);

      let fcAvgTraffic = 0;
      let fcAvgRev = 0;
      let fcAvgProfit = 0;

      if (readinessSufficient && cPeriods.length >= 3 && latest) {
        const incS = cPeriods.map(p => cMap.get(p)!.inc);
        const outS = cPeriods.map(p => cMap.get(p)!.out);
        const iFc = forecastNumericSeries(incS, horizon, modelUsed, scenario);
        const oFc = forecastNumericSeries(outS, horizon, modelUsed, scenario);
        const iRate = latest.inc > 0 ? latest.incRev / latest.inc : 0;
        const oRevRate = latest.out > 0 ? latest.subRev / latest.out : 0;
        const oCostRate = latest.out > 0 ? latest.cost / latest.out : 0;
        const sumInc = iFc.forecasts.reduce((a, b) => a + b, 0);
        const sumOut = oFc.forecasts.reduce((a, b) => a + b, 0);
        fcAvgTraffic = Math.round((sumInc + sumOut) / horizon);
        const avgRev = (sumInc * iRate + sumOut * oRevRate) / horizon;
        const avgCost = (sumOut * oCostRate) / horizon;
        fcAvgRev = round2(avgRev);
        fcAvgProfit = round2(avgRev - avgCost);
      }

      return {
        country,
        latestMonthlyTraffic: Math.round(latestTraffic),
        forecastMonthlyAvgTraffic: fcAvgTraffic,
        trafficGrowthPct: readinessSufficient ? pctChange(latestTraffic, fcAvgTraffic) : null,
        latestMonthlyRevenue: latestRev,
        forecastMonthlyAvgRevenue: fcAvgRev,
        latestMonthlyProfit: latestProfit,
        forecastMonthlyAvgProfit: fcAvgProfit
      };
    })
    .filter(c => c.latestMonthlyTraffic > 0 || c.latestMonthlyRevenue > 0)
    .sort((a, b) => b.forecastMonthlyAvgRevenue - a.forecastMonthlyAvgRevenue || b.latestMonthlyRevenue - a.latestMonthlyRevenue);

  const opKeys = Array.from(new Set(filteredRows.map(r => `${r.country}::${r.operator}`)));
  const byOperator = opKeys
    .map(key => {
      const [country, operator] = key.split('::');
      const oRows = filteredRows.filter(r => r.country === country && r.operator === operator);
      const oMap = new Map<string, { inc: number; out: number; incRev: number; subRev: number; cost: number }>();
      for (const r of oRows) {
        const cur = oMap.get(r.period) || { inc: 0, out: 0, incRev: 0, subRev: 0, cost: 0 };
        cur.inc += direction === 'OUTGOING' ? 0 : r.incomingMinutes;
        cur.out += direction === 'INCOMING' ? 0 : r.outgoingMinutes;
        cur.incRev += direction === 'OUTGOING' ? 0 : r.incomingRevenue;
        cur.subRev += direction === 'INCOMING' ? 0 : r.subscriberRevenue;
        cur.cost += direction === 'INCOMING' ? 0 : r.wholesaleCost;
        oMap.set(r.period, cur);
      }
      const oPeriods = Array.from(oMap.keys()).sort();
      const latest = latestPeriod ? oMap.get(latestPeriod) : undefined;
      const latestTraffic = latest ? latest.inc + latest.out : 0;
      const latestRev = latest ? round2(latest.incRev + latest.subRev) : 0;
      const latestCost = latest ? round2(latest.cost) : 0;
      const latestProfit = round2(latestRev - latestCost);

      let fcAvgTraffic = 0;
      let fcAvgRev = 0;
      let fcAvgCost = 0;
      let fcAvgProfit = 0;
      let fcMarginPct = 0;

      if (readinessSufficient && oPeriods.length >= 3 && latest) {
        const incS = oPeriods.map(p => oMap.get(p)!.inc);
        const outS = oPeriods.map(p => oMap.get(p)!.out);
        const iFc = forecastNumericSeries(incS, horizon, modelUsed, scenario);
        const oFc = forecastNumericSeries(outS, horizon, modelUsed, scenario);
        const iRate = latest.inc > 0 ? latest.incRev / latest.inc : 0;
        const oRevRate = latest.out > 0 ? latest.subRev / latest.out : 0;
        const oCostRate = latest.out > 0 ? latest.cost / latest.out : 0;
        const sumInc = iFc.forecasts.reduce((a, b) => a + b, 0);
        const sumOut = oFc.forecasts.reduce((a, b) => a + b, 0);
        fcAvgTraffic = Math.round((sumInc + sumOut) / horizon);
        fcAvgRev = round2((sumInc * iRate + sumOut * oRevRate) / horizon);
        fcAvgCost = round2((sumOut * oCostRate) / horizon);
        fcAvgProfit = round2(fcAvgRev - fcAvgCost);
        fcMarginPct = fcAvgRev > 0 ? round2((fcAvgProfit / fcAvgRev) * 100) : 0;
      }

      return {
        country,
        operator,
        latestMonthlyTraffic: Math.round(latestTraffic),
        forecastMonthlyAvgTraffic: fcAvgTraffic,
        trafficGrowthPct: readinessSufficient ? pctChange(latestTraffic, fcAvgTraffic) : null,
        latestMonthlyRevenue: latestRev,
        forecastMonthlyAvgRevenue: fcAvgRev,
        forecastMonthlyAvgCost: fcAvgCost,
        latestMonthlyProfit: latestProfit,
        forecastMonthlyAvgProfit: fcAvgProfit,
        forecastMarginPct: fcMarginPct
      };
    })
    .sort((a, b) => b.forecastMonthlyAvgProfit - a.forecastMonthlyAvgProfit || b.latestMonthlyProfit - a.latestMonthlyProfit);

  // Projected cumulative totals across selected forecast horizon
  const sumFc = (fn: (p: SeriesForecastPoint) => number) =>
    round2(forecastPoints.reduce((acc, p) => acc + fn(p), 0));

  const fcTotalInc = Math.round(sumFc(p => p.incomingMinutes));
  const fcTotalOut = Math.round(sumFc(p => p.outgoingMinutes));
  const fcTotalRev = sumFc(p => p.totalRevenue);
  const fcTotalIncRev = sumFc(p => p.incomingRevenue);
  const fcTotalSubRev = sumFc(p => p.subscriberRevenue);
  const fcTotalCost = sumFc(p => p.wholesaleCost);
  const fcTotalProfit = round2(fcTotalRev - fcTotalCost);
  const fcMarginPct = fcTotalRev > 0 ? round2((fcTotalProfit / fcTotalRev) * 100) : 0;

  const latestHist = historicalPoints[historicalPoints.length - 1] || null;
  const fcAvgTotalMins = horizon > 0 ? Math.round((fcTotalInc + fcTotalOut) / horizon) : 0;
  const growthVsLatestPct =
    readinessSufficient && latestHist
      ? pctChange(latestHist.totalMinutes, fcAvgTotalMins)
      : null;

  const opportunities = buildEntityOpportunities({
    rows: filteredRows,
    periods,
    model: modelUsed,
    horizon,
    scenario,
    direction,
    currency: displayCurrency,
    provenance
  });

  // Build traffic share trend (countries across historical + forecast periods for stacked % view)
  const shareTrendCountries = byCountry.slice(0, 6).map(c => c.country);
  const shareTrendSeries = shareTrendCountries.map(country => {
    const cRows = filteredRows.filter(r => r.country === country);
    const cMap = new Map<string, number>();
    for (const r of cRows) {
      const m = (direction === 'OUTGOING' ? 0 : r.incomingMinutes) + (direction === 'INCOMING' ? 0 : r.outgoingMinutes);
      cMap.set(r.period, (cMap.get(r.period) || 0) + m);
    }
    const histVals = periods.map(p => cMap.get(p) || 0);
    const fcVals =
      readinessSufficient && periods.length >= 3
        ? forecastNumericSeries(histVals, horizon, modelUsed, scenario).forecasts
        : [];
    return { country, values: [...histVals, ...fcVals] };
  });
  const allTimelinePeriods = [...periods, ...forecastPoints.map(p => p.period)];
  const trafficShareTrend = allTimelinePeriods.map((period, idx) => {
    const denom = shareTrendSeries.reduce((s, x) => s + (x.values[idx] || 0), 0);
    const shares: Record<string, number> = {};
    for (const s of shareTrendSeries) {
      shares[s.country] = denom > 0 ? round2(((s.values[idx] || 0) / denom) * 100) : 0;
    }
    return {
      period,
      segment: idx < periods.length ? 'HISTORICAL' : 'FORECAST',
      shares
    };
  });

  return {
    meta: {
      mode,
      provenance,
      isDemoData,
      sourceOperator: DEFAULT_SOURCE_OPERATOR,
      sourceCountry: DEFAULT_SOURCE_COUNTRY,
      reportingCurrency: displayCurrency,
      direction,
      horizon,
      scenario,
      scenarioLabel: SCENARIO_LABELS[scenario],
      requestedModel,
      modelUsed,
      modelLabel: modelLabel(modelUsed),
      readinessSufficient,
      availablePeriods: periods.length,
      minimumRequiredPeriods: 3,
      recommendedSeasonalPeriods: 12,
      forecastStartPeriod: forecastPoints[0]?.period || null,
      lastHistoricalPeriod: latestPeriod,
      lastUpdated: loaded.lastUpdated,
      assumptions: [
        'Forecasted revenue and wholesale cost apply the latest observed per-minute unit rates (constant-rate baseline).',
        '80% uncertainty band uses ±1.28 × residual std error × √h (conservative floor of 2.5% of latest volume).',
        'No machine-learning accuracy claims are made; in-sample MAE/MAPE are diagnostic only.'
      ],
      warnings
    },
    reliability: {
      ...reliability,
      maeMinutes: maeTraffic,
      mapePct: mapeTraffic
    },
    kpis: {
      horizonMonths: horizon,
      forecastIncomingMinutes: fcTotalInc,
      forecastOutgoingMinutes: fcTotalOut,
      forecastTotalMinutes: fcTotalInc + fcTotalOut,
      projectedTrafficGrowthPct: growthVsLatestPct,
      forecastIncomingRevenue: fcTotalIncRev,
      forecastOutgoingRevenue: fcTotalSubRev,
      forecastTotalRevenue: fcTotalRev,
      forecastWholesaleCost: fcTotalCost,
      forecastNetProfit: fcTotalProfit,
      forecastProfitMarginPct: fcMarginPct,
      latestMonthlyTraffic: latestHist?.totalMinutes || 0,
      latestMonthlyRevenue: latestHist?.totalRevenue || 0,
      latestMonthlyProfit: latestHist?.netProfit || 0,
      effectiveRates: {
        incomingRevPerMin: round2(effectiveIncRate * 10000) / 10000,
        outgoingRevPerMin: round2(effectiveOutRevRate * 10000) / 10000,
        outgoingCostPerMin: round2(effectiveOutCostRate * 10000) / 10000
      }
    },
    series: [...historicalPoints, ...forecastPoints],
    trafficShareTrend: {
      countries: shareTrendCountries,
      points: trafficShareTrend
    },
    byCountry,
    byOperator,
    opportunities,
    opportunitySummary: {
      total: opportunities.length,
      critical: opportunities.filter(o => o.priority === 'CRITICAL').length,
      high: opportunities.filter(o => o.priority === 'HIGH').length,
      medium: opportunities.filter(o => o.priority === 'MEDIUM').length,
      low: opportunities.filter(o => o.priority === 'LOW').length
    },
    filterOptions: {
      countries: allCountries,
      operators: allOperators,
      periods
    }
  };
}

export async function generateForecastCsv(params: ForecastQueryParams): Promise<string> {
  const data = await getForecastOverview(params);
  const headers = [
    'Period',
    'Segment',
    'Provenance',
    'Model',
    'Scenario',
    'Currency',
    'Incoming_Minutes',
    'Outgoing_Minutes',
    'Total_Minutes',
    'Incoming_Rev',
    'Outgoing_Rev',
    'Total_Revenue',
    'Wholesale_Cost',
    'Net_Profit',
    'Profit_Margin_Pct',
    'Revenue_Lower_80',
    'Revenue_Upper_80'
  ];
  const lines = [headers.join(',')];
  for (const p of data.series) {
    lines.push(
      [
        p.period,
        p.segment,
        data.meta.provenance,
        `"${data.meta.modelUsed}"`,
        data.meta.scenario,
        data.meta.reportingCurrency,
        p.incomingMinutes,
        p.outgoingMinutes,
        p.totalMinutes,
        p.incomingRevenue,
        p.subscriberRevenue,
        p.totalRevenue,
        p.wholesaleCost,
        p.netProfit,
        p.profitMarginPct,
        p.revenueLower80 ?? '',
        p.revenueUpper80 ?? ''
      ].join(',')
    );
  }
  return lines.join('\n');
}

export async function generateForecastExcel(params: ForecastQueryParams): Promise<Buffer> {
  const data = await getForecastOverview(params);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mobily Wholesale Commercial Analysis Platform';
  wb.created = new Date();

  const metaSheet = wb.addWorksheet('Forecast_Summary');
  metaSheet.columns = [{ header: 'Property', key: 'k', width: 32 }, { header: 'Value', key: 'v', width: 55 }];
  metaSheet.addRows([
    { k: 'Source Operator', v: `${data.meta.sourceOperator} (${data.meta.sourceCountry})` },
    { k: 'Data Provenance', v: data.meta.isDemoData ? 'SAMPLE — DEMONSTRATION DATA ONLY' : data.meta.provenance },
    { k: 'Forecast Model', v: data.meta.modelLabel },
    { k: 'Scenario', v: data.meta.scenarioLabel },
    { k: 'Horizon (Months)', v: data.meta.horizon },
    { k: 'Currency', v: data.meta.reportingCurrency },
    { k: 'Reliability Level', v: `${data.reliability.level} — ${data.reliability.note}` },
    { k: 'Forecast Total Revenue', v: data.kpis.forecastTotalRevenue },
    { k: 'Forecast Wholesale Cost', v: data.kpis.forecastWholesaleCost },
    { k: 'Forecast Net Profit', v: data.kpis.forecastNetProfit },
    { k: 'Forecast Profit Margin (%)', v: data.kpis.forecastProfitMarginPct }
  ]);
  metaSheet.getRow(1).font = { bold: true };

  const seriesSheet = wb.addWorksheet('Historical_vs_Forecast');
  seriesSheet.columns = [
    { header: 'Period', key: 'period', width: 12 },
    { header: 'Segment', key: 'segment', width: 13 },
    { header: 'Incoming Mins', key: 'inc', width: 16 },
    { header: 'Outgoing Mins', key: 'out', width: 16 },
    { header: 'Total Mins', key: 'tot', width: 16 },
    { header: 'Incoming Rev', key: 'incRev', width: 16 },
    { header: 'Outgoing Rev', key: 'subRev', width: 16 },
    { header: 'Total Revenue', key: 'rev', width: 16 },
    { header: 'Wholesale Cost', key: 'cost', width: 16 },
    { header: 'Net Profit', key: 'profit', width: 16 },
    { header: 'Margin %', key: 'margin', width: 12 },
    { header: 'Rev Lower 80%', key: 'low', width: 16 },
    { header: 'Rev Upper 80%', key: 'high', width: 16 }
  ];
  seriesSheet.getRow(1).font = { bold: true };
  for (const p of data.series) {
    seriesSheet.addRow({
      period: p.period,
      segment: p.segment,
      inc: p.incomingMinutes,
      out: p.outgoingMinutes,
      tot: p.totalMinutes,
      incRev: p.incomingRevenue,
      subRev: p.subscriberRevenue,
      rev: p.totalRevenue,
      cost: p.wholesaleCost,
      profit: p.netProfit,
      margin: p.profitMarginPct,
      low: p.revenueLower80 ?? '',
      high: p.revenueUpper80 ?? ''
    });
  }

  const oppSheet = wb.addWorksheet('Commercial_Opportunities');
  oppSheet.columns = [
    { header: 'Priority', key: 'priority', width: 12 },
    { header: 'Category', key: 'category', width: 30 },
    { header: 'Country', key: 'country', width: 22 },
    { header: 'Operator', key: 'operator', width: 26 },
    { header: 'Impact', key: 'impact', width: 45 },
    { header: 'Recommended Action', key: 'action', width: 45 },
    { header: 'Provenance', key: 'provenance', width: 12 }
  ];
  oppSheet.getRow(1).font = { bold: true };
  for (const o of data.opportunities) {
    oppSheet.addRow({
      priority: o.priority,
      category: o.categoryLabel,
      country: o.country,
      operator: o.operator,
      impact: o.potentialImpact,
      action: o.recommendedAction,
      provenance: o.provenance
    });
  }

  return (await wb.xlsx.writeBuffer()) as unknown as Buffer;
}
