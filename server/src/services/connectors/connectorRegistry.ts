import {
  ConnectorStatusSnapshot,
  DataFeedKind,
  FeedSyncResult,
  NormalizedBillingFeedRecord,
  NormalizedRateFeedRecord,
  NormalizedTrafficFeedRecord,
  SyncScheduleInterval,
  TelecomDataConnector
} from './connectorInterface';

/**
 * Environment-driven REST adapter contracts for future approved Mobily systems.
 * Honest by design:
 *  - Reports NOT_CONFIGURED when endpoint env keys are unset.
 *  - Never fakes a successful live Mobily connection or invents records.
 *  - Never exposes credential values in API responses or logs.
 */
class ConfigurableRestFeedAdapter<TRecord> implements TelecomDataConnector<TRecord> {
  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly kind: DataFeedKind,
    private readonly endpointEnvKey: string,
    private readonly authEnvKeys: string[]
  ) {}

  public readonly transport = 'REST_API' as const;

  isConfigured(): boolean {
    return Boolean((process.env[this.endpointEnvKey] || '').trim());
  }

  hasAuthCredentials(): boolean {
    return this.authEnvKeys.some(k => Boolean((process.env[k] || '').trim()));
  }

  getStatus(): ConnectorStatusSnapshot {
    const configured = this.isConfigured();
    const hasAuth = this.hasAuthCredentials();
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      transport: this.transport,
      status: configured ? 'CONFIGURED_UNVERIFIED' : 'NOT_CONFIGURED',
      configured,
      lastSyncAt: null,
      provenance: 'ACTUAL',
      endpointEnvKey: this.endpointEnvKey,
      requiredEnvKeys: [this.endpointEnvKey, ...this.authEnvKeys],
      isLiveMobilyIntegration: false,
      message: configured
        ? `Endpoint key ${this.endpointEnvKey} is set${hasAuth ? ' with auth env key present' : ' (missing auth credential env key)'}. Awaiting approved Mobily API schema verification before live sync activation.`
        : `Not configured. Provision ${this.endpointEnvKey} and ${this.authEnvKeys.join(' / ')} in environment secrets to enable live ingestion.`
    };
  }

  async fetchRecords(): Promise<FeedSyncResult<TRecord>> {
    const fetchedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        connectorId: this.id,
        kind: this.kind,
        fetchedAt,
        status: 'SKIPPED_NOT_CONFIGURED',
        records: [],
        warnings: [`${this.name} is not configured (${this.endpointEnvKey} is unset). No records fetched.`]
      };
    }

    return {
      connectorId: this.id,
      kind: this.kind,
      fetchedAt,
      status: 'ERROR',
      records: [],
      warnings: [],
      errorMessage: `${this.name} endpoint key is present, but approved API authentication & payload contract verification with Mobily IT/BSS is required before live calls can be activated.`
    };
  }
}

export const trafficFeedAdapter = new ConfigurableRestFeedAdapter<NormalizedTrafficFeedRecord>(
  'mobily-traffic-api',
  'Mobily Traffic / CDR Feed',
  'traffic',
  'TRAFFIC_API_URL',
  ['TRAFFIC_API_KEY', 'TRAFFIC_API_TOKEN']
);

export const rateFeedAdapter = new ConfigurableRestFeedAdapter<NormalizedRateFeedRecord>(
  'mobily-rate-api',
  'Wholesale Operator Rate Feed',
  'rates',
  'RATE_API_URL',
  ['RATE_API_KEY', 'RATE_API_TOKEN']
);

export const billingFeedAdapter = new ConfigurableRestFeedAdapter<NormalizedBillingFeedRecord>(
  'mobily-billing-api',
  'Billing & Settlement Feed',
  'billing',
  'BILLING_API_URL',
  ['BILLING_API_KEY', 'BILLING_API_TOKEN']
);

export const revenueCostFeedAdapter = new ConfigurableRestFeedAdapter<NormalizedBillingFeedRecord>(
  'mobily-revenue-cost-api',
  'Revenue & Wholesale Cost Report Feed',
  'revenue_cost',
  'REVENUE_COST_API_URL',
  ['REVENUE_COST_API_KEY', 'REVENUE_COST_API_TOKEN']
);

export const ALL_REST_CONNECTORS: TelecomDataConnector<unknown>[] = [
  trafficFeedAdapter,
  rateFeedAdapter,
  billingFeedAdapter,
  revenueCostFeedAdapter
];

export interface ExternalApiSpec {
  connectorId: string;
  name: string;
  kind: DataFeedKind;
  expectedMethod: 'GET' | 'POST';
  suggestedPath: string;
  envKeys: string[];
  requiredFields: string[];
  refreshCadence: string;
  authProtocol: string;
  status: 'PENDING_ACCESS';
}

export const EXTERNAL_API_SPECS: ExternalApiSpec[] = [
  {
    connectorId: 'mobily-traffic-api',
    name: 'Mobily Traffic / CDR & Distribution Feed',
    kind: 'traffic',
    expectedMethod: 'GET',
    suggestedPath: '/v1/wholesale/traffic?from=YYYY-MM-DD&to=YYYY-MM-DD&source=Mobily',
    envKeys: ['TRAFFIC_API_URL', 'TRAFFIC_API_KEY / TRAFFIC_API_TOKEN'],
    requiredFields: ['recordDate', 'destinationCountry', 'destinationOperator', 'direction', 'incomingMinutes', 'outgoingMinutes', 'incomingShare', 'outgoingShare', 'routeCode'],
    refreshCadence: 'Hourly or Daily',
    authProtocol: 'OAuth 2.0 Client Credentials / mTLS / Bearer API Key',
    status: 'PENDING_ACCESS'
  },
  {
    connectorId: 'mobily-rate-api',
    name: 'Wholesale Operator Commercial Rate Feed',
    kind: 'rates',
    expectedMethod: 'GET',
    suggestedPath: '/v1/wholesale/rates/active?source=Mobily',
    envKeys: ['RATE_API_URL', 'RATE_API_KEY / RATE_API_TOKEN'],
    requiredFields: ['effectiveFrom', 'destinationCountry', 'destinationOperator', 'direction', 'ratePerMinute', 'currency'],
    refreshCadence: 'Daily or On-Change Webhook',
    authProtocol: 'OAuth 2.0 Client Credentials / Bearer API Key',
    status: 'PENDING_ACCESS'
  },
  {
    connectorId: 'mobily-billing-api',
    name: 'Billing & Settlement Reconciliation Feed',
    kind: 'billing',
    expectedMethod: 'GET',
    suggestedPath: '/v1/wholesale/billing/statements?period=YYYY-MM',
    envKeys: ['BILLING_API_URL', 'BILLING_API_KEY / BILLING_API_TOKEN'],
    requiredFields: ['billingPeriod', 'destinationCountry', 'destinationOperator', 'billedRevenue', 'billedCost', 'currency', 'settlementStatus'],
    refreshCadence: 'Daily / Weekly Settlement Close',
    authProtocol: 'mTLS + OAuth 2.0 / Approved Secrets Manager',
    status: 'PENDING_ACCESS'
  },
  {
    connectorId: 'mobily-revenue-cost-api',
    name: 'Revenue & Wholesale Cost Aggregation Feed',
    kind: 'revenue_cost',
    expectedMethod: 'GET',
    suggestedPath: '/v1/wholesale/financials/summary?period=YYYY-MM',
    envKeys: ['REVENUE_COST_API_URL', 'REVENUE_COST_API_KEY / REVENUE_COST_API_TOKEN'],
    requiredFields: ['reportingPeriod', 'destinationCountry', 'destinationOperator', 'incomingRevenue', 'outgoingRevenue', 'wholesaleCost', 'currency'],
    refreshCadence: 'Daily / Monthly Close',
    authProtocol: 'OAuth 2.0 Client Credentials',
    status: 'PENDING_ACCESS'
  }
];

export function computeNextScheduledAt(interval: SyncScheduleInterval, from = new Date()): Date | null {
  if (interval === 'MANUAL') return null;
  const next = new Date(from.getTime());
  if (interval === 'HOURLY') next.setHours(next.getHours() + 1);
  else if (interval === 'DAILY') next.setDate(next.getDate() + 1);
  else if (interval === 'WEEKLY') next.setDate(next.getDate() + 7);
  return next;
}

/**
 * Bounded retry helper for temporary adapter failures with exponential backoff.
 * Never retries configuration/missing-credential skips.
 */
export async function executeWithRetry<T>(
  operation: (attempt: number) => Promise<T>,
  maxRetries = 2,
  shouldRetry: (result: T) => boolean = () => false,
  baseDelayMs = 25
): Promise<{ result: T; attempts: number }> {
  const safeMax = Math.max(0, Math.min(5, maxRetries));
  let attempt = 1;
  while (true) {
    const result = await operation(attempt);
    if (!shouldRetry(result) || attempt > safeMax) {
      return { result, attempts: attempt };
    }
    const waitMs = baseDelayMs * Math.pow(2, attempt - 1);
    await new Promise(resolve => setTimeout(resolve, waitMs));
    attempt++;
  }
}

export function getAllConnectorStatuses(): ConnectorStatusSnapshot[] {
  return [
    ...ALL_REST_CONNECTORS.map(c => c.getStatus()),
    {
      id: 'excel-csv-upload',
      name: 'Excel & CSV Staged Import Pipeline',
      kind: 'traffic',
      transport: 'EXCEL_CSV',
      status: 'CONNECTED',
      configured: true,
      lastSyncAt: null,
      provenance: 'IMPORTED',
      isLiveMobilyIntegration: false,
      message: 'Active file-based ingestion (.xlsx, .xls, .csv) with column mapping, inline quality correction, duplicate detection, and non-destructive version history.'
    },
    {
      id: 'global-mno-reference',
      name: 'Global_Telecom_MNO_Verified.xlsx',
      kind: 'mno_reference',
      transport: 'STATIC_WORKBOOK',
      status: 'CONNECTED',
      configured: true,
      lastSyncAt: null,
      provenance: 'SAMPLE',
      isLiveMobilyIntegration: false,
      message: 'Static market-reference workbook (countries, operators, subscribers). Contains no live traffic minutes, wholesale rates, revenue, or wholesale costs.'
    },
    {
      id: 'demo-showcase-feed',
      name: 'Demo Showcase Connector (Sample Only)',
      kind: 'traffic',
      transport: 'DEMO_FEED',
      status: 'CONNECTED',
      configured: true,
      lastSyncAt: null,
      provenance: 'SAMPLE',
      isLiveMobilyIntegration: false,
      message: 'Demonstration-only synthetic adapter for management walkthroughs. Never writes into actual commercial records.'
    }
  ];
}
