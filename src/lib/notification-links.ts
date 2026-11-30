/**
 * Where a notification opens (2026-11-30). Two older server links pointed at pages that never
 * existed and opened Not Found, so they open the matching Cash Flow view instead:
 * - Cashier "Cash Collection Recorded" → /cash/<id> → Cash Flow, To Receive;
 * - Admin "Cash Discrepancy" → /cash/discrepancies/<id> → Cash Flow, Discrepancies to review.
 * Only in-app paths are followed; anything else gives no link.
 */
export function notificationLinkTarget(link?: string | null): string | null {
  const value = String(link ?? '').trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  if (/^\/cash\/discrepancies(?:[/?#]|$)/i.test(value)) return '/cash?discrepancy=unresolved';
  if (/^\/cash\/[^/?#]+\/?$/i.test(value)) return '/cash?status=collected';
  return value;
}
