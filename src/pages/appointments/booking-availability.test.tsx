import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/button';

const mock = vi.hoisted(() => ({
  states: [] as unknown[],
  effects: [] as (() => void)[],
  selectedSlot: '11:00',
  setValue: vi.fn(),
  mutateAsync: vi.fn(),
  refetch: vi.fn(),
  result: { data: { date: '2026-12-07', slots: [{ slotCode: '11:00', available: true }] }, dataUpdatedAt: 1, isLoading: false, isFetching: false, isError: false },
}));
vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useState: () => [mock.states.shift(), vi.fn()],
  useMemo: (factory: () => unknown) => factory(),
  useEffect: (effect: () => void) => { mock.effects.push(effect); },
}));
vi.mock('react-router', () => ({ useNavigate: () => vi.fn(), useSearchParams: () => [new URLSearchParams('mode=custom'), vi.fn()] }));
vi.mock('react-hook-form', () => ({ useForm: () => ({
  watch: (key: string) => ({ date: '2026-12-07', type: 'office', slotCode: mock.selectedSlot }[key]),
  setValue: mock.setValue, register: () => ({}), formState: { errors: {} },
  handleSubmit: (handler: (data: unknown) => unknown) => () => handler({ date: '2026-12-07', type: 'office', slotCode: mock.selectedSlot }),
}) }));
vi.mock('@/hooks/useAppointments', () => ({
  useAvailableSlots: () => ({ ...mock.result, refetch: mock.refetch }),
  useAppointments: () => ({ data: { items: [] } }),
  useRequestAppointment: () => ({ mutateAsync: mock.mutateAsync, isPending: false }),
  useAgentCreateAppointment: () => ({ mutateAsync: mock.mutateAsync, isPending: false }),
}));
vi.mock('@/hooks/useConfig', () => ({ useHolidays: () => ({ data: [] }) }));
vi.mock('@/hooks/useUsers', () => ({ useCustomerSearch: () => ({ data: [], isLoading: false }) }));
vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => ({ roles: ['appointment_agent'] }) }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

import { BookAppointmentPage } from './BookAppointmentPage';
import { AgentBookAppointmentPage } from './AgentBookAppointmentPage';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

function form(kind: 'customer' | 'agent') {
  const now = new Date('2026-12-02T10:00:00+08:00');
  mock.states = kind === 'customer'
    ? [now, null, null, now, ['railings'], '', 'Railings', [], 'custom', '', 2]
    : ['', '', { _id: 'customer-1', firstName: 'Test', lastName: 'Customer' }, null];
  const tree = elements(kind === 'customer' ? BookAppointmentPage() : AgentBookAppointmentPage());
  const button = tree.find((node) => node.type === Button && (kind === 'agent' ? node.props.type === 'submit' : Array.isArray(node.props.children) && node.props.children.some((child) => typeof child === 'string' && child.includes('Book Appointment'))))!;
  const submit = kind === 'agent'
    ? tree.find((node) => node.type === 'form')!.props.onSubmit
    : button.props.onClick;
  return { button, submit: submit as () => Promise<void> };
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.effects = [];
  mock.selectedSlot = '11:00';
  mock.result.data = { date: '2026-12-07', slots: [{ slotCode: '11:00', available: true }] };
  mock.result.isFetching = false;
  mock.result.isError = false;
  mock.refetch.mockResolvedValue({ data: mock.result.data, isError: false });
  // Stop after the mutation so the probe never needs browser navigation/window effects.
  mock.mutateAsync.mockRejectedValue(new Error('Probe stops at the API boundary'));
});

describe.each(['customer', 'agent'] as const)('%s booking vs an ocular trip', (kind) => {
  it('disables the old selection and refuses submission after staff capacity becomes unavailable', async () => {
    mock.result.data.slots[0]!.available = false;
    const { button, submit } = form(kind);
    expect(button.props.disabled).toBe(true);
    await submit();
    expect(mock.mutateAsync).not.toHaveBeenCalled();
  });

  it.each(['isFetching', 'isError'] as const)('refuses cached availability while %s', async (flag) => {
    mock.result[flag] = true;
    const { button, submit } = form(kind);
    expect(button.props.disabled).toBe(true);
    await submit();
    expect(mock.mutateAsync).not.toHaveBeenCalled();
  });

  it('rechecks before saving and rejects a newly occupied slot even before the next poll', async () => {
    mock.refetch.mockResolvedValue({ data: { date: '2026-12-07', slots: [{ slotCode: '11:00', available: false }] }, isError: false });
    const { button, submit } = form(kind);
    expect(button.props.disabled).toBe(false);
    await submit();
    expect(mock.refetch).toHaveBeenCalledOnce();
    expect(mock.mutateAsync).not.toHaveBeenCalled();
    expect(mock.setValue).toHaveBeenCalledWith('slotCode', '');
  });

  it('allows the 1 PM consultation once the staff is back at the company', async () => {
    mock.selectedSlot = '13:00';
    mock.result.data = { date: '2026-12-07', slots: [{ slotCode: '13:00', available: true }] };
    mock.refetch.mockResolvedValue({ data: mock.result.data, isError: false });
    const { button, submit } = form(kind);
    expect(button.props.disabled).toBe(false);
    await submit();
    expect(mock.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-07', slotCode: '13:00' }));
  });
});
