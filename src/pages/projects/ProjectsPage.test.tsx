import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectStatus, Role } from '@/lib/constants';
import type { Appointment, Project, VisitReport } from '@/lib/types';

const { auth, projectsQuery, reportsQuery, ocularQuery, projectRequests, reportRequests, appointmentRequests } = vi.hoisted(() => ({
  auth: { user: { roles: ['sales_staff'] } },
  projectsQuery: { data: { items: [] as Partial<Project>[], total: 0 }, isLoading: false, isError: false, refetch: vi.fn() },
  reportsQuery: { data: { items: [] as Partial<VisitReport>[] }, isLoading: false, isError: false, refetch: vi.fn() },
  ocularQuery: { data: { items: [] as Partial<Appointment>[] }, isLoading: false, isError: false, refetch: vi.fn() },
  projectRequests: [] as unknown[],
  reportRequests: [] as unknown[],
  appointmentRequests: [] as unknown[],
}));

vi.mock('@/stores/auth.store', () => ({ useAuthStore: () => auth }));
vi.mock('@/hooks/useProjects', () => ({
  useProjects: (params: unknown) => { projectRequests.push(params); return projectsQuery; },
}));
vi.mock('@/hooks/useAppointments', () => ({ useAppointments: (params: unknown, enabled: boolean) => {
  if (enabled) appointmentRequests.push(params);
  return ocularQuery;
} }));
vi.mock('@/hooks/useVisitReports', () => ({
  useVisitReports: (params: unknown) => { reportRequests.push(params); return reportsQuery; },
}));

import { ProjectsPage } from './ProjectsPage';
import { VisitReportsListPage } from '@/pages/visit-reports/VisitReportsListPage';

function renderPage(path = '/projects') {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><ProjectsPage /></MemoryRouter>);
}

beforeEach(() => {
  auth.user.roles = [Role.SALES_STAFF];
  projectsQuery.isError = false;
  projectsQuery.data.items = [];
  projectsQuery.data.total = 0;
  projectRequests.length = 0;
  reportRequests.length = 0;
  appointmentRequests.length = 0;
  reportsQuery.data.items = [];
  ocularQuery.data.items = [];
});

describe('Ocular visits in Projects', () => {
  it.each([Role.SALES_STAFF, Role.ADMIN])('offers the relocated Ocular tab to %s', (role) => {
    auth.user.roles = [role];
    const html = renderPage();
    expect(html).toContain('>Ocular</a>');
    expect(html).toContain('href="/projects?tab=oculars"');
    expect(html).not.toContain('>Returned</a>');
    expect(html).toContain('Find a project faster');
  });

  it.each([Role.CUSTOMER, Role.APPOINTMENT_AGENT, Role.ENGINEER, Role.FABRICATION_STAFF, Role.CASHIER])('does not expose the Ocular view or query to %s', (role) => {
    auth.user.roles = [role];
    const html = renderPage('/projects?tab=oculars');
    expect(html).not.toContain('>Ocular</a>');
    expect(html).not.toContain('Ocular visits');
    expect(appointmentRequests.every((params) => !(params as Record<string, string>).includeFeePending)).toBe(true);
    expect(projectRequests).toHaveLength(1);
  });

  it('keeps the ocular query, fee/status columns and visit/project links in the new view', () => {
    ocularQuery.data.items = [{
      _id: 'ocular-1', customerName: 'Ocular customer', date: '2026-12-01', slotCode: '10:00',
      type: 'ocular', status: 'confirmed', ocularFeeStatus: 'verified',
      ocularProject: { _id: 'project-1', projectNumber: 'PRJ-2026-00118' },
    }];
    const html = renderPage('/projects?tab=oculars');
    expect(appointmentRequests).toEqual([{
      type: 'ocular', includeFeePending: 'true', sortBy: 'date', sortOrder: 'desc', limit: '100',
    }]);
    expect(projectRequests).toHaveLength(0);
    expect(reportRequests).toHaveLength(0);
    expect(html).toContain('Ocular visits');
    expect(html).toContain('Ocular customer');
    expect(html).toContain('PRJ-2026-00118');
    expect(html).toContain('href="/appointments/ocular-1"');
    expect(html).toContain('>Paid<');
    expect(html).not.toContain('>Sales Staff</th>');
    // No Requested chip: new oculars are created already Appointed (user decision 2026-11-27).
    for (const label of ['All', 'Appointed', 'Completed', 'No Show']) {
      expect(html).toContain(`>${label}</button>`);
    }
    expect(html).not.toContain('>Requested</button>');
    expect(html).not.toContain('>Assigned</button>');
  });

  it('keeps the Sales Staff column visible to Admin in the relocated ocular list', () => {
    auth.user.roles = [Role.ADMIN];
    ocularQuery.data.items = [{ _id: 'ocular-1', date: '2026-12-01', slotCode: '10:00', status: 'confirmed' }];
    const html = renderPage('/projects?tab=oculars');
    expect(html).toContain('>Sales Staff</th>');
    expect(projectRequests).toHaveLength(0);
  });
});

describe('Declined initial designs in Projects', () => {
  const declinedProject: Partial<Project> = {
    _id: 'declined-project', projectNumber: 'PRJ-2026-00088', title: 'Commercial Stainless Guardrail',
    status: ProjectStatus.APPROVED, createdAt: '2026-11-08T02:00:00.000Z',
  };

  it.each([Role.ENGINEER, Role.SALES_STAFF, Role.ADMIN])('opens Design Review from desktop and mobile Declined links for %s', (role) => {
    auth.user.roles = [role];
    projectsQuery.data.items = [declinedProject];
    const html = renderPage('/projects?stage=declined');
    expect(html.match(/href="\/projects\/declined-project\/design-review"/g)).toHaveLength(2);
    expect(html).not.toContain('href="/projects/declined-project"');
  });

  it.each([Role.ENGINEER, Role.SALES_STAFF, Role.ADMIN])('keeps the default project destination outside Declined for %s', (role) => {
    auth.user.roles = [role];
    projectsQuery.data.items = [declinedProject];
    const html = renderPage('/projects');
    expect(html.match(/href="\/projects\/declined-project"/g)).toHaveLength(2);
    expect(html).not.toContain('/projects/declined-project/design-review');
  });

  it.each([Role.SALES_STAFF, Role.ENGINEER, Role.ADMIN])('offers Declined and requests its review state for %s', (role) => {
    auth.user.roles = [role];
    const html = renderPage('/projects?stage=declined');
    expect(html).toContain('>Declined</button>');
    expect(html).toContain('initial design');
    expect(projectRequests).toEqual([{ limit: '100', designReviewStatus: 'declined' }]);
    expect(reportRequests).toHaveLength(0);
  });

  it.each([Role.CUSTOMER, Role.CASHIER, Role.FABRICATION_STAFF, Role.APPOINTMENT_AGENT])('keeps Declined unavailable to %s, including direct filter links', (role) => {
    auth.user.roles = [role];
    const html = renderPage('/projects?stage=declined');
    expect(html).not.toContain('>Declined</button>');
    expect(projectRequests).toEqual([{ limit: '100' }]);
  });
});

// User request 2026-11-29: the engineer moved to the project's Details tab (Team strip).
describe('Projects table columns', () => {
  it.each([Role.SALES_STAFF, Role.ENGINEER, Role.ADMIN, Role.FABRICATION_STAFF])('has no Engineer column for %s', (role) => {
    auth.user.roles = [role];
    projectsQuery.data.items = [{
      _id: 'p1', projectNumber: 'PRJ-2026-00092', title: 'Gates', status: ProjectStatus.DRAFT,
      createdAt: '2026-11-09T02:00:00.000Z',
      engineerIds: [{ _id: 'e1', firstName: 'Elon', lastName: 'Engineer' }] as unknown as Project['engineerIds'],
    }];
    const html = renderPage('/projects');
    const header = html.match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? '';
    expect(header).toContain('Project ID');
    expect(header).toContain('Status');
    expect(header).toContain('Created');
    expect(header).not.toContain('Engineer');
    expect(html).not.toContain('No engineer');
    expect(html).not.toContain('Elon Engineer');
  });
});

it.each([
  ['completed', ProjectStatus.COMPLETED],
  ['cancelled', ProjectStatus.CANCELLED],
] as const)('shows %s projects on desktop and mobile without the Recent and History heading', (stage, status) => {
  auth.user.roles = [Role.ADMIN];
  projectsQuery.data.items = [{
    _id: 'project-1', projectNumber: 'PRJ-2026-00143', status,
    createdAt: '2026-12-04T02:00:00.000Z',
  }];
  projectsQuery.data.total = 1;

  const html = renderPage(`/projects?stage=${stage}`);
  expect(projectRequests).toEqual([{ limit: '100', stage }]);
  expect(html.match(/href="\/projects\/project-1"/g)).toHaveLength(2);
  expect(html).not.toContain('Recent and History');
});

// User decision 2026-11-27: Returned stays in Appointments → Visit Reports; only Ocular moved to Projects.
describe('Returned reports stay in Visit Reports', () => {
  it.each([Role.SALES_STAFF, Role.ADMIN, Role.ENGINEER, Role.CUSTOMER])('has no Returned tab in Projects for %s, even from an old link', (role) => {
    auth.user.roles = [role];
    const html = renderPage('/projects?tab=returned');
    expect(html).not.toContain('>Returned</a>');
    expect(html).not.toContain('Returned reports');
    expect(reportRequests).toHaveLength(0);
    expect(projectRequests).toHaveLength(1);
  });

  // Only Sales Staff and Admin reach Visit Reports (the /appointments route does not admit engineers).
  // User decision 2026-11-27: the Returned chip is merged into Draft (both are still with Sales).
  // 2026-12-04: a submitted report reads "Completed", so the Submitted chip is gone too.
  it.each([Role.SALES_STAFF, Role.ADMIN])('has no Returned or Submitted chip in Visit Reports for %s', (role) => {
    auth.user.roles = [role];
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/appointments?tab=visit-reports']}><VisitReportsListPage isEmbedded /></MemoryRouter>,
    );
    for (const label of ['All Reports', 'Draft', 'Completed']) {
      expect(html).toContain(`>${label}</button>`);
    }
    expect(html).not.toContain('>Returned</button>');
    expect(html).not.toContain('>Submitted</button>');
  });

  it.each(['draft', 'returned'])('lists draft and returned reports under Draft (reportStatus=%s)', (reportStatus) => {
    const report = (id: string, customerName: string, status: string) => ({
      _id: id, appointmentId: `${id}-visit`, customerId: 'customer-1', customerName,
      serviceType: 'railings', visitType: 'ocular', status,
      createdAt: '2026-11-26T02:00:00Z', updatedAt: '2026-11-26T02:00:00Z',
    } as Partial<VisitReport>);
    reportsQuery.data.items = [
      report('returned-report', 'Returned customer', 'returned'),
      report('draft-report', 'Draft customer', 'draft'),
      report('submitted-report', 'Submitted customer', 'submitted'),
    ];
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/appointments?tab=visit-reports&reportStatus=${reportStatus}`]}><VisitReportsListPage isEmbedded stage="appointment" /></MemoryRouter>,
    );
    expect(reportRequests).toEqual([{ stage: 'appointment', limit: '100' }]);
    expect(html).toContain('Find the right report faster');
    expect(html).toContain('Returned customer');
    expect(html).toContain('Draft customer');
    expect(html).not.toContain('Submitted customer');
    expect(html).toContain('href="/visit-reports/returned-report"');
    expect(html).toContain('>Returned<');
  });
});

// User decision 2026-11-27: consultation reports in Appointments, ocular reports in Projects (server filters by visitType).
describe('Visit reports split by project stage', () => {
  const renderList = (path: string, stage?: 'appointment' | 'project') => renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}><VisitReportsListPage isEmbedded stage={stage} /></MemoryRouter>,
  );

  it.each([Role.SALES_STAFF, Role.ADMIN])('offers Projects → Visit Reports to %s and requests project-stage reports', (role) => {
    auth.user.roles = [role];
    const html = renderPage('/projects?tab=visit-reports');
    expect(html).toContain('>Visit Reports</a>');
    expect(html).toContain('href="/projects?tab=visit-reports"');
    expect(html).toContain('Ocular visit reports of projects');
    expect(reportRequests).toEqual([{ stage: 'project' }]);
    expect(projectRequests).toHaveLength(0);
  });

  it.each([Role.ENGINEER, Role.CUSTOMER, Role.CASHIER, Role.FABRICATION_STAFF, Role.APPOINTMENT_AGENT])('keeps Projects → Visit Reports away from %s, even from a direct link', (role) => {
    auth.user.roles = [role];
    const html = renderPage('/projects?tab=visit-reports');
    expect(html).not.toContain('>Visit Reports</a>');
    expect(reportRequests).toHaveLength(0);
    expect(projectRequests).toHaveLength(1);
  });

  it('asks Appointments → Visit Reports for appointment-stage reports and points to Projects', () => {
    const html = renderList('/appointments?tab=visit-reports', 'appointment');
    expect(reportRequests).toEqual([{ stage: 'appointment' }]);
    expect(html).toContain('Consultation reports from appointments');
    expect(html).toContain('Projects → Visit Reports');
  });

  it('keeps every report on pages without a stage (Reports → Visit Reports)', () => {
    renderList('/reports');
    expect(reportRequests).toEqual([{}]);
  });

  // The Back path (link state) is checked in the browser; static markup does not carry it.
  it('lists project-stage reports with links to the report', () => {
    reportsQuery.data.items = [{
      _id: 'project-report', appointmentId: 'visit-1', customerId: 'customer-1', customerName: 'Project customer',
      serviceType: 'railings', visitType: 'ocular', status: 'submitted',
      createdAt: '2026-11-26T02:00:00Z', updatedAt: '2026-11-26T02:00:00Z',
    } as Partial<VisitReport>];
    const html = renderList('/projects?tab=visit-reports', 'project');
    expect(html).toContain('Project customer');
    expect(html).toContain('href="/visit-reports/project-report"');
  });
});
