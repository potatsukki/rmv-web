import type { Role, StaffAvailabilityStatus, AppointmentStatus } from './constants';

// ── Auth ──
export interface User {
  _id: string;
  customerNumber?: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  address?: string;
  addressData?: {
    id?: string;
    label?: string;
    street?: string;
    barangay?: string;
    city?: string;
    province?: string;
    zip?: string;
    country?: string;
    addressType?: 'personal' | 'business';
    lat?: number;
    lng?: number;
    formattedAddress?: string;
    isDefault?: boolean;
  };
  savedAddresses?: UserAddress[];
  roles: Role[];
  isEmailVerified: boolean;
  isActive: boolean;
  availabilityStatus?: StaffAvailabilityStatus;
  availabilityNote?: string;
  availabilityUpdatedAt?: string;
  mustChangePassword: boolean;
  twoFactorEnabled?: boolean;
  provider?: 'local' | 'google';
  firebaseUid?: string | null;
  photoURL?: string;
  notificationPreferences?: {
    appointment: boolean;
    payment: boolean;
    blueprint: boolean;
    fabrication: boolean;
    project: boolean;
    emailNotifications?: boolean;
  };
  themePreference?: 'light' | 'dark' | 'system';
  createdAt: string;
}

export interface UserAddress {
  id?: string;
  label?: string;
  street?: string;
  barangay?: string;
  city?: string;
  province?: string;
  zip?: string;
  country?: string;
  addressType?: 'personal' | 'business';
  lat?: number;
  lng?: number;
  formattedAddress?: string;
  isDefault?: boolean;
}

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  csrfToken: string | null;
}

export type FabricationWorkloadStatus = 'available' | 'busy' | 'on_leave' | 'unavailable';
/** Workshop load from lead / assistant work: free, finishing (all at Quality Check or later) or busy. */
export type FabricationTeamStatus = 'free' | 'finishing' | 'busy';

/** One item's place in the fabrication lifecycle (picker stepper). */
export interface FabricationWorkloadTrack {
  itemId: string | null;
  title: string | null;
  currentStage: string | null;
  stageIndex: number;
  stageCount: number;
  /** Fixed percent of the stage (QC = 75 on both lifecycles). */
  progressPercent?: number;
  /** An item without an update of its own: it reads the project-level update (counted once). */
  shared?: boolean;
}

/** One fabrication staff member and the projects they are currently on (engineer's and lead's pickers). */
export interface FabricationStaffWorkload {
  _id: string;
  firstName: string;
  lastName: string;
  availabilityNote?: string;
  workloadStatus: FabricationWorkloadStatus;
  activeProjectCount: number;
  activeProjects: Array<{
    _id: string;
    projectNumber?: string;
    title: string;
    status: string;
    deliveryType?: string | null;
    roles: Array<'lead' | 'assistant' | 'delivery_crew'>;
    /** Stage of the project's slowest part. */
    currentStage?: string | null;
    stageIndex?: number;
    stageCount?: number;
    progressPercent?: number;
    /** All items together (stage milestone %, QC = 75); 100 only when every item is Done. */
    averagePercent?: number;
    /** One lifecycle per item (or one project-level track when it has no items). */
    tracks?: FabricationWorkloadTrack[];
    /** Every item reached Quality Check or later (lifecycle only, 2026-12-04; no due date). */
    nearCompletion?: boolean;
    estimatedCompletionDate?: string | null;
  }>;
  /** When their lead / assistant projects are expected to finish (null if unknown or none). */
  freeAt?: string | null;
  lowestProgressPercent?: number;
  hasTeamProject?: boolean;
  teamStatus?: FabricationTeamStatus;
  /** The one lead / assistant project they are on now (one at a time), and how far it is overall. */
  currentProjectId?: string | null;
  progressPercent?: number | null;
  /** Upcoming delivery / installation days (YYYY-MM-DD) this person is on the crew for. */
  deliveryDates?: Array<{ projectId: string; projectNumber?: string; date: string }>;
  /**
   * Teams chosen before the start (QA 2026-11-30): never load. A paid one where they are the lead
   * waits for them and is their next project.
   */
  reservedProjects?: Array<{ _id: string; projectNumber?: string; title: string; role: 'lead' | 'assistant'; paid: boolean }>;
  hasPaidReservation?: boolean;
}

/** The workshop project a busy fabricator is on (stage of its slowest part, target finish). */
export interface FabricationQueueProject {
  projectId: string;
  projectNumber?: string;
  title?: string;
  currentStage: string | null;
  stageIndex: number;
  stageCount: number;
  /** All items together; 100 only when every item is Done. */
  progressPercent?: number;
  estimatedCompletionDate: string | null;
}

/** Where a project not started yet stands (GET /projects/:id/fabrication-queue, Engineer/Admin). */
export type FabricationQueueStatus =
  | { kind: 'none' }
  | {
    kind: 'general';
    /** 1 = the next free fabricator takes it. */
    position: number;
    total: number;
    nextFree: { staffId: string; name: string; canTakeNow: boolean; project: FabricationQueueProject | null } | null;
  }
  | {
    kind: 'reserved';
    paid: boolean;
    lead: { staffId: string; name: string; availability: 'available' | 'on_leave' | 'unavailable' | 'inactive' };
    /** Among the lead's paid reservations (1 = their next project); null while unpaid. */
    position: number | null;
    total: number;
    /** The lead's project still in the workshop that this one waits for. */
    blocking: FabricationQueueProject | null;
  };

/** Delivery / installation day set with the crew; it takes the crew's whole day. */
export interface DeliverySchedule {
  date: string; // YYYY-MM-DD Asia/Manila
  scheduledAt?: string;
  distanceKm?: number | null;
  travelDurationMinutes?: number | null;
}

export interface Session {
  _id: string;
  browser: string;
  os: string;
  device: string;
  location: string;
  ipAddress: string;
  isCurrent: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface LoginActivity {
  _id: string;
  browser: string;
  os: string;
  device: string;
  location: string;
  ipAddress: string;
  status: 'success' | 'failed';
  failReason?: string;
  createdAt: string;
}

export interface CustomerSiteDetails {
  serviceTypes?: string[];
  serviceType?: string;
  serviceTypeCustom?: string;
  measurementUnit?: string;
  lineItems?: LineItem[];
  siteConditions?: SiteConditions;
  materials?: string;
  finishes?: string;
  preferredDesign?: string;
  specifications?: ServiceSpecifications;
  customerRequirements?: string;
  notes?: string;
  photoKeys?: string[];
  videoKeys?: string[];
  sketchKeys?: string[];
  referenceImageKeys?: string[];
}

// ── Appointment ──
export interface SelectedDesignTemplate {
  id: string;
  name: string;
  imageUrl: string;
  serviceId: string;
  serviceLabel: string;
  serviceType: string;
}

/**
 * An ocular visit's schedule, computed by the server (scheduling/travel-time.ts): the web shows
 * these times as they are and never recomputes travel time.
 */
export interface OcularSchedule {
  travelMinutes: number;
  roundedTravelMinutes: number;
  /** "1 hr" */
  travelLabel: string;
  distanceKm: number | null;
  /** Traffic allowance per way (0 near the shop). */
  trafficMinutes: number;
  nearShop: boolean;
  prepMinutes: number;
  siteMinutes: number;
  /** "7:45 AM": start preparing at the shop. */
  prepFrom: string;
  /** "8:00 AM" */
  leaveAt: string;
  onSiteStart: string;
  onSiteEnd: string;
  /** "1:30 PM": back at the shop. */
  backAt: string;
  /** Back after 5:00 PM: a warning, not a block. */
  endsAfterWorkday: boolean;
}

export interface Appointment {
  _id: string;
  appointmentNumber?: string;
  canonicalAppointmentId?: string;
  /** Set on an ocular visit that a project scheduled; the ocular page links back to it. */
  linkedProject?: {
    _id: string;
    projectNumber?: string;
    /** The project's own sales staff (runs the ocular visit from the project page). */
    salesStaffId?: string;
    title?: string;
    /** Ocular visit: measurements already recorded on the project, to verify on site. */
    items?: Array<{
      _id: string;
      title?: string;
      serviceType?: string;
      serviceTypeCustom?: string;
      measurementUnit?: string;
      lineItems: LineItem[];
    }>;
  };
  /** Ocular tab list only: the project that scheduled this ocular visit. */
  ocularProject?: { _id: string; projectNumber?: string };
  customerId: string;
  customerName?: string;
  customerNumber?: string;
  customerPhone?: string;
  salesStaffId?:
    | string
    | {
      _id: string;
      firstName: string;
      lastName: string;
      availabilityStatus?: string;
      availabilityNote?: string;
    };
  salesStaffName?: string;
  type: string;
  date: string;
  slotCode: string;
  recommendedOcularDate?: string;
  recommendedOcularSlot?: string;
  status: string;
  attendanceStatus?: string;
  actualArrivalAt?: string;
  consultationStartedAt?: string;
  consultationCompletedAt?: string;
  attendanceNotes?: string;
  attendanceUpdatedAt?: string;
  attendanceOverrideReason?: string;
  queueDate?: string;
  queueSequence?: number;
  queueNumber?: string;
  queueIssuedAt?: string;
  purpose?: string;
  serviceTypes?: string[];
  serviceType?: string;
  serviceTypeCustom?: string;
  selectedDesignTemplateId?: string;
  selectedDesignTemplateName?: string;
  selectedDesignTemplateImageUrl?: string;
  selectedDesignTemplates?: SelectedDesignTemplate[];
  address?: string;
  customerAddress?: string;
  formattedAddress?: string;
  addressStructured?: {
    street: string;
    barangay: string;
    city: string;
    province: string;
    zip: string;
    addressType?: 'personal' | 'business';
  };
  latitude?: number;
  longitude?: number;
  location?: { lat: number; lng: number };
  customerLocation?: { lat: number; lng: number };
  distanceKm?: number;
  /** Estimated one-way drive from the RMV shop to the site, in minutes. */
  travelDurationMinutes?: number;
  /** Ocular visit: prep / leave / on-site / back times from the server (null without a site pin). */
  ocularSchedule?: OcularSchedule | null;
  ocularFee?: number;
  ocularFeeBreakdown?: {
    label: string;
    isWithinNCR: boolean;
    baseFee: number;
    baseCoveredKm: number;
    perKmRate: number;
    additionalDistanceKm: number;
    additionalFee: number;
    total: number;
  };
  ocularFeeMethod?: string;
  ocularFeePaymentMethod?: string;
  ocularFeePaymentChoice?: 'online' | 'cash';
  ocularFeePaid?: boolean;
  ocularFeeProofKey?: string;
  ocularFeeReferenceNumber?: string;
  ocularFeeStatus?: 'pending' | 'cash_pending' | 'proof_submitted' | 'verified' | 'declined';
  ocularFeeDeclineReason?: string;
  /** When the customer confirmed the ocular fee is non-refundable (in the app or in person). */
  ocularFeeNonRefundableAckAt?: string;
  paymongoCheckoutSessionId?: string;
  paymongoCheckoutUrl?: string;
  rescheduleReason?: string;
  previousStatusBeforeReschedule?: AppointmentStatus;
  rescheduleCount: number;
  maxReschedules: number;
  requestedRescheduleDate?: string;
  requestedRescheduleSlotCode?: string;
  projectNumber?: string;
  cancelReason?: string;
  internalNotes?: string;
  customerSiteDetails?: CustomerSiteDetails;
  siteDetailsStatus?: 'pending' | 'submitted' | 'skipped';
  addressType?: 'personal' | 'business';
  initialDesignKeys?: string[];
  initialDesignNotes?: string;
  initialDesignStatus?: 'pending' | 'submitted' | 'skipped';
  consultationReportSubmitted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppointmentQueueSampleProject {
  projectId: string;
  title: string;
  serviceType?: string;
  status: string;
  path: string;
}

export interface AppointmentQueueActions {
  reviewReportPath?: string;
  projectPath?: string;
  createProjectPath?: string;
}

export interface AppointmentQueueItem {
  appointment: Appointment;
  segment: 'upcoming' | 'recent';
  actions: AppointmentQueueActions;
  sampleProjects: AppointmentQueueSampleProject[];
}

export interface AppointmentQueueResponse {
  items: AppointmentQueueItem[];
  upcomingCount: number;
  recentCount: number;
  recentWindowDays: number;
  generatedAt: string;
}

export interface CustomerQueueStatus {
  appointmentId: string;
  queueNumber: string;
  queueDate: string;
  status: 'waiting' | 'serving';
  position: number;
  aheadCount: number;
  nowServing: string | null;
  estimatedWaitMinutes: number;
  issuedAt?: string;
  updatedAt: string;
}

// ── Project ──
export interface Project {
  ocularAppointmentId?: string;
  ocularVisitStatus?: string;
  /** Payment plan the customer chose (list + detail API); null before a plan is chosen. */
  paymentType?: 'full' | 'installment' | null;
  /** Public ID (APT-…) of the source consultation; project detail only. */
  appointmentNumber?: string;
  /** Public ID (APT-…) of the ocular visit; project detail only. */
  ocularAppointmentNumber?: string;
  serviceTypeCustom?: string;
  deliveryType?: 'shop_fabricated' | 'on_site_installation';
  measurementUnit?: string;
  lineItems?: LineItem[];
  specifications?: ServiceSpecifications;
  preferredDesign?: string;
  customerRequirements?: string;
  selectedDesignTemplateId?: string;
  selectedDesignTemplateName?: string;
  selectedDesignTemplateImageUrl?: string;
  photoKeys?: string[];
  videoKeys?: string[];
  sketchKeys?: string[];
  referenceImageKeys?: string[];
  _id: string;
  appointmentId?: string;
  customerId: string | { _id: string; firstName: string; lastName: string; email?: string; phone?: string };
  customerName?: string;
  salesStaffId?: string | { _id: string; firstName: string; lastName: string; availabilityStatus?: string; availabilityNote?: string };
  salesStaffName?: string;
  projectNumber?: string;
  title: string;
  totalCost?: number;
  designFee?: ProjectDesignFee;
  /** Target finish date, set when fabrication starts from the quoted working days. */
  estimatedCompletionDate?: string;
  serviceType?: string;
  serviceTypes?: string[];
  description?: string;
  siteAddress?: string;
  siteAddressStructured?: {
    street: string;
    barangay: string;
    city: string;
    province: string;
    zip: string;
    addressType?: 'personal' | 'business';
  };
  measurements?: {
    length?: number;
    width?: number;
    height?: number;
    area?: number;
    thickness?: number;
    unit: string;
  };
  materialType?: string;
  finishColor?: string;
  quantity?: number;
  notes?: string;
  initialDesignKeys?: string[];
  initialDesignNotes?: string;
  initialDesignBackfill?: {
    isSyntheticDemo: boolean;
    reason: string;
    backfilledAt: string;
    backfilledBy?: string | { _id: string; firstName: string; lastName: string };
  };
  designReviewStatus?: 'pending' | 'approved' | 'declined' | 'not_required';
  designReviewedBy?: string | { _id: string; firstName: string; lastName: string };
  designReviewedAt?: string;
  designReviewNotes?: string;
  status: string;
  engineerIds: (string | { _id: string; firstName: string; lastName: string; phone?: string })[];
  fabricationLeadId?: string | { _id: string; firstName: string; lastName: string };
  fabricationAssistantIds: (string | { _id: string; firstName: string; lastName: string })[];
  /** Set when the system picked the lead (fabricator nearest completion); null after a manual team change. */
  fabricationAutoAssignedAt?: string | null;
  /** Installation crew (on-site installation only; delivery uses a third-party courier). */
  deliveryCrewIds?: (string | { _id: string; firstName: string; lastName: string })[];
  deliverySchedule?: DeliverySchedule;
  /** False until fabrication reaches the stage that opens the delivery / installation date. */
  deliveryDateUnlocked?: boolean;
  /** e.g. "Welding / Assembly" (on-site) or "Quality Check" (shop). */
  deliveryDateUnlockStage?: string;
  visitReportId?: string | VisitReport;
  items?: ProjectItem[];
  mediaKeys: string[];
  contractStatus?: 'missing' | 'uploaded';
  contractFileKey?: string;
  contractFileName?: string;
  contractContentType?: string;
  contractFileSize?: number;
  contractUploadedAt?: string;
  contractUploadedBy?: string | { _id: string; firstName: string; lastName: string };
  contractKey?: string;
  contractGeneratedAt?: string;
  contractSignedAt?: string;
  contractSignatureKey?: string;
  originalContractDownloadedAt?: string;
  cancelReason?: string;
  installationConfirmedAt?: string;
  customerReview?: {
    rating?: number;
    comment?: string;
    submittedAt?: string;
    submittedBy?: string | { _id: string; firstName: string; lastName: string };
    skippedAt?: string;
    skippedReason?: string;
  };
  latestBlueprintStatus?: string;
  /** What the customer still has to pay now; sent with the Payments page list (payment=relevant). */
  paymentDue?: ProjectPaymentDue;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectPaymentDue {
  dueStages: number;
  designFee: boolean;
  revisionFee: boolean;
  needsPlan: boolean;
  needsPayment: boolean;
}

export interface ProjectItem {
  _id: string;
  projectId: string;
  appointmentId?: string;
  consultationVisitReportId?: string | VisitReport;
  ocularVisitReportId?: string | VisitReport;
  serviceType: string;
  serviceTypeCustom?: string;
  title: string;
  status: string;
  measurements?: {
    length?: number;
    width?: number;
    height?: number;
    area?: number;
    thickness?: number;
    unit?: string;
    raw?: string;
  };
  measurementUnit?: string;
  lineItems?: LineItem[];
  materials?: string;
  finishes?: string;
  preferredDesign?: string;
  specifications?: ServiceSpecifications;
  customerRequirements?: string;
  notes?: string;
  initialDesignKeys?: string[];
  initialDesignNotes?: string;
  selectedDesignTemplateId?: string;
  selectedDesignTemplateName?: string;
  selectedDesignTemplateImageUrl?: string;
  designReviewStatus?: 'pending' | 'approved' | 'declined' | 'not_required';
  designReviewedBy?: string | User;
  designReviewedAt?: string;
  designReviewNotes?: string;
  installationConfirmedAt?: string;
  mediaKeys?: string[];
  photoKeys?: string[];
  videoKeys?: string[];
  sketchKeys?: string[];
  referenceImageKeys?: string[];
  createdAt: string;
  updatedAt: string;
}

// ── Blueprint ──
export type QuotationComplexity = 'simple' | 'standard' | 'complex';
export type QuotationPaymentOption = 'full' | 'milestone';
export type QuotationReviewStatus = 'draft' | 'for_review' | 'approved' | 'sent_to_customer';

export interface QuotationInternalCosts<T = number> {
  estimatedMaterials: T;
  fabricationWork: T;
  finishingPolishing: T;
  installation: T;
  deliveryMobilization: T;
  overheadMisc: T;
  markupProfit: T;
}

export interface QuotationMilestone {
  label: string;
  description?: string;
  percentage?: number;
  amount?: number;
  trigger?: string;
}

export interface DeliveryVehicleRate {
  key: string;
  label: string;
  baseFee: number;
  baseCoveredKm: number;
  perKmRate: number;
}

/** Delivery fee on a quotation; `amount` is billed as the quotation `fees`. New fees are the engineer's manual third-party estimate (no distance / trips); older ones were auto-computed. */
export interface QuotationDeliveryFee {
  distanceKm?: number | null;
  haulingVehicle?: string;
  haulingTrips: number;
  haulingTripCost: number;
  hauling: number;
  crewVehicle?: string;
  crewDays: number;
  crewTripCost: number;
  crew: number;
  computedAmount?: number | null;
  amount: number;
  overrideReason?: string;
  ratesSnapshot: DeliveryVehicleRate[];
  computedAt?: string;
}

export interface DraftDeliveryFee {
  enabled: boolean;
  haulingVehicle: string;
  haulingTrips: string;
  crewVehicle: string;
  crewDays: string;
  amount: string;
  overrideReason: string;
}

/** Whether this item carries the project's delivery fee (charged once per project, on the first item). */
export type DeliveryChargeInfo =
  | { chargedHere: true }
  | { chargedHere: false; primaryItemTitle: string; message: string };

export interface Blueprint {
  _id: string;
  projectId: string;
  projectItemId?: string;
  version: number;
  blueprintKey: string;
  designKey?: string;
  costingKey?: string;
  blueprintApproved: boolean;
  costingApproved: boolean;
  status: string;
  revisionNotes?: string;
  revisionComponent?: 'blueprint' | 'costing';
  revisionRefKeys: string[];
  revisionFee?: RevisionFee;
  quotationReviewStatus?: QuotationReviewStatus;
  quotationReviewedBy?: string;
  quotationReviewedAt?: string;
  quotationSentAt?: string;
  uploadedBy?: {
    _id: string;
    firstName: string;
    lastName: string;
    phone?: string;
  };
  quotation?: {
    internalCosts?: QuotationInternalCosts;
    costPreset?: {
      serviceType?: string;
      complexity?: QuotationComplexity;
      suggestedAt?: string;
      suggestedValues?: Partial<QuotationInternalCosts>;
    };
    discount?: number;
    subtotal?: number;
    total: number;
    paymentOption?: QuotationPaymentOption;
    paymentMilestones?: QuotationMilestone[];
    validityDays?: number;
    /** Engineer's work duration in working days (Mon–Sat). */
    workingDays?: number;
    systemEstimatedDuration?: string;
    adjustedEstimatedDuration?: string;
    estimatedDuration?: string;
    inclusions?: string;
    exclusions?: string;
    engineerNotes?: string;
    materials?: number;
    labor?: number;
    fees?: number;
    deliveryFee?: QuotationDeliveryFee;
    lineItems?: {
      label: string;
      quantity: number;
      materials: number;
      labor: number;
      amount: number;
      /** Costing row (group) name; older quotations have none. */
      group?: string;
      unit?: string;
    }[];
    breakdown?: string;
  };
  createdAt: string;
}

export interface BlueprintDraftFile {
  key: string;
  name: string;
  type: string;
  size: number;
  uploadedAt: string;
}

export interface BlueprintDraft {
  _id: string;
  projectId: string;
  projectItemId?: string;
  mode: 'initial' | 'revision';
  sourceBlueprintId?: string;
  files?: {
    blueprint?: BlueprintDraftFile | null;
    design?: BlueprintDraftFile | null;
    costing?: BlueprintDraftFile | null;
  };
  quotation?: {
    internalCosts?: Partial<QuotationInternalCosts<string>>;
    costPreset?: {
      serviceType?: string;
      complexity?: QuotationComplexity;
      suggestedAt?: string;
      suggestedValues?: Partial<QuotationInternalCosts<string>>;
    };
    discount?: string;
    subtotal?: string;
    total?: string;
    paymentOption?: QuotationPaymentOption;
    systemEstimatedDuration?: string;
    adjustedEstimatedDuration?: string;
    inclusions?: string;
    exclusions?: string;
    lineItems?: {
      label: string;
      quantity: number;
      materials: string;
      labor: string;
      group?: string;
      unit?: string;
    }[];
    fees?: string;
    deliveryFee?: DraftDeliveryFee;
    validityDays?: string;
    workingDays?: string;
    breakdown?: string;
    estimatedDuration?: string;
    engineerNotes?: string;
    paymentMilestones?: QuotationMilestone[];
  };
  createdBy?: Pick<User, '_id' | 'firstName' | 'lastName' | 'phone'>;
  lastEditedBy?: Pick<User, '_id' | 'firstName' | 'lastName' | 'phone'>;
  createdAt: string;
  updatedAt: string;
}

// ── Payment ──
export interface PaymentStage {
  stageId: string;
  label: string;
  description?: string;
  percentage: number;
  amount: number;
  status: string;
  amountPaid?: number;
  remainingBalance?: number;
  /** Design fee deducted from this (final) stage. */
  designFeeCredit?: number;
  // Payment activation (fabrication-driven)
  activatedAt?: string | null;
  headsUpSentAt?: string | null;
  remindersSent?: number;
  lastReminderAt?: string | null;
  escalatedToCashier?: boolean;
}

export interface PaymentPlan {
  _id: string;
  projectId: string;
  projectItemId?: string;
  totalAmount: number;
  baseAmount?: number;
  surchargePercent?: number;
  designFeeCredit?: number;
  ocularFeeCredit?: number;
  stages: PaymentStage[];
  isPayInFull?: boolean;
  isImmutable: boolean;
  createdAt: string;
}

export type DesignFeeStatus = 'not_required' | 'pending' | 'verified' | 'not_charged';

export interface ProjectDesignFee {
  amount: number;
  status: DesignFeeStatus;
  dueAt?: string;
  paidAt?: string;
  method?: string;
  referenceNumber?: string;
  receiptNumber?: string;
  acknowledgedAt?: string;
  acknowledgedVia?: 'customer' | 'in_person';
}

export interface RevisionFee {
  amount: number;
  status: 'pending' | 'verified';
  revisionNumber: number;
  acknowledgedAt?: string;
  paidAt?: string;
  receiptNumber?: string;
}

export interface ProjectFeeSummary {
  projectId: string;
  projectCost: number | null;
  /** Delivery / mobilization from the approved quotation; already included in projectCost. */
  deliveryFee?: { amount: number; label: string } | null;
  /** Saved design-fee quotation lines; already included in projectCost, never added again. */
  costingDesignFee?: { amount: number } | null;
  installmentSurcharge: number;
  designFee: {
    amount: number;
    status: DesignFeeStatus;
    paidAt: string | null;
    method: string | null;
    referenceNumber: string | null;
    receiptNumber: string | null;
    acknowledgedAt: string | null;
  };
  designFeeCredit: number;
  ocularFee: {
    applies: boolean;
    amount: number;
    status: string;
    treatment: 'separate' | 'credit';
    isWithinNCR: boolean;
    tollNote: string;
  };
  ocularFeeCredit: number;
  revisionFees: {
    count: number;
    amount: number;
    paid: number;
    pending: number;
    items: Array<{ blueprintId: string; revisionNumber: number; amount: number; status: 'pending' | 'verified'; receiptNumber: string | null }>;
  };
  totalCharges: number;
  totalCredits: number;
  totalAmountDue: number;
  paymentsReceived: number;
  planPaymentsReceived: number;
  remainingBalance: number;
  hasPaymentPlan: boolean;
  revisionPolicy: { freeRevisionLimit: number; revisionFeeAmount: number };
}

export interface PendingFees {
  designFees: PendingDesignFeeProject[];
  revisionFees: Array<{
    blueprintId: string;
    version: number;
    revisionFee: RevisionFee;
    project: Omit<PendingDesignFeeProject, 'designFee' | 'createdAt'>;
  }>;
}

export interface PendingDesignFeeProject {
  _id: string;
  projectNumber?: string;
  title: string;
  status: string;
  designFee: ProjectDesignFee;
  customerId?: { _id: string; firstName: string; lastName: string; customerNumber?: string; email?: string; phone?: string } | string;
  createdAt: string;
}

export interface Payment {
  _id: string;
  projectId: string;
  projectItemId?: string;
  bookingId?: string;
  customerId?: string;
  amountRequired?: number;
  paymentDate?: string;
  paymentStatus?: 'unpaid' | 'pending_verification' | 'paid' | 'rejected';
  verifiedBy?: string | { firstName: string; lastName: string };
  verifiedAt?: string;
  rejectionReason?: string;
  duplicateReference?: boolean;
  rejectionSource?: 'system' | 'cashier';
  rejectedBy?: string | { firstName: string; lastName: string } | null;
  rejectedAt?: string;
  stageId: string;
  method: string;
  amountPaid: number;
  referenceNumber?: string;
  proofKey?: string;
  status: string;
  declineReason?: string;
  cashierSignatureKey?: string;
  receiptNumber?: string;
  receiptKey?: string;
  creditFromPrevious: number;
  excessCredit: number;
  createdAt: string;
}

// ── Fabrication ──
export interface FabricationUpdate {
  _id: string;
  projectId: string;
  projectItemId?: string;
  status: string;
  notes?: string;
  photoKeys: string[];
  createdBy: string;
  createdByName?: string;
  createdAt: string;
}

// ── Notification ──
export interface Notification {
  _id: string;
  userId: string;
  title: string;
  message: string;
  category: string;
  link?: string;
  referenceType?: string;
  referenceId?: string;
  isRead: boolean;
  createdAt: string;
}

// ── Audit Log ──
export interface AuditLog {
  _id: string;
  action: string;
  actorId?: {
    _id: string;
    firstName: string;
    lastName: string;
    email: string;
    roles?: string[];
  };
  actorEmail?: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  createdAt: string;
}

/** One recorded step in an appointment's or project's Activity history. */
export interface ActivityHistoryItem {
  _id: string;
  action: string;
  targetType?: string;
  targetId?: string;
  at: string;
  /** null when the system did the step on its own. */
  actor: { _id: string; name: string; roles: string[] } | null;
  automatic: boolean;
  details: Record<string, string | number | boolean>;
}

export interface AuditLogListResponse {
  items: AuditLog[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

// ── Cash ──
type CashPersonRef = string | { _id: string; firstName: string; lastName: string };

/** Which fee the sales staff collected in cash during the ocular visit. */
export type CashCollectionFeeType = 'ocular_fee' | 'design_fee';

export interface CashCollection {
  _id: string;
  appointmentId: string | { _id: string; appointmentNumber?: string; date?: string };
  salesStaffId: CashPersonRef;
  salesStaffName?: string;
  customerId?: CashPersonRef;
  customerName?: string;
  feeType?: CashCollectionFeeType;
  /** Acknowledgement the customer got from the sales staff: CC-YYYY-NNNNN. */
  collectionNumber?: string;
  projectId?: string | { _id: string; title?: string; projectNumber?: string };
  paymentId?: string;
  receiptNumber?: string;
  amountCollected: number;
  amountReceived?: number;
  notes?: string;
  photoKey?: string;
  status: string;
  receivedBy?: string;
  receivedAt?: string;
  createdAt: string;
}

// ── API Response ──
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

/**
 * One visit in My Pending Reports (Sales Staff, QA 2026-11-30): an appointment with draft or
 * returned reports. Same rule and grouping as the dashboard's Pending Reports.
 */
export interface PendingVisitReportGroup {
  appointmentId: string;
  /** Usually one: "consultation" or "ocular". */
  visitTypes: string[];
  /** "returned" when any report of the visit was returned, else "draft". */
  status: string;
  latestUpdate: string;
  /** Every pending report of the visit, returned first, then the most recently updated. */
  reports: VisitReport[];
}

export interface PendingVisitReportsResponse {
  items: PendingVisitReportGroup[];
  /** Visits matching the current filter and search. */
  total: number;
  counts: { all: number; consultation: number; ocular: number };
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor?: string;
  hasMore: boolean;
  total?: number;
}

// ── Visit Report ──

export interface LineItem {
  label: string;
  length?: number;
  width?: number;
  height?: number;
  area?: number;
  thickness?: number;
  quantity: number;
  notes?: string;
}

export interface SiteConditions {
  environment: string;
  floorType?: string;
  wallMaterial?: string;
  hasElectrical?: boolean;
  hasPlumbing?: boolean;
  accessNotes?: string;
  obstaclesOrConstraints?: string;
}

export interface ServiceSpecifications {
  measurements?: Record<string, string | number | boolean>;
  siteConditions?: Record<string, string | number | boolean>;
  materialsDesign?: Record<string, string | number | boolean>;
  additional?: Record<string, string | number | boolean>;
}

export interface ConsultationSnapshot {
  appointmentId?: string;
  status?: string;
  serviceType?: string;
  serviceTypeCustom?: string;
  actualVisitDateTime?: string;
  discussionNotes?: string;
  consultationOutcome?: 'schedule_ocular' | 'no_ocular';
  noOcularReason?: string;
  recommendedOcularDate?: string;
  recommendedOcularSlot?: string;
  /** When the consultation report was submitted. */
  submittedAt?: string;
  capturedAt: string;
}

export interface VisitReport {
  _id: string;
  appointmentId: string | (Partial<Appointment> & { _id: string });
  projectItemId?: string;
  customerId: string;
  customerName?: string;
  salesStaffId: string;
  salesStaffName?: string;
  status: string;
  visitType: string;
  actualVisitDateTime?: string;

  serviceType: string;
  serviceTypeCustom?: string;

  measurementUnit?: string;
  lineItems?: LineItem[];

  // Legacy flat measurements (old reports)
  measurements?: {
    length?: number;
    width?: number;
    height?: number;
    area?: number;
    thickness?: number;
    unit: string;
    raw?: string;
  };

  siteConditions?: SiteConditions;

  materials?: string;
  finishes?: string;
  preferredDesign?: string;
  specifications?: ServiceSpecifications;
  customerRequirements?: string;
  notes?: string;

  // Consultation-specific fields
  discussionNotes?: string;
  consultationOutcome?: 'schedule_ocular' | 'no_ocular';
  noOcularReason?: string;
  productsDiscussed?: string;
  designPreferences?: string;
  materialOptions?: string;
  projectScope?: string;
  initialDesignKeys?: string[];
  initialDesignNotes?: string;
  selectedDesignTemplateId?: string;
  selectedDesignTemplateName?: string;
  selectedDesignTemplateImageUrl?: string;
  recommendedOcularDate?: string;
  recommendedOcularSlot?: string;
  recommendedOcularAddressId?: string;
  recommendedOcularAddress?: UserAddress;
  relatedOcularAppointment?: Partial<Appointment> & { _id: string };
  linkedProjectId?: string;
  /** Read-only copy of the consultation answers, kept when this report moved on to the ocular visit. */
  consultationSnapshot?: ConsultationSnapshot;

  photoKeys: string[];
  videoKeys: string[];
  sketchKeys: string[];
  referenceImageKeys: string[];
  returnReason?: string;
  /** When the report was last submitted. */
  submittedAt?: string;
  sampleProjects?: AppointmentQueueSampleProject[];
  createdAt: string;
  updatedAt: string;
}

// ── Transaction History (admin + cashier) ──
export type TransactionType = 'project_payment' | 'design_fee' | 'revision_fee' | 'ocular_fee';
export type TransactionStatus = 'verified' | 'pending' | 'rejected';

export interface Transaction {
  _id: string;
  source: 'payment' | 'appointment';
  date: string;
  type: TransactionType;
  description: string;
  customerName: string;
  projectId?: string;
  projectNumber?: string;
  appointmentId?: string;
  appointmentNumber?: string;
  method?: string;
  amount: number;
  status: TransactionStatus;
  referenceNumber?: string;
  receiptNumber?: string;
  hasReceipt: boolean;
  handledBy?: string;
  handledAt?: string;
  rejectionReason?: string;
}

export interface TransactionSummary {
  count: number;
  verifiedTotal: number;
  pendingTotal: number;
  rejectedCount: number;
  byMethod: Array<{ method: string; amount: number }>;
}

export interface TransactionListResponse {
  items: Transaction[];
  total: number;
  page: number;
  limit: number;
  summary: TransactionSummary;
}

export interface TransactionFilters {
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  type?: TransactionType | 'all';
  method?: string;
  status?: TransactionStatus | 'all';
  page?: number;
  limit?: number;
}
