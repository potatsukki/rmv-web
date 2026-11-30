import { describe, expect, it } from 'vitest';

import { notificationLinkTarget } from './notification-links';

describe('notificationLinkTarget', () => {
  it('opens in-app links as they are', () => {
    for (const link of [
      '/payments?tab=cashier-queue',
      '/payments?tab=ocular-fees',
      '/appointments/64b000000000000000000001',
      '/projects/64b000000000000000000002/payments',
      '/cash',
      '/cash?status=collected',
    ]) {
      expect(notificationLinkTarget(link)).toBe(link);
    }
  });

  it('opens Cash Flow for the two old links that went to Not Found', () => {
    // Cashier "Cash Collection Recorded"
    expect(notificationLinkTarget('/cash/64b000000000000000000001')).toBe('/cash?status=collected');
    // Admin "Cash Discrepancy"
    expect(notificationLinkTarget('/cash/discrepancies/64b000000000000000000001')).toBe('/cash?discrepancy=unresolved');
  });

  it('follows no outside or malformed link', () => {
    for (const link of [undefined, null, '', '   ', 'payments', 'https://example.com', '//evil.example', 'javascript:alert(1)', '/\\evil.example']) {
      expect(notificationLinkTarget(link)).toBeNull();
    }
  });
});
