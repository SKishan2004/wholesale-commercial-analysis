import { describe, it, expect } from 'vitest';
import { prisma } from '../db/prismaClient';
import {
  optimizeTrafficDistribution,
  analyzeRateSensitivity
} from '../services/optimizationService';
import { calculateMultiCarrierSimulation } from '../calculation/calculationEngine';
import {
  createSimulation,
  updateSimulation,
  getAllSimulations
} from '../services/simulationRepository';

const BASE_CARRIERS = [
  {
    carrierName: 'Operator Alpha',
    currentOutgoingShare: 50,
    currentIncomingShare: 50,
    incomingRevenueRate: 0.65,
    outgoingCostRate: 0.42,
    minOutgoingShare: 15,
    maxOutgoingShare: 70,
    minIncomingShare: 15,
    maxIncomingShare: 70
  },
  {
    carrierName: 'Operator Beta',
    currentOutgoingShare: 30,
    currentIncomingShare: 30,
    incomingRevenueRate: 0.50,
    outgoingCostRate: 0.60,
    minOutgoingShare: 10,
    maxOutgoingShare: 60,
    minIncomingShare: 10,
    maxIncomingShare: 60
  },
  {
    carrierName: 'Operator Gamma',
    currentOutgoingShare: 20,
    currentIncomingShare: 20,
    incomingRevenueRate: 0.40,
    outgoingCostRate: 0.85,
    minOutgoingShare: 5,
    maxOutgoingShare: 50,
    minIncomingShare: 5,
    maxIncomingShare: 50
  }
];

describe('Phase 5 - Commercial Optimisation & Rate Sensitivity Engine', () => {
  it('1. Produces exact 100% shares, improves net profit, and respects min/max & shift bounds', () => {
    const result = optimizeTrafficDistribution({
      country: 'PAKISTAN',
      outgoingMinutes: 400000,
      incomingMinutes: 600000,
      outgoingRevenueRate: 0.90,
      currency: 'SAR',
      maxShiftPct: 15,
      constraintsConfigured: true,
      carriers: BASE_CARRIERS
    });

    expect(result.feasible).toBe(true);
    if (!result.feasible || !result.scenarios) throw new Error('Expected feasible optimisation');

    expect(result.isTheoreticalScenario).toBe(false);
    expect(result.statusLabel).toBe('PROPOSED — NOT APPROVED');
    expect(result.advisoryOnly).toBe(true);

    const current = result.scenarios.find(s => s.name === 'Current Allocation')!;
    const optimal = result.scenarios.find(s => s.name === 'Optimised Allocation (Max Net Profit)')!;
    const lowestCost = result.scenarios.find(s => s.name === 'Lowest-Cost Allocation')!;
    const balanced = result.scenarios.find(s => s.name === 'Balanced Diversified Allocation');

    expect(optimal).toBeDefined();
    expect(lowestCost).toBeDefined();
    expect(balanced).toBeDefined();

    // Optimal must be >= Current Net Profit
    expect(optimal.totals.netProfit).toBeGreaterThanOrEqual(current.totals.netProfit);

    // Lowest-Cost must be <= Current Wholesale Cost
    expect(lowestCost.totals.totalWholesaleCost).toBeLessThanOrEqual(current.totals.totalWholesaleCost);

    // Shares must sum exactly to 100.00 and respect effective min/max + ±15% shift cap
    for (const s of result.scenarios) {
      const outSum = s.carrierDetails.reduce((acc, c) => acc + c.optimizedOutgoingShare, 0);
      const incSum = s.carrierDetails.reduce((acc, c) => acc + c.optimizedIncomingShare, 0);
      expect(Math.abs(outSum - 100)).toBeLessThan(0.01);
      expect(Math.abs(incSum - 100)).toBeLessThan(0.01);

      if (s.name === 'Optimised Allocation (Max Net Profit)') {
        for (const c of s.carrierDetails) {
          expect(c.optimizedOutgoingShare).toBeGreaterThanOrEqual(c.effectiveMinOut - 0.01);
          expect(c.optimizedOutgoingShare).toBeLessThanOrEqual(c.effectiveMaxOut + 0.01);
          expect(c.optimizedIncomingShare).toBeGreaterThanOrEqual(c.effectiveMinInc - 0.01);
          expect(c.optimizedIncomingShare).toBeLessThanOrEqual(c.effectiveMaxInc + 0.01);
          expect(Math.abs(c.outgoingShareDelta)).toBeLessThanOrEqual(15.01);
          expect(Math.abs(c.incomingShareDelta)).toBeLessThanOrEqual(15.01);
        }
      }
    }

    // Recommendations object must populate all categories
    expect(result.recommendations!.highestProfit.totals.netProfit).toBe(optimal.totals.netProfit);
    expect(result.recommendations!.lowestCost.totals.totalWholesaleCost).toBe(lowestCost.totals.totalWholesaleCost);
  });

  it('2. Flags theoretical scenarios when live/contractual constraints are not configured', () => {
    const result = optimizeTrafficDistribution({
      country: 'UAE',
      outgoingMinutes: 200000,
      incomingMinutes: 250000,
      outgoingRevenueRate: 0.95,
      constraintsConfigured: false,
      carriers: [
        { carrierName: 'e&', currentOutgoingShare: 55, currentIncomingShare: 60, incomingRevenueRate: 0.72, outgoingCostRate: 0.45 },
        { carrierName: 'du', currentOutgoingShare: 45, currentIncomingShare: 40, incomingRevenueRate: 0.60, outgoingCostRate: 0.55 }
      ]
    });

    expect(result.feasible).toBe(true);
    expect(result.isTheoreticalScenario).toBe(true);
    expect(result.constraintsNotice).toContain('theoretical commercial scenario');
    // Unconstrained 2-operator solution concentrates to 100% and must trigger concentration risk flag
    const optimal = result.scenarios!.find(s => s.name === 'Optimised Allocation (Max Net Profit)')!;
    expect(optimal.risks.some(r => r.toLowerCase().includes('concentration'))).toBe(true);
    expect(result.recommendations!.highRiskScenarios.length).toBeGreaterThanOrEqual(1);
  });

  it('3. Rejects infeasible share constraints cleanly without fabricating allocations', () => {
    const tooHigh = optimizeTrafficDistribution({
      country: 'UK',
      outgoingMinutes: 100000,
      incomingMinutes: 100000,
      outgoingRevenueRate: 1.0,
      carriers: [
        { carrierName: 'BT', currentOutgoingShare: 50, currentIncomingShare: 50, incomingRevenueRate: 0.5, outgoingCostRate: 0.4, minOutgoingShare: 60 },
        { carrierName: 'Vodafone', currentOutgoingShare: 50, currentIncomingShare: 50, incomingRevenueRate: 0.5, outgoingCostRate: 0.4, minOutgoingShare: 55 }
      ]
    });
    expect(tooHigh.feasible).toBe(false);
    expect(tooHigh.reason).toContain('exceeds 100%');

    const tooLow = optimizeTrafficDistribution({
      country: 'UK',
      outgoingMinutes: 100000,
      incomingMinutes: 100000,
      outgoingRevenueRate: 1.0,
      carriers: [
        { carrierName: 'BT', currentOutgoingShare: 50, currentIncomingShare: 50, incomingRevenueRate: 0.5, outgoingCostRate: 0.4, maxOutgoingShare: 40 },
        { carrierName: 'Vodafone', currentOutgoingShare: 50, currentIncomingShare: 50, incomingRevenueRate: 0.5, outgoingCostRate: 0.4, maxOutgoingShare: 45 }
      ]
    });
    expect(tooLow.feasible).toBe(false);
    expect(tooLow.reason).toContain('below 100%');
  });

  it('4. Rate sensitivity matches calculationEngine baseline, 5x5 matrix, and break-even cost %', () => {
    const carriers = BASE_CARRIERS.map(c => ({
      carrierName: c.carrierName,
      outgoingShare: c.currentOutgoingShare,
      incomingShare: c.currentIncomingShare,
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingCostRate: c.outgoingCostRate
    }));

    const engineBaseline = calculateMultiCarrierSimulation({
      name: 'Baseline Check',
      destinationCountry: 'PAKISTAN',
      outgoingMinutes: 400000,
      incomingMinutes: 600000,
      outgoingRevenueRate: 0.90,
      carriers
    });

    const sens = analyzeRateSensitivity({
      country: 'PAKISTAN',
      outgoingMinutes: 400000,
      incomingMinutes: 600000,
      outgoingRevenueRate: 0.90,
      currency: 'SAR',
      carriers
    });

    // Baseline reconciliation
    expect(Math.abs(sens.baseline.totalRevenue - engineBaseline.totals.totalRevenue)).toBeLessThan(0.05);
    expect(Math.abs(sens.baseline.wholesaleCost - engineBaseline.totals.totalWholesaleCost)).toBeLessThan(0.05);
    expect(Math.abs(sens.baseline.netProfit - engineBaseline.totals.netProfit)).toBeLessThan(0.05);

    // Incoming +10% raises revenue and net profit by equal amount
    const incPlus10 = sens.incomingRateCurve.find(r => r.deltaPct === 10)!;
    expect(incPlus10.revenueImpact).toBeGreaterThan(0);
    expect(Math.abs(incPlus10.netProfitImpact - incPlus10.revenueImpact)).toBeLessThan(0.05);

    // Outgoing cost +10% raises cost and lowers net profit by exact amount
    const costPlus10 = sens.outgoingCostCurve.find(r => r.deltaPct === 10)!;
    expect(costPlus10.costImpact).toBeGreaterThan(0);
    expect(Math.abs(costPlus10.netProfitImpact + costPlus10.costImpact)).toBeLessThan(0.05);

    // 5x5 matrix center cell (0%, 0%) equals baseline
    expect(sens.combinedMatrix.length).toBe(5);
    expect(sens.combinedMatrix[2].length).toBe(5);
    expect(sens.combinedMatrix[2][2].incomingDeltaPct).toBe(0);
    expect(sens.combinedMatrix[2][2].outgoingCostDeltaPct).toBe(0);
    expect(Math.abs(sens.combinedMatrix[2][2].netProfit - sens.baseline.netProfit)).toBeLessThan(0.05);

    // Break-even cost increase applied to outgoing cost rates drives net profit near 0
    expect(sens.breakEvenCostIncreasePct).not.toBeNull();
    const breakEvenRun = calculateMultiCarrierSimulation({
      name: 'Break-Even Verify',
      destinationCountry: 'PAKISTAN',
      outgoingMinutes: 400000,
      incomingMinutes: 600000,
      outgoingRevenueRate: 0.90,
      carriers: carriers.map(c => ({
        ...c,
        outgoingCostRate: c.outgoingCostRate * (1 + sens.breakEvenCostIncreasePct! / 100)
      }))
    });
    expect(Math.abs(breakEvenRun.totals.netProfit)).toBeLessThan(50); // rounding tolerance on 0.01%
  });

  it('5. Saving an optimised scenario keeps Approved Decisions isolated and supports upsert without duplicate corridors', async () => {
    const approvedBefore = await prisma.approvedCommercialDecision.count();
    const factsBefore = await prisma.trafficCommercialRecord.count();

    const created = await createSimulation({
      name: 'Phase5 Test Corridor (OPTIMISED)',
      description: 'Proposed theoretical scenario — not approved',
      sourceOperator: 'Mobily',
      destinationCountry: 'TESTLAND',
      destinationOperator: 'Overall',
      isSaved: true,
      outgoingMinutes: 100000,
      incomingMinutes: 120000,
      outgoingRevenueRate: 0.95,
      carriers: [
        { carrierName: 'Op 1', outgoingShare: 65, incomingShare: 60, incomingRevenueRate: 0.65, outgoingCostRate: 0.45 },
        { carrierName: 'Op 2', outgoingShare: 35, incomingShare: 40, incomingRevenueRate: 0.50, outgoingCostRate: 0.55 }
      ]
    });
    expect(created.id).toBeTruthy();
    expect(created.isApproved).toBe(false);

    const updated = await updateSimulation(created.id!, {
      name: 'Phase5 Test Corridor (OPTIMISED)',
      description: 'Updated proposed scenario',
      sourceOperator: 'Mobily',
      destinationCountry: 'TESTLAND',
      destinationOperator: 'Overall',
      isSaved: true,
      outgoingMinutes: 100000,
      incomingMinutes: 120000,
      outgoingRevenueRate: 0.95,
      carriers: [
        { carrierName: 'Op 1', outgoingShare: 70, incomingShare: 60, incomingRevenueRate: 0.65, outgoingCostRate: 0.45 },
        { carrierName: 'Op 2', outgoingShare: 30, incomingShare: 40, incomingRevenueRate: 0.50, outgoingCostRate: 0.55 }
      ]
    });

    const matches = (await getAllSimulations()).filter(s => s.destinationCountry === 'TESTLAND');
    expect(matches.length).toBe(1);
    expect(updated.carrierResults[0].outgoingSharePct).toBe(70);

    // Clean up only the test row created by this test
    await prisma.commercialSimulation.delete({ where: { id: created.id! } });

    expect(await prisma.approvedCommercialDecision.count()).toBe(approvedBefore);
    expect(await prisma.trafficCommercialRecord.count()).toBe(factsBefore);
  });
});
