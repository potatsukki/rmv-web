import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { OcularSchedule } from '@/lib/types';
import { OcularVisitInfoCard, type OcularVisitInfoCardProps } from './OcularVisitInfoCard';

// 2026-12-03 user: the Ocular Visit page must differ from Appointment Details ("dapat magka iba"),
// with no appointment fields on it.
const schedule: OcularSchedule = {
  travelMinutes: 30, roundedTravelMinutes: 30, travelLabel: '30 min', distanceKm: 15.3, trafficMinutes: 60, nearShop: false,
  prepMinutes: 15, siteMinutes: 90, prepFrom: '8:15 AM', leaveAt: '8:30 AM', onSiteStart: '10:00 AM', onSiteEnd: '11:30 AM',
  backAt: '1:00 PM', endsAfterWorkday: false,
};
const props: OcularVisitInfoCardProps = {
  projectNumber: 'PRJ-2026-00092',
  customerName: 'Kiryu Kazuma',
  customerNumber: 'CUS-2026-000045',
  staffName: 'Kendl Johnson',
  when: 'Wednesday, December 9, 2026 at 10:00 AM',
  itemsLabel: 'Item',
  items: 'Gates',
  siteAddress: 'Sample site, Antipolo, Rizal',
  distanceKm: 15.3,
  schedule,
  isCustomer: false,
  footer: <p>Internal Notes: bring ladder</p>,
};
const render = (overrides: Partial<OcularVisitInfoCardProps> = {}) =>
  renderToStaticMarkup(<OcularVisitInfoCard {...props} {...overrides} />);

describe('OcularVisitInfoCard', () => {
  it('shows the project, customer, staff, time, item, site and trip', () => {
    const html = render();
    for (const text of [
      'Ocular Visit Info', 'PRJ-2026-00092', 'Kiryu Kazuma · CUS-2026-000045', 'Ocular Staff', 'Kendl Johnson',
      'Wednesday, December 9, 2026 at 10:00 AM', 'Gates', 'Sample site, Antipolo, Rizal', '15.3 km · ~30 min drive',
      'Prepare 8:15 AM · Leave 8:30 AM · Measuring 10:00 AM–11:30 AM · Back ~1:00 PM', 'Internal Notes: bring ladder',
    ]) expect(html).toContain(text);
  });

  it('has none of the Appointment Details fields', () => {
    const html = render();
    for (const text of ['Appointment Info', 'Appointment ID', 'Queue', 'Not required', '>Type<', 'Appointed', 'Created']) {
      expect(html).not.toContain(text);
    }
  });

  it('shows the customer only the time on site', () => {
    const html = render({ isCustomer: true, footer: undefined });
    expect(html).toContain('Site Visit');
    expect(html).toContain('10:00 AM–11:30 AM (about 1.5 hr)');
    expect(html).not.toContain('Prepare 8:15 AM');
    expect(html).not.toContain('Internal Notes');
  });

  it('warns staff when the trip ends after 5:00 PM', () => {
    expect(render({ schedule: { ...schedule, endsAfterWorkday: true } })).toContain('The staff gets back after 5:00 PM.');
  });
});
