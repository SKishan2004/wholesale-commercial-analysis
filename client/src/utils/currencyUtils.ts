/**
 * Multi-currency formatting utilities.
 * Default reporting currency is SAR per business decision; legacy simulations
 * remain numerically unchanged until an approved FX rate feed is configured.
 */

export type SupportedCurrencyCode = 'SAR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'INR';

export const DEFAULT_REPORTING_CURRENCY: SupportedCurrencyCode = (() => {
  const configured = (import.meta.env.VITE_DEFAULT_CURRENCY || 'SAR').trim().toUpperCase();
  const valid: SupportedCurrencyCode[] = ['SAR', 'USD', 'EUR', 'GBP', 'AED', 'INR'];
  return valid.includes(configured as SupportedCurrencyCode)
    ? (configured as SupportedCurrencyCode)
    : 'SAR';
})();

export const SUPPORTED_CURRENCIES: { code: SupportedCurrencyCode; label: string; symbol: string }[] = [
  { code: 'SAR', label: 'Saudi Riyal (SAR)', symbol: 'SAR' },
  { code: 'USD', label: 'US Dollar (USD)', symbol: '$' },
  { code: 'EUR', label: 'Euro (EUR)', symbol: '€' },
  { code: 'GBP', label: 'British Pound (GBP)', symbol: '£' },
  { code: 'AED', label: 'UAE Dirham (AED)', symbol: 'AED' },
  { code: 'INR', label: 'Indian Rupee (INR)', symbol: '₹' }
];

export function formatCurrency(
  amount: number,
  currency: SupportedCurrencyCode = DEFAULT_REPORTING_CURRENCY,
  decimals = 2
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  if (currency === 'USD') return `$${formatted}`;
  if (currency === 'EUR') return `€${formatted}`;
  if (currency === 'GBP') return `£${formatted}`;
  if (currency === 'INR') return `₹${formatted}`;
  return `${currency} ${formatted}`;
}
