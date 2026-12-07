import { describe, expect, it } from 'vitest';
import { Role } from '@/lib/constants';
import { getSidebarNavGroups, getVisibleNavigationPaths, mobileBottomTabItems, mobileMenuItems } from './navigation';

const titles = (roles: Role[]) => getSidebarNavGroups(roles).map((group) => group.title);

describe('getSidebarNavGroups', () => {
  it('puts Financials right after Overview for a cashier', () => {
    expect(titles([Role.CASHIER])).toEqual(['Overview', 'Financials', 'Project Management', 'Administration']);
  });

  it('puts Administration right after Overview for an admin', () => {
    expect(titles([Role.ADMIN])).toEqual(['Overview', 'Administration', 'Project Management', 'Financials']);
  });

  it('keeps the default order for other roles', () => {
    expect(titles([Role.CUSTOMER])).toEqual(['Overview', 'Project Management', 'Financials', 'Administration']);
  });

  it('lists Transaction History for cashiers and admins only', () => {
    const financialItems = (role: Role) => getSidebarNavGroups([role])
      .find((group) => group.title === 'Financials')!.items
      .filter((item) => item.roles.includes(role))
      .map((item) => item.path);
    expect(financialItems(Role.CASHIER)).toContain('/transactions');
    expect(financialItems(Role.ADMIN)).toContain('/transactions');
    expect(financialItems(Role.CUSTOMER)).not.toContain('/transactions');
    expect(financialItems(Role.SALES_STAFF)).not.toContain('/transactions');
  });

  it('has no Revenue Report item: it is a tab of Reports now (2026-12-04)', () => {
    const administration = (role: Role) => getSidebarNavGroups([role])
      .find((group) => group.title === 'Administration')!.items
      .filter((item) => item.roles.includes(role))
      .map((item) => item.label);
    expect(administration(Role.CASHIER)).toEqual(['Reports']);
    expect(administration(Role.ADMIN).slice(0, 2)).toEqual(['Reports', 'Manage Accounts']);
    for (const role of Object.values(Role)) {
      expect(administration(role)).not.toContain('Revenue Report');
      expect(getVisibleNavigationPaths([role])).not.toContain('/reports/revenue');
    }
    expect(mobileMenuItems.find((item) => item.path === '/reports/revenue')).toBeUndefined();
    expect(mobileMenuItems.find((item) => item.path === '/reports')?.roles).toEqual([Role.ADMIN, Role.CASHIER]);
  });

  it('has no Cash Flow: its collections are Payments → Cash Collections (2026-12-07)', () => {
    const financialItems = (role: Role) => getSidebarNavGroups([role])
      .find((group) => group.title === 'Financials')!.items
      .filter((item) => item.roles.includes(role))
      .map((item) => item.label);
    expect(financialItems(Role.CASHIER)).toEqual(['Payments', 'Transaction History']);
    expect(financialItems(Role.ADMIN)).toEqual(['Payments', 'Transaction History']);
    expect(financialItems(Role.SALES_STAFF)).toEqual(['Payments']);
    for (const role of Object.values(Role)) {
      expect(getVisibleNavigationPaths([role])).not.toContain('/cash');
    }
    expect(mobileBottomTabItems.find((item) => item.path === '/cash')).toBeUndefined();
    expect(mobileMenuItems.find((item) => item.path.startsWith('/cash'))).toBeUndefined();
    const mobileCash = mobileMenuItems.find((item) => item.label === 'Cash Collections');
    expect(mobileCash?.path).toBe('/payments?tab=cash-collections');
    expect(mobileCash?.roles).toEqual([Role.SALES_STAFF, Role.CASHIER, Role.ADMIN]);
  });
});
