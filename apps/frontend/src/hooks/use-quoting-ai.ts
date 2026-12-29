'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AttachmentDto, Chat3dResultDto, Chat3dUsageDto, PresignUploadResultDto, QuotingAiProposalDto, QuotingAiUsageDto, QuotingDraft, QuotingImportResultDto, QuotingSketchDto,
} from '@marketplace/shared';
import { api } from '@/lib/api';
import { waitForSafeUpload } from '@/lib/upload-scan';
import { uuidV4 } from '@/lib/uuid';
import { useIdempotentApi } from './use-idempotent-api';
import { QUOTING_KEYS } from './use-quoting';
import { IMPORT_KEYS } from './use-quoting-import';

// OR-5 (D-OR-8, D-OR-13) — citirea schitei cu AI si propunerea din cererea preluata. O citire consuma din limita lunara a
// planului (AI_SKETCH_READS); propunerea nu se pastreaza pe server: ramane in dialog pana la „Adauga” (semnata).
export const AI_KEYS = {
  usage: ['quoting', 'ai-usage'] as const,
  sketches: (projectId: string) => ['quoting', 'sketches', projectId] as const,
};

export function useAiUsage(enabled: boolean) {
  return useQuery({
    queryKey: AI_KEYS.usage,
    queryFn: () => api<QuotingAiUsageDto>('/quoting/ai/usage'),
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}

export function useSketches(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: AI_KEYS.sketches(projectId),
    queryFn: () => api<{ items: QuotingSketchDto[]; used: number; limit: number }>(`/quoting/projects/${projectId}/sketches`),
    enabled: enabled && !!projectId,
    retry: false,
  });
}

// incarcarea schitei: presign → PUT direct in storage → confirm pana la scanarea SAFE (invarianta 3.4)
export function useUploadSketch(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const presign = await api<PresignUploadResultDto>(`/quoting/projects/${projectId}/sketches/presign`, {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, mimeType: file.type, sizeBytes: file.size }),
      });
      const put = await fetch(presign.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!put.ok) throw new Error('upload failed');
      return waitForSafeUpload(() => api<AttachmentDto>(`/quoting/projects/${projectId}/sketches/${presign.attachmentId}/confirm`, { method: 'POST' }));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: AI_KEYS.sketches(projectId) }),
  });
}

export function useDeleteSketch(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (attachmentId: string) => api<{ id: string }>(`/quoting/projects/${projectId}/sketches/${attachmentId}`, { method: 'DELETE' }),
    onSettled: () => void qc.invalidateQueries({ queryKey: AI_KEYS.sketches(projectId) }),
  });
}

// citirile: o cheie de idempotenta NOUA la fiecare apasare. Serverul nu pastreaza raspunsul (o reluare cu aceeasi cheie = 409),
// iar dupa un 503 (furnizorul, citirea restituita) rezervarea cheii ramane: „Incearca din nou” trebuie sa porneasca o citire noua.
// Dublul clic il opreste butonul inactiv cat citirea ruleaza.
function useAiRead<I>(path: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => api<QuotingAiProposalDto>(path, { method: 'POST', headers: { 'Idempotency-Key': uuidV4() }, body: JSON.stringify(input) }),
    onSuccess: (p) => qc.setQueryData(AI_KEYS.usage, p.usage),
    onError: () => void qc.invalidateQueries({ queryKey: AI_KEYS.usage }),
  });
}

export const useReadSketch = () => useAiRead<{ projectId: string; attachmentIds: string[]; note: string }>('/quoting/ai/sketch-reads');
export const useRequestProposal = () => useAiRead<{ claimSlotId: string; roomIds: string[]; note: string }>('/quoting/ai/request-proposals');

export function useImportAiProposal() {
  const qc = useQueryClient();
  const run = useIdempotentApi();
  return useMutation({
    mutationFn: ({ proposal, keys, target }: { proposal: QuotingAiProposalDto; keys: string[]; target: { projectId: string } | { claimSlotId: string } }) =>
      run<QuotingImportResultDto>('/quoting/ai/imports', {
        method: 'POST',
        body: JSON.stringify({ readId: proposal.readId, token: proposal.token, issuedAt: proposal.issuedAt, response: proposal.response, hints: proposal.hints, keys, ...target }),
      }),
    onSuccess: (r, v) => {
      void qc.invalidateQueries({ queryKey: IMPORT_KEYS.sources(r.projectId) });
      void qc.invalidateQueries({ queryKey: QUOTING_KEYS.project(r.projectId) });
      if ('claimSlotId' in v.target) qc.removeQueries({ queryKey: IMPORT_KEYS.preview(v.target.claimSlotId) });
      void qc.invalidateQueries({ queryKey: ['quoting', 'projects'] });
    },
  });
}

// OR-7c — chatul AI pe 3D: contorul lunii (AI_3D_CHAT, separat de citiri) si un mesaj. Raspunsul are ciorna noua
// (nesalvata pe server): interfata o pune printr-o editare, deci un singur pas de anulare. Cheie de idempotenta noua la
// fiecare trimitere (ca la citiri: raspunsul nu se pastreaza, iar dupa un 503 restituit se poate retrimite).
export const CHAT3D_KEYS = { usage: ['quoting', 'ai-chat3d-usage'] as const };

export function useChat3dUsage(enabled: boolean) {
  return useQuery({
    queryKey: CHAT3D_KEYS.usage,
    queryFn: () => api<Chat3dUsageDto>('/quoting/ai/chat3d/usage'),
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}

export function useChat3dMessage(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { message: string; draft: QuotingDraft; roomId: string | null }) =>
      api<Chat3dResultDto>(`/quoting/projects/${projectId}/ai/chat3d`, {
        method: 'POST',
        headers: { 'Idempotency-Key': uuidV4() },
        body: JSON.stringify({ message: input.message, draft: input.draft, ...(input.roomId ? { roomId: input.roomId } : {}) }),
      }),
    onSuccess: (r) => qc.setQueryData(CHAT3D_KEYS.usage, r.usage),
    onError: () => void qc.invalidateQueries({ queryKey: CHAT3D_KEYS.usage }),
  });
}
