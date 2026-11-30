import { describe, expect, it } from 'vitest';

import { Role } from '@/lib/constants';
import {
  ASSIGNMENT_NOTIFICATION_TITLES,
  matchesNotificationFilter,
  notificationFiltersFor,
  notificationHomeFilter,
  notificationQueryFor,
  type NotificationFilter,
} from '@/lib/notification-filters';

const notice = (category: string, title: string, message = '') => ({ category, title, message });

/** The chips (besides All) a notice shows under for a viewer with these roles. */
function shownUnder(roles: Role[], notification: ReturnType<typeof notice>): NotificationFilter[] {
  const offered = notificationFiltersFor(roles);
  return offered.filter((filter) => filter !== 'all' && matchesNotificationFilter(notification, filter, offered));
}

const FULL = ['all', 'appointment', 'reschedule', 'project', 'payment', 'blueprint', 'fabrication', 'system'];

describe('notification chips per role', () => {
  it.each([
    [Role.APPOINTMENT_AGENT, ['all', 'appointment', 'reschedule', 'system']],
    [Role.ENGINEER, ['all', 'assigned', 'project', 'fabrication', 'system']],
    // QA Errol 2026-11-30: the cashier gets payment + blueprint notices only.
    [Role.CASHIER, ['all', 'payment', 'blueprint', 'system']],
    [Role.FABRICATION_STAFF, ['all', 'assigned', 'project', 'payment', 'fabrication', 'system']],
    [Role.SALES_STAFF, ['all', 'assigned', 'appointment', 'reschedule', 'project', 'payment', 'blueprint', 'fabrication', 'system']],
    [Role.ADMIN, FULL],
    [Role.CUSTOMER, FULL],
  ])('%s sees only its own chips', (role, expected) => {
    expect(notificationFiltersFor([role])).toEqual(expected);
  });

  it('combines the chips of every role the user has, in display order', () => {
    expect(notificationFiltersFor([Role.CASHIER, Role.APPOINTMENT_AGENT]))
      .toEqual(['all', 'appointment', 'reschedule', 'payment', 'blueprint', 'system']);
    expect(notificationFiltersFor([Role.ADMIN, Role.CASHIER])).toEqual(FULL);
    expect(notificationFiltersFor([Role.ENGINEER, Role.CASHIER]))
      .toEqual(['all', 'assigned', 'project', 'payment', 'blueprint', 'fabrication', 'system']);
  });

  it('falls back to the full list when no known role is loaded', () => {
    expect(notificationFiltersFor(undefined)).toEqual(FULL);
    expect(notificationFiltersFor(['unknown_role'])).toEqual(FULL);
  });
});

describe('where a notice shows', () => {
  it('moves the engineer\'s old "Project Assigned" (category system) out of System into Assigned only', () => {
    const projectAssigned = notice('system', 'Project Assigned', 'You have been assigned to project "Railings Project".');
    expect(shownUnder([Role.ENGINEER], projectAssigned)).toEqual(['assigned']);
    expect(shownUnder([Role.ENGINEER], notice('system', 'Project Assignment Changed'))).toEqual(['assigned']);
  });

  it('sends the engineer\'s blueprint notices to System, keeps project and fabrication notices in place', () => {
    for (const title of ['Blueprint Fully Approved', 'Component Approved', 'Revision Requested', 'Blueprint Accepted']) {
      expect(shownUnder([Role.ENGINEER], notice('blueprint', title))).toEqual(['system']);
    }
    expect(shownUnder([Role.ENGINEER], notice('system', 'Contract Signed'))).toEqual(['system']);
    expect(shownUnder([Role.ENGINEER], notice('project', 'New Project Submitted'))).toEqual(['project']);
    expect(shownUnder([Role.ENGINEER], notice('fabrication', 'Fabrication Team Assigned Automatically'))).toEqual(['fabrication']);
    expect(shownUnder([Role.ENGINEER], notice('appointment', 'Appointment Rescheduled', 'was rescheduled'))).toEqual(['system']);
  });

  it('sends the agent\'s payment notice to System and keeps reschedules under Appointments and Reschedule', () => {
    expect(shownUnder([Role.APPOINTMENT_AGENT], notice('payment', 'Ocular Fee Cash Request'))).toEqual(['system']);
    expect(shownUnder(
      [Role.APPOINTMENT_AGENT],
      notice('appointment', 'Appointment Rescheduled', 'APT-20261127-0026 was rescheduled to Nov 30 by Alice Admin.'),
    )).toEqual(['appointment', 'reschedule']);
    expect(shownUnder([Role.APPOINTMENT_AGENT], notice('appointment', 'Consultation No-Show'))).toEqual(['appointment']);
  });

  it('puts fabrication assignments under Assigned and the team\'s payment notices under Payments', () => {
    const roles = [Role.FABRICATION_STAFF];
    for (const title of [
      'Auto-assigned as Lead',
      'Fabrication Assignment',
      'Fabrication Assignment Changed',
      'Reserved Project Paid', // QA 2026-11-30: the reserved lead's next project is paid
      'Installation Assignment',
      'Installation Assignment Changed',
    ]) {
      expect(shownUnder(roles, notice('fabrication', title))).toEqual(['assigned']);
    }
    // The engineer hears it under Fabrication.
    expect(shownUnder([Role.ENGINEER], notice('fabrication', 'Waiting for the Reserved Fabricator'))).toEqual(['fabrication']);
    for (const title of ['1st Payment Verified', 'Full Payment Verified', '2nd Payment Verified', 'All Payments Verified']) {
      expect(shownUnder(roles, notice('payment', title))).toEqual(['payment']);
    }
    expect(shownUnder(roles, notice('fabrication', 'Fabrication Team Updated'))).toEqual(['fabrication']);
    expect(shownUnder(roles, notice('project', 'Installation Confirmed'))).toEqual(['project']);
  });

  it('moves the sales staff\'s assignment notices from Appointments / Projects to Assigned', () => {
    const salesAssignments: ReadonlyArray<[string, string]> = [
      ['appointment', 'Ocular Visit Assigned'],
      ['appointment', 'New Appointment Assigned'],
      ['appointment', 'Appointment Reassigned'],
      ['appointment', 'Appointment Reassignment'],
      ['project', 'Project Reassigned'],
      ['project', 'Project Reassignment'],
    ];
    for (const [category, title] of salesAssignments) {
      expect(shownUnder([Role.SALES_STAFF], notice(category, title))).toEqual(['assigned']);
    }
    expect(shownUnder([Role.SALES_STAFF], notice('appointment', 'Appointment Rescheduled', 'was rescheduled')))
      .toEqual(['appointment', 'reschedule']);
  });

  it('keeps a cashier project / fabrication notice reachable under System', () => {
    expect(shownUnder([Role.CASHIER], notice('project', 'Project Update'))).toEqual(['system']);
    expect(shownUnder([Role.CASHIER], notice('fabrication', 'Fabrication Update'))).toEqual(['system']);
  });

  it('leaves the cashier, admin and customer chips as before', () => {
    expect(shownUnder([Role.CASHIER], notice('payment', 'Cash to Receive'))).toEqual(['payment']);
    expect(shownUnder([Role.CASHIER], notice('blueprint', 'Quotation Issued'))).toEqual(['blueprint']);
    expect(shownUnder([Role.ADMIN], notice('project', 'Project Reassigned'))).toEqual(['project']);
    expect(shownUnder([Role.CUSTOMER], notice('fabrication', 'Fabrication Updates Unlocked'))).toEqual(['fabrication']);
  });

  it('shows an unknown category under System', () => {
    expect(notificationHomeFilter(notice('mystery', 'Something new'), notificationFiltersFor([Role.ENGINEER]))).toBe('system');
  });
});

/**
 * How the server reads the chip conditions (rmv-server notifications/notification-list.ts,
 * buildNotificationListFilter), so each chip can be checked against what the page shows.
 */
function serverMatches(n: ReturnType<typeof notice>, params: Record<string, string>): boolean {
  if (params.category && n.category !== params.category) return false;
  if (params.excludeCategories && params.excludeCategories.split(',').includes(n.category)) return false;
  if (params.titles && !params.titles.split('|').includes(n.title)) return false;
  if (params.excludeTitles && params.excludeTitles.split('|').includes(n.title)) return false;
  if (params.reschedule === 'true'
    && !(n.category === 'appointment' && (/reschedule/i.test(n.title) || /reschedule/i.test(n.message)))) return false;
  return true;
}

// Every category (and an unknown one) × plain / reschedule-in-title / reschedule-in-message / each assignment title.
const SAMPLE_NOTICES = ['appointment', 'project', 'payment', 'blueprint', 'fabrication', 'system', 'mystery'].flatMap((category) => [
  notice(category, `Plain ${category} notice`, 'Nothing special.'),
  notice(category, 'Appointment Rescheduled', 'Moved to Dec 3.'),
  notice(category, 'Schedule Changed', 'The customer asked to reschedule.'),
  ...[...ASSIGNMENT_NOTIFICATION_TITLES].map((title) => notice(category, title, 'You were assigned.')),
]);

const ROLE_SETS: Role[][] = [
  [Role.CUSTOMER], [Role.ADMIN], [Role.SALES_STAFF], [Role.APPOINTMENT_AGENT], [Role.ENGINEER], [Role.CASHIER],
  [Role.FABRICATION_STAFF], [Role.ENGINEER, Role.CASHIER], [Role.CASHIER, Role.APPOINTMENT_AGENT],
];

describe('notificationQueryFor (the server filters the whole history, 2026-11-30)', () => {
  it.each(ROLE_SETS.map((roles) => [roles.join(' + '), roles] as const))(
    '%s: every chip finds on the server exactly the notices the page puts there',
    (_label, roles) => {
      const offered = notificationFiltersFor(roles);
      for (const filter of offered) {
        const params = notificationQueryFor(filter, offered);
        for (const n of SAMPLE_NOTICES) {
          expect(serverMatches(n, params), `${filter} · ${n.category} · ${n.title}`).toBe(matchesNotificationFilter(n, filter, offered));
        }
      }
    },
  );

  it('sends the Cashier chips as plain categories, System as "not Payments, not Blueprints"', () => {
    const offered = notificationFiltersFor([Role.CASHIER]);
    expect(notificationQueryFor('all', offered)).toEqual({});
    expect(notificationQueryFor('payment', offered)).toEqual({ category: 'payment' });
    expect(notificationQueryFor('blueprint', offered)).toEqual({ category: 'blueprint' });
    expect(notificationQueryFor('system', offered)).toEqual({ excludeCategories: 'payment,blueprint' });
  });

  it('keeps assignment notices out of the other chips where Assigned is offered', () => {
    const offered = notificationFiltersFor([Role.SALES_STAFF]);
    expect(notificationQueryFor('assigned', offered).titles?.split('|')).toEqual([...ASSIGNMENT_NOTIFICATION_TITLES]);
    expect(notificationQueryFor('appointment', offered)).toMatchObject({ category: 'appointment' });
    expect(notificationQueryFor('appointment', offered).excludeTitles?.split('|')).toContain('Ocular Visit Assigned');
    expect(notificationQueryFor('reschedule', offered)).toEqual({ reschedule: 'true' });
  });
});
