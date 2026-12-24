/**
 * Deterministic multi-country commercial dataset for executive presentation.
 * Enriched using real operator names from Global_Telecom_MNO_Verified.xlsx and
 * GSMA IR.21 reference packages (TADIG codes), with primary focus on
 * MALAYSIA and AUSTRALIA corridors.
 *
 * NOTE: Sample commercial traffic/rate figures (not live Mobily CDR/billing feeds).
 */

export interface DemoCorridorPeriodRecord {
  period: string; // YYYY-MM
  country: string;
  operator: string;
  incomingMinutes: number;
  outgoingMinutes: number;
  incomingRevenueRate: number; // SAR / min
  outgoingRevenueRate: number; // SAR / min
  outgoingCostRate: number;    // SAR / min
}

const DEMO_PERIODS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

interface DemoCorridorSpec {
  country: string;
  operator: string;
  baseInc: number;
  baseOut: number;
  incRevRate: number;
  outRevRate: number;
  outCostRate: number;
  seasonalFactor: number[];
}

const DEMO_CORRIDORS: DemoCorridorSpec[] = [
  // PRIMARY FOCUS 1 — MALAYSIA (Real operators from Global_Telecom_MNO_Verified.xlsx)
  {
    country: 'MALAYSIA',
    operator: 'CelcomDigi (merged)',
    baseInc: 780000,
    baseOut: 610000,
    incRevRate: 0.49,
    outRevRate: 1.02,
    outCostRate: 0.56,
    seasonalFactor: [0.92, 0.96, 1.01, 1.06, 1.11, 1.16]
  },
  {
    country: 'MALAYSIA',
    operator: 'Maxis',
    baseInc: 620000,
    baseOut: 490000,
    incRevRate: 0.53,
    outRevRate: 1.08,
    outCostRate: 0.58,
    seasonalFactor: [0.91, 0.95, 1.02, 1.07, 1.12, 1.17]
  },
  {
    country: 'MALAYSIA',
    operator: 'U Mobile',
    baseInc: 390000,
    baseOut: 340000,
    incRevRate: 0.44,
    outRevRate: 0.96,
    outCostRate: 0.69,
    seasonalFactor: [0.93, 0.97, 1.01, 1.05, 1.09, 1.14]
  },

  // PRIMARY FOCUS 2 — AUSTRALIA (Real operators from MNO workbook + IR.21 AUSTA/AUSOP/AUSVF)
  {
    country: 'AUSTRALIA',
    operator: 'Telstra',
    baseInc: 690000,
    baseOut: 520000,
    incRevRate: 0.56,
    outRevRate: 1.14,
    outCostRate: 0.59,
    seasonalFactor: [0.92, 0.96, 1.0, 1.05, 1.1, 1.15]
  },
  {
    country: 'AUSTRALIA',
    operator: 'Optus (Singtel)',
    baseInc: 510000,
    baseOut: 390000,
    incRevRate: 0.51,
    outRevRate: 1.09,
    outCostRate: 0.64,
    seasonalFactor: [0.94, 0.97, 1.01, 1.04, 1.08, 1.12]
  },
  {
    country: 'AUSTRALIA',
    operator: 'TPG Telecom (Vodafone AU)',
    baseInc: 320000,
    baseOut: 270000,
    incRevRate: 0.46,
    outRevRate: 1.01,
    outCostRate: 0.74,
    seasonalFactor: [0.93, 0.96, 1.0, 1.03, 1.06, 1.1]
  },

  // SINGAPORE (IR.21 SGPST / SGPSH / SGPM1)
  {
    country: 'SINGAPORE',
    operator: 'Singtel',
    baseInc: 430000,
    baseOut: 360000,
    incRevRate: 0.55,
    outRevRate: 1.12,
    outCostRate: 0.62,
    seasonalFactor: [0.94, 0.97, 1.01, 1.05, 1.08, 1.12]
  },
  {
    country: 'SINGAPORE',
    operator: 'StarHub',
    baseInc: 290000,
    baseOut: 240000,
    incRevRate: 0.5,
    outRevRate: 1.06,
    outCostRate: 0.67,
    seasonalFactor: [0.93, 0.96, 0.99, 1.03, 1.06, 1.09]
  },
  {
    country: 'SINGAPORE',
    operator: 'M1 (Keppel)',
    baseInc: 210000,
    baseOut: 185000,
    incRevRate: 0.47,
    outRevRate: 1.02,
    outCostRate: 0.71,
    seasonalFactor: [0.95, 0.97, 1.0, 1.02, 1.05, 1.08]
  },

  // UNITED KINGDOM (IR.21 GBRME / GBRVF / GBRCN)
  {
    country: 'UNITED KINGDOM',
    operator: 'EE (BT Group)',
    baseInc: 295000,
    baseOut: 245000,
    incRevRate: 0.58,
    outRevRate: 1.18,
    outCostRate: 0.65,
    seasonalFactor: [0.94, 0.99, 1.02, 1.04, 1.07, 1.11]
  },
  {
    country: 'UNITED KINGDOM',
    operator: 'Vodafone UK',
    baseInc: 230000,
    baseOut: 205000,
    incRevRate: 0.46,
    outRevRate: 1.12,
    outCostRate: 0.76,
    seasonalFactor: [0.92, 0.96, 0.98, 1.02, 1.05, 1.07]
  },
  {
    country: 'UNITED KINGDOM',
    operator: 'Virgin Media O2',
    baseInc: 195000,
    baseOut: 170000,
    incRevRate: 0.48,
    outRevRate: 1.11,
    outCostRate: 0.73,
    seasonalFactor: [0.93, 0.97, 1.0, 1.03, 1.06, 1.09]
  },

  // UNITED ARAB EMIRATES
  {
    country: 'UNITED ARAB EMIRATES',
    operator: 'e& (Etisalat)',
    baseInc: 460000,
    baseOut: 410000,
    incRevRate: 0.52,
    outRevRate: 1.08,
    outCostRate: 0.64,
    seasonalFactor: [0.95, 0.98, 1.02, 1.05, 1.09, 1.13]
  },
  {
    country: 'UNITED ARAB EMIRATES',
    operator: 'du (EITC)',
    baseInc: 280000,
    baseOut: 245000,
    incRevRate: 0.49,
    outRevRate: 1.04,
    outCostRate: 0.71,
    seasonalFactor: [0.93, 0.97, 1.0, 1.02, 1.04, 1.08]
  },

  // EGYPT
  {
    country: 'EGYPT',
    operator: 'Vodafone Egypt',
    baseInc: 390000,
    baseOut: 280000,
    incRevRate: 0.42,
    outRevRate: 0.92,
    outCostRate: 0.56,
    seasonalFactor: [0.92, 0.96, 1.0, 1.04, 1.08, 1.11]
  },
  {
    country: 'EGYPT',
    operator: 'Orange Egypt',
    baseInc: 255000,
    baseOut: 195000,
    incRevRate: 0.39,
    outRevRate: 0.89,
    outCostRate: 0.61,
    seasonalFactor: [0.94, 0.95, 0.99, 1.03, 1.06, 1.09]
  },

  // PAKISTAN (includes Jazz as deliberate loss-making alert corridor)
  {
    country: 'PAKISTAN',
    operator: 'Jazz',
    baseInc: 340000,
    baseOut: 380000,
    incRevRate: 0.31,
    outRevRate: 0.74,
    outCostRate: 1.12,
    seasonalFactor: [0.96, 1.0, 1.04, 1.02, 1.05, 1.08]
  },
  {
    country: 'PAKISTAN',
    operator: 'Telenor Pakistan',
    baseInc: 210000,
    baseOut: 225000,
    incRevRate: 0.34,
    outRevRate: 0.79,
    outCostRate: 0.68,
    seasonalFactor: [0.93, 0.96, 1.0, 1.03, 1.06, 1.09]
  },

  // INDIA
  {
    country: 'INDIA',
    operator: 'Bharti Airtel',
    baseInc: 360000,
    baseOut: 295000,
    incRevRate: 0.35,
    outRevRate: 0.86,
    outCostRate: 0.54,
    seasonalFactor: [0.9, 0.94, 1.0, 1.05, 1.1, 1.14]
  },
  {
    country: 'INDIA',
    operator: 'Reliance Jio',
    baseInc: 295000,
    baseOut: 260000,
    incRevRate: 0.29,
    outRevRate: 0.81,
    outCostRate: 0.76,
    seasonalFactor: [0.95, 0.98, 1.01, 1.03, 1.05, 1.08]
  }
];

export function getDemoShowcaseRecords(): DemoCorridorPeriodRecord[] {
  const rows: DemoCorridorPeriodRecord[] = [];
  for (const corridor of DEMO_CORRIDORS) {
    DEMO_PERIODS.forEach((period, idx) => {
      const f = corridor.seasonalFactor[idx];
      rows.push({
        period,
        country: corridor.country,
        operator: corridor.operator,
        incomingMinutes: Math.round(corridor.baseInc * f),
        outgoingMinutes: Math.round(corridor.baseOut * f),
        incomingRevenueRate: corridor.incRevRate,
        outgoingRevenueRate: corridor.outRevRate,
        outgoingCostRate: corridor.outCostRate
      });
    });
  }
  return rows;
}
