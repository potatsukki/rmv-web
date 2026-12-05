import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { GOLD_BUTTON_CLASS } from './button-styles';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

// QA 2026-12-05 ("Gawing kulay yellow"): gold = the sidebar's active gold (#f5b400 / #ffd36b).
describe('gold buttons, tabs and the dashboard date', () => {
  it('drops the default button gradient so the gold shows, also on hover', () => {
    const merged = cn(buttonVariants({ variant: 'prominent' }), GOLD_BUTTON_CLASS);
    expect(merged).toContain('bg-[#f5b400]');
    expect(merged).toContain('text-[#171b21]');
    expect(merged).toContain('dark:border-[#f5b400]');
    expect(merged).not.toContain('dark:border-white/45');
    expect(merged).not.toMatch(/(^| )bg-\[linear-gradient/);
    expect(merged).not.toMatch(/(^| )hover:bg-\[linear-gradient/);
  });

  it('is used by Book Appointment (Customer) and Add Holiday (Slot Management)', () => {
    expect(source('../pages/appointments/AppointmentsPage.tsx')).toContain('const customerCtaClassName = GOLD_BUTTON_CLASS;');
    expect(source('../pages/admin/SlotManagementPage.tsx')).toContain("className={cn('rounded-lg', GOLD_BUTTON_CLASS)}");
  });

  it('makes the active Payments tab gold and the dashboard date bright white', () => {
    expect(source('../pages/payments/PaymentsPage.tsx')).toContain("'border-[#f5b400]/60 bg-[#f5b400]/10 font-semibold text-[#ffd36b] shadow-sm'");
    expect(source('../pages/DashboardPage.tsx')).toContain('metal-pill rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-50');
  });
});
