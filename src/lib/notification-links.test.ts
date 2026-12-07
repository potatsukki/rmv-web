import { describe, expect, it } from 'vitest';

import { notificationLinkTarget } from './notification-links';

describe('notificationLinkTarget', () => {
  it('opens in-app links as they are', () => {
    for (const link of [
      '/payments?tab=cashier-queue',
      '/payments?tab=ocular-fees',
      '/appointments/64b000000000000000000001',
      '/projects/64b000000000000000000002/payments',
      '/payments?tab=cash-collections&status=collected',
      '/cashbook',
    ]) {
      expect(notificationLinkTarget(link)).toBe(link);
    }
  });

  it('opens Payments → Cash Collections for the two old links that went to Not Found', () => {
    // Cashier "Cash Collection Recorded"
    expect(notificationLinkTarget('/cash/64b000000000000000000001')).toBe('/payments?tab=cash-collections&status=collected');
    // Admin "Cash Discrepancy"
    expect(notificationLinkTarget('/cash/discrepancies/64b000000000000000000001')).toBe('/payments?tab=cash-collections&discrepancy=unresolved');
  });

  it('opens Payments → Cash Collections for every Cash Flow link the server sends, keeping its filters', () => {
    // Cash Flow was removed (2026-12-07); the server and old notifications still link to /cash.
    expect(notificationLinkTarget('/cash')).toBe('/payments?tab=cash-collections');
    expect(notificationLinkTarget('/cash/')).toBe('/payments?tab=cash-collections');
    expect(notificationLinkTarget('/cash?status=collected')).toBe('/payments?tab=cash-collections&status=collected');
    expect(notificationLinkTarget('/cash?discrepancy=unresolved')).toBe('/payments?tab=cash-collections&discrepancy=unresolved');
  });

  it('follows no outside or malformed link', () => {
    for (const link of [undefined, null, '', '   ', 'payments', 'https://example.com', '//evil.example', 'javascript:alert(1)', '/\\evil.example']) {
      expect(notificationLinkTarget(link)).toBeNull();
    }
  });
});
