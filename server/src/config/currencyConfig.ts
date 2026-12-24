/**
 * Configurable multi-currency reporting foundation.
 * Default reporting currency is SAR per business decision; FX conversion is only
 * applied when an explicit FX rate source is supplied (never fabricated).
 */

export type SupportedCurrencyCode = 'SAR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'INR';

export interface CurrencyMetadata {
  code: SupportedCurrencyCode;
  name: string;
  symbol: string;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: Record<SupportedCurrencyCode, CurrencyMetadata> = {
  SAR: { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', decimals: 2 },
  USD: { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2 },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2 },
  AED: { code: 'AED', name: 'UAE Dirham', symbol: 'AED', decimals: 2 },
  INR: { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2 }
};

export const DEFAULT_SOURCE_OPERATOR = 'Mobily';
export const DEFAULT_SOURCE_COUNTRY = 'Saudi Arabia';

export function getDefaultReportingCurrency(): SupportedCurrencyCode {
  const configured = (process.env.REPORTING_CURRENCY || 'SAR').trim().toUpperCase();
  if (configured in SUPPORTED_CURRENCIES) {
    return configured as SupportedCurrencyCode;
  }
  return 'SAR';
}

export function getCurrencySummary() {
  const defaultCurrency = getDefaultReportingCurrency();
  return {
    defaultCurrency,
    defaultMetadata: SUPPORTED_CURRENCIES[defaultCurrency],
    supportedCurrencies: Object.values(SUPPORTED_CURRENCIES),
    fxFeedConfigured: Boolean(process.env.FX_RATE_API_URL),
    note: process.env.FX_RATE_API_URL
      ? 'FX rate feed URL configured (adapter execution pending integration).'
      : 'No live FX feed configured. Multi-currency conversion requires explicit fxRateToReport values.'
  };
}
