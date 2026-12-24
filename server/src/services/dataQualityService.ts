import { prisma } from '../db/prismaClient';
import { DEFAULT_SOURCE_COUNTRY, DEFAULT_SOURCE_OPERATOR } from '../config/currencyConfig';
import { SUPPORTED_CURRENCIES_SET } from './stagedImportService';

export interface QualityIssueRow {
  id: string;
  source: 'DB_RECORD' | 'SIMULATION';
  recordId: string;
  corridor: string;
  category:
    | 'MISSING_TRAFFIC'
    | 'MISSING_RATE'
    | 'INVALID_OPERATOR'
    | 'DUPLICATE_RECORD'
    | 'INVALID_CURRENCY'
    | 'INVALID_PERIOD'
    | 'IMPOSSIBLE_TRAFFIC'
    | 'SHARE_GROUP_NOT_100'
    | 'REVENUE_COST_MISMATCH';
  severity: 'ERROR' | 'WARNING';
  message: string;
}

export async function getDataQualityDashboard() {
  const [records, audits, simulations] = await Promise.all([
    prisma.trafficCommercialRecord.findMany({
      where: { isLatest: true },
      include: {
        country: true,
        operator: true,
        carrier: true,
        route: true,
        customer: true
      },
      orderBy: { recordDate: 'desc' }
    }),
    prisma.dataQualityAudit.findMany({
      orderBy: { checkedAt: 'desc' },
      take: 20
    }),
    prisma.commercialSimulation.findMany({
      where: { isSaved: true },
      include: { carriers: true }
    })
  ]);

  const issues: QualityIssueRow[] = [];
  const keyCounts = new Map<string, number>();
  const shareGroups = new Map<string, { out: number; inc: number }>();

  let missingValues = 0;
  let validCount = 0;
  let attentionCount = 0;
  let failedCount = 0;

  for (const r of records) {
    const corridor = `${r.country.name} / ${r.operator.name}`;
    const dStr = r.recordDate.toISOString().split('T')[0];
    const rowKey = r.recordKey || `${dStr}|${r.customer.code}|${r.operator.code}|${r.carrier.code}|${r.route.code}|${r.trafficDirection}`;
    keyCounts.set(rowKey, (keyCounts.get(rowKey) || 0) + 1);

    let hasErr = false;
    let hasWarn = false;

    if (r.outgoingMinutes < 0 || r.incomingMinutes < 0) {
      hasErr = true;
      issues.push({
        id: `${r.id}-neg`,
        source: 'DB_RECORD',
        recordId: r.id,
        corridor,
        category: 'IMPOSSIBLE_TRAFFIC',
        severity: 'ERROR',
        message: `Negative traffic volume (${r.outgoingMinutes} out / ${r.incomingMinutes} inc).`
      });
    }
    if (r.outgoingMinutes === 0 && r.incomingMinutes === 0) {
      hasWarn = true;
      missingValues++;
      issues.push({
        id: `${r.id}-zero-traffic`,
        source: 'DB_RECORD',
        recordId: r.id,
        corridor,
        category: 'MISSING_TRAFFIC',
        severity: 'WARNING',
        message: 'Both incoming and outgoing traffic minutes are zero.'
      });
    }
    if (r.incomingRevenueRate <= 0 && r.outgoingCostRate <= 0) {
      hasWarn = true;
      missingValues++;
      issues.push({
        id: `${r.id}-zero-rates`,
        source: 'DB_RECORD',
        recordId: r.id,
        corridor,
        category: 'MISSING_RATE',
        severity: 'WARNING',
        message: 'Commercial incoming and outgoing cost rates are both 0.'
      });
    }
    if (!r.operator.name || r.operator.name.trim().length < 2) {
      hasErr = true;
      issues.push({
        id: `${r.id}-op`,
        source: 'DB_RECORD',
        recordId: r.id,
        corridor,
        category: 'INVALID_OPERATOR',
        severity: 'ERROR',
        message: 'Invalid or empty destination operator name.'
      });
    }
    if (!SUPPORTED_CURRENCIES_SET.has((r.currency || '').toUpperCase())) {
      hasErr = true;
      issues.push({
        id: `${r.id}-ccy`,
        source: 'DB_RECORD',
        recordId: r.id,
        corridor,
        category: 'INVALID_CURRENCY',
        severity: 'ERROR',
        message: `Unrecognized currency "${r.currency}".`
      });
    }
    if (r.year < 2000 || r.year > 2100 || r.month < 1 || r.month > 12) {
      hasErr = true;
      issues.push({
        id: `${r.id}-period`,
        source: 'DB_RECORD',
        recordId: r.id,
        corridor,
        category: 'INVALID_PERIOD',
        severity: 'ERROR',
        message: `Invalid reporting period ${r.year}-${r.month}.`
      });
    }

    // Check internal consistency of stored revenue vs incoming + subscriber revenue
    const revSum = r.incomingRevenue + r.subscriberRevenue;
    if (Math.abs(r.totalRevenue - revSum) > 1.0) {
      hasWarn = true;
      issues.push({
        id: `${r.id}-rev`,
        source: 'DB_RECORD',
        recordId: r.id,
        corridor,
        category: 'REVENUE_COST_MISMATCH',
        severity: 'WARNING',
        message: `Total revenue (${r.totalRevenue.toFixed(2)}) differs from incoming + subscriber revenue (${revSum.toFixed(2)}).`
      });
    }

    const outPct = r.outgoingShare > 0 && r.outgoingShare <= 1 ? r.outgoingShare * 100 : r.outgoingShare;
    const incPct = r.incomingShare > 0 && r.incomingShare <= 1 ? r.incomingShare * 100 : r.incomingShare;
    const grpKey = `${dStr}|${r.country.name.toUpperCase()}|${r.trafficDirection}`;
    const g = shareGroups.get(grpKey) || { out: 0, inc: 0 };
    g.out += outPct;
    g.inc += incPct;
    shareGroups.set(grpKey, g);

    if (hasErr) failedCount++;
    else if (hasWarn) attentionCount++;
    else validCount++;
  }

  for (const [k, cnt] of keyCounts.entries()) {
    if (cnt > 1) {
      issues.push({
        id: `dup-${k}`,
        source: 'DB_RECORD',
        recordId: k,
        corridor: k,
        category: 'DUPLICATE_RECORD',
        severity: 'WARNING',
        message: `${cnt} active latest records share the same business key (${k}).`
      });
    }
  }

  for (const [grpKey, g] of shareGroups.entries()) {
    if (Math.abs(g.out - 100) > 0.5 || Math.abs(g.inc - 100) > 0.5) {
      issues.push({
        id: `grp-${grpKey}`,
        source: 'DB_RECORD',
        recordId: grpKey,
        corridor: grpKey,
        category: 'SHARE_GROUP_NOT_100',
        severity: 'WARNING',
        message: `Allocation group totals ${g.out.toFixed(1)}% outgoing / ${g.inc.toFixed(1)}% incoming (expected 100%).`
      });
    }
  }

  // Also check saved simulations for incomplete share totals (advisory)
  for (const sim of simulations) {
    const outSum = sim.carriers.reduce((s, c) => s + c.outgoingShare, 0);
    const incSum = sim.carriers.reduce((s, c) => s + c.incomingShare, 0);
    if (Math.abs(outSum - 100) > 0.5 || Math.abs(incSum - 100) > 0.5) {
      issues.push({
        id: `sim-${sim.id}`,
        source: 'SIMULATION',
        recordId: sim.id,
        corridor: `${sim.destinationCountry || 'N/A'} / ${sim.destinationOperator || sim.name}`,
        category: 'SHARE_GROUP_NOT_100',
        severity: 'WARNING',
        message: `Saved simulation "${sim.name}" shares sum to ${outSum.toFixed(1)}% out / ${incSum.toFixed(1)}% inc.`
      });
    }
  }

  const totalRecords = records.length;
  const completenessDenom = Math.max(1, totalRecords * 6);
  const completenessPct = totalRecords === 0
    ? 100
    : Number(Math.max(0, Math.min(100, ((completenessDenom - missingValues) / completenessDenom) * 100)).toFixed(2));

  const categoryBreakdownMap = new Map<string, number>();
  for (const i of issues) {
    categoryBreakdownMap.set(i.category, (categoryBreakdownMap.get(i.category) || 0) + 1);
  }

  return {
    checkedAt: new Date().toISOString(),
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    sourceCountry: DEFAULT_SOURCE_COUNTRY,
    summary: {
      totalRecords,
      validRecords: validCount,
      attentionRecords: attentionCount,
      failedRecords: failedCount,
      duplicateGroups: Array.from(keyCounts.values()).filter(c => c > 1).length,
      missingValueCount: missingValues,
      completenessPct,
      lastAuditAt: audits[0]?.checkedAt?.toISOString() || new Date().toISOString(),
      totalIssues: issues.length
    },
    categoryBreakdown: Array.from(categoryBreakdownMap.entries()).map(([category, count]) => ({ category, count })),
    issues,
    auditHistory: audits.map(a => ({
      id: a.id,
      importJobId: a.importJobId,
      sourceName: a.sourceName,
      checkedAt: a.checkedAt.toISOString(),
      totalRecords: a.totalRecords,
      validRecords: a.validRecords,
      attentionRecords: a.attentionRecords,
      failedRecords: a.failedRecords,
      duplicateCount: a.duplicateCount,
      missingValueCount: a.missingValueCount,
      completenessPct: a.completenessPct
    }))
  };
}

export async function getCentralDataRepository(params: {
  includeHistory?: boolean;
  country?: string;
  operator?: string;
  period?: string;
}) {
  const where: any = {};
  if (!params.includeHistory) where.isLatest = true;
  if (params.country) where.country = { name: params.country };
  if (params.operator) where.operator = { name: params.operator };

  const [records, countries, operators, rateHistory, importJobs, versionCount] = await Promise.all([
    prisma.trafficCommercialRecord.findMany({
      where,
      include: { country: true, operator: true, carrier: true, route: true, customer: true },
      orderBy: [{ recordDate: 'desc' }, { version: 'desc' }],
      take: 250
    }),
    prisma.country.findMany({ orderBy: { name: 'asc' } }),
    prisma.operator.findMany({ orderBy: { name: 'asc' } }),
    prisma.commercialRateHistory.findMany({ orderBy: { createdAt: 'desc' }, take: 150 }),
    prisma.importJob.findMany({ orderBy: { uploadedAt: 'desc' }, take: 50 }),
    prisma.trafficCommercialRecord.count({ where: { isLatest: false } })
  ]);

  const filteredRecords = params.period
    ? records.filter(r => r.recordDate.toISOString().slice(0, 7) === params.period)
    : records;

  const periodSet = new Set<string>();
  const periodAgg = new Map<string, { period: string; recordCount: number; incomingMinutes: number; outgoingMinutes: number; totalRevenue: number; totalCost: number; netProfit: number }>();

  for (const r of records) {
    const p = r.recordDate.toISOString().slice(0, 7);
    periodSet.add(p);
    if (!r.isLatest) continue;
    const prev = periodAgg.get(p) || { period: p, recordCount: 0, incomingMinutes: 0, outgoingMinutes: 0, totalRevenue: 0, totalCost: 0, netProfit: 0 };
    prev.recordCount++;
    prev.incomingMinutes += r.calculatedIncomingTraffic;
    prev.outgoingMinutes += r.calculatedOutgoingTraffic;
    prev.totalRevenue += r.totalRevenue;
    prev.totalCost += r.wholesaleCost;
    prev.netProfit += r.netProfit;
    periodAgg.set(p, prev);
  }

  return {
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    sourceCountry: DEFAULT_SOURCE_COUNTRY,
    historicalVersionsCount: versionCount,
    periods: Array.from(periodSet).sort().reverse(),
    periodSummaries: Array.from(periodAgg.values())
      .sort((a, b) => b.period.localeCompare(a.period))
      .map(p => ({
        ...p,
        incomingMinutes: Math.round(p.incomingMinutes),
        outgoingMinutes: Math.round(p.outgoingMinutes),
        totalRevenue: Number(p.totalRevenue.toFixed(2)),
        totalCost: Number(p.totalCost.toFixed(2)),
        netProfit: Number(p.netProfit.toFixed(2))
      })),
    countries,
    operators,
    records: filteredRecords.map(r => ({
      id: r.id,
      reportingPeriod: r.recordDate.toISOString().slice(0, 7),
      recordDate: r.recordDate.toISOString().split('T')[0],
      sourceOperator: DEFAULT_SOURCE_OPERATOR,
      sourceCountry: DEFAULT_SOURCE_COUNTRY,
      destinationCountry: r.country.name,
      destinationOperator: r.operator.name,
      carrierName: r.carrier.name,
      routeCode: r.route.code,
      direction: r.trafficDirection,
      incomingMinutes: Math.round(r.calculatedIncomingTraffic),
      outgoingMinutes: Math.round(r.calculatedOutgoingTraffic),
      incomingShare: r.incomingShare,
      outgoingShare: r.outgoingShare,
      incomingRevenueRate: r.incomingRevenueRate,
      outgoingRevenueRate: r.outgoingRevenueRate,
      outgoingCostRate: r.outgoingCostRate,
      incomingRevenue: Number(r.incomingRevenue.toFixed(2)),
      subscriberRevenue: Number(r.subscriberRevenue.toFixed(2)),
      totalRevenue: Number(r.totalRevenue.toFixed(2)),
      wholesaleCost: Number(r.wholesaleCost.toFixed(2)),
      netProfit: Number(r.netProfit.toFixed(2)),
      profitMarginPct: Number(r.profitMarginPct.toFixed(2)),
      currency: r.currency,
      dataSource: r.dataSource,
      provenance: r.provenance,
      version: r.version,
      isLatest: r.isLatest,
      supersededById: r.supersededById
    })),
    rateHistory: rateHistory.map(rh => ({
      ...rh,
      effectiveDate: rh.effectiveDate.toISOString().split('T')[0],
      createdAt: rh.createdAt.toISOString()
    })),
    importJobs: importJobs.map(j => ({
      ...j,
      uploadedAt: j.uploadedAt.toISOString()
    }))
  };
}
