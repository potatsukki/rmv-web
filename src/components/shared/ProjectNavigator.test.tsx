import { isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VisitReport } from '@/lib/types';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('react-router', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-router')>(),
  useNavigate: () => navigate,
}));
vi.mock('@/components/shared/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('@/hooks/useVisitReports', () => ({
  useVisitReportsByAppointment: () => ({ data: [
    { _id: 'report-1', status: 'draft', serviceType: 'railings' },
    { _id: 'report-2', status: 'returned', serviceType: 'grills' },
  ] as VisitReport[] }),
  useCreateVisitReport: () => ({ isPending: false }),
  useDeleteVisitReport: () => ({ isPending: false }),
  useUpdateVisitReport: () => ({ isPending: false }),
}));

import { ProjectNavigator } from './ProjectNavigator';

type ItemProps = { role?: string; onClick?: () => Promise<void>; children?: ReactNode };

function findItem(node: ReactNode, id: string): (() => Promise<void>) | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const result = findItem(child, id);
      if (result) return result;
    }
  } else if (isValidElement<ItemProps>(node)) {
    if (node.props.role === 'button' && node.key === id) return node.props.onClick;
    return findItem(node.props.children, id);
  }
}

// Render with real React hooks and router location; invoke the rendered item's click handler.
// This checks the navigation contract without a DOM or browser dependency.
function renderNavigator(from?: string, onBeforeNavigate?: () => Promise<boolean>) {
  let tree: ReactNode;
  function Probe() {
    tree = ProjectNavigator({ appointmentId: 'visit-1', activeReportId: 'report-1', onBeforeNavigate });
    return tree;
  }
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[{
      pathname: '/visit-reports/report-1', state: from ? { from } : null,
    }]}><Probe /></MemoryRouter>,
  );
  const click = findItem(tree, 'report-2');
  expect(click).toBeTypeOf('function');
  return click!;
}

beforeEach(() => navigate.mockReset());

describe('report item navigation preserves the list origin', () => {
  it.each([
    '/visit-reports/pending?type=ocular&q=leon&page=2',
    '/visit-reports/pending?page=3',
    '/appointments?tab=visit-reports&reportStatus=draft',
  ])('keeps Back pointed at %s after switching service items', async (from) => {
    await renderNavigator(from)();
    expect(navigate).toHaveBeenCalledWith('/visit-reports/report-2', { state: { from } });
  });

  it('does not navigate away when saving the current item fails', async () => {
    const beforeNavigate = vi.fn().mockResolvedValue(false);
    await renderNavigator('/visit-reports/pending?page=2', beforeNavigate)();
    expect(beforeNavigate).toHaveBeenCalledWith('report-2');
    expect(navigate).not.toHaveBeenCalled();
  });
});
