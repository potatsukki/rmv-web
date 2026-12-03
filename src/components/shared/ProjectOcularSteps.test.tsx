import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('@/components/shared/ScheduleOcularDialog', () => ({
  ScheduleOcularDialog: () => null,
  formatSlotTime: (slot: string) => slot,
}));

import { ProjectOcularSteps } from './ProjectOcularSteps';

const render = (contractUploaded: boolean) => renderToStaticMarkup(
  <ProjectOcularSteps projectId="p1" contractUploaded={contractUploaded} canManage isCustomer={false}
    onSignContract={() => {}} onViewOcular={() => {}} />,
);
/** The class of the <button> whose text includes `text`. */
const buttonClass = (html: string, text: string) =>
  [...html.matchAll(/<button[^>]*class="([^"]*)"[^>]*>(.*?)<\/button>/g)].find((m) => m[2]!.includes(text))?.[1] ?? '';

it('shows Schedule Ocular Visit as a green proceed button', () => {
  expect(buttonClass(render(true), 'Schedule Ocular Visit')).toContain('bg-emerald-600');
  // Still green but disabled until the signed contract is uploaded.
  expect(buttonClass(render(false), 'Schedule Ocular Visit')).toContain('bg-emerald-600');
});

it('makes Sign Contract green only while it is the next step', () => {
  expect(buttonClass(render(false), 'Sign Contract')).toContain('bg-emerald-600');
  expect(buttonClass(render(true), 'Contract Uploaded')).not.toContain('bg-emerald-600');
});
