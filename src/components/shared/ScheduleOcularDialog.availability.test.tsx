import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SelectItem } from '@/components/ui/select';
import { Button } from '@/components/ui/button';

const mock = vi.hoisted(() => ({
  states: [] as unknown[],
  slots: { data: { slots: [] as { slotCode: string; available: boolean; blocked?: boolean; customerBooked?: boolean }[] }, isFetching: false, isError: false, isLoading: false },
  mutateAsync: vi.fn(),
  useSlots: vi.fn(),
  useDays: vi.fn(),
}));
vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useState: () => [mock.states.shift(), vi.fn()],
  useEffect: vi.fn(),
}));
vi.mock('@/hooks/useAppointments', () => ({ useAvailableSlots: mock.useSlots, useAvailableDays: mock.useDays }));
vi.mock('@/hooks/useProjects', () => ({ useScheduleProjectOcular: () => ({ mutateAsync: mock.mutateAsync, isPending: false }) }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

import { ScheduleOcularDialog } from './ScheduleOcularDialog';

// Inspect the rendered component tree and invoke its actual submit handler. Network hooks are
// boundaries; no browser interaction or effect timing is claimed by these render-state checks.
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

function dialog({ changedPin = false, calendarOpen = false } = {}) {
  mock.states = [
    '2027-01-15', '16:00', { lat: changedPin ? 15 : 14, lng: 121 }, 'Site',
    { route: { durationMinutes: 30, distanceKm: 3 }, fee: { isWithinNCR: true } },
    '14,121', false, null, null, calendarOpen, '2027-01',
  ];
  const tree = elements(ScheduleOcularDialog({ projectId: 'project-1', open: true, onOpenChange: vi.fn(), salesStaffId: 'sales-1' }));
  const submit = tree.find((node) => node.type === Button && node.props.variant !== 'outline' && node.props.onClick);
  return { tree, submit: submit! };
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.slots.isFetching = false;
  mock.slots.isError = false;
  mock.slots.data.slots = ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'].map((slotCode) => ({
    slotCode, available: slotCode === '16:00', blocked: slotCode === '09:00', customerBooked: slotCode === '10:00',
  }));
  mock.useSlots.mockReturnValue(mock.slots);
  mock.useDays.mockReturnValue({ data: undefined, isFetching: false, isError: false });
});

describe('ocular availability render states', () => {
  it('keeps all seven times visible, disables conflicts and names the reason when only 4 PM fits', () => {
    const { tree, submit } = dialog();
    const slots = tree.filter((node) => node.type === SelectItem);
    expect(slots).toHaveLength(7);
    expect(slots.filter((node) => !node.props.disabled).map((node) => node.props.value)).toEqual(['16:00']);
    expect(JSON.stringify(slots[0]!.props.children)).toContain('Blocked');
    expect(JSON.stringify(slots[1]!.props.children)).toContain('Customer already booked');
    expect(JSON.stringify(slots[2]!.props.children)).toContain('Staff unavailable');
    expect(submit.props.disabled).toBe(false);
  });

  it('does not scan the month until the date picker is opened', () => {
    dialog();
    expect(mock.useDays.mock.calls[0]![2].enabled).toBe(false);
    dialog({ calendarOpen: true });
    expect(mock.useDays.mock.calls[1]![2].enabled).toBe(true);
  });

  it('blocks a new pin immediately, including the debounce period before its route is fetched', async () => {
    const { submit } = dialog({ changedPin: true });
    expect(mock.useSlots.mock.calls[0]![0]).toBe('');
    expect(submit.props.disabled).toBe(true);
    await (submit.props.onClick as () => Promise<void>)();
    expect(mock.mutateAsync).not.toHaveBeenCalled();
  });

  it.each(['isFetching', 'isError'] as const)('cannot submit cached availability while %s', async (flag) => {
    mock.slots[flag] = true;
    const { submit } = dialog();
    expect(submit.props.disabled).toBe(true);
    await (submit.props.onClick as () => Promise<void>)();
    expect(mock.mutateAsync).not.toHaveBeenCalled();
  });

  it('submits a current available slot with the project staff and current pin', async () => {
    const { submit } = dialog();
    await (submit.props.onClick as () => Promise<void>)();
    expect(mock.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'project-1', salesStaffId: 'sales-1', date: '2027-01-15', slotCode: '16:00', customerLocation: { lat: 14, lng: 121 } }));
  });
});
