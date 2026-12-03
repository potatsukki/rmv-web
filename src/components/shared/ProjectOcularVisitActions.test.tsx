import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/button';
import { AppointmentStatus, Environment } from '@/lib/constants';
import type { Appointment, VisitReport } from '@/lib/types';

const mock = vi.hoisted(() => ({
  reports: { data: undefined as VisitReport[] | undefined, isFetching: false, isError: false },
  submit: vi.fn(), move: vi.fn(),
}));
vi.mock('react-router', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-router')>(),
  useLocation: () => ({ pathname: '/projects/p1', search: '' }),
}));
vi.mock('@/hooks/useAppointments', () => ({ useUpdateVisitStatus: () => ({ mutateAsync: mock.move, isPending: false }) }));
vi.mock('@/hooks/useVisitReports', () => ({
  useVisitReportsByAppointment: () => mock.reports,
  useSubmitVisitReport: () => ({ mutateAsync: mock.submit, isPending: false }),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

import { ProjectOcularVisitActions } from './ProjectOcularVisitActions';
import { readyOcularReports } from '@/lib/ocular-report-readiness';
import { PROCEED_BUTTON_CLASS } from '@/lib/button-styles';

function readyReport(overrides: Partial<VisitReport> = {}): VisitReport {
  return {
    _id: 'r1', appointmentId: 'a1', visitType: 'ocular', status: 'draft',
    serviceType: 'railings', customerId: 'customer-1', salesStaffId: 'sales-1',
    actualVisitDateTime: '2026-12-08T02:00:00Z',
    lineItems: [{ label: 'Railing', quantity: 1, length: 100, width: 20, height: 90, thickness: 1.5, area: 2, notes: 'Verified on site' }],
    siteConditions: { environment: Environment.OUTDOOR, floorType: 'Concrete', wallMaterial: 'Concrete', accessNotes: 'Main gate', obstaclesOrConstraints: 'None' },
    photoKeys: ['photos/site.jpg'], videoKeys: [], sketchKeys: [], referenceImageKeys: [], createdAt: '2026-12-08T02:00:00Z', updatedAt: '2026-12-08T02:00:00Z',
    ...overrides,
  };
}

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}
function label(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(label).join('');
  return isValidElement<Record<string, unknown>>(node) ? label(node.props.children as ReactNode) : '';
}
function actions(status = AppointmentStatus.IN_PROGRESS) {
  const appointment = { _id: 'a1', status, type: 'ocular', customerLocation: { lat: 14, lng: 121 }, formattedAddress: 'Site address' } as Appointment;
  const root = ProjectOcularVisitActions({ appointment });
  return {
    text: label(root),
    complete: elements(root).find((node) => node.type === Button && label(node.props.children as ReactNode).includes('Complete Ocular Visit')),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.reports.data = [readyReport()];
  mock.reports.isFetching = false;
  mock.reports.isError = false;
  mock.submit.mockResolvedValue({});
});

describe('Complete Ocular Visit visibility', () => {
  it('hides completion for an empty placeholder and retains Go to Visit Report', () => {
    mock.reports.data = [readyReport({ actualVisitDateTime: undefined, lineItems: [], siteConditions: { environment: Environment.INDOOR }, photoKeys: [] })];
    expect(actions().complete).toBeUndefined();
    expect(actions().text).toContain('Go to Visit Report');
  });

  it.each(['date', 'measurements', 'photos', 'site'] as const)('hides completion while the saved report lacks %s', (missing) => {
    const report = readyReport();
    if (missing === 'date') delete report.actualVisitDateTime;
    if (missing === 'measurements') report.lineItems = [];
    if (missing === 'photos') report.photoKeys = [];
    if (missing === 'site') report.siteConditions = { environment: Environment.INDOOR };
    mock.reports.data = [report];
    expect(actions().complete).toBeUndefined();
  });

  it.each(['isFetching', 'isError'] as const)('hides a cached completion action while %s', (state) => {
    mock.reports[state] = true;
    expect(actions().complete).toBeUndefined();
  });

  it('shows completion for complete saved details and submits the report from the button', () => {
    const button = actions().complete!;
    expect(button).toBeDefined();
    (button.props.onClick as () => void)();
    expect(mock.submit).toHaveBeenCalledExactlyOnceWith('r1');
  });

  it('rechecks details in the click handler before submitting', () => {
    const button = actions().complete!;
    mock.reports.data![0]!.photoKeys = [];
    (button.props.onClick as () => void)();
    expect(mock.submit).not.toHaveBeenCalled();
  });

  it('requires every pending ocular report, supports returned reports and ignores other appointments/consultations', () => {
    const ready = readyReport({ status: 'returned', appointmentId: { _id: 'a1' } });
    expect(readyOcularReports([ready], 'a1')).toEqual([ready]);
    expect(readyOcularReports([ready, readyReport({ _id: 'r2', photoKeys: [] })], 'a1')).toEqual([]);
    expect(readyOcularReports([readyReport({ appointmentId: 'other' }), readyReport({ visitType: 'consultation' })], 'a1')).toEqual([]);
    expect(readyOcularReports([readyReport({ status: 'submitted' })], 'a1')).toEqual([]);
  });

  it('keeps On The Way available before the report is filled', () => {
    mock.reports.data = [];
    expect(actions(AppointmentStatus.CONFIRMED).text).toContain('On The Way');
    expect(actions(AppointmentStatus.CONFIRMED).complete).toBeUndefined();
  });
});

describe('proceed buttons are green (QA 2026-12-03)', () => {
  const classOf = (status: AppointmentStatus, text: string) => {
    const root = ProjectOcularVisitActions({ appointment: { _id: 'a1', status, type: 'ocular', customerLocation: { lat: 14, lng: 121 }, formattedAddress: 'Site address' } as Appointment });
    return elements(root).find((node) => node.type === Button && label(node.props.children as ReactNode).includes(text))?.props.className;
  };

  it.each([
    [AppointmentStatus.CONFIRMED, 'On The Way'],
    [AppointmentStatus.ON_THE_WAY, 'Arrived at Site'],
    [AppointmentStatus.IN_PROGRESS, 'Go to Visit Report'],
    [AppointmentStatus.IN_PROGRESS, 'Complete Ocular Visit'],
  ])('%s: %s', (status, text) => {
    expect(classOf(status, text)).toBe(PROCEED_BUTTON_CLASS);
  });
});
