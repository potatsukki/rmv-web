import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FabricationStaffPicker, STATUS_LABEL, busyElsewhereLabel, crewBusyReason, currentTeamProject, deliveryConflict, effectiveWorkload,
  fabricatorRecommendation, latestTargetFinish, projectPercent, projectTracks, reservationInfo, reservedProjectsLabel, slowestTrack,
  sortForSchedule, targetFinishLabel, teamConflict, teamDisplayStatus, teamPickerSections, trackStageName, workloadWarnings,
} from './FabricationStaffPicker';
import type { FabricationStaffWorkload } from '@/lib/types';

/** Markup without tooltips: what the row shows on screen. */
const visibleText = (html: string) => html.replace(/ title="[^"]*"/g, '');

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
  it('blocks Assigned crew in the installation list; Available and Eligible for assignment stay pickable', () => {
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
    // QA 2026-12-04: only the pill words change in the installation list.
    expect(busyRow).toContain('>Assigned<');
    expect(freeRow).not.toContain('disabled=""');
  });

  it('shows the lifecycle, never the target date, in the default team view', () => {
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff, ariaLabel: 'Fabrication team',
    }));
    // Both still in the workshop: furthest along first (Welding 35%, then not started).
    expect(html.indexOf('Jose Valdez')).toBeLessThan(html.indexOf('Alie Tyson'));
    // 2026-12-05: no section bars in the list.
    expect(html).not.toContain('Not yet eligible · every item must reach Quality Check');
    // 2026-12-05: the bar only; no stage name ("Welding") or "stage 3 of 8" beside it.
    expect(html).toContain('data-stepper="3/8"');
    expect(html).not.toMatch(/stage \d of \d/);
    expect(visibleText(html)).not.toContain('>Welding<');
    expect(html).not.toContain('finishes ~');
    expect(html).not.toContain('Mar 30');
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

  it('is eligible (finishing) when every other team project reached Quality Check', () => {
    const atQc = { ...projectA, nearCompletion: true };
    const crewOnly = { _id: 'project-c', projectNumber: 'PRJ-2026-00003', title: 'Fence', status: 'fabrication', roles: ['delivery_crew' as const] };
    expect(effectiveWorkload(member({ workloadStatus: 'busy', activeProjects: [atQc, crewOnly] }), 'project-x').status).toBe('finishing');
    expect(effectiveWorkload(member({ workloadStatus: 'busy', activeProjects: [atQc, projectB] }), 'project-x').status).toBe('busy');
    // Only delivery crew duty elsewhere: still shown as busy, like before.
    expect(effectiveWorkload(member({ workloadStatus: 'busy', activeProjects: [crewOnly] }), 'project-x').status).toBe('busy');
  });
});

describe('teamConflict (one project in the workshop per fabricator)', () => {
  // QA 2026-12-04 (Jose Valdez: Welding 3/8, target Mar 30 already passed): lifecycle only.
  it('ignores the target completion date: still in Welding stays locked until Quality Check', () => {
    const project = {
      ...projectA, currentStage: 'welding', stageIndex: 3, stageCount: 8,
      estimatedCompletionDate: '2026-03-30T00:00:00+08:00', nearCompletion: false,
    };
    const jose = member({ workloadStatus: 'busy', activeProjects: [project] });
    expect(teamConflict(jose, 'other')).toBe('Still in Welding · can be assigned once it reaches Quality Check');
    expect(teamDisplayStatus(jose, 'other')).toBe('busy');
    expect(fabricatorRecommendation([jose], 'other')).toBeNull();
    expect(teamConflict(member({ activeProjects: [{ ...project, nearCompletion: true }] }), 'other')).toBeNull();
  });

  const crewOnly = { _id: 'project-c', projectNumber: 'PRJ-2026-00003', title: 'Fence', status: 'fabrication', roles: ['delivery_crew' as const] };

  it('blocks a lead or assistant of another project still in the workshop', () => {
    expect(teamConflict(member({ activeProjects: [projectA] }), 'project-x')).toBe('Not started yet · can be assigned once it reaches Quality Check');
    expect(teamConflict(member({ activeProjects: [projectB] }), 'project-x')).toBe('Not started yet · can be assigned once it reaches Quality Check');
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
    expect(teamConflict(member({ activeProjects: [crewHere, next] }), 'project-a')).toBe('Not started yet · can be assigned once it reaches Quality Check');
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

describe('recommendation (QA 2026-12-04: "Recommended" only for someone available)', () => {
  const atQualityCheck = {
    ...projectA, currentStage: 'quality_check', stageIndex: 6, stageCount: 8, progressPercent: 75, nearCompletion: true,
    estimatedCompletionDate: '2026-11-22T09:00:00.000Z',
  };
  const atWelding = { ...projectA, _id: 'project-w', projectNumber: 'PRJ-2026-00009', currentStage: 'welding', stageIndex: 3, stageCount: 8, nearCompletion: false };

  it('recommends someone free now, and no badge for anyone else (no Nearest completion / deadline / Highest progress)', () => {
    const eligible = member({ _id: 'eligible', workloadStatus: 'busy', activeProjects: [atQualityCheck] });
    const welding = member({ _id: 'welding', workloadStatus: 'busy', activeProjects: [atWelding] });
    const free = member({ _id: 'free' });
    const away = member({ _id: 'away', workloadStatus: 'on_leave' });

    expect(fabricatorRecommendation([free, eligible, welding], 'project-x')).toEqual({ id: 'free', label: 'Recommended' });
    expect(fabricatorRecommendation([eligible, welding, away], 'project-x')).toBeNull();
    expect(fabricatorRecommendation([free, eligible], 'project-x', ['free'])).toBeNull();
    expect(fabricatorRecommendation([away], 'project-x')).toBeNull();
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [eligible, welding], ariaLabel: 'Lead', recommendation: fabricatorRecommendation([eligible, welding], 'project-x'),
    }));
    for (const badge of ['Nearest completion', 'Nearest deadline', 'Highest progress', 'Recommended']) expect(html).not.toContain(badge);
  });

  it('never puts the badge on a row that cannot be picked', () => {
    const welding = member({ _id: 'welding', workloadStatus: 'busy', activeProjects: [atWelding] });
    const waitingForPayment = member({ _id: 'payment', workloadStatus: 'busy', activeProjects: [projectB] });
    expect(fabricatorRecommendation([welding, waitingForPayment], 'project-x')).toBeNull();
    // The team being changed does not count against its own members.
    expect(fabricatorRecommendation([welding], 'project-w')).toEqual({ id: 'welding', label: 'Recommended' });
  });
});

// QA 2026-12-04: lifecycle only, one project at a time, one % per person, a stepper per item.
describe('team picker lifecycle rows', () => {
  const shop = { status: 'fabrication', deliveryType: 'shop_fabricated' };
  const track = (title: string | null, currentStage: string, stageIndex: number, stageCount = 8) => ({ itemId: title, title, currentStage, stageIndex, stageCount });
  const twoItems = (gate: ReturnType<typeof track>) => ({
    ...projectA, ...shop, roles: ['lead' as const], currentStage: gate.currentStage, stageIndex: gate.stageIndex, stageCount: 8,
    tracks: [track('Railings', 'quality_check', 6), gate],
    nearCompletion: gate.stageIndex >= 6,
  });

  it('labels the statuses formally, never with a lifecycle stage', () => {
    expect(STATUS_LABEL.finishing).toBe('Eligible for assignment');
    expect(STATUS_LABEL.busy).toBe('Assigned');
    expect(STATUS_LABEL.available).toBe('Available');
  });

  it('needs EVERY item at Quality Check ("parehas na stage 6"): one % covers all items', () => {
    const mark = member({ _id: 'mark', firstName: 'Mark', lastName: 'Lim', workloadStatus: 'busy', activeProjects: [twoItems(track('Gate', 'welding', 3))] });
    expect(teamDisplayStatus(mark, 'project-x')).toBe('busy');
    expect(teamConflict(mark, 'project-x')).toBe('Gate still in Welding · can be assigned once it reaches Quality Check');
    expect(projectPercent(currentTeamProject(mark, 'project-x')!)).toBe(55);

    const both = member({ _id: 'both', workloadStatus: 'busy', activeProjects: [twoItems(track('Gate', 'quality_check', 6))] });
    expect(teamDisplayStatus(both, 'project-x')).toBe('finishing');
    expect(teamConflict(both, 'project-x')).toBeNull();
    expect(projectPercent(currentTeamProject(both, 'project-x')!)).toBe(75);

    const doneBoth = { ...twoItems(track('Gate', 'done', 8)), tracks: [track('Railings', 'done', 8), track('Gate', 'done', 8)] };
    expect(projectPercent(doneBoth)).toBe(100);
    // The server's own % wins when it sends one.
    expect(projectPercent({ ...doneBoth, averagePercent: 88 })).toBe(88);
  });

  it('names how many items still hold the project, or that it has not started', () => {
    const notYet = { ...twoItems(track('Gate', 'welding', 3)), tracks: [track('Railings', 'cutting', 2), track('Gate', 'welding', 3)] };
    expect(teamConflict(member({ activeProjects: [notYet] }), 'project-x')).toBe('2 items not yet at Quality Check · can be assigned once every item reaches Quality Check');
    const fresh = { ...notYet, tracks: [track('Railings', 'material_prep', 0), track('Gate', 'material_prep', 0)] };
    expect(teamConflict(member({ activeProjects: [fresh] }), 'project-x')).toBe('Not started yet · can be assigned once every item reaches Quality Check');
  });

  it('reads the on-site lifecycle: Quality Check is stage 4 of 6', () => {
    const onSite = { ...projectA, status: 'fabrication', deliveryType: 'on_site_installation', tracks: [track(null, 'quality_check', 4, 6)], nearCompletion: true };
    expect(trackStageName(projectTracks(onSite)[0]!, 'on_site_installation')).toBe('Quality Check');
    expect(trackStageName(track(null, 'fabrication', 1, 6), 'on_site_installation')).toBe('Preparing Materials');
    expect(teamDisplayStatus(member({ activeProjects: [onSite] }), 'project-x')).toBe('finishing');
    expect(teamConflict(member({ activeProjects: [{ ...onSite, tracks: [track(null, 'finishing', 3, 6)], nearCompletion: false }] }), 'project-x'))
      .toBe('Still in Finishing · can be assigned once it reaches Quality Check');
  });

  it('reads an older server (no tracks) as one track from the slowest stage', () => {
    expect(projectTracks({ ...projectA, currentStage: 'welding', stageIndex: 3, stageCount: 8 }))
      .toEqual([{ itemId: null, title: null, currentStage: 'welding', stageIndex: 3, stageCount: 8 }]);
    expect(projectPercent({ ...projectA, currentStage: 'welding', stageIndex: 3, stageCount: 8 })).toBe(35);
  });

  it('reads fixed milestones (QC = 75% on both lifecycles); items sharing the project-level update count once', () => {
    const onSite = { ...projectA, status: 'fabrication', deliveryType: 'on_site_installation', tracks: [track(null, 'quality_check', 4, 6)], nearCompletion: true };
    expect(projectPercent(onSite)).toBe(75);
    expect(projectPercent({ ...onSite, tracks: [track(null, 'installation', 5, 6)] })).toBe(90);
    expect(projectPercent({ ...onSite, tracks: [track(null, 'welding_assembly', 2, 6)] })).toBe(40);
    // Railings Done (own update); Gate + Grill read the project-level Welding once: (100 + 35) / 2.
    const shared = {
      ...projectA, ...shop, tracks: [
        { ...track('Railings', 'done', 8), progressPercent: 100, shared: false },
        { ...track('Gate', 'welding', 3), progressPercent: 35, shared: true },
        { ...track('Grill', 'welding', 3), progressPercent: 35, shared: true },
      ],
    };
    expect(projectPercent(shared)).toBe(68);
    // Never 100 until every item is Done.
    expect(projectPercent({ ...shared, tracks: [...Array(199)].map(() => track(null, 'done', 8)).concat(track(null, 'ready_for_delivery', 7)) })).toBe(99);
  });

  it('picks the slowest item for the one bar (first one on a tie)', () => {
    const railings = track('Railings', 'quality_check', 6);
    const gate = track('Gate', 'welding', 3);
    const fence = track('Fence', 'welding', 3);
    expect(slowestTrack([railings, gate, fence])).toBe(gate);
    expect(slowestTrack([railings])).toBe(railings);
    expect(slowestTrack([])).toBeUndefined();
  });

  it('shows Lead / Assistant, one %, and one bar for the project (2026-12-05)', () => {
    const mark = member({ _id: 'mark', firstName: 'Mark', lastName: 'Lim', workloadStatus: 'busy', activeProjects: [twoItems(track('Gate', 'welding', 3))] });
    const alec = member({
      _id: 'alec', firstName: 'Alec', lastName: 'Cruz', workloadStatus: 'busy',
      activeProjects: [{ ...projectB, ...shop, roles: ['assistant' as const], tracks: [track('Sink', 'quality_check', 6)], nearCompletion: true }],
    });
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [mark, alec], ariaLabel: 'Lead', mode: 'single', onToggle: () => {}, currentProjectId: 'project-x',
      getBlockedReason: (row: FabricationStaffWorkload) => teamConflict(row, 'project-x'),
    }));
    const rows = html.split('<button').slice(1);
    const markRow = rows.find((row) => row.includes('Mark Lim'))!;
    const alecRow = rows.find((row) => row.includes('Alec Cruz'))!;

    expect(markRow).toContain('>Lead<');
    expect(markRow).toContain('55% complete');
    // 2026-12-05: one bar for the project, following the slowest item (Gate, Welding), no item titles.
    expect(markRow).not.toContain('>Railings<');
    expect(markRow).not.toContain('>Gate<');
    expect(markRow.match(/data-stepper=/g)).toHaveLength(1);
    expect(markRow).toContain('data-stepper="3/8"');
    expect(markRow).not.toContain('>Welding<');
    expect(markRow).not.toContain('>Quality Check<');
    expect(visibleText(markRow)).not.toContain('2 items');
    expect(markRow).not.toMatch(/stage \d of \d/);
    // One solid line (no stage segments), filled to the project's % (55); amber while locked.
    expect(markRow).toContain('data-fill="55"');
    expect(markRow.match(/data-bar-fill/g)).toHaveLength(1);
    expect(markRow).toMatch(/data-bar-fill="true" style="width:55%"[^>]*bg-amber-500/);
    expect(markRow).not.toContain('bg-emerald-500');
    expect(markRow).not.toContain('data-segment-fill');
    // No lock warning on screen; the row stays locked and says why only on hover.
    expect(visibleText(markRow)).not.toContain('can be assigned once');
    expect(markRow).toContain('title="Gate still in Welding · can be assigned once it reaches Quality Check"');
    expect(markRow).toContain('disabled=""');
    expect(markRow).toContain('>Assigned<');

    expect(alecRow).toContain('>Assistant<');
    expect(alecRow).toContain('75% complete');
    expect(alecRow).not.toContain('>Sink<');
    expect(alecRow).not.toContain('>Quality Check<');
    // Quality Check = 75% on both lifecycles: three quarters of the one line, green.
    expect(alecRow).toContain('data-fill="75"');
    expect(alecRow.match(/data-bar-fill/g)).toHaveLength(1);
    expect(alecRow).toMatch(/data-bar-fill="true" style="width:75%"[^>]*bg-emerald-500/);
    expect(alecRow).toContain('>Eligible for assignment<');
    expect(alecRow).not.toContain('disabled=""');

    expect(html).not.toContain('items at Quality Check or later');
    expect(html).not.toContain('next:');
  });

  it('shows a free fabricator as Available + Recommended with no stepper, and older projects in one line', () => {
    const paolo = member({ _id: 'paolo', firstName: 'Paolo', lastName: 'Santos' });
    const crewOnly = member({
      _id: 'crew', firstName: 'Rey', lastName: 'Dela Cruz', workloadStatus: 'busy',
      activeProjects: [{ _id: 'project-c', projectNumber: 'PRJ-2026-00003', title: 'Fence', status: 'fabrication', roles: ['delivery_crew' as const] }],
    });
    const andrew = member({
      _id: 'andrew', firstName: 'Andrew', lastName: 'Cruz', workloadStatus: 'busy',
      activeProjects: [
        { ...projectA, _id: 'old', ...shop, tracks: [track(null, 'done', 8)], nearCompletion: true },
        { ...projectA, _id: 'now', projectNumber: 'PRJ-2026-00020', ...shop, tracks: [track(null, 'ready_for_delivery', 7)], nearCompletion: true },
      ],
    });
    expect(currentTeamProject(andrew)?._id).toBe('now');
    expect(teamDisplayStatus(crewOnly)).toBe('available');
    const staffList = [paolo, crewOnly, andrew];
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: staffList, ariaLabel: 'Lead', mode: 'single', onToggle: () => {}, recommendation: fabricatorRecommendation(staffList),
    }));
    const rows = html.split('<button').slice(1);
    const paoloRow = rows.find((row) => row.includes('Paolo Santos'))!;
    expect(paoloRow).toContain('No active project');
    expect(paoloRow).toContain('>Available<');
    expect(paoloRow).toContain('>Recommended<');
    expect(paoloRow).not.toContain('data-stepper');
    expect(paoloRow).not.toContain('% complete');
    expect(rows.find((row) => row.includes('Rey Dela Cruz'))).toContain('Delivery crew · PRJ-2026-00003');
    const andrewRow = rows.find((row) => row.includes('Andrew Cruz'))!;
    expect(andrewRow).toContain('PRJ-2026-00020');
    expect(andrewRow).toContain('90% complete');
    expect(andrewRow).toContain('+1 earlier project at Quality Check or later');
  });

  it('lists Eligible for assignment (free first, then furthest along), then Not yet eligible, then away', () => {
    const withTrack = (id: string, stage: string, index: number, near: boolean, extra: Partial<FabricationStaffWorkload> = {}) => member({
      _id: id, workloadStatus: 'busy',
      activeProjects: [{ ...projectA, _id: `p-${id}`, ...shop, tracks: [track(null, stage, index)], nearCompletion: near }],
      ...extra,
    });
    const staffList = [
      withTrack('qc', 'quality_check', 6, true),
      withTrack('weld', 'welding', 3, false),
      member({ _id: 'leave', workloadStatus: 'on_leave' }),
      withTrack('rfd', 'ready_for_delivery', 7, true),
      withTrack('cut', 'cutting', 2, false),
      member({ _id: 'free' }),
    ];
    expect(teamPickerSections(staffList, 'project-x').map((section) => [section.title, section.members.map((row) => row._id)])).toEqual([
      ['Eligible for assignment', ['free', 'rfd', 'qc']],
      ['Not yet eligible · every item must reach Quality Check', ['weld', 'cut']],
      ['On leave or unavailable', ['leave']],
    ]);
    const html = renderToStaticMarkup(createElement(FabricationStaffPicker, { staff: staffList, ariaLabel: 'Lead', currentProjectId: 'project-x' }));
    // 2026-12-05: same order, but no section bars.
    expect(html).not.toContain('Eligible for assignment · ');
    expect(html).not.toContain('Not yet eligible · ');
    expect(html).not.toContain('On leave or unavailable · ');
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

  it('has no warning for someone eligible for assignment (their project reached Quality Check)', () => {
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
    expect(reservationInfo(andrew, 'project-x')).toBe('Assigned to PRJ-2026-00001 · this project waits for them');
    expect(reservationInfo(member({ activeProjects: [{ ...projectA, nearCompletion: true }] }), 'project-x')).toBeNull();
    expect(reservationInfo(member({}), 'project-x')).toBeNull();
  });

  it('lists the projects already reserved for them, except this one', () => {
    expect(reservedProjectsLabel(andrew, 'project-x')).toBe('Next: PRJ-2026-00012 (paid) · PRJ-2026-00015 (waiting for payment, Assistant)');
    expect(reservedProjectsLabel(andrew, 'reserved-1')).toBe('Next: PRJ-2026-00015 (waiting for payment, Assistant)');
    expect(reservedProjectsLabel(member({}), 'project-x')).toBeNull();
  });

  it('keeps the busy lead selectable (note on hover only), while the started-project picker still locks them', () => {
    const reservable = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [andrew], ariaLabel: 'Lead fabricator', mode: 'single', onToggle: () => {}, currentProjectId: 'project-x',
      getBlockedReason: () => null, getInfo: (row) => reservationInfo(row, 'project-x'),
    }));
    expect(reservable).toContain('aria-disabled="false"');
    // 2026-12-05: no "this project waits for them" line on screen; it stays as the row tooltip.
    expect(reservable).toContain('title="Assigned to PRJ-2026-00001 · this project waits for them"');
    expect(visibleText(reservable)).not.toContain('this project waits for them');
    expect(reservable).toContain('Next: PRJ-2026-00012 (paid)');

    const locked = renderToStaticMarkup(createElement(FabricationStaffPicker, {
      staff: [andrew], ariaLabel: 'Lead fabricator', mode: 'single', onToggle: () => {}, currentProjectId: 'project-x',
      getBlockedReason: (row) => teamConflict(row, 'project-x'), getInfo: (row) => reservationInfo(row, 'project-x'),
    }));
    expect(locked).toContain('aria-disabled="true" disabled=""');
    expect(locked).toContain('title="Still in Welding · can be assigned once it reaches Quality Check"');
    expect(visibleText(locked)).not.toContain('Still in Welding');
    // A lock wins over the note: the row never says both.
    expect(locked).not.toContain('this project waits for them');
  });

  it('never badges a busy lead, even before the start; someone free is still Recommended', () => {
    const spokenFor = member({ ...andrew, _id: 'spoken', hasPaidReservation: true });
    const later = member({ _id: 'later', workloadStatus: 'busy', activeProjects: [{ ...projectA, _id: 'p-l' }] });
    const away = member({ _id: 'away', workloadStatus: 'on_leave' });
    expect(fabricatorRecommendation([spokenFor, later, away], 'project-x')).toBeNull();
    expect(fabricatorRecommendation([later, member({ _id: 'free' })], 'project-x')).toEqual({ id: 'free', label: 'Recommended' });
  });
});

// QA 2026-12-06: once chosen, the team picker shows only the chosen people; a click opens the list.
describe('collapsible team picker', () => {
  const staff = [
    member({ _id: 'ana', firstName: 'Ana', lastName: 'Reyes' }),
    member({ _id: 'ben', firstName: 'Ben', lastName: 'Cruz' }),
    member({ _id: 'cara', firstName: 'Cara', lastName: 'Lim' }),
  ];
  const render = (props: Partial<Parameters<typeof FabricationStaffPicker>[0]>) => renderToStaticMarkup(createElement(FabricationStaffPicker, {
    staff, ariaLabel: 'Lead fabricator', mode: 'single', onToggle: () => {}, currentProjectId: 'project-x', collapsible: true, ...props,
  }));

  it('shows only the chosen lead with Change, not the other rows', () => {
    const html = render({ selectedIds: ['ben'] });
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Ben Cruz');
    expect(html).not.toContain('Ana Reyes');
    expect(html).not.toContain('Cara Lim');
    expect(html).toContain('Change');
    expect(html).not.toContain('role="radiogroup"');
  });

  it('opens the full list when nobody is chosen (or the chosen one is not listed)', () => {
    for (const selectedIds of [[], ['someone-else']]) {
      const html = render({ selectedIds });
      expect(html).toContain('role="radiogroup"');
      expect(html).toContain('Ana Reyes');
      expect(html).toContain('Cara Lim');
      expect(html).not.toContain('aria-expanded');
    }
  });

  it('shows every chosen assistant with Add or remove; an open assistant list has Done', () => {
    const closed = render({ ariaLabel: 'Assistant fabricators', mode: 'multi', selectedIds: ['ana', 'cara'] });
    expect(closed).toContain('Ana Reyes');
    expect(closed).toContain('Cara Lim');
    expect(closed).not.toContain('Ben Cruz');
    expect(closed).toContain('Add or remove');
    const open = render({ ariaLabel: 'Assistant fabricators', mode: 'multi', selectedIds: [] });
    expect(open).toContain('role="group"');
    expect(open).toContain('>Done</button>');
  });

  it('leaves non-collapsible pickers as a full list', () => {
    const html = render({ collapsible: false, selectedIds: ['ben'] });
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('Ana Reyes');
    expect(html).not.toContain('Done');
    expect(html).not.toContain('aria-expanded');
  });
});
