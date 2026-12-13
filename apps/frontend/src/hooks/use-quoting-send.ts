'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QuoteDto, QuotingSendInput, QuotingSendOptionsDto } from '@marketplace/shared';
import { api } from '@/lib/api';
import { useIdempotentApi } from './use-idempotent-api';
import { DOCUMENT_KEYS } from './use-quoting-documents';
import { QUOTING_KEYS, refreshAccessOnRefusal } from './use-quoting';

// OR-6 — trimiterea unei versiuni inghetate catre client (QuotingSendController). Calea (create / revise / reoffer / extra)
// si motivul cand nu se poate vin de la server; ecranul doar le arata. Trimiterea are cheie de idempotenta pe incercare.

export const SEND_KEYS = {
  options: (projectId: string, versionNo: number) => ['quoting', 'send-options', projectId, versionNo] as const,
};

export function useSendOptions(projectId: string, versionNo: number | null) {
  return useQuery({
    queryKey: SEND_KEYS.options(projectId, versionNo ?? 0),
    queryFn: () => api<QuotingSendOptionsDto>(`/quoting/projects/${projectId}/versions/${versionNo}/send-options`),
    enabled: !!projectId && versionNo !== null,
    staleTime: 0,
    retry: false,
  });
}

export function useSendVersion(projectId: string, versionNo: number) {
  const qc = useQueryClient();
  const idem = useIdempotentApi();
  return useMutation({
    mutationFn: (body: QuotingSendInput) =>
      idem<QuoteDto>(`/quoting/projects/${projectId}/versions/${versionNo}/send`, { method: 'POST', body: JSON.stringify(body) }),
    onSettled: () => {
      // starea s-a schimbat oricum (trimisa sau refuzata): optiunile se recitesc, ca motivul nou sa apara pe ecran
      void qc.invalidateQueries({ queryKey: ['quoting', 'send-options', projectId] });
      void qc.invalidateQueries({ queryKey: DOCUMENT_KEYS.versions(projectId) });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      // starea proiectului devine SENT: fisa si lista proiectelor
      void qc.invalidateQueries({ queryKey: QUOTING_KEYS.project(projectId) });
      void qc.invalidateQueries({ queryKey: ['quoting', 'projects'] });
    },
    onError: (e) => refreshAccessOnRefusal(qc, e),
  });
}
