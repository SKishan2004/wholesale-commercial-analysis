/**
 * Pluggable integration adapter contracts for future approved telecom feeds
 * (Traffic/CDR/DWH, Commercial Rate Sheets, and Billing/Settlement feeds).
 *
 * Implementations MUST preserve explicit data provenance and MUST NEVER invent
 * synthetic/random records when a feed is unreachable or unconfigured.
 */

export type DataFeedKind = 'traffic' | 'rates' | 'billing' | 'revenue_cost' | 'mno_reference';

export type DataProvenance = 'ACTUAL' | 'MANUAL' | 'ESTIMATED' | 'SIMULATED' | 'SAMPLE' | 'IMPORTED';

export type ConnectorConnectionStatus =
  | 'NOT_CONFIGURED'
  | 'CONFIGURED_UNVERIFIED'
  | 'CONNECTED'
  | 'DEGRADED'
  | 'ERROR';

export type SyncScheduleInterval = 'MANUAL' | 'HOURLY' | 'DAILY' | 'WEEKLY';

export interface ConnectorStatusSnapshot {
  id: string;
  name: string;
  kind: DataFeedKind;
  transport: 'REST_API' | 'SFTP' | 'EXCEL_CSV' | 'STATIC_WORKBOOK' | 'DEMO_FEED';
  status: ConnectorConnectionStatus;
  configured: boolean;
  lastSyncAt: string | null;
  provenance: DataProvenance;
  endpointEnvKey?: string;
  requiredEnvKeys?: string[];
  message: string;
  isLiveMobilyIntegration: boolean;
}

export interface NormalizedTrafficFeedRecord {
  recordDate: string;
  sourceOperator: string;
  sourceCountry: string;
  destinationCountry: string;
  destinationOperator: string;
  carrierCode?: string;
  routeCode?: string;
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingShare: number;
  incomingShare: number;
  currency: string;
  provenance: DataProvenance;
  sourceSystem: string;
}

export interface NormalizedRateFeedRecord {
  effectiveFrom: string;
  effectiveTo?: string | null;
  sourceOperator: string;
  destinationCountry: string;
  destinationOperator: string;
  direction: 'INCOMING' | 'OUTGOING';
  ratePerMinute: number;
  currency: string;
  provenance: DataProvenance;
  sourceSystem: string;
}

export interface NormalizedBillingFeedRecord {
  billingPeriod: string;
  sourceOperator: string;
  destinationCountry: string;
  destinationOperator: string;
  billedRevenue: number;
  billedCost: number;
  currency: string;
  settlementStatus?: string;
  provenance: DataProvenance;
  sourceSystem: string;
}

export interface FeedSyncResult<TRecord> {
  connectorId: string;
  kind: DataFeedKind;
  fetchedAt: string;
  status: 'SUCCESS' | 'SKIPPED_NOT_CONFIGURED' | 'ERROR';
  records: TRecord[];
  warnings: string[];
  errorMessage?: string;
}

export interface TelecomDataConnector<TRecord> {
  readonly id: string;
  readonly name: string;
  readonly kind: DataFeedKind;
  readonly transport: 'REST_API' | 'SFTP' | 'EXCEL_CSV' | 'STATIC_WORKBOOK' | 'DEMO_FEED';
  isConfigured(): boolean;
  getStatus(): ConnectorStatusSnapshot;
  fetchRecords(params?: { since?: string; until?: string; reportingPeriod?: string }): Promise<FeedSyncResult<TRecord>>;
}
