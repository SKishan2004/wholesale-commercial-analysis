import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../db/prismaClient';
import {
  getExecutiveOverview,
  getOperatorProfitabilityRanking
} from '../services/executiveAnalyticsService';
import { createSimulation } from '../services/simulationRepository';

describe('Phase 1 - Executive Dashboard & Profitability Ranking Tests', () => {
  beforeAll(async () => {
    await prisma.simulationCarrierInput.deleteMany({});
    await prisma.commercialSimulation.deleteMany({});

    // Saved corridor 1: Malaysia / Maxis (strong margin)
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

    // Saved corridor 2: Egypt / Vodafone Egypt (larger revenue/profit volume, lower margin %)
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

    // Unsaved draft corridor (MUST NEVER appear in dashboard or ranking)
    await createSimulation({
      name: 'Mobily → Unsaved Draft Op (TEST)',
      sourceOperator: 'Mobily',
      destinationCountry: 'TESTLAND',
      destinationOperator: 'Unsaved Draft Op',
      isSaved: false,
      outgoingMinutes: 999999,
      incomingMinutes: 999999,
      outgoingRevenueRate: 5.0,
      carriers: [
        { carrierName: 'Unsaved Draft Op', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 2.0, outgoingCostRate: 0.1 }
      ]
    });

    // Saved corridor 3: Loss-making route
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
  });

  it('1. Reconciles Executive Overview KPIs identically with Ranking totals, countries, operators, and Sankey', async () => {
    const overview = await getExecutiveOverview({ mode: 'saved_simulations' });
    const ranking = await getOperatorProfitabilityRanking();

    expect(overview.meta.isDemoData).toBe(false);
    expect(overview.meta.provenance).toBe('SIMULATED');
    expect(overview.meta.hasHistoricalTrend).toBe(false);
    expect(overview.meta.comparisonPeriodAvailable).toBe(false);
    expect(overview.byOperator.length).toBe(3); // Draft excluded!
    expect(overview.byOperator.some(o => o.operator === 'Unsaved Draft Op')).toBe(false);

    // Reconciliation between overview and ranking
    expect(overview.kpis.incomingMinutes).toBe(ranking.totals.incomingMinutes);
    expect(overview.kpis.outgoingMinutes).toBe(ranking.totals.outgoingMinutes);
    expect(overview.kpis.totalRevenue).toBe(ranking.totals.totalRevenue);
    expect(overview.kpis.wholesaleCost).toBe(ranking.totals.wholesaleCost);
    expect(overview.kpis.netProfit).toBe(ranking.totals.netProfit);
    expect(overview.kpis.profitMarginPct).toBe(ranking.totals.profitMarginPct);

    // Reconciliation against country sums
    const sumCountryRev = overview.byCountry.reduce((s, c) => s + c.totalRevenue, 0);
    const sumCountryProfit = overview.byCountry.reduce((s, c) => s + c.netProfit, 0);
    expect(sumCountryRev).toBe(overview.kpis.totalRevenue);
    expect(sumCountryProfit).toBe(overview.kpis.netProfit);

    // Reconciliation of Sankey outflows from Mobily (KSA)
    const mobilyOut = overview.sankey.links
      .filter(l => l.source === 'Mobily (KSA)')
      .reduce((s, l) => s + l.value, 0);
    expect(mobilyOut).toBe(overview.kpis.incomingMinutes + overview.kpis.outgoingMinutes);
  });

  it('2. Ranks correctly by Profit Margin vs Net Profit and classifies loss-making status', async () => {
    const byMargin = await getOperatorProfitabilityRanking({ rankBy: 'profitMarginPct' });
    expect(byMargin.rankings[0].operator).toBe('Maxis');
    expect(byMargin.rankings[0].status).toBe('Strong');
    expect(byMargin.rankings[byMargin.rankings.length - 1].operator).toBe('LossOp');
    expect(byMargin.rankings[byMargin.rankings.length - 1].status).toBe('Loss-Making');
    expect(byMargin.rankings[byMargin.rankings.length - 1].netProfit).toBeLessThan(0);

    const byProfit = await getOperatorProfitabilityRanking({ rankBy: 'netProfit' });
    expect(byProfit.rankings[0].operator).toBe('Vodafone Egypt');
    expect(byProfit.rankings[0].netProfitRank).toBe(1);
    expect(byProfit.rankings[0].marginRank).toBe(2);
  });

  it('3. Filters consistently by country, operator, and search term', async () => {
    const filtered = await getExecutiveOverview({
      mode: 'saved_simulations',
      country: 'EGYPT'
    });
    expect(filtered.byOperator.length).toBe(1);
    expect(filtered.byOperator[0].operator).toBe('Vodafone Egypt');
    expect(filtered.byCountry.length).toBe(1);
    expect(filtered.kpis.totalRevenue).toBe(filtered.byOperator[0].totalRevenue);
    // Filter dropdown still offers all saved countries
    expect(filtered.filterOptions.countries).toEqual(['EGYPT', 'MALAYSIA', 'PAKISTAN']);

    const searched = await getOperatorProfitabilityRanking({ search: 'loss' });
    expect(searched.rankings.length).toBe(1);
    expect(searched.rankings[0].operator).toBe('LossOp');
  });

  it('4. Reports honest currency mismatch and single-period trend status in actual_records mode', async () => {
    const actual = await getExecutiveOverview({ mode: 'actual_records' });
    expect(actual.meta.isDemoData).toBe(false);
    expect(actual.meta.provenance).toBe('ACTUAL');
    expect(actual.meta.hasHistoricalTrend).toBe(false);
    expect(actual.meta.comparisonPeriodAvailable).toBe(false);
    expect(actual.meta.warnings.length).toBeGreaterThan(0);
  });

  it('5. Demo showcase mode stays isolated, labelled SAMPLE, and never writes to the database', async () => {
    const beforeSimCount = await prisma.commercialSimulation.count();
    const beforeFactCount = await prisma.trafficCommercialRecord.count();

    const demo = await getExecutiveOverview({ mode: 'demo_sample' });
    expect(demo.meta.isDemoData).toBe(true);
    expect(demo.meta.provenance).toBe('SAMPLE');
    expect(demo.meta.hasHistoricalTrend).toBe(true);
    expect(demo.trends.points.length).toBe(6);
    expect(demo.meta.comparisonPeriodAvailable).toBe(true);
    expect(demo.kpis.deltas).not.toBeNull();
    expect(demo.byOperator.some(o => o.status === 'Loss-Making')).toBe(true);
    expect(demo.sankey.links.length).toBeGreaterThan(0);

    // Reconciliation in demo mode
    const mobilyOut = demo.sankey.links
      .filter(l => l.source === 'Mobily (KSA)')
      .reduce((s, l) => s + l.value, 0);
    expect(mobilyOut).toBe(demo.kpis.incomingMinutes + demo.kpis.outgoingMinutes);

    const afterSimCount = await prisma.commercialSimulation.count();
    const afterFactCount = await prisma.trafficCommercialRecord.count();
    expect(afterSimCount).toBe(beforeSimCount);
    expect(afterFactCount).toBe(beforeFactCount);
  });
});
