import { useState, useEffect, useMemo } from 'react';
import { format, differenceInDays } from 'date-fns';
import { CreditCard, AlertTriangle, MapPin, QrCode, Banknote, Download, Receipt, Search, Calendar, Hash, Tag, AlertCircle, Clock, Lock, ArrowLeft, ChevronRight, CheckCircle, ShieldCheck, FolderOpen } from 'lucide-react';
import { Link, useLocation, useSearchParams, useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { getCashPaymentAmountError } from '@/lib/money';

import { extractErrorMessage, cn } from '@/lib/utils';
import { resolveBlockedAction, type BlockedActionInfo } from '@/lib/blocked-actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CashAmountWarning } from '@/components/shared/CashAmountWarning';
import { api } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { CollectionToolbar, FilterChipGroup } from '@/components/shared/CollectionToolbar';
import { DesignFeePanel, DesignFeeQueue } from '@/components/shared/DesignFeePanel';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState } from '@/components/shared/EmptyState';
import { BlockedActionPrompt } from '@/components/shared/BlockedActionPrompt';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { SavedReceipt } from '@/components/shared/ReceiptImageViewer';
import { SignatureRequiredDialog } from '@/components/shared/SignatureRequiredDialog';
import { WorkspacePageHeader } from '@/components/workspace/WorkspacePageHeader';
import { useSignature } from '@/hooks/useUsers';
import { useThemeStore } from '@/stores/theme.store';
import { useProjects } from '@/hooks/useProjects';
import {
  usePaymentPlan,
  usePaymentPlanQueries,
  useProjectPaymentPlans,
  usePaymentsByProject,
  useStageCheckout,
  useRecordCashPayment,
  useMyPaymentHistory,
  useVerifyPayment,
  type PaymentHistoryItem,
} from '@/hooks/usePayments';
import { useAuthStore } from '@/stores/auth.store';
import { Role, PaymentStageStatus } from '@/lib/constants';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { usePendingOcularFees, useUnpaidOcularFees } from '@/hooks/useAppointments';
import { isInitialPaymentVerified, resolvePaymentWorkflowStatus, resolveProjectWorkflowStatus, type WorkflowStatus } from '@/lib/workflow-status';
import { isProjectListingStage, PROJECT_STAGE_LABELS } from '@/lib/project-stage-filter';
import { PAYMENT_STAGE_FILTERS, paymentStageFilterFromUrl, paymentStageFilterOf } from '@/lib/payment-stage-filters';
import { PAYMENT_STATUS_FILTERS, PAYMENT_STATUS_FILTER_LABELS, paymentStatusFilterOf } from '@/lib/payment-status-filters';
import type { Project, ProjectPaymentDue } from '@/lib/types';
import { getProjectDisplaySiteAddress } from '@/lib/project-display';
import { summarizeProjectPaymentPlans } from '@/lib/project-payment-summary';
import { describeDeliveryFee } from '@/lib/delivery-fee';
import { useLatestBlueprint } from '@/hooks/useBlueprints';


import { CashierQueuePage } from './CashierQueuePage';
import { GcashPayment } from './components/GcashPayment';
import { OcularFeeQueuePage } from '../appointments/OcularFeeQueuePage';
import { CashCollectionsPage } from '../cash/CashCollectionsPage';
import { CASH_COLLECTIONS_TAB, canSeeCashCollections } from '@/lib/onsite-cash';

const formatCurrency = (v: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(v);

const PAYMENT_READY_PROJECT_STATUSES = new Set(['payment_pending', 'fabrication', 'completed']);
const PAYMENT_READY_ITEM_STATUSES = new Set(['payment_pending', 'fabrication', 'completed']);

// Same stages as the Projects page filters; the Payments chips group them (Billing is under Fabrication).
const getProjectStageStatus = (project: { status: string; items?: { status: string }[] }) =>
  resolveProjectWorkflowStatus({ project: project as unknown as Project }).stage;

type PaymentListStatus = 'not_billed' | 'loading' | 'unavailable' | 'payment_pending' | 'for_verification' | 'partially_paid' | 'paid';

type PaymentListProject = {
  _id: string;
  title: string;
  projectNumber?: string;
  customerName?: string;
  customerId?: string | { _id: string; firstName?: string; lastName?: string };
  serviceType?: string;
  siteAddress?: string;
  siteAddressStructured?: {
    street?: string;
    barangay?: string;
    city?: string;
    province?: string;
    zip?: string;
  };
  visitReportId?: string | {
    appointmentId?: string | {
      formattedAddress?: string;
      customerAddress?: string;
    };
    recommendedOcularAddress?: {
      formattedAddress?: string;
    };
  };
  status: string;
  items?: { _id: string; status: string; title?: string }[];
  paymentDue?: ProjectPaymentDue;
};

// Why a project with no payment plan yet still needs the customer (instead of "No Payment").
const getPaymentDueBadge = (project: PaymentListProject) => {
  if (project.paymentDue?.needsPlan) return { status: 'payment_pending', label: 'Choose Payment Plan' };
  if (project.paymentDue?.designFee) return { status: 'payment_pending', label: 'Shop Drawing Due' };
  if (project.paymentDue?.revisionFee) return { status: 'payment_pending', label: 'Revision Fee Due' };
  return null;
};

const getPaymentProjectCustomerName = (project: PaymentListProject) => {
  const explicitCustomerName = typeof project.customerName === 'string' ? project.customerName.trim() : '';
  if (explicitCustomerName) return explicitCustomerName;

  if (project.customerId && typeof project.customerId === 'object') {
    const firstName = project.customerId.firstName?.trim();
    const lastName = project.customerId.lastName?.trim();
    const populatedName = [firstName, lastName].filter(Boolean).join(' ').trim();
    if (populatedName) return populatedName;
  }

  return 'Customer';
};

const PAYMENT_STATUS_BADGES: Record<PaymentListStatus, { status: string; label: string }> = {
  // Same label and color the customer sees before any payment (resolvePaymentWorkflowStatus).
  not_billed: { status: 'no_payment', label: 'No Payment' },
  loading: { status: 'draft', label: 'Loading Payment Status' },
  unavailable: { status: 'declined', label: 'Payment Status Unavailable' },
  payment_pending: { status: 'payment_pending', label: 'Payment Pending' },
  for_verification: { status: 'proof_submitted', label: 'Awaiting Cashier Verification' },
  partially_paid: { status: 'approved', label: 'Partially Paid' },
  paid: { status: 'verified', label: 'Fully Paid' },
};

const formatStatusLabel = (status: string) =>
  status.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());

const formatProjectStageFilterLabel = (status: string) =>
  isProjectListingStage(status) ? PROJECT_STAGE_LABELS[status] : formatStatusLabel(status);

const derivePaymentListStatus = (plans: any[]): PaymentListStatus => {
  if (!plans.some((plan) => plan.stages?.length)) return 'not_billed';
  const status = resolvePaymentWorkflowStatus(plans);
  if (status.key === 'paid') return 'paid';
  if (status.key === 'payment_for_verification') return 'for_verification';
  if (['down_payment_paid', 'for_second_payment', 'partially_paid', 'for_final_payment'].includes(status.key)) return 'partially_paid';
  return 'payment_pending';
};

const getPaymentPlanTargets = (project: PaymentListProject) => {
  const paymentReadyItems = (project.items || []).filter((item) =>
    PAYMENT_READY_ITEM_STATUSES.has(String(item.status)),
  );

  if (paymentReadyItems.length > 0) {
    return paymentReadyItems.map((item) => ({
      projectId: String(project._id),
      projectItemId: String(item._id),
    }));
  }

  if (PAYMENT_READY_PROJECT_STATUSES.has(String(project.status))) {
    return [{ projectId: String(project._id) }];
  }

  return [];
};

/** A row's Payment Status badge; the Payment Status chips filter on the same badge (2026-12-07). */
const getPaymentBadge = (project: PaymentListProject, paymentStatus: PaymentListStatus, paymentDetail?: WorkflowStatus) =>
  paymentDetail
    ? { status: paymentDetail.key, label: paymentDetail.label }
    : getPaymentDueBadge(project) ?? PAYMENT_STATUS_BADGES[paymentStatus];

function PaymentProjectRow({
  project,
  paymentStatus,
  paymentDetail,
  initialPaymentVerified,
  onSelect,
}: {
  project: PaymentListProject;
  paymentStatus: PaymentListStatus;
  paymentDetail?: WorkflowStatus;
  initialPaymentVerified?: boolean;
  onSelect: (projectId: string) => void;
}) {
  const paymentBadge = getPaymentBadge(project, paymentStatus, paymentDetail);
  const projectWorkflow = resolveProjectWorkflowStatus({ project: project as unknown as Project, initialPaymentVerified });
  const projectStageBadge = { status: projectWorkflow.key, label: projectWorkflow.label };
  const siteAddress = getProjectDisplaySiteAddress(project);

  return (
    <button
      type="button"
      onClick={() => onSelect(String(project._id))}
      className="group w-full px-4 py-4 text-left transition-colors hover:bg-[color:var(--color-muted)]/70 sm:px-6"
    >
      <div className="sm:hidden flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[var(--color-card-foreground)]">{String(project.title)}</p>
          {project.projectNumber && (
            <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-[var(--text-metal-color)]">{project.projectNumber}</p>
          )}
          <p className="mt-0.5 truncate text-xs text-[var(--text-metal-color)]">
            {getPaymentProjectCustomerName(project)}
          </p>
          <p className="mt-0.5 truncate text-xs capitalize text-[var(--text-metal-color)]">
            {String(project.serviceType || '').replace(/_/g, ' ')}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusBadge status={projectStageBadge.status} label={projectStageBadge.label} />
          <StatusBadge status={paymentBadge.status} label={paymentBadge.label} />
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-metal-muted-color)] transition-colors group-hover:text-[var(--text-metal-color)]" />
      </div>
      <div className="hidden sm:grid sm:grid-cols-[1fr_140px_140px_150px_32px] gap-3 items-center">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--color-card-foreground)] group-hover:text-[var(--text-metal-color)] dark:group-hover:text-slate-200">{String(project.title)}</p>
          {project.projectNumber && (
            <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-[var(--text-metal-color)] dark:text-slate-300">{project.projectNumber}</p>
          )}
          <p className="mt-0.5 truncate text-xs text-[var(--text-metal-color)] dark:text-slate-300">
            {getPaymentProjectCustomerName(project)}
          </p>
          {siteAddress && (
            <p className="mt-0.5 truncate text-xs text-[var(--text-metal-color)] dark:text-slate-300">
              <MapPin className="inline h-3 w-3 mr-1" />
              {siteAddress}
            </p>
          )}
        </div>
        <p className="truncate text-xs capitalize text-[var(--text-metal-color)] dark:text-slate-300">
          {String(project.serviceType || '').replace(/_/g, ' ')}
        </p>
        <div className="flex justify-center">
          <StatusBadge status={projectStageBadge.status} label={projectStageBadge.label} />
        </div>
        <div className="flex justify-center">
          <StatusBadge status={paymentBadge.status} label={paymentBadge.label} />
        </div>
        <ChevronRight className="h-4 w-4 text-[var(--text-metal-muted-color)] group-hover:text-[var(--color-card-foreground)] transition-colors dark:group-hover:text-slate-100" />
      </div>
    </button>
  );
}

const HISTORY_GREEN_BADGE = 'border border-[#7aa18a] bg-[linear-gradient(180deg,#e1f1e6_0%,#c6e0cf_100%)] text-[#234b32] shadow-[inset_0_1px_0_rgba(255,255,255,0.62)] dark:border-emerald-600/50 dark:bg-[linear-gradient(180deg,rgba(39,84,59,0.9)_0%,rgba(24,53,38,0.92)_100%)] dark:text-emerald-100';

const HISTORY_AMBER_BADGE = 'border border-[#c49a62] bg-[linear-gradient(180deg,#f4e6d2_0%,#e5cfab_100%)] text-[#6d4b1f] shadow-[inset_0_1px_0_rgba(255,255,255,0.58)] dark:border-amber-600/50 dark:bg-[linear-gradient(180deg,rgba(102,70,24,0.92)_0%,rgba(67,45,16,0.92)_100%)] dark:text-amber-100';
const HISTORY_BLUE_BADGE = 'border border-[#7899b4] bg-[linear-gradient(180deg,#e0edf7_0%,#c7dced_100%)] text-[#274860] shadow-[inset_0_1px_0_rgba(255,255,255,0.58)] dark:border-blue-600/50 dark:bg-[linear-gradient(180deg,rgba(36,69,96,0.92)_0%,rgba(23,45,63,0.92)_100%)] dark:text-blue-100';
const HISTORY_RED_BADGE = 'border border-[#bf7d77] bg-[linear-gradient(180deg,#f6e2df_0%,#e6c4bf_100%)] text-[#6b2d28] shadow-[inset_0_1px_0_rgba(255,255,255,0.58)] dark:border-red-600/50 dark:bg-[linear-gradient(180deg,rgba(100,45,41,0.92)_0%,rgba(69,29,26,0.92)_100%)] dark:text-red-100';

const historyStatusConfig: Record<string, { label: string; className: string }> = {
  verified: { label: 'Paid', className: HISTORY_GREEN_BADGE },
  // Newer records report paymentStatus 'paid' instead of status 'verified'; same meaning.
  paid: { label: 'Paid', className: HISTORY_GREEN_BADGE },
  approved: { label: 'Approved', className: HISTORY_GREEN_BADGE },
  pending: { label: 'Pending', className: HISTORY_AMBER_BADGE },
  proof_submitted: { label: 'Awaiting Cashier Verification', className: HISTORY_BLUE_BADGE },
  declined: { label: 'Declined', className: HISTORY_RED_BADGE },
  // Newer payment records (GCash flow) use these paymentStatus values; never show the raw word.
  pending_verification: { label: 'Awaiting Cashier Verification', className: HISTORY_BLUE_BADGE },
  rejected: { label: 'Rejected', className: HISTORY_RED_BADGE },
  unpaid: { label: 'Unpaid', className: HISTORY_AMBER_BADGE },
  cash_pending: { label: 'Unpaid', className: HISTORY_AMBER_BADGE },
};

export function PaymentsPage() {
  const { user } = useAuthStore();
  const isCustomer = user?.roles.includes(Role.CUSTOMER);
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedProjectItemId, setSelectedProjectItemId] = useState('');
  const [projectSearch, setProjectSearch] = useState('');
  // Cashier Pending Payments opens Fabrication (?stage=fabrication; the older ?stage=billing too);
  // keep legacy Needs Payment links working.
  const [projectStageFilter, setProjectStageFilter] = useState<string>(() => {
    const stage = paymentStageFilterFromUrl(searchParams.get('stage'));
    if (stage) return stage;
    return searchParams.get('filter') === 'due' ? 'due' : 'all';
  });
  // Second chip row (staff): the row's Payment Status badge, together with the stage chip (2026-12-07).
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');
  const [activeTab, setActiveTab] = useState('payments');


  // Customers get only payment-relevant projects, each with what is due now (server-filtered).
  const { data: projects } = useProjects(isCustomer ? { limit: '100', payment: 'relevant' } : { limit: '100' });
  const { data: plan, isLoading: planLoading } = usePaymentPlan(selectedProjectId, selectedProjectItemId);
  const { data: payments } = usePaymentsByProject(selectedProjectId, selectedProjectItemId);
  const stageCheckout = useStageCheckout();
  const [gcashStageId, setGcashStageId] = useState('');
  const recordCash = useRecordCashPayment();

  const [blockedAction, setBlockedAction] = useState<BlockedActionInfo | null>(null);

  const [cashDialog, setCashDialog] = useState<{ open: boolean; stageId: string; amount: number }>({
    open: false,
    stageId: '',
    amount: 0,
  });
  const [cashAmount, setCashAmount] = useState('');
  const cashAmountError = getCashPaymentAmountError(Number(cashAmount), cashDialog.amount);

  const location = useLocation();
  const isCashier = user?.roles.some((r: string) => [Role.CASHIER, Role.ADMIN].includes(r as Role));
  // Cash Collections (2026-12-07, was the Cash Flow page): Cashier, Admin and Sales Staff.
  const canSeeCash = canSeeCashCollections(user?.roles);
  const shouldHideAmount = user?.roles.some((r: string) => [Role.ADMIN, Role.APPOINTMENT_AGENT].includes(r as Role));
  const { data: unpaidOcularFees } = useUnpaidOcularFees();
  const { data: pendingOcularFees } = usePendingOcularFees(!!isCashier);
  const pendingOcularFeeCount = (pendingOcularFees ?? []).filter((appt) => (appt.ocularFee ?? 0) > 0).length;
  // Same rule as the dashboard count: an unpaid fee on a visit that is still open.
  const actionableOcularFees = useMemo(
    () => (unpaidOcularFees ?? []).filter((appt) =>
      (appt.ocularFee ?? 0) > 0 && !['cancelled', 'completed', 'no_show'].includes(String(appt.status))),
    [unpaidOcularFees],
  );

  const { resolvedTheme } = useThemeStore();
  const isDark = resolvedTheme === 'dark';
  const { data: savedSignature } = useSignature();
  const verifyMutation = useVerifyPayment();

  const [verifyId, setVerifyId] = useState('');
  const [signatureRequiredOpen, setSignatureRequiredOpen] = useState(false);

  const handleVerify = async () => {
    if (!savedSignature?.signatureKey) {
      toast.error('Set up your cashier signature in your profile before verifying payments');
      return;
    }
    try {
      setBlockedAction(null);
      await verifyMutation.mutateAsync({ id: verifyId, signatureKey: savedSignature.signatureKey });
      toast.success('Payment verified! The customer has been notified and the project will advance to the next stage.', { duration: 5000 });
      setVerifyId('');
    } catch (err) {
      setBlockedAction(resolveBlockedAction(err, '/help/payments/payment-stage-status-reference#overview'));
      toast.error(extractErrorMessage(err, 'Verification failed'));
    }
  };

  // Unified cross-project payment history (customer only)
  const { data: allHistory, isLoading: historyLoading } = useMyPaymentHistory();
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistoryPayment, setSelectedHistoryPayment] = useState<PaymentHistoryItem | null>(null);
  const planSummary = useMemo(() => {
    if (!plan?.stages?.length) {
      return { awaitingCount: 0, verifiedCount: 0, allVerified: false };
    }
    const awaitingCount = plan.stages.filter((stage) => stage.status === 'proof_submitted').length;
    const verifiedCount = plan.stages.filter((stage) => stage.status === PaymentStageStatus.VERIFIED).length;
    return {
      awaitingCount,
      verifiedCount,
      allVerified: verifiedCount === plan.stages.length,
    };
  }, [plan]);
  const selectedPlanTypeLabel = useMemo(() => {
    if (!plan?.stages?.length) return null;
    const inferredFull = plan.stages.length === 1 && Number(plan.stages[0]?.percentage || 0) === 100;
    const isFull = typeof plan.isPayInFull === 'boolean' ? plan.isPayInFull : inferredFull;
    return isFull ? 'Full Payment' : 'Installment';
  }, [plan]);

  const filteredHistory = useMemo(() => {
    if (!allHistory) return [];
    if (!historySearch.trim()) return allHistory;
    const query = historySearch.toLowerCase();
    return allHistory.filter((item) => {
      const searchStr = `${item.description} ${item.amount} ${item.status} ${item.method || ''} ${item.receiptNumber || ''} ${format(new Date(item.date), 'MMM d, yyyy h:mm a')}`.toLowerCase();
      return searchStr.includes(query);
    });
  }, [allHistory, historySearch]);

  // Auto-select project only from navigation state (e.g. "Go to Payments" button)
  const navigate = useNavigate();
  useEffect(() => {
    if (selectedProjectId) return;
    const state = location.state as { projectId?: string; projectItemId?: string };
    const stateProjectId = state?.projectId;
    if (stateProjectId) {
      setSelectedProjectId(stateProjectId);
      if (state.projectItemId) {
        setSelectedProjectItemId(state.projectItemId);
      }
      // Consume the state so it doesn't re-trigger when clearing the project selection
      navigate(location.pathname + location.search, { replace: true, state: {} });
    }
  }, [selectedProjectId, location.state, navigate, location.pathname, location.search]);
  
  const selectedProject = projects?.items?.find(
    (p) => String(p._id) === selectedProjectId,
  );
  // Payment status once the selected project has a plan; its project status before that.
  const selectedStatusBadge = plan?.stages?.length
    ? resolvePaymentWorkflowStatus([plan])
    : selectedProject ? resolveProjectWorkflowStatus({ project: selectedProject as unknown as Project }) : null;
  // Delivery / mobilization is billed once per project, on the first item's quotation.
  const deliveryBlueprintItemId = selectedProject?.items?.[0]?._id ? String(selectedProject.items[0]._id) : undefined;
  const { data: deliveryBlueprint } = useLatestBlueprint(plan ? selectedProjectId : '', deliveryBlueprintItemId);
  const planDeliveryFee = deliveryBlueprint?.quotation?.deliveryFee;
  const selectedProjectItemIds = useMemo(
    () => (selectedProject?.items || []).map((item) => String(item._id)),
    [selectedProject?.items],
  );
  const selectedProjectPlanQueries = useProjectPaymentPlans(selectedProjectId, selectedProjectItemIds);
  const selectedProjectPlansLoading = selectedProjectPlanQueries.some((query) => query.isLoading);
  const selectedProjectPaymentSummary = useMemo(() => summarizeProjectPaymentPlans(
    (selectedProject?.items || []).map((item, index) => ({
      id: String(item._id),
      label: String(item.title || `Item ${index + 1}`),
    })),
    selectedProjectPlanQueries.map((query) => query.data),
  ), [selectedProject?.items, selectedProjectPlanQueries]);
  // A multi-item project is paid once: one combined plan with no projectItemId, shared by every item.
  const hasCombinedPlan = selectedProjectPlanQueries.some((query) => query.data && !query.data.projectItemId);
  const paymentReadyItems = useMemo(() => (
    (selectedProject?.items || []).filter((_item, index) => Boolean(selectedProjectPlanQueries[index]?.data))
  ), [selectedProject?.items, selectedProjectPlanQueries]);
  // Auto-select the first item that actually has a payment plan when a project is selected.
  useEffect(() => {
    const items = selectedProject?.items;
    if (selectedProjectId && items && items.length > 0) {
      if (selectedProjectPlansLoading) return;
      if (paymentReadyItems.length === 0) {
        setSelectedProjectItemId('');
        return;
      }
      if (!selectedProjectItemId || !paymentReadyItems.find(i => String(i._id) === selectedProjectItemId)) {
        setSelectedProjectItemId(String(paymentReadyItems[0]?._id || ''));
      }
    } else if (selectedProjectId) {
      // Keep it empty for project-level plans
      setSelectedProjectItemId('');
    }
  }, [selectedProjectId, selectedProject, selectedProjectItemId, paymentReadyItems, selectedProjectPlansLoading]);

  // Handle ?tab= query param for deep linking
  useEffect(() => {
    const tab = searchParams.get('tab');
    const cashTab = tab === CASH_COLLECTIONS_TAB && canSeeCash;
    if (tab && (['payments', 'cashier-queue', 'ocular-fees'].includes(tab) || cashTab)) {
      setActiveTab(tab);
      // If we switched to a tab, clear project selection to show the tab content
      if (tab !== 'payments') {
        setSelectedProjectId('');
      }
    }
  }, [searchParams, canSeeCash]);

  // A tab click goes in the URL (2026-12-07): a refresh or Back stays on that tab, and the
  // Cash Collections filters (status, page, discrepancy) do not follow into another tab.
  const selectTab = (tab: string) => {
    setActiveTab(tab);
    setSearchParams({ tab }, { replace: true });
  };

  // Detect ?paid=1 redirect from PayMongo checkout
  useEffect(() => {
    if (searchParams.get('paid') === '1') {
      toast.success(
        'Payment received! The cashier will verify it shortly. Your payment status will update automatically.',
        { duration: 6000 },
      );
      setSearchParams({}, { replace: true });
    } else if (searchParams.get('cancelled') === '1') {
      toast('Payment was cancelled. You can try again anytime.', { icon: '↩️', duration: 4000 });
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // The server already limits a customer's list to payment-relevant projects (payment=relevant).
  const basePaymentProjects = useMemo(() => projects?.items ?? [], [projects]);

  const paymentPlanTargets = useMemo(
    () => basePaymentProjects.flatMap((project) => getPaymentPlanTargets(project as PaymentListProject)),
    [basePaymentProjects],
  );
  const paymentPlanQueries = usePaymentPlanQueries(paymentPlanTargets);

  const paymentStatusByProject = useMemo(() => {
    const plansByProject = new Map<string, any[]>();
    const loadingProjects = new Set<string>();
    const failedProjects = new Set<string>();

    paymentPlanTargets.forEach((target, index) => {
      if (paymentPlanQueries[index]?.isPending) loadingProjects.add(target.projectId);
      if (paymentPlanQueries[index]?.isError) failedProjects.add(target.projectId);
      const plan = paymentPlanQueries[index]?.data;
      if (!plan) return;
      const existing = plansByProject.get(target.projectId) || [];
      plansByProject.set(target.projectId, [...existing, plan]);
    });

    return new Map(
      basePaymentProjects.map((project) => {
        const projectId = String(project._id);
        const plans = plansByProject.get(projectId) || [];
        let status: PaymentListStatus = derivePaymentListStatus(plans);
        if (failedProjects.has(projectId)) status = 'unavailable';
        if (loadingProjects.has(projectId)) status = 'loading';
        const detail = ['not_billed', 'unavailable', 'loading'].includes(status) ? undefined : resolvePaymentWorkflowStatus(plans);
        return [projectId, { bucket: status, detail, initialPaymentVerified: isInitialPaymentVerified(plans) }];
      }),
    );
  }, [basePaymentProjects, paymentPlanQueries, paymentPlanTargets]);
  const getEffectiveProjectStageStatus = (project: PaymentListProject) =>
    paymentStageFilterOf(getProjectStageStatus(project), paymentStatusByProject.get(String(project._id))?.bucket);

  // Filtered project list for table view
  const filteredProjects = useMemo(() => {
    let items = basePaymentProjects;
    if (projectStageFilter === 'due') {
      // Same rule as the dashboard "Pending Payments" count.
      items = items.filter((p) => Boolean(p.paymentDue?.needsPayment));
    } else if (projectStageFilter !== 'all') {
      items = items.filter((p) => getEffectiveProjectStageStatus(p) === projectStageFilter);
    }
    if (!isCustomer && paymentStatusFilter !== 'all') {
      items = items.filter((p) => {
        const entry = paymentStatusByProject.get(String(p._id));
        return paymentStatusFilterOf(getPaymentBadge(p as PaymentListProject, entry?.bucket || 'not_billed', entry?.detail).status) === paymentStatusFilter;
      });
    }
    if (projectSearch.trim()) {
      const q = projectSearch.toLowerCase();
      items = items.filter((p) =>
        String(p.title).toLowerCase().includes(q) ||
        getPaymentProjectCustomerName(p as PaymentListProject).toLowerCase().includes(q) ||
        String(p.serviceType || '').toLowerCase().includes(q) ||
        String(p.siteAddress || '').toLowerCase().includes(q)
      );
    }
    return items;
  }, [basePaymentProjects, projectStageFilter, paymentStatusFilter, isCustomer, paymentStatusByProject, projectSearch]);
  const filtersActive = projectStageFilter !== 'all' || (!isCustomer && paymentStatusFilter !== 'all');




  const handleQrCheckout = async (stageId: string) => {
    try {
      setBlockedAction(null);
      const result = await stageCheckout.mutateAsync(stageId);
      window.open(result.checkoutUrl, '_blank');
      toast.success(
        'QR checkout opened in a new tab. Complete payment there — this page will update automatically once verified.',
        { duration: 6000 },
      );
    } catch (err) {
      setBlockedAction(resolveBlockedAction(err, '/help/payments/payment-stage-status-reference#overview'));
      toast.error(extractErrorMessage(err, 'Failed to create checkout session'));
    }
  };

  const handleRecordCash = async () => {
    const amount = Number(cashAmount);
    if (cashAmountError) {
      toast.error(cashAmountError);
      return;
    }
    try {
      setBlockedAction(null);
      const result = await recordCash.mutateAsync({
        stageId: cashDialog.stageId,
        amountPaid: amount,
      });
      toast.success(`Cash recorded! Receipt: ${result.receiptNumber}`);
      setCashDialog({ open: false, stageId: '', amount: 0 });
      setCashAmount('');
    } catch (err) {
      setBlockedAction(resolveBlockedAction(err, '/help/payments/payment-stage-status-reference#overview'));
      toast.error(extractErrorMessage(err, 'Failed to record cash payment'));
    }
  };

  return (
    <div className="space-y-5">
      {blockedAction && (
        <BlockedActionPrompt
          title={blockedAction.title}
          reason={blockedAction.reason}
          actionLabel={blockedAction.actionLabel}
          actionPath={blockedAction.actionPath}
        />
      )}

      {isCustomer && !selectedProjectId && (
        <WorkspacePageHeader
          eyebrow="Payments"
          title={<>Track <em>payments</em> with confidence.</>}
          description="Review project payment stages, receipts, and actions that may be needed to keep work moving."
          image="/landing/hero/hero-stainless-railing-bg.jpg"
        />
      )}

      {/* ═══════════════════════════════════════════════════════
          LEVEL 1 — PROJECT LIST VIEW (no project selected)
          ═══════════════════════════════════════════════════════ */}
      {!selectedProjectId ? (
        <>
          {/* ── Tab Bar ── */}
          {(() => {
            const availableTabs = [
              { key: 'payments', label: 'Payments', show: true },
              { key: 'cashier-queue', label: 'Cashier Queue', show: !!isCashier },
              { key: 'ocular-fees', label: pendingOcularFeeCount ? `Ocular Fees (${pendingOcularFeeCount})` : 'Ocular Fees', show: !!isCashier },
              { key: 'design-fees', label: 'Project Fees', show: !!isCashier },
              { key: CASH_COLLECTIONS_TAB, label: 'Cash Collections', show: canSeeCash },
            ].filter((tab) => tab.show);

            if (availableTabs.length <= 1) return null;

            return (
              <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-[color:var(--color-border)]/60 bg-[color:var(--color-muted)]/40 p-1">
                {availableTabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => selectTab(tab.key)}
                    aria-pressed={activeTab === tab.key}
                    className={`whitespace-nowrap rounded-lg border px-4 py-2 text-sm font-medium transition-all ${
                      activeTab === tab.key
                        // Active tab: the sidebar's gold (QA 2026-12-05).
                        ? 'border-[#f5b400]/60 bg-[#f5b400]/10 font-semibold text-[#ffd36b] shadow-sm'
                        : 'border-transparent text-[var(--text-metal-color)] hover:text-[var(--color-card-foreground)] hover:bg-[color:var(--color-card)]/50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            );
          })()}

          {/* ── TAB: Payments ── */}
          {activeTab === 'payments' && (
            <>
          {/* ── Projects Table ── */}
          <Card className="rounded-none overflow-hidden border-x-0 sm:rounded-xl sm:border-x">
            {/* Search + Filter bar */}
            <div className="px-4 pb-3 pt-4 sm:px-6">
              <CollectionToolbar
                title="Find a payment-ready project"
                description={isCustomer
                  ? 'Search by project details, then filter by project stage.'
                  : 'Search by project details, then filter by project stage and payment status.'}
                searchPlaceholder="Search projects"
                searchValue={projectSearch}
                onSearchChange={setProjectSearch}
                filters={[
                  { value: 'all', label: 'All Project Stages' },
                  ...(isCustomer ? [{ value: 'due', label: 'Needs Payment' }] : []),
                  // Fixed chips (2026-12-05), only the stages that need a payment (2026-12-07).
                  ...PAYMENT_STAGE_FILTERS.map((status) => ({
                    value: status,
                    label: formatProjectStageFilterLabel(status),
                  })),
                ]}
                activeFilter={projectStageFilter}
                onFilterChange={setProjectStageFilter}
                filterGroupLabel="Project stage filters"
                footer={isCustomer ? undefined : (
                  <FilterChipGroup
                    filters={[
                      { value: 'all', label: 'All Payment Statuses' },
                      ...PAYMENT_STATUS_FILTERS.map((status) => ({ value: status, label: PAYMENT_STATUS_FILTER_LABELS[status] })),
                    ]}
                    activeFilter={paymentStatusFilter}
                    onFilterChange={setPaymentStatusFilter}
                    label="Payment status filters"
                  />
                )}
              />
            </div>

            {/* Customer ocular fee action list */}
            {isCustomer && actionableOcularFees.length > 0 && (
              <div className="mx-4 mb-3 rounded-xl border border-amber-300/45 bg-amber-500/8 p-3 sm:mx-6">
                <div className="mb-2 flex items-center gap-2 text-amber-200">
                  <AlertTriangle className="h-4 w-4" />
                  <p className="text-sm font-semibold">Unpaid Ocular Fees</p>
                </div>
                <p className="mb-3 text-xs text-amber-200/80">
                  Pay online now, or in cash or GCash to your sales staff during the ocular visit.
                </p>
                <div className="space-y-2">
                  {actionableOcularFees.map((appt) => (
                    <div
                      key={String(appt._id)}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[color:var(--color-border)]/70 bg-[color:var(--color-muted)]/45 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[var(--color-card-foreground)]">
                          {format(new Date(appt.date), 'MMM d, yyyy')}
                        </p>
                        {appt.address && (
                          <p className="flex items-center gap-1 truncate text-xs text-[var(--text-metal-color)]">
                            <MapPin className="h-3 w-3 shrink-0" />
                            {appt.address}
                          </p>
                        )}
                        <p className="mt-0.5 text-sm font-bold text-[var(--color-card-foreground)]">
                          {formatCurrency(appt.ocularFee ?? 0)}
                        </p>
                      </div>
                      <Button
                        asChild
                        size="sm"
                        className="h-10 shrink-0 rounded-lg border border-emerald-300/60 bg-emerald-500 px-4 text-sm font-semibold text-white shadow-[0_12px_28px_rgba(16,185,129,0.22)] transition-colors hover:border-emerald-200 hover:bg-emerald-400 dark:border-emerald-300/45 dark:bg-emerald-500 dark:text-white dark:hover:bg-emerald-400"
                      >
                        <Link to={`/appointments/${appt._id}/pay-ocular-fee`}>
                          <CreditCard className="mr-2 h-4 w-4" />
                          {appt.ocularFeeStatus === 'declined' ? 'Pay Again' : 'Pay Ocular Fee'}
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Desktop table header */}
            <div className="hidden gap-3 border-b border-[color:var(--color-border)] px-6 pb-2 text-xs font-medium uppercase tracking-wider text-[var(--text-metal-color)] sm:grid sm:grid-cols-[1fr_140px_140px_150px_32px]">
              <span>Project</span>
              <span>Service</span>
              <span className="text-center">Project Stage</span>
              <span className="text-center">Payment Status</span>
              <span />
            </div>

            {/* Table body */}
            <div className="divide-y divide-[color:var(--color-border)]">
              {filteredProjects.length > 0 ? (
                filteredProjects.map((p) => (
                  <PaymentProjectRow
                    key={String(p._id)}
                    project={p as PaymentListProject}
                    paymentStatus={paymentStatusByProject.get(String(p._id))?.bucket || 'not_billed'}
                    paymentDetail={paymentStatusByProject.get(String(p._id))?.detail}
                    initialPaymentVerified={paymentStatusByProject.get(String(p._id))?.initialPaymentVerified}
                    onSelect={setSelectedProjectId}
                  />
                ))
              ) : (
                <div className="p-4">
                  <EmptyState
                    icon={<CreditCard className="h-6 w-6" />}
                    title={projectSearch || filtersActive ? 'No matching projects' : 'No projects found'}
                    description={projectSearch || filtersActive
                      ? (isCustomer ? 'Try adjusting the search terms or project stage filter.' : 'Try adjusting the search terms or filters.')
                      : 'Projects with payment plans will appear here once payment-ready work is created.'}
                    className="border-0 bg-transparent py-10 shadow-none"
                  />
                </div>
              )}
            </div>
          </Card>

          {/* ── Unified Payment History (Customer only) ── */}
          {isCustomer && (
            <Card className="rounded-none overflow-hidden border-x-0 sm:rounded-xl sm:border-x">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6">
                <CardTitle className="flex items-center gap-2 text-base text-[var(--color-card-foreground)]">
                  <Receipt className="h-4 w-4 text-[var(--text-metal-color)]" />
                  All Payments
                </CardTitle>
                <div className="relative w-full sm:w-56">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-metal-color)]" />
                  <Input
                    placeholder="Search payments..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="h-8 rounded-lg pl-8 text-xs"
                  />
                </div>
              </CardHeader>

              {/* Desktop header */}
              {!historyLoading && filteredHistory.length > 0 && (
                <div className="hidden gap-3 border-b border-[color:var(--color-border)] px-6 pb-2 text-xs font-medium uppercase tracking-wider text-[var(--text-metal-color)] sm:grid sm:grid-cols-[1fr_100px_100px]">
                  <span>Description</span>
                  <span className="text-right">Amount</span>
                  <span className="text-center">Status</span>
                </div>
              )}

              <CardContent className="p-0">
                {historyLoading && (
                  <div className="divide-y divide-[color:var(--color-border)]">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="px-4 sm:px-6 py-3">
                        <Skeleton className="h-10 w-full rounded-lg" />
                      </div>
                    ))}
                  </div>
                )}

                {!historyLoading && filteredHistory.length === 0 && (
                  <div className="p-4">
                    <EmptyState
                      icon={<Receipt className="h-6 w-6" />}
                      title={historySearch ? 'No results found' : 'No payments yet'}
                      description={historySearch
                        ? 'Try adjusting the keywords used in your payment history search.'
                        : 'Your payment history will appear here after your first verified payment.'}
                      className="border-0 bg-transparent py-10 shadow-none"
                    />
                  </div>
                )}

                {!historyLoading && filteredHistory.length > 0 && (
                  <div className="divide-y divide-[color:var(--color-border)]">
                    {filteredHistory.map((item) => {
                      const cfg = historyStatusConfig[item.status] ?? {
                        label: item.status,
                        className: 'bg-gray-100 text-gray-700',
                      };
                      const isOcular = item.type === 'ocular_fee';

                      return (
                        <button
                          type="button"
                          key={item._id}
                          onClick={() => setSelectedHistoryPayment(item)}
                          className="group w-full px-4 py-3 text-left transition-colors hover:bg-[color:var(--color-muted)]/70 sm:px-6"
                        >
                          {/* Mobile */}
                          <div className="sm:hidden flex items-center gap-3">
                            <div className="silver-sheen flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#2b3138] shadow-[inset_0_1px_0_rgba(255,255,255,0.68),0_8px_18px_rgba(18,22,27,0.1)]">
                              {isOcular ? <MapPin className="h-4 w-4 text-[#a36c32]" /> : <CreditCard className="h-4 w-4 text-[#546474]" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-[var(--color-card-foreground)]">{item.description}</p>
                              <p className="text-xs text-[var(--text-metal-color)]">{format(new Date(item.date), 'MMM d, yyyy')}</p>
                            </div>
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span className="text-sm font-bold text-[var(--color-card-foreground)]">{formatCurrency(item.amount)}</span>
                              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${cfg.className}`}>
                                {cfg.label}
                              </span>
                            </div>
                          </div>
                          {/* Desktop */}
                          <div className="hidden sm:grid sm:grid-cols-[1fr_100px_100px] gap-3 items-center">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="silver-sheen flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#2b3138] shadow-[inset_0_1px_0_rgba(255,255,255,0.68),0_8px_18px_rgba(18,22,27,0.1)]">
                                {isOcular ? <MapPin className="h-4 w-4 text-[#a36c32]" /> : <CreditCard className="h-4 w-4 text-[#546474]" />}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[var(--color-card-foreground)] truncate">{item.description}</p>
                                <p className="text-xs text-[var(--text-metal-muted-color)]">{format(new Date(item.date), 'MMM d, yyyy')}</p>
                              </div>
                            </div>
                            <span className="text-sm font-bold text-[var(--color-card-foreground)] text-right">{formatCurrency(item.amount)}</span>
                            <div className="flex justify-center">
                              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${cfg.className}`}>
                                {cfg.label}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
            </>
          )}

          {/* ── TAB: Cashier Queue ── */}
          {activeTab === 'cashier-queue' && isCashier && (
            <CashierQueuePage />
          )}

          {/* ── TAB: Ocular Fees ── */}
          {activeTab === 'ocular-fees' && isCashier && (
            <OcularFeeQueuePage isEmbedded />
          )}

          {/* ── TAB: Design Fees ── */}
          {activeTab === 'design-fees' && isCashier && (
            <DesignFeeQueue />
          )}

          {/* ── TAB: Cash Collections (was the Cash Flow page) ── */}
          {activeTab === CASH_COLLECTIONS_TAB && canSeeCash && (
            <CashCollectionsPage />
          )}


        </>
      ) : (
        /* ═══════════════════════════════════════════════════════
           LEVEL 2 — PROJECT DETAIL VIEW (project selected)
           ═══════════════════════════════════════════════════════ */
        <>
          {/* Header with back button */}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              className="metal-pill h-8 px-2 text-[#616a74] dark:text-slate-300 hover:text-[#171b21] dark:hover:text-white rounded-lg shrink-0"
              onClick={() => {
                setSelectedProjectId('');
                setSelectedProjectItemId('');
              }}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-[var(--color-card-foreground)] truncate">
                {selectedProject ? String(selectedProject.title) : 'Payments'}
              </h1>
              <p className="text-[var(--text-metal-color)] text-xs">
                {selectedProject?.projectNumber && (
                  <span className="font-mono font-semibold">{selectedProject.projectNumber} · </span>
                )}
                <span className="capitalize">
                  {selectedProject?.serviceType
                    ? String(selectedProject.serviceType).replace(/_/g, ' ')
                    : isCustomer ? 'Submit and track your payments' : 'View payment details'}
                </span>
              </p>
            </div>
            {selectedStatusBadge && (
              <StatusBadge status={selectedStatusBadge.key} label={selectedStatusBadge.label} />
            )}
            {selectedProjectId && (
              <Button asChild variant="outline" size="sm" className="ml-auto rounded-lg">
                <Link to={`/projects/${selectedProjectId}`}>
                  <FolderOpen className="mr-1.5 h-4 w-4" />
                  View Project
                </Link>
              </Button>
            )}
          </div>

          {selectedProjectId && (
            <DesignFeePanel projectId={selectedProjectId} isCustomer={Boolean(isCustomer)} canRecord={Boolean(isCashier)} />
          )}

          {selectedProject && isCashier && (selectedProject.ocularAppointmentId || selectedProject.appointmentId) && (
            <OcularFeeQueuePage
              isEmbedded
              // appointmentId comes back populated ({ _id, date, slotCode }) in the project list
              appointmentIds={[selectedProject.ocularAppointmentId, selectedProject.appointmentId]
                .map((ref) => (ref && typeof ref === 'object' ? (ref as { _id?: string })._id : ref))
                .filter((ref): ref is string => Boolean(ref))}
            />
          )}

          {selectedProject && !hasCombinedPlan && selectedProjectPaymentSummary.rows.length > 1 && (
            <Card className="rounded-none overflow-hidden border-x-0 sm:rounded-xl sm:border-x">
              <CardHeader className="px-4 sm:px-6">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <CardTitle className="text-base text-[#1d1d1f] dark:text-slate-100">Project Payment Summary</CardTitle>
                    <p className="mt-1 text-xs text-[var(--text-metal-muted-color)] dark:text-slate-400">
                      Every project item is shown, even when its payment plan is not ready.
                    </p>
                  </div>
                  {!selectedProjectPlansLoading && (
                    <div className="text-left sm:text-right">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
                        {selectedProjectPaymentSummary.hasAllPlans ? 'Combined Project Total' : 'Available Plans Total'}
                      </p>
                      <p className="text-lg font-semibold text-emerald-700 dark:text-emerald-300">
                        {shouldHideAmount ? 'Hidden for your role' : formatCurrency(selectedProjectPaymentSummary.combinedTotal)}
                      </p>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-2 px-4 sm:px-6">
                {selectedProjectPlansLoading ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">Loading all item payment plans…</p>
                ) : selectedProjectPaymentSummary.rows.map((row) => (
                  <div key={row.id} className="flex flex-col gap-1 rounded-xl border border-[color:var(--color-border)]/55 bg-slate-50 px-3.5 py-3 dark:bg-white/[0.04] sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-[var(--color-card-foreground)] dark:text-slate-100">{row.label}</p>
                      <p className={cn('text-xs', row.readiness === 'verified' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}>{row.readinessLabel}</p>
                    </div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {row.inCombinedPlan ? 'Included in combined plan' : row.totalAmount === undefined ? 'Amount unavailable' : shouldHideAmount ? '***' : formatCurrency(row.totalAmount)}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Item Selector (if multi-item) */}
          {(selectedProject?.items?.length || 0) > 1 && !hasCombinedPlan && (
            <div className="flex gap-2 mt-4 overflow-x-auto pb-1 no-scrollbar scroll-smooth">
              {(selectedProject?.items || []).map((item, index) => {
                const hasPlan = Boolean(selectedProjectPlanQueries[index]?.data);
                return (
                  <button
                    key={String(item._id)}
                    type="button"
                    disabled={!hasPlan}
                    onClick={() => hasPlan && setSelectedProjectItemId(String(item._id))}
                    className={cn(
                      "whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 border",
                      selectedProjectItemId === String(item._id)
                        ? "bg-[#171b21] text-white border-[#171b21] dark:bg-white dark:text-[#171b21] dark:border-white shadow-sm"
                        : hasPlan
                          ? "bg-white text-[#616a74] border-[#e9ecef] hover:bg-[#f8f9fa] dark:bg-slate-900/50 dark:text-slate-400 dark:border-slate-800 dark:hover:bg-slate-800"
                          : "cursor-not-allowed border-amber-200 bg-amber-50 text-amber-800 opacity-80 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      {item.title || `Item ${index + 1}`}
                      {!hasPlan && <span className="font-normal">· No plan</span>}
                      {item.status === 'payment_pending' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Detail content */}
          {planLoading || selectedProjectPlansLoading ? (
        <Card className="rounded-none overflow-hidden border-x-0 sm:rounded-xl sm:border-x">
          <CardContent className="p-4">
            <Skeleton className="h-32 w-full" />
          </CardContent>
        </Card>
      ) : !plan ? (
        isCustomer && selectedProject?.paymentDue?.needsPlan ? (
          <EmptyState
            icon={<CreditCard className="h-16 w-16" />}
            title="Choose your payment plan"
            description="Your blueprint and costing are approved. Choose full payment or installment to see your payment schedule."
            action={(
              <Button asChild>
                <Link to={`/projects/${selectedProjectId}/blueprint`}>Choose Payment Plan</Link>
              </Button>
            )}
          />
        ) : isCustomer && (selectedProject?.paymentDue?.designFee || selectedProject?.paymentDue?.revisionFee) ? null : (
          <EmptyState
            icon={<CreditCard className="h-16 w-16" />}
            title="No payment plan"
            description="A payment plan hasn't been created for this project yet."
          />
        )
      ) : (
        <>
          {/* ── Payment Status Banner ── */}
          {plan && (() => {
            if (planSummary.allVerified) return (
              <Card className="rounded-none -mx-3 border-x-0 border-[#98b49f] bg-[linear-gradient(180deg,rgba(238,246,241,0.92)_0%,rgba(220,234,222,0.86)_100%)] dark:border-emerald-800 dark:bg-emerald-900/30 sm:mx-0 sm:rounded-xl sm:border-x">
                <CardContent className="flex items-start gap-3 py-3 px-4">
                  <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-[#56715f] dark:text-emerald-300" />
                  <div>
                    <p className="text-sm font-semibold text-[#2f4737] dark:text-emerald-200">All Payments Complete</p>
                    <p className="mt-0.5 text-xs text-[#56715f] dark:text-emerald-300">All payment stages have been verified. Your project is fully paid.</p>
                  </div>
                </CardContent>
              </Card>
            );
            if (planSummary.awaitingCount > 0) return (
              <Card className="rounded-none -mx-3 border-x-0 border-[#8da4b8] bg-[linear-gradient(180deg,rgba(238,244,249,0.94)_0%,rgba(216,228,238,0.86)_100%)] dark:border-blue-800 dark:bg-blue-900/30 sm:mx-0 sm:rounded-xl sm:border-x">
                <CardContent className="flex items-start gap-3 py-3 px-4">
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#4f6679] dark:text-blue-300" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-[#324657] dark:text-blue-200">Payment Awaiting Verification</p>
                    <p className="mt-0.5 text-xs text-[#4f6679] dark:text-blue-300">
                      {isCashier
                        ? `${planSummary.awaitingCount} payment${planSummary.awaitingCount > 1 ? 's' : ''} need${planSummary.awaitingCount === 1 ? 's' : ''} your verification.`
                        : `${planSummary.awaitingCount} payment${planSummary.awaitingCount > 1 ? 's' : ''} received and awaiting cashier verification. This page updates automatically.`}
                    </p>
                  </div>
                  {isCashier && (
                    <Button 
                      size="sm" 
                      variant="ghost"
                      onClick={() => {
                        setSelectedProjectId('');
                        navigate('/payments?tab=cashier-queue');
                      }}
                      className="shrink-0 text-xs bg-[#1d1d1f] hover:bg-[#2c2c2e] hover:text-white text-white dark:bg-white dark:hover:bg-slate-200 dark:text-black dark:hover:text-black shadow-sm font-semibold h-8 !bg-none"
                    >
                      <CheckCircle className="mr-1.5 h-3.5 w-3.5" /> Go to Cashier Queue
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
            return null;
          })()}

          {/* ── Payment Plan (Table-style) ── */}
          <Card className="rounded-none overflow-hidden border-x-0 sm:rounded-xl sm:border-x">
            <CardHeader className="px-4 sm:px-6">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="text-base text-[#1d1d1f] dark:text-slate-100">Payment Plan</CardTitle>
                {selectedPlanTypeLabel && (
                  <span className="inline-flex items-center rounded-full border border-[color:var(--color-border)] bg-[color:var(--color-muted)]/70 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[var(--text-metal-color)] dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200">
                    {selectedPlanTypeLabel}
                  </span>
                )}
              </div>
              {planDeliveryFee && planDeliveryFee.amount > 0 && (!plan.projectItemId || String(plan.projectItemId) === deliveryBlueprintItemId) && (
                <p className="mt-1 text-xs text-[var(--text-metal-muted-color)] dark:text-slate-400">
                  Includes {describeDeliveryFee(planDeliveryFee)}: {shouldHideAmount ? '***' : formatCurrency(planDeliveryFee.amount)}
                </p>
              )}
            </CardHeader>

            {/* Desktop table header */}
            <div className="hidden sm:grid sm:grid-cols-[2fr_minmax(100px,1fr)_130px_160px] gap-3 px-6 pb-2 text-xs font-medium text-[var(--text-metal-muted-color)] uppercase tracking-wider border-b border-[color:var(--color-border)]">
              <span>Stage</span>
              <span className="text-right">Amount</span>
              <span className="text-center">Status</span>
              <span className="text-right">Actions</span>
              
            </div>

            <CardContent className="p-0">
              <div className="divide-y divide-[color:var(--color-border)]">
                {plan.stages.map((stage) => {
                  const isActivated = !!stage.activatedAt;
                  const isVerified = stage.status === PaymentStageStatus.VERIFIED;
                  const isProofSubmitted = stage.status === 'proof_submitted';
                  const isNotYetDue = !isActivated && !isVerified && !isProofSubmitted;
                  const isHeadsUp = !isActivated && !!stage.headsUpSentAt && !isVerified;
                  const daysSinceActivation = isActivated
                    ? differenceInDays(new Date(), new Date(stage.activatedAt!))
                    : 0;
                  const isOverdue = isActivated && daysSinceActivation >= 3 &&
                    (stage.status === PaymentStageStatus.PENDING || stage.status === PaymentStageStatus.DECLINED);
                  const canPay = !isVerified && !isProofSubmitted;
                  const gcashStageStatus = payments?.find((payment) => payment.stageId === stage.stageId)?.paymentStatus;
                  const isEarlyPay = canPay && !isActivated;

                  /* Timing badge */
                  const timingBadge = isOverdue ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:border-rose-400/40 dark:bg-rose-500/12 dark:text-rose-200">
                      <AlertTriangle className="h-3 w-3" /> Overdue ({daysSinceActivation}d)
                    </span>
                  ) : isActivated && !isVerified && !isProofSubmitted ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-400/40 dark:bg-amber-500/12 dark:text-amber-200">
                      <AlertCircle className="h-3 w-3" /> Due Now
                    </span>
                  ) : isHeadsUp ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#8da4b8] bg-[linear-gradient(180deg,#eef4f9_0%,#d8e4ee_100%)] px-2 py-0.5 text-[10px] font-medium text-[#4f6679]">
                      <Clock className="h-3 w-3" /> Coming Soon
                    </span>
                  ) : isNotYetDue ? (
                    <span className="metal-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium text-[#616a74]">
                      <Lock className="h-3 w-3" /> Not Yet Due
                    </span>
                  ) : null;

                  /* Action buttons */
                  const showPayButtons = isCustomer && canPay &&
                    (stage.status === PaymentStageStatus.PENDING || stage.status === PaymentStageStatus.DECLINED);
                  const isDeclined = stage.status === PaymentStageStatus.DECLINED;

                  // Find latest decline reason for this stage
                  const declineReason = isDeclined
                    ? payments?.filter(p => p.stageId === stage.stageId && p.status === 'declined')
                        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]?.declineReason
                    : undefined;

                  // Remaining balance for partial payments
                  const hasPartialPayment = !isVerified && (stage.amountPaid ?? 0) > 0 && (stage.remainingBalance ?? 0) > 0;
                  // Customers see one action per stage: pay, view their payment, Paid, or Locked.
                  const hasStagePayment = Boolean(payments?.some((payment) => String(payment.stageId) === String(stage.stageId)));
                  const customerStageNote = isCustomer && !showPayButtons && !hasStagePayment
                    ? (isVerified ? 'Paid' : 'Locked')
                    : null;
                  const viewPaymentButton = isCustomer && !showPayButtons && hasStagePayment && (
                    <Button size="sm" variant="outline" className="h-8 rounded-lg px-3 text-xs" onClick={() => setGcashStageId(String(stage.stageId))}>View Payment</Button>
                  );
                  
                  return (
                    <div
                      key={String(stage.stageId)}
                      className={cn(
                        'px-4 py-3.5 transition-colors sm:px-6',
                        isOverdue
                          ? 'border-l-4 border-l-rose-400 bg-rose-50/80 dark:border-l-rose-400/70 dark:bg-rose-950/18 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]'
                          : 'hover:bg-[color:var(--color-muted)]/70',
                      )}
                    >
                      {/* ─── Mobile layout ─── */}
                      <div className="sm:hidden space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[var(--color-card-foreground)]">{String(stage.label)}</p>
                            {(stage as any).description && (
                              <p className="text-xs text-[var(--text-metal-muted-color)] mt-0.5">{(stage as any).description}</p>
                            )}
                          </div>
                            <StatusBadge status={gcashStageStatus || String(stage.status)} />
                        </div>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-[var(--color-card-foreground)]">
                              {shouldHideAmount ? '***' : formatCurrency(Number(stage.amount))}{!shouldHideAmount && Number(stage.designFeeCredit) > 0 && <span className="block text-[10px] font-normal text-emerald-700 dark:text-emerald-300">{formatCurrency(Number(stage.amount) + Number(stage.designFeeCredit))} less {formatCurrency(Number(stage.designFeeCredit))} shop drawing</span>}
                            </p>
                            <span className="text-xs text-[var(--text-metal-muted-color)]">{String(stage.percentage)}%</span>
                          </div>
                          {timingBadge}
                        </div>
                        {isNotYetDue && (
                          <p className="text-xs text-[var(--text-metal-muted-color)]">
                            {isHeadsUp ? 'Payment will be due when fabrication advances.' : 'Waiting for fabrication milestone.'}
                          </p>
                        )}
                        {isDeclined && declineReason && (
                          <div className="rounded-lg border border-[#cb8b86] bg-[linear-gradient(180deg,#fbefed_0%,#efd7d4_100%)] px-3 py-2">
                            <p className="text-xs font-medium text-[#87544f]">Declined: {declineReason}</p>
                            <p className="mt-0.5 text-xs text-[#9a625c]">Please pay again via QR.</p>
                          </div>
                        )}
                        {hasPartialPayment && (
                          <div className="rounded-lg border border-[#c7aa7a] bg-[linear-gradient(180deg,#f8f0e5_0%,#ebdcc6_100%)] px-3 py-2">
                            <p className="text-xs font-medium text-[#7e6239]">
                              {formatCurrency(stage.remainingBalance!)} remaining after partial payment of {formatCurrency(stage.amountPaid!)}
                            </p>
                          </div>
                        )}
                        {showPayButtons && (
                          <div className="pt-1">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" className="w-full justify-between items-center rounded-lg h-9 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800">
                                  <span>Pay Now</span>
                                  <CreditCard className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-[calc(100vw-3rem)] sm:w-48 dark:bg-slate-900 dark:border-slate-800">
                                <DropdownMenuItem 
                                  onClick={() => handleQrCheckout(String(stage.stageId))}
                                  disabled={stageCheckout.isPending}
                                  className="cursor-pointer py-3 sm:py-2"
                                >
                                  <QrCode className="mr-2 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                  <span>{isEarlyPay ? 'Pay Early via QR' : 'Pay via QR'}</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem 
                                  onClick={() => setGcashStageId(String(stage.stageId))}
                                  className="cursor-pointer py-3 sm:py-2 text-amber-600 dark:text-amber-400"
                                >
                                  <CreditCard className="mr-2 h-4 w-4" />
                                  <span>GCash</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        )}
                        {isCashier && canPay && (stage.status === PaymentStageStatus.PENDING || stage.status === PaymentStageStatus.DECLINED) && (
                          <div className="pt-1">
                            <Button
                              size="sm"
                              variant="outline"
                              className="w-full justify-start rounded-lg h-9"
                              onClick={() =>
                                setCashDialog({
                                  open: true,
                                  stageId: String(stage.stageId),
                                  amount: Number(stage.remainingBalance ?? stage.amount),
                                })
                              }
                            >
                              <Banknote className="mr-2 h-4 w-4" /> Amount Received
                            </Button>
                          </div>
                        )}
                        {viewPaymentButton}
                        {customerStageNote && <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">{customerStageNote}</span>}
                        {isCashier && isProofSubmitted && (
                          <div className="pt-1">
                            <Button
                              size="sm"
                              asChild
                              className="w-full justify-start rounded-lg h-9"
                            >
                              <Link to="/payments?tab=cashier-queue">
                                <CheckCircle className="mr-2 h-4 w-4" /> Verify in Cashier Queue
                              </Link>
                            </Button>
                          </div>
                        )}
                      </div>

                      {/* ─── Desktop layout (table row) ─── */}
                      <div className="hidden sm:grid sm:grid-cols-[2fr_minmax(100px,1fr)_130px_160px] gap-3 items-center">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-[var(--color-card-foreground)] truncate">{String(stage.label)}</p>
                            {timingBadge}
                          </div>
                          {(stage as any).description && (
                            <p className="text-xs text-[var(--text-metal-muted-color)] mt-0.5 truncate">{(stage as any).description}</p>
                          )}
                          <p className="text-xs text-[var(--text-metal-muted-color)]">{String(stage.percentage)}%</p>
                          {isDeclined && declineReason && (
                            <p className="text-xs text-red-600 mt-1 truncate" title={declineReason}>
                              Declined: {declineReason}
                            </p>
                          )}
                          {hasPartialPayment && (
                            <p className="text-xs text-amber-600 mt-0.5">
                              {formatCurrency(stage.remainingBalance!)} remaining
                            </p>
                          )}
                        </div>
                        <p className="text-sm font-bold text-[var(--color-card-foreground)] text-right">
                          {shouldHideAmount ? '***' : formatCurrency(Number(stage.amount))}{!shouldHideAmount && Number(stage.designFeeCredit) > 0 && <span className="block text-[10px] font-normal text-emerald-700 dark:text-emerald-300">{formatCurrency(Number(stage.amount) + Number(stage.designFeeCredit))} less {formatCurrency(Number(stage.designFeeCredit))} shop drawing</span>}
                        </p>
                        <div className="flex justify-center">
                          <StatusBadge status={gcashStageStatus || String(stage.status)} />
                        </div>
                        <div className="flex justify-end gap-2">
                          {showPayButtons && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="prominent"
                                  size="sm"
                                  className="h-8 rounded-lg border border-emerald-300/70 !bg-emerald-600 !bg-none px-3 text-xs !text-white hover:!bg-emerald-500 dark:border-emerald-300/55 dark:!bg-emerald-500 dark:!text-slate-950 dark:hover:!bg-emerald-400"
                                >
                                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                                  Pay Now
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48 dark:bg-slate-900 dark:border-slate-800">
                                <DropdownMenuItem 
                                  onClick={() => handleQrCheckout(String(stage.stageId))}
                                  disabled={stageCheckout.isPending}
                                  className="cursor-pointer"
                                >
                                  <QrCode className="mr-2 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                  <span>{isEarlyPay ? 'Pay Early via QR' : 'Pay via QR'}</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem 
                                  onClick={() => setGcashStageId(String(stage.stageId))}
                                  className="cursor-pointer text-amber-600 dark:text-amber-400"
                                >
                                  <CreditCard className="mr-2 h-4 w-4" />
                                  <span>GCash</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}

                          {isCashier && canPay && (stage.status === PaymentStageStatus.PENDING || stage.status === PaymentStageStatus.DECLINED) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 rounded-lg text-xs bg-white text-black hover:text-black hover:bg-slate-50 border-slate-200 dark:bg-white dark:text-black dark:hover:text-black dark:hover:bg-slate-100 shadow-sm font-semibold !bg-none"
                              onClick={() =>
                                setCashDialog({
                                  open: true,
                                  stageId: String(stage.stageId),
                                  amount: Number(stage.remainingBalance ?? stage.amount),
                                })
                              }
                            >
                              <Banknote className="mr-1.5 h-3.5 w-3.5" /> Amount Received
                            </Button>
                          )}

                          {viewPaymentButton}
                          {isCashier && isProofSubmitted && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (!savedSignature?.signatureKey) {
                                  setSignatureRequiredOpen(true);
                                  return;
                                }
                                const payment = payments?.find(p => String(p.stageId) === String(stage.stageId) && ['proof_submitted'].includes(String(p.status)));
                                if (payment) {
                                  setVerifyId(String(payment._id));
                                } else {
                                  toast.error('No pending payment found for this stage.');
                                }
                              }}
                              className="h-8 rounded-lg text-xs bg-[linear-gradient(180deg,#15803d_0%,#166534_100%)] hover:bg-[linear-gradient(180deg,#16a34a_0%,#15803d_100%)] text-white hover:text-white dark:bg-[linear-gradient(180deg,#4ade80_0%,#22c55e_100%)] dark:hover:bg-[linear-gradient(180deg,#86efac_0%,#4ade80_100%)] dark:text-emerald-950 dark:hover:text-emerald-900 border border-emerald-700 dark:border-emerald-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_rgba(21,128,61,0.2)] font-semibold px-3 transition-all"
                            >
                              <CheckCircle className="mr-1.5 h-3.5 w-3.5" /> Verify Payment
                            </Button>
                          )}

                          {customerStageNote && (
                            <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">{customerStageNote}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* ── Per-project Payment History (Table-style) ── */}
          {payments && payments.length > 0 && (
            <Card className="rounded-none overflow-hidden border-x-0 sm:rounded-xl sm:border-x">
              <CardHeader className="px-4 sm:px-6">
                <CardTitle className="text-base text-[var(--color-card-foreground)]">Payment History</CardTitle>
              </CardHeader>

              {/* Desktop header */}
              <div className="hidden sm:grid sm:grid-cols-[1fr_100px_100px] gap-3 px-6 pb-2 text-xs font-medium text-[var(--text-metal-muted-color)] uppercase tracking-wider border-b border-[color:var(--color-border)]">
                <span>Details</span>
                <span className="text-right">Amount</span>
                <span className="text-center">Status</span>
              </div>

              <CardContent className="p-0">
                <div className="divide-y divide-[color:var(--color-border)]">
                  {payments.map((p) => (
                    <button
                      key={String(p._id)}
                      type="button"
                      onClick={() => {
                        // We need to map the project-payment to a PaymentHistoryItem format
                        const historyItem: PaymentHistoryItem = {
                          _id: String(p._id),
                          type: 'project_payment',
                          amount: Number(p.amountPaid),
                          status: (p.paymentStatus || p.status) as any,
                          date: p.createdAt ? String(p.createdAt) : new Date().toISOString(),
                          description: `${String(p.method || '').replace('_', ' ')} for ${selectedProject?.title || 'Project'}`,
                          method: p.method,
                          receiptNumber: p.receiptNumber,
                          receiptKey: p.receiptKey,
                          referenceNumber: p.referenceNumber,
                          proofKey: p.proofKey,
                          declineReason: p.declineReason,
                        };
                        setSelectedHistoryPayment(historyItem);
                      }}
                      className="group w-full px-4 py-3 text-left transition-colors hover:bg-[color:var(--color-muted)]/70 sm:px-6"
                    >
                      {/* Mobile */}
                      <div className="sm:hidden">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-[var(--color-card-foreground)]">
                              {shouldHideAmount ? '***' : formatCurrency(Number(p.amountPaid))}
                            </p>
                            <p className="text-xs text-[var(--text-metal-color)] capitalize mt-0.5">
                              {String(p.method || '').replace('_', ' ')}
                              {p.receiptNumber && ` · ${String(p.receiptNumber)}`}
                            </p>
                            {p.referenceNumber && (
                              <p className="text-xs text-[#86868b] font-mono mt-0.5">Ref: {String(p.referenceNumber)}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <StatusBadge status={String(p.paymentStatus || p.status)} />
                          </div>
                        </div>
                        <p className="text-xs text-[var(--text-metal-muted-color)] mt-1">
                          {p.createdAt ? format(new Date(String(p.createdAt)), 'MMM d, yyyy') : ''}
                        </p>
                        {p.declineReason && (
                          <p className="text-xs text-red-500 mt-1">Declined: {String(p.declineReason)}</p>
                        )}
                      </div>
                      {/* Desktop */}
                      <div className="hidden sm:grid sm:grid-cols-[1fr_100px_100px] gap-3 items-center">
                        <div className="min-w-0">
                          <p className="text-sm text-[var(--color-card-foreground)] capitalize truncate group-hover:text-[var(--text-metal-color)] dark:group-hover:text-slate-200">
                            {String(p.method || '').replace('_', ' ')}
                            {p.receiptNumber && ` · ${String(p.receiptNumber)}`}
                          </p>
                          <p className="text-xs text-[var(--text-metal-muted-color)]">
                            {p.createdAt ? format(new Date(String(p.createdAt)), 'MMM d, yyyy') : ''}
                            {p.referenceNumber && ` · Ref: ${String(p.referenceNumber)}`}
                          </p>
                          {p.declineReason && (
                            <p className="text-xs text-red-500 mt-0.5">Declined: {String(p.declineReason)}</p>
                          )}
                        </div>
                        <p className="text-sm font-bold text-[var(--color-card-foreground)] text-right">
                          {shouldHideAmount ? '***' : formatCurrency(Number(p.amountPaid))}
                        </p>
                        <div className="flex justify-center">
                          <StatusBadge status={String(p.paymentStatus || p.status)} />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
        </>
      )}

      {/* Cash Recording Dialog (Cashier) */}
      <Dialog
        open={cashDialog.open}
        onOpenChange={(open) => {
          if (!open) {
            setCashDialog({ open: false, stageId: '', amount: 0 });
            setCashAmount('');
          }
        }}
      >
        <DialogContent className="metal-panel-strong min-w-0 w-[calc(100vw-2rem)] max-w-sm max-h-[90vh] overflow-y-auto rounded-2xl [&>*]:min-w-0">
          <DialogHeader>
            <DialogTitle className="text-[#1d1d1f] dark:text-slate-100">Record Cash Payment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-[#3a3a3e] text-[13px] font-medium">Amount Due</Label>
              <p className="text-lg font-bold text-[#4e6c5a]">
                {formatCurrency(cashDialog.amount)}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[#3a3a3e] text-[13px] font-medium">Amount Received</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={cashDialog.amount}
                value={cashAmount}
                onChange={(e) => setCashAmount(e.target.value)}
                aria-describedby="project-cash-amount-warning"
                aria-invalid={!!cashAmount.trim() && !!cashAmountError}
                placeholder="0.00"
                className="metal-input min-w-0 max-w-full h-11 border-[#93ad9d] focus:border-[#93ad9d] focus:ring-[#dceade]"
              />
              <CashAmountWarning amount={cashAmount} amountDue={cashDialog.amount} id="project-cash-amount-warning" />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-lg"
              onClick={() => {
                setCashDialog({ open: false, stageId: '', amount: 0 });
                setCashAmount('');
              }}
            >
              Cancel
            </Button>
            <Button
              className="rounded-lg"
              onClick={handleRecordCash}
              disabled={recordCash.isPending || !!cashAmountError}
            >
              Record Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!gcashStageId} onOpenChange={(open) => !open && setGcashStageId('')}>
        <DialogContent className="metal-panel-strong w-[calc(100vw-2rem)] max-w-5xl max-h-[90vh] min-w-0 overflow-y-auto rounded-2xl p-4 sm:p-6 [&>*]:min-w-0">
          <DialogHeader><DialogTitle>GCash Payment</DialogTitle></DialogHeader>
          {gcashStageId && <GcashPayment key={gcashStageId} target={{ stageId: gcashStageId }} />}
        </DialogContent>
      </Dialog>
      {/* Payment History Detail Modal */}
      <Dialog
        open={!!selectedHistoryPayment}
        onOpenChange={(open) => !open && setSelectedHistoryPayment(null)}
      >
        <DialogContent className="metal-panel-strong sm:max-w-md rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#1d1d1f] dark:text-slate-100">Payment Details</DialogTitle>
          </DialogHeader>

          {selectedHistoryPayment && (
            <div className="space-y-6 mt-2">
              {/* Amount & Status */}
              <div className="metal-panel flex flex-col items-center justify-center rounded-xl p-6">
                <span className="text-sm text-[#86868b] font-medium mb-1">Amount</span>
                <span className="text-3xl font-bold text-[#1d1d1f] dark:text-slate-100 mb-3">
                  {formatCurrency(selectedHistoryPayment.amount)}
                </span>
                <span
                  className={`inline-flex items-center justify-center rounded-full px-3 py-1 text-xs font-medium ${
                    historyStatusConfig[selectedHistoryPayment.status]?.className || 'bg-gray-100 text-gray-700'
                  }`}
                >
                  {historyStatusConfig[selectedHistoryPayment.status]?.label || selectedHistoryPayment.status}
                </span>
              </div>

              {/* An ocular fee the customer can still pay: online now, or in person at the visit. */}
              {selectedHistoryPayment.type === 'ocular_fee'
                && selectedHistoryPayment.bookingId
                && ['unpaid', 'rejected', 'pending', 'declined', 'cash_pending'].includes(selectedHistoryPayment.status) && (
                <div className="flex justify-center px-6">
                  <Button asChild className="w-full rounded-xl">
                    <Link to={`/appointments/${selectedHistoryPayment.bookingId}/pay-ocular-fee`}>
                      <CreditCard className="mr-2 h-4 w-4" />
                      {['rejected', 'declined'].includes(selectedHistoryPayment.status) ? 'Pay Again' : 'Pay Ocular Fee'}
                    </Link>
                  </Button>
                </div>
              )}

              {selectedHistoryPayment.status === 'verified' && selectedHistoryPayment.receiptKey && (
                <div className="flex justify-center px-6">
                  <Button
                    variant="outline"
                    className={
                      isDark
                        ? "w-full rounded-xl border-emerald-500/50 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300"
                        : "w-full rounded-xl border-[#93ad9d] text-[#4e6c5a] hover:bg-[linear-gradient(180deg,#eef6f1_0%,#dceade_100%)] hover:text-[#2f4737]"
                    }
                    onClick={async () => {
                      try {
                        const { data } = await api.get(`/payments/${selectedHistoryPayment._id}/receipt-url`);
                        window.open(data.data.url, '_blank');
                      } catch (err) {
                        toast.error(extractErrorMessage(err, 'Failed to get receipt'));
                      }
                    }}
                  >
                    <Download className="mr-2 h-4 w-4" /> Download Official Receipt
                  </Button>
                </div>
              )}

              {/* Details */}
              <div className="space-y-4 px-1">
                <div className="flex items-start gap-3">
                  <Tag className="h-4 w-4 text-[#86868b] mt-0.5" />
                  <div>
                    <p className="text-xs text-[#86868b] font-medium">Description</p>
                    <p className="text-sm font-medium text-[#1d1d1f] dark:text-slate-100 mt-0.5">{selectedHistoryPayment.description}</p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Calendar className="h-4 w-4 text-[#86868b] mt-0.5" />
                  <div>
                    <p className="text-xs text-[#86868b] font-medium">Date & Time</p>
                    <p className="text-sm font-medium text-[#1d1d1f] dark:text-slate-100 mt-0.5">
                      {format(new Date(selectedHistoryPayment.date), 'MMMM d, yyyy')} at{' '}
                      {format(new Date(selectedHistoryPayment.date), 'h:mm a')}
                    </p>
                  </div>
                </div>

                {selectedHistoryPayment.method && (
                  <div className="flex items-start gap-3">
                    <CreditCard className="h-4 w-4 text-[#86868b] mt-0.5" />
                    <div>
                      <p className="text-xs text-[#86868b] font-medium">Payment Method</p>
                      <p className="text-sm font-medium text-[#1d1d1f] dark:text-slate-100 mt-0.5 capitalize">
                        {selectedHistoryPayment.method.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                )}

                {selectedHistoryPayment.receiptNumber && (
                  <div className="flex items-start gap-3">
                    <Hash className="h-4 w-4 text-[#86868b] mt-0.5" />
                    <div>
                      <p className="text-xs text-[#86868b] font-medium">Receipt Number</p>
                      <p className="text-sm font-medium text-[#1d1d1f] dark:text-slate-100 mt-0.5">{selectedHistoryPayment.receiptNumber}</p>
                    </div>
                  </div>
                )}

                {/* The customer's own GCash receipt, to compare with the reference number (2026-12-01). */}
                {(selectedHistoryPayment.method === 'gcash' || selectedHistoryPayment.proofKey) && (
                  <div className="flex items-start gap-3">
                    <Receipt className="h-4 w-4 text-[#86868b] mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-2">
                      {selectedHistoryPayment.referenceNumber && (
                        <div>
                          <p className="text-xs text-[#86868b] font-medium">GCash Reference Number</p>
                          <p className="mt-0.5 break-all font-mono text-sm font-medium text-[#1d1d1f] dark:text-slate-100">{selectedHistoryPayment.referenceNumber}</p>
                        </div>
                      )}
                      <div className="space-y-1">
                        <p className="text-xs text-[#86868b] font-medium">GCash Receipt</p>
                        <SavedReceipt fileKey={selectedHistoryPayment.proofKey} label="Your GCash receipt" />
                      </div>
                    </div>
                  </div>
                )}

                {selectedHistoryPayment.status === 'declined' && selectedHistoryPayment.declineReason && (
                  <div className="mt-2 flex items-start gap-3 rounded-lg border border-[#cb8b86] bg-[linear-gradient(180deg,#fbefed_0%,#efd7d4_100%)] p-3">
                    <AlertCircle className="mt-0.5 h-4 w-4 text-[#87544f]" />
                    <div>
                      <p className="text-xs font-semibold text-[#87544f]">Decline Reason</p>
                      <p className="mt-0.5 text-xs text-[#9a625c]">{selectedHistoryPayment.declineReason}</p>
                    </div>
                  </div>
                )}
              </div>

            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Verify Confirm Dialog */}
      {(() => {
        const verifyPayment = payments?.find((p) => String(p._id) === verifyId);
        return (
          <ConfirmDialog
            open={!!verifyId}
            onOpenChange={(open) => {
              if (!open) setVerifyId('');
            }}
            title="Verify Payment"
            description="Review the details below, then confirm to mark this payment as verified. A receipt will be generated."
            confirmLabel="Verify Payment"
            isLoading={verifyMutation.isPending}
            onConfirm={handleVerify}
            confirmDisabled={!savedSignature?.signatureKey || verifyMutation.isPending}
            confirmClassName={isDark
              ? 'min-w-[8.5rem] border border-emerald-400/45 bg-[linear-gradient(180deg,rgba(34,197,94,0.94)_0%,rgba(21,128,61,0.98)_100%)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_14px_28px_rgba(6,78,59,0.3)] hover:bg-[linear-gradient(180deg,rgba(52,211,153,0.98)_0%,rgba(22,163,74,0.98)_100%)] disabled:opacity-50 dark:disabled:shadow-none'
              : 'min-w-[8.5rem] border border-emerald-400 bg-[linear-gradient(180deg,#22c55e_0%,#15803d_100%)] text-white hover:bg-[linear-gradient(180deg,#34d399_0%,#16a34a_100%)]'}
          >
            {verifyPayment && (
              <div className={`space-y-3 rounded-xl border p-4 text-sm ${isDark ? 'border-slate-700 bg-slate-900/70 text-slate-200' : 'border-[#e8e8ed] bg-[#f5f5f7]/50'}`}>
                <div className="flex justify-between">
                  <span className={isDark ? 'text-slate-400' : 'text-[#86868b]'}>Amount</span>
                  <span className={`font-bold ${isDark ? 'text-slate-100' : 'text-[#1d1d1f]'}`}>{formatCurrency(Number(verifyPayment.amountPaid))}</span>
                </div>
                <div className="flex justify-between">
                  <span className={isDark ? 'text-slate-400' : 'text-[#86868b]'}>Method</span>
                  <span className={`capitalize ${isDark ? 'text-slate-100' : 'text-[#1d1d1f]'}`}>{String(verifyPayment.method || '').replace('_', ' ')}</span>
                </div>
                {verifyPayment.referenceNumber && (
                  <div className="flex justify-between">
                    <span className={isDark ? 'text-slate-400' : 'text-[#86868b]'}>Reference</span>
                    <span className={`font-mono text-xs ${isDark ? 'text-slate-100' : 'text-[#1d1d1f]'}`}>{String(verifyPayment.referenceNumber)}</span>
                  </div>
                )}
                {String(verifyPayment.method) === 'qrph' && (
                  <div className={`mt-1 flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${isDark ? 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200' : 'border-emerald-100 bg-emerald-50 text-emerald-700'}`}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    This payment was confirmed by PayMongo
                  </div>
                )}

                <div className="space-y-2 rounded-lg border border-dashed border-[#d2d2d7] p-3 dark:border-slate-600">
                  <p className={`text-xs font-semibold uppercase tracking-wide ${isDark ? 'text-slate-300' : 'text-[#616a74]'}`}>
                    Cashier Signature
                  </p>
                  {savedSignature?.signatureKey ? (
                    <p className="text-xs text-emerald-600 dark:text-emerald-300">Your saved cashier signature will be used on the receipt.</p>
                  ) : (
                    <p className="text-xs text-destructive">
                      Set up your cashier signature in <Link to="/account/profile" className="underline">your profile</Link> before verifying payments.
                    </p>
                  )}
                </div>
              </div>
            )}
          </ConfirmDialog>
        );
      })()}

      <SignatureRequiredDialog open={signatureRequiredOpen} onOpenChange={setSignatureRequiredOpen} />
    </div>
  );
}
