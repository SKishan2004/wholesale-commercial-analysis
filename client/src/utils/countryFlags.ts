/**
 * Country flag emoji lookup (Unicode regional indicators) + smart search helper.
 * Works cleanly across modern Windows/macOS/Linux browsers with zero image deps.
 */

const COUNTRY_ISO_MAP: Record<string, string> = {
  MALAYSIA: 'MY',
  AUSTRALIA: 'AU',
  SINGAPORE: 'SG',
  'UNITED KINGDOM': 'GB',
  UK: 'GB',
  'UNITED ARAB EMIRATES': 'AE',
  UAE: 'AE',
  'SAUDI ARABIA': 'SA',
  KSA: 'SA',
  EGYPT: 'EG',
  PAKISTAN: 'PK',
  INDIA: 'IN',
  KUWAIT: 'KW',
  QATAR: 'QA',
  BAHRAIN: 'BH',
  OMAN: 'OM',
  JORDAN: 'JO',
  TURKEY: 'TR',
  INDONESIA: 'ID',
  PHILIPPINES: 'PH',
  BANGLADESH: 'BD',
  NEPAL: 'NP',
  'NEW ZEALAND': 'NZ',
  'UNITED STATES': 'US',
  USA: 'US',
  CANADA: 'CA',
  GERMANY: 'DE',
  FRANCE: 'FR',
  ITALY: 'IT',
  SPAIN: 'ES',
  NETHERLANDS: 'NL',
  SWITZERLAND: 'CH',
  JAPAN: 'JP',
  CHINA: 'CN',
  'SOUTH KOREA': 'KR',
  THAILAND: 'TH',
  VIETNAM: 'VN',
  'SRI LANKA': 'LK',
  'SOUTH AFRICA': 'ZA',
  NIGERIA: 'NG',
  KENYA: 'KE',
  MOROCCO: 'MA',
  BRAZIL: 'BR',
  MEXICO: 'MX',
  IRELAND: 'IE',
  SWEDEN: 'SE',
  NORWAY: 'NO',
  DENMARK: 'DK',
  POLAND: 'PL',
  PORTUGAL: 'PT',
  GREECE: 'GR',
  LEBANON: 'LB',
  IRAQ: 'IQ',
  YEMEN: 'YE',
  SUDAN: 'SD',
  TUNISIA: 'TN',
  ALGERIA: 'DZ',
  MYANMAR: 'MM',
  BRUNEI: 'BN',
  FIJI: 'FJ',
  'HONG KONG': 'HK',
  TAIWAN: 'TW',
  RUSSIA: 'RU',
  AUSTRIA: 'AT',
  BELGIUM: 'BE'
};

export function getCountryIsoCode(countryName?: string | null): string {
  if (!countryName) return '';
  const upper = countryName.trim().toUpperCase();
  if (COUNTRY_ISO_MAP[upper]) return COUNTRY_ISO_MAP[upper];
  // Partial match fallback
  const found = Object.entries(COUNTRY_ISO_MAP).find(
    ([name]) => upper.includes(name) || name.includes(upper)
  );
  return found ? found[1] : '';
}

export function isoToFlagEmoji(iso: string): string {
  if (!iso || iso.length !== 2) return '🌐';
  const code = iso.toUpperCase();
  const a = code.codePointAt(0);
  const b = code.codePointAt(1);
  if (!a || !b) return '🌐';
  return String.fromCodePoint(0x1f1e6 + (a - 65), 0x1f1e6 + (b - 65));
}

export function getCountryFlag(countryName?: string | null): string {
  const iso = getCountryIsoCode(countryName);
  return iso ? isoToFlagEmoji(iso) : '🌐';
}

export function formatCountryWithFlag(countryName?: string | null): string {
  const name = (countryName || 'Unknown').trim();
  return `${getCountryFlag(name)} ${name}`;
}

export const FEATURED_DEMO_COUNTRIES = [
  'MALAYSIA',
  'AUSTRALIA',
  'SINGAPORE',
  'UNITED KINGDOM',
  'UNITED ARAB EMIRATES',
  'EGYPT',
  'PAKISTAN',
  'INDIA'
] as const;
