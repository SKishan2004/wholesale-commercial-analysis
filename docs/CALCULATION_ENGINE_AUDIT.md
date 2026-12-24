# Calculation Engine Technical Audit & Risk Report

> **Phase 0 Deliverable (Decision #5):** No financial formulas or calculation outputs in [`server/src/calculation/calculationEngine.ts`](../server/src/calculation/calculationEngine.ts) were modified during Phase 0. All existing unit tests and manager baseline outputs remain identical.

---

## 1. Preserved Core Formulas (Verified Against Manager Baseline)

Both functions use `decimal.js` for intermediate arithmetic.

### A. Single-Record / Import Engine (`calculateCommercialPerformance`)

| Output Field | Formula | Manager Baseline Verification |
| --- | --- | --- |
| `calculatedOutgoingTraffic` | `outgoingMinutes * outgoingShare` | `100,000 * 0.60 = 60,000` |
| `calculatedIncomingTraffic` | `incomingMinutes * incomingShare` | `200,000 * 0.50 = 100,000` |
| `incomingRevenue` | `calculatedIncomingTraffic * incomingRevenueRate * fxRate` | `100,000 * 0.50 = 50,000.00` |
| `subscriberRevenue` | `calculatedOutgoingTraffic * outgoingRevenueRate * fxRate` | `60,000 * 1.00 = 60,000.00` |
| `totalRevenue` | `incomingRevenue + subscriberRevenue` | `110,000.00` |
| `wholesaleCost` | `calculatedOutgoingTraffic * outgoingCostRate * fxRate` | `60,000 * 0.70 = 42,000.00` |
| `totalVariableCost` | `wholesaleCost + (interconnect + termination + transit) * calculatedOutgoingTraffic * fxRate` | `42,000.00` (when granular rates = 0) |
| `totalFixedCost` | `(cableCapacity + settlement + regulatoryTax + otherOperating) * fxRate` | `0.00` (when fixed costs = 0) |
| `totalCost` | `totalVariableCost + totalFixedCost` | `42,000.00` |
| `grossProfit` | `totalRevenue - totalVariableCost` | `68,000.00` |
| `netProfit` | `totalRevenue - totalCost` | `68,000.00` |
| `profitMarginPct` | `totalRevenue == 0 ? 0 : (netProfit / totalRevenue) * 100` | `61.82%` |
| `breakEvenSubscriberRate` | `(totalCost - incomingRevenue) / calculatedOutgoingTraffic` | `-0.1333` (when incoming rev covers cost) |

### B. Multi-Carrier Simulation Engine (`calculateMultiCarrierSimulation`)

Applies the same per-carrier traffic, incoming revenue, subscriber revenue, wholesale cost, net profit, and margin formulas, then sums across `carriers[]` to produce `totals` and validates `totalOutgoingSharePct` and `totalIncomingSharePct` against `100%` (tolerance `< 0.01`).

Manager baseline with Carrier A (60% out, 50% inc, 0.50 inc rev, 0.70 out cost) + Carrier B (40% out, 50% inc, 0.40 inc rev, 0.60 out cost) at 100k out / 200k inc / 1.00 out rev yields:
- Total Revenue: `190,000.00`
- Total Wholesale Cost: `66,000.00`
- Net Profit: `124,000.00`
- Profit Margin: `65.26%`

---

## 2. Identified Risks & Edge-Case Defects (Pending Business Approval Before Any Fix)

| ID | Location | Severity | Observed Behavior | Expected / Correct Behavior | Impact If Unfixed |
| --- | --- | --- | --- | --- | --- |
| **C1** | `calculateCommercialPerformance` lines 29–35 | **High** | Auto-divides `incomingRevenueRate` and `outgoingCostRate` by `100` whenever `1 < rate <= 100` (e.g., `1.50` becomes `0.015`, `2.00` becomes `0.02`). | Explicit unit mode (`rateUnit: 'PER_MIN' \| 'PERCENT'`) — never infer unit from magnitude. | Valid SAR/min rates above `1.00` (e.g. `1.50 SAR/min`, `3.75 SAR/min`!) silently shrink by **100x** and severely understate revenue/cost. **Critical for SAR reporting!** |
| **C2** | `calculateCommercialPerformance` lines 25–26 & `calculateMultiCarrierSimulation` lines 163–164, 206–207 | **High** | Share normalization checks `share > 1 ? share / 100 : share`, meaning an input of **`1`** (intended as **1%**) is interpreted as **100%** (ratio `1.0`). | Explicit unit format (`shareFormat: 'PERCENT' \| 'RATIO'`) — percentage UI inputs should always divide by `100`. | An operator with `1%` traffic allocation is computed at `100%` traffic volume (100x inflation!). |
| **C3** | `calculateMultiCarrierSimulation` lines 140–142 | **Medium** | Clamps negative `outgoingMinutes`, `incomingMinutes`, and `outgoingRevenueRate` silently via `Math.max(0, ...)` while appending error messages only if raw `input < 0`. | Reject negative inputs with HTTP 400 validation errors (Zod already guards REST endpoints in Phase 0) and keep engine pure. | Direct internal callers could mask corrupt negative source records as `0`. |
| **C4** | `calculateMultiCarrierSimulation` lines 214–223 | **Medium** | Omits granular variable cost rates (`interconnectCostRate`, `terminationCostRate`, `transitCostRate`) and fixed costs (`cableCapacityCost`, `settlementCost`, `regulatoryTaxCost`, `otherOperatingCost`). Sets `totalCost === totalWholesaleCost`. | Optionally support granular/fixed cost inputs defaulting to `0` so existing scenario outputs are unchanged while allowing true net profitability when billing feeds connect. | Overstates net profit in multi-carrier simulations once interconnect/transit/cable costs are imported. |
| **C5** | `calculateCommercialPerformance` lines 88–94 | **Low–Med** | `avgRevenuePerOutgoingMin` and `avgCostPerOutgoingMin` divide **total** revenue (which includes *incoming* revenue!) by **outgoing** minutes only. | Either clarify metric label (`Effective Revenue per Outgoing Min incl. Incoming Offset`) or add separate `incomingRevPerIncomingMin` and `outgoingRevPerOutgoingMin` unit KPIs. | Misleads executives comparing corridors with asymmetric incoming/outgoing ratios. |
| **C6** | `calculateMultiCarrierSimulation` (all lines) | **Medium** | No `currency` or `fxRateToReport` field; multi-currency feeds cannot be converted to SAR inside the simulator. | Add optional `currency` (default `SAR`) and `fxRateToReport` (default `1.0`) when FX feed is provisioned. | Mixing USD-denominated carrier rate sheets with SAR retail prices without FX conversion distorts profitability by ~3.75x. |
| **C7** | `calculateMultiCarrierSimulation` lines 239–245 vs 269–276 | **Low** | Individual carrier rows round to 2 decimal places (`toDecimalPlaces(2)`), whereas `totals` sums **unrounded** `Decimal` values before rounding. | Standard business convention, but document that row sums can differ from `totals` by `±0.01` due to rounding. | Minor reconciliation questions during executive audits if unexplained. |
| **C8** | `calculateCommercialPerformance` lines 26–27 vs `dataValidation.ts` | **Medium** | `dataValidation.ts` warns only if share `> 100` (not when country-level operator shares fail to sum to `100%`), and `calculateMultiCarrierSimulation` warns (does not block) share totals `!= 100%`. | Preserve non-blocking warnings for draft exploration; enforce stricter checks (or explicit override reason) at formal approval stage. | Users could approve an allocation summing to `80%` or `120%` unintentionally. |

---

## 3. Recommended Fix Proposal (For User Approval in Phase 1 / Phase 4)

1. Introduce explicit `shareUnit: 'PERCENT' | 'RATIO'` and `rateUnit: 'PER_MIN' | 'PERCENT'` options (defaulting legacy single-record tests to existing behavior so zero silent regression occurs, while all new SAR UI/API traffic strictly uses `PERCENT` for shares and `PER_MIN` for rates — solving **C1** and **C2** safely!).
2. Keep `interconnect`/`transit`/`termination`/fixed costs optional (default `0`) in `calculateMultiCarrierSimulation` (**C4**).
3. Add explicit `currency` and `fxRateToReport` to `MultiCarrierSimulationInput` once FX table/feed is approved (**C6**).
4. Add regression tests for `1.50 SAR/min`, `3.75 SAR/min`, and `1%` share allocation alongside the preserved manager baseline tests.
