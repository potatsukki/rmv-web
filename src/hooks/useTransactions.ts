import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { openExportPreview, showCsvPreview } from '@/lib/export-preview';
import { buildTransactionParams } from '@/lib/transactions';
import type { ApiResponse, TransactionFilters, TransactionListResponse } from '@/lib/types';

export function useTransactions(filters: TransactionFilters) {
  const params = buildTransactionParams(filters);
  return useQuery({
    queryKey: ['payments', 'transactions', params],
    queryFn: async () => {
      const { data } = await api.get<ApiResponse<TransactionListResponse>>('/payments/transactions', { params });
      return data.data;
    },
    placeholderData: keepPreviousData,
  });
}

/** Preview the same filtered records that will be printed or saved to CSV. */
export async function previewTransactionsCsv(filters: TransactionFilters) {
  const { page: _page, limit: _limit, ...rest } = filters;
  await openExportPreview('Transaction History CSV', async () => {
    const response = await api.get<Blob>('/payments/transactions/export', {
      params: buildTransactionParams(rest),
      responseType: 'blob',
    });
    return response.data;
  }, (tab, file) => showCsvPreview(tab, file, `transactions-${new Date().toISOString().slice(0, 10)}.csv`));
}
