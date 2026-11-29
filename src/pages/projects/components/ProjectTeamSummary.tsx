import { Phone, Users } from 'lucide-react';

import { cn } from '@/lib/utils';

export type ProjectTeamField =
  | 'salesStaff'
  | 'engineers'
  | 'fabricationLead'
  | 'fabricationAssistants'
  | 'installationCrew';

export interface ProjectTeamSummaryProps {
  /** Which people to show, in this order. */
  fields: ProjectTeamField[];
  title?: string;
  salesStaff?: string | null;
  engineers?: { name: string; phone?: string }[];
  fabricationLead?: string | null;
  fabricationAssistants?: string[];
  /** `null` = not an on-site job: the crew field is left out even when asked for. */
  installationCrew?: string[] | null;
  /** Engineer phone links: staff only. */
  showPhones?: boolean;
  className?: string;
}

const LABELS: Record<ProjectTeamField, string> = {
  salesStaff: 'Sales Staff',
  engineers: 'Engineer',
  fabricationLead: 'Fabrication Lead',
  fabricationAssistants: 'Assistants',
  installationCrew: 'Installation Crew',
};

const GRID_BY_COUNT: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
};

function NotAssigned() {
  return <span className="font-normal italic text-slate-500 dark:text-slate-400">Not assigned</span>;
}

function Names({ names }: { names: string[] }) {
  if (names.length === 0) return <NotAssigned />;
  const text = names.join(', ');
  return <span className="block truncate" title={text}>{text}</span>;
}

/**
 * Compact, read-only list of who is assigned to a project (2026-11-29). Names only: assigning and
 * reassigning stay in their own panels.
 */
export function ProjectTeamSummary({
  fields,
  title = 'Team',
  salesStaff = null,
  engineers = [],
  fabricationLead = null,
  fabricationAssistants = [],
  installationCrew = null,
  showPhones = false,
  className,
}: ProjectTeamSummaryProps) {
  const visible = fields.filter((field) => field !== 'installationCrew' || installationCrew !== null);
  if (visible.length === 0) return null;

  const value = (field: ProjectTeamField) => {
    switch (field) {
      case 'salesStaff':
        return salesStaff ? <Names names={[salesStaff]} /> : <NotAssigned />;
      case 'engineers':
        if (engineers.length === 0) return <NotAssigned />;
        return (
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            {engineers.map((engineer, index) => (
              <span key={`${engineer.name}-${index}`} className="inline-flex min-w-0 items-center gap-1">
                <span className="truncate" title={engineer.name}>
                  {engineer.name}{index < engineers.length - 1 ? ',' : ''}
                </span>
                {showPhones && engineer.phone && (
                  <a
                    href={`tel:${engineer.phone}`}
                    aria-label={`Call ${engineer.name}`}
                    title={engineer.phone}
                    className="shrink-0 text-sky-700 hover:text-sky-900 dark:text-sky-300 dark:hover:text-sky-100"
                  >
                    <Phone className="h-3.5 w-3.5" />
                  </a>
                )}
              </span>
            ))}
          </span>
        );
      case 'fabricationLead':
        return fabricationLead ? <Names names={[fabricationLead]} /> : <NotAssigned />;
      case 'fabricationAssistants':
        return <Names names={fabricationAssistants} />;
      case 'installationCrew':
        return <Names names={installationCrew ?? []} />;
    }
  };

  return (
    <section
      aria-label={title}
      className={cn(
        'rounded-2xl border border-[color:var(--color-border)]/60 bg-white px-4 py-3 shadow-[0_8px_24px_rgba(15,23,42,0.05)] dark:bg-slate-950/45',
        'flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6',
        className,
      )}
    >
      <p className="flex shrink-0 items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-600 dark:text-slate-300">
        <Users className="h-4 w-4 text-sky-700 dark:text-sky-300" aria-hidden="true" />
        {title}
      </p>
      <dl className={cn('grid min-w-0 flex-1 gap-x-6 gap-y-3', GRID_BY_COUNT[visible.length])}>
        {visible.map((field) => (
          <div key={field} className="min-w-0">
            <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
              {field === 'engineers' && engineers.length > 1 ? 'Engineers' : LABELS[field]}
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-slate-950 dark:text-slate-100">{value(field)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
