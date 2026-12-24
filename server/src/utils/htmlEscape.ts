/**
 * Minimal HTML escaping utility to prevent XSS / HTML injection when generating
 * printable server-side HTML/PDF reports from user-entered scenario/carrier names.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
