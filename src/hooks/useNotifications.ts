import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LIVE_LIST_REFETCH_MS, whileTabVisible } from '@/lib/query-options';
import type { ApiResponse, Notification, PaginatedResponse } from '@/lib/types';

const KEYS = {
  all: ['notifications'] as const,
  list: (params?: Record<string, unknown>) => [...KEYS.all, 'list', params] as const,
  history: (params: Record<string, string>) => [...KEYS.all, 'history', params] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
};

/** One page of the user's notifications, filtered and searched on the server (2026-11-30). */
export interface NotificationPage extends PaginatedResponse<Notification> {
  total: number;
  page: number;
  limit: number;
  /** All of the user's unread notices, whatever the filter. */
  unreadCount: number;
}

export function useNotifications(params?: Record<string, string>, enabled = true) {
  return useQuery({
    queryKey: KEYS.list(params),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<PaginatedResponse<Notification>>>(
        '/notifications',
        { params },
      );
      return data.data;
    },
    enabled,
    // New notifications arrive over the socket; this is the fallback when it is disconnected.
    refetchInterval: whileTabVisible(LIVE_LIST_REFETCH_MS),
  });
}

/**
 * The Notifications page: search, chip and page go to the server, which filters the whole
 * history before paging. The previous page stays on screen while the next one loads.
 */
export function useNotificationHistory(params: Record<string, string>) {
  return useQuery({
    queryKey: KEYS.history(params),
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<NotificationPage>>('/notifications', { params });
      return data.data;
    },
    placeholderData: keepPreviousData,
    refetchInterval: whileTabVisible(LIVE_LIST_REFETCH_MS),
  });
}

/** The one unread count for the bell, the sidebar and the Notifications page. */
export function useUnreadNotificationCount(enabled = true) {
  return useQuery({
    queryKey: KEYS.unreadCount,
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<{ unreadCount: number }>>('/notifications/unread-count');
      return data.data.unreadCount;
    },
    enabled,
    refetchInterval: whileTabVisible(LIVE_LIST_REFETCH_MS),
  });
}

export function useMarkAsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.patch<ApiResponse<{ unreadCount?: number }>>(`/notifications/${id}/read`);
      return data.data;
    },
    onSuccess: (result) => {
      // The server returns the new count, so the badge changes at once.
      if (typeof result?.unreadCount === 'number') qc.setQueryData(KEYS.unreadCount, result.unreadCount);
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}

export function useMarkAllAsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.patch<ApiResponse<{ unreadCount?: number }>>('/notifications/read-all');
      return data.data;
    },
    onSuccess: (result) => {
      qc.setQueryData(KEYS.unreadCount, typeof result?.unreadCount === 'number' ? result.unreadCount : 0);
      qc.invalidateQueries({ queryKey: KEYS.all });
    },
  });
}
