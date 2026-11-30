import { useState, useRef, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  Plus,
  Fence,
  Grid3x3,
  DoorOpen,
  Armchair,
  ChefHat,
  Utensils,
  BookOpen,
  Frame,
  Umbrella,
  ArrowUpFromLine,
  PenTool,
  Wrench,
  Layers,
  DoorClosed,
  Loader2,
  Pencil,
  Trash2,
  Check,
  X,
  type LucideIcon,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { cn, extractErrorMessage } from '@/lib/utils';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import {
  ServiceType,
  SERVICE_TYPE_LABELS,
  VisitReportStatus,
} from '@/lib/constants';
import type { VisitReport } from '@/lib/types';
import { getReportItemCategory, getReportItemLabel } from '@/lib/design-selection';
import { displayVisitReportStatus } from '@/lib/visit-report-filters';
import {
  useVisitReportsByAppointment,
  useCreateVisitReport,
  useUpdateVisitReport,
  useDeleteVisitReport,
} from '@/hooks/useVisitReports';

/* ── Icon mapping ── */
const SERVICE_ICONS: Record<string, LucideIcon> = {
  [ServiceType.RAILINGS]: Fence,
  [ServiceType.GRILLS]: Grid3x3,
  [ServiceType.GATES]: DoorOpen,
  [ServiceType.FENCES]: Fence,
  [ServiceType.KITCHEN_COUNTER]: Utensils,
  [ServiceType.KITCHEN_CABINET]: ChefHat,
  [ServiceType.TABLE]: BookOpen,
  [ServiceType.CHAIR]: Armchair,
  [ServiceType.SHELVING]: Layers,
  [ServiceType.DOOR]: DoorClosed,
  [ServiceType.WINDOW_FRAME]: Frame,
  [ServiceType.CANOPY]: Umbrella,
  [ServiceType.STAIRCASE]: ArrowUpFromLine,
  [ServiceType.BALUSTRADE]: Fence,
  [ServiceType.SIGNAGE]: PenTool,
  [ServiceType.CUSTOM]: Wrench,
};

const STATUS_STYLES: Record<string, { dot: string; bg: string; text: string }> = {
  [VisitReportStatus.DRAFT]: {
    dot: 'bg-gray-400 dark:bg-slate-400',
    bg: 'bg-gray-50 dark:bg-white/[0.08] dark:ring-1 dark:ring-white/[0.08]',
    text: 'text-gray-500 dark:text-slate-200',
  },
  [VisitReportStatus.SUBMITTED]: {
    dot: 'bg-blue-500 dark:bg-sky-400',
    bg: 'bg-blue-50 dark:bg-sky-500/15 dark:ring-1 dark:ring-sky-400/20',
    text: 'text-blue-600 dark:text-sky-200',
  },
  [VisitReportStatus.RETURNED]: {
    dot: 'bg-orange-500 dark:bg-amber-400',
    bg: 'bg-orange-50 dark:bg-amber-500/15 dark:ring-1 dark:ring-amber-400/20',
    text: 'text-orange-600 dark:text-amber-200',
  },
  [VisitReportStatus.COMPLETED]: {
    dot: 'bg-emerald-500 dark:bg-emerald-400',
    bg: 'bg-emerald-50 dark:bg-emerald-500/15 dark:ring-1 dark:ring-emerald-400/20',
    text: 'text-emerald-600 dark:text-emerald-200',
  },
};

const STATUS_SHORT: Record<string, string> = {
  [VisitReportStatus.DRAFT]: 'Draft',
  [VisitReportStatus.SUBMITTED]: 'Submitted',
  [VisitReportStatus.RETURNED]: 'Returned',
  [VisitReportStatus.COMPLETED]: 'Completed',
};

function getLabel(report: VisitReport): string {
  return getReportItemLabel(report);
}

/* ── Inline rename input ── */
function InlineRename({
  reportId,
  currentLabel,
  onDone,
}: {
  reportId: string;
  currentLabel: string;
  onDone: () => void;
}) {
  const [value, setValue] = useState(currentLabel);
  const inputRef = useRef<HTMLInputElement>(null);
  const updateMutation = useUpdateVisitReport();

  useEffect(() => {
    // Auto-focus & select on mount
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const save = useCallback(async () => {
    const trimmed = value.trim();
    if (!trimmed || trimmed === currentLabel) {
      onDone();
      return;
    }
    try {
      await updateMutation.mutateAsync({
        id: reportId,
        serviceType: ServiceType.CUSTOM,
        serviceTypeCustom: trimmed,
      });
      toast.success('Renamed');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to rename'));
    }
    onDone();
  }, [value, currentLabel, reportId, updateMutation, onDone]);

  return (
    <div className="flex items-center gap-1 min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') onDone();
        }}
        className="w-full min-w-0 rounded-md border border-[#c8c8cd] bg-white px-2 py-0.5 text-[13px] font-semibold text-gray-900 outline-none focus:ring-2 focus:ring-[#6e6e73]/20 dark:border-[#2f4563] dark:bg-[#162235] dark:text-slate-100 dark:focus:ring-[#4f7097]/20"
        maxLength={60}
      />
      <button
        type="button"
        onClick={save}
        disabled={updateMutation.isPending}
        className="shrink-0 rounded-md p-1 text-emerald-600 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
        aria-label="Save name"
      >
        {updateMutation.isPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Check className="h-3.5 w-3.5" />
        )}
      </button>
      <button
        type="button"
        onClick={onDone}
        className="shrink-0 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 dark:text-slate-500 dark:hover:bg-white/[0.06]"
        aria-label="Cancel"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/* ── Main component ── */

interface ProjectNavigatorProps {
  appointmentId: string;
  activeReportId: string;
  defaultVisitType?: string;
  addServiceOptions?: string[];
  canAdd?: boolean;
  canEdit?: boolean;
  onBeforeNavigate?: (nextReportId: string) => Promise<boolean>;
  onBeforeAdd?: () => Promise<boolean>;
}

export function ProjectNavigator({
  appointmentId,
  activeReportId,
  defaultVisitType,
  addServiceOptions,
  canAdd = false,
  canEdit = false,
  onBeforeNavigate,
  onBeforeAdd,
}: ProjectNavigatorProps) {
  const navigate = useNavigate();
  // Keep the list's filter/search/page when moving between items of the same visit.
  const { state: navigationState } = useLocation();
  const addMenuRef = useRef<HTMLDivElement>(null);
  const { data: siblings } = useVisitReportsByAppointment(appointmentId);
  const createMutation = useCreateVisitReport();
  const deleteMutation = useDeleteVisitReport();
  const [adding, setAdding] = useState(false);
  const addingRef = useRef(false);
  const [showAddChoices, setShowAddChoices] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VisitReport | null>(null);
  const [optimisticActiveId, setOptimisticActiveId] = useState<string | null>(null);
  const [isNavigating, setIsNavigating] = useState(false);
  const isNavigatingRef = useRef(false);

  const reports: VisitReport[] = siblings ?? [];
  const displayedActiveId = optimisticActiveId || String(activeReportId);

  useEffect(() => {
    setOptimisticActiveId(null);
  }, [activeReportId]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (!addMenuRef.current) return;
      if (!addMenuRef.current.contains(event.target as Node)) {
        setShowAddChoices(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Don't render when there's only 1 report and the user can't add more
  if (reports.length <= 1 && !canAdd) return null;

  const createReport = async (nextServiceType: string) => {
    if (addingRef.current || isNavigating || createMutation.isPending) return;
    addingRef.current = true;
    setAdding(true);
    try {
      if (onBeforeAdd) {
        const shouldAdd = await onBeforeAdd();
        if (!shouldAdd) return;
      }
      const newReport = await createMutation.mutateAsync({
        appointmentId,
        visitType: defaultVisitType,
        serviceType: nextServiceType,
        serviceTypeCustom: nextServiceType === ServiceType.CUSTOM ? 'Custom Item' : undefined,
      });
      setShowAddChoices(false);
      const nextLabel = SERVICE_TYPE_LABELS[nextServiceType] || 'item';
      toast.success(`Added ${nextLabel}`);
      navigate(`/visit-reports/${newReport._id}`, { state: navigationState });
      if (nextServiceType === ServiceType.CUSTOM) {
        // Auto-open rename only for custom item labels.
        setTimeout(() => setRenamingId(String(newReport._id)), 300);
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to add item'));
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  };

  const allServiceChoices = Object.values(ServiceType);
  const preferredChoices = (addServiceOptions || [])
    .filter((option) => allServiceChoices.includes(option as ServiceType));
  const addChoices = [
    ...preferredChoices,
    ...allServiceChoices.filter((option) => !preferredChoices.includes(option)),
  ];

  const handleDelete = async () => {
    if (!deleteTarget) return;

    const targetId = String(deleteTarget._id);
    const currentIndex = reports.findIndex((r) => String(r._id) === targetId);
    const remaining = reports.filter((r) => String(r._id) !== targetId);
    const nextReport =
      remaining[Math.max(0, Math.min(currentIndex, remaining.length - 1))];

    try {
      await deleteMutation.mutateAsync(targetId);
      toast.success('Item removed');
      setDeleteTarget(null);

      if (String(activeReportId) === targetId) {
        if (nextReport) {
          navigate(`/visit-reports/${nextReport._id}`, { state: navigationState });
        } else {
          navigate((navigationState as { from?: string } | null)?.from || '/visit-reports');
        }
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to remove item'));
    }
  };

  const handleNavigate = async (nextReportId: string) => {
    if (isNavigatingRef.current || nextReportId === String(activeReportId)) return;
    isNavigatingRef.current = true;
    setIsNavigating(true);
    setOptimisticActiveId(nextReportId);
    try {
      if (onBeforeNavigate) {
        const shouldNavigate = await onBeforeNavigate(nextReportId);
        if (!shouldNavigate) {
          setOptimisticActiveId(null);
          return;
        }
      }
      navigate(`/visit-reports/${nextReportId}`, { state: navigationState });
    } finally {
      isNavigatingRef.current = false;
      setIsNavigating(false);
    }
  };

  return (
    <div className="w-full rounded-xl border border-gray-100 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-[linear-gradient(135deg,rgba(17,24,34,0.96)_0%,rgba(10,17,26,0.98)_100%)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_36px_rgba(0,0,0,0.26)] sm:p-4">
      {/* Header row */}
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-slate-500">
          Items ({reports.length})
        </p>
        {canAdd && (
          <div ref={addMenuRef} className="relative">
            <button
              type="button"
              disabled={adding || isNavigating || createMutation.isPending}
              onClick={() => setShowAddChoices((current) => !current)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
                'bg-[#f0f0f5] text-[#1d1d1f] hover:bg-[#e4e4e9] active:scale-[0.97] dark:border dark:border-white/10 dark:bg-[#182437] dark:text-slate-100 dark:hover:bg-[#213148]',
                (adding || isNavigating || createMutation.isPending) && 'opacity-50 pointer-events-none',
              )}
            >
              {adding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Add Item
            </button>
            {showAddChoices && (
              <div className="absolute right-0 z-30 mt-2 w-[260px] rounded-xl border border-gray-200 bg-white p-2 shadow-lg dark:border-white/10 dark:bg-[#0f1724]">
                <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">
                  Choose Item Type
                </p>
                <div className="max-h-[240px] overflow-y-auto">
                  {addChoices.map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => createReport(choice)}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-slate-200 dark:hover:bg-white/10"
                    >
                      <span>{SERVICE_TYPE_LABELS[choice] || choice}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cards strip */}
      <div className="flex gap-3 overflow-x-auto overflow-y-visible pb-1 -mx-0.5 px-0.5 snap-x snap-mandatory no-scrollbar">
        {reports.map((report, idx) => {
          const id = String(report._id);
          const isActive = id === displayedActiveId;
          const isRenaming = renamingId === id;
          const canDeleteThisReport =
            canEdit
            && reports.length > 1
            && [VisitReportStatus.DRAFT, VisitReportStatus.RETURNED].includes(report.status as VisitReportStatus);
          const Icon = SERVICE_ICONS[report.serviceType] ?? Wrench;
          const label = getLabel(report);
          const hasDesign = Boolean(report.selectedDesignTemplateId?.trim());
          // Renaming would turn the item into a Custom item and detach it from its booked design.
          const canRename = !hasDesign;
          const shownStatus = displayVisitReportStatus(report);
          const style = STATUS_STYLES[shownStatus] ?? { dot: 'bg-gray-400', bg: 'bg-gray-50', text: 'text-gray-500' };

          return (
            <div
              role="button"
              tabIndex={0}
              key={id}
              onClick={async () => {
                if (isRenaming || isNavigating) return;
                if (!isActive) await handleNavigate(id);
              }}
              onKeyDown={async (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  if (!isRenaming && !isNavigating && !isActive) await handleNavigate(id);
                }
              }}
              className={cn(
                'group relative flex items-center gap-3 rounded-xl border text-left transition-all duration-200 snap-start shrink-0',
                'min-w-[180px] max-w-[280px] sm:min-w-[200px] sm:max-w-[300px]',
                'px-4 py-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6e6e73]/30',
                canEdit ? 'pb-10' : '',
                isActive
                  ? 'border-[#1d1d1f]/30 bg-gradient-to-br from-[#f0f0f5] to-white shadow-md ring-1 ring-[#c8c8cd]/60 dark:border-[#456182] dark:bg-[linear-gradient(135deg,rgba(28,42,64,1)_0%,rgba(18,28,43,1)_100%)] dark:ring-[#5b7699]/30'
                  : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm active:scale-[0.98] dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-[#39577a] dark:hover:bg-white/[0.05]',
              )}
            >
              {/* Icon */}
              <div
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors',
                  isActive
                    ? 'bg-[#1d1d1f] text-white dark:bg-[#20324a] dark:text-[#d7e8fb]'
                    : 'bg-gray-50 text-gray-400 group-hover:bg-gray-100 group-hover:text-gray-500 dark:bg-[#162235] dark:text-slate-500 dark:group-hover:bg-[#1d2d45] dark:group-hover:text-slate-300',
                )}
              >
                <Icon className="h-5 w-5" />
              </div>

              {/* Label + status */}
              {isRenaming ? (
                <InlineRename
                  reportId={id}
                  currentLabel={label}
                  onDone={() => setRenamingId(null)}
                />
              ) : (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <p
                      className={cn(
                        'text-sm font-semibold leading-tight truncate',
                        isActive ? 'text-[#1d1d1f] dark:text-slate-100' : 'text-gray-800 dark:text-slate-200',
                      )}
                    >
                      {label}
                    </p>
                  </div>
                  {hasDesign && (
                    <p className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-slate-400">
                      {getReportItemCategory(report)}
                    </p>
                  )}
                  {/* Status pill */}
                  <div className="flex items-center gap-1.5 mt-1">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5',
                        style.bg,
                      )}
                    >
                      <span className={cn('h-1.5 w-1.5 rounded-full', style.dot)} />
                      <span className={cn('text-[10px] font-medium leading-none', style.text)}>
                        {STATUS_SHORT[shownStatus] ?? shownStatus}
                      </span>
                    </span>
                  </div>
                </div>
              )}

              {/* Action buttons — bottom-right, only on active + editable */}
              {canEdit && !isRenaming && (
                <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1">
                  {canRename && <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenamingId(id);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f0f0f5] text-[#1d1d1f] transition-colors hover:bg-[#e4e4e9] hover:text-[#1d1d1f] dark:bg-[#182437] dark:text-slate-200 dark:hover:bg-[#213148] dark:hover:text-white"
                    aria-label="Rename item"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>}
                  {canDeleteThisReport && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(report);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-100 text-red-600 transition-colors hover:bg-red-200 hover:text-red-700 dark:bg-[#341c1d] dark:text-[#f4d0cb] dark:hover:bg-[#482628] dark:hover:text-[#ffe1dc]"
                      aria-label="Delete item"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Index badge — inside card, top-right */}
              {reports.length > 1 && (
                <span
                  className={cn(
                    'absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                    isActive
                      ? 'bg-[#1d1d1f] text-white dark:bg-[#20324a] dark:text-[#d7e8fb]'
                      : 'bg-gray-200 text-gray-600 dark:bg-[#162235] dark:text-slate-400',
                  )}
                >
                  {idx + 1}
                </span>
              )}

            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete Item"
        description="This removes this item from the appointment. This action cannot be undone."
        confirmLabel="Delete"
        variant="destructive"
        isLoading={deleteMutation.isPending}
        onConfirm={handleDelete}
      />
    </div>
  );
}
