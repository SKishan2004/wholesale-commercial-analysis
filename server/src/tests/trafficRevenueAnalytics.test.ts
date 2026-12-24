import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../db/prismaClient';
import { getExecutiveOverview } from '../services/executiveAnalyticsService';
import { getTrafficRevenueAnalytics } from '../services/trafficRevenueAnalyticsService';
import { createSimulation } from '../services/simulationRepository';

describe('Phase 2 - Advanced Traffic & Revenue Analytics Tests', () => {
  beforeAll(async () => {
    await prisma.simulationCarrierInput.deleteMany({});
    await prisma.commercialSimulation.deleteMany({});

    await createSimulation({
      name: 'Mobily → Maxis (MALAYSIA)',
      sourceOperator: 'Mobily',
      destinationCountry: 'MALAYSIA',
      destinationOperator: 'Maxis',
      isSaved: true,
      outgoingMinutes: 100000,
      incomingMinutes: 200000,
      outgoingRevenueRate: 1.0,
      carriers: [
        { carrierName: 'Maxis', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.5, outgoingCostRate: 0.4 }
      ]
    });

    await createSimulation({
      name: 'Mobily → Vodafone Egypt (EGYPT)',
      sourceOperator: 'Mobily',
      destinationCountry: 'EGYPT',
      destinationOperator: 'Vodafone Egypt',
      isSaved: true,
      outgoingMinutes: 400000,
      incomingMinutes: 500000,
      outgoingRevenueRate: 0.9,
      carriers: [
        { carrierName: 'Vodafone Egypt', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.3, outgoingCostRate: 0.65 }
      ]
    });

    await createSimulation({
      name: 'Mobily → LossOp (PAKISTAN)',
      sourceOperator: 'Mobily',
      destinationCountry: 'PAKISTAN',
      destinationOperator: 'LossOp',
      isSaved: true,
      outgoingMinutes: 100000,
      incomingMinutes: 50000,
      outgoingRevenueRate: 0.5,
      carriers: [
        { carrierName: 'LossOp', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.1, outgoingCostRate: 0.9 }
      ]
    });

    await createSimulation({
      name: 'Mobily → DraftExcluded (TEST)',
      sourceOperator: 'Mobily',
      destinationCountry: 'TESTLAND',
      destinationOperator: 'DraftExcluded',
      isSaved: false,
      outgoingMinutes: 500000,
      incomingMinutes: 500000,
      outgoingRevenueRate: 3.0,
      carriers: [
        { carrierName: 'DraftExcluded', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 1.0, outgoingCostRate: 0.1 }
      ]
    });
  });

  it('1. Reconciles Traffic & Revenue analytics identically with Executive Overview and share sums', async () => {
    const exec = await getExecutiveOverview({ mode: 'saved_simulations' });
    const tr = await getTrafficRevenueAnalytics({ mode: 'saved_simulations', direction: 'BOTH' });

    expect(tr.meta.recordCount).toBe(3);
    expect(tr.byOperator.some(o => o.operator === 'DraftExcluded')).toBe(false);

    expect(tr.kpis.incomingMinutes).toBe(exec.kpis.incomingMinutes);
    expect(tr.kpis.outgoingMinutes).toBe(exec.kpis.outgoingMinutes);
    expect(tr.kpis.totalRevenue).toBe(exec.kpis.totalRevenue);
    expect(tr.kpis.wholesaleCost).toBe(exec.kpis.wholesaleCost);
    expect(tr.kpis.netProfit).toBe(exec.kpis.netProfit);
    expect(tr.kpis.profitMarginPct).toBe(exec.kpis.profitMarginPct);

    const sumTrafficShare = tr.byOperator.reduce((s, r) => s + r.trafficSharePct, 0);
    const sumRevShare = tr.byOperator.reduce((s, r) => s + r.revenueSharePct, 0);
    const sumCostShare = tr.byOperator.reduce((s, r) => s + r.costSharePct, 0);
    expect(Math.abs(sumTrafficShare - 100)).toBeLessThan(0.05);
    expect(Math.abs(sumRevShare - 100)).toBeLessThan(0.05);
    expect(Math.abs(sumCostShare - 100)).toBeLessThan(0.05);

    const mobilyOut = tr.sankey.links
      .filter(l => l.source === 'Mobily (KSA)')
      .reduce((s, l) => s + l.value, 0);
    expect(mobilyOut).toBe(tr.kpis.totalTrafficMinutes);
    expect(tr.insights.length).toBeGreaterThanOrEqual(5);
  });

  it('2. Projects directional filters (INCOMING / OUTGOING) cleanly without distorting formulas', async () => {
    const incOnly = await getTrafficRevenueAnalytics({ mode: 'saved_simulations', direction: 'INCOMING' });
    expect(incOnly.kpis.outgoingMinutes).toBe(0);
    expect(incOnly.kpis.subscriberRevenue).toBe(0);
    expect(incOnly.kpis.wholesaleCost).toBe(0);
    expect(incOnly.kpis.totalTrafficMinutes).toBe(incOnly.kpis.incomingMinutes);
    expect(incOnly.kpis.totalRevenue).toBe(incOnly.kpis.incomingRevenue);

    const outOnly = await getTrafficRevenueAnalytics({ mode: 'saved_simulations', direction: 'OUTGOING' });
    expect(outOnly.kpis.incomingMinutes).toBe(0);
    expect(outOnly.kpis.incomingRevenue).toBe(0);
    expect(outOnly.kpis.totalTrafficMinutes).toBe(outOnly.kpis.outgoingMinutes);
    expect(outOnly.kpis.totalRevenue).toBe(outOnly.kpis.subscriberRevenue);
    expect(outOnly.kpis.wholesaleCost).toBeGreaterThan(0);
  });

  it('3. Filters by commercial performance status accurately', async () => {
    const lossOnly = await getTrafficRevenueAnalytics({
      mode: 'saved_simulations',
      performance: 'Loss-Making'
    });
    expect(lossOnly.byOperator.length).toBe(1);
    expect(lossOnly.byOperator[0].operator).toBe('LossOp');
    expect(lossOnly.kpis.netProfit).toBeLessThan(0);

    const strongOnly = await getTrafficRevenueAnalytics({
      mode: 'saved_simulations',
      performance: 'Strong'
    });
    expect(strongOnly.byOperator.every(o => o.status === 'Strong')).toBe(true);
    expect(strongOnly.byOperator.some(o => o.operator === 'Maxis')).toBe(true);
  });

  it('4. Keeps demo_sample isolated, generates 6 insight cards, and never writes to DB', async () => {
    const beforeSims = await prisma.commercialSimulation.count();
    const demo = await getTrafficRevenueAnalytics({ mode: 'demo_sample' });

    expect(demo.meta.isDemoData).toBe(true);
    expect(demo.meta.provenance).toBe('SAMPLE');
    expect(demo.meta.hasHistoricalTrend).toBe(true);
    expect(demo.trends.points.length).toBe(6);
    expect(demo.insights.length).toBe(6);
    expect(demo.insights.every(i => i.provenance === 'SAMPLE')).toBe(true);

    const afterSims = await prisma.commercialSimulation.count();
    expect(afterSims).toBe(beforeSims);
  });

  it('5. Reports honest non-historical status in actual_records mode', async () => {
    const actual = await getTrafficRevenueAnalytics({ mode: 'actual_records' });
    expect(actual.meta.provenance).toBe('ACTUAL');
    expect(actual.meta.isDemoData).toBe(false);
    expect(actual.meta.hasHistoricalTrend).toBe(false);
    expect(actual.meta.warnings.length).toBeGreaterThan(0);
  });
});
