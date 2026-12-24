import Decimal from 'decimal.js';
import { prisma } from '../db/prismaClient';
import {
  DEFAULT_SOURCE_COUNTRY,
  DEFAULT_SOURCE_OPERATOR,
  getDefaultReportingCurrency
} from '../config/currencyConfig';
import { getAllConnectorStatuses } from './connectors/connectorRegistry';
import { getDemoShowcaseRecords } from './demoShowcaseDataset';
import {
  ExecutiveDataMode,
  OperatorMetricRow,
  PerformanceStatus,
  TrendPoint,
  aggregateByCountry,
  attachRanks,
  buildSankey,
  classifyPerformance,
  getSavedSimulationRows,
  matchesSearch,
  matchesText,
  round2,
  summarizeRows
} from './executiveAnalyticsService';

export type TrafficDirectionFilter = 'BOTH' | 'INCOMING' | 'OUTGOING';
export type PerformanceFilter = 'ALL' | PerformanceStatus;

export interface TrafficRevenueFilterParams {
  mode?: ExecutiveDataMode;
  country?: string;
  operator?: string;
  period?: string;
  direction?: TrafficDirectionFilter;
  performance?: PerformanceFilter;
  search?: string;
}

export interface CommercialInsightItem {
  id: string;
  category:
    | 'TOP_REVENUE_OPERATOR'
    | 'TOP_PROFIT_OPERATOR'
    | 'LOW_OR_NEGATIVE_MARGIN'
    | 'TOP_COUNTRY'
    | 'TRAFFIC_CONCENTRATION'
    | 'COMMERCIAL_OPPORTUNITY';
  severity: 'positive' | 'info' | 'warning' | 'negative';
  title: string;
  metricLabel: string;
  description: string;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
}

export interface AnalyticsOperatorRow extends OperatorMetricRow {
  totalTrafficMinutes: number;
  trafficSharePct: number;
  incomingSharePct: number;
  outgoingSharePct: number;
  revenueSharePct: number;
  costSharePct: number;
  incomingRatePerMin: number;
  outgoingRatePerMin: number;
  outgoingCostRatePerMin: number;
}

export interface AnalyticsCountryRow {
  country: string;
  operatorCount: number;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalTrafficMinutes: number;
  trafficSharePct: number;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  revenueSharePct: number;
  wholesaleCost: number;
  costSharePct: number;
  netProfit: number;
  profitMarginPct: number;
}

function pctOf(part: number, whole: number): number {
  if (whole === 0) return 0;
  return new Decimal(part).dividedBy(whole).times(100).toDecimalPlaces(2).toNumber();
}

function ratio(num: number, den: number): number {
  if (den <= 0) return 0;
  return new Decimal(num).dividedBy(den).toDecimalPlaces(4).toNumber();
}

function applyDirectionProjection(
  row: OperatorMetricRow,
  direction: TrafficDirectionFilter
): OperatorMetricRow {
  if (direction === 'BOTH') return row;
  if (direction === 'INCOMING') {
    const rev = round2(row.incomingRevenue);
    return {
      ...row,
      outgoingMinutes: 0,
      subscriberRevenue: 0,
      totalRevenue: rev,
      wholesaleCost: 0,
      netProfit: rev,
      profitMarginPct: rev > 0 ? 100 : 0
    };
  }
  // OUTGOING only — subscriber revenue vs outgoing wholesale cost
  const subRev = round2(row.subscriberRevenue);
  const cost = round2(row.wholesaleCost);
  const profit = round2(new Decimal(subRev).minus(cost));
  const margin = subRev > 0 ? round2(new Decimal(profit).dividedBy(subRev).times(100)) : 0;
  return {
    ...row,
    incomingMinutes: 0,
    incomingRevenue: 0,
    totalRevenue: subRev,
    wholesaleCost: cost,
    netProfit: profit,
    profitMarginPct: margin
  };
}

function generateInsights(params: {
  operators: AnalyticsOperatorRow[];
  countries: AnalyticsCountryRow[];
  totalTraffic: number;
  totalIncoming: number;
  totalOutgoing: number;
  totalRevenue: number;
  direction: TrafficDirectionFilter;
  currency: string;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
}): CommercialInsightItem[] {
  const {
    operators,
    countries,
    totalTraffic,
    totalIncoming,
    totalOutgoing,
    totalRevenue,
    direction,
    currency,
    provenance
  } = params;

  const insights: CommercialInsightItem[] = [];
  if (operators.length === 0) return insights;

  const fmtCurr = (n: number) =>
    `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // 1. Highest Revenue Operator
  const topRevOp = [...operators].sort((a, b) => b.totalRevenue - a.totalRevenue)[0];
  if (topRevOp) {
    insights.push({
      id: 'top-revenue-operator',
      category: 'TOP_REVENUE_OPERATOR',
      severity: 'info',
      title: `Highest Revenue Operator: ${topRevOp.operator}`,
      metricLabel: `${fmtCurr(topRevOp.totalRevenue)} (${topRevOp.revenueSharePct.toFixed(1)}% share)`,
      description: `${topRevOp.operator} (${topRevOp.country}) generates the largest share of filtered revenue across ${operators.length} corridor${operators.length === 1 ? '' : 's'}.`,
      provenance
    });
  }

  // 2. Highest Net Profit Operator
  const topProfitOp = [...operators].sort((a, b) => b.netProfit - a.netProfit)[0];
  if (topProfitOp) {
    insights.push({
      id: 'top-profit-operator',
      category: 'TOP_PROFIT_OPERATOR',
      severity: topProfitOp.netProfit >= 0 ? 'positive' : 'negative',
      title: `Highest Net Profit Operator: ${topProfitOp.operator}`,
      metricLabel: `${fmtCurr(topProfitOp.netProfit)} (${topProfitOp.profitMarginPct.toFixed(2)}% margin)`,
      description: `${topProfitOp.operator} (${topProfitOp.country}) leads net profitability in the current filtered view.`,
      provenance
    });
  }

  // 3. Low or Negative Margin Operators
  const riskOps = operators
    .filter(o => o.status === 'Loss-Making' || o.status === 'Low Margin')
    .sort((a, b) => a.profitMarginPct - b.profitMarginPct);

  if (riskOps.length > 0) {
    const worst = riskOps[0];
    const hasLoss = riskOps.some(o => o.status === 'Loss-Making');
    insights.push({
      id: 'margin-risk-operators',
      category: 'LOW_OR_NEGATIVE_MARGIN',
      severity: hasLoss ? 'negative' : 'warning',
      title: hasLoss
        ? `${riskOps.filter(o => o.status === 'Loss-Making').length} Loss-Making Corridor(s) Flagged`
        : `${riskOps.length} Low-Margin Corridor(s) Flagged`,
      metricLabel: `Lowest: ${worst.operator} (${worst.profitMarginPct.toFixed(2)}%)`,
      description: `${riskOps
        .slice(0, 3)
        .map(o => `${o.operator} (${o.country}: ${o.profitMarginPct.toFixed(1)}%)`)
        .join(', ')} require commercial rate or cost review.`,
      provenance
    });
  } else {
    insights.push({
      id: 'margin-risk-none',
      category: 'LOW_OR_NEGATIVE_MARGIN',
      severity: 'positive',
      title: 'No Low or Negative Margin Corridors',
      metricLabel: `All ${operators.length} corridor(s) ≥ 15%`,
      description: 'Every destination operator in the current filter exceeds the 15% healthy margin threshold.',
      provenance
    });
  }

  // 4. Highest Revenue Country
  const topCountry = [...countries].sort((a, b) => b.totalRevenue - a.totalRevenue)[0];
  if (topCountry) {
    insights.push({
      id: 'top-country',
      category: 'TOP_COUNTRY',
      severity: 'info',
      title: `Top Revenue Country: ${topCountry.country}`,
      metricLabel: `${fmtCurr(topCountry.totalRevenue)} (${topCountry.revenueSharePct.toFixed(1)}% share)`,
      description: `${topCountry.country} spans ${topCountry.operatorCount} destination operator${topCountry.operatorCount === 1 ? '' : 's'} with a ${topCountry.profitMarginPct.toFixed(2)}% blended margin.`,
      provenance
    });
  }

  // 5. Traffic Concentration & Distribution
  const topTrafficOp = [...operators].sort((a, b) => b.totalTrafficMinutes - a.totalTrafficMinutes)[0];
  if (topTrafficOp && totalTraffic > 0) {
    const share = topTrafficOp.trafficSharePct;
    const concentrationLabel =
      share >= 50 ? 'High concentration' : share >= 30 ? 'Moderate concentration' : 'Balanced distribution';
    const skewNote =
      direction === 'BOTH' && totalIncoming + totalOutgoing > 0
        ? ` Incoming accounts for ${pctOf(totalIncoming, totalIncoming + totalOutgoing).toFixed(1)}% and outgoing for ${pctOf(totalOutgoing, totalIncoming + totalOutgoing).toFixed(1)}%.`
        : '';
    insights.push({
      id: 'traffic-concentration',
      category: 'TRAFFIC_CONCENTRATION',
      severity: share >= 50 ? 'warning' : 'info',
      title: `Traffic Concentration: ${concentrationLabel}`,
      metricLabel: `${topTrafficOp.operator} holds ${share.toFixed(1)}% of traffic`,
      description: `${topTrafficOp.operator} carries ${topTrafficOp.totalTrafficMinutes.toLocaleString('en-US')} of ${totalTraffic.toLocaleString('en-US')} filtered minutes.${skewNote}`,
      provenance
    });
  }

  // 6. Evidence-Based Commercial Opportunity (strictly observed from current data — advisory only)
  const highestMarginOp = [...operators].sort((a, b) => b.profitMarginPct - a.profitMarginPct)[0];
  const medianTrafficShare = operators.length > 0 ? 100 / operators.length : 0;
  if (riskOps.length > 0 && direction !== 'INCOMING') {
    const worst = riskOps[0];
    insights.push({
      id: 'commercial-opportunity',
      category: 'COMMERCIAL_OPPORTUNITY',
      severity: 'warning',
      title: `Rate & Share Review Opportunity: ${worst.operator}`,
      metricLabel: `Cost/min ${currency} ${worst.outgoingCostRatePerMin.toFixed(2)} vs Out Rev ${currency} ${worst.outgoingRatePerMin.toFixed(2)}`,
      description:
        worst.outgoingCostRatePerMin >= worst.outgoingRatePerMin && worst.outgoingMinutes > 0
          ? `Outgoing wholesale cost (${currency} ${worst.outgoingCostRatePerMin.toFixed(2)}/min) meets or exceeds outgoing subscriber revenue (${currency} ${worst.outgoingRatePerMin.toFixed(2)}/min). Evaluate renegotiation or alternative routing in the simulator.`
          : `Compare traffic allocation against ${highestMarginOp.operator} (${highestMarginOp.profitMarginPct.toFixed(2)}% margin) inside the simulation workspace. No live routing or rates are modified automatically.`,
      provenance
    });
  } else if (
    highestMarginOp &&
    operators.length >= 2 &&
    highestMarginOp.trafficSharePct < medianTrafficShare &&
    totalRevenue > 0
  ) {
    insights.push({
      id: 'commercial-opportunity',
      category: 'COMMERCIAL_OPPORTUNITY',
      severity: 'positive',
      title: `Growth Review: ${highestMarginOp.operator}`,
      metricLabel: `${highestMarginOp.profitMarginPct.toFixed(2)}% margin · ${highestMarginOp.trafficSharePct.toFixed(1)}% traffic share`,
      description: `${highestMarginOp.operator} achieves the strongest margin while carrying below-average traffic share (${highestMarginOp.trafficSharePct.toFixed(1)}%). Consider testing higher allocation scenarios in the simulator.`,
      provenance
    });
  } else if (highestMarginOp) {
    insights.push({
      id: 'commercial-opportunity',
      category: 'COMMERCIAL_OPPORTUNITY',
      severity: 'info',
      title: `Margin Benchmark: ${highestMarginOp.operator}`,
      metricLabel: `${highestMarginOp.profitMarginPct.toFixed(2)}% margin`,
      description: `Use ${highestMarginOp.operator} (${highestMarginOp.country}) as the benchmark corridor when negotiating wholesale rates or testing multi-operator splits. No live rates are modified.`,
      provenance
    });
  }

  return insights;
}

export async function getTrafficRevenueAnalytics(params: TrafficRevenueFilterParams = {}) {
  const mode: ExecutiveDataMode = params.mode || 'saved_simulations';
  const direction: TrafficDirectionFilter = params.direction || 'BOTH';
  const performance: PerformanceFilter = params.performance || 'ALL';
  const reportingCurrency = getDefaultReportingCurrency();

  const [lastImport, connectors] = await Promise.all([
    prisma.importJob.findFirst({ orderBy: { uploadedAt: 'desc' }, select: { uploadedAt: true } }),
    Promise.resolve(getAllConnectorStatuses())
  ]);

  let rawRows: OperatorMetricRow[] = [];
  let periods: string[] = [];
  let trendPoints: TrendPoint[] = [];
  let lastUpdated: string | null = null;
  let dataSourceLabel = '';
  let currencyBreakdown: { currency: string; recordCount: number }[] = [];
  let warnings: string[] = [];
  let isDemoData = false;
  let provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE' = 'SIMULATED';
  let activePeriod: string | null = params.period || null;

  if (mode === 'saved_simulations') {
    const loaded = await getSavedSimulationRows(reportingCurrency);
    rawRows = loaded.rows;
    lastUpdated = loaded.lastUpdated;
    dataSourceLabel = 'Saved Commercial Simulations (SQLite)';
    provenance = 'SIMULATED';
    currencyBreakdown = [{ currency: reportingCurrency, recordCount: rawRows.length }];
    warnings.push(
      'Displaying saved commercial simulations (point-in-time scenarios). No live CDR/billing feed is connected, and multi-period trends require historical TrafficCommercialRecord entries.'
    );
    warnings.push(
      `Default reporting currency is ${reportingCurrency}. No live FX feed is configured; numeric values reflect nominal 1:1 units.`
    );
    if (loaded.duplicateCorridorCount > 0) {
      warnings.push(
        `${loaded.duplicateCorridorCount} older duplicate simulation record(s) excluded in favor of the latest updated version per corridor (non-destructive).`
      );
    }
  } else if (mode === 'actual_records') {
    provenance = 'ACTUAL';
    dataSourceLabel = 'TrafficCommercialRecord Table (Imported Records)';

    const dbRecords = await prisma.trafficCommercialRecord.findMany({
      where: { isLatest: true },
      include: { country: true, operator: true },
      orderBy: { recordDate: 'asc' }
    });

    periods = Array.from(
      new Set(dbRecords.map(r => `${r.year}-${String(r.month).padStart(2, '0')}`))
    ).sort();

    // Build rows matching country/operator/search (and optional period for table)
    const scopedDb = dbRecords.filter(r => {
      if (!matchesText(r.country.name, params.country)) return false;
      if (!matchesText(r.operator.name, params.operator)) return false;
      return matchesSearch({ country: r.country.name, operator: r.operator.name }, params.search);
    });

    const periodScopedDb = params.period
      ? scopedDb.filter(r => `${r.year}-${String(r.month).padStart(2, '0')}` === params.period)
      : scopedDb;

    const currCounts = new Map<string, number>();
    let latestMs = 0;
    const opMap = new Map<
      string,
      OperatorMetricRow & {
        _incMins: Decimal;
        _outMins: Decimal;
        _incRev: Decimal;
        _subRev: Decimal;
        _rev: Decimal;
        _cost: Decimal;
        _profit: Decimal;
        _currencies: Set<string>;
      }
    >();

    for (const r of periodScopedDb) {
      currCounts.set(r.currency, (currCounts.get(r.currency) || 0) + 1);
      if (r.updatedAt.getTime() > latestMs) latestMs = r.updatedAt.getTime();
      const country = r.country.name.toUpperCase();
      const operator = r.operator.name;
      const key = `${country}::${operator}`;
      let agg = opMap.get(key);
      if (!agg) {
        agg = {
          id: r.id,
          country,
          operator,
          incomingMinutes: 0,
          outgoingMinutes: 0,
          incomingRevenue: 0,
          subscriberRevenue: 0,
          totalRevenue: 0,
          wholesaleCost: 0,
          netProfit: 0,
          profitMarginPct: 0,
          status: 'Healthy',
          provenance: 'ACTUAL',
          currency: r.currency,
          updatedAt: r.updatedAt.toISOString(),
          _incMins: new Decimal(0),
          _outMins: new Decimal(0),
          _incRev: new Decimal(0),
          _subRev: new Decimal(0),
          _rev: new Decimal(0),
          _cost: new Decimal(0),
          _profit: new Decimal(0),
          _currencies: new Set<string>()
        };
        opMap.set(key, agg);
      }
      agg._incMins = agg._incMins.plus(r.calculatedIncomingTraffic);
      agg._outMins = agg._outMins.plus(r.calculatedOutgoingTraffic);
      agg._incRev = agg._incRev.plus(r.incomingRevenue);
      agg._subRev = agg._subRev.plus(r.subscriberRevenue);
      agg._rev = agg._rev.plus(r.totalRevenue);
      agg._cost = agg._cost.plus(r.wholesaleCost);
      agg._profit = agg._profit.plus(r.netProfit);
      agg._currencies.add(r.currency);
    }

    rawRows = Array.from(opMap.values()).map(a => {
      const margin = a._rev.isZero() ? new Decimal(0) : a._profit.dividedBy(a._rev).times(100);
      const profit = round2(a._profit);
      const marginPct = round2(margin);
      return {
        id: a.id,
        country: a.country,
        operator: a.operator,
        incomingMinutes: Math.round(a._incMins.toNumber()),
        outgoingMinutes: Math.round(a._outMins.toNumber()),
        incomingRevenue: round2(a._incRev),
        subscriberRevenue: round2(a._subRev),
        totalRevenue: round2(a._rev),
        wholesaleCost: round2(a._cost),
        netProfit: profit,
        profitMarginPct: marginPct,
        status: classifyPerformance(marginPct, profit),
        provenance: 'ACTUAL',
        currency: a._currencies.size === 1 ? Array.from(a._currencies)[0] : 'MIXED',
        updatedAt: a.updatedAt
      };
    });

    // Respect performance filter on trends too
    const validOps = new Set(
      rawRows
        .filter(r => performance === 'ALL' || r.status === performance)
        .map(r => `${r.country}::${r.operator}`)
    );

    const trendMap = new Map<
      string,
      { incMins: Decimal; outMins: Decimal; incRev: Decimal; subRev: Decimal; rev: Decimal; cost: Decimal; profit: Decimal }
    >();
    for (const r of scopedDb) {
      const key = `${r.country.name.toUpperCase()}::${r.operator.name}`;
      if (performance !== 'ALL' && !validOps.has(key)) continue;
      const pKey = `${r.year}-${String(r.month).padStart(2, '0')}`;
      let t = trendMap.get(pKey);
      if (!t) {
        t = {
          incMins: new Decimal(0),
          outMins: new Decimal(0),
          incRev: new Decimal(0),
          subRev: new Decimal(0),
          rev: new Decimal(0),
          cost: new Decimal(0),
          profit: new Decimal(0)
        };
        trendMap.set(pKey, t);
      }
      t.incMins = t.incMins.plus(direction === 'OUTGOING' ? 0 : r.calculatedIncomingTraffic);
      t.outMins = t.outMins.plus(direction === 'INCOMING' ? 0 : r.calculatedOutgoingTraffic);
      t.incRev = t.incRev.plus(direction === 'OUTGOING' ? 0 : r.incomingRevenue);
      t.subRev = t.subRev.plus(direction === 'INCOMING' ? 0 : r.subscriberRevenue);
      const dRev =
        direction === 'INCOMING'
          ? new Decimal(r.incomingRevenue)
          : direction === 'OUTGOING'
            ? new Decimal(r.subscriberRevenue)
            : new Decimal(r.totalRevenue);
      const dCost = direction === 'INCOMING' ? new Decimal(0) : new Decimal(r.wholesaleCost);
      t.rev = t.rev.plus(dRev);
      t.cost = t.cost.plus(dCost);
      t.profit = t.profit.plus(dRev.minus(dCost));
    }

    trendPoints = Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, t]) => ({
        period,
        incomingMinutes: Math.round(t.incMins.toNumber()),
        outgoingMinutes: Math.round(t.outMins.toNumber()),
        totalRevenue: round2(t.rev),
        wholesaleCost: round2(t.cost),
        netProfit: round2(t.profit),
        profitMarginPct: t.rev.isZero() ? 0 : round2(t.profit.dividedBy(t.rev).times(100))
      }));

    lastUpdated = latestMs > 0 ? new Date(latestMs).toISOString() : null;
    currencyBreakdown = Array.from(currCounts.entries()).map(([currency, recordCount]) => ({
      currency,
      recordCount
    }));

    if (trendPoints.length < 2) {
      warnings.push(
        `Only ${trendPoints.length} reporting period available in TrafficCommercialRecord. Historical trend charts require at least 2 periods.`
      );
    }
    const nonSar = currencyBreakdown.filter(c => c.currency.toUpperCase() !== reportingCurrency);
    if (nonSar.length > 0) {
      warnings.push(
        `Stored record currency mismatch: found ${nonSar.map(c => `${c.recordCount} ${c.currency}`).join(', ')}. Values are shown as stored without silent conversion to ${reportingCurrency}.`
      );
    }
  } else {
    // Explicit isolated DEMONSTRATION DATA (Sample Showcase)
    isDemoData = true;
    provenance = 'SAMPLE';
    const demoRaw = getDemoShowcaseRecords();
    periods = Array.from(new Set(demoRaw.map(r => r.period))).sort();
    activePeriod = params.period && periods.includes(params.period) ? params.period : periods[periods.length - 1];
    dataSourceLabel = `Demonstration Sample Showcase (${activePeriod})`;

    // Determine full-status per operator for the active period first (so performance filter is stable across directions)
    const activePeriodRows = demoRaw.filter(r => r.period === activePeriod);
    rawRows = activePeriodRows.map(r => {
      const incRev = new Decimal(r.incomingMinutes).times(r.incomingRevenueRate);
      const subRev = new Decimal(r.outgoingMinutes).times(r.outgoingRevenueRate);
      const totalRev = incRev.plus(subRev);
      const cost = new Decimal(r.outgoingMinutes).times(r.outgoingCostRate);
      const profit = totalRev.minus(cost);
      const marginPct = totalRev.isZero() ? 0 : round2(profit.dividedBy(totalRev).times(100));
      const profitNum = round2(profit);
      return {
        id: `demo-${r.country}-${r.operator}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        country: r.country,
        operator: r.operator,
        incomingMinutes: r.incomingMinutes,
        outgoingMinutes: r.outgoingMinutes,
        incomingRevenue: round2(incRev),
        subscriberRevenue: round2(subRev),
        totalRevenue: round2(totalRev),
        wholesaleCost: round2(cost),
        netProfit: profitNum,
        profitMarginPct: marginPct,
        status: classifyPerformance(marginPct, profitNum),
        provenance: 'SAMPLE',
        currency: reportingCurrency
      };
    });

    const filteredOpKeys = new Set(
      rawRows
        .filter(
          r =>
            matchesText(r.country, params.country) &&
            matchesText(r.operator, params.operator) &&
            (performance === 'ALL' || r.status === performance) &&
            matchesSearch(r, params.search)
        )
        .map(r => `${r.country}::${r.operator}`)
    );

    const trendMap = new Map<
      string,
      { incMins: Decimal; outMins: Decimal; rev: Decimal; cost: Decimal; profit: Decimal }
    >();
    for (const r of demoRaw) {
      if (!filteredOpKeys.has(`${r.country}::${r.operator}`)) continue;
      const incMins = direction === 'OUTGOING' ? 0 : r.incomingMinutes;
      const outMins = direction === 'INCOMING' ? 0 : r.outgoingMinutes;
      const incRev = direction === 'OUTGOING' ? new Decimal(0) : new Decimal(r.incomingMinutes).times(r.incomingRevenueRate);
      const subRev = direction === 'INCOMING' ? new Decimal(0) : new Decimal(r.outgoingMinutes).times(r.outgoingRevenueRate);
      const rev = incRev.plus(subRev);
      const cost = direction === 'INCOMING' ? new Decimal(0) : new Decimal(r.outgoingMinutes).times(r.outgoingCostRate);
      const profit = rev.minus(cost);

      let t = trendMap.get(r.period);
      if (!t) {
        t = {
          incMins: new Decimal(0),
          outMins: new Decimal(0),
          rev: new Decimal(0),
          cost: new Decimal(0),
          profit: new Decimal(0)
        };
        trendMap.set(r.period, t);
      }
      t.incMins = t.incMins.plus(incMins);
      t.outMins = t.outMins.plus(outMins);
      t.rev = t.rev.plus(rev);
      t.cost = t.cost.plus(cost);
      t.profit = t.profit.plus(profit);
    }

    trendPoints = Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, t]) => ({
        period,
        incomingMinutes: Math.round(t.incMins.toNumber()),
        outgoingMinutes: Math.round(t.outMins.toNumber()),
        totalRevenue: round2(t.rev),
        wholesaleCost: round2(t.cost),
        netProfit: round2(t.profit),
        profitMarginPct: t.rev.isZero() ? 0 : round2(t.profit.dividedBy(t.rev).times(100))
      }));

    currencyBreakdown = [{ currency: reportingCurrency, recordCount: filteredOpKeys.size }];
    warnings.push(
      'DEMONSTRATION DATA — SAMPLE ONLY: Multi-period traffic and revenue analytics shown here illustrate platform capabilities. These figures are NOT live Mobily records and are never persisted or mixed with saved business records.'
    );
  }

  if (direction === 'INCOMING') {
    warnings.push(
      'Traffic direction filter set to Incoming Only: outgoing minutes, subscriber revenue, and outgoing wholesale cost are excluded from this view.'
    );
  } else if (direction === 'OUTGOING') {
    warnings.push(
      'Traffic direction filter set to Outgoing Only: incoming minutes and incoming wholesale revenue are excluded from this view.'
    );
  }

  // Unfiltered dropdown options within active mode
  const countriesOpt = Array.from(new Set(rawRows.map(r => r.country))).sort();
  const operatorsOpt = Array.from(
    new Set(
      rawRows
        .filter(r => matchesText(r.country, params.country))
        .map(r => r.operator)
    )
  ).sort();

  // Apply all filters consistently
  const filteredBase = rawRows.filter(
    r =>
      matchesText(r.country, params.country) &&
      matchesText(r.operator, params.operator) &&
      (performance === 'ALL' || r.status === performance) &&
      matchesSearch(r, params.search)
  );

  // Project directional minutes/financials consistently across KPIs, charts, Sankey & tables
  const projected = filteredBase.map(r => applyDirectionProjection(r, direction));
  const rankedProjected = attachRanks(projected);
  const kpiTotals = summarizeRows(rankedProjected);
  const totalTrafficMinutes = kpiTotals.incomingMinutes + kpiTotals.outgoingMinutes;

  const operatorsDetailed: AnalyticsOperatorRow[] = rankedProjected
    .map(r => {
      const rowTotalTraffic = r.incomingMinutes + r.outgoingMinutes;
      return {
        ...r,
        totalTrafficMinutes: rowTotalTraffic,
        trafficSharePct: pctOf(rowTotalTraffic, totalTrafficMinutes),
        incomingSharePct: pctOf(r.incomingMinutes, kpiTotals.incomingMinutes),
        outgoingSharePct: pctOf(r.outgoingMinutes, kpiTotals.outgoingMinutes),
        revenueSharePct: pctOf(r.totalRevenue, kpiTotals.totalRevenue),
        costSharePct: pctOf(r.wholesaleCost, kpiTotals.wholesaleCost),
        incomingRatePerMin: ratio(r.incomingRevenue, r.incomingMinutes),
        outgoingRatePerMin: ratio(r.subscriberRevenue, r.outgoingMinutes),
        outgoingCostRatePerMin: ratio(r.wholesaleCost, r.outgoingMinutes)
      };
    })
    .sort((a, b) => b.totalRevenue - a.totalRevenue);

  // Country rollup using exact same projected rows
  const countryBase = aggregateByCountry(rankedProjected);
  const countryRevSplit = new Map<string, { incRev: Decimal; subRev: Decimal }>();
  for (const r of rankedProjected) {
    const key = r.country.toUpperCase();
    const cur = countryRevSplit.get(key) || { incRev: new Decimal(0), subRev: new Decimal(0) };
    cur.incRev = cur.incRev.plus(r.incomingRevenue);
    cur.subRev = cur.subRev.plus(r.subscriberRevenue);
    countryRevSplit.set(key, cur);
  }

  const countriesDetailed: AnalyticsCountryRow[] = countryBase.map(c => {
    const split = countryRevSplit.get(c.country) || { incRev: new Decimal(0), subRev: new Decimal(0) };
    const cTraffic = c.incomingMinutes + c.outgoingMinutes;
    return {
      country: c.country,
      operatorCount: c.operatorCount,
      incomingMinutes: c.incomingMinutes,
      outgoingMinutes: c.outgoingMinutes,
      totalTrafficMinutes: cTraffic,
      trafficSharePct: pctOf(cTraffic, totalTrafficMinutes),
      incomingRevenue: round2(split.incRev),
      subscriberRevenue: round2(split.subRev),
      totalRevenue: c.totalRevenue,
      revenueSharePct: pctOf(c.totalRevenue, kpiTotals.totalRevenue),
      wholesaleCost: c.wholesaleCost,
      costSharePct: pctOf(c.wholesaleCost, kpiTotals.wholesaleCost),
      netProfit: c.netProfit,
      profitMarginPct: c.profitMarginPct
    };
  });

  const sankey = buildSankey(rankedProjected);
  const insights = generateInsights({
    operators: operatorsDetailed,
    countries: countriesDetailed,
    totalTraffic: totalTrafficMinutes,
    totalIncoming: kpiTotals.incomingMinutes,
    totalOutgoing: kpiTotals.outgoingMinutes,
    totalRevenue: kpiTotals.totalRevenue,
    direction,
    currency:
      mode === 'actual_records' && currencyBreakdown.length === 1
        ? currencyBreakdown[0].currency
        : mode === 'actual_records' && currencyBreakdown.length > 1
          ? 'MIXED'
          : reportingCurrency,
    provenance
  });

  return {
    meta: {
      mode,
      direction,
      performance,
      activePeriod,
      provenance,
      isDemoData,
      sourceOperator: DEFAULT_SOURCE_OPERATOR,
      sourceCountry: DEFAULT_SOURCE_COUNTRY,
      reportingCurrency,
      lastUpdated,
      dataSourceLabel,
      recordCount: operatorsDetailed.length,
      hasHistoricalTrend: trendPoints.length >= 2,
      currencyBreakdown,
      warnings
    },
    kpis: {
      ...kpiTotals,
      totalTrafficMinutes,
      incomingTrafficSharePct: pctOf(kpiTotals.incomingMinutes, totalTrafficMinutes),
      outgoingTrafficSharePct: pctOf(kpiTotals.outgoingMinutes, totalTrafficMinutes),
      incomingRevenueSharePct: pctOf(kpiTotals.incomingRevenue, kpiTotals.totalRevenue),
      outgoingRevenueSharePct: pctOf(kpiTotals.subscriberRevenue, kpiTotals.totalRevenue)
    },
    trends: { points: trendPoints },
    byCountry: countriesDetailed,
    byOperator: operatorsDetailed,
    sankey,
    insights,
    filterOptions: {
      countries: countriesOpt,
      operators: operatorsOpt,
      periods
    },
    syncStatus: {
      connectors,
      lastImportAt: lastImport ? lastImport.uploadedAt.toISOString() : null
    }
  };
}
