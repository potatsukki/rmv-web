import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ServiceSpecificationForm } from './ServiceSpecificationForm';

const render = (extra?: ReactNode) => renderToStaticMarkup(
  <ServiceSpecificationForm serviceType="railings" value={{}} onChange={() => {}} measurementsExtra={extra} />,
);

it('puts the component rows inside the Measurements box, after its fields and before Site Conditions', () => {
  const html = render(<p>COMPONENT ROWS</p>);
  const fields = html.indexOf('Total Run Length');
  const extra = html.indexOf('COMPONENT ROWS');
  const nextSection = html.indexOf('Site Conditions');
  expect(fields).toBeGreaterThan(-1);
  expect(extra).toBeGreaterThan(fields);
  expect(nextSection).toBeGreaterThan(extra);
});

it('renders no extra block when nothing is passed', () => {
  expect(render()).not.toContain('border-t');
});
