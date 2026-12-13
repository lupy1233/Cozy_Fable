'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Scene3dDto,
  AcceptQuoteInput,
  ClaimQuoteContextDto,
  CreateConsultationInviteInput,
  CreateQuoteInput,
  DeclineQuoteInput,
  ExtendValidityInput,
  ExtraQuoteVersionInput,
  QuoteDto,
  RejectQuoteChangeInput,
  RequestQuoteChangeInput,
  RespondConsultationInviteInput,
  ReviseQuoteInput,
  WithdrawQuoteInput,
} from '@marketplace/shared';
import { api, ApiError } from '@/lib/api';
import { useIdempotentApi } from './use-idempotent-api';

// a3 (etapa 4): interfata noua nu mai trimite textele libere deliveryTerm / warranty — doar
// rubricile structurate (vatMode, deliveryTermValue/Unit, warrantyMonths, bifele); serverul le
// completeaza singur pentru PDF, e-mailuri si codul vechi.
type WithoutFreeText<T> = Omit<T, 'deliveryTerm' | 'warranty'>;

const QUOTES_KEY = ['quotes'] as const;

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: QUOTES_KEY });
  qc.invalidateQueries({ queryKey: ['chat'] });
  // mutatiile pe oferte schimba si statusul cererii (OFFERS_RECEIVED/NEGOTIATION/ACCEPTED) —
  // fara invalidare, fisa si listele aratau statusul vechi dupa accept (audit 2026-08-23, P0 UX)
  qc.invalidateQueries({ queryKey: ['request'] });
  qc.invalidateQueries({ queryKey: ['requests'] });
}

// ===== firma =====
export function useClaimContext(claimSlotId: string) {
  return useQuery({
    queryKey: [...QUOTES_KEY, 'claim', claimSlotId],
    queryFn: () => api<ClaimQuoteContextDto>(`/quotes/by-claim/${claimSlotId}`),
    enabled: !!claimSlotId,
    retry: false,
  });
}

export function useCreateQuote() {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (input: WithoutFreeText<CreateQuoteInput>) =>
      request<QuoteDto>('/quotes', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useReviseQuote(quoteId: string) {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (input: WithoutFreeText<ReviseQuoteInput>) =>
      request<QuoteDto>(`/quotes/${quoteId}/revise`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidate(qc),
  });
}

export function useExtraVersion(quoteId: string) {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (input: WithoutFreeText<ExtraQuoteVersionInput>) =>
      request<QuoteDto>(`/quotes/${quoteId}/extra`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidate(qc),
  });
}

export function useRejectChange(quoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RejectQuoteChangeInput) =>
      api<QuoteDto>(`/quotes/${quoteId}/changes/${input.changeRequestId}/reject`, { method: 'POST' }),
    onSuccess: () => invalidate(qc),
  });
}

export function useReoffer(quoteId: string) {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (input: WithoutFreeText<ExtraQuoteVersionInput>) =>
      request<QuoteDto>(`/quotes/${quoteId}/reoffer`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidate(qc),
  });
}

export function useExtendValidity(quoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ExtendValidityInput) =>
      api<QuoteDto>(`/quotes/${quoteId}/extend-validity`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidate(qc),
  });
}

export function useWithdrawQuote(quoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    // E-company-6: acknowledgeSlaBreach cand retragerea expira imediat preluarea
    mutationFn: (input: WithdrawQuoteInput = {}) =>
      api<QuoteDto>(`/quotes/${quoteId}/withdraw`, { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useEndNegotiation(quoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<QuoteDto>(`/quotes/${quoteId}/end-negotiation`, { method: 'POST' }),
    onSuccess: () => invalidate(qc),
  });
}

export function useCreateConsultationInvite(quoteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateConsultationInviteInput) =>
      api<QuoteDto>(`/quotes/${quoteId}/consultation-invites`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidate(qc),
  });
}

// ===== client =====
export function useRequestQuotes(requestId: string) {
  return useQuery({
    queryKey: [...QUOTES_KEY, 'request', requestId],
    queryFn: () => api<QuoteDto[]>(`/client/quotes/request/${requestId}`),
    enabled: !!requestId,
    retry: false,
    // E-client-1: un tab lasat deschis (ex. peste noapte) se reimprospateaza la revenire
    refetchOnWindowFocus: true,
  });
}

// OR-7a: 3D-ul variantei trimise (din versiunea inghetata; doar clientul cererii, fara costuri). Se cere doar la deschidere.
export function useQuoteScene3d(quoteId: string, versionId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...QUOTES_KEY, 'client', quoteId, 'scene-3d', versionId],
    queryFn: () => api<Scene3dDto>(`/client/quotes/${quoteId}/versions/${versionId}/scene-3d`),
    enabled: enabled && !!quoteId && !!versionId,
    retry: false,
    // versiunea trimisa e inghetata: scena nu se schimba
    staleTime: Infinity,
  });
}

// E-client-1: oferta proaspata la deschiderea dialogului de acceptare — clientul confirma
// ultima versiune reala, nu cea din cache.
export function useClientQuote(quoteId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...QUOTES_KEY, 'client', quoteId],
    queryFn: () => api<QuoteDto>(`/client/quotes/${quoteId}`),
    enabled: enabled && !!quoteId,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
}

export function useRequestChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RequestQuoteChangeInput) =>
      api<QuoteDto>('/client/quotes/changes', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useAcceptQuote() {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    // E-client-1: se trimite versiunea vazuta; versiune noua intre timp → 409 QUOTE_VERSION_CHANGED
    mutationFn: ({ quoteId, quoteVersionId }: { quoteId: string } & AcceptQuoteInput) =>
      request<QuoteDto>(`/client/quotes/${quoteId}/accept`, {
        method: 'POST',
        body: JSON.stringify({ quoteVersionId }),
      }),
    onSuccess: () => invalidate(qc),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'QUOTE_VERSION_CHANGED') invalidate(qc);
    },
  });
}

// a4 (etapa 4): clientul refuza definitiv o oferta SENT; cheie de idempotenta ca la acceptare.
// Raspunsul e oferta adusa la zi; altfel 409 QUOTE_NOT_DECLINABLE.
export function useDeclineQuote() {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: ({ quoteId, reason, note }: { quoteId: string } & DeclineQuoteInput) =>
      request<QuoteDto>(`/client/quotes/${quoteId}/decline`, {
        method: 'POST',
        body: JSON.stringify({ ...(reason ? { reason } : {}), ...(note ? { note } : {}) }),
      }),
    onSuccess: () => invalidate(qc),
    // m11: la eroare oferta NU se reimprospateaza aici — dialogul ramane deschis cu explicatia,
    // iar reimprospatarea vine la inchiderea lui (useRefreshQuotes)
  });
}

// Reimprospatarea ofertelor (si a cererii / conversatiei), pentru componentele care o amana
export function useRefreshQuotes() {
  const qc = useQueryClient();
  return () => invalidate(qc);
}

// E-admin-platform-3: clientul cere firmei prelungirea unei oferte EXPIRED (repetarea e no-op).
export function useRequestExtension() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (quoteId: string) =>
      api<QuoteDto>(`/client/quotes/${quoteId}/request-extension`, { method: 'POST' }),
    onSuccess: () => invalidate(qc),
  });
}

export function useRespondConsultationInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { inviteId: string } & RespondConsultationInviteInput) =>
      api<QuoteDto>(`/client/quotes/consultation-invites/${input.inviteId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ accept: input.accept, clientResponseText: input.clientResponseText }),
      }),
    onSuccess: () => invalidate(qc),
  });
}
