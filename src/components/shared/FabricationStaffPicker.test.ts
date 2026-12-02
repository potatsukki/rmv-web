import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FabricationStaffPicker, busyElsewhereLabel, crewBusyReason, deliveryConflict, effectiveWorkload, fabricatorRecommendation, latestTargetFinish,
  projectProgressLabel, reservationInfo, reservedProjectsLabel, sortForSchedule, targetFinishLabel, teamConflict, workloadWarnings,
} from './FabricationStaffPicker';
import type { FabricationStaffWorkload } from '@/lib/types';

function member(overrides: Partial<FabricationStaffWorkload>): FabricationStaffWorkload {
  return {
    _id: 'staff-1',
    firstName: 'Maria',
    lastName: 'Santos',
    workloadStatus: 'available',
    activeProjectCount: 0,
    activeProjects: [],
    ...overrides,
  };
}

const projectA = { _id: 'project-a', projectNumber: 'PRJ-2026-00001', title: 'Gate', status: 'fabrication', roles: ['lead' as const] };
const projectB = { _id: 'project-b', projectNumber: 'PRJ-2026-00002', title: 'Railings', status: 'payment_pending', roles: ['assistant' as const] };

describe('installation schedule list', () => {
  const staff: [FabricationStaffWorkload, FabricationStaffWorkload] = [
    member({ _id: 'march', firstName: 'Jose', lastName: 'Valdez', workloadStatus: 'busy', activeProjects: [{ ...projectA, currentStage: 'welding', stageIndex: 3, stageCount: 8, estimatedCompletionDate: '2026-03-30T00:00:00Z' }] }),
    member({ _id: 'november', firstName: 'Alie', lastName: 'Tyson', workloadStatus: 'busy', activeProjects: [{ ...projectB, estimatedCompletionDate: '2026-11-28T00:00:00Z' }] }),
  ];

  it('shows newer targets first with full dates in the schedule view', () => {
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff, ariaLabel: 'Installation crew', listView: 'schedule',
    }));
    expect(html.indexOf('Alie Tyson')).toBeLessThan(html.indexOf('Jose Valdez'));
    expect(html).toContain('Target finish: Nov 28, 2026');
    expect(html).toContain('Target finish: Mar 30, 2026');
    expect(html).not.toContain('finishes ~');
  });

  // QA 2026-12-03: "not clickable dapat ang mga busy".
  it('blocks Busy crew in the installation list; Available and Finishing soon stay pickable', () => {
    const free = member({ _id: 'free', firstName: 'Ana', lastName: 'Reyes' });
    const finishing = member({ _id: 'finishing', activeProjects: [{ ...projectA, nearCompletion: true }] });
    expect(crewBusyReason(staff[0])).toBe('Busy on PRJ-2026-00001');
    expect(crewBusyReason(member({ activeProjects: [projectA, projectB] }))).toBe('Busy on PRJ-2026-00001 +1 more');
    expect(crewBusyReason(free)).toBeNull();
    expect(crewBusyReason(finishing)).toBeNull();
    // Only busy because of THIS project → not busy here.
    expect(crewBusyReason(staff[0], 'project-a')).toBeNull();

    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [staff[0], free], ariaLabel: 'Installation crew', listView: 'schedule', onToggle: () => {},
      getBlockedReason: (row: FabricationStaffWorkload) => crewBusyReason(row),
    }));
    const rows = html.split('<button').slice(1);
    const busyRow = rows.find((row) => row.includes('Jose Valdez'))!;
    const freeRow = rows.find((row) => row.includes('Ana Reyes'))!;
    expect(busyRow).toContain('disabled=""');
    expect(busyRow).toContain('Busy on PRJ-2026-00001');
    expect(freeRow).not.toContain('disabled=""');
  });

  it('preserves the server order and existing labels in the default team view', () => {
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff, ariaLabel: 'Fabrication team',
    }));
    expect(html.indexOf('Jose Valdez')).toBeLessThan(html.indexOf('Alie Tyson'));
    expect(html).toContain('finishes ~Mar 30');
    expect(html).not.toContain('Target finish:');
  });

  it('sorts by the full date across years without mutating the server list', () => {
    const nextYear = member({ _id: 'next-year', activeProjects: [{ ...projectA, estimatedCompletionDate: '2027-03-01T00:00:00Z' }] });
    const original = [...staff, nextYear];
    expect(sortForSchedule(original).map((row) => row._id)).toEqual(['next-year', 'november', 'march']);
    expect(original.map((row) => row._id)).toEqual(['march', 'november', 'next-year']);
  });

  it('puts free staff first, undated work after dated work, and away staff last', () => {
    const undated = member({ _id: 'undated', activeProjects: [projectA] });
    const free = member({ _id: 'free' });
    const leave = member({ _id: 'leave', workloadStatus: 'on_leave', activeProjects: [{ ...projectA, estimatedCompletionDate: '2028-01-01' }] });
    const unavailable = member({ _id: 'unavailable', workloadStatus: 'unavailable' });
    expect(sortForSchedule([leave, undated, ...staff, unavailable, free]).map((row) => row._id))
      .toEqual(['free', 'november', 'march', 'undated', 'leave', 'unavailable']);
  });

  it('keeps equal targets in the existing server order', () => {
    const tie = member({ _id: 'tie', activeProjects: [{ ...projectA, estimatedCompletionDate: '2026-11-28T00:00:00Z' }] });
    expect(sortForSchedule([staff[1], tie, staff[0]]).map((row) => row._id)).toEqual(['november', 'tie', 'march']);
  });

  it('uses the latest target of the other projects and excludes the current project', () => {
    const multi = member({ activeProjects: [
      { ...projectA, estimatedCompletionDate: '2028-01-01' },
      { ...projectB, estimatedCompletionDate: '2026-11-28T00:00:00Z' },
      { ...projectA, _id: 'third', estimatedCompletionDate: '2026-03-30' },
    ] });
    expect(latestTargetFinish(multi, 'project-a')).toBe('2026-11-28T00:00:00Z');
    const onlyCurrent = member({ _id: 'current-only', activeProjects: [projectA] });
    expect(latestTargetFinish(onlyCurrent, 'project-a')).toBeNull();
    expect(sortForSchedule([staff[1], onlyCurrent], 'project-a').map((row) => row._id)).toEqual(['current-only', 'november']);
  });

  it('treats invalid target dates as unknown and labels them safely', () => {
    const invalid = member({ _id: 'invalid', activeProjects: [{ ...projectA, estimatedCompletionDate: 'invalid-date' }] });
    expect(latestTargetFinish(invalid)).toBeNull();
    expect(sortForSchedule([invalid, staff[0]]).map((row) => row._id)).toEqual(['march', 'invalid']);
    expect(targetFinishLabel('invalid-date', '2026-11-28')).toEqual({ text: 'Target finish: Not set', pastTarget: false });
    expect(targetFinishLabel(undefined, '2026-11-28').pastTarget).toBe(false);
  });

  it('labels past targets using the Manila day, with the year visible', () => {
    expect(targetFinishLabel('2026-03-30T00:00:00Z', '2026-11-28'))
      .toEqual({ text: 'Target finish: Mar 30, 2026', pastTarget: true });
    expect(targetFinishLabel('2026-11-28T00:00:00Z', '2026-11-28').pastTarget).toBe(false);
    expect(targetFinishLabel('2026-11-28T18:00:00Z', '2026-11-29'))
      .toEqual({ text: 'Target finish: Nov 29, 2026', pastTarget: false });
  });

  it('retains checkbox selection, exclusions and delivery conflict blocking in the schedule view', () => {
    const booked = member({ ...staff[0], deliveryDates: [{ projectId: 'other-project', date: '2026-11-28' }] });
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [booked, staff[1], member({ _id: 'excluded', firstName: 'Hidden', lastName: 'Staff' })],
      ariaLabel: 'Installation crew', listView: 'schedule', onToggle: () => {},
      selectedIds: ['november'], excludeIds: ['excluded'],
      getBlockedReason: (row) => deliveryConflict(row, '2026-11-28'),
    }));
    expect(html).toContain('role="checkbox" aria-checked="true" aria-disabled="false"');
    expect(html).toContain('aria-disabled="true" disabled=""');
    expect(html).toContain('Delivery that day (another project)');
    expect(html).not.toContain('Hidden Staff');
  });
});

describe('effectiveWorkload', () => {
  it('is available with no active projects', () => {
    expect(effectiveWorkload(member({})).status).toBe('available');
  });

  it('is busy with projects other than the one being assigned', () => {
    const busy = member({ workloadStatus: 'busy', activeProjectCount: 2, activeProjects: [projectA, projectB] });
    expect(effectiveWorkload(busy, 'project-a')).toEqual({ status: 'busy', projects: [projectB] });
  });

  it('does not count the project being assigned against its own team', () => {
    const onlyThisProject = member({ workloadStatus: 'busy', activeProjectCount: 1, activeProjects: [projectA] });
    expect(effectiveWorkload(onlyThisProject, 'project-a').status).toBe('available');
  });

  it('keeps on leave even with no projects', () => {
    expect(effectiveWorkload(member({ workloadStatus: 'on_leave' })).status).toBe('on_leave');
  });

  it('is finishing soon when every other team project reached Quality Check', () => {
    const atQc = { ...projectA, nearCompletion: true };
    const crewOnly = { _id: 'project-c', projectNumber: 'PRJ-2026-00003', title: 'Fence', status: 'fabrication', roles: ['delivery_crew' as const] };
    expect(effectiveWorkload(member({ workloadStatus: 'busy', activeProjects: [atQc, crewOnly] }), 'project-x').status).toBe('finishing');
    expect(effectiveWorkload(member({ workloadStatus: 'busy', activeProjects: [atQc, projectB] }), 'project-x').status).toBe('busy');
    // Only delivery crew duty elsewhere: still shown as busy, like before.
    expect(effectiveWorkload(member({ workloadStatus: 'busy', activeProjects: [crewOnly] }), 'project-x').status).toBe('busy');
  });
});

describe('teamConflict (one project in the workshop per fabricator)', () => {
  it('uses the engineer target completion date and leaves date-qualified staff pickable', () => {
    const project = { ...projectA, estimatedCompletionDate: '2026-03-30T00:00:00+08:00', nearCompletion: false };
    expect(teamConflict(member({ activeProjects: [project] }), 'other'))
      .toBe('On PRJ-2026-00001 (Lead) until its target completion date (Mar 30) or Quality Check');
    expect(teamConflict(member({ activeProjects: [{ ...project, nearCompletion: true }] }), 'other')).toBeNull();
  });

  const crewOnly = { _id: 'project-c', projectNumber: 'PRJ-2026-00003', title: 'Fence', status: 'fabrication', roles: ['delivery_crew' as const] };

  it('blocks a lead or assistant of another project still in the workshop, naming it', () => {
    expect(teamConflict(member({ activeProjects: [projectA] }), 'project-x')).toBe('On PRJ-2026-00001 (Lead) until Quality Check (no deadline set)');
    expect(teamConflict(member({ activeProjects: [projectB] }), 'project-x')).toBe('On PRJ-2026-00002 (Assistant) until Quality Check (no deadline set)');
  });

  it('does not block for this project, a project at Quality Check or later, or delivery crew duty elsewhere', () => {
    expect(teamConflict(member({ activeProjects: [projectA] }), 'project-a')).toBeNull();
    expect(teamConflict(member({ activeProjects: [{ ...projectA, nearCompletion: true }] }), 'project-x')).toBeNull();
    expect(teamConflict(member({ activeProjects: [crewOnly] }), 'project-x')).toBeNull();
  });

  // QA 2026-11-28: Change Team of an old project (at QC) whose lead already took the next one.
  it('never blocks someone already on this team, even with another project in the workshop', () => {
    const oldAtQc = { ...projectA, nearCompletion: true };
    const next = { _id: 'project-n', projectNumber: 'PRJ-2026-00009', title: 'Stairs', status: 'fabrication', roles: ['lead' as const] };
    expect(teamConflict(member({ activeProjects: [oldAtQc, next] }), 'project-a')).toBeNull();
    // Only delivery crew on this project does not count as being on its team.
    const crewHere = { ...projectA, roles: ['delivery_crew' as const] };
    expect(teamConflict(member({ activeProjects: [crewHere, next] }), 'project-a')).toBe('On PRJ-2026-00009 (Lead) until Quality Check (no deadline set)');
  });

  it('never recommends a current member who is busy in the workshop elsewhere', () => {
    const oldAtQc = { ...projectA, nearCompletion: true };
    const next = { _id: 'project-n', projectNumber: 'PRJ-2026-00009', title: 'Stairs', status: 'fabrication', roles: ['lead' as const] };
    const busyLead = member({ _id: 'lead', workloadStatus: 'busy', activeProjects: [oldAtQc, next] });
    const free = member({ _id: 'free' });
    expect(fabricatorRecommendation([busyLead, free], 'project-a')).toEqual({ id: 'free', label: 'Recommended' });
    expect(fabricatorRecommendation([busyLead], 'project-a')).toBeNull();
  });
});

describe('deliveryConflict (a delivery takes the whole day)', () => {
  const withDelivery = member({ deliveryDates: [{ projectId: 'project-b', projectNumber: 'PRJ-2026-00002', date: '2026-11-25' }] });

  it('blocks crew already out on another project that day', () => {
    expect(deliveryConflict(withDelivery, '2026-11-25', 'project-x')).toBe('Delivery that day (PRJ-2026-00002)');
  });

  it('allows another day, this project, or no date yet', () => {
    expect(deliveryConflict(withDelivery, '2026-11-26', 'project-x')).toBeNull();
    expect(deliveryConflict(withDelivery, '2026-11-25', 'project-b')).toBeNull();
    expect(deliveryConflict(withDelivery, '', 'project-x')).toBeNull();
  });
});

describe('nearest to completion', () => {
  const atQualityCheck = {
    ...projectA, currentStage: 'quality_check', stageIndex: 6, stageCount: 8, progressPercent: 75, nearCompletion: true,
    estimatedCompletionDate: '2026-11-22T09:00:00.000Z',
  };
  const atWelding = { ...projectA, _id: 'project-w', projectNumber: 'PRJ-2026-00009', currentStage: 'welding', stageIndex: 3, stageCount: 8, nearCompletion: false };

  it('shows the stage and target finish of a busy fabricator', () => {
    expect(projectProgressLabel(atQualityCheck)).toBe('PRJ-2026-00001 (Lead) · Quality Check 6/8 · finishes ~Nov 22');
    expect(projectProgressLabel(projectB)).toBe('PRJ-2026-00002 (Assistant) · waiting for payment');
  });

  it('recommends someone free now, otherwise the one nearest completion', () => {
    const nearest = member({ _id: 'nearest', workloadStatus: 'busy', activeProjects: [atQualityCheck] });
    const welding = member({ _id: 'welding', workloadStatus: 'busy', activeProjects: [atWelding] });
    const free = member({ _id: 'free' });
    const away = member({ _id: 'away', workloadStatus: 'on_leave' });

    expect(fabricatorRecommendation([free, nearest, welding], 'project-x')).toEqual({ id: 'free', label: 'Recommended' });
    // The server lists the ones whose project reached Quality Check first, nearest completion first.
    expect(fabricatorRecommendation([nearest, welding, away], 'project-x')).toEqual({ id: 'nearest', label: 'Nearest completion' });
    expect(fabricatorRecommendation([free, nearest], 'project-x', ['free'])).toEqual({ id: 'nearest', label: 'Nearest completion' });
    expect(fabricatorRecommendation([away], 'project-x')).toBeNull();
  });

  it('never puts the badge on a row that cannot be picked', () => {
    const welding = member({ _id: 'welding', workloadStatus: 'busy', activeProjects: [atWelding] });
    const waitingForPayment = member({ _id: 'payment', workloadStatus: 'busy', activeProjects: [projectB] });
    expect(fabricatorRecommendation([welding, waitingForPayment], 'project-x')).toBeNull();
    // The team being changed does not count against its own members.
    expect(fabricatorRecommendation([welding], 'project-w')).toEqual({ id: 'welding', label: 'Recommended' });
  });
});

describe('workloadWarnings', () => {
  const staff = [
    member({ _id: 'free' }),
    member({ _id: 'busy', firstName: 'Juan', lastName: 'Cruz', workloadStatus: 'busy', activeProjectCount: 2, activeProjects: [projectA, projectB] }),
    member({ _id: 'leave', firstName: 'Ana', lastName: 'Reyes', workloadStatus: 'on_leave' }),
  ];

  it('warns only about selected people who are busy or away', () => {
    expect(workloadWarnings(staff, ['free', 'busy', 'leave'])).toEqual([
      'Juan Cruz already has 2 active projects.',
      'Ana Reyes is on leave.',
    ]);
  });

  it('has no warning when nobody selected is busy', () => {
    expect(workloadWarnings(staff, ['free'])).toEqual([]);
    expect(workloadWarnings(undefined, ['busy'])).toEqual([]);
  });

  it('has no warning for someone finishing soon (their project reached Quality Check)', () => {
    const finishing = member({ _id: 'finishing', workloadStatus: 'busy', activeProjects: [{ ...projectA, nearCompletion: true }] });
    expect(workloadWarnings([finishing], ['finishing'], 'project-x')).toEqual([]);
  });

  it('leaves a reserved busy lead to the form\'s on-hold notice, but still warns when they are away', () => {
    expect(workloadWarnings(staff, ['busy', 'leave'], 'project-x', ['busy', 'leave'])).toEqual(['Ana Reyes is on leave.']);
  });
});

// QA 2026-11-30 (Gene): before the start, a busy lead can be reserved; the project waits for them.
describe('reserving a busy lead on a project not started yet', () => {
  const andrew = member({
    _id: 'andrew', firstName: 'Andrew', lastName: 'Cruz', workloadStatus: 'busy', activeProjectCount: 1,
    activeProjects: [{ ...projectA, currentStage: 'welding', stageIndex: 3, stageCount: 8 }],
    reservedProjects: [
      { _id: 'reserved-1', projectNumber: 'PRJ-2026-00012', title: 'Gate', role: 'lead', paid: true },
      { _id: 'reserved-2', projectNumber: 'PRJ-2026-00015', title: 'Rail', role: 'assistant', paid: false },
    ],
  });

  it('names the workshop project a person is on, and notes that the project would wait for them', () => {
    expect(busyElsewhereLabel(andrew, 'project-x')).toBe('PRJ-2026-00001');
    expect(reservationInfo(andrew, 'project-x')).toBe('Busy on PRJ-2026-00001 · this project waits for them');
    expect(reservationInfo(member({ activeProjects: [{ ...projectA, nearCompletion: true }] }), 'project-x')).toBeNull();
    expect(reservationInfo(member({}), 'project-x')).toBeNull();
  });

  it('lists the projects already reserved for them, except this one', () => {
    expect(reservedProjectsLabel(andrew, 'project-x')).toBe('Next: PRJ-2026-00012 (paid) · PRJ-2026-00015 (waiting for payment, Assistant)');
    expect(reservedProjectsLabel(andrew, 'reserved-1')).toBe('Next: PRJ-2026-00015 (waiting for payment, Assistant)');
    expect(reservedProjectsLabel(member({}), 'project-x')).toBeNull();
  });

  it('keeps the busy lead selectable with the note, while the started-project picker still locks them', () => {
    const reservable = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [andrew], ariaLabel: 'Lead fabricator', mode: 'single', onToggle: () => {}, currentProjectId: 'project-x',
      getBlockedReason: () => null, getInfo: (row) => reservationInfo(row, 'project-x'),
    }));
    expect(reservable).toContain('aria-disabled="false"');
    expect(reservable).toContain('Busy on PRJ-2026-00001 · this project waits for them');
    expect(reservable).toContain('Next: PRJ-2026-00012 (paid)');

    const locked = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [andrew], ariaLabel: 'Lead fabricator', mode: 'single', onToggle: () => {}, currentProjectId: 'project-x',
      getBlockedReason: (row) => teamConflict(row, 'project-x'), getInfo: (row) => reservationInfo(row, 'project-x'),
    }));
    expect(locked).toContain('aria-disabled="true" disabled=""');
    expect(locked).toContain('On PRJ-2026-00001 (Lead) until Quality Check (no deadline set)');
    // A lock wins over the note: the row never says both.
    expect(locked).not.toContain('this project waits for them');
  });

  it('suggests the busy lead with the nearest deadline when nobody is free, skipping one whose next project is already reserved', () => {
    const spokenFor = member({ ...andrew, _id: 'spoken', hasPaidReservation: true });
    const later = member({ _id: 'later', workloadStatus: 'busy', activeProjects: [{ ...projectA, _id: 'p-l' }] });
    const away = member({ _id: 'away', workloadStatus: 'on_leave' });
    expect(fabricatorRecommendation([spokenFor, later, away], 'project-x', [], { allowBusy: true })).toEqual({ id: 'later', label: 'Nearest deadline' });
    // A started project never suggests a busy person.
    expect(fabricatorRecommendation([spokenFor, later], 'project-x')).toBeNull();
    // Someone free still comes first.
    expect(fabricatorRecommendation([later, member({ _id: 'free' })], 'project-x', [], { allowBusy: true })).toEqual({ id: 'free', label: 'Recommended' });
  });
});
