'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminWithdrawalItemDto,
  AnswerClarificationInput,
  ClaimRevealClientDataResultDto,
  ClaimWithdrawalDto,
  ClaimWithdrawalPreviewDto,
  ClarificationRequestDto,
  RequestClarificationInput,
  RequestWithdrawalInput,
  ReviewWithdrawalInput,
} from '@marketplace/shared';
import { api } from '@/lib/api';
import { useIdempotentApi } from './use-idempotent-api';

function invalidateAll(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['lifecycle'] });
  qc.invalidateQueries({ queryKey: ['quotes'] });
  qc.invalidateQueries({ queryKey: ['claims'] });
  qc.invalidateQueries({ queryKey: ['penalties'] });
  // PL-2: dupa „Vezi datele acum” chatul fisei nu mai e mascat
  qc.invalidateQueries({ queryKey: ['chat'] });
}

// --- clarificari ---
export function useClaimClarifications(claimSlotId: string) {
  return useQuery({
    queryKey: ['lifecycle', 'clarifications', 'claim', claimSlotId],
    queryFn: () => api<ClarificationRequestDto[]>(`/claims/${claimSlotId}/clarifications`),
    enabled: !!claimSlotId,
    retry: false,
  });
}

export function useClientClarifications(requestId: string) {
  return useQuery({
    queryKey: ['lifecycle', 'clarifications', 'request', requestId],
    queryFn: () => api<ClarificationRequestDto[]>(`/client/clarifications/request/${requestId}`),
    enabled: !!requestId,
    retry: false,
  });
}

export function useRequestClarification(claimSlotId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RequestClarificationInput) =>
      api<ClarificationRequestDto>(`/claims/${claimSlotId}/clarifications`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useAnswerClarification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string } & AnswerClarificationInput) =>
      api<ClarificationRequestDto>(`/client/clarifications/${input.id}/answer`, {
        method: 'POST',
        body: JSON.stringify({ answerText: input.answerText }),
      }),
    onSuccess: () => {
      invalidateAll(qc);
      // „acasă” si lista: altfel cer inca o data raspunsul care tocmai a plecat (evenimentul merge doar la firma)
      qc.invalidateQueries({ queryKey: ['requests'] });
    },
  });
}

// --- retrageri (firma) ---
export function useClaimWithdrawals(claimSlotId: string) {
  return useQuery({
    queryKey: ['lifecycle', 'withdrawals', claimSlotId],
    queryFn: () => api<ClaimWithdrawalDto[]>(`/claims/${claimSlotId}/withdrawals`),
    enabled: !!claimSlotId,
    retry: false,
  });
}

// E-company-6: consecintele retragerii calculate de server (read-only); refetch la deschiderea
// dialogului, ca dialogul sa nu arate un rezultat vechi.
export function useClaimWithdrawPreview(claimSlotId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['lifecycle', 'withdraw-preview', claimSlotId],
    queryFn: () => api<ClaimWithdrawalPreviewDto>(`/claims/${claimSlotId}/withdraw-preview`),
    enabled: enabled && !!claimSlotId,
    retry: false,
    staleTime: 0,
  });
}

export function useWithdrawClaim(claimSlotId: string) {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (input: RequestWithdrawalInput) =>
      request<ClaimWithdrawalDto>(`/claims/${claimSlotId}/withdraw`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateAll(qc),
  });
}

// PL-2 (D-OR-34): "Vezi datele acum" — firma renunta la retragerea gratuita. Raspunsul nu are
// datele clientului: fisa (['quotes']) si previzualizarea retragerii (['lifecycle']) se reincarca.
export function useRevealClientData(claimSlotId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<ClaimRevealClientDataResultDto>(`/claims/${claimSlotId}/reveal-client-data`, { method: 'POST' }),
    onSuccess: () => invalidateAll(qc),
  });
}

// --- admin ---
export function useAdminWithdrawals() {
  return useQuery({
    queryKey: ['admin', 'withdrawals'],
    queryFn: () => api<AdminWithdrawalItemDto[]>('/admin/withdrawals'),
    retry: false,
  });
}

export function useReviewWithdrawal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string } & ReviewWithdrawalInput) =>
      api<ClaimWithdrawalDto>(`/admin/withdrawals/${input.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ approve: input.approve, adminNote: input.adminNote }),
      }),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['admin', 'withdrawals'] });
      void v;
    },
  });
}
