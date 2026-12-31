'use client';

import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import type { DashboardActionItemDto, ProjectCaseDto } from '@marketplace/shared';
import { api } from '@/lib/api';
import type { ListedRequest, OpenReport } from './request-standing';

// Rapoartele deschise ale comenzilor clientului („firma cere anularea”, „am o problemă”). Serverul nu le trece in lucrurile
// de facut, iar fara ele „acasă” i-ar spune „nu ai nimic de făcut” unui om caruia firma ii cere un raspuns.
// O citire mica pentru fiecare comanda in lucru (de obicei una), aceeasi ca pe pagina comenzii: useProjectCase.

const MAX = 5;

const combine = (results: UseQueryResult<ProjectCaseDto | null>[]) => ({
  byRequest: new Map<string, OpenReport>(results.flatMap(({ data }) => (data?.status === 'OPEN' ? [[data.requestId, data] as const] : []))),
  pending: results.some((r) => r.isPending),
  known: results.every((r) => r.isSuccess),
});

/** `known` = au raspuns toate, deci lipsa unui raport chiar inseamna ca nu e niciunul */
export function useOpenReports(requests: readonly ListedRequest[], actions: readonly DashboardActionItemDto[] | null | undefined, enabled = true) {
  const ids = !enabled
    ? []
    : requests
        .filter(
          (r) =>
            r.status === 'ACCEPTED' ||
            r.status === 'IN_EXECUTION' ||
            // livrata: un termen de confirmare inseamna ca nu e niciun raport deschis
            (r.status === 'DELIVERED_BY_COMPANY' && !actions?.some((a) => a.requestId === r.id && a.kind === 'DELIVERY_TO_CONFIRM' && a.dueAt)),
        )
        .map((r) => r.id);
  const reports = useQueries({
    queries: ids.slice(0, MAX).map((id) => ({
      queryKey: ['fulfillment', 'project-case', id],
      queryFn: async () => (await api<ProjectCaseDto | null>(`/requests/${id}/project-case`)) ?? null,
      retry: false,
    })),
    combine,
  });
  return { ...reports, known: enabled && reports.known && ids.length <= MAX };
}
