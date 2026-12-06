import { useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Clock, Loader2, Lock } from 'lucide-react';

import { cn } from '@/lib/utils';
import { FabricationStatus } from '@/lib/constants';
import type { FabricationStaffWorkload, FabricationWorkloadStatus, FabricationWorkloadTrack } from '@/lib/types';
import { formatDeliveryDay, manilaToday } from '@/lib/delivery-schedule';
import { getFabricationStepMarkers, ON_SITE_INSTALLATION_STEP_MARKERS, SHOP_FABRICATION_STEP_MARKERS, type FabricationStepMarker } from '@/lib/fabrication-stages';
import { fabricationStagePercent, overallFabricationPercent } from '@/lib/fabrication-progress';
import { serverNow } from '@/lib/server-clock';

/**
 * `finishing`: every item of every team project reached Quality Check, so they can take this one.
 * Lifecycle only (QA 2026-12-04): the engineer's target date no longer makes anyone eligible.
 */
export type FabricationDisplayStatus = FabricationWorkloadStatus | 'finishing';

// QA 2026-12-04: formal words, not the lifecycle stage ("Finishing soon" sounded like a push).
export const STATUS_LABEL: Record<FabricationDisplayStatus, string> = {
  available: 'Available',
  finishing: 'Eligible for assignment',
  busy: 'Assigned',
  on_leave: 'On leave',
  unavailable: 'Unavailable',
};

const STATUS_CLASS: Record<FabricationDisplayStatus, string> = {
  available: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300',
  finishing: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200',
  busy: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200',
  on_leave: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300',
  unavailable: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

const ROLE_LABEL = { lead: 'Lead', assistant: 'Assistant', delivery_crew: 'Delivery crew' } as const;

type WorkloadProject = FabricationStaffWorkload['activeProjects'][number];

const isTeamProject = (project: WorkloadProject) => project.roles.some((role) => role === 'lead' || role === 'assistant');

function projectCountLabel(count: number) {
  return `${count} active project${count === 1 ? '' : 's'}`;
}

/**
 * A person's load without the project being assigned, so re-opening this project's own team
 * never shows its members as busy because of it. On Leave / Unavailable always stays. Someone
 * whose every team project has every item at Quality Check or later can take this project.
 */
export function effectiveWorkload(member: FabricationStaffWorkload, currentProjectId?: string): {
  status: FabricationDisplayStatus;
  projects: WorkloadProject[];
} {
  const projects = member.activeProjects.filter((project) => project._id !== currentProjectId);
  if (member.workloadStatus === 'on_leave' || member.workloadStatus === 'unavailable') {
    return { status: member.workloadStatus, projects };
  }
  if (projects.length === 0) return { status: 'available', projects };
  const teamProjects = projects.filter(isTeamProject);
  const finishing = teamProjects.length > 0 && teamProjects.every((project) => project.nearCompletion);
  return { status: finishing ? 'finishing' : 'busy', projects };
}

/** Latest valid target among the person's other projects, for the schedule list only. */
export function latestTargetFinish(member: FabricationStaffWorkload, currentProjectId?: string): string | null {
  let latest: string | null = null;
  let latestTime = Number.NEGATIVE_INFINITY;
  for (const project of effectiveWorkload(member, currentProjectId).projects) {
    const date = project.estimatedCompletionDate;
    if (!date) continue;
    const time = Date.parse(date);
    if (Number.isFinite(time) && time > latestTime) {
      latest = date;
      latestTime = time;
    }
  }
  return latest;
}

/** Presentation order only: free, latest target first, undated, then away. Keep ties stable. */
export function sortForSchedule(members: FabricationStaffWorkload[], currentProjectId?: string): FabricationStaffWorkload[] {
  return members.map((member, index) => {
    const { status } = effectiveWorkload(member, currentProjectId);
    const target = latestTargetFinish(member, currentProjectId);
    const group = status === 'on_leave' || status === 'unavailable' ? 3
      : status === 'available' ? 0 : target ? 1 : 2;
    return { member, index, group, time: target ? Date.parse(target) : 0 };
  }).sort((a, b) => a.group - b.group || (a.group === 1 ? b.time - a.time : 0) || a.index - b.index)
    .map(({ member }) => member);
}

/** Full Manila date and overdue flag; unknown targets stay unknown rather than breaking the list. */
export function targetFinishLabel(date: string | null | undefined, today: string): { text: string; pastTarget: boolean } {
  if (!date || !Number.isFinite(Date.parse(date))) return { text: 'Target finish: Not set', pastTarget: false };
  const day = manilaToday(new Date(date));
  return { text: `Target finish: ${formatDeliveryDay(day)}`, pastTarget: day < today };
}

/** Another project this person leads / assists that is still in the workshop (not yet at Quality Check). */
function workshopProjectElsewhere(member: FabricationStaffWorkload, currentProjectId?: string) {
  return member.activeProjects.find((item) => item._id !== currentProjectId
    && !item.nearCompletion
    && isTeamProject(item));
}

// ── Lifecycle of the project a person is on (QA 2026-12-04: lifecycle only, one project at a time) ──

const stageLabel = (stage: string) => stage.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());

/** Stage number of Quality Check in this lifecycle (shop 6 of 8, on-site 4 of 6). */
function qualityCheckStage(markers: FabricationStepMarker[]) {
  return markers.findIndex((marker) => marker.key === FabricationStatus.QUALITY_CHECK) + 1;
}

/** One lifecycle per item; an older server sends only the slowest stage, read as one track. */
export function projectTracks(project: WorkloadProject): FabricationWorkloadTrack[] {
  if (project.tracks?.length) return project.tracks;
  const markers = getFabricationStepMarkers(project.deliveryType);
  return [{
    itemId: null,
    title: null,
    currentStage: project.currentStage ?? null,
    stageIndex: project.stageIndex ?? 0,
    stageCount: project.stageCount || markers.length,
  }];
}

/** "Quality Check", or "Not started yet" before the first stage. */
export function trackStageName(track: FabricationWorkloadTrack, deliveryType?: string | null) {
  if (!track.stageIndex) return 'Not started yet';
  return getFabricationStepMarkers(deliveryType)[track.stageIndex - 1]?.label
    ?? (track.currentStage ? stageLabel(track.currentStage) : `Stage ${track.stageIndex}`);
}

/** A track's fixed stage percent (QC = 75 on both lifecycles); an older server sends only the stage. */
function trackPercent(track: FabricationWorkloadTrack, deliveryType?: string | null) {
  if (typeof track.progressPercent === 'number') return track.progressPercent;
  const stage = track.currentStage ?? getFabricationStepMarkers(deliveryType)[track.stageIndex - 1]?.key;
  return track.stageIndex ? fabricationStagePercent(stage, deliveryType) : 0;
}

/** One % for the whole project: the items' stage percents averaged (shared track once; 100 only when all Done). */
export function projectPercent(project: WorkloadProject) {
  if (typeof project.averagePercent === 'number') return project.averagePercent;
  return overallFabricationPercent(projectTracks(project).map((track) => ({
    progressPercent: trackPercent(track, project.deliveryType),
    shared: track.shared,
  })));
}

/**
 * The one lead / assistant project a person is on now (this project left out): the one with an
 * item not yet at Quality Check, else the newest. Delivery crew duty and reservations are not it.
 */
export function currentTeamProject(member: FabricationStaffWorkload, currentProjectId?: string): WorkloadProject | null {
  const team = effectiveWorkload(member, currentProjectId).projects.filter(isTeamProject);
  return team.find((project) => !project.nearCompletion) ?? team[team.length - 1] ?? null;
}

/**
 * Status in the team pickers: Available (no lead / assistant project; crew duty does not count),
 * Eligible for assignment (every item of it at Quality Check or later), else Assigned.
 */
export function teamDisplayStatus(member: FabricationStaffWorkload, currentProjectId?: string): FabricationDisplayStatus {
  if (member.workloadStatus === 'on_leave' || member.workloadStatus === 'unavailable') return member.workloadStatus;
  const team = effectiveWorkload(member, currentProjectId).projects.filter(isTeamProject);
  if (!team.length) return 'available';
  return team.every((project) => project.nearCompletion) ? 'finishing' : 'busy';
}

/** What keeps the project in the workshop, e.g. "Gate still in Welding · can be assigned once it reaches Quality Check". */
function notYetAtQualityCheckText(project: WorkloadProject) {
  const tracks = projectTracks(project);
  const markers = getFabricationStepMarkers(project.deliveryType);
  const qc = qualityCheckStage(markers);
  const waiting = tracks.filter((track) => track.stageIndex < qc);
  if (waiting.length > 1) {
    return waiting.every((track) => !track.stageIndex)
      ? 'Not started yet · can be assigned once every item reaches Quality Check'
      : `${waiting.length} items not yet at Quality Check · can be assigned once every item reaches Quality Check`;
  }
  const [track] = waiting;
  if (!track) return 'Not yet at Quality Check · can be assigned once every item reaches Quality Check';
  const where = track.stageIndex ? `still in ${trackStageName(track, project.deliveryType)}` : 'not started yet';
  if (tracks.length === 1) return `${where[0]!.toUpperCase()}${where.slice(1)} · can be assigned once it reaches Quality Check`;
  return `${track.title || '1 item'} ${where} · can be assigned once it reaches Quality Check`;
}

/**
 * Lead / assistant on another project still in the workshop. A fabricator works on one project in
 * the workshop at a time, so the team picker blocks them until EVERY item of that project reaches
 * Quality Check (lifecycle only; the target date does not count). Being on another delivery crew
 * does not count. (An older server sends no nearCompletion: blocked.)
 * Someone already on THIS project's team is never blocked: keeping them adds no project to their
 * load, even if they already took the next one (QA 2026-11-28, Change Team of an older project).
 */
export function teamConflict(member: FabricationStaffWorkload, currentProjectId?: string): string | null {
  if (currentProjectId && member.activeProjects.some((item) => item._id === currentProjectId && isTeamProject(item))) {
    return null;
  }
  const project = workshopProjectElsewhere(member, currentProjectId);
  return project ? notYetAtQualityCheckText(project) : null;
}

/** The project (number or title) a person is still on in the workshop elsewhere, or null. */
export function busyElsewhereLabel(member: FabricationStaffWorkload, currentProjectId?: string): string | null {
  const project = workshopProjectElsewhere(member, currentProjectId);
  return project ? project.projectNumber || project.title : null;
}

/**
 * Lead of a project not started yet (QA 2026-11-30): someone busy in the workshop can still be
 * picked. The project is reserved for them: it waits and becomes their next project.
 */
export function reservationInfo(member: FabricationStaffWorkload, currentProjectId?: string): string | null {
  const busyOn = busyElsewhereLabel(member, currentProjectId);
  return busyOn ? `Assigned to ${busyOn} · this project waits for them` : null;
}

/** Projects already reserved for this person (not load), e.g. "Next: PRJ-…-00012 (paid) · PRJ-…-00015 (waiting for payment)". */
export function reservedProjectsLabel(member: FabricationStaffWorkload, currentProjectId?: string): string | null {
  const reserved = (member.reservedProjects || []).filter((project) => project._id !== currentProjectId);
  if (!reserved.length) return null;
  return `Next: ${reserved.map((project) => `${project.projectNumber || project.title} (${[
    project.paid ? 'paid' : 'waiting for payment',
    project.role === 'assistant' ? 'Assistant' : null,
  ].filter(Boolean).join(', ')})`).join(' · ')}`;
}

/**
 * "Recommended" only for someone available now (no lead / assistant project; QA 2026-12-04: no
 * "Nearest completion" / "Nearest deadline" / "Highest progress" badges). The server lists the
 * staff free first. Nobody available → no badge.
 */
export function fabricatorRecommendation(
  staff: FabricationStaffWorkload[] | undefined,
  currentProjectId?: string,
  excludeIds: string[] = [],
): { id: string; label: string } | null {
  const free = (staff || []).find((member) => !excludeIds.includes(member._id)
    && teamDisplayStatus(member, currentProjectId) === 'available');
  return free ? { id: free._id, label: 'Recommended' } : null;
}

/** Already out on another project's delivery / installation that day (a delivery takes the whole day). */
export function deliveryConflict(member: FabricationStaffWorkload, date: string, currentProjectId?: string): string | null {
  if (!date) return null;
  const other = (member.deliveryDates || []).find((item) => item.date === date && item.projectId !== currentProjectId);
  return other ? `Delivery that day (${other.projectNumber || 'another project'})` : null;
}

/**
 * Installation crew (QA 2026-12-03, "not clickable dapat ang mga busy"): someone shown Assigned
 * (still on another active project) can't be picked. Eligible for assignment / Available stay pickable.
 */
export function crewBusyReason(member: FabricationStaffWorkload, currentProjectId?: string): string | null {
  const { status, projects } = effectiveWorkload(member, currentProjectId);
  const [project] = projects;
  if (status !== 'busy' || !project) return null;
  return `Busy on ${project.projectNumber || project.title}${projects.length > 1 ? ` +${projects.length - 1} more` : ''}`;
}

/**
 * One line per selected person who is not simply available. Assigning them is still allowed.
 * `skipBusyIds`: busy people the form explains itself (a reserved lead's on-hold notice).
 */
export function workloadWarnings(
  staff: FabricationStaffWorkload[] | undefined,
  selectedIds: string[],
  currentProjectId?: string,
  skipBusyIds: string[] = [],
): string[] {
  return (staff || [])
    .filter((member) => selectedIds.includes(member._id))
    .flatMap((member) => {
      const { status, projects } = effectiveWorkload(member, currentProjectId);
      const name = `${member.firstName} ${member.lastName}`.trim();
      if (status === 'on_leave') return [`${name} is on leave.`];
      if (status === 'unavailable') return [`${name} is marked unavailable.`];
      if (status === 'busy' && !skipBusyIds.includes(member._id)) return [`${name} already has ${projectCountLabel(projects.length)}.`];
      return [];
    });
}

const ROLE_TAG_CLASS = {
  lead: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-500/40 dark:bg-violet-500/10 dark:text-violet-200',
  assistant: 'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-500/40 dark:bg-cyan-500/10 dark:text-cyan-200',
} as const;

/** The item furthest from done (lowest stage); ties keep the first. The project's one bar follows it. */
export function slowestTrack(tracks: FabricationWorkloadTrack[]): FabricationWorkloadTrack | undefined {
  return tracks.reduce<FabricationWorkloadTrack | undefined>(
    (slowest, track) => (!slowest || track.stageIndex < slowest.stageIndex ? track : slowest),
    undefined,
  );
}

/**
 * The project's progress as ONE solid line (2026-12-05: "dapat isang line", no stage segments and no
 * stage name or numbers beside it), filled to the project's overall % (green once the person is
 * eligible, amber while locked). The stage name (tooltip / aria-label) follows the slowest item.
 */
export function LifecycleStepper({ track, deliveryType, eligible, percent }: {
  track: FabricationWorkloadTrack;
  deliveryType?: string | null;
  eligible: boolean;
  /** The project's overall % (projectPercent). */
  percent: number;
}) {
  const count = track.stageCount || getFabricationStepMarkers(deliveryType).length;
  const label = `${trackStageName(track, deliveryType)}, ${percent}% complete`;
  return (
    <span className="flex items-center">
      <span
        className="relative block h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-[#e1e1e6] dark:bg-slate-700 sm:w-28"
        data-stepper={`${track.stageIndex}/${count}`}
        data-fill={percent}
        title={label}
        aria-label={`Lifecycle: ${label}`}
        role="img"
      >
        {percent > 0 && (
          <span
            data-bar-fill
            style={{ width: `${Math.min(percent, 100)}%` }}
            className={cn('absolute inset-y-0 left-0 rounded-full', eligible ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-amber-500 dark:bg-amber-400')}
          />
        )}
      </span>
    </span>
  );
}

/** Both lifecycles, for the team form's help text. Quality Check is where a fabricator becomes eligible. */
export function FabricationLifecycleLegend() {
  const line = (label: string, markers: FabricationStepMarker[]) => (
    <span className="block">
      <span className="font-medium text-[#434c56] dark:text-slate-300">{label}:</span>{' '}
      {markers.map((marker, index) => (
        <span key={marker.key}>
          {index > 0 && ' → '}
          <span className={marker.key === FabricationStatus.QUALITY_CHECK ? 'font-semibold text-emerald-700 dark:text-emerald-300' : undefined}>
            {marker.label}
          </span>
        </span>
      ))}
    </span>
  );
  return (
    <span className="mt-1 block space-y-0.5 text-[11px] text-[#6e6e73] dark:text-slate-400">
      {line('Shop', SHOP_FABRICATION_STEP_MARKERS)}
      {line('On-site', ON_SITE_INSTALLATION_STEP_MARKERS)}
    </span>
  );
}

/** The project part of a team picker row: number, Lead / Assistant, one %, and one stepper (slowest item). */
function TeamProjectDetails({ member, currentProjectId }: { member: FabricationStaffWorkload; currentProjectId?: string }) {
  const { projects } = effectiveWorkload(member, currentProjectId);
  const team = projects.filter(isTeamProject);
  const crew = projects.filter((project) => !isTeamProject(project));
  const project = currentTeamProject(member, currentProjectId);
  const eligible = team.length > 0 && team.every((item) => item.nearCompletion);
  const earlier = team.filter((item) => item !== project);
  const tracks = project ? projectTracks(project) : [];
  const slowest = slowestTrack(tracks);
  const role = project?.roles.includes('lead') ? 'lead' : 'assistant';
  return (
    <>
      {project ? (
        <span className="mt-1 block space-y-1">
          <span className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-mono font-medium text-[#434c56] dark:text-slate-300">{project.projectNumber || project.title}</span>
              <span className={cn('shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold', ROLE_TAG_CLASS[role])}>
                {ROLE_LABEL[role]}
              </span>
            </span>
            {project.status !== 'payment_pending' && (
              <span className={cn('shrink-0 font-semibold', eligible ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}>
                {projectPercent(project)}% complete
              </span>
            )}
          </span>
          {project.status === 'payment_pending' ? (
            <span className="block text-[11px] text-[#6e6e73] dark:text-slate-400">Waiting for payment</span>
          ) : slowest && (
            <LifecycleStepper track={slowest} deliveryType={project.deliveryType} eligible={eligible} percent={projectPercent(project)} />
          )}
          {earlier.length > 0 && (
            <span className="block text-[11px] text-[#86868b] dark:text-slate-500">
              {earlier.every((item) => item.nearCompletion)
                ? `+${earlier.length} earlier project${earlier.length === 1 ? '' : 's'} at Quality Check or later`
                : `+${earlier.length} other project${earlier.length === 1 ? '' : 's'}`}
            </span>
          )}
        </span>
      ) : (
        <span className="mt-0.5 block text-xs text-[#6e6e73] dark:text-slate-400">No active project</span>
      )}
      {crew.length > 0 && (
        <span className="mt-0.5 block break-words text-[11px] text-[#86868b] dark:text-slate-500">
          Delivery crew · {crew.map((item) => item.projectNumber || item.title).join(', ')}
        </span>
      )}
    </>
  );
}

const TEAM_GROUP: Record<FabricationDisplayStatus, number> = { available: 0, finishing: 1, busy: 2, on_leave: 3, unavailable: 3 };

/**
 * Team picker order and sections: Eligible for assignment (available first, then furthest along),
 * Not yet eligible (furthest along first), then away. Same order as the server's; ties keep it.
 */
export function teamPickerSections(members: FabricationStaffWorkload[], currentProjectId?: string) {
  const rows = members.map((member, index) => {
    const status = teamDisplayStatus(member, currentProjectId);
    const project = currentTeamProject(member, currentProjectId);
    return { member, index, group: TEAM_GROUP[status], percent: project ? projectPercent(project) : 0 };
  }).sort((a, b) => a.group - b.group
    || (a.group === 1 || a.group === 2 ? b.percent - a.percent : 0)
    || a.index - b.index);
  const pick = (test: (group: number) => boolean) => rows.filter((row) => test(row.group)).map((row) => row.member);
  return [
    { key: 'eligible', title: 'Eligible for assignment', members: pick((group) => group <= 1) },
    { key: 'locked', title: 'Not yet eligible · every item must reach Quality Check', members: pick((group) => group === 2) },
    { key: 'away', title: 'On leave or unavailable', members: pick((group) => group === 3) },
  ].filter((section) => section.members.length > 0);
}

interface FabricationStaffPickerProps {
  staff: FabricationStaffWorkload[] | undefined;
  isLoading?: boolean;
  isError?: boolean;
  ariaLabel: string;
  /** Left out, the list is read-only (availability only). */
  onToggle?: (staffId: string) => void;
  selectedIds?: string[];
  mode?: 'single' | 'multi';
  /** People not offered in this list (e.g. the lead in the assistants list). */
  excludeIds?: string[];
  currentProjectId?: string;
  emptyText?: string;
  className?: string;
  /** A reason makes the row unselectable (e.g. already on another project). Selected rows stay removable. */
  getBlockedReason?: (member: FabricationStaffWorkload) => string | null;
  /** A note that keeps the row selectable (e.g. a busy lead the project would wait for). */
  getInfo?: (member: FabricationStaffWorkload) => string | null;
  /** Badge on one suggested person (see fabricatorRecommendation). */
  recommendation?: { id: string; label: string } | null;
  /** Installation crew presentation; does not change the shared team/auto-assignment ordering. */
  listView?: 'default' | 'schedule';
  /**
   * QA 2026-12-06: once someone is chosen, show only the chosen people; a click opens the full list
   * again. Single mode closes on a pick; multi mode closes with Done.
   */
  collapsible?: boolean;
}

/**
 * Fabrication staff and what they are on. Default (team) view, QA 2026-12-04: Eligible first, then
 * Not yet eligible, then away (one list, no section bars since 2026-12-05), each row with Lead /
 * Assistant, one % and one lifecycle bar (slowest item; progress only: no stage name, no lock warning since 2026-12-05).
 * Schedule view (installation crew): target finish dates. Blocked people can't be picked.
 */
export function FabricationStaffPicker({
  staff,
  isLoading,
  isError,
  ariaLabel,
  onToggle,
  selectedIds = [],
  mode = 'multi',
  excludeIds = [],
  currentProjectId,
  emptyText = 'No fabrication staff found.',
  className,
  getBlockedReason,
  getInfo,
  recommendation,
  listView = 'default',
  collapsible = false,
}: FabricationStaffPickerProps) {
  // null = automatic: closed when someone chosen is in the list, else open.
  const [openState, setOpenState] = useState<boolean | null>(null);
  if (isLoading) {
    return (
      <p className="flex items-center gap-2 text-xs text-[#6e6e73] dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        Checking who is available…
      </p>
    );
  }
  if (isError) {
    return <p className="text-xs text-red-600 dark:text-red-400">Unable to load fabrication staff availability.</p>;
  }

  const offered = (staff || []).filter((member) => !excludeIds.includes(member._id));
  if (offered.length === 0) {
    return <p className="text-xs text-[#86868b] dark:text-slate-400">{emptyText}</p>;
  }
  const schedule = listView === 'schedule';
  const sections = schedule
    ? [{ key: 'all', title: null as string | null, members: sortForSchedule(offered, currentProjectId) }]
    : teamPickerSections(offered, currentProjectId);
  const today = manilaToday(serverNow());

  const chosen = offered.filter((member) => selectedIds.includes(member._id));
  const canCollapse = collapsible && Boolean(onToggle);
  const open = !canCollapse || (openState ?? chosen.length === 0);

  /** `staticRow`: shown inside the collapsed box (one button), so the row is not a button itself. */
  const renderRow = (member: FabricationStaffWorkload, staticRow = false) => {
    const { status: workloadDisplay, projects } = effectiveWorkload(member, currentProjectId);
    const status = schedule ? workloadDisplay : teamDisplayStatus(member, currentProjectId);
    const selected = selectedIds.includes(member._id);
    const blockedReason = getBlockedReason?.(member) ?? null;
    const info = blockedReason ? null : getInfo?.(member) ?? null;
    const reserved = reservedProjectsLabel(member, currentProjectId);
    // A blocked person who is already selected can still be unselected.
    const disabled = Boolean(blockedReason) && !selected;
    const away = status === 'on_leave' || status === 'unavailable';
    const pill = (
      <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold', STATUS_CLASS[status])}>
        {STATUS_LABEL[status]}
      </span>
    );
    const name = (
      <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-[#1d1d1f] dark:text-slate-100">
        <span className="truncate">{member.firstName} {member.lastName}</span>
        {recommendation?.id === member._id && (
          <span className="shrink-0 rounded-full border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-200">
            {recommendation.label}
          </span>
        )}
      </span>
    );
    const body = (
      <>
        {onToggle && (
          <span
            aria-hidden="true"
            className={cn(
              'flex h-4 w-4 shrink-0 items-center justify-center border',
              !schedule && 'mt-0.5',
              mode === 'single' ? 'rounded-full' : 'rounded',
              selected ? 'border-violet-500 bg-violet-500' : 'border-[#c8c8cd] dark:border-slate-600',
            )}
          >
            {selected && <Check className="h-3 w-3 text-white" />}
          </span>
        )}
        <span className="min-w-0 flex-1">
          {schedule ? name : (
            <span className="flex items-start justify-between gap-2">
              {name}
              {pill}
            </span>
          )}
          {schedule ? (
            <span className="mt-1 block space-y-2 text-xs text-[#6e6e73] dark:text-slate-400">
              {projects.length === 0 ? 'No active projects' : projects.map((project) => {
                const finish = targetFinishLabel(project.estimatedCompletionDate, today);
                return (
                  <span key={project._id} className="block space-y-0.5">
                    <span className="block break-words">
                      <span className="break-all font-mono font-medium text-[#434c56] dark:text-slate-300">{project.projectNumber || project.title}</span>
                      {' · '}{project.roles.map((role) => ROLE_LABEL[role]).join(', ')}
                      {project.status === 'payment_pending' ? ' · Waiting for payment'
                        : project.currentStage && project.stageCount ? ` · ${stageLabel(project.currentStage)} ${project.stageIndex}/${project.stageCount}` : ''}
                    </span>
                    <span className="block">
                      {finish.text}
                      {finish.pastTarget && <span className="font-medium text-amber-700 dark:text-amber-300"> · Past target</span>}
                    </span>
                  </span>
                );
              })}
              {member.availabilityNote && away && (
                <span className="block break-words">{member.availabilityNote}</span>
              )}
            </span>
          ) : (
            <>
              <TeamProjectDetails member={member} currentProjectId={currentProjectId} />
              {member.availabilityNote && away && (
                <span className="mt-0.5 block break-words text-[11px] text-[#6e6e73] dark:text-slate-400">{member.availabilityNote}</span>
              )}
            </>
          )}
          {reserved && (
            <span className="mt-0.5 block break-words text-[11px] text-[#6e6e73] dark:text-slate-400">{reserved}</span>
          )}
          {/* Team view (2026-12-05): progress only, no lock warning or "waits for them" note; the row
              stays locked / reservable as before, the reason only on hover. */}
          {blockedReason && schedule && (
            <span className="mt-0.5 flex items-start gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              <Lock className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
              {blockedReason}
            </span>
          )}
          {info && schedule && (
            <span className="mt-0.5 flex items-start gap-1 text-[11px] font-medium text-sky-700 dark:text-sky-300">
              <Clock className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
              {info}
            </span>
          )}
        </span>
        {schedule && pill}
      </>
    );

    if (staticRow) {
      return (
        <span key={member._id} data-chosen-row className="flex items-start gap-3 px-3 py-3">
          {body}
        </span>
      );
    }

    return onToggle ? (
      <button
        key={member._id}
        type="button"
        role={mode === 'single' ? 'radio' : 'checkbox'}
        aria-checked={selected}
        aria-disabled={disabled}
        disabled={disabled}
        title={schedule ? undefined : blockedReason ?? info ?? undefined}
        onClick={() => {
          onToggle(member._id);
          // Single closes on a pick; multi stays open until Done (leave automatic mode).
          if (canCollapse) setOpenState(mode !== 'single');
        }}
        className={cn(
          'flex w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-[#f5f5f7] dark:hover:bg-slate-800',
          selected && 'bg-violet-50 dark:bg-violet-950/40',
          disabled && 'cursor-not-allowed opacity-60 hover:bg-transparent dark:hover:bg-transparent',
        )}
      >
        {body}
      </button>
    ) : (
      <div key={member._id} role="listitem" className="flex items-start gap-3 px-3 py-3">
        {body}
      </div>
    );
  };

  if (!open) {
    return (
      <button
        type="button"
        aria-expanded={false}
        aria-label={`${ariaLabel}: ${chosen.length ? chosen.map((member) => `${member.firstName} ${member.lastName}`.trim()).join(', ') : 'none selected'}. ${mode === 'single' ? 'Change' : 'Add or remove'}`}
        onClick={() => setOpenState(true)}
        className={cn(
          'block w-full overflow-hidden rounded-lg border border-[#d2d2d7] bg-white text-left transition-colors hover:border-violet-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-violet-500/70',
          className,
        )}
      >
        <span className="block divide-y divide-[#e8e8ed] bg-violet-50 dark:divide-slate-700 dark:bg-violet-950/40">
          {chosen.length ? chosen.map((member) => renderRow(member, true)) : (
            <span className="block px-3 py-3 text-xs text-[#6e6e73] dark:text-slate-400">No one selected</span>
          )}
        </span>
        <span className="flex items-center justify-center gap-1 border-t border-[#e8e8ed] px-3 py-2 text-xs font-semibold text-violet-700 dark:border-slate-700 dark:text-violet-300">
          {mode === 'single' ? 'Change' : chosen.length ? 'Add or remove' : 'Choose'}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </button>
    );
  }

  const list = (
    <div
      role={onToggle ? (mode === 'single' ? 'radiogroup' : 'group') : 'list'}
      aria-label={ariaLabel}
      className={cn(
        'overflow-y-auto rounded-lg border border-[#d2d2d7] bg-white divide-y divide-[#e8e8ed] dark:border-slate-700 dark:bg-slate-900 dark:divide-slate-700',
        schedule ? 'max-h-64' : 'max-h-[28rem]',
        className,
      )}
    >
      {sections.map((section) => (
        <div key={section.key} className="divide-y divide-[#e8e8ed] dark:divide-slate-700">
          {section.members.map((member) => renderRow(member))}
        </div>
      ))}
    </div>
  );
  if (!canCollapse || mode === 'single') return list;
  return (
    <div className="space-y-2">
      {list}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setOpenState(false)}
          className="rounded-md border border-violet-300 px-3 py-1 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-50 dark:border-violet-500/50 dark:text-violet-200 dark:hover:bg-violet-950/50"
        >
          Done
        </button>
      </div>
    </div>
  );
}

/** Amber notice for selected people who are busy or away. It never blocks the assignment. */
export function FabricationWorkloadWarning({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-500/35 dark:bg-amber-500/10">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
      <div className="text-xs text-amber-800 dark:text-amber-200">
        {warnings.map((warning) => <p key={warning}>{warning}</p>)}
        <p className="mt-0.5 font-medium">You can still assign them.</p>
      </div>
    </div>
  );
}
