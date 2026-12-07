import { cashCollectionsPath } from '@/lib/onsite-cash';

/**
 * Where a notification opens (2026-11-30). Two older server links pointed at pages that never
 * existed and opened Not Found, so they open the matching cash view instead:
 * - Cashier "Cash Collection Recorded" → /cash/<id> → To Receive;
 * - Admin "Cash Discrepancy" → /cash/discrepancies/<id> → Discrepancies to review.
 * Since 2026-12-07 every /cash link (the Cash Flow page was removed) opens Payments → Cash Collections,
 * keeping its filters. The server still sends /cash links, and old notifications keep them.
 * Only in-app paths are followed; anything else gives no link.
 */
export function notificationLinkTarget(link?: string | null): string | null {
  const value = String(link ?? '').trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  if (/^\/cash\/discrepancies(?:[/?#]|$)/i.test(value)) return cashCollectionsPath('discrepancy=unresolved');
  if (/^\/cash\/[^/?#]+\/?$/i.test(value)) return cashCollectionsPath('status=collected');
  const cashPage = /^\/cash\/?(\?[^#]*)?(?:#.*)?$/i.exec(value);
  if (cashPage) return cashCollectionsPath(cashPage[1] ?? '');
  return value;
}
