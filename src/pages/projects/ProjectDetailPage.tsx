import { Suspense, lazy, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router';
import { isAxiosError } from 'axios';
import { format } from 'date-fns';
import {
  ArrowLeft, FileText, CreditCard, Hammer, Image, ScrollText,
  Download, Loader2, UserPlus, Upload, Camera, Video,
  PenTool, ChevronDown, ChevronUp, Users, Eye, Check, X, ExternalLink,
  Info, CheckCircle2, AlertTriangle,
  RotateCcw, Fence, Grid3x3, DoorOpen, Armchair, ChefHat, Utensils,
  BookOpen, Frame, Umbrella, ArrowUpFromLine, Wrench, Layers, DoorClosed, Calculator,
  MessageSquare, LockKeyhole, CalendarDays, ShieldCheck, Maximize2,
  User, MapPin, History, Truck, Clock,
} from 'lucide-react';
import { useActivityHistory } from '@/hooks/useReports';
import { ActivityTimeline } from '@/components/shared/ActivityTimeline';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { cleanSalesNotes } from '@/lib/sales-notes';
import { visitReportStatusBadge } from '@/lib/visit-report-filters';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FileUpload } from '@/components/shared/FileUpload';
import { LineItemsEditor } from '@/components/shared/LineItemsEditor';
import { PhotoUploadGrid } from '@/components/shared/PhotoUploadGrid';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { DesignFeePanel } from '@/components/shared/DesignFeePanel';
import { ProjectOcularSteps } from '@/components/shared/ProjectOcularSteps';
import { ProjectOcularVisitActions } from '@/components/shared/ProjectOcularVisitActions';

/** Who takes the ocular visit (the appointment's sales staff id, populated or not). */
function ocularStaffIdOf(appointment: { salesStaffId?: string | { _id: string } | null }) {
  const staff = appointment.salesStaffId;
  return typeof staff === 'string' ? staff : staff?._id;
}
import {
  FabricationStaffPicker, FabricationWorkloadWarning, busyElsewhereLabel, deliveryConflict, fabricatorRecommendation,
  reservationInfo, teamConflict, workloadWarnings,
} from '@/components/shared/FabricationStaffPicker';
import { deliveryDateError, describeDeliverySchedule, formatDeliveryDay, manilaToday } from '@/lib/delivery-schedule';
import {
  ASSISTANTS_CHANGED_NOTICE, autoAssignedLabel, canChangeFabricationTeam, canEditFabricationAssistants, fabricationOnHoldNotice,
  fabricationQueueLines, fabricationTeamIds, fabricationTeamSnapshot, fabricationTeamWaitingText, leadReservationText, personName,
  reservationStatusText, teamChangedSince,
  type FabricationTeamSnapshot,
} from '@/lib/fabrication-team';
import { projectCustomerName } from '@/lib/project-customer';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PageLoader } from '@/components/shared/PageLoader';
import { PageError } from '@/components/shared/PageError';
import { ProjectTeamSummary } from './components/ProjectTeamSummary';
import { AuthImage } from '@/components/shared/AuthImage';
import {
  useProject,
  useUpdateProject,
  useAssignEngineers,
  useReassignProjectSales,
  useAssignFabrication,
  useUpdateFabricationAssistants,
  useAssignDeliveryCrew,
  useFabricationStaffWorkload,
  useFabricationQueue,
  useReviewInitialDesign,
  useResubmitInitialDesign,
  useBackfillInitialDesign,
  useSubmitProjectReview,
  useSkipProjectReview,
  useProjectFeeSummary,
} from '@/hooks/useProjects';
import { useLatestBlueprint } from '@/hooks/useBlueprints';
import { usePaymentPlan, usePaymentsByProject, useProjectPaymentPlans } from '@/hooks/usePayments';
import { useGetDownloadUrl, openAuthenticatedFile, useAuthenticatedUrl } from '@/hooks/useUploads';
import { useAppointment } from '@/hooks/useAppointments';
import { useAuthStore } from '@/stores/auth.store';
import { useThemeStore } from '@/stores/theme.store';
import { api } from '@/lib/api';
import { ContractStatus, DELIVERY_TYPE_LABELS, DeliveryType, Role, StaffAvailabilityStatus, ProjectStatus, ServiceType, SERVICE_TYPE_LABELS } from '@/lib/constants';
import {
  canManageFabricationUpdates, canViewFabricationUpdates, isAssignedEngineer as isProjectEngineerAssigned, isAssignedFabricationMember,
  usesFabricationProjectScope,
} from '@/lib/project-access';
import { getServiceSpecificationSchema, hasMeaningfulSpecifications, visitReportHasMeasurements } from '@/lib/service-specifications';
import { getDesignTemplatePlaceholderImage } from '@/lib/design-templates';
import { getItemScopedProjectValue, getProjectDisplaySiteAddress, getProjectSnapshotLabels } from '@/lib/project-display';
import { summarizeProjectPaymentPlans } from '@/lib/project-payment-summary';
import { cn, extractErrorMessage } from '@/lib/utils';
import { isInitialPaymentVerified, resolvePaymentWorkflowStatus, resolveProjectWorkflowStatus } from '@/lib/workflow-status';
import type { ApiResponse, ProjectItem, VisitReport } from '@/lib/types';
import toast from 'react-hot-toast';

const LazyBlueprintTab = lazy(() =>
  import('./tabs/BlueprintTab').then((module) => ({ default: module.BlueprintTab })),
);

const LazyFabricationTab = lazy(() =>
  import('./tabs/FabricationTab').then((module) => ({ default: module.FabricationTab })),
);

// ── Types ──
type TabKey = 'details' | 'design_review' | 'contract' | 'blueprint' | 'costing' | 'payments' | 'fabrication' | 'activity';

const SERVICE_ICONS: Record<string, React.ElementType> = {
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

const ALL_TABS: { key: TabKey; label: string; icon: React.ElementType }[] = [
  { key: 'details', label: 'Details', icon: FileText },
  { key: 'design_review', label: 'Design Review', icon: PenTool },
  { key: 'contract', label: 'Contract', icon: ScrollText },
  { key: 'blueprint', label: 'Blueprint', icon: Image },
  { key: 'costing', label: 'Costing', icon: Calculator },
  { key: 'payments', label: 'Payments', icon: CreditCard },
  { key: 'fabrication', label: 'Fabrication', icon: Hammer },
  // Staff only: every recorded step of the project (who did what, and when).
  { key: 'activity', label: 'Activity', icon: History },
];

const formatCurrency = (v: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(v);

const getPositiveAmount = (value: unknown): number | undefined => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : undefined;
};

const IMAGE_FILE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif']);

const getFileName = (fileKey: string) => fileKey.split('/').pop() || fileKey;

const getFileExtension = (fileKey: string) => {
  const fileName = getFileName(fileKey);
  const extension = fileName.split('.').pop();
  return extension ? extension.toLowerCase() : '';
};

const isImageFileKey = (fileKey: string) => IMAGE_FILE_EXTENSIONS.has(getFileExtension(fileKey));

const getFileTypeLabel = (fileKey: string) => {
  const extension = getFileExtension(fileKey);
  if (!extension) return 'Unknown file';
  if (IMAGE_FILE_EXTENSIONS.has(extension)) return `${extension.toUpperCase()} Image`;
  if (extension === 'pdf') return 'PDF Document';
  return `${extension.toUpperCase()} File`;
};

const formatFileSize = (bytes?: number) => {
  if (!bytes || bytes <= 0) return 'File size not recorded';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

function formatServiceTypeLabel(serviceType?: string) {
  if (!serviceType) return '';
  return SERVICE_TYPE_LABELS[serviceType as keyof typeof SERVICE_TYPE_LABELS]
    || serviceType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function getDisplayItemStatus(projectStatus?: string, itemStatus?: string) {
  if (
    projectStatus === ProjectStatus.BLUEPRINT
    && [ProjectStatus.DRAFT, ProjectStatus.SUBMITTED].includes(itemStatus as ProjectStatus)
  ) {
    return ProjectStatus.BLUEPRINT;
  }

  return itemStatus || projectStatus || 'draft';
}

function getProjectServiceItems(project?: { items?: ProjectItem[]; serviceTypes?: string[]; serviceType?: string; status?: string }) {
  if (!project) return [];

  if (project.items?.length) {
    return project.items.map((item) => ({
      id: item._id,
      serviceType: item.serviceType,
      label: item.title || formatServiceTypeLabel(item.serviceType),
      status: getDisplayItemStatus(project.status, item.status),
      Icon: SERVICE_ICONS[item.serviceType] || Wrench,
      item,
    }));
  }

  const rawItems = project.serviceTypes?.length
    ? project.serviceTypes
    : String(project.serviceType || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);

  return [...new Set(rawItems)].map((serviceType) => ({
    id: serviceType,
    serviceType,
    label: formatServiceTypeLabel(serviceType),
    status: project.status || 'draft',
    Icon: SERVICE_ICONS[serviceType] || Wrench,
  }));
}

function ProjectItemsStrip({
  items,
  isDark,
  activeItemId,
  onSelect,
  bare = false,
}: {
  items: Array<{ id: string; serviceType: string; label: string; status: string; Icon: React.ElementType }>;
  isDark: boolean;
  activeItemId: string;
  onSelect: (itemId: string) => void;
  bare?: boolean;
}) {
  if (items.length <= 1) return null;

  const cards = (
    <div className={cn('flex gap-3 overflow-x-auto overflow-y-visible', bare ? '' : 'pb-1')}>
      {items.map(({ label, Icon }, index) => {
        const item = items[index]!;
        const isActive = item.id === activeItemId;

        return (
        <button
          type="button"
          key={`${item.id}-${index}`}
          onClick={() => onSelect(item.id)}
          className={cn(
            'relative flex shrink-0 cursor-pointer items-center text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/40',
            bare
              ? 'h-[76px] min-w-[230px] max-w-[260px] gap-3 rounded-xl border px-4 py-3'
              : 'min-w-[210px] max-w-[300px] gap-3 rounded-2xl border px-4 py-4 sm:min-w-[240px]',
            isActive
              ? isDark
                ? 'border-blue-400/70 bg-blue-500/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_16px_30px_rgba(14,165,233,0.08)] ring-1 ring-blue-300/20'
                : 'border-sky-300 bg-sky-50 shadow-[0_12px_24px_rgba(2,132,199,0.10)] ring-1 ring-sky-200'
              : isDark
                ? 'border-white/10 bg-white/[0.035] hover:border-slate-500 hover:bg-white/[0.07] active:scale-[0.98]'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98]',
          )}
        >
          <div className={cn(
            'flex shrink-0 items-center justify-center rounded-full border',
            bare ? 'h-11 w-11' : 'h-11 w-11 rounded-xl',
            isActive
              ? isDark
                ? 'border-blue-400/35 bg-blue-400/12 text-sky-100'
                : 'bg-sky-100 text-sky-800'
              : isDark
                ? 'border-white/10 bg-slate-950/45 text-slate-300'
                : 'bg-slate-100 text-slate-600',
          )}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className={cn('truncate font-semibold text-slate-950 dark:text-slate-50', bare ? 'text-sm' : 'text-sm')}>{label}</p>
            <span className={cn(
              'mt-1.5 inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 font-medium',
              bare ? 'text-[11px]' : 'text-[10px]',
              isDark ? 'text-slate-100' : 'bg-slate-100 text-slate-700',
            )}>
              <span className={cn('rounded-full', bare ? 'h-2 w-2' : 'h-1.5 w-1.5', isActive ? 'bg-blue-500' : 'bg-slate-500')} />
              {item.status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
            </span>
          </div>
          <span className={cn(
            'absolute right-2.5 top-2.5 flex items-center justify-center rounded-full font-bold',
            bare ? 'h-5 w-5 text-[10px]' : 'h-5 w-5 text-[10px]',
            isActive
              ? isDark
                ? 'border border-blue-300/20 bg-blue-400/15 text-blue-100'
                : 'bg-sky-100 text-sky-800'
              : isDark
                ? 'border border-white/10 bg-slate-950/60 text-slate-300'
                : 'bg-slate-100 text-slate-500',
          )}>
            {index + 1}
          </span>
        </button>
        );
      })}
    </div>
  );

  if (bare) return cards;

  return (
    <div className={cn(
      'w-full rounded-2xl border border-[color:var(--color-border)]/60 p-4 shadow-sm sm:p-5',
      isDark
        ? 'bg-slate-950/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_36px_rgba(0,0,0,0.18)]'
        : 'bg-white shadow-[0_12px_28px_rgba(15,23,42,0.06)]',
    )}>
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-metal-muted-color)] dark:text-slate-400">
            Items ({items.length})
          </p>
          <p className="mt-1 text-xs text-[var(--text-metal-color)] dark:text-slate-300">
            Select an item to view its blueprint, payments, fabrication, and details.
          </p>
        </div>
      </div>
      {cards}
    </div>
  );
}

// ── Media Thumbnail Component (shows real image thumbnail) ──
function MediaThumbnail({ fileKey, type, onPreview }: { fileKey: string; type: 'image' | 'video'; onPreview?: (key: string) => void }) {
  if (type === 'image') {
    return (
      <button
        type="button"
        onClick={() => onPreview?.(fileKey)}
        className="relative group w-24 h-24 rounded-xl border border-[#d2d2d7] dark:border-slate-700 overflow-hidden cursor-pointer"
      >
        <AuthImage
          fileKey={fileKey}
          alt={fileKey.split('/').pop() || 'Image'}
          className="w-24 h-24 object-cover rounded-xl"
          fallback={
            <div className="flex items-center justify-center w-24 h-24 rounded-xl bg-[#f5f5f7] dark:bg-slate-800">
              <Camera className="h-6 w-6 text-[#86868b] dark:text-slate-500" />
            </div>
          }
        />
        <div className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/10 transition-colors">
          <Eye className="h-4 w-4 text-transparent group-hover:text-white transition-colors" />
        </div>
      </button>
    );
  }

  // Video: keep lazy-load approach (no thumbnail preview)
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const getDownloadUrl = useGetDownloadUrl();

  const handleOpen = useCallback(async () => {
    if (url) {
      window.open(url, '_blank');
      return;
    }
    setLoading(true);
    try {
      const res = await getDownloadUrl.mutateAsync(fileKey);
      setUrl(res.downloadUrl);
      window.open(res.downloadUrl, '_blank');
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to load media'));
    } finally {
      setLoading(false);
    }
  }, [fileKey, url, getDownloadUrl]);

  return (
    <button
      type="button"
      onClick={handleOpen}
      className="relative group flex items-center justify-center w-24 h-24 rounded-xl border border-[#d2d2d7] dark:border-slate-700 bg-[#f5f5f7] dark:bg-slate-800 hover:bg-[#f0f0f5] dark:hover:bg-slate-700 transition-colors overflow-hidden"
    >
      {loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-[#86868b]" />
      ) : (
        <>
          <Video className="h-6 w-6 text-[#86868b] dark:text-slate-500 group-hover:text-[#6e6e73] dark:group-hover:text-slate-300 transition-colors" />
          <div className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/10 transition-colors">
            <Eye className="h-4 w-4 text-transparent group-hover:text-white transition-colors" />
          </div>
        </>
      )}
      <span 
        className="absolute bottom-0.5 text-[9px] text-[#86868b] dark:text-slate-400 truncate max-w-[90%] px-1"
        title={fileKey.split('/').pop() || fileKey}
      >
        {fileKey.split('/').pop()?.substring(0, 12)}
      </span>
    </button>
  );
}

// ── Collapsible Section ──
function CollapsibleSection({
  title, icon: Icon, count, children, defaultOpen = false,
}: {
  title: string;
  icon: React.ElementType;
  count: number;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (count === 0) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 w-full text-left py-2 text-sm font-medium text-[#3a3a3e] dark:text-slate-300 hover:text-[#1d1d1f] dark:hover:text-slate-100"
      >
        <Icon className="h-4 w-4 text-[#86868b] dark:text-slate-500" />
        {title}
        <span className="text-xs text-[#86868b] dark:text-slate-400 bg-[#f0f0f5] dark:bg-slate-800 rounded-full px-2 py-0.5">
          {count}
        </span>
        <span className="ml-auto">
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>
      {open && <div className="flex flex-wrap gap-2 pt-1 pb-3">{children}</div>}
    </div>
  );
}

function DetailSectionCard({
  title,
  icon: Icon,
  children,
  className,
  action,
}: {
  title: string;
  icon?: React.ElementType;
  children: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className={cn(
      'overflow-hidden rounded-3xl border border-[color:var(--color-border)]/60 bg-white shadow-[0_16px_40px_rgba(15,23,42,0.06)] dark:bg-slate-950/45 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_42px_rgba(0,0,0,0.18)]',
      className,
    )}>
      <CardHeader className="border-b border-[color:var(--color-border)]/45 bg-slate-50/80 px-5 py-5 dark:bg-white/[0.02]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-3 text-lg font-semibold text-slate-950 dark:text-slate-50">
            {Icon && (
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-100">
                <Icon className="h-5 w-5" />
              </span>
            )}
            {title}
          </CardTitle>
          {action}
        </div>
      </CardHeader>
      <CardContent className="px-5 py-5">
        {children}
      </CardContent>
    </Card>
  );
}

function DetailField({
  label,
  value,
  children,
  className,
}: {
  label: string;
  value?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(
      'rounded-2xl border border-[color:var(--color-border)]/50 bg-slate-50/75 px-4 py-4 dark:bg-white/[0.035]',
      className,
    )}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <div className="mt-2 text-sm font-semibold leading-relaxed text-slate-950 dark:text-slate-100 sm:text-base">
        {children || value || 'Not provided'}
      </div>
    </div>
  );
}

function TabPanelFallback({ message }: { message: string }) {
  const { resolvedTheme } = useThemeStore();
  const isDark = resolvedTheme === 'dark';
  return (
    <div className={`${isDark ? 'metal-panel-strong' : 'metal-panel'} flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-[color:var(--color-border)]/60 px-5 py-8 text-center`}>
      <Loader2 className={`h-5 w-5 animate-spin ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-muted-color)]'}`} />
      <p className={`mt-3 text-sm font-medium ${isDark ? 'text-slate-50' : 'text-[var(--color-card-foreground)]'}`}>Loading section</p>
      <p className={`mt-1 max-w-sm text-xs ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>{message}</p>
    </div>
  );
}

// ── Main Component ──
export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { resolvedTheme } = useThemeStore();
  const isDark = resolvedTheme === 'dark';

  // Determine initial tab from URL path segment (e.g., /projects/:id/blueprint)
  const initialTab = useMemo<TabKey>(() => {
    const path = location.pathname;
    if (path.endsWith('/design-review')) return 'design_review';
    if (path.endsWith('/contract')) return 'contract';
    if (path.endsWith('/blueprint')) return 'blueprint';
    if (path.endsWith('/costing')) return 'costing';
    if (path.endsWith('/payments')) return 'payments';
    if (path.endsWith('/fabrication')) return 'fabrication';

    return 'details';
  }, [location.pathname]);

  const [activeTab, setActiveTab] = useState<TabKey>(initialTab);
  const [activeProjectItem, setActiveProjectItem] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentKey: TabKey) => {
    const currentIndex = tabs.findIndex((tab) => tab.key === currentKey);
    if (currentIndex === -1) return;

    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      const nextIndex = (currentIndex + direction + tabs.length) % tabs.length;
      const nextTab = tabs[nextIndex];
      if (nextTab) setActiveTab(nextTab.key);
    }

    if (event.key === 'Home') {
      event.preventDefault();
      const firstTab = tabs[0];
      if (firstTab) setActiveTab(firstTab.key);
    }

    if (event.key === 'End') {
      event.preventDefault();
      const lastTab = tabs[tabs.length - 1];
      if (lastTab) setActiveTab(lastTab.key);
    }
  };

  // ── Data queries ──
  const { data: project, error: projectError, isLoading, isError, refetch } = useProject(id!);
  const ocularAppointment = useAppointment(project?.ocularAppointmentId || '');
  // The consultation date sets the earliest ocular date while the project waits for its ocular visit.
  const consultationAppointment = useAppointment(
    project?.status === 'draft' && !project?.ocularAppointmentId ? project?.appointmentId || '' : '',
  );
  const projectServiceItems = useMemo(() => getProjectServiceItems(project), [project]);
  const linkedProjectItemId = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('projectItemId') || params.get('itemId') || '';
  }, [location.search]);

  useEffect(() => {
    if (!linkedProjectItemId || !projectServiceItems.length) return;
    const matchedItem = projectServiceItems.find((item) => item.id === linkedProjectItemId);
    if (!matchedItem) return;
    setActiveProjectItem(matchedItem.id);
  }, [linkedProjectItemId, projectServiceItems]);

  const activeProjectItemId = useMemo(() => {
    if (!projectServiceItems.length) return undefined;
    if (activeProjectItem && projectServiceItems.some((item) => item.id === activeProjectItem)) {
      return activeProjectItem;
    }
    return projectServiceItems[0]?.id;
  }, [activeProjectItem, projectServiceItems]);
  const activeProjectItemRecord = useMemo(() => (
    project?.items?.find((item) => item._id === activeProjectItemId)
  ), [project?.items, activeProjectItemId]);
  const { data: blueprint } = useLatestBlueprint(id!, activeProjectItemRecord?._id);
  const { data: paymentPlan, isFetched: isPaymentPlanFetched } = usePaymentPlan(id!, activeProjectItemRecord?._id);
  const { data: payments } = usePaymentsByProject(id!, activeProjectItemRecord?._id);
  const hasPayablePaymentStage = Boolean(paymentPlan?.stages?.some((stage) => (
    ['pending', 'declined'].includes(String(stage.status))
  )));
  const projectPaymentPlanItemIds = useMemo(
    () => projectServiceItems.map((item) => item.id),
    [projectServiceItems],
  );
  const projectPaymentPlanQueries = useProjectPaymentPlans(id!, projectPaymentPlanItemIds);
  const projectPaymentPlansLoading = projectPaymentPlanQueries.some((query) => query.isLoading);
  const projectPaymentSummary = useMemo(() => summarizeProjectPaymentPlans(
    projectServiceItems.map((item) => ({ id: item.id, label: item.label })),
    projectPaymentPlanQueries.map((query) => query.data),
  ), [projectPaymentPlanQueries, projectServiceItems]);

  // ── Mutations ──
  const assignEngineers = useAssignEngineers();
  const updateProject = useUpdateProject();
  const reassignProjectSales = useReassignProjectSales();
  const assignFabrication = useAssignFabrication();
  const updateFabricationAssistants = useUpdateFabricationAssistants();
  const assignDeliveryCrew = useAssignDeliveryCrew();
  const reviewInitialDesign = useReviewInitialDesign();
  const resubmitInitialDesign = useResubmitInitialDesign();
  const backfillInitialDesign = useBackfillInitialDesign();
  const submitProjectReview = useSubmitProjectReview();
  const skipProjectReview = useSkipProjectReview();

  // ── Auth ──
  const user = useAuthStore((s) => s.user);
  const isEngineer = user?.roles?.some((r: string) => r === Role.ENGINEER);
  const isCustomer = user?.roles?.some((r: string) => r === Role.CUSTOMER);
  const isAdmin = user?.roles?.some((r: string) => r === Role.ADMIN);
  const isCashier = user?.roles?.some((r: string) => r === Role.CASHIER);
  const isSalesStaffUser = user?.roles?.some((r: string) => r === Role.SALES_STAFF);
  const canViewFeeBreakdown = Boolean(isCustomer || isCashier || isAdmin || isSalesStaffUser);
  // The design fee is a separate payment the customer makes before the blueprint starts.
  const customerFeeSummary = useProjectFeeSummary(id, Boolean(isCustomer));
  const designFeeDue = Boolean(isCustomer && customerFeeSummary.data?.designFee.status === 'pending');
  const designFeeAmount = customerFeeSummary.data?.designFee.amount ?? 0;
  const [designFeePromptOpen, setDesignFeePromptOpen] = useState(false);
  useEffect(() => {
    if (!designFeeDue || !id) return;
    // Show the reminder once per browser session for each project.
    const key = `design-fee-prompt:${id}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // Storage can be blocked; the popup still shows.
    }
    setDesignFeePromptOpen(true);
  }, [designFeeDue, id]);
  const shouldHideAmount = user?.roles?.some((r: string) => [Role.ADMIN, Role.APPOINTMENT_AGENT, Role.ENGINEER, Role.FABRICATION_STAFF].includes(r as Role));
  const isFabricationStaff = user?.roles?.some((r: string) => r === Role.FABRICATION_STAFF);
  const isStaff = !isCustomer; // any non-customer role

  const activityHistory = useActivityHistory('projects', id || '', isStaff && activeTab === 'activity');

  const tabs = useMemo(() => {
    if (isEngineer || isFabricationStaff) {
      // Prioritize Blueprint for tech staff and hide Payments
      const order: TabKey[] = isEngineer
        ? ['details', 'design_review', 'contract', 'blueprint', 'costing', 'fabrication', 'activity']
        : ['details', 'design_review', 'contract', 'blueprint', 'fabrication', 'activity'];
      return order
        .map((k) => ALL_TABS.find((t) => t.key === k))
        .filter(Boolean) as typeof ALL_TABS;
    }
    if (isCustomer) {
      return ALL_TABS.filter((tab) => tab.key !== 'design_review' && tab.key !== 'activity');
    }
    return ALL_TABS;
  }, [isEngineer, isFabricationStaff, isCustomer]);

  // The project's own lead fabricator picks their assistants (the system assigns the lead only).
  const isProjectFabricationLead = canEditFabricationAssistants(project, user?._id);
  // ── Fabrication staff with their availability and active projects (engineer / admin / this lead) ──
  const fabWorkload = useFabricationStaffWorkload(Boolean(isEngineer || isAdmin || isProjectFabricationLead));
  // A project not started yet: its place in line, or the reserved lead it waits for (QA 2026-11-30).
  const fabQueue = useFabricationQueue(project?._id, Boolean((isEngineer || isAdmin) && project?.status === ProjectStatus.PAYMENT_PENDING));

  const [salesStaffList, setSalesStaffList] = useState<Array<{
    _id: string;
    firstName: string;
    lastName: string;
    availabilityStatus?: StaffAvailabilityStatus;
    availabilityNote?: string;
  }>>([]);
  const [selectedSalesStaffId, setSelectedSalesStaffId] = useState('');
  const [deliveryTypeDraft, setDeliveryTypeDraft] = useState<DeliveryType>(DeliveryType.SHOP_FABRICATED);

  useEffect(() => {
    setDeliveryTypeDraft((project?.deliveryType as DeliveryType | undefined) || DeliveryType.SHOP_FABRICATED);
  }, [project?.deliveryType]);

  // ── Fab assignment form state ──
  const [showFabForm, setShowFabForm] = useState(false);
  const [fabLeadId, setFabLeadId] = useState('');
  const [fabAssistantIds, setFabAssistantIds] = useState<string[]>([]);
  const fabricationAssignFormRef = useRef<HTMLDivElement | null>(null);
  // The team each form was opened on (sent as expected*, so a save never replaces a newer team),
  // and the notice shown when the live team changes under an open form (realtime, 2026-11-28).
  const [fabFormBase, setFabFormBase] = useState<FabricationTeamSnapshot | null>(null);
  // ── Lead's own assistants form ──
  const [showAssistantsForm, setShowAssistantsForm] = useState(false);
  const [assistantDraft, setAssistantDraft] = useState<string[]>([]);
  const [assistantsBase, setAssistantsBase] = useState<string[] | null>(null);
  const [assistantsNotice, setAssistantsNotice] = useState<string | null>(null);
  // ── Delivery / installation crew form state ──
  const [showCrewForm, setShowCrewForm] = useState(false);
  const [crewIds, setCrewIds] = useState<string[]>([]);
  const [crewDate, setCrewDate] = useState('');
  const deliveryScheduleRef = useRef<HTMLDivElement | null>(null);
  const [designReviewNotes, setDesignReviewNotes] = useState('');
  const [projectReviewRating, setProjectReviewRating] = useState('5');
  const [projectReviewComment, setProjectReviewComment] = useState('');
  const [projectReviewSkipReason, setProjectReviewSkipReason] = useState('');
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [showSkipReviewDialog, setShowSkipReviewDialog] = useState(false);
  const [initialDesignKeys, setInitialDesignKeys] = useState<string[]>([]);
  const [initialDesignNotes, setInitialDesignNotes] = useState('');
  const [initialDesignBackfillReason, setInitialDesignBackfillReason] = useState('Synthetic demo backfill for a historical project that originally skipped the initial design step.');
  const [initialDesignUploading, setInitialDesignUploading] = useState(false);
  const [initialDesignFileSizeBytes, setInitialDesignFileSizeBytes] = useState<number | null>(null);
  const [reviewConfirmDecision, setReviewConfirmDecision] = useState<'approved' | 'declined' | null>(null);

  // ── Derived ──
  const visitReport: VisitReport | null = useMemo(() => {
    const activeReport = activeProjectItemRecord?.ocularVisitReportId || activeProjectItemRecord?.consultationVisitReportId;
    if (activeReport && typeof activeReport !== 'string') return activeReport as VisitReport;
    if (activeProjectItemRecord) return null;
    if (!project?.visitReportId || typeof project.visitReportId === 'string') return null;
    return project.visitReportId as VisitReport;
  }, [activeProjectItemRecord, project]);

  const hasMultipleProjectItems = projectServiceItems.length > 1;
  const activeMaterials = getItemScopedProjectValue(activeProjectItemRecord?.materials, project?.materialType, hasMultipleProjectItems);
  const activeFinishes = getItemScopedProjectValue(activeProjectItemRecord?.finishes, project?.finishColor, hasMultipleProjectItems);
  const activePreferredDesign = getItemScopedProjectValue(activeProjectItemRecord?.preferredDesign, project?.preferredDesign, hasMultipleProjectItems);
  const activeCustomerRequirements = getItemScopedProjectValue(activeProjectItemRecord?.customerRequirements, project?.customerRequirements, hasMultipleProjectItems);
  const activeProjectNotes = getItemScopedProjectValue(activeProjectItemRecord?.notes, project?.notes, hasMultipleProjectItems);
  const activeMeasurements = getItemScopedProjectValue(activeProjectItemRecord?.measurements, project?.measurements, hasMultipleProjectItems);
  const activeLineItems = getItemScopedProjectValue(activeProjectItemRecord?.lineItems, project?.lineItems, hasMultipleProjectItems) || [];
  const activeMeasurementUnit = getItemScopedProjectValue(activeProjectItemRecord?.measurementUnit, project?.measurementUnit, hasMultipleProjectItems) || 'cm';
  const activePhotoKeys = getItemScopedProjectValue(activeProjectItemRecord?.photoKeys?.length ? activeProjectItemRecord.photoKeys : visitReport?.photoKeys, project?.photoKeys, hasMultipleProjectItems) || [];
  const activeVideoKeys = getItemScopedProjectValue(activeProjectItemRecord?.videoKeys?.length ? activeProjectItemRecord.videoKeys : visitReport?.videoKeys, project?.videoKeys, hasMultipleProjectItems) || [];
  const activeSketchKeys = getItemScopedProjectValue(activeProjectItemRecord?.sketchKeys?.length ? activeProjectItemRecord.sketchKeys : visitReport?.sketchKeys, project?.sketchKeys, hasMultipleProjectItems) || [];
  const activeReferenceImageKeys = getItemScopedProjectValue(activeProjectItemRecord?.referenceImageKeys?.length ? activeProjectItemRecord.referenceImageKeys : visitReport?.referenceImageKeys, project?.referenceImageKeys, hasMultipleProjectItems) || [];

  const activeProjectItemHasSpecifications = hasMeaningfulSpecifications(activeProjectItemRecord?.specifications);
  const visitReportHasSpecifications = hasMeaningfulSpecifications(visitReport?.specifications);

  const activeWorkflowStatus = getDisplayItemStatus(project?.status, activeProjectItemRecord?.status) || 'submitted';
  const projectSiteAddress = getProjectDisplaySiteAddress(project, visitReport);

  const isAssignedEngineer = useMemo(() => {
    if (!project) return false;
    return isProjectEngineerAssigned(project, user?._id);
  }, [user, project]);
  const isAssignedFabrication = useMemo(() => {
    if (!project) return false;
    return isAssignedFabricationMember(project, user?._id);
  }, [project, user]);
  const isAssignedSales = useMemo(() => {
    if (!user?._id || !project?.salesStaffId) return false;
    return (typeof project.salesStaffId === 'string' ? project.salesStaffId : project.salesStaffId._id) === user._id;
  }, [project, user]);
  // The staff who took a handed-over ocular visit can also collect the design fee at the site.
  const ocularSalesStaff = ocularAppointment.data?.salesStaffId;
  const isOcularSalesStaff = Boolean(
    user?._id && user.roles.includes(Role.SALES_STAFF) && ocularSalesStaff
    && (typeof ocularSalesStaff === 'string' ? ocularSalesStaff : ocularSalesStaff._id) === user._id,
  );
  const currentSalesStaffId = useMemo(() => {
    if (!project?.salesStaffId) return '';
    return typeof project.salesStaffId === 'string' ? project.salesStaffId : project.salesStaffId._id;
  }, [project?.salesStaffId]);
  const currentSalesStaffName = useMemo(() => {
    if (!project?.salesStaffId) return 'Not assigned yet';
    if (typeof project.salesStaffId !== 'string') {
      return `${project.salesStaffId.firstName} ${project.salesStaffId.lastName}`;
    }
    const fromList = salesStaffList.find((staff) => staff._id === project.salesStaffId);
    return fromList ? `${fromList.firstName} ${fromList.lastName}` : 'Assigned sales staff';
  }, [project?.salesStaffId, salesStaffList]);
  const activeInitialDesignKeys = useMemo(
    () => {
      if (activeProjectItemRecord) return activeProjectItemRecord.initialDesignKeys || [];
      return project?.initialDesignKeys || [];
    },
    [activeProjectItemRecord, project?.initialDesignKeys],
  );
  const activeInitialDesignNotes = cleanSalesNotes(project?.initialDesignNotes) || cleanSalesNotes(activeProjectItemRecord?.initialDesignNotes);
  const activeDesignReviewStatus = activeProjectItemRecord
    ? activeProjectItemRecord.designReviewStatus || 'not_required'
    : project?.designReviewStatus || 'not_required';
  const activeDesignReviewNotes = activeProjectItemRecord
    ? activeProjectItemRecord.designReviewNotes
    : project?.designReviewNotes;
  const hasInitialDesign = Boolean(activeInitialDesignKeys.length || activeInitialDesignNotes);
  const activeSelectedDesignTemplateName = activeProjectItemRecord?.selectedDesignTemplateName;
  const activeSelectedDesignTemplateImageUrl = activeProjectItemRecord?.selectedDesignTemplateImageUrl;
  const activeSelectedDesignTemplateServiceType = activeProjectItemRecord?.serviceType;
  // The design can come from a sales upload, a selected template, or the item specs/sketches.
  const hasDesignReference = Boolean(
    hasInitialDesign
    || activeSelectedDesignTemplateName
    || activeProjectItemHasSpecifications
    || activeSketchKeys.length
    || activeReferenceImageKeys.length,
  );
  const initialDesignBackfill = project?.initialDesignBackfill;
  const hasBackfilledInitialDesign = Boolean(initialDesignBackfill?.backfilledAt);
  const primaryInitialDesignKey = activeInitialDesignKeys[0];
  const { url: primaryInitialDesignUrl } = useAuthenticatedUrl(primaryInitialDesignKey);
  const initialDesignPreviewFileName = primaryInitialDesignKey ? getFileName(primaryInitialDesignKey) : 'Initial design file';
  const initialDesignPreviewTypeLabel = primaryInitialDesignKey ? getFileTypeLabel(primaryInitialDesignKey) : 'No file uploaded';
  const initialDesignSubmittedAt = activeProjectItemRecord?.updatedAt
    || project?.updatedAt
    || project?.createdAt;
  const initialDesignUploaderName = project?.salesStaffName || currentSalesStaffName || 'Sales Team';
  const initialDesignFileSizeText = formatFileSize(initialDesignFileSizeBytes ?? undefined);
  const hasVisitMeasurements = visitReportHasMeasurements(visitReport);
  const ocularVisitDateSource = visitReport?.actualVisitDateTime || ocularAppointment.data?.date;
  const ocularVisitDateLabel = ocularVisitDateSource ? format(new Date(ocularVisitDateSource), 'MMM d, yyyy') : '';
  const canReviewInitialDesign = Boolean(
    (isAdmin || isAssignedEngineer)
    && hasInitialDesign
    && !hasBackfilledInitialDesign
    && !blueprint
    && ['pending', 'not_required'].includes(activeDesignReviewStatus),
  );
  const canManageInitialDesign = Boolean((isAdmin || isAssignedSales) && !blueprint && !hasBackfilledInitialDesign);
  const canBackfillInitialDesign = Boolean(
    isAdmin &&
    !hasInitialDesign &&
    project &&
    project.status !== 'draft' &&
    (Boolean(blueprint) || ['approved', 'payment_pending', 'fabrication', 'completed'].includes(project.status)),
  );
  const canViewFabrication = Boolean(project && canViewFabricationUpdates(project, user));
  const canManageFabrication = Boolean(project && canManageFabricationUpdates(project, user));
  const showFabricationAssignmentNotice = Boolean(isFabricationStaff && !isAssignedFabrication && !isAdmin);
  const canReassignProjectSales = Boolean(
    isAdmin
    && project
    && ![ProjectStatus.CANCELLED, ProjectStatus.COMPLETED].includes(project.status as ProjectStatus),
  );
  const canEngineerClaimProject = Boolean(
    isEngineer
    && project?.status === 'submitted'
    && project.contractStatus === ContractStatus.UPLOADED
    && project.engineerIds.length === 0
    && !isAssignedEngineer,
  );
  const hasProjectReviewSubmitted = Boolean(project?.customerReview?.submittedAt);
  const hasProjectReviewSkipped = Boolean(project?.customerReview?.skippedAt);
  const canPromptProjectReview = Boolean(isCustomer && project?.status === 'completed' && !hasProjectReviewSubmitted && !hasProjectReviewSkipped);
  const showDesignReviewTabIndicator = Boolean(
    isAssignedEngineer
    && hasInitialDesign
    && !hasBackfilledInitialDesign
    && !blueprint
    && ['pending', 'not_required'].includes(activeDesignReviewStatus),
  );
  const showBlueprintTabIndicator = Boolean(
    isAssignedEngineer
    && project
    && activeWorkflowStatus === ProjectStatus.BLUEPRINT
    && (!blueprint || (blueprint.status === 'revision_requested' && blueprint.revisionComponent !== 'costing')),
  );
  const activeQuotationTotal = Number(blueprint?.quotation?.total || 0);
  const showCostingTabIndicator = Boolean(
    isAssignedEngineer
    && project
    && activeWorkflowStatus === ProjectStatus.BLUEPRINT
    && activeProjectItemRecord
    && (blueprint?.status === 'revision_requested'
      ? blueprint.revisionComponent === 'costing'
      : !blueprint?.quotation || activeQuotationTotal <= 0),
  );
  const blueprintReadyForCustomerReview = Boolean(
    isCustomer
    && blueprint
    && blueprint.status !== 'revision_requested'
    && blueprint.blueprintKey
    && blueprint.designKey
    && blueprint.quotation
    && blueprint.quotationReviewStatus === 'sent_to_customer'
    && activeQuotationTotal > 0,
  );
  const showCustomerBlueprintApprovalIndicator = Boolean(
    blueprintReadyForCustomerReview
    && !blueprint?.blueprintApproved,
  );
  const showCustomerCostingApprovalIndicator = Boolean(
    blueprintReadyForCustomerReview
    && !blueprint?.costingApproved,
  );
  const showBlueprintTabBadge = showBlueprintTabIndicator || showCustomerBlueprintApprovalIndicator;
  const showCostingTabBadge = showCostingTabIndicator || showCustomerCostingApprovalIndicator;
  const paymentTabPendingCount = useMemo(() => (
    projectPaymentPlanQueries.reduce((count, query) => {
      const plan = query.data;
      if (!plan?.stages?.length) return count;
      return count + (plan.stages.some((stage) => String(stage.status) !== 'verified') ? 1 : 0);
    }, 0)
  ), [projectPaymentPlanQueries]);
  const showPaymentsTabIndicator = paymentTabPendingCount > 0;
  const allRequiredInitialFabricationPaymentsVerified = Boolean(
    project?.status === ProjectStatus.FABRICATION
    || project?.status === ProjectStatus.COMPLETED
    || (
      projectPaymentPlanItemIds.length > 0
      && projectPaymentSummary.allInitialPaymentsVerified
    )
    || (
      projectPaymentPlanItemIds.length === 0
      && paymentPlan?.stages?.[0]?.status === 'verified'
    ),
  );
  const canAssignFabricationTeam = Boolean(
    project
    && [ProjectStatus.APPROVED, ProjectStatus.PAYMENT_PENDING, ProjectStatus.FABRICATION].includes(project.status as ProjectStatus),
  );
  const isActivePaymentPlanFullyVerified = Boolean(
    paymentPlan?.stages?.length
    && paymentPlan.stages.every((stage) => String(stage.status) === 'verified'),
  );
  const workflowStatus = resolveProjectWorkflowStatus({
    project,
    item: activeProjectItemRecord,
    blueprint,
    initialPaymentVerified: isInitialPaymentVerified(paymentPlan ? [paymentPlan] : []),
  });
  // Payment progress has its own badge next to the project status once a plan exists.
  const paymentWorkflowStatus = paymentPlan?.stages?.length ? resolvePaymentWorkflowStatus([paymentPlan]) : null;
  // Once design and billing are approved, take the customer straight to Costing, where the
  // payment plan dialog opens. Only when no tab was chosen in the URL, and once per visit.
  const landedOnCostingRef = useRef(false);
  const customerReadyForPaymentPlan = Boolean(
    isCustomer
    && initialTab === 'details'
    && isPaymentPlanFetched
    && !paymentPlan
    && blueprint?.blueprintApproved
    && blueprint.costingApproved
    && blueprint.quotationReviewStatus === 'sent_to_customer',
  );
  useEffect(() => {
    if (!customerReadyForPaymentPlan || landedOnCostingRef.current) return;
    landedOnCostingRef.current = true;
    setActiveTab('costing');
  }, [customerReadyForPaymentPlan]);
  const projectStatusBadgeStatus = workflowStatus.key || (isActivePaymentPlanFullyVerified ? 'verified' : activeWorkflowStatus);
  const projectStatusBadgeLabel = workflowStatus.label || (isActivePaymentPlanFullyVerified ? 'Paid' : undefined);
  const contractFileName = project?.contractFileName || (project?.contractFileKey ? getFileName(project.contractFileKey) : 'Signed contract');
  const contractFileExtension = getFileExtension(contractFileName);
  const contractIsPdf = contractFileExtension === 'pdf' || project?.contractContentType === 'application/pdf';
  const contractIsImage = IMAGE_FILE_EXTENSIONS.has(contractFileExtension);
  const contractFileSizeText = formatFileSize(project?.contractFileSize);
  const {
    url: contractPreviewUrl,
    isLoading: contractPreviewLoading,
    error: contractPreviewError,
  } = useAuthenticatedUrl(project?.contractFileKey);

  useEffect(() => {
    if (!primaryInitialDesignUrl) {
      setInitialDesignFileSizeBytes(null);
      return;
    }

    const controller = new AbortController();

    const resolveFileSize = async () => {
      try {
        const headRes = await fetch(primaryInitialDesignUrl, {
          method: 'HEAD',
          signal: controller.signal,
        });
        const headLength = Number(headRes.headers.get('content-length') || 0);
        if (headLength > 0) {
          setInitialDesignFileSizeBytes(headLength);
          return;
        }
      } catch {
        // Fall through to GET fallback.
      }

      try {
        const getRes = await fetch(primaryInitialDesignUrl, { signal: controller.signal });
        const blob = await getRes.blob();
        setInitialDesignFileSizeBytes(blob.size > 0 ? blob.size : null);
      } catch {
        setInitialDesignFileSizeBytes(null);
      }
    };

    void resolveFileSize();
    return () => controller.abort();
  }, [primaryInitialDesignUrl]);

  const availabilityLabel = (status?: StaffAvailabilityStatus) => {
    switch (status) {
      case StaffAvailabilityStatus.UNAVAILABLE:
        return 'Unavailable';
      case StaffAvailabilityStatus.ON_LEAVE:
        return 'On Leave';
      default:
        return 'Available';
    }
  };

  const isAvailabilityBlocked = (status?: StaffAvailabilityStatus) => (
    status === StaffAvailabilityStatus.UNAVAILABLE || status === StaffAvailabilityStatus.ON_LEAVE
  );

  useEffect(() => {
    if (!isAdmin) return;

    api.get<ApiResponse<Array<{
      _id: string;
      firstName: string;
      lastName: string;
      availabilityStatus?: StaffAvailabilityStatus;
      availabilityNote?: string;
    }>>>('/users/sales-staff')
      .then((res) => setSalesStaffList(res.data.data))
      .catch(() => setSalesStaffList([]));
  }, [isAdmin]);

  useEffect(() => {
    if (!currentSalesStaffId) return;
    setSelectedSalesStaffId(currentSalesStaffId);
  }, [currentSalesStaffId]);

  useEffect(() => {
    setInitialDesignKeys(activeInitialDesignKeys);
    setInitialDesignNotes(activeInitialDesignNotes || '');
    setInitialDesignBackfillReason(
      project?.initialDesignBackfill?.reason ||
      'Synthetic demo backfill for a historical project that originally skipped the initial design step.',
    );
  }, [activeInitialDesignKeys, activeInitialDesignNotes, project?.initialDesignBackfill?.reason]);

  useEffect(() => {
    // Keep engineer review input scoped per active project item.
    setDesignReviewNotes(activeDesignReviewNotes || '');
  }, [activeProjectItemRecord?._id, activeDesignReviewNotes]);

  // ── Handlers ──
  const [lightboxKey, setLightboxKey] = useState<string | null>(null);

  const handleReviewInitialDesign = async (decision: 'approved' | 'declined') => {
    if (!project) return;
    if (decision === 'declined' && !designReviewNotes.trim()) {
      toast.error('Add review notes before declining the initial design.');
      return;
    }

    try {
      await reviewInitialDesign.mutateAsync({
        id: project._id,
        decision,
        notes: designReviewNotes.trim() || undefined,
        projectItemId: activeProjectItemRecord?._id,
      });
      toast.success(
        decision === 'approved'
          ? 'Initial design approved for engineering handoff.'
          : 'Initial design declined. Sales staff has been notified.',
      );
      setDesignReviewNotes('');
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to submit design review'));
    }
  };

  const requestReviewInitialDesign = (decision: 'approved' | 'declined') => {
    if (decision === 'declined' && !designReviewNotes.trim()) {
      toast.error('Add review notes before declining the initial design.');
      return;
    }

    setReviewConfirmDecision(decision);
  };

  const handleResubmitInitialDesign = async () => {
    if (!project) return;
    if (initialDesignKeys.length === 0 && !initialDesignNotes.trim()) {
      toast.error('Add at least one design file or a note before saving.');
      return;
    }

    try {
      await resubmitInitialDesign.mutateAsync({
        id: project._id,
        initialDesignKeys,
        initialDesignNotes: initialDesignNotes.trim() || undefined,
        projectItemId: activeProjectItemRecord?._id,
      });
      toast.success('Initial design updated and sent back for engineer review.');
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to update initial design'));
    }
  };

  const handleBackfillInitialDesign = async () => {
    if (!project) return;
    if (initialDesignKeys.length === 0 && !initialDesignNotes.trim()) {
      toast.error('Add at least one design file or a note before backfilling.');
      return;
    }
    if (!initialDesignBackfillReason.trim()) {
      toast.error('Add a reason so this historical backfill stays traceable.');
      return;
    }

    try {
      await backfillInitialDesign.mutateAsync({
        id: project._id,
        initialDesignKeys,
        initialDesignNotes: initialDesignNotes.trim() || undefined,
        backfillReason: initialDesignBackfillReason.trim(),
      });
      toast.success('Synthetic demo initial design backfill saved for this historical project.');
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to backfill initial design'));
    }
  };


  const handleDownloadContract = async () => {
    try {
      if (project?.contractFileKey) {
        await openAuthenticatedFile(project.contractFileKey);
        return;
      }
      const { data } = await api.get(`/projects/${id}/contract-url`, {
      });
      window.open(data.data.url, '_blank');
    } catch (err: any) {
      toast.error(extractErrorMessage(err, 'Failed to get download link'));
    }
  };

  const handleClaimProject = async () => {
    if (!user?._id) return;
    try {
      await assignEngineers.mutateAsync({ id: id!, engineerIds: [user._id] });
      toast.success('You’ve been assigned to this project. Next: upload the blueprint and costing for customer review.', { duration: 5000 });
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to claim project'));
    }
  };

  /**
   * QA 2026-11-30: a team saved on a project not started yet may be a reservation (unpaid, or its lead
   * still busy in the workshop). Says what the project then waits for; null when it starts at once.
   */
  const onHoldNoticeFor = (leadId: string) => {
    if (!project || !leadId) return null;
    const lead = fabWorkload.data?.find((member) => member._id === leadId);
    const leadName = lead ? `${lead.firstName} ${lead.lastName}`.trim() : '';
    return fabricationOnHoldNotice({
      started: project.status === ProjectStatus.FABRICATION,
      paid: allRequiredInitialFabricationPaymentsVerified,
      leadName: leadName || 'the lead',
      leadBusyOn: lead ? busyElsewhereLabel(lead, project._id) : null,
    });
  };

  const handleAssignFabrication = async () => {
    if (!fabLeadId) {
      toast.error('Please select a fabrication lead');
      return;
    }
    if (!canAssignFabricationTeam) {
      toast.error('Team assignment unlocks after the customer approves the blueprint and costing.');
      return;
    }
    const changingTeam = Boolean(fabricationTeamIds(project).leadId);
    const onHold = onHoldNoticeFor(fabLeadId);
    // The team this form was opened on: a save over a newer one (e.g. the system's) is refused.
    const base = fabFormBase ?? fabricationTeamSnapshot(project);
    try {
      await assignFabrication.mutateAsync({
        id: id!,
        fabricationLeadId: fabLeadId,
        fabricationAssistantIds: fabAssistantIds,
        expectedLeadId: base.leadId,
        expectedAssistantIds: base.assistantIds,
      });
      toast.success(
        onHold
          ? `${changingTeam ? 'Fabrication team updated' : 'Fabrication team reserved'}. ${onHold}`
          : changingTeam
            ? 'Fabrication team updated.'
            : 'Fabrication team assigned! They can now post fabrication updates.',
        { duration: onHold ? 7000 : 5000 },
      );
      setShowFabForm(false);
      setFabLeadId('');
      setFabAssistantIds([]);
      setFabFormBase(null);
      refetch();
    } catch (err) {
      // The hook reloads the team, so a team that changed meanwhile shows up in this form at once.
      toast.error(extractErrorMessage(err, 'Failed to assign fabrication team'));
    }
  };

  const handleReassignProjectSales = async () => {
    if (!project) return;
    if (!selectedSalesStaffId) {
      toast.error('Select a sales staff member first');
      return;
    }
    if (selectedSalesStaffId === currentSalesStaffId) {
      toast.error('Select a different sales staff member');
      return;
    }

    try {
      await reassignProjectSales.mutateAsync({
        id: project._id,
        salesStaffId: selectedSalesStaffId,
      });
      toast.success('Project sales staff reassigned successfully.');
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to reassign sales staff'));
    }
  };

  const handleDeliveryTypeChange = async () => {
    if (!project || deliveryTypeDraft === project.deliveryType) return;
    try {
      await updateProject.mutateAsync({ id: project._id, deliveryType: deliveryTypeDraft });
      toast.success('Delivery type updated.');
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to update delivery type'));
    }
  };

  const toggleAssistant = (staffId: string) => {
    setFabAssistantIds((prev) =>
      prev.includes(staffId) ? prev.filter((id) => id !== staffId) : [...prev, staffId],
    );
  };

  /** Engineer / admin: the assign form, pre-filled with the current team. */
  const handleOpenChangeTeam = () => {
    const team = fabricationTeamIds(project);
    setFabLeadId(team.leadId);
    setFabAssistantIds(team.assistantIds);
    setFabFormBase(fabricationTeamSnapshot(project));
    setShowFabForm(true);
    requestAnimationFrame(() => {
      fabricationAssignFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  /** Lead: their own assistants, starting from the current ones. */
  const handleOpenAssistantsForm = () => {
    const current = fabricationTeamIds(project).assistantIds;
    setAssistantDraft(current);
    setAssistantsBase(current);
    setAssistantsNotice(null);
    setShowAssistantsForm(true);
  };

  const toggleAssistantDraft = (staffId: string) => {
    setAssistantDraft((prev) =>
      prev.includes(staffId) ? prev.filter((assistantId) => assistantId !== staffId) : [...prev, staffId],
    );
  };

  const handleSaveAssistants = async () => {
    try {
      await updateFabricationAssistants.mutateAsync({
        id: id!,
        fabricationAssistantIds: assistantDraft,
        expectedAssistantIds: assistantsBase ?? fabricationTeamIds(project).assistantIds,
      });
      toast.success(assistantDraft.length > 0 ? 'Assistants saved.' : 'Assistants removed.');
      setShowAssistantsForm(false);
      setAssistantsBase(null);
      setAssistantsNotice(null);
      refetch();
    } catch (err) {
      // The hook reloads the team; the list below follows it.
      toast.error(extractErrorMessage(err, 'Failed to save the assistants'));
    }
  };

  // Realtime (2026-11-28): the socket reloads the project. When its team changed under an open
  // form (the system assigned a lead, or someone else saved), the form takes the latest team
  // instead of saving over it. A lead who was removed loses the assistants form.
  useEffect(() => {
    if (!project || !showFabForm || !fabFormBase) return;
    const live = fabricationTeamSnapshot(project);
    if (!teamChangedSince(fabFormBase, live)) return;
    setFabLeadId(live.leadId ?? '');
    setFabAssistantIds(live.assistantIds);
    setFabFormBase(live);
  }, [project, showFabForm, fabFormBase]);

  useEffect(() => {
    if (!project || !showAssistantsForm || !assistantsBase) return;
    if (!canEditFabricationAssistants(project, user?._id)) {
      setShowAssistantsForm(false);
      setAssistantsBase(null);
      return;
    }
    const live = fabricationTeamSnapshot(project).assistantIds;
    if (!teamChangedSince({ leadId: null, assistantIds: assistantsBase }, { leadId: null, assistantIds: live })) return;
    setAssistantDraft(live);
    setAssistantsBase(live);
    setAssistantsNotice(ASSISTANTS_CHANGED_NOTICE);
  }, [project, showAssistantsForm, assistantsBase, user?._id]);

  const toggleCrewMember = (staffId: string) => {
    setCrewIds((prev) =>
      prev.includes(staffId) ? prev.filter((crewId) => crewId !== staffId) : [...prev, staffId],
    );
  };

  const handleAssignDeliveryCrew = async () => {
    const needsCrew = project?.deliveryType === DeliveryType.ON_SITE_INSTALLATION;
    if (needsCrew && crewIds.length === 0) {
      toast.error('Select at least one installation crew member');
      return;
    }
    // An unchanged date may already be in the past; only a new date is checked here.
    const dateError = crewDate === project?.deliverySchedule?.date ? null : deliveryDateError(crewDate);
    if (dateError) {
      toast.error(dateError);
      return;
    }
    try {
      await assignDeliveryCrew.mutateAsync({ id: id!, deliveryCrewIds: needsCrew ? crewIds : [], deliveryDate: crewDate });
      toast.success(needsCrew
        ? `Installation crew assigned for ${formatDeliveryDay(crewDate)}.`
        : `Delivery date set for ${formatDeliveryDay(crewDate)}.`);
      setShowCrewForm(false);
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, needsCrew ? 'Failed to assign the installation crew' : 'Failed to set the delivery date'));
    }
  };

  const handleOpenFabricationAssign = () => {
    if (!canAssignFabricationTeam) {
      toast.error('Team assignment unlocks after the customer approves the blueprint and costing.');
      return;
    }
    setFabFormBase(fabricationTeamSnapshot(project));
    setShowFabForm(true);
    requestAnimationFrame(() => {
      fabricationAssignFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleSubmitProjectReview = async () => {
    const rating = Number(projectReviewRating);
    if (!rating || rating < 1 || rating > 5) {
      toast.error('Please select a valid rating');
      return;
    }

    try {
      await submitProjectReview.mutateAsync({
        projectId: id!,
        rating,
        comment: projectReviewComment.trim() || undefined,
      });
      toast.success('Thanks for your review. Your feedback was saved.');
      setShowReviewForm(false);
      setProjectReviewComment('');
      setProjectReviewSkipReason('');
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to submit review'));
    }
  };

  const handleSkipProjectReview = async () => {
    try {
      await skipProjectReview.mutateAsync({
        projectId: id!,
        reason: projectReviewSkipReason.trim() || undefined,
      });
      toast.success('No problem. You can continue using your project dashboard.');
      setShowSkipReviewDialog(false);
      setProjectReviewSkipReason('');
      refetch();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to skip review'));
    }
  };

  if (isLoading) return <PageLoader />;
  if (usesFabricationProjectScope(user?.roles ?? []) && isAxiosError(projectError) && projectError.response?.status === 403) {
    return <PageError message="You are not assigned to this project." />;
  }
  if (isError || !project) return <PageError onRetry={refetch} />;

  const hasFabLead = project.fabricationLeadId && typeof project.fabricationLeadId !== 'string';
  // Assigned engineer / admin: assign the team (or change it); the system may have picked the lead.
  const canManageFabricationTeamForm = Boolean((isEngineer && isAssignedEngineer) || isAdmin);
  const canChangeTeam = canChangeFabricationTeam(project, { isAssignedEngineer: Boolean(isEngineer && isAssignedEngineer), isAdmin: Boolean(isAdmin) });
  const fabricationLeadName = personName(project.fabricationLeadId);
  const fabricationAssistantNames = (project.fabricationAssistantIds || []).map(personName).filter(Boolean);
  const fabricationAutoAssignedText = autoAssignedLabel(project.fabricationAutoAssignedAt);
  const fabricationLeadIdValue = fabricationTeamIds(project).leadId;
  // QA 2026-11-30: before the start, a busy lead can be reserved (the project waits for them).
  const fabricationStarted = project.status === ProjectStatus.FABRICATION;
  const fabOnHoldNotice = showFabForm ? onHoldNoticeFor(fabLeadId) : null;
  const fabQueueStatus = fabQueue.data;
  const fabQueueLines = !hasFabLead && fabQueueStatus?.kind === 'general' ? fabricationQueueLines(fabQueueStatus) : null;
  const reservedTeamText = hasFabLead && project.status === ProjectStatus.PAYMENT_PENDING && fabQueueStatus?.kind === 'reserved'
    ? reservationStatusText(fabQueueStatus)
    : null;
  // The lead's own view of a project reserved for them (from their workload row; no queue call).
  const ownWorkload = isProjectFabricationLead ? fabWorkload.data?.find((member) => member._id === user?._id) : undefined;
  const ownReservation = ownWorkload?.reservedProjects?.find((item) => item._id === project._id && item.role === 'lead');
  const leadReservedText = ownWorkload && ownReservation && project.status === ProjectStatus.PAYMENT_PENDING
    ? leadReservationText({ paid: ownReservation.paid, busyOn: busyElsewhereLabel(ownWorkload, project._id) })
    : null;
  const deliveryCrew = (project.deliveryCrewIds || []).map((member) => (
    typeof member === 'string'
      ? { _id: member, name: '' }
      : { _id: member._id, name: `${member.firstName} ${member.lastName}`.trim() }
  ));
  const deliveryCrewNames = deliveryCrew.map((member) => member.name).filter(Boolean);
  // On-site installation uses RMV's own crew; a delivery goes out with a third-party courier (date only).
  const isOnSiteInstallation = project.deliveryType === DeliveryType.ON_SITE_INSTALLATION;
  // Team strip on Details / customer Fabrication tab (2026-11-29): names only.
  const teamEngineers = (project.engineerIds || [])
    .filter((engineer: any) => engineer && typeof engineer === 'object')
    .map((engineer: any) => ({ name: `${engineer.firstName ?? ''} ${engineer.lastName ?? ''}`.trim(), phone: engineer.phone }))
    .filter((engineer: { name: string }) => engineer.name);
  const teamInstallationCrew = isOnSiteInstallation || deliveryCrewNames.length > 0 ? deliveryCrewNames : null;
  const teamSalesStaff = project.salesStaffId ? currentSalesStaffName : null;
  const scheduleTitle = isOnSiteInstallation ? 'Installation Schedule' : 'Delivery Date';
  const deliveryDateLocked = project.deliveryDateUnlocked === false;
  // Engineer or admin picks the crew once the fabrication team exists, until the project is completed.
  const canAssignDeliveryCrew = Boolean(
    (isAssignedEngineer || isAdmin)
    && project.fabricationLeadId
    && [ProjectStatus.PAYMENT_PENDING, ProjectStatus.FABRICATION].includes(project.status as ProjectStatus),
  );
  const openDeliveryScheduleForm = () => {
    setCrewIds(deliveryCrew.map((member) => member._id));
    setCrewDate(project.deliverySchedule?.date || '');
    setShowCrewForm(true);
  };
  // The "Set Installation Date" button on the fabrication banner jumps here with the form open.
  const openInstallationScheduleFromBanner = () => {
    openDeliveryScheduleForm();
    requestAnimationFrame(() => {
      deliveryScheduleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  const activeProjectServiceLabel = projectServiceItems.find((item) => item.id === activeProjectItemId)?.label || '';
  const projectServiceTitle = projectServiceItems.map((item) => item.label).join(', ') || project.title;
  const headerTitle = activeProjectServiceLabel || projectServiceTitle;
  // Staff see whose project this is; the customer is looking at their own.
  const customerDisplayName = isStaff ? projectCustomerName(project) : '';
  const projectSnapshotLabels = getProjectSnapshotLabels(projectServiceItems.length, activeProjectServiceLabel);
  const approvedProjectCost = getPositiveAmount(project.totalCost);
  const approvedItemQuotationTotal = blueprint?.status === 'approved'
    ? getPositiveAmount(blueprint.quotation?.total)
    : undefined;
  const approvedCostAmount = approvedProjectCost ?? approvedItemQuotationTotal;
  // Work duration from the engineer's quotation; the target finish is set when fabrication starts.
  const quotedWorkingDays = blueprint?.quotation?.workingDays;
  const workDuration = quotedWorkingDays
    ? `${quotedWorkingDays} working day${quotedWorkingDays === 1 ? '' : 's'}`
    : blueprint?.quotation?.estimatedDuration;
  const targetFinishLabel = project.estimatedCompletionDate
    ? format(new Date(project.estimatedCompletionDate), 'MMM d, yyyy')
    : null;
  const approvedCostLabel = approvedProjectCost !== undefined
    ? 'Approved Project Cost'
    : projectServiceItems.length > 1
      ? 'Approved Quotation — Selected Item'
      : 'Approved Quotation';
  const selectedPaymentPlanTotal = getPositiveAmount(paymentPlan?.totalAmount);
  const hasStructuredPricingReference = approvedCostAmount !== undefined || selectedPaymentPlanTotal !== undefined;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(-1)}
            className="mt-0.5 h-10 w-10 shrink-0 rounded-xl border border-[color:var(--color-border)]/60 hover:bg-[color:var(--color-muted)]/85 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:text-slate-100"
            aria-label="Go back"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-[1.8rem] font-semibold tracking-tight text-[var(--color-card-foreground)] truncate sm:text-[2rem]">
                {headerTitle}
              </h1>
              {project.projectNumber && (
                <span className="inline-flex h-7 items-center rounded-xl bg-[color:var(--color-muted)] dark:bg-slate-800 border border-[color:var(--color-border)] dark:border-slate-700 px-2.5 text-[11px] font-semibold tracking-tight text-[var(--text-metal-color)] dark:text-slate-300 shadow-sm">
                  {project.projectNumber}
                </span>
              )}
              <StatusBadge status={projectStatusBadgeStatus} label={projectStatusBadgeLabel} />
              {paymentWorkflowStatus && (
                <StatusBadge status={paymentWorkflowStatus.key} label={paymentWorkflowStatus.label} />
              )}
            </div>
            <p className="mt-1.5 break-words text-sm text-[var(--text-metal-color)] dark:text-slate-300">
              {customerDisplayName && (
                <>
                  Customer:{' '}
                  <span className="font-medium text-[var(--color-card-foreground)] dark:text-slate-100">{customerDisplayName}</span>
                  {' · '}
                </>
              )}
              Created {format(new Date(project.createdAt), 'MMM d, yyyy')}
            </p>
          </div>
        </div>

        {projectServiceItems.length > 1 && (
          <div className={cn(
            'rounded-2xl border border-[color:var(--color-border)]/60 px-4 py-3 shadow-sm xl:w-[520px] xl:max-w-[46%]',
            isDark ? 'bg-slate-950/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_40px_rgba(0,0,0,0.2)]' : 'bg-white',
          )}>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Project Items
            </p>
            <div className="mt-2.5">
              <ProjectItemsStrip
                items={projectServiceItems}
                isDark={isDark}
                activeItemId={activeProjectItemId || ''}
                onSelect={setActiveProjectItem}
                bare
              />
            </div>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div>
        <div
          className="flex h-12 items-center gap-3 overflow-x-auto rounded-2xl border border-[color:var(--color-border)]/60 bg-white px-3 shadow-sm no-scrollbar dark:bg-slate-950/45 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
          role="tablist"
          aria-label="Project detail sections"
        >
          {tabs.map((tab) => (
            <button
              type="button"
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              onKeyDown={(event) => handleTabKeyDown(event, tab.key)}
              role="tab"
              id={`project-tab-${tab.key}`}
              aria-selected={activeTab === tab.key}
              aria-controls={`project-panel-${tab.key}`}
              tabIndex={activeTab === tab.key ? 0 : -1}
              className={cn(
                'relative flex h-full min-w-fit items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors',
                activeTab === tab.key
                  ? 'border-blue-400 text-slate-950 dark:text-slate-50'
                  : 'border-transparent text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-slate-50',
              )}
            >
              <tab.icon className="h-4 w-4" />
              {tab.label}
              {tab.key === 'design_review' && showDesignReviewTabIndicator && (
                <span
                  aria-label="Design review requires attention"
                  className={cn(
                    'absolute right-2 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none',
                    activeTab === tab.key
                      ? 'bg-sky-700 text-white dark:bg-sky-300 dark:text-slate-950'
                      : 'bg-rose-500 text-white dark:bg-rose-400 dark:text-slate-950',
                  )}
                >
                  1
                </span>
              )}
              {tab.key === 'blueprint' && showBlueprintTabBadge && (
                <span
                  aria-label={showCustomerBlueprintApprovalIndicator ? 'Blueprint approval pending' : 'Blueprint requires attention'}
                  className={cn(
                    showCustomerBlueprintApprovalIndicator
                      ? 'absolute right-2 top-2 inline-flex h-2.5 w-2.5 rounded-full bg-rose-500 dark:bg-rose-400'
                      : cn(
                        'absolute right-2 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none',
                        activeTab === tab.key
                          ? 'bg-sky-700 text-white dark:bg-sky-300 dark:text-slate-950'
                          : 'bg-rose-500 text-white dark:bg-rose-400 dark:text-slate-950',
                      ),
                  )}
                >
                  {!showCustomerBlueprintApprovalIndicator ? '1' : null}
                </span>
              )}
              {tab.key === 'costing' && showCostingTabBadge && (
                <span
                  aria-label={showCustomerCostingApprovalIndicator ? 'Costing approval pending' : 'Costing requires attention'}
                  className={cn(
                    showCustomerCostingApprovalIndicator
                      ? 'absolute right-2 top-2 inline-flex h-2.5 w-2.5 rounded-full bg-rose-500 dark:bg-rose-400'
                      : cn(
                        'absolute right-2 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none',
                        activeTab === tab.key
                          ? 'bg-sky-700 text-white dark:bg-sky-300 dark:text-slate-950'
                          : 'bg-rose-500 text-white dark:bg-rose-400 dark:text-slate-950',
                      ),
                  )}
                >
                  {!showCustomerCostingApprovalIndicator ? '1' : null}
                </span>
              )}
              {tab.key === 'payments' && (showPaymentsTabIndicator || designFeeDue) && (
                <span
                  aria-label="Payments require attention"
                  className={cn(
                    'absolute right-2 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none',
                    activeTab === tab.key
                      ? 'bg-sky-700 text-white dark:bg-sky-300 dark:text-slate-950'
                      : 'bg-rose-500 text-white dark:bg-rose-400 dark:text-slate-950',
                  )}
                >
                  {paymentTabPendingCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* ── For Ocular steps: Sign Contract → Schedule Ocular Visit → ocular report (auto For Review) ── */}
      {project.status === 'draft' && (
        <ProjectOcularSteps
          projectId={project._id}
          contractUploaded={project.contractStatus === ContractStatus.UPLOADED}
          ocularAppointmentId={project.ocularAppointmentId}
          ocularStatus={ocularAppointment.data?.status}
          canManage={Boolean(isAssignedSales || isAdmin)}
          isCustomer={Boolean(isCustomer)}
          onSignContract={() => navigate(`/projects/${project._id}/contract`)}
          onViewOcular={() => navigate(`/projects/${project._id}/ocular/${project.ocularAppointmentId}`)}
          consultationDate={consultationAppointment.data?.date}
          salesStaffId={currentSalesStaffId || undefined}
          salesStaffName={project.salesStaffName || currentSalesStaffName || undefined}
          ocularVisit={ocularAppointment.data ? {
            staffName: ocularAppointment.data.salesStaffId && typeof ocularAppointment.data.salesStaffId !== 'string'
              ? `${ocularAppointment.data.salesStaffId.firstName} ${ocularAppointment.data.salesStaffId.lastName}`.trim()
              : ocularAppointment.data.salesStaffName,
            date: ocularAppointment.data.date,
            slotCode: ocularAppointment.data.slotCode,
            travelLabel: ocularAppointment.data.ocularSchedule?.travelLabel,
            distanceKm: ocularAppointment.data.distanceKm,
          } : undefined}
          ocularActions={ocularAppointment.data && user?._id && ocularStaffIdOf(ocularAppointment.data) === user._id
            ? <ProjectOcularVisitActions appointment={ocularAppointment.data} />
            : undefined}
        />
      )}
      {isCustomer && project.status === 'submitted' && (
        <Card className={cn(
          'rounded-none sm:rounded-xl -mx-3 sm:mx-0 border-x-0 sm:border-x',
          isDark ? 'metal-panel-strong border-[color:var(--color-border)]/60' : 'border-blue-200 bg-blue-50/50'
        )}>
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <Info className={cn('mt-0.5 h-5 w-5 shrink-0', isDark ? 'text-slate-300' : 'text-blue-600')} />
            <div>
              <p className={cn('text-sm font-semibold', isDark ? 'text-slate-100' : 'text-blue-900')}>Project Submitted</p>
              <p className={cn('mt-0.5 text-xs', isDark ? 'text-slate-400' : 'text-blue-700')}>Your project has been created from the visit report. An engineer will be assigned to design your blueprint.</p>
            </div>
          </CardContent>
        </Card>
      )}
      {isCustomer && ['approved', 'payment_pending'].includes(project.status) && !paymentPlan && (
        <Card className={cn(
          'rounded-none sm:rounded-xl -mx-3 sm:mx-0 border-x-0 sm:border-x',
          isDark ? 'metal-panel-strong border-[color:var(--color-border)]/60' : 'border-emerald-200 bg-emerald-50/50'
        )}>
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <CreditCard className={cn('mt-0.5 h-5 w-5 shrink-0', isDark ? 'text-emerald-300' : 'text-emerald-600')} />
            <div>
              <p className={cn('text-sm font-semibold', isDark ? 'text-slate-100' : 'text-emerald-900')}>Choose Your Payment Plan</p>
              <p className={cn('mt-0.5 text-xs', isDark ? 'text-slate-400' : 'text-emerald-700')}>Your blueprint is approved. Open the Blueprint tab to choose full payment or installment.</p>
            </div>
          </CardContent>
        </Card>
      )}

      {isCustomer && project.status === 'completed' && (
        <Card className="rounded-none sm:rounded-xl -mx-3 sm:mx-0 border-x-0 sm:border-x border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/40">
          <CardContent className="flex items-start gap-3 py-3 px-4">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">Project Complete</p>
              <p className="text-xs text-emerald-700 dark:text-emerald-200 mt-0.5">Your project has been completed. Thank you for choosing our services!</p>
            </div>
          </CardContent>
        </Card>
      )}

      {isCustomer && project.status === 'completed' && (
        <Card className="rounded-none sm:rounded-xl -mx-3 sm:mx-0 border-x-0 sm:border-x border-[color:var(--color-border)]/60">
          <CardContent className="space-y-3 py-4 px-4">
            <div className="flex items-start gap-2">
              <Info className="h-4 w-4 mt-0.5 text-[var(--text-metal-color)] dark:text-slate-300 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-[var(--color-card-foreground)] dark:text-slate-100">
                  Post-Project Review
                </p>
                <p className="text-xs text-[var(--text-metal-color)] dark:text-slate-300 mt-0.5">
                  This feedback is for internal service improvement and quality tracking only.
                </p>
              </div>
            </div>

            {canPromptProjectReview && !showReviewForm && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setShowReviewForm(true)} className="rounded-lg bg-[linear-gradient(180deg,#c49a62_0%,#a07d4a_100%)] hover:bg-[linear-gradient(180deg,#d4aa72_0%,#b08d5a_100%)] text-white border-0 shadow-[0_2px_8px_rgba(196,154,98,0.3)]">
                  Leave Review
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowSkipReviewDialog(true)}
                  className="rounded-lg"
                >
                  Skip for now
                </Button>
              </div>
            )}

            {canPromptProjectReview && showReviewForm && (
              <div className="space-y-3 rounded-xl border border-[color:var(--color-border)]/60 p-3">
                <div className="space-y-1.5">
                  <Label htmlFor="project-review-rating" className="text-xs font-medium">Rating</Label>
                  <Select value={projectReviewRating} onValueChange={setProjectReviewRating}>
                    <SelectTrigger id="project-review-rating" className="h-9 rounded-lg">
                      <SelectValue placeholder="Select rating" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="5">5 - Excellent</SelectItem>
                      <SelectItem value="4">4 - Very Good</SelectItem>
                      <SelectItem value="3">3 - Good</SelectItem>
                      <SelectItem value="2">2 - Fair</SelectItem>
                      <SelectItem value="1">1 - Poor</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="project-review-comment" className="text-xs font-medium">Comment (optional)</Label>
                  <Textarea
                    id="project-review-comment"
                    value={projectReviewComment}
                    onChange={(event) => setProjectReviewComment(event.target.value)}
                    placeholder="Share what went well and what can be improved"
                    className="min-h-[88px]"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={handleSubmitProjectReview}
                    disabled={submitProjectReview.isPending}
                    className="rounded-lg bg-[linear-gradient(180deg,#c49a62_0%,#a07d4a_100%)] hover:bg-[linear-gradient(180deg,#d4aa72_0%,#b08d5a_100%)] text-white border-0 shadow-[0_2px_8px_rgba(196,154,98,0.3)]"
                  >
                    {submitProjectReview.isPending ? 'Submitting...' : 'Submit Review'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowReviewForm(false)}
                    className="rounded-lg"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {hasProjectReviewSubmitted && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/30 p-3">
                <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
                  Review submitted: {project.customerReview?.rating}/5
                </p>
                {project.customerReview?.comment && (
                  <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-200">
                    {project.customerReview.comment}
                  </p>
                )}
              </div>
            )}

            {hasProjectReviewSkipped && (
              <div className="rounded-xl border border-[color:var(--color-border)]/60 p-3">
                <p className="text-sm font-medium text-[var(--color-card-foreground)] dark:text-slate-100">Review skipped</p>
                {project.customerReview?.skippedReason && (
                  <p className="mt-1 text-xs text-[var(--text-metal-color)] dark:text-slate-300">
                    Note: {project.customerReview.skippedReason}
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Design fee due (customer) ── */}
      {designFeeDue && activeTab !== 'payments' && (
        <Card className="rounded-none sm:rounded-xl -mx-3 sm:mx-0 border-x-0 sm:border-x border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
              <div>
                <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">Design fee due: {formatCurrency(designFeeAmount)}</p>
                <p className="text-xs mt-0.5 text-amber-800 dark:text-amber-200">Pay the non-refundable design fee so the engineer can start your blueprint.</p>
              </div>
            </div>
            <Button size="sm" className="w-full sm:w-auto" onClick={() => setActiveTab('payments')}>
              <CreditCard className="mr-1.5 h-4 w-4" />
              Pay Design Fee
            </Button>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={designFeePromptOpen}
        onOpenChange={setDesignFeePromptOpen}
        title="Design fee payment needed"
        description={`Your project is ready for its blueprint. Pay the ${formatCurrency(designFeeAmount)} non-refundable design fee first so the engineer can start. You can pay with GCash here, or in cash at the RMV cashier.`}
        confirmLabel="Pay Design Fee"
        cancelLabel="Later"
        onConfirm={() => {
          setDesignFeePromptOpen(false);
          setActiveTab('payments');
        }}
      />

      {/* ── Contextual Action Banner (engineer) ── */}
      {isEngineer && (
        <>
          {canEngineerClaimProject && (
            <Card className={cn(
              'rounded-none sm:rounded-xl -mx-3 sm:mx-0 border-x-0 sm:border-x transition-all duration-300',
              isDark ? 'border-sky-900/60 bg-[linear-gradient(135deg,rgba(12,25,45,0.9)_0%,rgba(10,20,35,0.85)_100%)] shadow-md shadow-sky-900/10' : 'border-sky-200 bg-sky-50/80'
            )}>
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl shadow-sm", isDark ? "bg-sky-500/10 text-sky-300" : "bg-sky-100 text-sky-700")}>
                    <UserPlus className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0 mt-0.5">
                    <p className={cn("text-sm font-semibold", isDark ? "text-sky-50" : "text-sky-950")}>New project available</p>
                    <p className={cn("text-xs mt-0.5", isDark ? "text-sky-200/80" : "text-sky-700")}>No engineer is assigned yet. Pick it up to start the blueprint and costing.</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  className={cn(
                    "w-full sm:w-auto text-white shadow-sm transition-all border-0",
                    isDark ? "bg-[linear-gradient(180deg,#0ea5e9_0%,#0284c7_100%)] hover:bg-[linear-gradient(180deg,#38bdf8_0%,#0ea5e9_100%)]" : "bg-[linear-gradient(180deg,#0284c7_0%,#0369a1_100%)] hover:bg-[linear-gradient(180deg,#0369a1_0%,#075985_100%)]"
                  )}
                  onClick={handleClaimProject}
                  disabled={assignEngineers.isPending}
                >
                  {assignEngineers.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <UserPlus className="mr-1.5 h-4 w-4" />}
                  Work on this Project
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* ════════════════  DETAILS TAB  ════════════════ */}
      {activeTab === 'details' && (
        <div
          className="grid gap-5 lg:grid-cols-2"
          role="tabpanel"
          id="project-panel-details"
          aria-labelledby="project-tab-details"
        >
          {/* Who is assigned (names only). Customers see their sales staff; staff see the whole team. */}
          <ProjectTeamSummary
            className="lg:col-span-2"
            fields={isStaff
              ? ['salesStaff', 'engineers', 'fabricationLead', 'fabricationAssistants', 'installationCrew']
              : ['salesStaff']}
            salesStaff={teamSalesStaff}
            engineers={teamEngineers}
            fabricationLead={fabricationLeadName || null}
            fabricationAssistants={fabricationAssistantNames}
            installationCrew={teamInstallationCrew}
            showPhones={isStaff}
          />

          {/* ── Visit Report (Site Survey Data) — Staff only, shown first ── */}
          {isStaff && visitReport && (
            <DetailSectionCard
              title={visitReport.visitType === 'ocular' ? 'Ocular Visit Details' : 'Site Visit Report'}
              icon={Camera}
              className={cn('lg:col-span-2', visitReport.visitType === 'ocular' && 'border-2 border-emerald-300 dark:border-emerald-500/50')}
              action={visitReport.visitType === 'ocular' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
                  <MapPin className="h-3.5 w-3.5" />
                  From the ocular visit{ocularVisitDateLabel ? ` on ${ocularVisitDateLabel}` : ''}
                </span>
              ) : undefined}
            >
              <div className="space-y-5">
                {(visitReport.initialDesignNotes || visitReport.discussionNotes) && (
                  <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                    {visitReport.initialDesignNotes && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">{visitReport.visitType === 'ocular' ? 'Ocular Notes' : 'Sales Notes'}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900 dark:text-slate-100">{visitReport.initialDesignNotes}</p>
                      </div>
                    )}
                    {visitReport.discussionNotes && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Discussion Notes</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900 dark:text-slate-100">{visitReport.discussionNotes}</p>
                      </div>
                    )}
                  </div>
                )}
                {visitReport.visitType === 'ocular' && !hasVisitMeasurements && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-4 py-3">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" />
                      <div>
                        <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">Measurements Missing</p>
                        <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">
                          This ocular report was submitted without measured line items or legacy dimensions. Engineering can only see the notes and attachments currently saved on the report.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {visitReport.status === 'returned' && visitReport.returnReason && (
                  <div className="rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/40 px-4 py-3">
                    <div className="flex items-start gap-3">
                      <RotateCcw className="mt-0.5 h-5 w-5 shrink-0 text-orange-600 dark:text-orange-300" />
                      <div>
                        <p className="text-sm font-semibold text-orange-900 dark:text-orange-100">Report Under Repair</p>
                        <p className="mt-1 text-sm text-orange-800 dark:text-orange-200">{visitReport.returnReason}</p>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <DetailField label="Report Status">
                    <StatusBadge {...visitReportStatusBadge(visitReport)} />
                  </DetailField>
                  {visitReport.actualVisitDateTime && (
                    <DetailField label="Actual Visit Date" value={format(new Date(visitReport.actualVisitDateTime), 'MMM d, yyyy h:mm a')} />
                  )}
                  {(visitReport.measurementUnit || visitReport.measurements?.unit) && (
                    <DetailField label="Measurement Unit" value={visitReport.measurementUnit || visitReport.measurements?.unit} />
                  )}
                </div>

                {/* Media Gallery */}
                <CollapsibleSection title="Photos" icon={Camera} count={visitReport.photoKeys?.length || 0} defaultOpen>
                  {visitReport.photoKeys?.map((key) => (
                    <MediaThumbnail key={key} fileKey={key} type="image" onPreview={setLightboxKey} />
                  ))}
                </CollapsibleSection>

                <CollapsibleSection title="Videos" icon={Video} count={visitReport.videoKeys?.length || 0} defaultOpen>
                  {visitReport.videoKeys?.map((key) => (
                    <MediaThumbnail key={key} fileKey={key} type="video" />
                  ))}
                </CollapsibleSection>

                <CollapsibleSection title="Sketches" icon={PenTool} count={visitReport.sketchKeys?.length || 0}>
                  {visitReport.sketchKeys?.map((key) => (
                    <MediaThumbnail key={key} fileKey={key} type="image" onPreview={setLightboxKey} />
                  ))}
                </CollapsibleSection>

                <CollapsibleSection title="Reference Images" icon={Image} count={visitReport.referenceImageKeys?.length || 0}>
                  {visitReport.referenceImageKeys?.map((key) => (
                    <MediaThumbnail key={key} fileKey={key} type="image" onPreview={setLightboxKey} />
                  ))}
                </CollapsibleSection>

                {visitReportHasSpecifications && visitReport.specifications && (
                  <div>
                    <p className={`mb-2 text-xs font-medium uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
                      Category Specifications
                    </p>
                    <div className="space-y-2">
                      {getServiceSpecificationSchema(visitReport.serviceType).sections.map((section) => {
                        const sectionValues = visitReport.specifications?.[section.key] || {};
                        const visibleFields = section.fields.filter((field) => sectionValues[field.key] !== undefined && sectionValues[field.key] !== '');
                        if (!visibleFields.length) return null;
                        return (
                          <div key={section.key} className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3`}>
                            <p className={`mb-2 text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>{section.label}</p>
                            <div className="grid gap-1 sm:grid-cols-2">
                              {visibleFields.map((field) => (
                                <p key={field.key} className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>
                                  <span className="font-medium">{field.label}:</span> {String(sectionValues[field.key])}{field.unit ? ` ${field.unit}` : ''}
                                </p>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Line Items */}
                {!visitReportHasSpecifications && visitReport.lineItems && visitReport.lineItems.length > 0 && (
                  <div>
                    <p className={`mb-2 text-xs font-medium uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
                      Line Items ({visitReport.measurementUnit || visitReport.measurements?.unit || 'cm'})
                    </p>
                    <div className="-mx-4 overflow-x-auto border-y border-[color:var(--color-border)]/45 sm:mx-0 sm:rounded-xl sm:border sm:border-[color:var(--color-border)]/45">
                      <table className="min-w-full text-sm">
                        <thead className={isDark ? 'bg-slate-900/70' : 'bg-[color:var(--color-muted)]/75'}>
                          <tr>
                            <th className={`px-3 py-2 text-left text-xs font-medium ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Item</th>
                            <th className={`px-3 py-2 text-center text-xs font-medium ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Qty</th>
                            <th className={`px-3 py-2 text-center text-xs font-medium ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>L</th>
                            <th className={`px-3 py-2 text-center text-xs font-medium ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>W</th>
                            <th className={`px-3 py-2 text-center text-xs font-medium ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>H</th>
                            <th className={`px-3 py-2 text-center text-xs font-medium ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Area</th>
                            <th className={`px-3 py-2 text-left text-xs font-medium ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Notes</th>
                          </tr>
                        </thead>
                        <tbody className={cn(
                          'divide-y divide-[color:var(--color-border)]/35',
                          isDark ? 'bg-slate-950/55' : 'bg-white/70'
                        )}>
                          {visitReport.lineItems.map((item, idx) => (
                            <tr key={idx} className={isDark ? 'hover:bg-slate-900/45' : 'hover:bg-[color:var(--color-muted)]/65'}>
                              <td className={`px-3 py-2 font-medium ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{item.label}</td>
                              <td className={`px-3 py-2 text-center ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>{item.quantity}</td>
                              <td className={`px-3 py-2 text-center ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>{item.length ?? '—'}</td>
                              <td className={`px-3 py-2 text-center ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>{item.width ?? '—'}</td>
                              <td className={`px-3 py-2 text-center ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>{item.height ?? '—'}</td>
                              <td className={`px-3 py-2 text-center ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>{item.area ?? '—'}</td>
                              <td className={`px-3 py-2 text-xs ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>{item.notes || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Site Conditions — ocular visits only */}
                {!visitReportHasSpecifications && visitReport.visitType === 'ocular' && visitReport.siteConditions && (
                  <div>
                    <p className={`mb-2 text-xs font-medium uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Site Conditions</p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {visitReport.siteConditions.environment && (
                        <div className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3`}>
                          <p className={`text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Environment</p>
                          <p className={`text-sm capitalize ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{visitReport.siteConditions.environment}</p>
                        </div>
                      )}
                      {visitReport.siteConditions.floorType && (
                        <div className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3`}>
                          <p className={`text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Floor Type</p>
                          <p className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{visitReport.siteConditions.floorType}</p>
                        </div>
                      )}
                      {visitReport.siteConditions.wallMaterial && (
                        <div className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3`}>
                          <p className={`text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Wall Material</p>
                          <p className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{visitReport.siteConditions.wallMaterial}</p>
                        </div>
                      )}
                      {visitReport.siteConditions.hasElectrical !== undefined && (
                        <div className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3`}>
                          <p className={`text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Electrical Access</p>
                          <p className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{visitReport.siteConditions.hasElectrical ? 'Yes' : 'No'}</p>
                        </div>
                      )}
                      {visitReport.siteConditions.hasPlumbing !== undefined && (
                        <div className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3`}>
                          <p className={`text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Plumbing Access</p>
                          <p className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{visitReport.siteConditions.hasPlumbing ? 'Yes' : 'No'}</p>
                        </div>
                      )}
                      {visitReport.siteConditions.accessNotes && (
                        <div className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3 sm:col-span-2 lg:col-span-3`}>
                          <p className={`text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Access Notes</p>
                          <p className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{visitReport.siteConditions.accessNotes}</p>
                        </div>
                      )}
                      {visitReport.siteConditions.obstaclesOrConstraints && (
                        <div className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3 sm:col-span-2 lg:col-span-3`}>
                          <p className={`text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>Obstacles / Constraints</p>
                          <p className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>{visitReport.siteConditions.obstaclesOrConstraints}</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Customer Requirements & other text fields */}
                <div className="grid gap-3 sm:grid-cols-2">
                  {visitReport.customerRequirements && (
                    <DetailField label="Customer Requirements" value={visitReport.customerRequirements} />
                  )}
                  {visitReport.materials && (
                    <DetailField label="Materials" value={visitReport.materials} />
                  )}
                  {visitReport.finishes && (
                    <DetailField label="Finishes" value={visitReport.finishes} />
                  )}
                  {visitReport.preferredDesign && (
                    <DetailField label="Preferred Design" value={visitReport.preferredDesign} />
                  )}
                  {visitReport.notes && (
                    <DetailField label="Notes" value={visitReport.notes} className="sm:col-span-2" />
                  )}
                </div>
              </div>
            </DetailSectionCard>
          )}
          {/* Project Info */}
          <DetailSectionCard
            title={projectSnapshotLabels.title}
            icon={FileText}
            className="lg:col-span-2"
            action={<StatusBadge status={projectStatusBadgeStatus} label={projectStatusBadgeLabel} />}
          >
            <div className="grid gap-3">
              {projectSnapshotLabels.showSelectedItem && (
                <DetailField label="Selected Item" value={activeProjectServiceLabel} />
              )}
              {project.description && (
                <DetailField label={projectSnapshotLabels.description} value={project.description} />
              )}
              {project.serviceType && (
                <DetailField label={projectSnapshotLabels.items}>
                  <p>{projectServiceTitle}</p>
                </DetailField>
              )}
              <DetailField label="Delivery Type">
                {isAdmin && ['draft', 'submitted'].includes(project.status) ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Select value={deliveryTypeDraft} onValueChange={(value) => setDeliveryTypeDraft(value as DeliveryType)}>
                      <SelectTrigger className="max-w-sm bg-white dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100">
                        {Object.entries(DELIVERY_TYPE_LABELS).map(([value, label]) => (
                          <SelectItem key={value} value={value}>{label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleDeliveryTypeChange}
                      disabled={updateProject.isPending || deliveryTypeDraft === project.deliveryType}
                    >
                      {updateProject.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                      Save
                    </Button>
                  </div>
                ) : (
                  <p>{DELIVERY_TYPE_LABELS[(project.deliveryType as DeliveryType | undefined) || DeliveryType.SHOP_FABRICATED]}</p>
                )}
              </DetailField>
              {(workDuration || targetFinishLabel) && (
                <DetailField label="Work Duration">
                  {workDuration && <p>{workDuration}</p>}
                  {targetFinishLabel && (
                    <p className="mt-0.5 text-xs text-[var(--text-metal-muted-color)]">
                      Target finish: {targetFinishLabel} (Mon–Sat working days)
                    </p>
                  )}
                </DetailField>
              )}
              {customerDisplayName && (
                <DetailField label="Customer" value={customerDisplayName} />
              )}
              {projectSiteAddress && (
                <DetailField label="Site Address" value={projectSiteAddress} />
              )}
              {activeMaterials && <DetailField label="Materials" value={activeMaterials} />}
              {activeFinishes && <DetailField label="Finish / Color" value={activeFinishes} />}
              {activePreferredDesign && <DetailField label="Preferred Design" value={activePreferredDesign} />}
              {activeCustomerRequirements && <DetailField label="Customer Requirements" value={activeCustomerRequirements} />}
              {activeProjectNotes && <DetailField label="Project Notes" value={activeProjectNotes} />}
              {!hasMultipleProjectItems && project.quantity != null && <DetailField label="Quantity" value={String(project.quantity)} />}
              {activeMeasurements && (['length', 'width', 'height', 'area', 'thickness'] as const).map((dimension) => activeMeasurements?.[dimension] != null && (
                <DetailField key={dimension} label={dimension.charAt(0).toUpperCase() + dimension.slice(1)} value={`${activeMeasurements[dimension]} ${activeMeasurements.unit || activeMeasurementUnit}${dimension === 'area' ? '²' : ''}`} />
              ))}
              {project.projectNumber && (
                <DetailField label="Project Number" value={project.projectNumber} />
              )}
              {project.appointmentNumber && (
                <DetailField label="Consultation Appointment ID" value={project.appointmentNumber} />
              )}
              {project.ocularAppointmentNumber && (
                <DetailField label="Ocular Appointment ID" value={project.ocularAppointmentNumber} />
              )}
              {!shouldHideAmount && approvedCostAmount !== undefined && (
                <DetailField label={approvedCostLabel}>
                  <p>{formatCurrency(approvedCostAmount)}</p>
                  <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    Base amount from the approved project quotation.
                  </p>
                </DetailField>
              )}
              {!shouldHideAmount && selectedPaymentPlanTotal !== undefined && (
                <DetailField label={projectServiceItems.length > 1 ? (paymentPlan?.projectItemId ? 'Selected Payment Plan — Selected Item' : 'Payment Plan Total — All Items') : 'Selected Payment Plan Total'}>
                  <p>{formatCurrency(selectedPaymentPlanTotal)}</p>
                  <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    This payable total may differ from the base quotation when an installment plan applies.
                  </p>
                </DetailField>
              )}
            </div>
          </DetailSectionCard>

          {activeLineItems.length > 0 && (
            <DetailSectionCard title="Component Measurements" icon={FileText} className="lg:col-span-2">
              <LineItemsEditor items={activeLineItems} unit={activeMeasurementUnit} onItemsChange={() => {}} onUnitChange={() => {}} disabled />
            </DetailSectionCard>
          )}

          {Boolean(activePhotoKeys.length || activeVideoKeys.length || activeSketchKeys.length || activeReferenceImageKeys.length) && (
            <DetailSectionCard title="Project Attachments" icon={Camera} className="lg:col-span-2">
              <PhotoUploadGrid photoKeys={activePhotoKeys} videoKeys={activeVideoKeys} sketchKeys={activeSketchKeys} referenceImageKeys={activeReferenceImageKeys} onPhotoKeysChange={() => {}} onVideoKeysChange={() => {}} onSketchKeysChange={() => {}} onReferenceImageKeysChange={() => {}} disabled />
            </DetailSectionCard>
          )}

          {activeSelectedDesignTemplateName && (
            <DetailSectionCard title="Selected Design" icon={Image} className="lg:col-span-2">
              <div className="overflow-hidden rounded-2xl border border-sky-200/70 bg-slate-50/80 dark:border-sky-500/25 dark:bg-white/[0.035]">
                <div className="grid sm:grid-cols-[minmax(240px,320px)_1fr]">
                  <img
                    src={activeSelectedDesignTemplateImageUrl || getDesignTemplatePlaceholderImage(activeSelectedDesignTemplateServiceType, activeSelectedDesignTemplateName)}
                    alt={activeSelectedDesignTemplateName}
                    className="h-52 w-full bg-slate-100 object-cover dark:bg-slate-900 sm:h-full sm:min-h-52"
                  />
                  <div className="flex flex-col justify-center p-4 sm:p-5">
                    <span className="w-fit rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
                      Selected design reference
                    </span>
                    <p className="mt-3 text-xl font-semibold text-slate-950 dark:text-slate-100">
                      {activeSelectedDesignTemplateName}
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      Service: <span className="font-semibold text-slate-800 dark:text-slate-100">{activeProjectServiceLabel || formatServiceTypeLabel(activeSelectedDesignTemplateServiceType)}</span>
                    </p>
                    <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
                      This design stays attached to the selected project item as its booking and visit-report reference.
                    </p>
                  </div>
                </div>
              </div>
            </DetailSectionCard>
          )}

          {activeProjectItemHasSpecifications && activeProjectItemRecord?.specifications && (
            <DetailSectionCard
              title={`${activeProjectServiceLabel || 'Item'} Specifications`}
              icon={Layers}
              className="lg:col-span-2"
            >
              <div className="space-y-3">
                {getServiceSpecificationSchema(activeProjectItemRecord.serviceType).sections.map((section) => {
                  const sectionValues = activeProjectItemRecord.specifications?.[section.key] || {};
                  const visibleFields = section.fields.filter((field) => {
                    const value = sectionValues[field.key];
                    if (typeof value === 'string') return value.trim().length > 0;
                    if (typeof value === 'number') return Number.isFinite(value);
                    return value === true;
                  });
                  if (!visibleFields.length) return null;
                  return (
                    <div key={section.key} className={`${isDark ? 'metal-panel' : 'bg-[color:var(--color-muted)]/55'} rounded-xl border border-[color:var(--color-border)]/45 p-3`}>
                      <p className={`mb-2 text-[10px] font-medium uppercase ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>{section.label}</p>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {visibleFields.map((field) => (
                          <p key={field.key} className={`text-sm ${isDark ? 'text-slate-200' : 'text-[var(--color-card-foreground)]'}`}>
                            <span className="font-medium">{field.label}:</span> {String(sectionValues[field.key])}{field.unit ? ` ${field.unit}` : ''}
                          </p>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </DetailSectionCard>
          )}

          {isStaff && !hasDesignReference && project.status !== 'draft' && (
            <Card className="rounded-none sm:rounded-xl border-x-0 sm:border-x border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/40 lg:col-span-2">
              <CardHeader className="px-4 sm:px-6">
                <CardTitle className="flex items-center gap-2 text-base sm:text-lg text-amber-900 dark:text-amber-100">
                  <AlertTriangle className="h-5 w-5" />
                  Initial Design Missing
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 px-4 sm:px-6">
                <p className="text-sm text-amber-900 dark:text-amber-100">
                  No initial design package was submitted by sales staff for this project.
                </p>
                <p className="text-sm text-amber-800 dark:text-amber-200">
                  No design reference is attached yet. The engineer will work from the project details and visit report.
                </p>
                {canBackfillInitialDesign && (
                  <div className="space-y-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-white/80 dark:bg-slate-900/90 p-4">
                    <div>
                      <p className="text-sm font-medium text-amber-950 dark:text-amber-100">Admin Historical Backfill</p>
                      <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">
                        Add synthetic demo-only initial design data for reference without pretending the original workflow happened on time.
                      </p>
                    </div>
                    <FileUpload
                      folder="projects/initial-design"
                      accept="image/*,.pdf"
                      maxSizeMB={5}
                      maxFiles={10}
                      label="Upload synthetic demo initial design files"
                      existingKeys={initialDesignKeys}
                      onUploadComplete={setInitialDesignKeys}
                      onUploadingChange={setInitialDesignUploading}
                    />
                    <Textarea
                      value={initialDesignNotes}
                      onChange={(e) => setInitialDesignNotes(e.target.value)}
                      placeholder="Describe the synthetic reference package, intended visual direction, or demo assumptions."
                      className="min-h-[96px] rounded-xl border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <Textarea
                      value={initialDesignBackfillReason}
                      onChange={(e) => setInitialDesignBackfillReason(e.target.value)}
                      placeholder="Explain why this historical backfill is being added now."
                      className="min-h-[96px] rounded-xl border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <Button
                      className="w-full bg-amber-900 text-white hover:bg-amber-950 dark:bg-none dark:bg-amber-100 dark:text-amber-950 dark:hover:bg-amber-50 sm:w-auto"
                      onClick={handleBackfillInitialDesign}
                      disabled={backfillInitialDesign.isPending || initialDesignUploading}
                    >
                      {backfillInitialDesign.isPending || initialDesignUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
                      Save Demo Backfill
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {isStaff && hasInitialDesign && hasBackfilledInitialDesign && (
            <Card className="rounded-none sm:rounded-xl border-x-0 sm:border-x border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 lg:col-span-2">
              <CardHeader className="px-4 sm:px-6">
                <CardTitle className="flex items-center gap-2 text-base sm:text-lg text-amber-900 dark:text-amber-100">
                  <AlertTriangle className="h-5 w-5" />
                  Historical Initial Design Backfill
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 px-4 sm:px-6">
                <p className="text-sm text-amber-900 dark:text-amber-100">
                  This project originally skipped the initial design submission and engineer review step.
                </p>
                <p className="text-sm text-amber-800 dark:text-amber-200">
                  An admin later attached synthetic demo reference data on {initialDesignBackfill?.backfilledAt ? format(new Date(initialDesignBackfill.backfilledAt), 'MMM d, yyyy h:mm a') : 'a later date'} so the historical record is easier to demo and inspect.
                </p>
                {initialDesignBackfill?.reason && (
                  <p className="text-sm text-amber-800 dark:text-amber-200">
                    Reason: {initialDesignBackfill.reason}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

        </div>
      )}

      {/* ════════════════  DESIGN REVIEW TAB  ════════════════ */}
      {activeTab === 'design_review' && (
        <div
          className="grid gap-5 lg:grid-cols-2"
          role="tabpanel"
          id="project-panel-design_review"
          aria-labelledby="project-tab-design_review"
        >
          {isStaff && hasInitialDesign ? (
            <DetailSectionCard
              title="Initial Design Review"
              icon={PenTool}
              className="lg:col-span-2 dark:border-sky-400/15 dark:bg-slate-950/55"
              action={(
                <span className={cn(
                  'inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold capitalize',
                  activeDesignReviewStatus === 'approved' && 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
                  activeDesignReviewStatus === 'declined' && 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200',
                  activeDesignReviewStatus === 'pending' && 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
                  activeDesignReviewStatus === 'not_required' && 'border-gray-200 bg-gray-50 text-gray-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
                )}>
                  <span className="h-2 w-2 rounded-full bg-current opacity-70" />
                  {activeDesignReviewStatus.replace('_', ' ')}
                </span>
              )}
            >
              <div className="space-y-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <p className="max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {hasBackfilledInitialDesign
                      ? 'This package was added later as synthetic demo reference data. It documents a backfill for this historical record and does not mean the original review step happened on time.'
                      : 'Review the submitted initial design and provide your decision.'}
                  </p>
                  {!canManageInitialDesign && (
                    <span className="inline-flex items-center gap-2 rounded-full border border-blue-500/25 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:border-blue-400/20 dark:bg-blue-400/10 dark:text-blue-200">
                      <Info className="h-3.5 w-3.5" />
                      Review Guidelines
                    </span>
                  )}
                </div>

                {!canManageInitialDesign && activeSelectedDesignTemplateName && (
                  <div className="overflow-hidden rounded-2xl border border-[color:var(--color-border)]/55 bg-slate-50/80 dark:bg-white/[0.035]">
                    <img
                      src={activeSelectedDesignTemplateImageUrl || getDesignTemplatePlaceholderImage(activeSelectedDesignTemplateServiceType, activeSelectedDesignTemplateName)}
                      alt={activeSelectedDesignTemplateName}
                      className="h-44 w-full object-cover"
                    />
                    <div className="px-4 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Design Template Reference</p>
                      <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">{activeSelectedDesignTemplateName}</p>
                    </div>
                  </div>
                )}

                {!canManageInitialDesign && activeInitialDesignKeys.length > 0 && (
                  <div className="rounded-[26px] border border-[color:var(--color-border)]/55 bg-slate-50/80 p-4 dark:bg-white/[0.035] sm:p-5">
                    <div className="mb-5 flex items-start gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-600/16 text-sm font-bold text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                        1
                      </span>
                      <div>
                        <p className="text-lg font-semibold text-slate-950 dark:text-slate-100">Initial Design Files</p>
                        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Open reference files submitted by sales.</p>
                      </div>
                    </div>

                    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_380px]">
                      <button
                        type="button"
                        onClick={() => {
                          if (!primaryInitialDesignKey) return;
                          if (isImageFileKey(primaryInitialDesignKey)) {
                            setLightboxKey(primaryInitialDesignKey);
                            return;
                          }
                          openAuthenticatedFile(primaryInitialDesignKey);
                        }}
                        className={cn(
                          'group rounded-[24px] border border-[color:var(--color-border)]/55 bg-white/90 p-4 text-left shadow-sm transition hover:border-blue-400/35 dark:border-slate-700 dark:bg-slate-950/55',
                          primaryInitialDesignKey && isImageFileKey(primaryInitialDesignKey) ? 'cursor-zoom-in' : 'cursor-pointer',
                        )}
                        title={primaryInitialDesignKey && isImageFileKey(primaryInitialDesignKey) ? 'Click to preview image' : 'Open file'}
                      >
                        {primaryInitialDesignKey && isImageFileKey(primaryInitialDesignKey) ? (
                          <div className="space-y-4">
                            <div className="relative overflow-hidden rounded-[22px] border border-[color:var(--color-border)]/45 bg-slate-950/95 p-4 dark:border-slate-700">
                              <div className="relative aspect-[16/9] overflow-hidden rounded-[18px] bg-slate-950">
                                <AuthImage
                                  fileKey={primaryInitialDesignKey}
                                  alt={initialDesignPreviewFileName}
                                  className="absolute inset-0 h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                                  fallback={(
                                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 px-4 py-5 text-center dark:bg-slate-900">
                                      <Image className="h-8 w-8 text-slate-400" />
                                      <span className="line-clamp-2 break-words text-xs font-medium text-slate-600 dark:text-slate-300">
                                        {initialDesignPreviewFileName}
                                      </span>
                                    </div>
                                  )}
                                />
                              </div>
                            </div>

                            <div className="flex items-end justify-between gap-4">
                              <div className="min-w-0">
                                <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
                                  <Image className="h-3.5 w-3.5" />
                                  Image Preview
                                </p>
                                <p className="mt-4 truncate text-base font-medium text-slate-950 dark:text-slate-100" title={initialDesignPreviewFileName}>
                                  {initialDesignPreviewFileName}
                                </p>
                              </div>
                              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-slate-950 shadow-[0_12px_28px_rgba(15,23,42,0.16)] dark:bg-slate-100">
                                <Maximize2 className="h-5 w-5" />
                              </span>
                            </div>
                          </div>
                        ) : primaryInitialDesignKey ? (
                          <div className="flex min-h-[240px] flex-col justify-between gap-6 rounded-[22px] border border-[color:var(--color-border)]/45 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950/65">
                            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                              <FileText className="h-7 w-7" />
                            </div>
                            <div>
                              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
                                File Preview
                              </p>
                              <p className="mt-3 break-words text-base font-semibold text-slate-950 dark:text-slate-100">
                                {initialDesignPreviewFileName}
                              </p>
                              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                                {initialDesignPreviewTypeLabel} • {initialDesignFileSizeText}
                              </p>
                            </div>
                          </div>
                        ) : null}
                      </button>

                      <div className="rounded-[24px] border border-[color:var(--color-border)]/55 bg-white/70 p-5 dark:border-slate-700 dark:bg-slate-950/40">
                        <div className="space-y-5">
                          <div className="flex gap-3">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-100">
                              <User className="h-5 w-5" />
                            </span>
                            <div>
                              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">Uploaded By</p>
                              <p className="mt-2 text-lg font-medium text-slate-950 dark:text-slate-100">{initialDesignUploaderName}</p>
                            </div>
                          </div>

                          <div className="border-t border-[color:var(--color-border)]/55 pt-5 dark:border-slate-700">
                            <div className="flex gap-3">
                              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-100">
                                <CalendarDays className="h-5 w-5" />
                              </span>
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">Uploaded On</p>
                                <p className="mt-2 text-lg font-medium text-slate-950 dark:text-slate-100">
                                  {initialDesignSubmittedAt ? format(new Date(initialDesignSubmittedAt), 'MMM d, yyyy h:mm a') : 'Not recorded'}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[color:var(--color-border)]/55 pt-5 dark:border-slate-700">
                            <div className="flex gap-3">
                              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-100">
                                <FileText className="h-5 w-5" />
                              </span>
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">File Type</p>
                                <p className="mt-2 text-lg font-medium text-slate-950 dark:text-slate-100">{initialDesignPreviewTypeLabel}</p>
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[color:var(--color-border)]/55 pt-5 dark:border-slate-700">
                            <div className="flex gap-3">
                              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-100">
                                <Download className="h-5 w-5" />
                              </span>
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">File Size</p>
                                <p className="mt-2 text-lg font-medium text-slate-950 dark:text-slate-100">{initialDesignFileSizeText}</p>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {activeInitialDesignKeys.length > 1 && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {activeInitialDesignKeys.slice(1).map((key) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              if (isImageFileKey(key)) {
                                setLightboxKey(key);
                                return;
                              }
                              openAuthenticatedFile(key);
                            }}
                            className="rounded-full border border-[color:var(--color-border)]/60 bg-white/85 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-blue-400/35 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-950/50 dark:text-slate-300 dark:hover:text-slate-100"
                          >
                            {getFileName(key)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {!canManageInitialDesign && activeInitialDesignNotes && (
                  <div className="rounded-[26px] border border-[color:var(--color-border)]/55 bg-slate-50/80 p-4 dark:bg-white/[0.035] sm:p-5">
                    <div className="mb-5 flex items-start gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-600/16 text-sm font-bold text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                        2
                      </span>
                      <div>
                        <p className="text-lg font-semibold text-slate-950 dark:text-slate-100">
                          {hasBackfilledInitialDesign ? 'Backfill Notes' : 'Sales Notes'}
                        </p>
                        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Notes and requirements provided by sales.</p>
                      </div>
                    </div>

                    <div className="rounded-[22px] border border-blue-500/10 bg-[linear-gradient(180deg,rgba(37,99,235,0.08)_0%,rgba(15,23,42,0.02)_100%)] px-5 py-6 dark:border-blue-400/10 dark:bg-[linear-gradient(180deg,rgba(59,130,246,0.10)_0%,rgba(15,23,42,0.16)_100%)]">
                      <p className="whitespace-pre-wrap text-base leading-9 text-slate-900 dark:text-slate-100">
                        {activeInitialDesignNotes}
                      </p>
                    </div>
                  </div>
                )}

                {canReviewInitialDesign && (
                  <div className="rounded-[26px] border border-[color:var(--color-border)]/55 bg-slate-50/80 p-4 dark:bg-white/[0.035] sm:p-5">
                    <div className="mb-5 flex items-start gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-600/16 text-sm font-bold text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                        3
                      </span>
                      <div>
                        <p className="text-lg font-semibold text-slate-950 dark:text-slate-100">Engineer Decision</p>
                        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Approve if the reference is sufficient to proceed, or decline with notes for sales.</p>
                      </div>
                    </div>

                    <div className="rounded-[22px] border border-[color:var(--color-border)]/55 bg-white/70 p-4 dark:border-slate-700 dark:bg-slate-950/45">
                      <Label className="mb-3 block text-sm font-medium text-slate-700 dark:text-slate-200">
                        Add internal review notes (required when declining)
                      </Label>
                      <div className="relative">
                        <Textarea
                          value={designReviewNotes}
                          onChange={(e) => setDesignReviewNotes(e.target.value)}
                          placeholder="Add internal review notes..."
                          maxLength={1000}
                          className="min-h-[132px] resize-none rounded-2xl border border-[color:var(--color-border)]/55 bg-slate-50/80 pb-10 text-sm leading-relaxed dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100 dark:placeholder:text-slate-500"
                        />
                        <span className="pointer-events-none absolute bottom-3 right-4 text-xs text-slate-500 dark:text-slate-400">
                          {designReviewNotes.length}/1000
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 rounded-[22px] border border-[color:var(--color-border)]/55 bg-white/40 px-4 py-5 dark:border-slate-700 dark:bg-slate-950/35">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <p className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                          <Info className="h-4 w-4" />
                          Your decision will be shared with the sales team and recorded in the project activity.
                        </p>
                        <div className="flex flex-col gap-3 sm:flex-row">
                          <Button
                            variant="destructive"
                            className="w-full rounded-xl border-0 bg-[linear-gradient(180deg,#d97261_0%,#cb5a50_100%)] px-6 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_12px_24px_rgba(153,46,42,0.20)] hover:bg-[linear-gradient(180deg,#e17c6b_0%,#d46258_100%)] sm:w-auto"
                            onClick={() => requestReviewInitialDesign('declined')}
                            disabled={reviewInitialDesign.isPending}
                          >
                            <X className="mr-2 h-4 w-4" />
                            Decline Initial Design
                          </Button>
                          <Button
                            className="w-full rounded-xl border-0 bg-[linear-gradient(180deg,#33b87c_0%,#239762_100%)] px-6 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_12px_24px_rgba(21,98,70,0.24)] hover:bg-[linear-gradient(180deg,#39c988_0%,#28a76d_100%)] dark:text-white sm:w-auto"
                            onClick={() => requestReviewInitialDesign('approved')}
                            disabled={reviewInitialDesign.isPending}
                          >
                            {reviewInitialDesign.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                            Approve Initial Design
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeDesignReviewNotes && (
                  <DetailField label="Latest Review Notes" value={activeDesignReviewNotes} />
                )}

                {canManageInitialDesign && (
                  <div className="space-y-5 rounded-2xl border border-[color:var(--color-border)]/55 bg-slate-50/80 p-4 dark:bg-white/[0.035] sm:p-5">
                    <div className="flex items-start gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                        <Upload className="h-6 w-6" />
                      </span>
                      <div>
                        <p className="text-base font-semibold text-slate-950 dark:text-slate-100">1. Sales Resubmission</p>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                          {activeDesignReviewStatus === 'declined'
                            ? 'Engineering requested changes. Upload the revised package for another review.'
                            : 'Upload your refined initial design package for the engineer to create the first blueprint.'}
                        </p>
                      </div>
                    </div>
                    <FileUpload
                      folder="projects/initial-design"
                      accept="image/*,.pdf"
                      maxSizeMB={5}
                      maxFiles={10}
                      label="Upload revised initial design files"
                      existingKeys={initialDesignKeys}
                      onUploadComplete={setInitialDesignKeys}
                      onUploadingChange={setInitialDesignUploading}
                      presentation="review"
                    />

                    <div className="border-t border-[color:var(--color-border)]/55 pt-5">
                      <div className="mb-3 flex items-start gap-3">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300">
                          <MessageSquare className="h-6 w-6" />
                        </span>
                        <div>
                          <p className="text-base font-semibold text-slate-950 dark:text-slate-100">2. Sales Notes</p>
                          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Provide clear notes to help engineering understand the requirements.</p>
                        </div>
                      </div>
                      <div className="relative">
                        <Textarea
                          value={initialDesignNotes}
                          onChange={(e) => setInitialDesignNotes(e.target.value)}
                          placeholder="Add sales notes, clarified customer preferences, or engineer-requested adjustments."
                          maxLength={1000}
                          className="min-h-[132px] resize-none rounded-2xl border border-[color:var(--color-border)]/60 bg-white/80 pb-10 text-sm leading-relaxed text-slate-950 shadow-sm dark:border-slate-700 dark:bg-slate-950/45 dark:text-slate-100 dark:placeholder:text-slate-500"
                        />
                        <span className="pointer-events-none absolute bottom-3 right-4 text-xs text-slate-500 dark:text-slate-400">
                          {initialDesignNotes.length}/1000
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
                      <Button
                        className="w-full rounded-xl !border-blue-500 !bg-blue-600 !text-white !shadow-[0_14px_28px_rgba(37,99,235,0.38)] ![background-image:none] hover:!bg-blue-500 dark:!border-blue-400 dark:!bg-blue-500 dark:!text-white dark:hover:!bg-blue-400 sm:w-auto"
                        onClick={handleResubmitInitialDesign}
                        disabled={resubmitInitialDesign.isPending || initialDesignUploading}
                      >
                        {resubmitInitialDesign.isPending || initialDesignUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                        Save & Resubmit Initial Design
                      </Button>
                      <p className="inline-flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                        <LockKeyhole className="h-4 w-4" />
                        Your submission will be sent to engineering for review.
                      </p>
                    </div>
                  </div>
                )}

              </div>
            </DetailSectionCard>
          ) : (
            <DetailSectionCard title="Design Review" icon={PenTool} className="lg:col-span-2">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                This project does not have an initial design package ready for review yet.
              </p>
            </DetailSectionCard>
          )}
        </div>
      )}

      {/* ════════════════  CONTRACT TAB  ════════════════ */}
      {activeTab === 'contract' && (
        <div
          className="grid gap-5"
          role="tabpanel"
          id="project-panel-contract"
          aria-labelledby="project-tab-contract"
        >
          <Card className="overflow-hidden rounded-3xl border border-[color:var(--color-border)]/60 bg-white shadow-[0_16px_40px_rgba(15,23,42,0.06)] dark:border-sky-400/15 dark:bg-slate-950/55 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_42px_rgba(0,0,0,0.18)]">
            <CardContent className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-cyan-600/15 text-cyan-700 dark:bg-cyan-400/15 dark:text-cyan-200">
                  <ScrollText className="h-7 w-7" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-semibold tracking-[-0.01em] text-slate-950 dark:text-slate-50 sm:text-2xl">
                    Signed Contract
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    View and download the manually signed contract uploaded for this project.
                  </p>
                </div>
              </div>

              <div className={cn(
                'rounded-2xl border p-4',
                hasStructuredPricingReference
                  ? 'border-emerald-500/30 bg-emerald-500/[0.07]'
                  : 'border-amber-500/35 bg-amber-500/10',
              )}>
                <div className="flex items-start gap-3">
                  <span className={cn(
                    'mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                    hasStructuredPricingReference
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                  )}>
                    {hasStructuredPricingReference ? <Calculator className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                      {hasStructuredPricingReference ? 'Structured pricing reference' : 'Contract amount not finalized in the system'}
                    </p>
                    {hasStructuredPricingReference && !shouldHideAmount ? (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {approvedCostAmount !== undefined && (
                          <div className="rounded-xl border border-emerald-500/20 bg-white/65 px-3 py-2.5 dark:bg-slate-950/35">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{approvedCostLabel}</p>
                            <p className="mt-1 text-lg font-semibold text-slate-950 dark:text-slate-100">{formatCurrency(approvedCostAmount)}</p>
                          </div>
                        )}
                        {selectedPaymentPlanTotal !== undefined && (
                          <div className="rounded-xl border border-emerald-500/20 bg-white/65 px-3 py-2.5 dark:bg-slate-950/35">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Selected Payment Plan Total</p>
                            <p className="mt-1 text-lg font-semibold text-slate-950 dark:text-slate-100">{formatCurrency(selectedPaymentPlanTotal)}</p>
                          </div>
                        )}
                      </div>
                    ) : hasStructuredPricingReference ? (
                      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                        Pricing amounts are hidden for your role.
                      </p>
                    ) : (
                      <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                        No positive approved quotation/project cost or selected payment plan is recorded yet. Confirm the agreed amount from the manually signed document.
                      </p>
                    )}
                    <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-400">
                      The system does not extract or verify the amount printed in the uploaded contract. The signed document remains the authoritative contract record; a payment-plan total may include installment adjustments.
                    </p>
                  </div>
                </div>
              </div>

              {project.contractStatus === ContractStatus.UPLOADED && project.contractFileKey ? (
                <>
                  <div className="grid gap-4 xl:grid-cols-[minmax(0,1.18fr)_minmax(290px,0.82fr)]">
                    <div className="overflow-hidden rounded-2xl border border-[color:var(--color-border)]/60 bg-slate-50/80 p-2.5 dark:border-slate-700 dark:bg-slate-950/45">
                      <div className="overflow-hidden rounded-xl border border-[color:var(--color-border)]/60 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
                        <div className="flex items-center justify-between gap-3 border-b border-[color:var(--color-border)]/55 px-3 py-2.5 dark:border-slate-700">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/12 text-red-600 dark:bg-red-400/15 dark:text-red-300">
                              <FileText className="h-5 w-5" />
                            </span>
                            <p className="truncate text-sm font-semibold text-slate-950 dark:text-slate-100" title={contractFileName}>
                              {contractFileName}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleDownloadContract}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                            aria-label="Open contract in a new tab"
                          >
                            <Maximize2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="relative min-h-[320px] bg-slate-100 dark:bg-slate-950 sm:min-h-[360px]">
                          {contractPreviewLoading && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center">
                              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Loading contract preview</p>
                            </div>
                          )}

                          {!contractPreviewLoading && contractPreviewUrl && contractIsPdf && (
                            <iframe
                              src={`${contractPreviewUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                              title="Signed contract preview"
                              className="h-[320px] w-full border-0 bg-white sm:h-[360px]"
                            />
                          )}

                          {!contractPreviewLoading && contractPreviewUrl && contractIsImage && (
                            <img
                              src={contractPreviewUrl}
                              alt="Signed contract preview"
                              className="h-[320px] w-full object-contain bg-white sm:h-[360px]"
                            />
                          )}

                          {!contractPreviewLoading && (!contractPreviewUrl || contractPreviewError || (!contractIsPdf && !contractIsImage)) && (
                            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 px-6 text-center sm:min-h-[360px]">
                              <FileText className="h-10 w-10 text-slate-400" />
                              <div>
                                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Preview is not available</p>
                                <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                                  Open or download the file to view the signed contract.
                                </p>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-3 border-t border-[color:var(--color-border)]/55 px-4 py-2.5 dark:border-slate-700">
                          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 sm:text-sm">
                            {contractIsPdf ? '1 / 1' : 'Preview'}
                          </p>
                          <div className="hidden items-center gap-3 rounded-xl border border-[color:var(--color-border)]/55 px-3 py-1.5 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300 sm:flex">
                            <span>-</span>
                            <span>100%</span>
                            <span>+</span>
                          </div>
                          {contractPreviewUrl ? (
                            <a
                              href={contractPreviewUrl}
                              download={contractFileName}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                              aria-label="Download signed contract"
                            >
                              <Download className="h-5 w-5" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={handleDownloadContract}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                              aria-label="Open signed contract"
                            >
                              <Download className="h-5 w-5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[color:var(--color-border)]/60 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-white/[0.035]">
                      <div className="space-y-5">
                        <div className="flex gap-3">
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-200/75 text-slate-700 dark:bg-slate-800 dark:text-slate-100">
                            <CalendarDays className="h-6 w-6" />
                          </span>
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Uploaded</p>
                            <p className="mt-1.5 text-sm font-semibold text-slate-950 dark:text-slate-100 sm:text-base">
                              {project.contractUploadedAt ? format(new Date(project.contractUploadedAt), 'MMM d, yyyy h:mm a') : 'Recorded'}
                            </p>
                          </div>
                        </div>

                        <div className="border-t border-[color:var(--color-border)]/55 pt-5 dark:border-slate-700">
                          <div className="flex gap-3">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-200/75 text-slate-700 dark:bg-slate-800 dark:text-slate-100">
                              <FileText className="h-6 w-6" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">File</p>
                              <p className="mt-1.5 break-words text-sm font-semibold leading-relaxed text-slate-950 dark:text-slate-100 sm:text-base">
                                {contractFileName}
                              </p>
                              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{contractFileSizeText}</p>
                            </div>
                          </div>
                        </div>

                        <div className="border-t border-[color:var(--color-border)]/55 pt-5 dark:border-slate-700">
                          <div className="flex gap-3">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300">
                              <ShieldCheck className="h-6 w-6" />
                            </span>
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Status</p>
                              <p className="mt-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-300 sm:text-base">Ready for engineering</p>
                              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                                The contract is ready and will be used for engineering work.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-2xl border border-[color:var(--color-border)]/55 bg-slate-50/80 px-4 py-3 dark:border-slate-700 dark:bg-white/[0.035]">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
                      <Info className="h-5 w-5" />
                    </span>
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      Contract tab is view-only. Use this tab to check status and download the uploaded signed contract.
                    </p>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                        <AlertTriangle className="h-5 w-5" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">Signed contract missing</p>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                          Contract tab is view-only. The signed contract has not been uploaded yet.
                        </p>
                      </div>
                    </div>
                    {(isAssignedSales || isAdmin) && (
                      <Button
                        type="button"
                        variant="prominent"
                        className="w-full sm:w-auto"
                        onClick={() => navigate(`/projects/${id}/contract`)}
                      >
                        <Upload className="mr-1.5 h-4 w-4" />
                        Go to Contract Upload
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ════════════════  BLUEPRINT TAB  ════════════════ */}
      <div
        className={cn(activeTab === 'blueprint' ? '' : 'hidden')}
        role="tabpanel"
        id="project-panel-blueprint"
        aria-labelledby="project-tab-blueprint"
      >
        {activeTab === 'blueprint' && project?.designFee?.status === 'pending' && (
          <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              {isCustomer
                ? 'Pay the design fee at the RMV cashier so the engineer can start your blueprint.'
                : 'Waiting for the design fee. The blueprint can be uploaded once the cashier records the payment.'}
            </p>
          </div>
        )}
        {activeTab === 'blueprint' && (
          <Suspense fallback={<TabPanelFallback message="Loading the blueprint workspace." />}>
            <LazyBlueprintTab
              key={`${id}:${activeProjectItemRecord?._id || 'legacy'}:blueprint`}
              projectId={id!}
              projectItemId={activeProjectItemRecord?._id}
              mode="blueprint"
            />
          </Suspense>
        )}
      </div>

      {/* ════════════════  COSTING TAB  ════════════════ */}
      <div
        className={cn(activeTab === 'costing' ? '' : 'hidden')}
        role="tabpanel"
        id="project-panel-costing"
        aria-labelledby="project-tab-costing"
      >
        {activeTab === 'costing' && (
          <Suspense fallback={<TabPanelFallback message="Loading the costing workspace." />}>
            <LazyBlueprintTab
              key={`${id}:${activeProjectItemRecord?._id || 'legacy'}:costing`}
              projectId={id!}
              projectItemId={activeProjectItemRecord?._id}
              mode="costing"
            />
          </Suspense>
        )}
      </div>

      {/* ════════════════  PAYMENTS TAB  ════════════════ */}
      {activeTab === 'payments' && canViewFeeBreakdown && id && (
        <DesignFeePanel
          projectId={id}
          isCustomer={Boolean(isCustomer)}
          canRecord={Boolean(isCashier || isAdmin)}
          canCollectOnSite={Boolean(isAssignedSales || isOcularSalesStaff)}
        />
      )}
      {activeTab === 'payments' && projectServiceItems.length > 1 && (
        <Card className="rounded-2xl border border-[color:var(--color-border)]/60 bg-white shadow-sm dark:bg-slate-950/45">
          <CardHeader className="px-4 sm:px-6">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <CardTitle className={`text-base sm:text-lg ${isDark ? 'text-slate-50' : 'text-[var(--color-card-foreground)]'}`}>Project Payment Summary</CardTitle>
                <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
                  All project items are listed, including items whose payment plan is not ready yet.
                </p>
              </div>
              {!projectPaymentPlansLoading && (
                <div className="text-left sm:text-right">
                  <p className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {projectPaymentSummary.hasAllPlans ? 'Combined Project Total' : 'Available Plans Total'}
                  </p>
                  <p className={`text-lg font-semibold ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                    {shouldHideAmount ? 'Hidden for your role' : formatCurrency(projectPaymentSummary.combinedTotal)}
                  </p>
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-2 px-4 sm:px-6">
            {projectPaymentPlansLoading ? (
              <p className={`text-sm ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>Loading all item payment plans…</p>
            ) : projectPaymentSummary.rows.map((row) => (
              <div key={row.id} className="flex flex-col gap-1 rounded-xl border border-[color:var(--color-border)]/55 bg-slate-50 px-3.5 py-3 dark:bg-white/[0.04] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-[var(--color-card-foreground)]'}`}>{row.label}</p>
                  <p className={`text-xs ${row.readiness === 'verified' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>{row.readinessLabel}</p>
                </div>
                <p className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>
                  {row.inCombinedPlan ? 'Included in combined plan' : row.totalAmount === undefined ? 'Amount unavailable' : shouldHideAmount ? '***' : formatCurrency(row.totalAmount)}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {activeTab === 'payments' && isCustomer && !paymentPlan && !designFeeDue && (
        <div
          className="w-full"
          role="tabpanel"
          id="project-panel-payments"
          aria-labelledby="project-tab-payments"
        >
          <Card className="rounded-2xl border border-[color:var(--color-border)]/60 bg-white shadow-sm dark:bg-slate-950/45">
            <CardContent className="flex flex-col items-center text-center py-12 px-6">
              <div className="silver-sheen mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                <CreditCard className="h-7 w-7 text-[#33414d] dark:text-[#33414d]" />
              </div>
              <h3 className={`mb-1 text-base font-semibold ${isDark ? 'text-slate-50' : 'text-[var(--color-card-foreground)]'}`}>
                {blueprintReadyForCustomerReview ? 'Choose Payment Plan First' : 'Payment plan not available yet'}
              </h3>
              <p className={`mb-6 max-w-sm text-sm ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>
                {blueprintReadyForCustomerReview
                  ? 'Choose your payment plan in the Costing tab first. After that, you can continue directly to payment.'
                  : "Your payment plan opens once the engineer sends your blueprint and quotation. We'll notify you when it's ready."}
              </p>
              {/* A plan can only be chosen once the quotation has been sent to the customer. */}
              {blueprintReadyForCustomerReview && <Button
                className="rounded-xl border border-emerald-300/70 !bg-emerald-600 !bg-none px-6 !text-white shadow-[0_12px_28px_rgba(16,185,129,0.28)] hover:!bg-emerald-500 dark:border-emerald-300/55 dark:!bg-emerald-500 dark:!text-slate-950 dark:hover:!bg-emerald-400"
                onClick={() => setActiveTab('costing')}
              >
                <CreditCard className="mr-2 h-4 w-4" />
                Choose Payment Plan
              </Button>}
            </CardContent>
          </Card>
        </div>
      )}
      {activeTab === 'payments' && (!isCustomer || paymentPlan) && (
        <div
          className="space-y-4"
          role="tabpanel"
          id="project-panel-payments"
          aria-labelledby="project-tab-payments"
        >


          {paymentPlan && (
            <Card className="rounded-2xl border border-[color:var(--color-border)]/60 bg-white shadow-sm dark:bg-slate-950/45">
              <CardHeader className="px-4 sm:px-6">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className={`text-base sm:text-lg ${isDark ? 'text-slate-50' : 'text-[var(--color-card-foreground)]'}`}>Payment Plan</CardTitle>
                    {selectedPaymentPlanTotal !== undefined && (
                      <p className={`mt-1 text-sm font-semibold ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                        Selected payment plan total: {shouldHideAmount ? 'Hidden for your role' : formatCurrency(selectedPaymentPlanTotal)}
                      </p>
                    )}
                    {hasPayablePaymentStage && isCustomer && (
                      <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
                        Payment is ready. Continue to the Payments page to pay by QR or request cash payment.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    {activeProjectServiceLabel && (
                      <span className="w-fit rounded-full border border-[color:var(--color-border)]/60 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                        {activeProjectServiceLabel}
                      </span>
                    )}
                    {hasPayablePaymentStage && isCustomer && (
                      <Button
                        type="button"
                        variant="prominent"
                        className="w-full rounded-xl border border-emerald-300/70 !bg-emerald-600 !bg-none px-4 !text-white shadow-[0_12px_28px_rgba(16,185,129,0.24)] hover:!bg-emerald-500 dark:border-emerald-300/55 dark:!bg-emerald-500 dark:!text-slate-950 dark:hover:!bg-emerald-400 sm:w-auto"
                        onClick={() => navigate('/payments', {
                          state: {
                            projectId: id,
                            projectItemId: activeProjectItemRecord?._id,
                          },
                        })}
                      >
                        <CreditCard className="mr-2 h-4 w-4" />
                        Pay Now
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="px-4 sm:px-6">
                <div className="space-y-3">
                  {paymentPlan.stages.map((stage) => (
                    <div
                      key={String(stage.stageId)}
                      className="flex flex-col gap-3 rounded-xl border border-[color:var(--color-border)]/55 bg-slate-50 p-3.5 transition-colors dark:bg-white/[0.04] sm:flex-row sm:items-center sm:justify-between sm:p-4"
                    >
                      <div>
                        <p className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-[var(--color-card-foreground)]'}`}>{String(stage.label)}</p>
                        {(stage as any).description && (
                          <p className={`mt-0.5 text-[11px] ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>{(stage as any).description}</p>
                        )}
                        <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>
                          {String(stage.percentage)}% — {shouldHideAmount ? '***' : formatCurrency(Number(stage.amount))}
                        </p>
                      </div>
                      <StatusBadge status={String(stage.status)} />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="rounded-2xl border border-[color:var(--color-border)]/60 bg-white shadow-sm dark:bg-slate-950/45">
            <CardHeader className="px-4 sm:px-6">
              <CardTitle className={`text-base sm:text-lg ${isDark ? 'text-slate-50' : 'text-[var(--color-card-foreground)]'}`}>Payment History</CardTitle>
            </CardHeader>
            <CardContent className="px-4 sm:px-6">
              {payments && payments.length > 0 ? (
                <div className="space-y-3">
                  {payments.map((p) => (
                    <div
                      key={String(p._id)}
                      className="flex flex-col gap-3 rounded-xl border border-[color:var(--color-border)]/55 bg-slate-50 p-3.5 dark:bg-white/[0.04] sm:flex-row sm:items-center sm:justify-between sm:p-4"
                    >
                      <div>
                        <p className={`text-sm font-semibold ${isDark ? 'text-slate-100' : 'text-[var(--color-card-foreground)]'}`}>
                          {shouldHideAmount ? '***' : formatCurrency(Number(p.amountPaid))}
                        </p>
                        <p className={`text-xs capitalize ${isDark ? 'text-slate-300' : 'text-[var(--text-metal-color)]'}`}>
                          {String(p.method || '').replace('_', ' ')}
                          {p.receiptNumber && ` · ${String(p.receiptNumber)}`}
                        </p>
                        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-[var(--text-metal-muted-color)]'}`}>
                          {p.createdAt ? format(new Date(String(p.createdAt)), 'MMM d, yyyy') : ''}
                        </p>
                      </div>
                      <StatusBadge status={String(p.status)} />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-[color:var(--color-border)]/60 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600 dark:bg-white/[0.04] dark:text-slate-300">
                  No payments recorded for this item yet.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ════════════════  FABRICATION TAB  ════════════════ */}
      {activeTab === 'activity' && isStaff && (
        <div className="w-full" role="tabpanel" id="project-panel-activity" aria-labelledby="project-tab-activity">
          <ActivityTimeline
            items={activityHistory.data}
            isLoading={activityHistory.isLoading}
            isError={activityHistory.isError}
            showTarget
            description="Every recorded step of this project, its consultation and ocular visit, reports and blueprints."
          />
        </div>
      )}

      {activeTab === 'fabrication' && (
        <div
          className="w-full space-y-4"
          role="tabpanel"
          id="project-panel-fabrication"
          aria-labelledby="project-tab-fabrication"
        >
          {/* Customer: who builds (and installs) the project. Staff see the full team on Details. */}
          {isCustomer && (
            <ProjectTeamSummary
              title="Fabrication Team"
              fields={['fabricationLead', 'fabricationAssistants', 'installationCrew']}
              fabricationLead={fabricationLeadName || null}
              fabricationAssistants={fabricationAssistantNames}
              installationCrew={teamInstallationCrew}
            />
          )}
          {canAssignFabricationTeam && canManageFabricationTeamForm && !hasFabLead && !showFabForm && (
            <Card className={cn(
              'rounded-none sm:rounded-xl border-x-0 sm:border-x',
              isDark ? 'metal-panel-strong border-[color:var(--color-border)]/60' : 'border-violet-200 bg-violet-50/50',
            )}>
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <Users className={cn('h-5 w-5 shrink-0 mt-0.5 sm:mt-0', isDark ? 'text-violet-300' : 'text-violet-600')} />
                  <div className="flex-1 min-w-0">
                    <p className={cn('text-sm font-semibold', isDark ? 'text-slate-100' : 'text-violet-800')}>
                      {allRequiredInitialFabricationPaymentsVerified ? 'Waiting for a fabricator' : 'Assign fabrication team'}
                    </p>
                    <p className={cn('text-xs', isDark ? 'text-slate-400' : 'text-violet-700')}>
                      {fabricationTeamWaitingText(allRequiredInitialFabricationPaymentsVerified)}
                    </p>
                    {fabQueueLines && (
                      <div role="status" aria-label="Place in line" className="mt-2 space-y-0.5">
                        <p className={cn('text-xs font-semibold', isDark ? 'text-violet-200' : 'text-violet-900')}>{fabQueueLines.place}</p>
                        <p className={cn('text-xs', isDark ? 'text-slate-300' : 'text-violet-800')}>{fabQueueLines.next}</p>
                      </div>
                    )}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full sm:w-auto !border-violet-500/70 !bg-violet-600 !text-white hover:!bg-violet-700 dark:!border-violet-400/70 dark:!bg-violet-500 dark:hover:!bg-violet-400"
                  onClick={handleOpenFabricationAssign}
                >
                  <Users className="mr-1.5 h-4 w-4" />
                  Assign Team
                </Button>
              </CardContent>
            </Card>
          )}

          {!canAssignFabricationTeam && isAssignedEngineer && !hasFabLead && !projectPaymentPlansLoading && (
            <Card className={cn(
              'rounded-none border-x-0 sm:rounded-xl sm:border-x',
              isDark ? 'border-amber-400/25 bg-amber-500/10' : 'border-amber-200 bg-amber-50/70',
            )}>
              <CardContent className="flex items-start gap-3 p-4">
                <LockKeyhole className={cn('mt-0.5 h-5 w-5 shrink-0', isDark ? 'text-amber-300' : 'text-amber-700')} />
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm font-semibold', isDark ? 'text-amber-100' : 'text-amber-900')}>Fabrication team assignment is not ready</p>
                  <p className={cn('mt-0.5 text-xs', isDark ? 'text-amber-200/80' : 'text-amber-800')}>
                    Send the quotation first. The design and billing are approved when it is sent, and then you can assign fabricators.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}

          {canManageFabricationTeamForm && showFabForm && (
            <Card
              ref={fabricationAssignFormRef}
              className="rounded-none border-x-0 border-violet-200 bg-violet-50/30 dark:border-violet-900/60 dark:bg-violet-950/30 sm:rounded-xl sm:border-x"
            >
              <CardContent className="space-y-4 p-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-violet-800 dark:text-violet-200">
                  <Users className="h-4 w-4" />
                  {hasFabLead ? 'Change Fabrication Team' : 'Assign Fabrication Team'}
                </p>

                <p className="text-xs text-[#6e6e73] dark:text-slate-400">
                  Each fabricator shows whether they are available and the projects they are on. A fabricator works on one project in the workshop at a time. {fabricationStarted
                    ? 'Anyone still leading or assisting a project that has not reached Quality Check can\'t be picked.'
                    : 'This project has not started, so you can reserve a busy lead: it waits for them and becomes their next project. Assistants must be free.'} Finishing soon = their project reached Quality Check, so they can take this one. Recommended = free now; Nearest completion = the one furthest along{fabricationStarted ? '' : '; Finishes soonest = the busy lead expected to be free first'}. The system assigns a lead automatically once the downpayment is verified, and you can still change the team here.
                </p>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#6e6e73] dark:text-slate-400">Lead Fabricator *</label>
                  <FabricationStaffPicker
                    ariaLabel="Lead fabricator"
                    mode="single"
                    staff={fabWorkload.data}
                    isLoading={fabWorkload.isLoading}
                    isError={fabWorkload.isError}
                    selectedIds={fabLeadId ? [fabLeadId] : []}
                    onToggle={(staffId) => {
                      setFabLeadId(staffId);
                      setFabAssistantIds((prev) => prev.filter((assistantId) => assistantId !== staffId));
                    }}
                    currentProjectId={project._id}
                    getBlockedReason={(member) => (fabricationStarted ? teamConflict(member, project._id) : null)}
                    getInfo={(member) => (fabricationStarted ? null : reservationInfo(member, project._id))}
                    recommendation={fabricatorRecommendation(fabWorkload.data, project._id, [], { allowBusy: !fabricationStarted })}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#6e6e73] dark:text-slate-400">Assistants (optional)</label>
                  <FabricationStaffPicker
                    ariaLabel="Assistant fabricators"
                    mode="multi"
                    staff={fabWorkload.data}
                    isLoading={fabWorkload.isLoading}
                    isError={fabWorkload.isError}
                    selectedIds={fabAssistantIds}
                    onToggle={toggleAssistant}
                    excludeIds={fabLeadId ? [fabLeadId] : []}
                    currentProjectId={project._id}
                    getBlockedReason={(member) => teamConflict(member, project._id)}
                    recommendation={fabricatorRecommendation(fabWorkload.data, project._id, [fabLeadId, ...fabAssistantIds].filter(Boolean))}
                    emptyText="No other fabrication staff available"
                  />
                  {fabAssistantIds.length > 0 && (
                    <p className="mt-1 text-xs text-[#6e6e73] dark:text-slate-400">{fabAssistantIds.length} selected</p>
                  )}
                </div>

                {fabOnHoldNotice && (
                  <p role="status" aria-label="On hold" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {fabOnHoldNotice}
                  </p>
                )}

                <FabricationWorkloadWarning
                  warnings={workloadWarnings(fabWorkload.data, [fabLeadId, ...fabAssistantIds].filter(Boolean), project._id, fabOnHoldNotice ? [fabLeadId] : [])}
                />

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="bg-violet-600 text-white hover:bg-violet-700 dark:bg-none dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_18px_34px_rgba(0,0,0,0.34)]"
                    onClick={handleAssignFabrication}
                    disabled={assignFabrication.isPending || !fabLeadId}
                  >
                    {assignFabrication.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                    {hasFabLead ? 'Save Team' : 'Assign Team'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setShowFabForm(false);
                      setFabFormBase(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* The team once it has a lead: the system may have picked the lead (nearest completion);
              the engineer / admin can change it and the lead picks their own assistants. */}
          {hasFabLead && (canChangeTeam || isProjectFabricationLead) && !showFabForm && (
            <Card className="rounded-none border-x-0 sm:rounded-xl sm:border-x" aria-label="Fabrication team">
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                      <Users className="h-4 w-4" />
                      Fabrication Team
                    </p>
                    <p className="mt-1 text-xs text-[#6e6e73] dark:text-slate-400">
                      Lead: <span className="font-medium text-[#1d1d1f] dark:text-slate-100">{fabricationLeadName || 'Assigned'}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-[#6e6e73] dark:text-slate-400">
                      Assistants: {fabricationAssistantNames.length > 0 ? fabricationAssistantNames.join(', ') : 'none yet'}
                    </p>
                    {fabricationAutoAssignedText && (
                      <span className="mt-2 inline-flex rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-200">
                        {fabricationAutoAssignedText}
                      </span>
                    )}
                    {isProjectFabricationLead && fabricationAutoAssignedText && fabricationAssistantNames.length === 0 && !showAssistantsForm && (
                      <p className="mt-2 text-xs text-[#6e6e73] dark:text-slate-400">
                        You were assigned automatically as lead. Add your assistants if you need help on this project.
                      </p>
                    )}
                    {(reservedTeamText || leadReservedText) && (
                      <p role="status" aria-label="Reserved team" className="mt-2 flex items-start gap-1.5 text-xs font-medium text-sky-800 dark:text-sky-200">
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {reservedTeamText ?? leadReservedText}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canChangeTeam && (
                      <Button size="sm" variant="outline" className="w-full sm:w-auto" onClick={handleOpenChangeTeam}>
                        <Users className="mr-1.5 h-4 w-4" />
                        Change Team
                      </Button>
                    )}
                    {isProjectFabricationLead && !showAssistantsForm && (
                      <Button size="sm" variant="outline" className="w-full sm:w-auto" onClick={handleOpenAssistantsForm}>
                        <UserPlus className="mr-1.5 h-4 w-4" />
                        {fabricationAssistantNames.length > 0 ? 'Edit Assistants' : 'Add Assistants'}
                      </Button>
                    )}
                  </div>
                </div>

                {isProjectFabricationLead && showAssistantsForm && (
                  <div className="space-y-3 border-t border-[#e8e8ed] pt-3 dark:border-slate-700">
                    <p className="text-xs text-[#6e6e73] dark:text-slate-400">
                      Pick who helps you on this project. Anyone still leading or assisting a project that has not reached Quality Check can't be picked. Unchecking someone removes them.
                    </p>
                    {assistantsNotice && (
                      <p role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {assistantsNotice}
                      </p>
                    )}
                    <FabricationStaffPicker
                      ariaLabel="Your assistants"
                      mode="multi"
                      staff={fabWorkload.data}
                      isLoading={fabWorkload.isLoading}
                      isError={fabWorkload.isError}
                      selectedIds={assistantDraft}
                      onToggle={toggleAssistantDraft}
                      excludeIds={[fabricationLeadIdValue]}
                      currentProjectId={project._id}
                      getBlockedReason={(member) => teamConflict(member, project._id)}
                      recommendation={fabricatorRecommendation(fabWorkload.data, project._id, [fabricationLeadIdValue, ...assistantDraft])}
                      emptyText="No other fabrication staff available"
                    />
                    <FabricationWorkloadWarning warnings={workloadWarnings(fabWorkload.data, assistantDraft, project._id)} />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        className="bg-violet-600 text-white hover:bg-violet-700 dark:bg-none dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                        onClick={handleSaveAssistants}
                        disabled={updateFabricationAssistants.isPending}
                      >
                        {updateFabricationAssistants.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                        Save Assistants
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setShowAssistantsForm(false);
                          setAssistantsBase(null);
                          setAssistantsNotice(null);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Installation crew (on-site) or delivery date (shop, third-party courier); separate from the workshop team. */}
          {(canAssignDeliveryCrew || (isStaff && (deliveryCrewNames.length > 0 || Boolean(project.deliverySchedule?.date)))) && (
            <Card
              ref={deliveryScheduleRef}
              id="delivery-schedule"
              className="scroll-mt-24 rounded-none border-x-0 sm:rounded-xl sm:border-x"
            >
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-semibold text-[#1d1d1f] dark:text-slate-100">
                      {isOnSiteInstallation ? <CalendarDays className="h-4 w-4" /> : <Truck className="h-4 w-4" />}
                      {scheduleTitle}
                    </p>
                    {isOnSiteInstallation ? (
                      <p className="mt-0.5 text-xs text-[#6e6e73] dark:text-slate-400">
                        {project.deliverySchedule?.date || deliveryCrewNames.length > 0
                          ? `Crew: ${deliveryCrewNames.length > 0 ? deliveryCrewNames.join(', ') : 'not assigned yet'}`
                          : 'No installation date yet. Set the date and the crew who will install. The customer is asked to confirm it. Required before Installation.'}
                      </p>
                    ) : !project.deliverySchedule?.date && (
                      <p className="mt-0.5 text-xs text-[#6e6e73] dark:text-slate-400">
                        Set the delivery date. Required before Ready for Delivery.
                      </p>
                    )}
                    {project.deliverySchedule?.date && (
                      <p className="mt-1 text-xs font-medium text-[#1d1d1f] dark:text-slate-200">
                        {isOnSiteInstallation ? 'Installation' : 'Delivery'}: {describeDeliverySchedule(project.deliverySchedule)}
                      </p>
                    )}
                    {canAssignDeliveryCrew && deliveryDateLocked && (
                      <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        <LockKeyhole className="h-3 w-3" aria-hidden="true" />
                        {project.deliverySchedule?.date ? 'A new date' : 'The date'} opens once fabrication reaches {project.deliveryDateUnlockStage || 'the last workshop stage'}.
                      </p>
                    )}
                  </div>
                  {canAssignDeliveryCrew && !showCrewForm && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full shrink-0 sm:w-auto"
                      disabled={deliveryDateLocked && !project.deliverySchedule?.date}
                      onClick={openDeliveryScheduleForm}
                    >
                      <CalendarDays className="mr-1.5 h-4 w-4" />
                      {isOnSiteInstallation
                        ? (project.deliverySchedule?.date ? 'Change Schedule' : 'Set Installation Date')
                        : (project.deliverySchedule?.date ? 'Change Date' : 'Set Date')}
                    </Button>
                  )}
                </div>

                {canAssignDeliveryCrew && showCrewForm && (
                  <>
                    <div className="space-y-1">
                      <label htmlFor="delivery-date" className="block text-xs font-medium text-[#6e6e73] dark:text-slate-400">
                        {isOnSiteInstallation ? 'Installation date *' : 'Delivery date *'}
                      </label>
                      <input
                        id="delivery-date"
                        type="date"
                        min={manilaToday()}
                        value={crewDate}
                        disabled={deliveryDateLocked}
                        onChange={(event) => setCrewDate(event.target.value)}
                        className="h-10 w-full max-w-xs rounded-lg border border-[#d2d2d7] bg-white px-3 text-sm text-[#1d1d1f] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <p className="text-[11px] text-[#6e6e73] dark:text-slate-400">
                        {isOnSiteInstallation
                          ? "Monday to Saturday. An installation takes the crew's whole day, so crew already out on this date can't be picked. The customer is asked to confirm the date."
                          : 'Monday to Saturday. The customer is told the delivery date.'}
                      </p>
                    </div>
                    {isOnSiteInstallation && (
                      <>
                        <FabricationStaffPicker
                          ariaLabel="Installation crew"
                          listView="schedule"
                          mode="multi"
                          staff={fabWorkload.data}
                          isLoading={fabWorkload.isLoading}
                          isError={fabWorkload.isError}
                          selectedIds={crewIds}
                          onToggle={toggleCrewMember}
                          currentProjectId={project._id}
                          getBlockedReason={(member) => deliveryConflict(member, crewDate, project._id)}
                        />
                        <FabricationWorkloadWarning warnings={workloadWarnings(fabWorkload.data, crewIds, project._id)} />
                      </>
                    )}
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={handleAssignDeliveryCrew}
                        disabled={assignDeliveryCrew.isPending || (isOnSiteInstallation && crewIds.length === 0) || !crewDate}
                      >
                        {assignDeliveryCrew.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                        {isOnSiteInstallation ? 'Save Schedule' : 'Save Date'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setShowCrewForm(false)}>
                        Cancel
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* Admin: reassign the project's sales staff. The team names are on the Details tab (2026-11-29). */}
          {canReassignProjectSales && (
            <div className="rounded-xl border border-cyan-200 dark:border-cyan-900/60 bg-cyan-50/40 dark:bg-cyan-950/30 p-4 space-y-4">
              <p className="text-sm font-semibold text-cyan-800 dark:text-cyan-200 flex items-center gap-2">
                <Users className="h-4 w-4" />
                Reassign Sales Staff
              </p>

              <div>
                <label className="text-xs font-medium text-[#6e6e73] dark:text-slate-400 block mb-1">Sales Staff</label>
                <Select value={selectedSalesStaffId} onValueChange={setSelectedSalesStaffId}>
                  <SelectTrigger className="bg-white dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100">
                    <SelectValue placeholder="Select replacement sales staff" />
                  </SelectTrigger>
                  <SelectContent className="dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100">
                    {salesStaffList.map((staff) => (
                      <SelectItem
                        key={staff._id}
                        value={staff._id}
                        disabled={isAvailabilityBlocked(staff.availabilityStatus)}
                      >
                        {staff.firstName} {staff.lastName} ({availabilityLabel(staff.availabilityStatus)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                size="sm"
                className="bg-cyan-700 text-white hover:bg-cyan-800 dark:bg-cyan-600 dark:hover:bg-cyan-500"
                onClick={handleReassignProjectSales}
                disabled={
                  reassignProjectSales.isPending
                  || !selectedSalesStaffId
                  || selectedSalesStaffId === currentSalesStaffId
                }
              >
                {reassignProjectSales.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Reassign Sales Staff
              </Button>
            </div>
          )}

          <Suspense fallback={<TabPanelFallback message="Loading fabrication updates, assignments, and delivery milestones." />}>
            <LazyFabricationTab
              key={`${id}:${activeProjectItemRecord?._id || 'legacy'}:fabrication`}
              projectId={id!}
              projectItemId={activeProjectItemRecord?._id}
              projectStatus={project.status}
              installationConfirmedAt={
                activeProjectItemRecord?.installationConfirmedAt
                  || (!project.items?.length ? project?.installationConfirmedAt : undefined)
              }
              canViewUpdates={canViewFabrication}
              canManageUpdates={canManageFabrication}
              showAssignmentNotice={showFabricationAssignmentNotice}
              onSetInstallationDate={
                canAssignDeliveryCrew && isOnSiteInstallation && !deliveryDateLocked
                  ? openInstallationScheduleFromBanner
                  : undefined
              }
            />
          </Suspense>
        </div>
      )}

      {/* ── Lightbox Preview ── */}
      {lightboxKey && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxKey(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="absolute top-4 right-4 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openAuthenticatedFile(lightboxKey);
              }}
              className="rounded-full bg-white/20 p-2 text-white hover:bg-white/40 transition-colors"
              aria-label="Open full size"
              title="Open full size"
            >
              <ExternalLink className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setLightboxKey(null)}
              className="rounded-full bg-white/20 p-2 text-white hover:bg-white/40 transition-colors"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div onClick={(e) => e.stopPropagation()}>
            <AuthImage
              fileKey={lightboxKey}
              alt="Preview"
              className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain"
              fallback={
                <div className="flex items-center justify-center w-64 h-64 rounded-lg bg-[#1d1d1f] text-[#86868b]">
                  <p className="text-sm">Failed to load image</p>
                </div>
              }
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={reviewConfirmDecision !== null}
        onOpenChange={(open) => {
          if (!open) setReviewConfirmDecision(null);
        }}
        title={reviewConfirmDecision === 'declined' ? 'Decline Initial Design' : 'Approve Initial Design'}
        description={reviewConfirmDecision === 'declined'
          ? 'This will decline the current initial design, notify sales staff, and require changes before blueprint work can continue. Are you sure?'
          : 'This will approve the initial design and allow engineering to proceed to the next step. Are you sure?'}
        confirmLabel={reviewConfirmDecision === 'declined' ? 'Decline Initial Design' : 'Approve Initial Design'}
        variant={reviewConfirmDecision === 'declined' ? 'destructive' : 'default'}
        confirmClassName={reviewConfirmDecision === 'approved'
          ? 'bg-[linear-gradient(180deg,#2ca36f_0%,#1e7c54_100%)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_12px_24px_rgba(21,98,70,0.24)] hover:bg-[linear-gradient(180deg,#33b47b_0%,#238960_100%)] dark:border dark:border-emerald-600/40 dark:bg-[linear-gradient(180deg,#34c084_0%,#238960_100%)] dark:text-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_14px_28px_rgba(7,58,40,0.28)] dark:hover:bg-[linear-gradient(180deg,#3ad18f_0%,#28976a_100%)]'
          : undefined}
        isLoading={reviewInitialDesign.isPending}
        onConfirm={async () => {
          if (!reviewConfirmDecision) return;
          await handleReviewInitialDesign(reviewConfirmDecision);
          setReviewConfirmDecision(null);
        }}
      >
        {designReviewNotes.trim() ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#6a7480] dark:text-slate-400">
              Review Notes
            </p>
            <p className="whitespace-pre-wrap text-sm text-[#46515f] dark:text-slate-200">
              {designReviewNotes.trim()}
            </p>
          </div>
        ) : (
          <p className="text-sm text-[#5b6672] dark:text-slate-300/90">
            No review notes will be attached to this approval.
          </p>
        )}
      </ConfirmDialog>

      <Dialog open={showSkipReviewDialog} onOpenChange={setShowSkipReviewDialog}>
        <DialogContent className="rounded-xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Skip project review?</DialogTitle>
            <DialogDescription>
              You can skip now, or leave a short note to help our internal team improve.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="skip-project-review-reason" className="text-xs font-medium">Reason (optional)</Label>
            <Textarea
              id="skip-project-review-reason"
              value={projectReviewSkipReason}
              onChange={(event) => setProjectReviewSkipReason(event.target.value)}
              placeholder="Example: Busy right now, will review later"
              className="min-h-[90px]"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-lg" onClick={() => setShowSkipReviewDialog(false)}>
              Cancel
            </Button>
            <Button
              className="rounded-lg"
              onClick={handleSkipProjectReview}
              disabled={skipProjectReview.isPending}
            >
              {skipProjectReview.isPending ? 'Saving...' : 'Skip Review'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
