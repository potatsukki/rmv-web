import { ProjectStatus } from '@/lib/constants';
import type { Project } from '@/lib/types';

// Panel note 2026-11-27: the system assigns the lead (a free fabricator, otherwise the one whose
// project has the earliest eligible deadline or reached Quality Check), the lead adds assistants, and the engineer / admin can change it.

type TeamProject = Pick<Project, 'status' | 'fabricationLeadId' | 'fabricationAssistantIds' | 'fabricationAutoAssignedAt'>;
type PersonRef = string | { _id: string; firstName?: string; lastName?: string } | null | undefined;

/** While the team still works on the project: waiting for payment or in fabrication. */
const TEAM_EDITABLE_STATUSES: string[] = [ProjectStatus.PAYMENT_PENDING, ProjectStatus.FABRICATION];

const idOf = (person: PersonRef) => (typeof person === 'string' ? person : person?._id ?? '');

/** The current lead and assistants as ids, to pre-fill Change Team / Add Assistants. */
export function fabricationTeamIds(project: TeamProject | undefined | null) {
  return {
    leadId: idOf(project?.fabricationLeadId),
    assistantIds: (project?.fabricationAssistantIds || []).map(idOf).filter(Boolean),
  };
}

/** The project's own lead fabricator picks the assistants while the team still works on it. */
export function canEditFabricationAssistants(project: TeamProject | undefined | null, userId?: string) {
  return Boolean(
    project && userId
    && fabricationTeamIds(project).leadId === userId
    && TEAM_EDITABLE_STATUSES.includes(project.status),
  );
}

/** The assigned engineer or an admin can change a team that still works on the project. */
export function canChangeFabricationTeam(
  project: TeamProject | undefined | null,
  viewer: { isAssignedEngineer?: boolean; isAdmin?: boolean },
) {
  return Boolean(
    project && (viewer.isAssignedEngineer || viewer.isAdmin)
    && fabricationTeamIds(project).leadId
    && TEAM_EDITABLE_STATUSES.includes(project.status),
  );
}

/** The assign card's text while the project has no lead yet (the paid card's title says "Waiting for a fabricator"). */
export function fabricationTeamWaitingText(paymentVerified: boolean) {
  return paymentVerified
    ? 'This project is in line for the next fabricator. Every fabricator is away or already has a paid project next, so the system assigns a lead as soon as one is free or has no next project: a free fabricator first, otherwise the busy one whose current project has the nearest deadline. You can also choose the team now, even a busy lead: the project then waits for them.'
    : 'A lead is assigned automatically once the required downpayment or full payment is verified: a free fabricator first, otherwise it is reserved for the busy fabricator whose current project has the nearest deadline (it starts on that deadline or at Quality Check). To have a specific fabricator build it, reserve them now, even if they are busy: the project waits for the payment and becomes their next project.';
}

// QA 2026-11-30 (Gene): "pila + ipakita ang posisyon", and a team chosen before the start is a
// reservation that waits for its lead ("isusunod siya pag bayad na").

/** The workshop project a fabricator is on, as the server sends it for the queue. */
export interface QueueProjectInfo {
  projectNumber?: string;
  title?: string;
  currentStage: string | null;
  stageIndex: number;
  stageCount: number;
  estimatedCompletionDate: string | null;
}

const stageText = (stage: string) => stage.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
const dayText = (value: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' }).format(new Date(value));

/** "PRJ-2026-00001, Finishing 5/8, target Dec 3" (parts left out when unknown). */
export function queueProjectText(project: QueueProjectInfo) {
  const parts = [project.projectNumber || project.title || 'their current project'];
  if (project.currentStage && project.stageCount) parts.push(`${stageText(project.currentStage)} ${project.stageIndex}/${project.stageCount}`);
  if (project.estimatedCompletionDate && Number.isFinite(Date.parse(project.estimatedCompletionDate))) {
    parts.push(`target ${dayText(project.estimatedCompletionDate)}`);
  }
  return parts.join(', ');
}

/** The paid waiting card: place in line and who should be free first. */
export function fabricationQueueLines(queue: {
  position: number;
  total: number;
  nextFree: { name: string; canTakeNow: boolean; project: QueueProjectInfo | null } | null;
}) {
  const place = `#${queue.position} in line · ${queue.total} project${queue.total === 1 ? '' : 's'} waiting`;
  const next = !queue.nextFree
    ? 'Every fabricator has a project reserved next or is away right now.'
    : queue.nextFree.canTakeNow
      ? `${queue.nextFree.name} can take a project now; the system assigns them in a moment.`
      : `Next to finish: ${queue.nextFree.name}${queue.nextFree.project ? ` — ${queueProjectText(queue.nextFree.project)}` : ''}`;
  return { place, next };
}

const AWAY_TEXT = { on_leave: 'is on leave', unavailable: 'is marked unavailable', inactive: 'is no longer active' } as const;

/** The Team card line of a project reserved for its lead (Engineer / Admin view). */
export function reservationStatusText(queue: {
  paid: boolean;
  lead: { name: string; availability: 'available' | 'on_leave' | 'unavailable' | 'inactive' };
  position: number | null;
  total: number;
  blocking: QueueProjectInfo | null;
}) {
  const away = queue.lead.availability !== 'available'
    ? ` ${queue.lead.name} ${AWAY_TEXT[queue.lead.availability]}: change the team if it should start sooner.`
    : '';
  if (!queue.paid) {
    return `On hold — waiting for the downpayment or full payment.${queue.blocking
      ? ` Then it waits for ${queue.lead.name}'s ${queueProjectText(queue.blocking)} to reach its target completion date or reach Quality Check.`
      : ''}${away}`;
  }
  if (!queue.blocking) return `Paid — starting with ${queue.lead.name} now.${away}`;
  const place = queue.position ? ` · #${queue.position} of ${queue.lead.name}'s next projects` : '';
  return `Paid — starts when ${queue.lead.name}'s ${queueProjectText(queue.blocking)} reaches its target completion date or reaches Quality Check${place}.${away}`;
}

/**
 * The amber notice in the team form when the save would leave the project on hold: unpaid, or a
 * lead still busy in the workshop. Null when it starts at once (paid, free lead) or on a started project.
 */
export function fabricationOnHoldNotice(options: { started: boolean; paid: boolean; leadName: string; leadBusyOn: string | null }) {
  const { started, paid, leadName, leadBusyOn } = options;
  if (started || !leadName) return null;
  if (!paid && leadBusyOn) {
    return `On hold until the downpayment or full payment is verified and ${leadName}'s ${leadBusyOn} reaches its target completion date or reaches Quality Check. This project is reserved as their next one.`;
  }
  if (!paid) return `On hold until the downpayment or full payment is verified. Then it starts with ${leadName}.`;
  if (leadBusyOn) return `${leadName} is on ${leadBusyOn} in the workshop. This project waits for them and starts when ${leadBusyOn} reaches its target completion date or reaches Quality Check.`;
  return null;
}

/** The lead's own view of a project reserved for them (from their workload row). */
export function leadReservationText(options: { paid: boolean; busyOn: string | null }) {
  if (!options.paid) return 'Reserved for you. It waits for the customer\'s downpayment or full payment.';
  return options.busyOn
    ? `Reserved for you and paid: it is your next project and starts automatically when ${options.busyOn} reaches its target completion date or reaches Quality Check.`
    : 'Reserved for you and paid: it starts now.';
}

/** "Assigned automatically · Nov 27, 3:05 PM" (Manila time), or null when a person chose the team. */
export function autoAssignedLabel(at?: string | null) {
  if (!at) return null;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  const when = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(date);
  return `Assigned automatically · ${when}`;
}

/** "Ana Reyes" for a populated person, '' for a bare id. */
export function personName(person: PersonRef) {
  if (!person || typeof person === 'string') return '';
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim();
}

// QA 2026-11-28: no double assign, realtime. A team form remembers the team it was opened on
// (sent as `expected*`, so the server refuses a save over a newer team). When the live project
// shows another team, the open form reloads it and says so: no browser refresh needed.

export interface FabricationTeamSnapshot {
  leadId: string | null;
  assistantIds: string[];
}

/** The team as the form should remember it (lead null when there is none yet). */
export function fabricationTeamSnapshot(project: TeamProject | undefined | null): FabricationTeamSnapshot {
  const { leadId, assistantIds } = fabricationTeamIds(project);
  return { leadId: leadId || null, assistantIds };
}

/** True when the stored team is not the one the form was opened on (any order of assistants). */
export function teamChangedSince(base: FabricationTeamSnapshot | null, live: FabricationTeamSnapshot) {
  if (!base) return false;
  const before = new Set(base.assistantIds);
  return base.leadId !== live.leadId
    || before.size !== new Set(live.assistantIds).size
    || live.assistantIds.some((id) => !before.has(id));
}

/** The line an open team form shows after the team changed under it. */
export function teamChangeNotice(project: TeamProject | undefined | null, leadName: string) {
  if (!fabricationTeamIds(project).leadId) return 'The team was just changed. The form now shows the latest team.';
  const how = project?.fabricationAutoAssignedAt ? ' automatically' : '';
  return `The team was just changed${how}: the lead is now ${leadName || 'another fabricator'}. The form now shows the latest team.`;
}

/** The line the lead's assistants form shows after someone else changed the assistants. */
export const ASSISTANTS_CHANGED_NOTICE = 'The assistants were just changed. The list now shows the latest team.';
