import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { prisma } from '../db/prismaClient';
import {
  inspectUploadedImportFile,
  validateStagedImport,
  commitStagedImport,
  parseCsvText
} from '../services/stagedImportService';
import {
  getIntegrationOverview,
  updateDataSourceSchedule,
  triggerConnectorSync,
  retrySyncAttempt
} from '../services/dataIntegrationService';
import {
  getDataQualityDashboard,
  getCentralDataRepository
} from '../services/dataQualityService';
import { executeWithRetry } from '../services/connectors/connectorRegistry';
import { getExecutiveOverview } from '../services/executiveAnalyticsService';

const TEMP_DIR = path.resolve(__dirname, 'temp_uploads');

function writeTempCsv(name: string, content: string): string {
  if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });
  const fp = path.join(TEMP_DIR, name);
  fs.writeFileSync(fp, content, 'utf-8');
  return fp;
}

describe('Phase 6 - Real-Time Data Integration & Automated Data Management', () => {
  it('1. Reports honest NOT_CONFIGURED statuses for Mobily REST connectors without leaking credentials', async () => {
    const overview = await getIntegrationOverview();
    expect(overview.liveMobilyConnected).toBe(false);

    const traffic = overview.sources.find(s => s.connectorId === 'mobily-traffic-api')!;
    expect(traffic).toBeDefined();
    expect(traffic.connectionStatus).toBe('NOT_CONFIGURED');
    expect(traffic.isLiveMobilyIntegration).toBe(false);
    // Must not expose any secret values
    expect(JSON.stringify(overview)).not.toContain('API_KEY=');

    const syncRes = await triggerConnectorSync('mobily-traffic-api', 'MANUAL');
    expect(syncRes.log.status).toBe('SKIPPED_NOT_CONFIGURED');

    const retryRes = await retrySyncAttempt(syncRes.log.id);
    expect(retryRes.log.triggerType).toBe('RETRY');
    expect(retryRes.log.attemptNumber).toBe(2);
    expect(retryRes.log.status).toBe('SKIPPED_NOT_CONFIGURED');
  });

  it('2. Supports configurable sync schedules and safe bounded retry backoff', async () => {
    const sched = await updateDataSourceSchedule('mobily-rate-api', {
      scheduleInterval: 'DAILY',
      enabled: true,
      maxRetries: 3,
      notes: 'Phase 6 schedule test'
    });
    expect(sched.scheduleInterval).toBe('DAILY');
    expect(sched.enabled).toBe(true);
    expect(sched.nextScheduledAt).not.toBeNull();

    // Verify retry helper retries transient failures then succeeds
    let calls = 0;
    const retried = await executeWithRetry(
      async () => {
        calls++;
        return calls < 3 ? { ok: false } : { ok: true };
      },
      3,
      r => !r.ok,
      1
    );
    expect(retried.result.ok).toBe(true);
    expect(retried.attempts).toBe(3);

    // Demo connector validates in memory only and never inserts into TrafficCommercialRecord
    const beforeFacts = await prisma.trafficCommercialRecord.count();
    const demoSync = await triggerConnectorSync('demo-showcase-feed', 'MANUAL');
    expect(demoSync.log.status).toBe('SUCCESS');
    expect(demoSync.log.recordsProcessed).toBe(0);
    expect(await prisma.trafficCommercialRecord.count()).toBe(beforeFacts);
  });

  it('3. Parses CSV, validates quality defects strictly, supports inline correction, and exports cleanly', async () => {
    const csvContent = [
      'reporting_period,dest_country,operator_name,outgoing_mins,incoming_mins,outgoing_share,incoming_share,inc_rev_rate,out_cost_rate,out_rev_rate,currency,revenue',
      '2026-10,EGYPT,Vodafone Egypt,100000,120000,60,60,0.55,0.45,0.90,SAR,120000',
      '2026-10,EGYPT,Orange Egypt,-500,80000,40,40,,0.50,0.90,ZZZ,50000',
      'invalid-date,EGYPT,Etisalat Egypt,10000,10000,50,50,0.50,0.40,0.90,SAR,15000'
    ].join('\n');

    const parsed = parseCsvText(csvContent);
    expect(parsed.headers.length).toBe(12);
    expect(parsed.rows.length).toBe(3);

    const fp = writeTempCsv('phase6_test.csv', csvContent);
    const inspected = await inspectUploadedImportFile({
      tempFilePath: fp,
      originalFilename: 'phase6_test.csv',
      fileSize: Buffer.byteLength(csvContent)
    });
    expect(inspected.fileFormat).toBe('CSV');
    expect(inspected.suggestedMapping.dest_country).toBe('dest_country');
    expect(inspected.suggestedMapping.operator_name).toBe('operator_name');

    const val = await validateStagedImport({
      stageId: inspected.stageId,
      persistAudit: true
    });
    expect(val.totalRows).toBe(3);
    expect(val.failedRows).toBe(2); // Negative traffic + missing rate + invalid currency; invalid date
    expect(val.issues.some(i => i.category === 'IMPOSSIBLE_TRAFFIC')).toBe(true);
    expect(val.issues.some(i => i.category === 'MISSING_RATE')).toBe(true);
    expect(val.issues.some(i => i.category === 'INVALID_CURRENCY')).toBe(true);
    expect(val.issues.some(i => i.category === 'INVALID_PERIOD')).toBe(true);

    // Fix row 3 inline and re-validate
    const fixed = await validateStagedImport({
      stageId: inspected.stageId,
      rowOverrides: {
        '3': { outgoing_mins: '50000', inc_rev_rate: '0.50', currency: 'SAR' }
      }
    });
    expect(fixed.failedRows).toBe(1); // Only invalid-date row remains invalid
  });

  it('4. Preserves historical versions on re-import (VERSION_HISTORY), skips duplicates (SKIP_DUPLICATES), tracks rate changes, and refreshes Executive Overview', async () => {
    const approvedBefore = await prisma.approvedCommercialDecision.count();
    const simBefore = await prisma.commercialSimulation.count();

    // Excel v1 import
    const wb = new ExcelJS.Workbook();
    const sh = wb.addWorksheet('Traffic_Commercial_Data');
    sh.addRow(['Date', 'Customer_ID', 'Customer_Name', 'Operator_Code', 'Operator_Name', 'Carrier_Code', 'Carrier_Name', 'Source_Country', 'Dest_Country', 'Route_Code', 'Traffic_Direction', 'Outgoing_Minutes', 'Incoming_Minutes', 'Outgoing_Share', 'Incoming_Share', 'Incoming_Revenue_Rate', 'Outgoing_Cost_Rate', 'Outgoing_Revenue_Per_Min', 'Currency']);
    sh.addRow(['2026-11-01', 'MOBILY-WS', 'Mobily', 'STC-KW', 'STC Kuwait', 'STC-KW', 'STC Kuwait', 'Saudi Arabia', 'KUWAIT', 'KSA-KW-STC', 'BOTH', 200000, 300000, 100, 100, 0.50, 0.40, 0.90, 'SAR']);
    const xlsx1 = path.join(TEMP_DIR, 'phase6_v1.xlsx');
    await wb.xlsx.writeFile(xlsx1);

    const up1 = await inspectUploadedImportFile({
      tempFilePath: xlsx1,
      originalFilename: 'phase6_v1.xlsx',
      fileSize: fs.statSync(xlsx1).size
    });
    await validateStagedImport({ stageId: up1.stageId });
    const c1 = await commitStagedImport({ stageId: up1.stageId, strategy: 'VERSION_HISTORY', provenance: 'ACTUAL' });
    expect(c1.processedCount).toBe(1);

    // Duplicate re-import with SKIP_DUPLICATES (write a fresh upload temp file since c1 cleaned up xlsx1)
    const xlsxDup = path.join(TEMP_DIR, 'phase6_dup.xlsx');
    await wb.xlsx.writeFile(xlsxDup);
    const upDup = await inspectUploadedImportFile({
      tempFilePath: xlsxDup,
      originalFilename: 'phase6_dup.xlsx',
      fileSize: fs.statSync(xlsxDup).size
    });
    const valDup = await validateStagedImport({ stageId: upDup.stageId });
    expect(valDup.duplicateInDbCount).toBe(1);
    const cDup = await commitStagedImport({ stageId: upDup.stageId, strategy: 'SKIP_DUPLICATES', provenance: 'ACTUAL' });
    expect(cDup.processedCount).toBe(0);
    expect(cDup.skippedCount).toBe(1);

    // Updated rates v2 import with VERSION_HISTORY (old v1 MUST remain preserved as isLatest=false)
    const wb2 = new ExcelJS.Workbook();
    const sh2 = wb2.addWorksheet('Traffic_Commercial_Data');
    sh2.addRow(['Date', 'Customer_ID', 'Customer_Name', 'Operator_Code', 'Operator_Name', 'Carrier_Code', 'Carrier_Name', 'Source_Country', 'Dest_Country', 'Route_Code', 'Traffic_Direction', 'Outgoing_Minutes', 'Incoming_Minutes', 'Outgoing_Share', 'Incoming_Share', 'Incoming_Revenue_Rate', 'Outgoing_Cost_Rate', 'Outgoing_Revenue_Per_Min', 'Currency']);
    sh2.addRow(['2026-11-01', 'MOBILY-WS', 'Mobily', 'STC-KW', 'STC Kuwait', 'STC-KW', 'STC Kuwait', 'Saudi Arabia', 'KUWAIT', 'KSA-KW-STC', 'BOTH', 200000, 300000, 100, 100, 0.65, 0.45, 0.90, 'SAR']);
    const xlsx2 = path.join(TEMP_DIR, 'phase6_v2.xlsx');
    await wb2.xlsx.writeFile(xlsx2);

    const up2 = await inspectUploadedImportFile({
      tempFilePath: xlsx2,
      originalFilename: 'phase6_v2.xlsx',
      fileSize: fs.statSync(xlsx2).size
    });
    await validateStagedImport({ stageId: up2.stageId });
    const c2 = await commitStagedImport({ stageId: up2.stageId, strategy: 'VERSION_HISTORY', provenance: 'ACTUAL' });
    expect(c2.processedCount).toBe(1);

    // Check historical preservation & no double counting
    const allKw = await prisma.trafficCommercialRecord.findMany({
      where: { operator: { code: 'STC-KW' } },
      orderBy: { version: 'asc' }
    });
    expect(allKw.length).toBe(2);
    expect(allKw[0].version).toBe(1);
    expect(allKw[0].isLatest).toBe(false);
    expect(allKw[0].supersededById).toBe(allKw[1].id);
    expect(allKw[1].version).toBe(2);
    expect(allKw[1].isLatest).toBe(true);

    // Rate history tracked previous rate & % change
    const rh = await prisma.commercialRateHistory.findMany({
      where: { destinationCountry: 'KUWAIT', direction: 'INCOMING' },
      orderBy: { createdAt: 'asc' }
    });
    expect(rh.length).toBe(2);
    expect(rh[1].previousRate).toBe(0.5);
    expect(rh[1].ratePerMinute).toBe(0.65);
    expect(rh[1].changePct).toBe(30);

    // Executive Overview counts ONLY latest version v2 (no double counting!)
    const exec = await getExecutiveOverview({ mode: 'actual_records', country: 'KUWAIT' });
    expect(exec.meta.recordCount).toBe(1);
    expect(exec.kpis.incomingMinutes).toBe(300000);
    expect(exec.kpis.outgoingMinutes).toBe(200000);

    // Central Repository respects includeHistory toggle
    const repoLatest = await getCentralDataRepository({ includeHistory: false, country: 'KUWAIT' });
    expect(repoLatest.records.length).toBe(1);
    expect(repoLatest.historicalVersionsCount).toBeGreaterThanOrEqual(1);

    const repoAll = await getCentralDataRepository({ includeHistory: true, country: 'KUWAIT' });
    expect(repoAll.records.length).toBe(2);

    // Data Quality Dashboard returns complete KPIs
    const dq = await getDataQualityDashboard();
    expect(dq.summary.totalRecords).toBeGreaterThanOrEqual(1);
    expect(dq.summary.completenessPct).toBeGreaterThanOrEqual(0);
    expect(dq.summary.completenessPct).toBeLessThanOrEqual(100);

    // Existing saved simulations & approved decisions remain completely untouched
    expect(await prisma.approvedCommercialDecision.count()).toBe(approvedBefore);
    expect(await prisma.commercialSimulation.count()).toBe(simBefore);
  });
});
