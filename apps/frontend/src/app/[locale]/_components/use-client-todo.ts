'use client';

import { useLoadingTimeout } from '@/hooks/use-loading-timeout';
import { useClientDashboardStats } from '@/hooks/use-requests';

const WAIT_MS = 1500;

/**
 * Lucrurile de facut ale clientului, pentru „acasă” si „Cererile mele”. Ele hotarasc ordinea cererilor, deci paginile le
 * asteapta (`waiting`), dar numai cat merita: dupa un raspuns gresit (care se mai incearca o data singur) sau cand intarzie
 * mult dupa lista, paginile vorbesc dupa statusul cererilor, fara numere, si se aseaza la loc daca raspunsul mai vine.
 */
export function useClientTodo({ enabled = true, listReady }: { enabled?: boolean; listReady: boolean }) {
  const stats = useClientDashboardStats(enabled);
  const { timedOut } = useLoadingTimeout(enabled && listReady && stats.isPending, WAIT_MS);
  return {
    /** undefined = nu le avem, ceea ce nu inseamna „nimic de făcut” */
    actions: stats.data?.actions,
    updatedAt: stats.dataUpdatedAt,
    waiting: stats.isPending && stats.failureCount === 0 && !timedOut,
    refetch: stats.refetch,
  };
}
