'use client';

import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QuotingDocumentDto, QuotingDocumentHeaderDto, QuotingDocumentKind, QuotingDocumentListDto, QuotingDocumentOptions } from '@marketplace/shared';
import { api } from '@/lib/api';
import { useIdempotentApi } from './use-idempotent-api';
import { QUOTING_KEYS, refreshAccessOnRefusal } from './use-quoting';

// refuzul QUOTING_COSTS_VIEW (403 FORBIDDEN, D-OR-26 oprita intre timp): /access se reciteste, ca interfata sa ascunda
// documentele cu preturi; refuzurile de abonament / plan le trateaza refreshAccessOnRefusal
function refreshAccessOnDocRefusal(qc: QueryClient, e: unknown): void {
  if (refreshAccessOnRefusal(qc, e)) return;
  const x = e as { status?: number; details?: { permission?: string } } | null;
  if (x?.status === 403 && x.details?.permission === 'QUOTING_COSTS_VIEW') void qc.invalidateQueries({ queryKey: QUOTING_KEYS.access });
}

// OR-4 2b — versiunile inghetate si documentele unui proiect (QuotingDocumentsController). Fisierele vin doar prin adrese
// presemnate (5 min): interfata cere adresa la clic si deschide descarcarea, nu pastreaza adrese.

export interface QuotingVersionSummary {
  id: string;
  versionNo: number;
  createdAt: string;
  totals: { products: number; net: number; vat: number; final: number };
}
export type GeneratedDocument = QuotingDocumentDto & { url: string; replaced?: boolean };

export const DOCUMENT_KEYS = {
  versions: (projectId: string) => ['quoting', 'versions', projectId] as const,
  documents: (projectId: string) => ['quoting', 'documents', projectId] as const,
  header: ['quoting', 'document-header'] as const,
};

export function useProjectVersions(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: DOCUMENT_KEYS.versions(projectId),
    queryFn: () => api<QuotingVersionSummary[]>(`/quoting/projects/${projectId}/versions`),
    enabled: enabled && !!projectId,
    staleTime: 0,
  });
}

export function useProjectDocuments(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: DOCUMENT_KEYS.documents(projectId),
    queryFn: () => api<QuotingDocumentListDto>(`/quoting/projects/${projectId}/documents`),
    enabled: enabled && !!projectId,
    staleTime: 0,
  });
}

// antetul firmei (numele, sloganul, contactul): acelasi pe oferta PDF si in modul de prezentare
export function useDocumentHeader(enabled = true) {
  return useQuery({
    queryKey: DOCUMENT_KEYS.header,
    queryFn: () => api<QuotingDocumentHeaderDto>('/quoting/document-header'),
    enabled,
    // OR-4 2d: sub viata adresei presemnate a logo-ului (5 minute)
    staleTime: 4 * 60_000,
    retry: false,
  });
}

// Descarcarea dintr-o adresa presemnata (Content-Disposition inline: PDF-ul se deschide in browser). Se deschide intr-o
// fila noua, ca spatiul de lucru sa ramana pe loc. Fila se deschide sincron, la clic (altfel browserul o blocheaza dupa
// asteptarea raspunsului), si primeste adresa cand vine; la eroare se inchide. Fara fila (blocata): aceeasi fila nu se
// paraseste, adresa se deschide printr-un link cu target _blank.
export interface PendingTab {
  go: (url: string) => void;
  cancel: () => void;
}
export function openPendingTab(): PendingTab {
  const w = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  if (w) w.opener = null;
  return {
    go: (url) => {
      if (w && !w.closed) {
        w.location.href = url;
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
    cancel: () => w?.close(),
  };
}

export function useFreezeVersion(projectId: string) {
  const qc = useQueryClient();
  const idem = useIdempotentApi();
  return useMutation({
    mutationFn: () => idem<QuotingVersionSummary>(`/quoting/projects/${projectId}/versions`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: DOCUMENT_KEYS.versions(projectId) }),
    onError: (e) => refreshAccessOnDocRefusal(qc, e),
  });
}

export function useGenerateDocument(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    // options = doar alegerile facute de om (ordinea etichetelor, fisele pe statii); fara ele cererea ramane cea de dinainte
    mutationFn: (v: { versionNo: number; kind: QuotingDocumentKind; options?: QuotingDocumentOptions }) =>
      api<GeneratedDocument>(`/quoting/projects/${projectId}/versions/${v.versionNo}/documents`, {
        method: 'POST',
        body: JSON.stringify({ kind: v.kind, ...(v.options ? { options: v.options } : {}) }),
      }),
    // si dupa o eroare: un document mare se poate termina pe server dupa ce s-a intrerupt legatura
    onSettled: () => void qc.invalidateQueries({ queryKey: DOCUMENT_KEYS.documents(projectId) }),
    onError: (e) => refreshAccessOnDocRefusal(qc, e),
  });
}

export function useDownloadDocument(projectId: string) {
  return useMutation({
    mutationFn: (v: { documentId: string; tab: PendingTab }) => api<GeneratedDocument>(`/quoting/projects/${projectId}/documents/${v.documentId}/download`),
    onSuccess: (d, v) => v.tab.go(d.url),
    onError: (_e, v) => v.tab.cancel(),
  });
}

export function useDeleteDocument(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (documentId: string) => api<{ id: string; deleted: boolean }>(`/quoting/projects/${projectId}/documents/${documentId}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: DOCUMENT_KEYS.documents(projectId) }),
    onError: (e) => refreshAccessOnDocRefusal(qc, e),
  });
}
