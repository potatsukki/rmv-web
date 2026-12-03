import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LIVE_QUERY_OPTIONS } from '@/lib/query-options';
import type { ApiResponse, FabricationUpdate } from '@/lib/types';

const KEYS = {
  all: ['fabrication'] as const,
  byProject: (projectId: string, projectItemId?: string) => [...KEYS.all, 'project', projectId, projectItemId || 'legacy'] as const,
  status: (projectId: string, projectItemId?: string) => [...KEYS.all, 'status', projectId, projectItemId || 'legacy'] as const,
  detail: (id: string) => [...KEYS.all, id] as const,
};

interface UserRef {
  _id: string;
  firstName: string;
  lastName: string;
}

interface FabricationApiUpdate {
  _id: string;
  projectId: string;
  projectItemId?: string;
  status: string;
  notes?: string;
  photoKeys: string[];
  updatedBy: string | UserRef;
  createdAt: string;
}

function normalizeUpdate(update: FabricationApiUpdate): FabricationUpdate {
  const updatedBy = update.updatedBy;
  const createdBy = typeof updatedBy === 'string' ? updatedBy : updatedBy._id;
  const createdByName =
    typeof updatedBy === 'string'
      ? undefined
      : `${updatedBy.firstName} ${updatedBy.lastName}`;

  return {
    _id: update._id,
    projectId: update.projectId,
    projectItemId: update.projectItemId,
    status: update.status,
    notes: update.notes,
    photoKeys: update.photoKeys || [],
    createdBy,
    createdByName,
    createdAt: update.createdAt,
  };
}

export function useFabricationUpdates(projectId: string, enabled = true, projectItemId?: string) {
  return useQuery({
    queryKey: KEYS.byProject(projectId, projectItemId),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<FabricationApiUpdate[]>>(
        `/fabrication/project/${projectId}`,
        { params: projectItemId ? { projectItemId } : undefined },
      );
      return (data.data || []).map(normalizeUpdate);
    },
    enabled: !!projectId && enabled,
  });
}

interface FabricationStatusResponse {
  deliveryType: 'shop_fabricated' | 'on_site_installation';
  lifecycleStatuses: string[];
  requiresInstallationConfirmation: boolean;
  confirmationGateStatus: string | null;
  currentStatus: string;
  latestUpdate: FabricationApiUpdate | null;
  allowedTransitions: string[];
  /** Installation / Ready for Delivery stay locked until a delivery / installation crew is assigned. */
  /** crewRequired: on-site installation needs RMV's crew; shop delivery (third-party courier) needs the date only. */
  crewGate?: { hasCrew: boolean; hasDeliveryDate?: boolean; gatedStatuses: string[]; crewRequired?: boolean };
  paymentGate?: {
    readyToStart?: boolean;
    allPaid: boolean;
    unpaidCount: number;
    paidCount: number;
    totalStages: number;
    stageGates: Record<string, {
      requiredPaid: number;
      currentPaid: number;
      blocked: boolean;
      nextUnpaidLabel?: string;
    }>;
  };
}

export function useFabricationStatus(projectId: string, enabled = true, projectItemId?: string) {
  return useQuery({
    queryKey: KEYS.status(projectId, projectItemId),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<FabricationStatusResponse>>(
        `/fabrication/project/${projectId}/status`,
        { params: projectItemId ? { projectItemId } : undefined },
      );

      return {
        deliveryType: data.data.deliveryType,
        lifecycleStatuses: data.data.lifecycleStatuses,
        requiresInstallationConfirmation: data.data.requiresInstallationConfirmation,
        confirmationGateStatus: data.data.confirmationGateStatus,
        currentStatus: data.data.currentStatus,
        latestUpdate: data.data.latestUpdate
          ? normalizeUpdate(data.data.latestUpdate)
          : null,
        allowedTransitions: data.data.allowedTransitions,
        paymentGate: data.data.paymentGate,
        crewGate: data.data.crewGate,
      };
    },
    enabled: !!projectId && enabled,
    ...LIVE_QUERY_OPTIONS,
  });
}

export function useFabricationUpdate(id: string) {
  return useQuery({
    queryKey: KEYS.detail(id),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<FabricationApiUpdate>>(`/fabrication/${id}`);
      return normalizeUpdate(data.data);
    },
    enabled: !!id,
  });
}

export function useCreateFabricationUpdate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      projectId: string;
      projectItemId?: string;
      status: string;
      /** Older clients only: new updates are photos only (QA #9). */
      notes?: string;
      photoKeys: string[];
    }) => {
      const { data } = await api.post<ApiResponse<FabricationApiUpdate>>('/fabrication', body);
      return normalizeUpdate(data.data);
    },
    onSuccess: (update) => {
      qc.invalidateQueries({ queryKey: KEYS.all });
      qc.invalidateQueries({ queryKey: ['projects', update.projectId] });
    },
  });
}

export function useUpdateFabricationUpdate(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, notes, photoKeys }: { id: string; notes?: string; photoKeys?: string[] }) => {
      const { data } = await api.patch<ApiResponse<FabricationApiUpdate>>(`/fabrication/${id}`, { notes, photoKeys });
      return normalizeUpdate(data.data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...KEYS.all, 'project', projectId] });
    },
  });
}

export function useDeleteFabricationUpdate(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/fabrication/${id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...KEYS.all, 'project', projectId] });
      qc.invalidateQueries({ queryKey: [...KEYS.all, 'status', projectId] });
    },
  });
}
