import { describe, it, expect } from 'vitest';
import { prisma } from '../db/prismaClient';
import {
  getForecastOverview,
  generateForecastCsv,
  generateForecastExcel
} from '../services/forecastingService';

describe('Phase 4 - Forecasting & Commercial Opportunities Tests', () => {
  it('1. Gates actual_records forecasting when fewer than 3 historical periods exist', async () => {
    const fc = await getForecastOverview({ mode: 'actual_records', horizon: 6 });

    expect(fc.meta.isDemoData).toBe(false);
    expect(fc.meta.provenance).toBe('ACTUAL');
    expect(fc.meta.readinessSufficient).toBe(false);
    expect(fc.meta.modelUsed).toBe('none');
    expect(fc.reliability.level).toBe('UNAVAILABLE');
    expect(fc.series.filter(p => p.segment === 'FORECAST').length).toBe(0);
    expect(fc.meta.warnings.some(w => w.toLowerCase().includes('insufficient'))).toBe(true);
  });

  it('2. Separates HISTORICAL vs FORECAST cleanly across 3M, 6M, and 12M horizons and reconciles financial formulas', async () => {
    const beforeSims = await prisma.commercialSimulation.count();
    const beforeFacts = await prisma.trafficCommercialRecord.count();

    for (const horizon of [3, 6, 12] as const) {
      const fc = await getForecastOverview({
        mode: 'demo_sample',
        horizon,
        model: 'auto',
        scenario: 'base'
      });

      expect(fc.meta.isDemoData).toBe(true);
      expect(fc.meta.provenance).toBe('SAMPLE');
      expect(fc.meta.readinessSufficient).toBe(true);
      const hist = fc.series.filter(p => p.segment === 'HISTORICAL');
      const proj = fc.series.filter(p => p.segment === 'FORECAST');
      expect(hist.length).toBe(6);
      expect(proj.length).toBe(horizon);

      // Historical points never carry uncertainty bounds
      expect(hist.every(p => p.revenueLower80 === null && p.revenueUpper80 === null)).toBe(true);
      // Forecast points carry ordered uncertainty bounds & exact financial formulas
      for (const p of proj) {
        expect(p.incomingLower80!).toBeLessThanOrEqual(p.incomingMinutes);
        expect(p.incomingUpper80!).toBeGreaterThanOrEqual(p.incomingMinutes);
        expect(Math.abs(p.totalRevenue - (p.incomingRevenue + p.subscriberRevenue))).toBeLessThan(0.05);
        expect(Math.abs(p.netProfit - (p.totalRevenue - p.wholesaleCost))).toBeLessThan(0.05);
      }

      // KPI cumulative totals match sum of forecast points
      const sumRev = proj.reduce((s, p) => s + p.totalRevenue, 0);
      const sumProfit = proj.reduce((s, p) => s + p.netProfit, 0);
      expect(Math.abs(fc.kpis.forecastTotalRevenue - sumRev)).toBeLessThan(0.1);
      expect(Math.abs(fc.kpis.forecastNetProfit - sumProfit)).toBeLessThan(0.1);
    }

    expect(await prisma.commercialSimulation.count()).toBe(beforeSims);
    expect(await prisma.trafficCommercialRecord.count()).toBe(beforeFacts);
  });

  it('3. Orders scenarios consistently (optimistic >= base >= conservative) and supports model fallback', async () => {
    const cons = await getForecastOverview({ mode: 'demo_sample', horizon: 6, model: 'linear_trend', scenario: 'conservative' });
    const base = await getForecastOverview({ mode: 'demo_sample', horizon: 6, model: 'linear_trend', scenario: 'base' });
    const opt = await getForecastOverview({ mode: 'demo_sample', horizon: 6, model: 'linear_trend', scenario: 'optimistic' });

    expect(opt.kpis.forecastTotalMinutes).toBeGreaterThanOrEqual(base.kpis.forecastTotalMinutes);
    expect(base.kpis.forecastTotalMinutes).toBeGreaterThanOrEqual(cons.kpis.forecastTotalMinutes);

    const seasonalAttempt = await getForecastOverview({ mode: 'demo_sample', horizon: 6, model: 'seasonal' });
    expect(seasonalAttempt.meta.modelUsed).toBe('exponential_smoothing');
    expect(seasonalAttempt.meta.warnings.some(w => w.includes('≥ 12'))).toBe(true);
  });

  it('4. Detects multi-category commercial opportunities with full audit fields', async () => {
    const fc = await getForecastOverview({ mode: 'demo_sample', horizon: 6 });
    expect(fc.opportunities.length).toBeGreaterThanOrEqual(5);
    const categories = new Set(fc.opportunities.map(o => o.category));
    expect(categories.has('GROWING_TRAFFIC_COUNTRY')).toBe(true);
    expect(categories.has('RATE_REVIEW_REQUIRED')).toBe(true);
    expect(categories.has('HIGH_WHOLESALE_COST')).toBe(true);

    for (const o of fc.opportunities) {
      expect(o.provenance).toBe('SAMPLE');
      expect(o.supportingMetrics.length).toBeGreaterThan(0);
      expect(o.evidence).toBeTruthy();
      expect(o.recommendedAction).toBeTruthy();
      expect(o.potentialImpact).toBeTruthy();
    }
  });

  it('5. Exports valid CSV and Excel workbooks separating HISTORICAL and FORECAST segments', async () => {
    const csv = await generateForecastCsv({ mode: 'demo_sample', horizon: 3 });
    expect(csv).toContain('Period,Segment,Provenance');
    expect(csv).toContain('HISTORICAL');
    expect(csv).toContain('FORECAST');

    const xlsx = await generateForecastExcel({ mode: 'demo_sample', horizon: 3 });
    expect(xlsx.byteLength).toBeGreaterThan(1000);
  });
});
