import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../db/prismaClient';
import {
  getCommercialIntelligence,
  evaluateWhatIfOpportunities
} from '../services/commercialIntelligenceService';
import { createSimulation } from '../services/simulationRepository';

describe('Phase 3 - Commercial Intelligence & What-If Tests', () => {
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
      name: 'Mobily → HighCostOp (MALAYSIA)',
      sourceOperator: 'Mobily',
      destinationCountry: 'MALAYSIA',
      destinationOperator: 'HighCostOp',
      isSaved: true,
      outgoingMinutes: 200000,
      incomingMinutes: 100000,
      outgoingRevenueRate: 0.8,
      carriers: [
        { carrierName: 'HighCostOp', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.2, outgoingCostRate: 0.95 }
      ]
    });
  });

  it('1. Generates auditable rule-based recommendations across categories without claiming live LLM', async () => {
    const res = await getCommercialIntelligence({ mode: 'saved_simulations' });

    expect(res.meta.aiEngineStatus.externalLlmConfigured).toBe(false);
    expect(res.meta.aiEngineStatus.advisoryOnly).toBe(true);
    expect(res.recommendations.length).toBeGreaterThanOrEqual(4);

    // Every recommendation contains all required audit fields
    for (const rec of res.recommendations) {
      expect(rec.ruleId).toBeTruthy();
      expect(rec.country).toBeTruthy();
      expect(rec.operator).toBeTruthy();
      expect(rec.supportingMetrics.length).toBeGreaterThan(0);
      expect(rec.suggestedAction).toBeTruthy();
      expect(rec.explanation).toBeTruthy();
      expect(['HIGH', 'MEDIUM', 'LIMITED']).toContain(rec.evidenceLevel);
      expect(rec.provenance).toBe('SIMULATED');
    }

    // Must flag HighCostOp as critical rate review
    expect(
      res.recommendations.some(
        r => r.operator === 'HighCostOp' && r.category === 'REVIEW_WHOLESALE_RATES' && r.severity === 'critical'
      )
    ).toBe(true);

    // Must identify intra-country traffic rebalancing opportunity in MALAYSIA
    expect(
      res.recommendations.some(
        r => r.country === 'MALAYSIA' && r.category === 'OPTIMISE_TRAFFIC_DISTRIBUTION'
      )
    ).toBe(true);
  });

  it('2. Filters recommendations by category and severity accurately', async () => {
    const criticalOnly = await getCommercialIntelligence({
      mode: 'saved_simulations',
      severity: 'critical'
    });
    expect(criticalOnly.recommendations.length).toBeGreaterThan(0);
    expect(criticalOnly.recommendations.every(r => r.severity === 'critical')).toBe(true);

    const rateOnly = await getCommercialIntelligence({
      mode: 'saved_simulations',
      category: 'REVIEW_WHOLESALE_RATES'
    });
    expect(rateOnly.recommendations.every(r => r.category === 'REVIEW_WHOLESALE_RATES')).toBe(true);
  });

  it('3. Demo showcase mode detects multi-period monitoring shifts and stays isolated from DB', async () => {
    const beforeSims = await prisma.commercialSimulation.count();
    const demo = await getCommercialIntelligence({ mode: 'demo_sample' });
    const afterSims = await prisma.commercialSimulation.count();

    expect(afterSims).toBe(beforeSims);
    expect(demo.meta.isDemoData).toBe(true);
    expect(demo.recommendations.every(r => r.provenance === 'SAMPLE')).toBe(true);
    expect(demo.recommendations.some(r => r.category === 'MONITOR_COMMERCIAL_PERFORMANCE')).toBe(true);
    expect(demo.summary.byCategory.length).toBe(6);
  });

  it('4. Evaluates What-If scenarios using exact calculation engine formulas and variance math', () => {
    const out = evaluateWhatIfOpportunities({
      country: 'MALAYSIA',
      operator: 'HighCostOp',
      currency: 'SAR',
      current: {
        incomingMinutes: 100000,
        outgoingMinutes: 200000,
        incomingRevenueRate: 0.2,
        outgoingRevenueRate: 0.8,
        outgoingCostRate: 0.95
      },
      proposedScenarios: [
        {
          name: 'Cost -10%',
          incomingMinutes: 100000,
          outgoingMinutes: 200000,
          incomingRevenueRate: 0.2,
          outgoingRevenueRate: 0.8,
          outgoingCostRate: 0.855
        },
        {
          name: 'Worse Cost',
          incomingMinutes: 100000,
          outgoingMinutes: 200000,
          incomingRevenueRate: 0.2,
          outgoingRevenueRate: 0.8,
          outgoingCostRate: 1.05
        }
      ]
    });

    // Current: incRev=20000, outRev=160000, totRev=180000, cost=190000, profit=-10000
    expect(out.current.metrics.totalRevenue).toBe(180000);
    expect(out.current.metrics.wholesaleCost).toBe(190000);
    expect(out.current.metrics.netProfit).toBe(-10000);

    // Cost -10%: cost=171000, profit=+9000 (+19000 delta)
    const cost10 = out.scenarios[0];
    expect(cost10.metrics.wholesaleCost).toBe(171000);
    expect(cost10.metrics.netProfit).toBe(9000);

    const netProfitVar = cost10.variances.find(v => v.label === 'Net Profit')!;
    expect(netProfitVar.currentValue).toBe(-10000);
    expect(netProfitVar.proposedValue).toBe(9000);
    expect(netProfitVar.absoluteDiff).toBe(19000);
    expect(netProfitVar.percentageDiff).toBe(190);

    // Most profitable must be Cost -10%
    expect(out.mostProfitable.name).toBe('Cost -10%');
    expect(out.mostProfitable.netProfitDeltaVsCurrent).toBe(19000);
  });

  it('5. Handles zero current baseline cleanly without Infinity or NaN in percentage variance', () => {
    const out = evaluateWhatIfOpportunities({
      country: 'TEST',
      operator: 'ZeroOp',
      current: {
        incomingMinutes: 0,
        outgoingMinutes: 0,
        incomingRevenueRate: 0,
        outgoingRevenueRate: 0,
        outgoingCostRate: 0
      },
      proposedScenarios: [
        {
          name: 'Launch',
          incomingMinutes: 10000,
          outgoingMinutes: 10000,
          incomingRevenueRate: 0.5,
          outgoingRevenueRate: 1.0,
          outgoingCostRate: 0.6
        }
      ]
    });

    const revVar = out.scenarios[0].variances.find(v => v.label === 'Total Revenue')!;
    expect(revVar.absoluteDiff).toBe(15000);
    expect(revVar.percentageDiff).toBeNull();
  });
});
