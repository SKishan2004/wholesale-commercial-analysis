import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { prisma } from '../db/prismaClient';
import { calculateCommercialPerformance } from '../calculation/calculationEngine';
import {
  DEFAULT_SOURCE_COUNTRY,
  DEFAULT_SOURCE_OPERATOR,
  getDefaultReportingCurrency
} from '../config/currencyConfig';
import { STORAGE_UPLOADS_DIR } from './dbRepository';

export type ImportStrategy = 'VERSION_HISTORY' | 'SKIP_DUPLICATES' | 'APPEND_ONLY';

export interface CanonicalFieldMeta {
  key: string;
  label: string;
  required: boolean;
  aliases: string[];
}

export const SUPPORTED_CURRENCIES_SET = new Set(['SAR', 'USD', 'EUR', 'GBP', 'AED', 'INR']);

export const CANONICAL_IMPORT_FIELDS: CanonicalFieldMeta[] = [
  { key: 'date', label: 'Reporting Period / Date', required: true, aliases: ['date', 'record_date', 'reporting_period', 'period', 'month_date'] },
  { key: 'customer_id', label: 'Customer ID', required: false, aliases: ['customer_id', 'cust_id', 'account_id'] },
  { key: 'customer_name', label: 'Customer Name', required: false, aliases: ['customer_name', 'customer', 'account_name'] },
  { key: 'operator_code', label: 'Operator Code', required: false, aliases: ['operator_code', 'op_code', 'dest_operator_code'] },
  { key: 'operator_name', label: 'Destination Operator', required: true, aliases: ['operator_name', 'destination_operator', 'dest_operator', 'operator'] },
  { key: 'carrier_code', label: 'Carrier Code', required: false, aliases: ['carrier_code', 'partner_code'] },
  { key: 'carrier_name', label: 'Carrier Name', required: false, aliases: ['carrier_name', 'carrier', 'partner_name'] },
  { key: 'source_country', label: 'Source Country', required: false, aliases: ['source_country', 'src_country', 'origin_country'] },
  { key: 'dest_country', label: 'Destination Country', required: true, aliases: ['dest_country', 'destination_country', 'country'] },
  { key: 'region', label: 'Region', required: false, aliases: ['region', 'sub_region'] },
  { key: 'route_code', label: 'Route Code', required: false, aliases: ['route_code', 'route', 'corridor_code'] },
  { key: 'direction', label: 'Traffic Direction', required: false, aliases: ['traffic_direction', 'direction'] },
  { key: 'outgoing_mins', label: 'Outgoing Minutes', required: true, aliases: ['outgoing_minutes', 'outgoing_mins', 'out_minutes', 'out_mins'] },
  { key: 'incoming_mins', label: 'Incoming Minutes', required: true, aliases: ['incoming_minutes', 'incoming_mins', 'inc_minutes', 'inc_mins'] },
  { key: 'outgoing_share', label: 'Outgoing Share (%)', required: true, aliases: ['outgoing_share', 'out_share', 'outgoing_share_pct', 'out_share_pct'] },
  { key: 'incoming_share', label: 'Incoming Share (%)', required: true, aliases: ['incoming_share', 'inc_share', 'incoming_share_pct', 'inc_share_pct'] },
  { key: 'inc_rev_rate', label: 'Incoming Rate / Min', required: true, aliases: ['incoming_revenue_rate', 'inc_rev_rate', 'incoming_rate', 'inc_rate'] },
  { key: 'out_cost_rate', label: 'Outgoing Cost Rate / Min', required: true, aliases: ['outgoing_cost_rate', 'out_cost_rate', 'cost_rate'] },
  { key: 'out_rev_rate', label: 'Outgoing Revenue Rate / Min', required: true, aliases: ['outgoing_revenue_per_min', 'out_rev_rate', 'outgoing_rate', 'sub_rev_rate'] },
  { key: 'reported_revenue', label: 'Reported Revenue (Optional Check)', required: false, aliases: ['revenue', 'total_revenue', 'reported_revenue'] },
  { key: 'reported_cost', label: 'Reported Wholesale Cost (Optional Check)', required: false, aliases: ['wholesale_cost', 'total_cost', 'cost', 'reported_cost'] },
  { key: 'interconnect_rate', label: 'Interconnect Rate', required: false, aliases: ['interconnect_rate', 'interconnect_cost_rate'] },
  { key: 'cable_cost', label: 'Cable Capacity Cost', required: false, aliases: ['cable_capacity_cost', 'cable_cost'] },
  { key: 'currency', label: 'Currency', required: false, aliases: ['currency', 'curr', 'ccy'] }
];

export interface StagedIssue {
  rowNumber: number;
  column: string;
  value: unknown;
  category:
    | 'MISSING_TRAFFIC'
    | 'MISSING_RATE'
    | 'INVALID_OPERATOR'
    | 'DUPLICATE_IN_FILE'
    | 'DUPLICATE_IN_DB'
    | 'INVALID_CURRENCY'
    | 'INVALID_PERIOD'
    | 'IMPOSSIBLE_TRAFFIC'
    | 'SHARE_OUT_OF_RANGE'
    | 'SHARE_GROUP_NOT_100'
    | 'REVENUE_COST_MISMATCH';
  severity: 'ERROR' | 'WARNING';
  message: string;
}

export interface StagedPreviewRow {
  rowNumber: number;
  raw: Record<string, string | number | null>;
  mapped: Record<string, string | number | null>;
  status: 'VALID' | 'WARNING' | 'ERROR';
  isDuplicateInFile: boolean;
  isDuplicateInDb: boolean;
  recordKey: string;
  issues: StagedIssue[];
  calculated?: {
    totalRevenue: number;
    wholesaleCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
}

interface StagedSession {
  stageId: string;
  originalFilename: string;
  tempFilePath: string;
  fileSize: number;
  fileFormat: 'XLSX' | 'XLS' | 'CSV';
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rawRows: { rowNumber: number; values: Record<string, string | number | null> }[];
  suggestedMapping: Record<string, string>;
  columnMapping: Record<string, string>;
  rowOverrides: Record<number, Record<string, string | number>>;
  createdAt: number;
  lastValidation?: {
    totalRows: number;
    validRows: number;
    attentionRows: number;
    failedRows: number;
    duplicateInFileCount: number;
    duplicateInDbCount: number;
    missingValueCount: number;
    completenessPct: number;
    checkedAt: string;
    issues: StagedIssue[];
    rows: StagedPreviewRow[];
    canCommit: boolean;
  };
}

const stagedSessions = new Map<string, StagedSession>();

function normalizeHeader(h: string): string {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/[%()]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Pure-TS RFC-4180 CSV parser (handles quoted commas, escaped quotes, CRLF/LF).
 */
export function parseCsvText(content: string): { headers: string[]; rows: Record<string, string>[] } {
  const cleaned = content.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some(c => c !== '')) records.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some(c => c !== '')) records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some(c => c !== '')) records.push(row);

  if (records.length === 0) return { headers: [], rows: [] };
  const headers = records[0];
  const rows = records.slice(1).map(cols => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    return obj;
  });
  return { headers, rows };
}

function autoMapColumns(headers: string[]): Record<string, string> {
  const normMap = new Map<string, string>();
  headers.forEach(h => normMap.set(normalizeHeader(h), h));

  const mapping: Record<string, string> = {};
  for (const field of CANONICAL_IMPORT_FIELDS) {
    let matched = '';
    for (const alias of [field.key, ...field.aliases]) {
      const hit = normMap.get(normalizeHeader(alias));
      if (hit) {
        matched = hit;
        break;
      }
    }
    if (matched) mapping[field.key] = matched;
  }
  return mapping;
}

function parseDatePeriod(rawVal: unknown): { isoDate: string | null; isValid: boolean } {
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
    return { isoDate: null, isValid: false };
  }
  const s = String(rawVal).trim();
  // Support YYYY-MM reporting period
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) {
    return { isoDate: `${s}-01`, isValid: true };
  }
  // Support YYYY-MM-DD
  if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)) {
    const d = new Date(`${s}T00:00:00.000Z`);
    return isNaN(d.getTime()) ? { isoDate: null, isValid: false } : { isoDate: s, isValid: true };
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return { isoDate: null, isValid: false };
  const year = d.getUTCFullYear();
  if (year < 2000 || year > 2100) return { isoDate: null, isValid: false };
  return { isoDate: d.toISOString().split('T')[0], isValid: true };
}

function parseNullableNumber(val: unknown): { missing: boolean; invalid: boolean; num: number | null } {
  if (val === null || val === undefined || String(val).trim() === '') {
    return { missing: true, invalid: false, num: null };
  }
  const cleaned = String(val).replace(/,/g, '').replace(/%$/, '').trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return { missing: false, invalid: true, num: null };
  return { missing: false, invalid: false, num };
}

function normalizeSharePct(n: number): number {
  if (n > 0 && n <= 1) return Number((n * 100).toFixed(4));
  return n;
}

function slugCode(text: string, prefix: string): string {
  const clean = String(text || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || prefix;
}

export async function inspectUploadedImportFile(params: {
  tempFilePath: string;
  originalFilename: string;
  fileSize: number;
  sheetName?: string;
}) {
  const ext = path.extname(params.originalFilename || '').toLowerCase();
  const fileFormat: 'XLSX' | 'XLS' | 'CSV' = ext === '.csv' ? 'CSV' : ext === '.xls' ? 'XLS' : 'XLSX';
  let headers: string[] = [];
  let sheetNames: string[] = [];
  let selectedSheet = 'CSV';
  let rawRows: { rowNumber: number; values: Record<string, string | number | null> }[] = [];

  if (fileFormat === 'CSV') {
    const content = fs.readFileSync(params.tempFilePath, 'utf-8');
    const parsed = parseCsvText(content);
    headers = parsed.headers;
    sheetNames = ['CSV'];
    selectedSheet = 'CSV';
    rawRows = parsed.rows.map((r, idx) => ({ rowNumber: idx + 2, values: r }));
  } else {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(params.tempFilePath);
    sheetNames = workbook.worksheets.map(w => w.name);
    if (sheetNames.length === 0) throw new Error('Workbook contains no worksheets.');
    const targetSheet =
      (params.sheetName && workbook.getWorksheet(params.sheetName)) ||
      workbook.getWorksheet('Traffic_Commercial_Data') ||
      workbook.worksheets[0];
    selectedSheet = targetSheet.name;

    const headerMap: Record<number, string> = {};
    targetSheet.getRow(1).eachCell((cell, colNum) => {
      const h = String(cell.value ?? '').trim() || `Column_${colNum}`;
      headers.push(h);
      headerMap[colNum] = h;
    });

    targetSheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj: Record<string, string | number | null> = {};
      let hasAny = false;
      Object.entries(headerMap).forEach(([colIdx, h]) => {
        const cell = row.getCell(Number(colIdx));
        let v: any = cell.value;
        if (v && typeof v === 'object' && 'result' in v) v = v.result;
        if (v instanceof Date) v = v.toISOString().split('T')[0];
        if (v !== null && v !== undefined && String(v).trim() !== '') hasAny = true;
        obj[h] = v === null || v === undefined ? null : (typeof v === 'number' ? v : String(v).trim());
      });
      if (hasAny) rawRows.push({ rowNumber, values: obj });
    });
  }

  if (headers.length === 0) {
    throw new Error('Uploaded file has no header row.');
  }

  const stageId = randomUUID();
  const suggestedMapping = autoMapColumns(headers);
  const session: StagedSession = {
    stageId,
    originalFilename: params.originalFilename,
    tempFilePath: params.tempFilePath,
    fileSize: params.fileSize,
    fileFormat,
    sheetNames,
    selectedSheet,
    headers,
    rawRows,
    suggestedMapping,
    columnMapping: { ...suggestedMapping },
    rowOverrides: {},
    createdAt: Date.now()
  };

  stagedSessions.set(stageId, session);

  return {
    stageId,
    fileName: params.originalFilename,
    fileSize: params.fileSize,
    fileFormat,
    sheetNames,
    selectedSheet,
    headers,
    totalRows: rawRows.length,
    canonicalFields: CANONICAL_IMPORT_FIELDS,
    suggestedMapping,
    previewRows: rawRows.slice(0, 50)
  };
}

export async function validateStagedImport(params: {
  stageId: string;
  columnMapping?: Record<string, string>;
  rowOverrides?: Record<string, Record<string, string | number>>;
  persistAudit?: boolean;
}) {
  const session = stagedSessions.get(params.stageId);
  if (!session) throw new Error('Staged import session not found or expired. Please re-upload the file.');

  if (params.columnMapping) {
    session.columnMapping = { ...params.columnMapping };
  }
  if (params.rowOverrides) {
    for (const [rowKey, overrides] of Object.entries(params.rowOverrides)) {
      const rn = Number(rowKey);
      if (Number.isFinite(rn)) {
        session.rowOverrides[rn] = { ...(session.rowOverrides[rn] || {}), ...overrides };
      }
    }
  }

  // Load existing latest DB recordKeys for non-destructive duplicate detection
  const existingDbRows = await prisma.trafficCommercialRecord.findMany({
    where: { isLatest: true },
    select: {
      recordKey: true,
      recordDate: true,
      customer: { select: { code: true } },
      operator: { select: { code: true } },
      carrier: { select: { code: true } },
      route: { select: { code: true } },
      trafficDirection: true
    }
  });
  const existingKeys = new Set<string>();
  for (const r of existingDbRows) {
    if (r.recordKey) existingKeys.add(r.recordKey);
    const dStr = r.recordDate.toISOString().split('T')[0];
    existingKeys.add(`${dStr}|${r.customer.code}|${r.operator.code}|${r.carrier.code}|${r.route.code}|${r.trafficDirection}`);
  }

  const seenInFile = new Set<string>();
  const allIssues: StagedIssue[] = [];
  const previewRows: StagedPreviewRow[] = [];
  let missingValueCount = 0;
  let duplicateInFileCount = 0;
  let duplicateInDbCount = 0;
  let validRows = 0;
  let attentionRows = 0;
  let failedRows = 0;

  // Group share tracker: date|dest_country|direction -> sum out/inc
  const shareGroups = new Map<string, { out: number; inc: number; rows: number[] }>();

  const getField = (raw: Record<string, string | number | null>, rowNumber: number, key: string) => {
    const ov = session.rowOverrides[rowNumber];
    if (ov && key in ov) return ov[key];
    const sourceCol = session.columnMapping[key];
    return sourceCol ? raw[sourceCol] : null;
  };

  for (const item of session.rawRows) {
    const rn = item.rowNumber;
    const issues: StagedIssue[] = [];

    const rawDate = getField(item.values, rn, 'date');
    const dateInfo = parseDatePeriod(rawDate);
    if (!dateInfo.isValid || !dateInfo.isoDate) {
      missingValueCount += rawDate ? 0 : 1;
      issues.push({
        rowNumber: rn,
        column: 'date',
        value: rawDate,
        category: 'INVALID_PERIOD',
        severity: 'ERROR',
        message: rawDate ? `Invalid reporting period "${rawDate}". Expected YYYY-MM-DD or YYYY-MM.` : 'Missing reporting period / date.'
      });
    }

    const destCountry = String(getField(item.values, rn, 'dest_country') ?? '').trim();
    const operatorName = String(getField(item.values, rn, 'operator_name') ?? '').trim();
    const customerId = String(getField(item.values, rn, 'customer_id') ?? '').trim() || 'MOBILY-WS';
    const customerName = String(getField(item.values, rn, 'customer_name') ?? '').trim() || DEFAULT_SOURCE_OPERATOR;
    const operatorCode = String(getField(item.values, rn, 'operator_code') ?? '').trim() || slugCode(operatorName, 'UNKNOWN_OP');
    const carrierName = String(getField(item.values, rn, 'carrier_name') ?? '').trim() || operatorName;
    const carrierCode = String(getField(item.values, rn, 'carrier_code') ?? '').trim() || slugCode(carrierName, 'UNKNOWN_CARRIER');
    const sourceCountry = DEFAULT_SOURCE_COUNTRY; // Fixed per business decision
    const region = String(getField(item.values, rn, 'region') ?? '').trim() || 'International';
    const routeCode =
      String(getField(item.values, rn, 'route_code') ?? '').trim() ||
      `KSA-${slugCode(destCountry, 'DST')}-${operatorCode}`;
    const direction = String(getField(item.values, rn, 'direction') ?? 'BOTH').trim().toUpperCase() || 'BOTH';

    if (!destCountry) {
      missingValueCount++;
      issues.push({
        rowNumber: rn,
        column: 'dest_country',
        value: destCountry,
        category: 'INVALID_OPERATOR',
        severity: 'ERROR',
        message: 'Missing destination country.'
      });
    }
    if (!operatorName || operatorName.length < 2) {
      missingValueCount += operatorName ? 0 : 1;
      issues.push({
        rowNumber: rn,
        column: 'operator_name',
        value: operatorName,
        category: 'INVALID_OPERATOR',
        severity: 'ERROR',
        message: operatorName ? `Invalid destination operator name "${operatorName}".` : 'Missing destination operator name.'
      });
    }

    const currencyRaw = String(getField(item.values, rn, 'currency') ?? '').trim().toUpperCase();
    const currency = currencyRaw || getDefaultReportingCurrency();
    if (currencyRaw && !SUPPORTED_CURRENCIES_SET.has(currencyRaw)) {
      issues.push({
        rowNumber: rn,
        column: 'currency',
        value: currencyRaw,
        category: 'INVALID_CURRENCY',
        severity: 'ERROR',
        message: `Unsupported currency "${currencyRaw}". Supported: ${Array.from(SUPPORTED_CURRENCIES_SET).join(', ')}.`
      });
    } else if (!currencyRaw) {
      issues.push({
        rowNumber: rn,
        column: 'currency',
        value: '',
        category: 'INVALID_CURRENCY',
        severity: 'WARNING',
        message: `Currency omitted; defaulting to reporting currency ${getDefaultReportingCurrency()} pending confirmation.`
      });
    }

    // Strict numeric validation — NEVER invent missing business figures!
    const outMins = parseNullableNumber(getField(item.values, rn, 'outgoing_mins'));
    const incMins = parseNullableNumber(getField(item.values, rn, 'incoming_mins'));
    const outShare = parseNullableNumber(getField(item.values, rn, 'outgoing_share'));
    const incShare = parseNullableNumber(getField(item.values, rn, 'incoming_share'));
    const incRate = parseNullableNumber(getField(item.values, rn, 'inc_rev_rate'));
    const outCost = parseNullableNumber(getField(item.values, rn, 'out_cost_rate'));
    const outRev = parseNullableNumber(getField(item.values, rn, 'out_rev_rate'));
    const reportedRev = parseNullableNumber(getField(item.values, rn, 'reported_revenue'));
    const reportedCost = parseNullableNumber(getField(item.values, rn, 'reported_cost'));
    const interconnectRate = parseNullableNumber(getField(item.values, rn, 'interconnect_rate'));
    const cableCost = parseNullableNumber(getField(item.values, rn, 'cable_cost'));

    const checkTraffic = (p: ReturnType<typeof parseNullableNumber>, col: string, label: string) => {
      if (p.missing) {
        missingValueCount++;
        issues.push({ rowNumber: rn, column: col, value: null, category: 'MISSING_TRAFFIC', severity: 'ERROR', message: `Missing ${label} (no silent default substituted).` });
      } else if (p.invalid || p.num! < 0) {
        issues.push({ rowNumber: rn, column: col, value: p.num ?? 'NaN', category: 'IMPOSSIBLE_TRAFFIC', severity: 'ERROR', message: `Invalid or negative ${label}.` });
      } else if (p.num! > 500_000_000) {
        issues.push({ rowNumber: rn, column: col, value: p.num, category: 'IMPOSSIBLE_TRAFFIC', severity: 'WARNING', message: `Unusually large ${label} (${p.num!.toLocaleString('en-US')} mins); verify unit.` });
      }
    };
    checkTraffic(outMins, 'outgoing_mins', 'outgoing minutes');
    checkTraffic(incMins, 'incoming_mins', 'incoming minutes');

    const checkRate = (p: ReturnType<typeof parseNullableNumber>, col: string, label: string) => {
      if (p.missing) {
        missingValueCount++;
        issues.push({ rowNumber: rn, column: col, value: null, category: 'MISSING_RATE', severity: 'ERROR', message: `Missing ${label} (no silent default substituted).` });
      } else if (p.invalid || p.num! < 0) {
        issues.push({ rowNumber: rn, column: col, value: p.num ?? 'NaN', category: 'MISSING_RATE', severity: 'ERROR', message: `Invalid or negative ${label}.` });
      }
    };
    checkRate(incRate, 'inc_rev_rate', 'incoming revenue rate');
    checkRate(outCost, 'out_cost_rate', 'outgoing wholesale cost rate');
    checkRate(outRev, 'out_rev_rate', 'outgoing subscriber revenue rate');

    const checkShare = (p: ReturnType<typeof parseNullableNumber>, col: string, label: string) => {
      if (p.missing) {
        missingValueCount++;
        issues.push({ rowNumber: rn, column: col, value: null, category: 'SHARE_OUT_OF_RANGE', severity: 'ERROR', message: `Missing ${label} (no default percentage substituted).` });
      } else if (p.invalid || p.num! < 0 || normalizeSharePct(p.num!) > 100) {
        issues.push({ rowNumber: rn, column: col, value: p.num ?? 'NaN', category: 'SHARE_OUT_OF_RANGE', severity: 'ERROR', message: `${label} must be between 0% and 100%.` });
      }
    };
    checkShare(outShare, 'outgoing_share', 'outgoing share');
    checkShare(incShare, 'incoming_share', 'incoming share');

    const dateStr = dateInfo.isoDate || String(rawDate || '');
    const recordKey = `${dateStr}|${customerId}|${operatorCode}|${carrierCode}|${routeCode}|${direction}`;
    let isDuplicateInFile = false;
    let isDuplicateInDb = false;

    if (seenInFile.has(recordKey)) {
      isDuplicateInFile = true;
      duplicateInFileCount++;
      issues.push({
        rowNumber: rn,
        column: 'recordKey',
        value: recordKey,
        category: 'DUPLICATE_IN_FILE',
        severity: 'WARNING',
        message: `Duplicate record within uploaded file: ${recordKey}`
      });
    } else {
      seenInFile.add(recordKey);
    }

    if (existingKeys.has(recordKey)) {
      isDuplicateInDb = true;
      duplicateInDbCount++;
      issues.push({
        rowNumber: rn,
        column: 'recordKey',
        value: recordKey,
        category: 'DUPLICATE_IN_DB',
        severity: 'WARNING',
        message: `Matches existing historical record in database (${recordKey}). Select VERSION_HISTORY or SKIP_DUPLICATES strategy.`
      });
    }

    const mapped: Record<string, string | number | null> = {
      date: dateInfo.isoDate,
      customer_id: customerId,
      customer_name: customerName,
      operator_code: operatorCode,
      operator_name: operatorName,
      carrier_code: carrierCode,
      carrier_name: carrierName,
      source_country: sourceCountry,
      dest_country: destCountry,
      region,
      route_code: routeCode,
      direction,
      outgoing_mins: outMins.num,
      incoming_mins: incMins.num,
      outgoing_share: outShare.num !== null ? normalizeSharePct(outShare.num) : null,
      incoming_share: incShare.num !== null ? normalizeSharePct(incShare.num) : null,
      inc_rev_rate: incRate.num,
      out_cost_rate: outCost.num,
      out_rev_rate: outRev.num,
      reported_revenue: reportedRev.num,
      reported_cost: reportedCost.num,
      interconnect_rate: interconnectRate.num ?? 0,
      cable_cost: cableCost.num ?? 0,
      currency
    };

    if (dateInfo.isValid && destCountry && outShare.num !== null && incShare.num !== null) {
      const grpKey = `${dateInfo.isoDate}|${destCountry.toUpperCase()}|${direction}`;
      const g = shareGroups.get(grpKey) || { out: 0, inc: 0, rows: [] };
      g.out += normalizeSharePct(outShare.num);
      g.inc += normalizeSharePct(incShare.num);
      g.rows.push(rn);
      shareGroups.set(grpKey, g);
    }

    let calculated: StagedPreviewRow['calculated'] | undefined;
    const hasFatalPreCalc = issues.some(i => i.severity === 'ERROR');
    if (!hasFatalPreCalc) {
      const calc = calculateCommercialPerformance({
        outgoingMinutes: outMins.num!,
        incomingMinutes: incMins.num!,
        outgoingShare: normalizeSharePct(outShare.num!),
        incomingShare: normalizeSharePct(incShare.num!),
        incomingRevenueRate: incRate.num!,
        outgoingCostRate: outCost.num!,
        outgoingRevenueRate: outRev.num!,
        interconnectCostRate: interconnectRate.num ?? 0,
        cableCapacityCost: cableCost.num ?? 0,
        currency
      });
      calculated = {
        totalRevenue: calc.totalRevenue,
        wholesaleCost: calc.wholesaleCost,
        netProfit: calc.netProfit,
        profitMarginPct: calc.profitMarginPct
      };

      if (reportedRev.num !== null && Math.abs(reportedRev.num - calc.totalRevenue) > Math.max(1, calc.totalRevenue * 0.01)) {
        issues.push({
          rowNumber: rn,
          column: 'reported_revenue',
          value: reportedRev.num,
          category: 'REVENUE_COST_MISMATCH',
          severity: 'WARNING',
          message: `Reported revenue (${reportedRev.num}) differs from calculated revenue (${calc.totalRevenue}) by > 1%.`
        });
      }
      if (reportedCost.num !== null && Math.abs(reportedCost.num - calc.wholesaleCost) > Math.max(1, calc.wholesaleCost * 0.01)) {
        issues.push({
          rowNumber: rn,
          column: 'reported_cost',
          value: reportedCost.num,
          category: 'REVENUE_COST_MISMATCH',
          severity: 'WARNING',
          message: `Reported cost (${reportedCost.num}) differs from calculated wholesale cost (${calc.wholesaleCost}) by > 1%.`
        });
      }
    }

    previewRows.push({
      rowNumber: rn,
      raw: item.values,
      mapped,
      status: hasFatalPreCalc ? 'ERROR' : issues.length > 0 ? 'WARNING' : 'VALID',
      isDuplicateInFile,
      isDuplicateInDb,
      recordKey,
      issues,
      calculated
    });
  }

  // Allocation-group 100% sum check
  for (const [grpKey, g] of shareGroups.entries()) {
    if (Math.abs(g.out - 100) > 0.5) {
      const issue: StagedIssue = {
        rowNumber: g.rows[0],
        column: 'outgoing_share',
        value: Number(g.out.toFixed(2)),
        category: 'SHARE_GROUP_NOT_100',
        severity: 'WARNING',
        message: `Outgoing shares for allocation group [${grpKey}] total ${g.out.toFixed(2)}% (expected 100%).`
      };
      allIssues.push(issue);
      const targetRow = previewRows.find(r => r.rowNumber === g.rows[0]);
      if (targetRow) {
        targetRow.issues.push(issue);
        if (targetRow.status === 'VALID') targetRow.status = 'WARNING';
      }
    }
    if (Math.abs(g.inc - 100) > 0.5) {
      const issue: StagedIssue = {
        rowNumber: g.rows[0],
        column: 'incoming_share',
        value: Number(g.inc.toFixed(2)),
        category: 'SHARE_GROUP_NOT_100',
        severity: 'WARNING',
        message: `Incoming shares for allocation group [${grpKey}] total ${g.inc.toFixed(2)}% (expected 100%).`
      };
      allIssues.push(issue);
      const targetRow = previewRows.find(r => r.rowNumber === g.rows[0]);
      if (targetRow) {
        targetRow.issues.push(issue);
        if (targetRow.status === 'VALID') targetRow.status = 'WARNING';
      }
    }
  }

  // Tally row statuses and gather issues
  for (const r of previewRows) {
    if (r.status === 'ERROR') failedRows++;
    else if (r.status === 'WARNING') attentionRows++;
    else validRows++;
    for (const iss of r.issues) {
      if (iss.category !== 'SHARE_GROUP_NOT_100') allIssues.push(iss);
    }
  }

  const totalRows = previewRows.length;
  const completenessDenom = Math.max(1, totalRows * 9); // 9 mandatory business fields per row
  const completenessPct = Number(Math.max(0, Math.min(100, ((completenessDenom - missingValueCount) / completenessDenom) * 100)).toFixed(2));
  const checkedAt = new Date().toISOString();
  const canCommit = previewRows.some(r => r.status !== 'ERROR');

  session.lastValidation = {
    totalRows,
    validRows,
    attentionRows,
    failedRows,
    duplicateInFileCount,
    duplicateInDbCount,
    missingValueCount,
    completenessPct,
    checkedAt,
    issues: allIssues,
    rows: previewRows,
    canCommit
  };

  if (params.persistAudit) {
    await prisma.dataQualityAudit.create({
      data: {
        sourceName: session.originalFilename,
        checkedAt: new Date(checkedAt),
        totalRecords: totalRows,
        validRecords: validRows,
        attentionRecords: attentionRows,
        failedRecords: failedRows,
        duplicateCount: duplicateInFileCount + duplicateInDbCount,
        missingValueCount,
        completenessPct,
        issuesJson: JSON.stringify(allIssues.slice(0, 200))
      }
    });
  }

  return {
    stageId: session.stageId,
    fileName: session.originalFilename,
    fileFormat: session.fileFormat,
    columnMapping: session.columnMapping,
    ...session.lastValidation
  };
}

export async function commitStagedImport(params: {
  stageId: string;
  strategy: ImportStrategy;
  dataSourceLabel?: string;
  provenance?: 'ACTUAL' | 'MANUAL' | 'ESTIMATED' | 'IMPORTED';
}) {
  const session = stagedSessions.get(params.stageId);
  if (!session) throw new Error('Staged import session not found or expired.');
  if (!session.lastValidation) {
    await validateStagedImport({ stageId: params.stageId });
  }
  const validation = session.lastValidation!;
  const commitable = validation.rows.filter(r => r.status !== 'ERROR');
  if (commitable.length === 0) {
    throw new Error('No valid rows available to commit. Fix validation errors first.');
  }

  const ext = session.fileFormat === 'CSV' ? '.csv' : '.xlsx';
  const safeFilename = `import_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
  const storedFilePath = path.join(STORAGE_UPLOADS_DIR, safeFilename);
  if (fs.existsSync(session.tempFilePath)) {
    fs.copyFileSync(session.tempFilePath, storedFilePath);
  }

  const dataSource = params.dataSourceLabel || (session.fileFormat === 'CSV' ? 'CSV_IMPORT' : 'EXCEL_IMPORT');
  const provenance = params.provenance || 'ACTUAL';
  const startedAt = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const importJob = await tx.importJob.create({
      data: {
        originalFilename: session.originalFilename,
        storedFilePath: safeFilename,
        uploadedAt: new Date(),
        fileSize: session.fileSize,
        totalRows: validation.totalRows,
        validRows: 0,
        rejectedRows: validation.failedRows,
        warningCount: validation.attentionRows,
        status: 'COMMITTED',
        replaceExisting: false // Never destructively wipe history in Phase 6 staged pipeline
      }
    });

    const customerMap = new Map<string, string>();
    const operatorMap = new Map<string, string>();
    const carrierMap = new Map<string, string>();
    const countryMap = new Map<string, string>();
    const routeMap = new Map<string, string>();

    let processedCount = 0;
    let skippedCount = 0;

    for (const row of commitable) {
      const m = row.mapped;
      const dateStr = String(m.date);
      const recDate = new Date(`${dateStr}T00:00:00.000Z`);
      const custCode = String(m.customer_id);
      const custName = String(m.customer_name);
      const opCode = String(m.operator_code);
      const opName = String(m.operator_name);
      const carrCode = String(m.carrier_code);
      const carrName = String(m.carrier_name);
      const destCountry = String(m.dest_country);
      const region = String(m.region || 'International');
      const routeCode = String(m.route_code);
      const direction = String(m.direction || 'BOTH');
      const currency = String(m.currency || getDefaultReportingCurrency());

      // Handle duplicate strategy without ever deleting historical financial rows
      const existingLatest = await tx.trafficCommercialRecord.findFirst({
        where: { recordKey: row.recordKey, isLatest: true },
        orderBy: { version: 'desc' }
      });

      if (existingLatest && params.strategy === 'SKIP_DUPLICATES') {
        skippedCount++;
        continue;
      }

      if (!customerMap.has(custCode)) {
        const c = await tx.customer.upsert({ where: { code: custCode }, update: { name: custName }, create: { code: custCode, name: custName } });
        customerMap.set(custCode, c.id);
      }
      if (!operatorMap.has(opCode)) {
        const o = await tx.operator.upsert({ where: { code: opCode }, update: { name: opName }, create: { code: opCode, name: opName } });
        operatorMap.set(opCode, o.id);
      }
      if (!carrierMap.has(carrCode)) {
        const ca = await tx.carrier.upsert({ where: { code: carrCode }, update: { name: carrName }, create: { code: carrCode, name: carrName } });
        carrierMap.set(carrCode, ca.id);
      }
      if (!countryMap.has(destCountry)) {
        const co = await tx.country.upsert({ where: { code: destCountry }, update: { name: destCountry, region }, create: { code: destCountry, name: destCountry, region } });
        countryMap.set(destCountry, co.id);
      }
      if (!routeMap.has(routeCode)) {
        const rt = await tx.route.upsert({
          where: { code: routeCode },
          update: { name: routeCode, sourceCode: DEFAULT_SOURCE_COUNTRY, destCode: destCountry },
          create: { code: routeCode, name: routeCode, sourceCode: DEFAULT_SOURCE_COUNTRY, destCode: destCountry }
        });
        routeMap.set(routeCode, rt.id);
      }

      const calc = calculateCommercialPerformance({
        outgoingMinutes: Number(m.outgoing_mins),
        incomingMinutes: Number(m.incoming_mins),
        outgoingShare: Number(m.outgoing_share),
        incomingShare: Number(m.incoming_share),
        incomingRevenueRate: Number(m.inc_rev_rate),
        outgoingCostRate: Number(m.out_cost_rate),
        outgoingRevenueRate: Number(m.out_rev_rate),
        interconnectCostRate: Number(m.interconnect_rate || 0),
        cableCapacityCost: Number(m.cable_cost || 0),
        currency
      });

      const nextVersion = existingLatest && params.strategy === 'VERSION_HISTORY' ? existingLatest.version + 1 : 1;

      const createdRecord = await tx.trafficCommercialRecord.create({
        data: {
          recordDate: recDate,
          month: recDate.getUTCMonth() + 1,
          year: recDate.getUTCFullYear(),
          importId: importJob.id,
          customerId: customerMap.get(custCode)!,
          operatorId: operatorMap.get(opCode)!,
          carrierId: carrierMap.get(carrCode)!,
          countryId: countryMap.get(destCountry)!,
          routeId: routeMap.get(routeCode)!,
          trafficDirection: direction,
          outgoingMinutes: Number(m.outgoing_mins),
          incomingMinutes: Number(m.incoming_mins),
          outgoingShare: Number(m.outgoing_share),
          incomingShare: Number(m.incoming_share),
          calculatedOutgoingTraffic: calc.calculatedOutgoingTraffic,
          calculatedIncomingTraffic: calc.calculatedIncomingTraffic,
          incomingRevenueRate: Number(m.inc_rev_rate),
          outgoingRevenueRate: Number(m.out_rev_rate),
          outgoingCostRate: Number(m.out_cost_rate),
          interconnectCostRate: Number(m.interconnect_rate || 0),
          cableCapacityCost: Number(m.cable_cost || 0),
          incomingRevenue: calc.incomingRevenue,
          subscriberRevenue: calc.subscriberRevenue,
          totalRevenue: calc.totalRevenue,
          wholesaleCost: calc.wholesaleCost,
          totalVariableCost: calc.totalVariableCost,
          totalFixedCost: calc.totalFixedCost,
          totalCost: calc.totalCost,
          grossProfit: calc.grossProfit,
          netProfit: calc.netProfit,
          profitMarginPct: calc.profitMarginPct,
          currency,
          dataSource,
          provenance,
          recordKey: row.recordKey,
          version: nextVersion,
          isLatest: true
        }
      });

      // Preserve old historical record; link it as superseded by the new version
      if (existingLatest && params.strategy === 'VERSION_HISTORY') {
        await tx.trafficCommercialRecord.update({
          where: { id: existingLatest.id },
          data: { isLatest: false, supersededById: createdRecord.id }
        });
      }

      // Append immutable CommercialRateHistory entries when rates are new or changed
      const rateChecks: { direction: string; nextRate: number }[] = [
        { direction: 'INCOMING', nextRate: Number(m.inc_rev_rate) },
        { direction: 'OUTGOING', nextRate: Number(m.out_cost_rate) },
        { direction: 'OUTGOING_SUBSCRIBER', nextRate: Number(m.out_rev_rate) }
      ];
      for (const rc of rateChecks) {
        const lastRate = await tx.commercialRateHistory.findFirst({
          where: {
            destinationCountry: destCountry.toUpperCase(),
            destinationOperator: opName,
            direction: rc.direction
          },
          orderBy: { createdAt: 'desc' }
        });
        if (!lastRate || Math.abs(lastRate.ratePerMinute - rc.nextRate) > 0.0001) {
          const prev = lastRate?.ratePerMinute ?? null;
          const changePct = prev && prev > 0 ? Number((((rc.nextRate - prev) / prev) * 100).toFixed(2)) : null;
          await tx.commercialRateHistory.create({
            data: {
              sourceOperator: DEFAULT_SOURCE_OPERATOR,
              destinationCountry: destCountry.toUpperCase(),
              destinationOperator: opName,
              direction: rc.direction,
              ratePerMinute: rc.nextRate,
              previousRate: prev,
              changePct,
              currency,
              effectiveDate: recDate,
              dataSource,
              provenance,
              importJobId: importJob.id
            }
          });
        }
      }

      processedCount++;
    }

    const finalJob = await tx.importJob.update({
      where: { id: importJob.id },
      data: {
        validRows: processedCount,
        status: processedCount === 0 && skippedCount > 0 ? 'SKIPPED_DUPLICATES' : validation.failedRows > 0 ? 'PARTIAL' : 'COMMITTED'
      }
    });

    await tx.dataQualityAudit.create({
      data: {
        importJobId: importJob.id,
        sourceName: session.originalFilename,
        checkedAt: new Date(),
        totalRecords: validation.totalRows,
        validRecords: validation.validRows,
        attentionRecords: validation.attentionRows,
        failedRecords: validation.failedRows,
        duplicateCount: validation.duplicateInFileCount + validation.duplicateInDbCount,
        missingValueCount: validation.missingValueCount,
        completenessPct: validation.completenessPct,
        issuesJson: JSON.stringify(validation.issues.slice(0, 200))
      }
    });

    const syncLog = await tx.syncAttemptLog.create({
      data: {
        connectorId: 'excel-csv-upload',
        sourceName: `File Import: ${session.originalFilename}`,
        triggerType: 'FILE_IMPORT',
        status: validation.failedRows > 0 ? (processedCount > 0 ? 'PARTIAL' : 'FAILED') : 'SUCCESS',
        startedAt,
        completedAt: new Date(),
        recordsReceived: validation.totalRows,
        recordsProcessed: processedCount,
        recordsSkipped: skippedCount,
        recordsFailed: validation.failedRows,
        warningCount: validation.attentionRows,
        attemptNumber: 1,
        importJobId: importJob.id,
        detailsJson: JSON.stringify({ strategy: params.strategy, fileFormat: session.fileFormat, provenance })
      }
    });

    await tx.dataSourceConfig.upsert({
      where: { connectorId: 'excel-csv-upload' },
      update: {
        lastSyncAt: new Date(),
        lastSyncStatus: syncLog.status
      },
      create: {
        connectorId: 'excel-csv-upload',
        name: 'Excel & CSV Staged Import Pipeline',
        kind: 'traffic',
        transport: 'EXCEL_CSV',
        scheduleInterval: 'MANUAL',
        enabled: true,
        lastSyncAt: new Date(),
        lastSyncStatus: syncLog.status
      }
    });

    return { importJob: finalJob, syncLog, processedCount, skippedCount };
  });

  // Clean up temp upload and session
  if (fs.existsSync(session.tempFilePath)) {
    fs.unlink(session.tempFilePath, () => {});
  }
  stagedSessions.delete(params.stageId);

  return {
    success: true,
    strategy: params.strategy,
    dataSource,
    provenance,
    ...result
  };
}

export function getStagedValidationErrors(stageId: string): StagedIssue[] {
  const session = stagedSessions.get(stageId);
  return session?.lastValidation?.issues || [];
}
