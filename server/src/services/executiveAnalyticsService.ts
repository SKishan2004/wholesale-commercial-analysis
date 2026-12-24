import Decimal from 'decimal.js';
import { prisma } from '../db/prismaClient';
import {
  DEFAULT_SOURCE_COUNTRY,
  DEFAULT_SOURCE_OPERATOR,
  getDefaultReportingCurrency
} from '../config/currencyConfig';
import { getAllConnectorStatuses } from './connectors/connectorRegistry';
import { ConnectorStatusSnapshot } from './connectors/connectorInterface';
import { getAllSimulations } from './simulationRepository';
import { getDemoShowcaseRecords } from './demoShowcaseDataset';

export type ExecutiveDataMode = 'saved_simulations' | 'actual_records' | 'demo_sample';
export type PerformanceStatus = 'Strong' | 'Healthy' | 'Low Margin' | 'Loss-Making';

export interface ExecutiveFilterParams {
  mode?: ExecutiveDataMode;
  country?: string;
  operator?: string;
  search?: string;
  period?: string;
}

export interface OperatorMetricRow {
  id?: string;
  country: string;
  operator: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
  status: PerformanceStatus;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
  currency: string;
  updatedAt?: string;
  scenarioName?: string;
  marginRank?: number;
  netProfitRank?: number;
}

export interface CountryMetricRow {
  country: string;
  operatorCount: number;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

export interface TrendPoint {
  period: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

export interface SankeyGraph {
  nodes: { name: string; depth?: number }[];
  links: { source: string; target: string; value: number }[];
}

export interface KpiDeltaSet {
  incomingMinutesPct: number | null;
  outgoingMinutesPct: number | null;
  totalRevenuePct: number | null;
  wholesaleCostPct: number | null;
  netProfitPct: number | null;
  profitMarginDiffPts: number | null;
}

export interface ExecutiveOverviewResponse {
  meta: {
    mode: ExecutiveDataMode;
    provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
    isDemoData: boolean;
    sourceOperator: string;
    sourceCountry: string;
    reportingCurrency: string;
    lastUpdated: string | null;
    dataSourceLabel: string;
    recordCount: number;
    hasHistoricalTrend: boolean;
    comparisonPeriodAvailable: boolean;
    comparisonLabel: string | null;
    currencyBreakdown: { currency: string; recordCount: number }[];
    warnings: string[];
  };
  kpis: {
    incomingMinutes: number;
    outgoingMinutes: number;
    incomingRevenue: number;
    subscriberRevenue: number;
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
    previousPeriod: Omit<TrendPoint, 'period'> | null;
    deltas: KpiDeltaSet | null;
  };
  trends: {
    points: TrendPoint[];
  };
  byCountry: CountryMetricRow[];
  byOperator: OperatorMetricRow[];
  sankey: SankeyGraph;
  filterOptions: {
    countries: string[];
    operators: string[];
    periods: string[];
  };
  syncStatus: {
    connectors: ConnectorStatusSnapshot[];
    lastImportAt: string | null;
  };
}

export function round2(val: Decimal | number): number {
  return new Decimal(val || 0).toDecimalPlaces(2).toNumber();
}

export function classifyPerformance(profitMarginPct: number, netProfit: number): PerformanceStatus {
  if (netProfit < 0 || profitMarginPct < 0) return 'Loss-Making';
  if (profitMarginPct >= 40) return 'Strong';
  if (profitMarginPct >= 15) return 'Healthy';
  return 'Low Margin';
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return new Decimal(current - previous)
    .dividedBy(Math.abs(previous))
    .times(100)
    .toDecimalPlaces(2)
    .toNumber();
}

export function matchesText(haystack: string, needle?: string): boolean {
  if (!needle) return true;
  return haystack.trim().toLowerCase() === needle.trim().toLowerCase();
}

export function matchesSearch(row: { country: string; operator: string; scenarioName?: string }, search?: string): boolean {
  if (!search || !search.trim()) return true;
  const q = search.trim().toLowerCase();
  return (
    row.country.toLowerCase().includes(q) ||
    row.operator.toLowerCase().includes(q) ||
    (row.scenarioName || '').toLowerCase().includes(q)
  );
}

export function aggregateByCountry(rows: OperatorMetricRow[]): CountryMetricRow[] {
  const map = new Map<
    string,
    {
      operators: Set<string>;
      incMins: Decimal;
      outMins: Decimal;
      rev: Decimal;
      cost: Decimal;
      profit: Decimal;
    }
  >();

  for (const row of rows) {
    const key = row.country.toUpperCase();
    let agg = map.get(key);
    if (!agg) {
      agg = {
        operators: new Set<string>(),
        incMins: new Decimal(0),
        outMins: new Decimal(0),
        rev: new Decimal(0),
        cost: new Decimal(0),
        profit: new Decimal(0)
      };
      map.set(key, agg);
    }
    agg.operators.add(row.operator);
    agg.incMins = agg.incMins.plus(row.incomingMinutes);
    agg.outMins = agg.outMins.plus(row.outgoingMinutes);
    agg.rev = agg.rev.plus(row.totalRevenue);
    agg.cost = agg.cost.plus(row.wholesaleCost);
    agg.profit = agg.profit.plus(row.netProfit);
  }

  return Array.from(map.entries())
    .map(([country, a]) => {
      const margin = a.rev.isZero() ? new Decimal(0) : a.profit.dividedBy(a.rev).times(100);
      return {
        country,
        operatorCount: a.operators.size,
        incomingMinutes: Math.round(a.incMins.toNumber()),
        outgoingMinutes: Math.round(a.outMins.toNumber()),
        totalRevenue: round2(a.rev),
        wholesaleCost: round2(a.cost),
        netProfit: round2(a.profit),
        profitMarginPct: round2(margin)
      };
    })
    .sort((a, b) => b.totalRevenue - a.totalRevenue);
}

export function buildSankey(rows: OperatorMetricRow[]): SankeyGraph {
  const sourceLabel = `${DEFAULT_SOURCE_OPERATOR} (KSA)`;
  const nodesMap = new Map<string, { name: string; depth: number }>();
  const linkTotals = new Map<string, number>();

  const addLink = (source: string, target: string, value: number) => {
    if (value <= 0 || source === target) return;
    const key = `${source}|||${target}`;
    linkTotals.set(key, (linkTotals.get(key) || 0) + value);
  };

  if (rows.length === 0) {
    return { nodes: [], links: [] };
  }

  nodesMap.set(sourceLabel, { name: sourceLabel, depth: 0 });

  for (const row of rows) {
    const totalTraffic = Math.round(row.incomingMinutes + row.outgoingMinutes);
    if (totalTraffic <= 0) continue;

    // Suffix labels if an operator name matches a country name to prevent Sankey cycles
    const countryNode = row.country.toUpperCase();
    const operatorNode =
      row.operator.trim().toUpperCase() === countryNode
        ? `${row.operator} (Operator)`
        : row.operator;

    nodesMap.set(countryNode, { name: countryNode, depth: 1 });
    nodesMap.set(operatorNode, { name: operatorNode, depth: 2 });

    addLink(sourceLabel, countryNode, totalTraffic);
    addLink(countryNode, operatorNode, totalTraffic);
  }

  const links = Array.from(linkTotals.entries()).map(([key, value]) => {
    const [source, target] = key.split('|||');
    return { source, target, value: Math.round(value) };
  });

  // Only keep nodes that appear in at least one positive link
  const connectedNames = new Set<string>();
  for (const l of links) {
    connectedNames.add(l.source);
    connectedNames.add(l.target);
  }

  const nodes = Array.from(nodesMap.values()).filter(n => connectedNames.has(n.name));
  return { nodes, links };
}

export function summarizeRows(rows: OperatorMetricRow[]) {
  let incMins = new Decimal(0);
  let outMins = new Decimal(0);
  let incRev = new Decimal(0);
  let subRev = new Decimal(0);
  let rev = new Decimal(0);
  let cost = new Decimal(0);
  let profit = new Decimal(0);

  for (const r of rows) {
    incMins = incMins.plus(r.incomingMinutes);
    outMins = outMins.plus(r.outgoingMinutes);
    incRev = incRev.plus(r.incomingRevenue);
    subRev = subRev.plus(r.subscriberRevenue);
    rev = rev.plus(r.totalRevenue);
    cost = cost.plus(r.wholesaleCost);
    profit = profit.plus(r.netProfit);
  }

  const margin = rev.isZero() ? new Decimal(0) : profit.dividedBy(rev).times(100);
  return {
    incomingMinutes: Math.round(incMins.toNumber()),
    outgoingMinutes: Math.round(outMins.toNumber()),
    incomingRevenue: round2(incRev),
    subscriberRevenue: round2(subRev),
    totalRevenue: round2(rev),
    wholesaleCost: round2(cost),
    netProfit: round2(profit),
    profitMarginPct: round2(margin)
  };
}

export function attachRanks(rows: OperatorMetricRow[]): OperatorMetricRow[] {
  const byProfit = [...rows].sort((a, b) => b.netProfit - a.netProfit);
  const byMargin = [...rows].sort((a, b) => b.profitMarginPct - a.profitMarginPct);

  const profitRankMap = new Map<string, number>();
  const marginRankMap = new Map<string, number>();

  byProfit.forEach((r, i) => profitRankMap.set(r.id || `${r.country}::${r.operator}`, i + 1));
  byMargin.forEach((r, i) => marginRankMap.set(r.id || `${r.country}::${r.operator}`, i + 1));

  return rows.map(r => {
    const key = r.id || `${r.country}::${r.operator}`;
    return {
      ...r,
      netProfitRank: profitRankMap.get(key),
      marginRank: marginRankMap.get(key)
    };
  });
}

export async function getSavedSimulationRows(reportingCurrency: string): Promise<{
  rows: OperatorMetricRow[];
  lastUpdated: string | null;
  duplicateCorridorCount: number;
}> {
  const [rawSimMeta, calculatedSims] = await Promise.all([
    prisma.commercialSimulation.findMany({
      where: { isSaved: true },
      select: { id: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' }
    }),
    getAllSimulations()
  ]);

  const updatedMap = new Map<string, Date>();
  for (const m of rawSimMeta) {
    updatedMap.set(m.id, m.updatedAt);
  }

  // Deduplicate read-only by corridor (keep most recently updated saved simulation per country+operator)
  const savedOnly = calculatedSims.filter(s => s.isSaved === true);
  savedOnly.sort((a, b) => {
    const ta = a.id ? updatedMap.get(a.id)?.getTime() || 0 : 0;
    const tb = b.id ? updatedMap.get(b.id)?.getTime() || 0 : 0;
    return tb - ta;
  });

  const seen = new Set<string>();
  const rows: OperatorMetricRow[] = [];
  let duplicateCorridorCount = 0;
  let latestMs = 0;

  for (const sim of savedOnly) {
    const country = (sim.destinationCountry || 'UNSPECIFIED').trim().toUpperCase();
    const operator = (sim.destinationOperator || sim.name || 'Unnamed Operator').trim();
    const key = `${country}::${operator.toLowerCase()}`;

    if (seen.has(key)) {
      duplicateCorridorCount++;
      continue;
    }
    seen.add(key);

    const ts = sim.id ? updatedMap.get(sim.id) : undefined;
    if (ts && ts.getTime() > latestMs) latestMs = ts.getTime();

    const margin = round2(sim.totals.profitMarginPct);
    const profit = round2(sim.totals.netProfit);

    rows.push({
      id: sim.id,
      country,
      operator,
      incomingMinutes: Math.round(sim.totals.totalIncomingTraffic),
      outgoingMinutes: Math.round(sim.totals.totalOutgoingTraffic),
      incomingRevenue: round2(sim.totals.totalIncomingRevenue),
      subscriberRevenue: round2(sim.totals.totalSubscriberRevenue),
      totalRevenue: round2(sim.totals.totalRevenue),
      wholesaleCost: round2(sim.totals.totalWholesaleCost),
      netProfit: profit,
      profitMarginPct: margin,
      status: classifyPerformance(margin, profit),
      provenance: 'SIMULATED',
      currency: reportingCurrency,
      updatedAt: ts ? ts.toISOString() : undefined,
      scenarioName: sim.name
    });
  }

  return {
    rows,
    lastUpdated: latestMs > 0 ? new Date(latestMs).toISOString() : null,
    duplicateCorridorCount
  };
}

export async function getExecutiveOverview(
  params: ExecutiveFilterParams = {}
): Promise<ExecutiveOverviewResponse> {
  const mode: ExecutiveDataMode = params.mode || 'saved_simulations';
  const reportingCurrency = getDefaultReportingCurrency();

  const [lastImport, connectors] = await Promise.all([
    prisma.importJob.findFirst({ orderBy: { uploadedAt: 'desc' }, select: { uploadedAt: true } }),
    Promise.resolve(getAllConnectorStatuses())
  ]);

  const syncStatus = {
    connectors,
    lastImportAt: lastImport ? lastImport.uploadedAt.toISOString() : null
  };

  if (mode === 'saved_simulations') {
    const { rows: allRows, lastUpdated, duplicateCorridorCount } = await getSavedSimulationRows(reportingCurrency);
    const countries = Array.from(new Set(allRows.map(r => r.country))).sort();
    const operators = Array.from(
      new Set(
        allRows
          .filter(r => matchesText(r.country, params.country))
          .map(r => r.operator)
      )
    ).sort();

    const filtered = allRows.filter(
      r =>
        matchesText(r.country, params.country) &&
        matchesText(r.operator, params.operator) &&
        matchesSearch(r, params.search)
    );
    const ranked = attachRanks(filtered);
    const kpiTotals = summarizeRows(ranked);

    const warnings: string[] = [
      'Showing saved commercial simulations (no live CDR/billing feed connected). Simulation records represent point-in-time scenarios, not multi-month historical trends.',
      `Default reporting currency is ${reportingCurrency}. No live FX feed is configured; saved numeric values are displayed at nominal 1:1 units.`
    ];
    if (duplicateCorridorCount > 0) {
      warnings.push(
        `${duplicateCorridorCount} older duplicate simulation record(s) for the same corridor were excluded in favor of the latest updated version (no records deleted).`
      );
    }

    return {
      meta: {
        mode,
        provenance: 'SIMULATED',
        isDemoData: false,
        sourceOperator: DEFAULT_SOURCE_OPERATOR,
        sourceCountry: DEFAULT_SOURCE_COUNTRY,
        reportingCurrency,
        lastUpdated,
        dataSourceLabel: 'Saved Commercial Simulations (SQLite)',
        recordCount: ranked.length,
        hasHistoricalTrend: false,
        comparisonPeriodAvailable: false,
        comparisonLabel: null,
        currencyBreakdown: [{ currency: reportingCurrency, recordCount: ranked.length }],
        warnings
      },
      kpis: {
        ...kpiTotals,
        previousPeriod: null,
        deltas: null
      },
      trends: { points: [] },
      byCountry: aggregateByCountry(ranked),
      byOperator: ranked.sort((a, b) => b.profitMarginPct - a.profitMarginPct),
      sankey: buildSankey(ranked),
      filterOptions: { countries, operators, periods: [] },
      syncStatus
    };
  }

  if (mode === 'actual_records') {
    const dbRecords = await prisma.trafficCommercialRecord.findMany({
      where: { isLatest: true },
      include: { country: true, operator: true, carrier: true },
      orderBy: { recordDate: 'asc' }
    });

    const countries = Array.from(new Set(dbRecords.map(r => r.country.name.toUpperCase()))).sort();
    const operators = Array.from(
      new Set(
        dbRecords
          .filter(r => matchesText(r.country.name, params.country))
          .map(r => r.operator.name)
      )
    ).sort();
    const periods = Array.from(
      new Set(dbRecords.map(r => `${r.year}-${String(r.month).padStart(2, '0')}`))
    ).sort();

    const filteredDb = dbRecords.filter(r => {
      const pKey = `${r.year}-${String(r.month).padStart(2, '0')}`;
      if (params.period && pKey !== params.period) return false;
      if (!matchesText(r.country.name, params.country)) return false;
      if (!matchesText(r.operator.name, params.operator)) return false;
      return matchesSearch({ country: r.country.name, operator: r.operator.name }, params.search);
    });

    // Currency breakdown
    const currCounts = new Map<string, number>();
    let latestMs = 0;
    for (const r of filteredDb) {
      currCounts.set(r.currency, (currCounts.get(r.currency) || 0) + 1);
      if (r.updatedAt.getTime() > latestMs) latestMs = r.updatedAt.getTime();
    }

    // Group by country+operator
    const opMap = new Map<string, OperatorMetricRow & { _incMins: Decimal; _outMins: Decimal; _incRev: Decimal; _subRev: Decimal; _rev: Decimal; _cost: Decimal; _profit: Decimal; _currencies: Set<string> }>();
    const trendMap = new Map<string, { incMins: Decimal; outMins: Decimal; rev: Decimal; cost: Decimal; profit: Decimal }>();

    for (const r of filteredDb) {
      const country = r.country.name.toUpperCase();
      const operator = r.operator.name;
      const key = `${country}::${operator}`;
      const pKey = `${r.year}-${String(r.month).padStart(2, '0')}`;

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

      let t = trendMap.get(pKey);
      if (!t) {
        t = {
          incMins: new Decimal(0),
          outMins: new Decimal(0),
          rev: new Decimal(0),
          cost: new Decimal(0),
          profit: new Decimal(0)
        };
        trendMap.set(pKey, t);
      }
      t.incMins = t.incMins.plus(r.calculatedIncomingTraffic);
      t.outMins = t.outMins.plus(r.calculatedOutgoingTraffic);
      t.rev = t.rev.plus(r.totalRevenue);
      t.cost = t.cost.plus(r.wholesaleCost);
      t.profit = t.profit.plus(r.netProfit);
    }

    const opRows: OperatorMetricRow[] = Array.from(opMap.values()).map(a => {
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

    const ranked = attachRanks(opRows);
    const kpiTotals = summarizeRows(ranked);
    const trendPoints: TrendPoint[] = Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, t]) => {
        const margin = t.rev.isZero() ? new Decimal(0) : t.profit.dividedBy(t.rev).times(100);
        return {
          period,
          incomingMinutes: Math.round(t.incMins.toNumber()),
          outgoingMinutes: Math.round(t.outMins.toNumber()),
          totalRevenue: round2(t.rev),
          wholesaleCost: round2(t.cost),
          netProfit: round2(t.profit),
          profitMarginPct: round2(margin)
        };
      });

    const hasHistoricalTrend = trendPoints.length >= 2;
    const previousPeriod = hasHistoricalTrend
      ? (() => {
          const prev = trendPoints[trendPoints.length - 2];
          return {
            incomingMinutes: prev.incomingMinutes,
            outgoingMinutes: prev.outgoingMinutes,
            totalRevenue: prev.totalRevenue,
            wholesaleCost: prev.wholesaleCost,
            netProfit: prev.netProfit,
            profitMarginPct: prev.profitMarginPct
          };
        })()
      : null;

    const latestTrend = hasHistoricalTrend ? trendPoints[trendPoints.length - 1] : null;
    const deltas: KpiDeltaSet | null =
      hasHistoricalTrend && previousPeriod && latestTrend
        ? {
            incomingMinutesPct: pctChange(latestTrend.incomingMinutes, previousPeriod.incomingMinutes),
            outgoingMinutesPct: pctChange(latestTrend.outgoingMinutes, previousPeriod.outgoingMinutes),
            totalRevenuePct: pctChange(latestTrend.totalRevenue, previousPeriod.totalRevenue),
            wholesaleCostPct: pctChange(latestTrend.wholesaleCost, previousPeriod.wholesaleCost),
            netProfitPct: pctChange(latestTrend.netProfit, previousPeriod.netProfit),
            profitMarginDiffPts: round2(latestTrend.profitMarginPct - previousPeriod.profitMarginPct)
          }
        : null;

    const currencyBreakdown = Array.from(currCounts.entries()).map(([currency, recordCount]) => ({
      currency,
      recordCount
    }));
    const warnings: string[] = [];
    if (filteredDb.length === 0) {
      warnings.push('No TrafficCommercialRecord rows match the current filters.');
    }
    if (!hasHistoricalTrend) {
      warnings.push(
        `Only ${trendPoints.length} reporting period found in TrafficCommercialRecord. Multi-period trends and period-over-period KPI comparisons require at least 2 historical periods.`
      );
    }
    const nonSar = currencyBreakdown.filter(c => c.currency.toUpperCase() !== reportingCurrency);
    if (nonSar.length > 0) {
      warnings.push(
        `Stored record currency mismatch: found ${nonSar.map(c => `${c.recordCount} ${c.currency}`).join(', ')}. No FX conversion feed is configured — values are shown as stored without silent conversion to ${reportingCurrency}.`
      );
    }

    return {
      meta: {
        mode,
        provenance: 'ACTUAL',
        isDemoData: false,
        sourceOperator: DEFAULT_SOURCE_OPERATOR,
        sourceCountry: DEFAULT_SOURCE_COUNTRY,
        reportingCurrency,
        lastUpdated: latestMs > 0 ? new Date(latestMs).toISOString() : null,
        dataSourceLabel: 'TrafficCommercialRecord Table (Imported Records)',
        recordCount: filteredDb.length,
        hasHistoricalTrend,
        comparisonPeriodAvailable: hasHistoricalTrend,
        comparisonLabel: hasHistoricalTrend
          ? `${trendPoints[trendPoints.length - 1].period} vs ${trendPoints[trendPoints.length - 2].period}`
          : null,
        currencyBreakdown,
        warnings
      },
      kpis: {
        ...kpiTotals,
        previousPeriod,
        deltas
      },
      trends: { points: trendPoints },
      byCountry: aggregateByCountry(ranked),
      byOperator: ranked.sort((a, b) => b.profitMarginPct - a.profitMarginPct),
      sankey: buildSankey(ranked),
      filterOptions: { countries, operators, periods },
      syncStatus
    };
  }

  // Explicit opt-in DEMONSTRATION DATA (Sample Showcase) — never saved to DB, never mixed with saved/actual rows
  const demoRaw = getDemoShowcaseRecords();
  const countries = Array.from(new Set(demoRaw.map(r => r.country))).sort();
  const operators = Array.from(
    new Set(
      demoRaw
        .filter(r => matchesText(r.country, params.country))
        .map(r => r.operator)
    )
  ).sort();
  const periods = Array.from(new Set(demoRaw.map(r => r.period))).sort();

  const filteredByScope = demoRaw.filter(
    r =>
      matchesText(r.country, params.country) &&
      matchesText(r.operator, params.operator) &&
      matchesSearch({ country: r.country, operator: r.operator }, params.search)
  );

  // Build full trend points across all periods in current country/operator filter
  const trendMap = new Map<string, { incMins: Decimal; outMins: Decimal; rev: Decimal; cost: Decimal; profit: Decimal }>();
  for (const r of filteredByScope) {
    const incRev = new Decimal(r.incomingMinutes).times(r.incomingRevenueRate);
    const subRev = new Decimal(r.outgoingMinutes).times(r.outgoingRevenueRate);
    const totalRev = incRev.plus(subRev);
    const cost = new Decimal(r.outgoingMinutes).times(r.outgoingCostRate);
    const profit = totalRev.minus(cost);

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
    t.incMins = t.incMins.plus(r.incomingMinutes);
    t.outMins = t.outMins.plus(r.outgoingMinutes);
    t.rev = t.rev.plus(totalRev);
    t.cost = t.cost.plus(cost);
    t.profit = t.profit.plus(profit);
  }

  const trendPoints: TrendPoint[] = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, t]) => {
      const margin = t.rev.isZero() ? new Decimal(0) : t.profit.dividedBy(t.rev).times(100);
      return {
        period,
        incomingMinutes: Math.round(t.incMins.toNumber()),
        outgoingMinutes: Math.round(t.outMins.toNumber()),
        totalRevenue: round2(t.rev),
        wholesaleCost: round2(t.cost),
        netProfit: round2(t.profit),
        profitMarginPct: round2(margin)
      };
    });

  // For KPI/table breakdown: use selected period if specified, otherwise latest period (so MoM comparison is exact!)
  const activePeriod = params.period && periods.includes(params.period)
    ? params.period
    : periods[periods.length - 1];
  const activeIdx = periods.indexOf(activePeriod);
  const prevPeriodKey = activeIdx > 0 ? periods[activeIdx - 1] : null;

  const activeRows = filteredByScope.filter(r => r.period === activePeriod);
  const opRows: OperatorMetricRow[] = activeRows.map(r => {
    const incRev = new Decimal(r.incomingMinutes).times(r.incomingRevenueRate);
    const subRev = new Decimal(r.outgoingMinutes).times(r.outgoingRevenueRate);
    const totalRev = incRev.plus(subRev);
    const cost = new Decimal(r.outgoingMinutes).times(r.outgoingCostRate);
    const profit = totalRev.minus(cost);
    const margin = totalRev.isZero() ? new Decimal(0) : profit.dividedBy(totalRev).times(100);
    const profitNum = round2(profit);
    const marginPct = round2(margin);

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

  const ranked = attachRanks(opRows);
  const kpiTotals = summarizeRows(ranked);

  const prevPoint = prevPeriodKey ? trendPoints.find(t => t.period === prevPeriodKey) || null : null;
  const previousPeriod = prevPoint
    ? {
        incomingMinutes: prevPoint.incomingMinutes,
        outgoingMinutes: prevPoint.outgoingMinutes,
        totalRevenue: prevPoint.totalRevenue,
        wholesaleCost: prevPoint.wholesaleCost,
        netProfit: prevPoint.netProfit,
        profitMarginPct: prevPoint.profitMarginPct
      }
    : null;

  const deltas: KpiDeltaSet | null = previousPeriod
    ? {
        incomingMinutesPct: pctChange(kpiTotals.incomingMinutes, previousPeriod.incomingMinutes),
        outgoingMinutesPct: pctChange(kpiTotals.outgoingMinutes, previousPeriod.outgoingMinutes),
        totalRevenuePct: pctChange(kpiTotals.totalRevenue, previousPeriod.totalRevenue),
        wholesaleCostPct: pctChange(kpiTotals.wholesaleCost, previousPeriod.wholesaleCost),
        netProfitPct: pctChange(kpiTotals.netProfit, previousPeriod.netProfit),
        profitMarginDiffPts: round2(kpiTotals.profitMarginPct - previousPeriod.profitMarginPct)
      }
    : null;

  return {
    meta: {
      mode,
      provenance: 'SAMPLE',
      isDemoData: true,
      sourceOperator: DEFAULT_SOURCE_OPERATOR,
      sourceCountry: DEFAULT_SOURCE_COUNTRY,
      reportingCurrency,
      lastUpdated: null,
      dataSourceLabel: `Demonstration Sample Showcase (${activePeriod})`,
      recordCount: ranked.length,
      hasHistoricalTrend: trendPoints.length >= 2,
      comparisonPeriodAvailable: Boolean(previousPeriod),
      comparisonLabel: previousPeriod ? `${activePeriod} vs ${prevPeriodKey}` : null,
      currencyBreakdown: [{ currency: reportingCurrency, recordCount: ranked.length }],
      warnings: [
        'DEMONSTRATION DATA — SAMPLE ONLY: Values shown here illustrate platform capabilities with multi-period trends and multi-country flows. These figures are NOT live Mobily data and are NOT saved to the database.'
      ]
    },
    kpis: {
      ...kpiTotals,
      previousPeriod,
      deltas
    },
    trends: { points: trendPoints },
    byCountry: aggregateByCountry(ranked),
    byOperator: ranked.sort((a, b) => b.profitMarginPct - a.profitMarginPct),
    sankey: buildSankey(ranked),
    filterOptions: { countries, operators, periods },
    syncStatus
  };
}

export interface RankingQueryParams {
  country?: string;
  operator?: string;
  search?: string;
  rankBy?: 'profitMarginPct' | 'netProfit';
  sortBy?:
    | 'country'
    | 'operator'
    | 'incomingMinutes'
    | 'outgoingMinutes'
    | 'totalRevenue'
    | 'wholesaleCost'
    | 'netProfit'
    | 'profitMarginPct';
  sortDir?: 'asc' | 'desc';
}

export async function getOperatorProfitabilityRanking(params: RankingQueryParams = {}) {
  const reportingCurrency = getDefaultReportingCurrency();
  const { rows: allRows, lastUpdated, duplicateCorridorCount } = await getSavedSimulationRows(reportingCurrency);

  const countries = Array.from(new Set(allRows.map(r => r.country))).sort();
  const operators = Array.from(
    new Set(
      allRows
        .filter(r => matchesText(r.country, params.country))
        .map(r => r.operator)
    )
  ).sort();

  const filtered = allRows.filter(
    r =>
      matchesText(r.country, params.country) &&
      matchesText(r.operator, params.operator) &&
      matchesSearch(r, params.search)
  );

  const ranked = attachRanks(filtered);
  const rankBy = params.rankBy || 'profitMarginPct';
  const sortBy = params.sortBy || rankBy;
  const sortDir = params.sortDir || 'desc';
  const dirMult = sortDir === 'asc' ? 1 : -1;

  ranked.sort((a, b) => {
    const va = a[sortBy];
    const vb = b[sortBy];
    if (typeof va === 'string' && typeof vb === 'string') {
      return va.localeCompare(vb) * dirMult;
    }
    return ((Number(va) || 0) - (Number(vb) || 0)) * dirMult;
  });

  const totals = summarizeRows(ranked);

  return {
    meta: {
      sourceOperator: DEFAULT_SOURCE_OPERATOR,
      sourceCountry: DEFAULT_SOURCE_COUNTRY,
      reportingCurrency,
      provenance: 'SIMULATED' as const,
      lastUpdated,
      duplicateCorridorCount,
      rankBy,
      sortBy,
      sortDir,
      totalRecords: ranked.length
    },
    totals,
    filterOptions: { countries, operators },
    rankings: ranked
  };
}
