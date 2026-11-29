import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppointmentStatus } from '@/lib/constants';
import { todayScheduleItems } from '@/lib/today-schedule';
import type { Appointment } from '@/lib/types';

const { schedule, auth } = vi.hoisted(() => ({
  schedule: {
    raw: [] as Appointment[],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    scopes: [] as (string | undefined)[],
  },
  auth: { user: { _id: 'sales-1', roles: ['sales_staff'] as string[] } },
}));

vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => auth }));
// The real filter, so the page shows exactly what the dashboard card counts.
vi.mock('@/hooks/useAppointments', () => ({
  useTodaySchedule: (_enabled?: boolean, scope?: string) => (schedule.scopes.push(scope), {
    today: '2026-11-28',
    items: todayScheduleItems(schedule.raw),
    data: { items: schedule.raw },
    isLoading: schedule.isLoading,
    isError: schedule.isError,
    refetch: schedule.refetch,
  }),
}));

import { TodaySchedulePage } from './TodaySchedulePage';

function render() {
  return renderToStaticMarkup(<MemoryRouter initialEntries={['/appointments/today']}><TodaySchedulePage /></MemoryRouter>);
}

const base = { customerId: 'c', date: '2026-11-28', salesStaffId: 'sales-1' };

beforeEach(() => {
  auth.user.roles = ['sales_staff'];
  schedule.scopes.length = 0;
  schedule.isLoading = false;
  schedule.isError = false;
  schedule.raw = [
    { ...base, _id: 'ocular-1', appointmentNumber: 'APT-20261128-0005', customerName: 'Michael Dela Rosa', type: 'ocular', slotCode: '10:00', status: AppointmentStatus.CONFIRMED, formattedAddress: 'Tetuan Street, Santa Cruz, Manila' },
    { ...base, _id: 'office-1', appointmentNumber: 'APT-20261128-0003', customerName: 'R-jay Salazar', type: 'office', slotCode: '09:00', status: AppointmentStatus.CONFIRMED },
    { ...base, _id: 'requested-1', appointmentNumber: 'APT-20261128-0009', customerName: 'Waiting Customer', type: 'office', slotCode: '11:00', status: AppointmentStatus.REQUESTED, salesStaffId: undefined },
    { ...base, _id: 'done-1', appointmentNumber: 'APT-20261128-0001', customerName: 'Done Customer', type: 'office', slotCode: '13:00', status: AppointmentStatus.COMPLETED },
  ] as Appointment[];
});

describe('TodaySchedulePage', () => {
  it('has Time, Type, Customer, Reference columns without a Status column', () => {
    const html = render();
    const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
    expect(headers).toEqual(['Time', 'Type', 'Customer', 'Reference']);
    expect(html).toContain("Today&#x27;s Schedule");
    expect(html).toContain('Nov 28, 2026');
  });

  it('lists the Appointed consultation and ocular visit, earliest first, with the ocular address under the customer', () => {
    const html = render();
    const jay = html.indexOf('R-jay Salazar');
    const michael = html.indexOf('Michael Dela Rosa');
    expect(jay).toBeGreaterThan(-1);
    expect(michael).toBeGreaterThan(jay);
    expect(html).toContain('>9:00 AM<');
    expect(html).toContain('>10:00 AM<');
    expect(html).toContain('>Appointment<');
    expect(html).toContain('>Ocular<');
    expect(html).not.toContain('>Consultation<');
    expect(html).toContain('Tetuan Street, Santa Cruz, Manila');
    expect(html).toContain('href="/appointments/office-1"');
    expect(html).toContain('href="/appointments/ocular-1"');
    expect(html).toContain('APT-20261128-0003');
    expect(html).not.toContain('>Appointed</span>');
    expect(html).toContain('2 visits today');
  });

  it('leaves out Requested (not yet assigned by the agent) and finished visits', () => {
    const html = render();
    expect(html).not.toContain('Waiting Customer');
    expect(html).not.toContain('Done Customer');
    expect(html).not.toContain('>Requested</span>');
    expect(html).not.toContain('>Completed</span>');
  });

  it('shows an empty state when nothing is appointed today', () => {
    schedule.raw = schedule.raw.filter((item) => item.status !== AppointmentStatus.CONFIRMED);
    const html = render();
    expect(html).toContain('No appointed visits today');
    expect(html).toContain('href="/appointments"');
    expect(html).not.toContain('<table');
  });

  it("Sales Staff: asks for their own visits and has no Sales Staff column", () => {
    const html = render();
    expect(schedule.scopes).toContain('mine');
    expect(html).not.toContain('>Sales Staff<');
    expect(html).toContain('assigned to you');
  });
});

// User request 2026-11-29: Admin sees every sales staff's Appointed visits today, with who is assigned.
describe('TodaySchedulePage (Admin)', () => {
  beforeEach(() => {
    auth.user.roles = ['admin'];
    schedule.raw = [
      { ...base, _id: 'k-9', appointmentNumber: 'APT-1', customerName: 'Juana Quinto', type: 'office', slotCode: '09:00', status: AppointmentStatus.CONFIRMED, salesStaffName: 'Kendl Johnson' },
      { ...base, _id: 'd-10', appointmentNumber: 'APT-2', customerName: 'Leon Kennedy', type: 'ocular', slotCode: '10:00', status: AppointmentStatus.IN_PROGRESS, salesStaffName: 'Darwin Cruz' },
      { ...base, _id: 'x-11', appointmentNumber: 'APT-3', customerName: 'No Staff Yet', type: 'ocular', slotCode: '11:00', status: AppointmentStatus.CONFIRMED, salesStaffId: undefined },
      { ...base, _id: 'req', appointmentNumber: 'APT-4', customerName: 'Waiting Customer', type: 'office', slotCode: '08:00', status: AppointmentStatus.REQUESTED, salesStaffId: undefined },
      { ...base, _id: 'done', appointmentNumber: 'APT-5', customerName: 'Done Customer', type: 'office', slotCode: '13:00', status: AppointmentStatus.COMPLETED, salesStaffName: 'Kendl Johnson' },
    ] as Appointment[];
  });

  it('asks for every sales staff and adds a Sales Staff column, with no Status column', () => {
    const html = render();
    expect(schedule.scopes).toContain('all');
    const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
    expect(headers).toEqual(['Time', 'Type', 'Customer', 'Reference', 'Sales Staff']);
    expect(html).toContain('all sales staff');
  });

  it('shows who each visit is assigned to, earliest first', () => {
    const html = render();
    const juana = html.indexOf('Juana Quinto');
    const leon = html.indexOf('Leon Kennedy');
    expect(juana).toBeGreaterThan(-1);
    expect(leon).toBeGreaterThan(juana);
    expect(html).toContain('Kendl Johnson');
    expect(html).toContain('Darwin Cruz');
    expect(html).toContain('Not assigned');
    expect(html).toContain('3 visits today');
  });

  it('leaves out Requested and finished visits (no status needed)', () => {
    const html = render();
    expect(html).not.toContain('Waiting Customer');
    expect(html).not.toContain('Done Customer');
    expect(html).not.toMatch(/>(Appointed|Requested|Completed)<\/span>/);
  });
});
