import Decimal from 'decimal.js';
import { calculateMultiCarrierSimulation } from '../calculation/calculationEngine';
import {
  DEFAULT_SOURCE_COUNTRY,
  DEFAULT_SOURCE_OPERATOR,
  getDefaultReportingCurrency
} from '../config/currencyConfig';
import { ExecutiveDataMode } from './executiveAnalyticsService';
import {
  AnalyticsOperatorRow,
  getTrafficRevenueAnalytics
} from './trafficRevenueAnalyticsService';

export type RecommendationCategory =
  | 'INCREASE_PROFITABILITY'
  | 'REVIEW_WHOLESALE_RATES'
  | 'OPTIMISE_TRAFFIC_DISTRIBUTION'
  | 'INVESTIGATE_HIGH_COSTS'
  | 'IMPROVE_REVENUE_CONTRIBUTION'
  | 'MONITOR_COMMERCIAL_PERFORMANCE';

export type RecommendationSeverity = 'critical' | 'warning' | 'opportunity' | 'info';
export type EvidenceLevel = 'HIGH' | 'MEDIUM' | 'LIMITED';

export const CATEGORY_LABELS: Record<RecommendationCategory, string> = {
  INCREASE_PROFITABILITY: 'Increase Profitability',
  REVIEW_WHOLESALE_RATES: 'Review Wholesale Rates',
  OPTIMISE_TRAFFIC_DISTRIBUTION: 'Optimise Traffic Distribution',
  INVESTIGATE_HIGH_COSTS: 'Investigate High Costs',
  IMPROVE_REVENUE_CONTRIBUTION: 'Improve Revenue Contribution',
  MONITOR_COMMERCIAL_PERFORMANCE: 'Monitor Commercial Performance'
};

export interface CommercialRecommendation {
  id: string;
  ruleId: string;
  category: RecommendationCategory;
  categoryLabel: string;
  severity: RecommendationSeverity;
  country: string;
  operator: string;
  scenarioId?: string;
  title: string;
  supportingMetrics: { label: string; value: string }[];
  suggestedAction: string;
  expectedFinancialImpact: {
    calculable: boolean;
    netProfitDelta: number | null;
    marginDeltaPts: number | null;
    currency: string;
    assumption: string;
  };
  evidenceLevel: EvidenceLevel;
  explanation: string;
  provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE';
}

export interface IntelligenceFilterParams {
  mode?: ExecutiveDataMode;
  country?: string;
  operator?: string;
  period?: string;
  category?: RecommendationCategory | 'ALL';
  severity?: RecommendationSeverity | 'ALL';
  search?: string;
}

function round2(v: Decimal | number): number {
  return new Decimal(v || 0).toDecimalPlaces(2).toNumber();
}

function fmtCurr(amount: number, currency: string): string {
  return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function detectExternalLlmConfig() {
  const provider = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const hasKey = Boolean(
    process.env.AI_API_KEY ||
      process.env.OPENAI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.ANTHROPIC_API_KEY
  );
  const externalConfigured = Boolean(provider && provider !== 'none' && provider !== 'heuristic' && hasKey);
  return {
    mode: externalConfigured ? ('hybrid' as const) : ('rule_engine' as const),
    externalLlmConfigured: externalConfigured,
    provider: externalConfigured ? provider : 'deterministic-rule-engine',
    label: externalConfigured
      ? `Rule Engine + ${provider.toUpperCase()} Configured`
      : 'Deterministic Rule Engine (No External LLM Configured)',
    advisoryOnly: true
  };
}

function evidenceFor(provenance: 'ACTUAL' | 'SIMULATED' | 'SAMPLE', hasHistory: boolean): EvidenceLevel {
  if (provenance === 'ACTUAL' && hasHistory) return 'HIGH';
  if (provenance === 'ACTUAL') return 'MEDIUM';
  return 'LIMITED';
}

/**
 * Evaluates a single corridor using the EXISTING calculateMultiCarrierSimulation engine
 * to guarantee 100% formula consistency with the rest of the platform.
 */
function evaluateCorridorWithEngine(params: {
  name: string;
  country: string;
  operator: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  incomingRevenueRate: number;
  outgoingRevenueRate: number;
  outgoingCostRate: number;
  outgoingShare?: number;
  incomingShare?: number;
}) {
  const calc = calculateMultiCarrierSimulation({
    name: params.name,
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    destinationCountry: params.country,
    destinationOperator: params.operator,
    outgoingMinutes: params.outgoingMinutes,
    incomingMinutes: params.incomingMinutes,
    outgoingRevenueRate: params.outgoingRevenueRate,
    carriers: [
      {
        carrierName: params.operator,
        outgoingShare: params.outgoingShare ?? 100,
        incomingShare: params.incomingShare ?? 100,
        incomingRevenueRate: params.incomingRevenueRate,
        outgoingCostRate: params.outgoingCostRate
      }
    ]
  });

  return {
    incomingMinutes: Math.round(calc.totals.totalIncomingTraffic),
    outgoingMinutes: Math.round(calc.totals.totalOutgoingTraffic),
    incomingRevenue: round2(calc.totals.totalIncomingRevenue),
    subscriberRevenue: round2(calc.totals.totalSubscriberRevenue),
    totalRevenue: round2(calc.totals.totalRevenue),
    wholesaleCost: round2(calc.totals.totalWholesaleCost),
    netProfit: round2(calc.totals.netProfit),
    profitMarginPct: round2(calc.totals.profitMarginPct)
  };
}

function calcPctDiff(current: number, proposed: number): number | null {
  if (current === 0) return null;
  return new Decimal(proposed - current)
    .dividedBy(Math.abs(current))
    .times(100)
    .toDecimalPlaces(2)
    .toNumber();
}

export async function getCommercialIntelligence(params: IntelligenceFilterParams = {}) {
  const mode: ExecutiveDataMode = params.mode || 'saved_simulations';
  const reportingCurrency = getDefaultReportingCurrency();

  const analytics = await getTrafficRevenueAnalytics({
    mode,
    country: params.country,
    operator: params.operator,
    period: params.period,
    direction: 'BOTH',
    performance: 'ALL',
    search: params.search
  });

  const displayCurrency =
    mode === 'actual_records' && analytics.meta.currencyBreakdown.length === 1
      ? analytics.meta.currencyBreakdown[0].currency
      : mode === 'actual_records' && analytics.meta.currencyBreakdown.length > 1
        ? 'MIXED'
        : reportingCurrency;

  const provenance = analytics.meta.provenance;
  const hasHistory = analytics.meta.hasHistoricalTrend;
  const baseEvidence = evidenceFor(provenance, hasHistory);
  const ops: AnalyticsOperatorRow[] = analytics.byOperator;
  const countries = analytics.byCountry;
  const recs: CommercialRecommendation[] = [];

  if (ops.length > 0) {
    // ------------------------------------------------------------------
    // RULE 1: Highest net profit operator benchmark (INCREASE_PROFITABILITY)
    // ------------------------------------------------------------------
    const sortedByProfit = [...ops].sort((a, b) => b.netProfit - a.netProfit);
    const bestProfit = sortedByProfit[0];
    const bestMargin = [...ops].sort((a, b) => b.profitMarginPct - a.profitMarginPct)[0];

    recs.push({
      id: `rec-top-profit-${bestProfit.country}-${bestProfit.operator}`,
      ruleId: 'RULE_TOP_PROFIT_BENCHMARK',
      category: 'INCREASE_PROFITABILITY',
      categoryLabel: CATEGORY_LABELS.INCREASE_PROFITABILITY,
      severity: bestProfit.netProfit >= 0 ? 'opportunity' : 'warning',
      country: bestProfit.country,
      operator: bestProfit.operator,
      scenarioId: bestProfit.id,
      title: `Top Net Profit Generator: ${bestProfit.operator}`,
      supportingMetrics: [
        { label: 'Net Profit', value: fmtCurr(bestProfit.netProfit, bestProfit.currency) },
        { label: 'Profit Margin', value: `${bestProfit.profitMarginPct.toFixed(2)}%` },
        { label: 'Revenue Share', value: `${bestProfit.revenueSharePct.toFixed(1)}%` },
        { label: 'Traffic Share', value: `${bestProfit.trafficSharePct.toFixed(1)}%` }
      ],
      suggestedAction:
        'Use this corridor’s commercial structure as the profitability benchmark when reviewing peer negotiations or modeling expansion scenarios.',
      expectedFinancialImpact: {
        calculable: bestProfit.incomingMinutes > 0 || bestProfit.outgoingMinutes > 0,
        netProfitDelta: round2(bestProfit.totalRevenue * 0.05 * (bestProfit.profitMarginPct / 100)),
        marginDeltaPts: 0,
        currency: bestProfit.currency,
        assumption: 'Illustrative +5% volume expansion at unchanged per-minute rates and margin.'
      },
      evidenceLevel: baseEvidence,
      explanation: `${bestProfit.operator} (${bestProfit.country}) generates the highest net profit (${fmtCurr(bestProfit.netProfit, bestProfit.currency)}) across the active filtered corridors due to combined volume and unit-rate spread.`,
      provenance
    });

    // If highest margin operator differs from highest net profit operator, highlight scale upside
    if (
      bestMargin &&
      ops.length >= 2 &&
      `${bestMargin.country}::${bestMargin.operator}` !== `${bestProfit.country}::${bestProfit.operator}`
    ) {
      const modeled = evaluateCorridorWithEngine({
        name: `${bestMargin.operator} +10% volume`,
        country: bestMargin.country,
        operator: bestMargin.operator,
        incomingMinutes: Math.round(bestMargin.incomingMinutes * 1.1),
        outgoingMinutes: Math.round(bestMargin.outgoingMinutes * 1.1),
        incomingRevenueRate: bestMargin.incomingRatePerMin,
        outgoingRevenueRate: bestMargin.outgoingRatePerMin,
        outgoingCostRate: bestMargin.outgoingCostRatePerMin
      });
      recs.push({
        id: `rec-scale-margin-${bestMargin.country}-${bestMargin.operator}`,
        ruleId: 'RULE_HIGH_MARGIN_SCALE',
        category: 'INCREASE_PROFITABILITY',
        categoryLabel: CATEGORY_LABELS.INCREASE_PROFITABILITY,
        severity: 'opportunity',
        country: bestMargin.country,
        operator: bestMargin.operator,
        scenarioId: bestMargin.id,
        title: `Scale High-Margin Corridor: ${bestMargin.operator}`,
        supportingMetrics: [
          { label: 'Profit Margin', value: `${bestMargin.profitMarginPct.toFixed(2)}%` },
          { label: 'Traffic Share', value: `${bestMargin.trafficSharePct.toFixed(1)}%` },
          { label: 'Outgoing Cost/Min', value: fmtCurr(bestMargin.outgoingCostRatePerMin, bestMargin.currency) },
          { label: 'Incoming Rev/Min', value: fmtCurr(bestMargin.incomingRatePerMin, bestMargin.currency) }
        ],
        suggestedAction: 'Test shifting incremental traffic volume toward this higher-margin operator inside the What-If simulator.',
        expectedFinancialImpact: {
          calculable: true,
          netProfitDelta: round2(modeled.netProfit - bestMargin.netProfit),
          marginDeltaPts: round2(modeled.profitMarginPct - bestMargin.profitMarginPct),
          currency: bestMargin.currency,
          assumption: 'Engine-calculated +10% incoming & outgoing minutes at current rates (advisory only).'
        },
        evidenceLevel: baseEvidence,
        explanation: `${bestMargin.operator} earns the strongest profit margin (${bestMargin.profitMarginPct.toFixed(2)}%) yet captures ${bestMargin.trafficSharePct.toFixed(1)}% of traffic — outperforming ${bestProfit.operator} on margin efficiency.`,
        provenance
      });
    }

    // ------------------------------------------------------------------
    // RULE 2: Loss-making or compressed wholesale rates (REVIEW_WHOLESALE_RATES)
    // ------------------------------------------------------------------
    for (const op of ops) {
      const costExceedsOutRev = op.outgoingMinutes > 0 && op.outgoingCostRatePerMin >= op.outgoingRatePerMin;
      const highCostRatio =
        op.outgoingMinutes > 0 &&
        op.outgoingRatePerMin > 0 &&
        op.outgoingCostRatePerMin / op.outgoingRatePerMin >= 0.8;

      if (op.status === 'Loss-Making') {
        const targetCostRate = round2(Math.max(0, op.outgoingCostRatePerMin * 0.9));
        const proposed = evaluateCorridorWithEngine({
          name: `${op.operator} -10% cost rate`,
          country: op.country,
          operator: op.operator,
          incomingMinutes: op.incomingMinutes,
          outgoingMinutes: op.outgoingMinutes,
          incomingRevenueRate: op.incomingRatePerMin,
          outgoingRevenueRate: op.outgoingRatePerMin,
          outgoingCostRate: targetCostRate
        });

        recs.push({
          id: `rec-rate-critical-${op.country}-${op.operator}`,
          ruleId: 'RULE_LOSS_MAKING_RATE',
          category: 'REVIEW_WHOLESALE_RATES',
          categoryLabel: CATEGORY_LABELS.REVIEW_WHOLESALE_RATES,
          severity: 'critical',
          country: op.country,
          operator: op.operator,
          scenarioId: op.id,
          title: `Urgent Rate Review: ${op.operator} (${op.status})`,
          supportingMetrics: [
            { label: 'Net Profit', value: fmtCurr(op.netProfit, op.currency) },
            { label: 'Profit Margin', value: `${op.profitMarginPct.toFixed(2)}%` },
            { label: 'Out Cost / Min', value: fmtCurr(op.outgoingCostRatePerMin, op.currency) },
            { label: 'Out Rev / Min', value: fmtCurr(op.outgoingRatePerMin, op.currency) }
          ],
          suggestedAction:
            'Renegotiate outgoing termination rates or review retail pricing tiers before routing additional outgoing minutes. Never auto-modify live rates.',
          expectedFinancialImpact: {
            calculable: true,
            netProfitDelta: round2(proposed.netProfit - op.netProfit),
            marginDeltaPts: round2(proposed.profitMarginPct - op.profitMarginPct),
            currency: op.currency,
            assumption: `Engine-calculated impact of reducing outgoing cost rate by 10% (to ${fmtCurr(targetCostRate, op.currency)}/min).`
          },
          evidenceLevel: baseEvidence,
          explanation: costExceedsOutRev
            ? `Outgoing wholesale cost (${fmtCurr(op.outgoingCostRatePerMin, op.currency)}/min) meets or exceeds outgoing subscriber revenue (${fmtCurr(op.outgoingRatePerMin, op.currency)}/min), resulting in negative net profitability.`
            : `${op.operator} generates negative profitability (${fmtCurr(op.netProfit, op.currency)}) under the current rate combination.`,
          provenance
        });
      } else if (costExceedsOutRev) {
        const targetCostRate = round2(Math.max(0, op.outgoingCostRatePerMin * 0.9));
        const proposed = evaluateCorridorWithEngine({
          name: `${op.operator} -10% cost rate`,
          country: op.country,
          operator: op.operator,
          incomingMinutes: op.incomingMinutes,
          outgoingMinutes: op.outgoingMinutes,
          incomingRevenueRate: op.incomingRatePerMin,
          outgoingRevenueRate: op.outgoingRatePerMin,
          outgoingCostRate: targetCostRate
        });

        recs.push({
          id: `rec-rate-subsidized-${op.country}-${op.operator}`,
          ruleId: 'RULE_OUTGOING_CROSS_SUBSIDIZED',
          category: 'REVIEW_WHOLESALE_RATES',
          categoryLabel: CATEGORY_LABELS.REVIEW_WHOLESALE_RATES,
          severity: 'warning',
          country: op.country,
          operator: op.operator,
          scenarioId: op.id,
          title: `Outgoing Rate Subsidized by Incoming Traffic: ${op.operator}`,
          supportingMetrics: [
            { label: 'Net Margin', value: `${op.profitMarginPct.toFixed(2)}%` },
            { label: 'Out Cost / Min', value: fmtCurr(op.outgoingCostRatePerMin, op.currency) },
            { label: 'Out Rev / Min', value: fmtCurr(op.outgoingRatePerMin, op.currency) },
            { label: 'Incoming Rev / Min', value: fmtCurr(op.incomingRatePerMin, op.currency) }
          ],
          suggestedAction:
            'Corridor is profitable overall via incoming revenue, but monitor outgoing traffic surges — renegotiating outgoing cost rate lowers cross-subsidy risk.',
          expectedFinancialImpact: {
            calculable: true,
            netProfitDelta: round2(proposed.netProfit - op.netProfit),
            marginDeltaPts: round2(proposed.profitMarginPct - op.profitMarginPct),
            currency: op.currency,
            assumption: `Engine-calculated impact of reducing outgoing cost rate by 10% (to ${fmtCurr(targetCostRate, op.currency)}/min).`
          },
          evidenceLevel: baseEvidence,
          explanation: `Overall corridor margin is ${op.profitMarginPct.toFixed(2)}% (${op.status}), yet standalone outgoing wholesale cost (${fmtCurr(op.outgoingCostRatePerMin, op.currency)}/min) meets or exceeds outgoing subscriber revenue (${fmtCurr(op.outgoingRatePerMin, op.currency)}/min).`,
          provenance
        });
      } else if (op.status === 'Low Margin' || highCostRatio) {
        const targetCostRate = round2(Math.max(0, op.outgoingCostRatePerMin * 0.95));
        const proposed = evaluateCorridorWithEngine({
          name: `${op.operator} -5% cost rate`,
          country: op.country,
          operator: op.operator,
          incomingMinutes: op.incomingMinutes,
          outgoingMinutes: op.outgoingMinutes,
          incomingRevenueRate: op.incomingRatePerMin,
          outgoingRevenueRate: op.outgoingRatePerMin,
          outgoingCostRate: targetCostRate
        });

        recs.push({
          id: `rec-rate-watch-${op.country}-${op.operator}`,
          ruleId: 'RULE_COMPRESSED_RATE_SPREAD',
          category: 'REVIEW_WHOLESALE_RATES',
          categoryLabel: CATEGORY_LABELS.REVIEW_WHOLESALE_RATES,
          severity: 'warning',
          country: op.country,
          operator: op.operator,
          scenarioId: op.id,
          title: `Compressed Rate Spread: ${op.operator}`,
          supportingMetrics: [
            { label: 'Profit Margin', value: `${op.profitMarginPct.toFixed(2)}%` },
            { label: 'Out Cost / Out Rev', value: `${((op.outgoingCostRatePerMin / op.outgoingRatePerMin) * 100).toFixed(1)}%` },
            { label: 'Wholesale Cost', value: fmtCurr(op.wholesaleCost, op.currency) },
            { label: 'Incoming Rev / Min', value: fmtCurr(op.incomingRatePerMin, op.currency) }
          ],
          suggestedAction: 'Benchmark outgoing wholesale cost against alternative operators in the same destination market and evaluate rate reduction targets.',
          expectedFinancialImpact: {
            calculable: true,
            netProfitDelta: round2(proposed.netProfit - op.netProfit),
            marginDeltaPts: round2(proposed.profitMarginPct - op.profitMarginPct),
            currency: op.currency,
            assumption: `Engine-calculated impact of a 5% reduction in outgoing cost rate (to ${fmtCurr(targetCostRate, op.currency)}/min).`
          },
          evidenceLevel: baseEvidence,
          explanation: `Outgoing wholesale cost consumes ${((op.outgoingCostRatePerMin / op.outgoingRatePerMin) * 100).toFixed(1)}% of outgoing revenue per minute, leaving limited buffer against rate spikes.`,
          provenance
        });
      }
    }

    // ------------------------------------------------------------------
    // RULE 3: Intra-country traffic distribution rebalance (OPTIMISE_TRAFFIC_DISTRIBUTION)
    // ------------------------------------------------------------------
    const byCountryOps = new Map<string, AnalyticsOperatorRow[]>();
    for (const op of ops) {
      const list = byCountryOps.get(op.country) || [];
      list.push(op);
      byCountryOps.set(op.country, list);
    }

    for (const [country, cOps] of byCountryOps.entries()) {
      if (cOps.length < 2) continue;
      const sortedMargin = [...cOps].sort((a, b) => b.profitMarginPct - a.profitMarginPct);
      const bestInCountry = sortedMargin[0];
      const worstInCountry = sortedMargin[sortedMargin.length - 1];
      const marginGap = round2(bestInCountry.profitMarginPct - worstInCountry.profitMarginPct);

      if (marginGap >= 5 && worstInCountry.outgoingMinutes > 0) {
        const shiftMins = Math.round(worstInCountry.outgoingMinutes * 0.1);
        // Net unit margin difference per shifted outgoing minute (holding incoming steady)
        const bestUnitOut = bestInCountry.outgoingRatePerMin - bestInCountry.outgoingCostRatePerMin;
        const worstUnitOut = worstInCountry.outgoingRatePerMin - worstInCountry.outgoingCostRatePerMin;
        const impactDelta = round2((bestUnitOut - worstUnitOut) * shiftMins);

        recs.push({
          id: `rec-shift-${country}`,
          ruleId: 'RULE_INTRA_COUNTRY_REBALANCE',
          category: 'OPTIMISE_TRAFFIC_DISTRIBUTION',
          categoryLabel: CATEGORY_LABELS.OPTIMISE_TRAFFIC_DISTRIBUTION,
          severity: impactDelta > 0 ? 'opportunity' : 'info',
          country,
          operator: `${worstInCountry.operator} → ${bestInCountry.operator}`,
          scenarioId: bestInCountry.id,
          title: `Rebalance ${country} Outgoing Traffic Share`,
          supportingMetrics: [
            { label: `${bestInCountry.operator} Margin`, value: `${bestInCountry.profitMarginPct.toFixed(2)}%` },
            { label: `${worstInCountry.operator} Margin`, value: `${worstInCountry.profitMarginPct.toFixed(2)}%` },
            { label: 'Margin Spread', value: `${marginGap.toFixed(2)} pts` },
            { label: '10% Shift Volume', value: `${shiftMins.toLocaleString('en-US')} mins` }
          ],
          suggestedAction: `Evaluate shifting 10% of outgoing minutes (${shiftMins.toLocaleString('en-US')} mins) from ${worstInCountry.operator} to ${bestInCountry.operator} while verifying contractual commitments and network capacity.`,
          expectedFinancialImpact: {
            calculable: true,
            netProfitDelta: impactDelta,
            marginDeltaPts: null,
            currency: bestInCountry.currency,
            assumption: 'Assumes 10% of lower-margin outgoing minutes shift cleanly at existing outgoing rates (incoming traffic unchanged; capacity constraints not modeled).'
          },
          evidenceLevel: baseEvidence,
          explanation: `A ${marginGap.toFixed(2)} percentage-point margin gap separates operators within ${country}, creating a measurable commercial distribution opportunity.`,
          provenance
        });
      }
    }

    // ------------------------------------------------------------------
    // RULE 4: High cost contribution investigation (INVESTIGATE_HIGH_COSTS)
    // ------------------------------------------------------------------
    const costHeavyOps = ops
      .filter(o => o.costSharePct > o.revenueSharePct + 5 || (o.costSharePct >= 35 && ops.length >= 2))
      .sort((a, b) => b.wholesaleCost - a.wholesaleCost);

    if (costHeavyOps.length > 0) {
      const topCost = costHeavyOps[0];
      const saved5 = round2(topCost.wholesaleCost * 0.05);
      recs.push({
        id: `rec-high-cost-${topCost.country}-${topCost.operator}`,
        ruleId: 'RULE_COST_DISPROPORTION',
        category: 'INVESTIGATE_HIGH_COSTS',
        categoryLabel: CATEGORY_LABELS.INVESTIGATE_HIGH_COSTS,
        severity: topCost.costSharePct > topCost.revenueSharePct + 5 ? 'warning' : 'info',
        country: topCost.country,
        operator: topCost.operator,
        scenarioId: topCost.id,
        title: `High Wholesale Cost Concentration: ${topCost.operator}`,
        supportingMetrics: [
          { label: 'Wholesale Cost', value: fmtCurr(topCost.wholesaleCost, topCost.currency) },
          { label: 'Cost Share', value: `${topCost.costSharePct.toFixed(1)}%` },
          { label: 'Revenue Share', value: `${topCost.revenueSharePct.toFixed(1)}%` },
          { label: 'Out Cost / Min', value: fmtCurr(topCost.outgoingCostRatePerMin, topCost.currency) }
        ],
        suggestedAction: 'Audit interconnect, transit, and termination components contributing to outgoing cost and verify invoice accuracy against contracted rate sheets.',
        expectedFinancialImpact: {
          calculable: true,
          netProfitDelta: saved5,
          marginDeltaPts:
            topCost.totalRevenue > 0 ? round2((saved5 / topCost.totalRevenue) * 100) : 0,
          currency: topCost.currency,
          assumption: 'Every 5% wholesale cost reduction on this corridor translates directly to net profit.'
        },
        evidenceLevel: baseEvidence,
        explanation: `${topCost.operator} represents ${topCost.costSharePct.toFixed(1)}% of total wholesale cost versus ${topCost.revenueSharePct.toFixed(1)}% of total revenue.`,
        provenance
      });
    }

    // ------------------------------------------------------------------
    // RULE 5: Country & low-revenue contribution review (IMPROVE_REVENUE_CONTRIBUTION)
    // ------------------------------------------------------------------
    if (countries.length > 0) {
      const topCountry = [...countries].sort((a, b) => b.totalRevenue - a.totalRevenue)[0];
      recs.push({
        id: `rec-top-country-${topCountry.country}`,
        ruleId: 'RULE_TOP_REVENUE_COUNTRY',
        category: 'IMPROVE_REVENUE_CONTRIBUTION',
        categoryLabel: CATEGORY_LABELS.IMPROVE_REVENUE_CONTRIBUTION,
        severity: 'info',
        country: topCountry.country,
        operator: `${topCountry.operatorCount} Operator(s)`,
        title: `Primary Revenue Market: ${topCountry.country}`,
        supportingMetrics: [
          { label: 'Total Revenue', value: fmtCurr(topCountry.totalRevenue, displayCurrency) },
          { label: 'Revenue Share', value: `${topCountry.revenueSharePct.toFixed(1)}%` },
          { label: 'Blended Margin', value: `${topCountry.profitMarginPct.toFixed(2)}%` },
          { label: 'Total Traffic', value: `${topCountry.totalTrafficMinutes.toLocaleString('en-US')} mins` }
        ],
        suggestedAction: 'Protect key commercial agreements and monitor incoming/outgoing balance in this anchor destination country.',
        expectedFinancialImpact: {
          calculable: false,
          netProfitDelta: null,
          marginDeltaPts: null,
          currency: displayCurrency,
          assumption: 'Strategic revenue protection observation — financial upside depends on future volume contracts.'
        },
        evidenceLevel: baseEvidence,
        explanation: `${topCountry.country} contributes ${topCountry.revenueSharePct.toFixed(1)}% of total filtered revenue across ${topCountry.operatorCount} destination operator(s).`,
        provenance
      });
    }

    // ------------------------------------------------------------------
    // RULE 6: Period-over-period monitoring / anomaly check (MONITOR_COMMERCIAL_PERFORMANCE)
    // ------------------------------------------------------------------
    if (hasHistory && analytics.trends.points.length >= 2) {
      const pts = analytics.trends.points;
      const prev = pts[pts.length - 2];
      const latest = pts[pts.length - 1];
      const trafficDeltaPct = calcPctDiff(
        prev.incomingMinutes + prev.outgoingMinutes,
        latest.incomingMinutes + latest.outgoingMinutes
      );
      const costDeltaPct = calcPctDiff(prev.wholesaleCost, latest.wholesaleCost);
      const revDeltaPct = calcPctDiff(prev.totalRevenue, latest.totalRevenue);

      const unusual =
        (trafficDeltaPct !== null && Math.abs(trafficDeltaPct) >= 10) ||
        (costDeltaPct !== null && Math.abs(costDeltaPct) >= 10);

      recs.push({
        id: `rec-monitor-period-${latest.period}`,
        ruleId: unusual ? 'RULE_PERIOD_ANOMALY_SHIFT' : 'RULE_PERIOD_STABLE_MONITOR',
        category: 'MONITOR_COMMERCIAL_PERFORMANCE',
        categoryLabel: CATEGORY_LABELS.MONITOR_COMMERCIAL_PERFORMANCE,
        severity: unusual ? 'warning' : 'info',
        country: params.country ? params.country.toUpperCase() : 'ALL MARKETS',
        operator: params.operator || 'Portfolio Total',
        title: unusual
          ? `Notable Period Shift Detected (${latest.period} vs ${prev.period})`
          : `Stable Period-over-Period Movement (${latest.period} vs ${prev.period})`,
        supportingMetrics: [
          { label: 'Traffic Change', value: trafficDeltaPct !== null ? `${trafficDeltaPct >= 0 ? '+' : ''}${trafficDeltaPct}%` : 'N/A' },
          { label: 'Revenue Change', value: revDeltaPct !== null ? `${revDeltaPct >= 0 ? '+' : ''}${revDeltaPct}%` : 'N/A' },
          { label: 'Cost Change', value: costDeltaPct !== null ? `${costDeltaPct >= 0 ? '+' : ''}${costDeltaPct}%` : 'N/A' },
          { label: 'Margin Δ', value: `${round2(latest.profitMarginPct - prev.profitMarginPct)} pts` }
        ],
        suggestedAction: unusual
          ? 'Review carrier rate effective dates and CDR volume logs to validate the driver behind the ≥10% change.'
          : 'Continue standard periodic monitoring; no ≥10% anomaly threshold was breached in the latest reporting period.',
        expectedFinancialImpact: {
          calculable: false,
          netProfitDelta: null,
          marginDeltaPts: null,
          currency: displayCurrency,
          assumption: 'Monitoring indicator based on consecutive reporting period variance (no predictive forecasting).'
        },
        evidenceLevel: baseEvidence,
        explanation: `Compares ${latest.period} against ${prev.period} using exact observed or explicitly labelled demonstration totals.`,
        provenance
      });
    } else {
      recs.push({
        id: 'rec-monitor-insufficient-history',
        ruleId: 'RULE_HISTORY_GATE',
        category: 'MONITOR_COMMERCIAL_PERFORMANCE',
        categoryLabel: CATEGORY_LABELS.MONITOR_COMMERCIAL_PERFORMANCE,
        severity: 'info',
        country: params.country ? params.country.toUpperCase() : 'ALL MARKETS',
        operator: 'Data Readiness',
        title: 'Historical Change Detection Pending Multi-Period Data',
        supportingMetrics: [
          { label: 'Periods Available', value: String(analytics.trends.points.length) },
          { label: 'Minimum Required', value: '2 Periods' },
          { label: 'Data Mode', value: provenance }
        ],
        suggestedAction: 'Import at least two consecutive reporting periods (or connect an approved CDR/billing feed) to activate period-over-period anomaly monitoring.',
        expectedFinancialImpact: {
          calculable: false,
          netProfitDelta: null,
          marginDeltaPts: null,
          currency: displayCurrency,
          assumption: 'No synthetic historical comparisons or fabricated anomalies are generated.'
        },
        evidenceLevel: 'LIMITED',
        explanation: 'Anomaly detection compares consecutive reporting periods and is intentionally gated until multi-period data is present.',
        provenance
      });
    }
  }

  // Apply category / severity filters on recommendations list
  const filteredRecs = recs.filter(r => {
    if (params.category && params.category !== 'ALL' && r.category !== params.category) return false;
    if (params.severity && params.severity !== 'ALL' && r.severity !== params.severity) return false;
    return true;
  });

  // Sort by severity priority
  const rankOrder: Record<RecommendationSeverity, number> = {
    critical: 0,
    warning: 1,
    opportunity: 2,
    info: 3
  };
  filteredRecs.sort((a, b) => rankOrder[a.severity] - rankOrder[b.severity]);

  const byCategoryMap = new Map<RecommendationCategory, number>();
  const bySeverityMap = new Map<RecommendationSeverity, number>();
  for (const r of recs) {
    byCategoryMap.set(r.category, (byCategoryMap.get(r.category) || 0) + 1);
    bySeverityMap.set(r.severity, (bySeverityMap.get(r.severity) || 0) + 1);
  }

  // Sum calculable upside strictly for positive deltas without double-counting exact duplicates
  const positiveUpside = recs
    .filter(r => r.expectedFinancialImpact.calculable && (r.expectedFinancialImpact.netProfitDelta || 0) > 0)
    .reduce((sum, r) => sum + (r.expectedFinancialImpact.netProfitDelta || 0), 0);

  return {
    meta: {
      ...analytics.meta,
      reportingCurrency: displayCurrency,
      aiEngineStatus: detectExternalLlmConfig()
    },
    summary: {
      totalRecommendations: recs.length,
      filteredCount: filteredRecs.length,
      criticalCount: bySeverityMap.get('critical') || 0,
      warningCount: bySeverityMap.get('warning') || 0,
      opportunityCount: bySeverityMap.get('opportunity') || 0,
      infoCount: bySeverityMap.get('info') || 0,
      riskCorridorCount: ops.filter(o => o.status === 'Loss-Making' || o.status === 'Low Margin').length,
      indicativeUpsideTotal: round2(positiveUpside),
      byCategory: (Object.keys(CATEGORY_LABELS) as RecommendationCategory[]).map(cat => ({
        category: cat,
        label: CATEGORY_LABELS[cat],
        count: byCategoryMap.get(cat) || 0
      }))
    },
    waterfall: {
      incomingRevenue: analytics.kpis.incomingRevenue,
      subscriberRevenue: analytics.kpis.subscriberRevenue,
      totalRevenue: analytics.kpis.totalRevenue,
      wholesaleCost: analytics.kpis.wholesaleCost,
      netProfit: analytics.kpis.netProfit,
      currency: displayCurrency
    },
    corridors: ops.map(o => ({
      id: o.id,
      country: o.country,
      operator: o.operator,
      incomingMinutes: o.incomingMinutes,
      outgoingMinutes: o.outgoingMinutes,
      incomingRevenueRate: o.incomingRatePerMin,
      outgoingRevenueRate: o.outgoingRatePerMin,
      outgoingCostRate: o.outgoingCostRatePerMin,
      totalRevenue: o.totalRevenue,
      wholesaleCost: o.wholesaleCost,
      netProfit: o.netProfit,
      profitMarginPct: o.profitMarginPct,
      status: o.status,
      currency: o.currency,
      provenance: o.provenance
    })),
    recommendations: filteredRecs,
    filterOptions: analytics.filterOptions
  };
}

export interface WhatIfCorridorValues {
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingRevenueRate: number;
  incomingRevenueRate: number;
  outgoingCostRate: number;
  outgoingShare?: number;
  incomingShare?: number;
}

export interface WhatIfRequestInput {
  country: string;
  operator: string;
  currency?: string;
  current: WhatIfCorridorValues;
  proposedScenarios: ({ name: string } & WhatIfCorridorValues)[];
}

export interface MetricVariance {
  label: string;
  unit: 'mins' | 'currency' | 'pct';
  currentValue: number;
  proposedValue: number;
  absoluteDiff: number;
  percentageDiff: number | null;
}

export function evaluateWhatIfOpportunities(input: WhatIfRequestInput) {
  const currency = input.currency || getDefaultReportingCurrency();
  const baseMetrics = evaluateCorridorWithEngine({
    name: `Current: ${input.operator}`,
    country: input.country,
    operator: input.operator,
    ...input.current
  });

  const scenarios = input.proposedScenarios.map(scen => {
    const metrics = evaluateCorridorWithEngine({
      name: scen.name,
      country: input.country,
      operator: input.operator,
      outgoingMinutes: scen.outgoingMinutes,
      incomingMinutes: scen.incomingMinutes,
      incomingRevenueRate: scen.incomingRevenueRate,
      outgoingRevenueRate: scen.outgoingRevenueRate,
      outgoingCostRate: scen.outgoingCostRate,
      outgoingShare: scen.outgoingShare,
      incomingShare: scen.incomingShare
    });

    const variances: MetricVariance[] = [
      {
        label: 'Incoming Traffic',
        unit: 'mins',
        currentValue: baseMetrics.incomingMinutes,
        proposedValue: metrics.incomingMinutes,
        absoluteDiff: metrics.incomingMinutes - baseMetrics.incomingMinutes,
        percentageDiff: calcPctDiff(baseMetrics.incomingMinutes, metrics.incomingMinutes)
      },
      {
        label: 'Outgoing Traffic',
        unit: 'mins',
        currentValue: baseMetrics.outgoingMinutes,
        proposedValue: metrics.outgoingMinutes,
        absoluteDiff: metrics.outgoingMinutes - baseMetrics.outgoingMinutes,
        percentageDiff: calcPctDiff(baseMetrics.outgoingMinutes, metrics.outgoingMinutes)
      },
      {
        label: 'Incoming Revenue',
        unit: 'currency',
        currentValue: baseMetrics.incomingRevenue,
        proposedValue: metrics.incomingRevenue,
        absoluteDiff: round2(metrics.incomingRevenue - baseMetrics.incomingRevenue),
        percentageDiff: calcPctDiff(baseMetrics.incomingRevenue, metrics.incomingRevenue)
      },
      {
        label: 'Outgoing Revenue',
        unit: 'currency',
        currentValue: baseMetrics.subscriberRevenue,
        proposedValue: metrics.subscriberRevenue,
        absoluteDiff: round2(metrics.subscriberRevenue - baseMetrics.subscriberRevenue),
        percentageDiff: calcPctDiff(baseMetrics.subscriberRevenue, metrics.subscriberRevenue)
      },
      {
        label: 'Total Revenue',
        unit: 'currency',
        currentValue: baseMetrics.totalRevenue,
        proposedValue: metrics.totalRevenue,
        absoluteDiff: round2(metrics.totalRevenue - baseMetrics.totalRevenue),
        percentageDiff: calcPctDiff(baseMetrics.totalRevenue, metrics.totalRevenue)
      },
      {
        label: 'Wholesale Cost',
        unit: 'currency',
        currentValue: baseMetrics.wholesaleCost,
        proposedValue: metrics.wholesaleCost,
        absoluteDiff: round2(metrics.wholesaleCost - baseMetrics.wholesaleCost),
        percentageDiff: calcPctDiff(baseMetrics.wholesaleCost, metrics.wholesaleCost)
      },
      {
        label: 'Net Profit',
        unit: 'currency',
        currentValue: baseMetrics.netProfit,
        proposedValue: metrics.netProfit,
        absoluteDiff: round2(metrics.netProfit - baseMetrics.netProfit),
        percentageDiff: calcPctDiff(baseMetrics.netProfit, metrics.netProfit)
      },
      {
        label: 'Profit Margin',
        unit: 'pct',
        currentValue: baseMetrics.profitMarginPct,
        proposedValue: metrics.profitMarginPct,
        absoluteDiff: round2(metrics.profitMarginPct - baseMetrics.profitMarginPct),
        percentageDiff: calcPctDiff(baseMetrics.profitMarginPct, metrics.profitMarginPct)
      }
    ];

    return {
      name: scen.name,
      inputs: scen,
      metrics,
      variances
    };
  });

  // Identify most profitable option (Current vs all Proposed scenarios)
  const candidates = [
    { name: 'Current Baseline', metrics: baseMetrics },
    ...scenarios.map(s => ({ name: s.name, metrics: s.metrics }))
  ];
  candidates.sort((a, b) => {
    if (b.metrics.netProfit !== a.metrics.netProfit) return b.metrics.netProfit - a.metrics.netProfit;
    return b.metrics.profitMarginPct - a.metrics.profitMarginPct;
  });

  const best = candidates[0];
  const profitGain = round2(best.metrics.netProfit - baseMetrics.netProfit);
  const marginGain = round2(best.metrics.profitMarginPct - baseMetrics.profitMarginPct);

  return {
    sourceOperator: DEFAULT_SOURCE_OPERATOR,
    sourceCountry: DEFAULT_SOURCE_COUNTRY,
    country: input.country,
    operator: input.operator,
    currency,
    current: {
      inputs: input.current,
      metrics: baseMetrics
    },
    scenarios,
    mostProfitable: {
      name: best.name,
      netProfit: best.metrics.netProfit,
      profitMarginPct: best.metrics.profitMarginPct,
      netProfitDeltaVsCurrent: profitGain,
      marginDeltaPtsVsCurrent: marginGain,
      explanation:
        best.name === 'Current Baseline'
          ? `Current baseline remains the highest net profit option (${fmtCurr(best.metrics.netProfit, currency)} at ${best.metrics.profitMarginPct.toFixed(2)}% margin) among evaluated scenarios.`
          : `${best.name} yields the highest net profit (${fmtCurr(best.metrics.netProfit, currency)}, ${profitGain >= 0 ? '+' : ''}${fmtCurr(profitGain, currency)} vs current; ${marginGain >= 0 ? '+' : ''}${marginGain.toFixed(2)} pts margin).`
    },
    advisoryNotice:
      'What-if evaluation only. No saved simulations, live commercial rates, or network routing rules were modified.'
  };
}
