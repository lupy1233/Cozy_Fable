'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ImportPreviewDto, QuotingFromStudioResultDto, QuotingImportResultDto, QuotingRequestSourcesDto, StudioDraftData } from '@marketplace/shared';
import { api } from '@/lib/api';
import { useIdempotentApi } from './use-idempotent-api';
import { QUOTING_KEYS } from './use-quoting-access'; // nu din use-quoting: acela aduce motorul de pret si in Studio 3D

// OR-5a (D-OR-19) — piesele clientului in oferta, in doi pasi. Pasul 1 (lista cu pret) se cere doar cat dialogul e deschis:
// ruleaza motorul si numara in bugetul de calcule al membrului pe server. Raspunsurile nu au costuri (D-OR-26).
export const IMPORT_KEYS = {
  preview: (claimSlotId: string) => ['quoting', 'import-preview', claimSlotId] as const,
  sources: (projectId: string) => ['quoting', 'request-sources', projectId] as const,
};

export function useImportPreview(claimSlotId: string, enabled: boolean) {
  return useQuery({
    queryKey: IMPORT_KEYS.preview(claimSlotId),
    queryFn: () => api<ImportPreviewDto>(`/quoting/claims/${claimSlotId}/import-preview`, { method: 'POST' }),
    enabled: enabled && !!claimSlotId,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

// dupa import / anulare: lista, proiectul, starea surselor si lista proiectelor se recitesc
function refreshAfterImport(qc: ReturnType<typeof useQueryClient>, projectId: string | null, claimSlotId?: string) {
  // lista din pasul 1 se arunca (nu se recere pe loc: ar consuma un calcul); la urmatoarea deschidere se cere proaspata
  if (claimSlotId) qc.removeQueries({ queryKey: IMPORT_KEYS.preview(claimSlotId) });
  if (projectId) {
    void qc.invalidateQueries({ queryKey: IMPORT_KEYS.sources(projectId) });
    void qc.invalidateQueries({ queryKey: QUOTING_KEYS.project(projectId) });
  }
  void qc.invalidateQueries({ queryKey: ['quoting', 'projects'] });
}

export function useImportPieces(claimSlotId: string) {
  const qc = useQueryClient();
  const run = useIdempotentApi();
  return useMutation({
    mutationFn: (input: { keys: string[]; fingerprints: Record<string, string> }) =>
      run<QuotingImportResultDto>(`/quoting/claims/${claimSlotId}/import`, { method: 'POST', body: JSON.stringify(input) }),
    // lista din pasul 1 nu se atinge aici (dialogul inca o observa): dupa import ea e oprita, iar la inchidere dispare (gcTime 0)
    onSuccess: (r) => refreshAfterImport(qc, r.projectId),
  });
}

// „Trimite în Ofertare” din Studio 3D: camerele alese devin un proiect nou (idempotent: a doua apasare nu face alt proiect)
export function useCreateFromStudio() {
  const qc = useQueryClient();
  const run = useIdempotentApi();
  return useMutation({
    mutationFn: (data: StudioDraftData) => run<QuotingFromStudioResultDto>('/quoting/projects/from-studio', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => refreshAfterImport(qc, null),
  });
}

export function useUndoImport(projectId: string | null, claimSlotId?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => api<{ projectId: string; removed: number; restored: number; draftRevision: number }>(`/quoting/projects/${projectId}/import/${batchId}/undo`, { method: 'POST' }),
    onSuccess: () => refreshAfterImport(qc, projectId, claimSlotId),
  });
}

// starea pieselor importate fata de cererea de azi (semnul „s-a schimbat in cerere” din spatiul de lucru)
export function useRequestSources(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: IMPORT_KEYS.sources(projectId),
    queryFn: () => api<QuotingRequestSourcesDto>(`/quoting/projects/${projectId}/request-sources`),
    enabled: enabled && !!projectId,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}
