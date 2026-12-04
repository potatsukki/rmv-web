import { describe, expect, it } from 'vitest';
import {
  ASSISTANTS_CHANGED_NOTICE, autoAssignedLabel, canChangeFabricationTeam, canEditFabricationAssistants, fabricationOnHoldNotice,
  fabricationQueueLines, fabricationTeamIds, fabricationTeamSnapshot, fabricationTeamWaitingText, leadReservationText, personName,
  queueProjectText, reservationStatusText, teamChangedSince, teamChangeNotice,
} from './fabrication-team';
import { ProjectStatus } from '@/lib/constants';

const lead = { _id: 'lead-1', firstName: 'Ana', lastName: 'Reyes' };
const project = (overrides: Record<string, unknown> = {}) => ({
  status: ProjectStatus.FABRICATION,
  fabricationLeadId: lead,
  fabricationAssistantIds: ['assistant-1', { _id: 'assistant-2', firstName: 'Ben', lastName: 'Cruz' }],
  fabricationAutoAssignedAt: null,
  ...overrides,
});

describe('fabrication team (auto-assigned lead, panel note 2026-11-27)', () => {
  it('reads the team as ids for pre-filling the forms', () => {
    expect(fabricationTeamIds(project())).toEqual({ leadId: 'lead-1', assistantIds: ['assistant-1', 'assistant-2'] });
    expect(fabricationTeamIds(project({ fabricationLeadId: undefined, fabricationAssistantIds: [] }))).toEqual({ leadId: '', assistantIds: [] });
  });

  it('lets only the lead pick assistants, while the project waits for payment or is in fabrication', () => {
    expect(canEditFabricationAssistants(project(), 'lead-1')).toBe(true);
    expect(canEditFabricationAssistants(project({ status: ProjectStatus.PAYMENT_PENDING }), 'lead-1')).toBe(true);
    expect(canEditFabricationAssistants(project(), 'assistant-2')).toBe(false);
    expect(canEditFabricationAssistants(project({ status: ProjectStatus.COMPLETED }), 'lead-1')).toBe(false);
    expect(canEditFabricationAssistants(project(), undefined)).toBe(false);
  });

  it('lets the assigned engineer or an admin change a team that still works on the project', () => {
    expect(canChangeFabricationTeam(project(), { isAssignedEngineer: true })).toBe(true);
    expect(canChangeFabricationTeam(project(), { isAdmin: true })).toBe(true);
    expect(canChangeFabricationTeam(project(), {})).toBe(false);
    expect(canChangeFabricationTeam(project({ fabricationLeadId: undefined }), { isAdmin: true })).toBe(false);
    expect(canChangeFabricationTeam(project({ status: ProjectStatus.COMPLETED }), { isAdmin: true })).toBe(false);
  });

  it('explains the automatic assignment on the assign card', () => {
    // The card title already says "Waiting for a fabricator", so the text does not repeat it.
    expect(fabricationTeamWaitingText(true)).toMatch(/^This project is in line for the next fabricator\./);
    expect(fabricationTeamWaitingText(true)).not.toContain('Waiting for a fabricator');
    // QA 2026-12-04: lifecycle only, no due date.
    expect(fabricationTeamWaitingText(true)).toContain('otherwise the assigned fabricator whose current project is furthest along');
    expect(fabricationTeamWaitingText(false)).toContain('reserved for the assigned fabricator whose current project is furthest along (it starts once every item of that project reaches Quality Check)');
    expect(`${fabricationTeamWaitingText(true)} ${fabricationTeamWaitingText(false)}`).not.toMatch(/deadline|target/);
    expect(fabricationTeamWaitingText(false)).toContain('assigned automatically once the required downpayment');
    // QA 2026-11-30: a specific fabricator can be reserved before the start, even a busy one.
    expect(fabricationTeamWaitingText(false)).toContain('reserve them now, even if they are busy');
    expect(fabricationTeamWaitingText(true)).toContain('even a busy lead: the project then waits for them');
  });

  it('labels a lead the system picked with the Manila time, and nothing for a team a person chose', () => {
    expect(autoAssignedLabel('2026-11-27T07:05:00.000Z')).toBe('Assigned automatically · Nov 27, 3:05 PM');
    expect(autoAssignedLabel(null)).toBeNull();
    expect(autoAssignedLabel('not a date')).toBeNull();
  });

  it('names a populated person and leaves bare ids blank', () => {
    expect(personName(lead)).toBe('Ana Reyes');
    expect(personName('lead-1')).toBe('');
  });
});

// QA 2026-11-28: no double assign, realtime (an open form follows the live team).
describe('team form follows the live team', () => {
  it('remembers the team the form opened on, with no lead as null', () => {
    expect(fabricationTeamSnapshot(project())).toEqual({ leadId: 'lead-1', assistantIds: ['assistant-1', 'assistant-2'] });
    expect(fabricationTeamSnapshot(project({ fabricationLeadId: undefined, fabricationAssistantIds: [] })))
      .toEqual({ leadId: null, assistantIds: [] });
  });

  it('sees a new lead or other assistants, but not the same team in another order', () => {
    const base = { leadId: null, assistantIds: [] };
    expect(teamChangedSince(base, { leadId: 'lead-1', assistantIds: [] })).toBe(true);
    expect(teamChangedSince({ leadId: 'lead-1', assistantIds: ['a', 'b'] }, { leadId: 'lead-1', assistantIds: ['b', 'a'] })).toBe(false);
    expect(teamChangedSince({ leadId: 'lead-1', assistantIds: ['a'] }, { leadId: 'lead-1', assistantIds: ['a', 'b'] })).toBe(true);
    expect(teamChangedSince(null, { leadId: 'lead-1', assistantIds: [] })).toBe(false);
  });

  it('says who leads now, and whether the system assigned them', () => {
    expect(teamChangeNotice(project({ fabricationAutoAssignedAt: '2026-11-28T01:00:00Z' }), 'Ana Reyes'))
      .toBe('The team was just changed automatically: the lead is now Ana Reyes. The form now shows the latest team.');
    expect(teamChangeNotice(project(), 'Ana Reyes'))
      .toBe('The team was just changed: the lead is now Ana Reyes. The form now shows the latest team.');
    expect(teamChangeNotice(project({ fabricationLeadId: undefined }), '')).toBe('The team was just changed. The form now shows the latest team.');
    expect(ASSISTANTS_CHANGED_NOTICE).toContain('latest team');
  });
});

// QA 2026-11-30 (Gene): "pila + ipakita ang posisyon"; a reserved lead is waited for ("isusunod siya").
describe('fabrication queue and reserved teams', () => {
  const finishing = { projectNumber: 'PRJ-2026-00001', currentStage: 'finishing', stageIndex: 5, stageCount: 8, progressPercent: 63, estimatedCompletionDate: '2026-12-03T00:00:00Z' };

  it('describes a workshop project by number, lifecycle stage and % (no target date), leaving out what is unknown', () => {
    expect(queueProjectText(finishing)).toBe('PRJ-2026-00001, Finishing (stage 5 of 8), 63% complete');
    // An older server sends no %.
    expect(queueProjectText({ ...finishing, progressPercent: undefined })).toBe('PRJ-2026-00001, Finishing (stage 5 of 8)');
    expect(queueProjectText({ title: 'Gate', currentStage: null, stageIndex: 0, stageCount: 8, estimatedCompletionDate: null })).toBe('Gate');
  });

  it('shows the place in line and who should be free first', () => {
    expect(fabricationQueueLines({ position: 2, total: 3, nextFree: { name: 'Ana Reyes', canTakeNow: false, project: finishing } })).toEqual({
      place: '#2 in line · 3 projects waiting',
      next: 'Next to finish: Ana Reyes — PRJ-2026-00001, Finishing (stage 5 of 8), 63% complete',
    });
    expect(fabricationQueueLines({ position: 1, total: 1, nextFree: { name: 'Ben Cruz', canTakeNow: true, project: null } }).next)
      .toBe('Ben Cruz can take a project now; the system assigns them in a moment.');
    expect(fabricationQueueLines({ position: 1, total: 1, nextFree: null })).toEqual({
      place: '#1 in line · 1 project waiting',
      next: 'Every fabricator has a project reserved next or is away right now.',
    });
  });

  it('says what a reserved project waits for: the payment, then its busy lead', () => {
    const lead = { name: 'Andrew Cruz', availability: 'available' as const };
    expect(reservationStatusText({ paid: false, lead, position: null, total: 0, blocking: null }))
      .toBe('On hold — waiting for the downpayment or full payment.');
    expect(reservationStatusText({ paid: false, lead, position: null, total: 0, blocking: finishing }))
      .toBe("On hold — waiting for the downpayment or full payment. Then it waits until every item of Andrew Cruz's current project reaches Quality Check (PRJ-2026-00001, Finishing (stage 5 of 8), 63% complete).");
    expect(reservationStatusText({ paid: true, lead, position: 1, total: 2, blocking: finishing }))
      .toBe("Paid — starts when every item of Andrew Cruz's current project reaches Quality Check (PRJ-2026-00001, Finishing (stage 5 of 8), 63% complete) · #1 of Andrew Cruz's next projects.");
    expect(reservationStatusText({ paid: true, lead, position: 1, total: 1, blocking: null })).toBe('Paid — starting with Andrew Cruz now.');
    expect(reservationStatusText({ paid: true, lead: { ...lead, availability: 'on_leave' }, position: 1, total: 1, blocking: null }))
      .toBe('Paid — starting with Andrew Cruz now. Andrew Cruz is on leave: change the team if it should start sooner.');
  });

  it('warns in the team form only when the save leaves the project on hold', () => {
    const base = { started: false, paid: true, leadName: 'Andrew Cruz', leadBusyOn: null };
    expect(fabricationOnHoldNotice(base)).toBeNull(); // paid + free lead: starts at once
    expect(fabricationOnHoldNotice({ ...base, leadBusyOn: 'PRJ-2026-00001' }))
      .toBe('Andrew Cruz is on PRJ-2026-00001 in the workshop. This project waits for them and starts when every item of PRJ-2026-00001 reaches Quality Check.');
    expect(fabricationOnHoldNotice({ ...base, paid: false }))
      .toBe('On hold until the downpayment or full payment is verified. Then it starts with Andrew Cruz.');
    expect(fabricationOnHoldNotice({ ...base, paid: false, leadBusyOn: 'PRJ-2026-00001' }))
      .toBe("On hold until the downpayment or full payment is verified and every item of Andrew Cruz's PRJ-2026-00001 reaches Quality Check. This project is reserved as their next one.");
    // A project already in the workshop never takes a busy lead, so there is nothing to hold.
    expect(fabricationOnHoldNotice({ ...base, started: true, leadBusyOn: 'PRJ-2026-00001' })).toBeNull();
  });

  it("tells the reserved lead it is their next project", () => {
    expect(leadReservationText({ paid: false, busyOn: 'PRJ-2026-00001' })).toBe("Reserved for you. It waits for the customer's downpayment or full payment.");
    expect(leadReservationText({ paid: true, busyOn: 'PRJ-2026-00001' }))
      .toBe('Reserved for you and paid: it is your next project and starts automatically when every item of PRJ-2026-00001 reaches Quality Check.');
  });
});
