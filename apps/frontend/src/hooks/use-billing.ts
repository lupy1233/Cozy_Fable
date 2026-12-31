'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminBillingOrderItemDto,
  AdminSubscriptionItemDto,
  AiMessageHistoryPageDto,
  AiMessagesDto,
  BillingOrderDto,
  BillingReadinessDto,
  CreditHistoryPageDto,
  CreditPackageDto,
  EntitlementsDto,
  GrantSubscriptionInput,
  PaymentInstructionsDto,
  PurchaseResultDto,
  SellerDetailsDto,
  SubscriptionPlanDto,
  UpdateEInvoiceInput,
} from '@marketplace/shared';
import { api } from '@/lib/api';
import { useIdempotentApi } from './use-idempotent-api';

export const BILLING_ORDERS_KEY = ['billing', 'orders'] as const;
// Portofelul se deschide din Ofertare in alta fila: la intoarcere in ea se recitesc impreuna platile, soldul si istoricul
// mesajelor AI, altfel s-ar contrazice (soldul ar avea deja mesajele, iar plata ar fi inca „in asteptare”).
const FRESH = { retry: false, staleTime: 0, refetchOnWindowFocus: true } as const;

export function useCreditPackages() {
  return useQuery({
    queryKey: ['billing', 'packages'],
    queryFn: () => api<CreditPackageDto[]>('/billing/credit-packages'),
    retry: false,
  });
}

export function useSubscriptionPlans() {
  return useQuery({
    queryKey: ['billing', 'plans'],
    queryFn: () => api<SubscriptionPlanDto[]>('/billing/plans'),
    retry: false,
  });
}

// E-admin-platform-58: ce ii da firmei planul activ (functii). Endpointul raspunde mereu cu
// body, dar normalizam totusi la null (gotcha api() body gol → undefined in TanStack v5).
export const ENTITLEMENTS_KEY = ['billing', 'entitlements'] as const;
export function useEntitlements(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ENTITLEMENTS_KEY,
    queryFn: () => api<EntitlementsDto | null>('/billing/entitlements').then((e) => e ?? null),
    retry: false,
  });
}

// Instructiuni transfer bancar — doar cand Stripe e dezactivat (altfel bankTransfer = null).
// `enabled=false` pentru angajati: endpoint-ul cere OWNER/MANAGER (CompanyManagerGuard).
export function usePaymentInstructions(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['billing', 'payment-instructions'],
    queryFn: () => api<PaymentInstructionsDto>('/billing/payment-instructions'),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export function useBillingOrders(enabled = true) {
  return useQuery({
    enabled,
    queryKey: BILLING_ORDERS_KEY,
    queryFn: () => api<BillingOrderDto[]>('/billing/orders'),
    ...FRESH,
  });
}

// POST critic (3.2) — raspuns { order, checkoutUrl }; checkoutUrl null = transfer bancar.
export function usePurchaseCredits() {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (creditPackageId: string) =>
      request<PurchaseResultDto>('/billing/credits/purchase', {
        method: 'POST',
        body: JSON.stringify({ creditPackageId }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: BILLING_ORDERS_KEY }),
  });
}

export function usePurchaseSubscription() {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (planId: string) =>
      request<PurchaseResultDto>('/billing/subscription/purchase', {
        method: 'POST',
        body: JSON.stringify({ planId }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: BILLING_ORDERS_KEY }),
  });
}

// "Continua plata" — sesiune Checkout noua pentru o comanda PENDING.
export function useOrderCheckout() {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (orderId: string) =>
      request<PurchaseResultDto>(`/billing/orders/${orderId}/checkout`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: BILLING_ORDERS_KEY }),
  });
}

// E-company-24: "Am platit" (transfer bancar) — marcaj idempotent pe server, anunta adminii.
export function useMarkOrderPaid() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) =>
      api<BillingOrderDto>(`/billing/orders/${orderId}/mark-paid`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['billing'] }),
  });
}

// h3 (etapa 9): "Anuleaza comanda" (proprietar/manager) — comanda proprie in asteptare,
// nemarcata "Am platit". Idempotent pe server (anulata deja → acelasi raspuns).
export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) =>
      api<BillingOrderDto>(`/billing/orders/${orderId}/cancel`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: BILLING_ORDERS_KEY }),
  });
}

// h3 (etapa 9): istoricul miscarilor de credite, cele mai noi primele, cu "Vezi mai multe".
export const CREDIT_HISTORY_KEY = ['billing', 'credit-history'] as const;
export const CREDIT_HISTORY_PAGE_SIZE = 20;
export function useCreditHistory(enabled = true) {
  return useInfiniteQuery({
    enabled,
    queryKey: CREDIT_HISTORY_KEY,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(CREDIT_HISTORY_PAGE_SIZE) });
      if (pageParam) qs.set('cursor', pageParam);
      return api<CreditHistoryPageDto | null>(`/billing/credit-history?${qs.toString()}`).then(
        (p) => p ?? { items: [], nextCursor: null },
      );
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
}

// D-OR-41: mesajele AI cumparate: soldul, ce mai da abonamentul luna asta si pachetele in vanzare (toata echipa le vede).
export const AI_MESSAGES_KEY = ['billing', 'ai-messages'] as const;
export function useAiMessages(enabled = true) {
  return useQuery({
    enabled,
    queryKey: AI_MESSAGES_KEY,
    queryFn: () => api<AiMessagesDto | null>('/billing/ai-messages').then((m) => m ?? null),
    ...FRESH,
  });
}

// Miscarile mesajelor cumparate, ca la istoricul creditelor: cele mai noi primele, cu "Vezi mai multe".
export const AI_MESSAGE_HISTORY_KEY = [...AI_MESSAGES_KEY, 'history'] as const;
export const AI_MESSAGE_HISTORY_PAGE_SIZE = 20;
export function useAiMessageHistory(enabled = true) {
  return useInfiniteQuery({
    enabled,
    queryKey: AI_MESSAGE_HISTORY_KEY,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(AI_MESSAGE_HISTORY_PAGE_SIZE) });
      if (pageParam) qs.set('cursor', pageParam);
      return api<AiMessageHistoryPageDto | null>(`/billing/ai-messages/history?${qs.toString()}`).then(
        (p) => p ?? { items: [], nextCursor: null },
      );
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    ...FRESH,
  });
}

// POST critic (3.2), ca la credite.
export function usePurchaseAiMessages() {
  const qc = useQueryClient();
  const request = useIdempotentApi();
  return useMutation({
    mutationFn: (aiMessagePackageId: string) =>
      request<PurchaseResultDto>('/billing/ai-messages/purchase', {
        method: 'POST',
        body: JSON.stringify({ aiMessagePackageId }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: BILLING_ORDERS_KEY }),
    // si la refuz: pachetul scos din vanzare sau abonamentul incheiat intre timp schimba ce arata sectiunea
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: AI_MESSAGES_KEY });
    },
  });
}

// --- admin ---
export function useAdminPayments(status?: 'PENDING' | 'CONFIRMED' | 'CANCELLED') {
  return useQuery({
    queryKey: ['admin', 'payments', status ?? 'all'],
    queryFn: () =>
      api<AdminBillingOrderItemDto[]>(`/admin/payments${status ? `?status=${status}` : ''}`),
    retry: false,
  });
}

export function useConfirmPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) =>
      api<BillingOrderDto>(`/admin/payments/${orderId}/confirm`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'payments'] });
      qc.invalidateQueries({ queryKey: ['admin', 'subscriptions'] });
      qc.invalidateQueries({ queryKey: ['admin', 'billing'] });
    },
  });
}

export function useCancelPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) =>
      api<BillingOrderDto>(`/admin/payments/${orderId}/cancel`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'payments'] }),
  });
}

// E-admin-platform-4 — date fiscale platforma + stare facturare + e-Factura (ruta manuala).
export function useBillingReadiness() {
  return useQuery({
    queryKey: ['admin', 'billing', 'readiness'],
    queryFn: () => api<BillingReadinessDto>('/admin/billing/readiness'),
    retry: false,
    staleTime: 60_000,
  });
}

export function useSellerDetails() {
  return useQuery({
    queryKey: ['admin', 'billing', 'seller'],
    queryFn: () => api<SellerDetailsDto>('/admin/billing/seller'),
    retry: false,
  });
}

export function useUpdateSellerDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SellerDetailsDto) =>
      api<BillingReadinessDto>('/admin/billing/seller', { method: 'PUT', body: JSON.stringify(input) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'billing'] });
      qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
    },
  });
}

export function useUpdateEInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, ...input }: UpdateEInvoiceInput & { orderId: string }) =>
      api<AdminBillingOrderItemDto>(`/admin/payments/${orderId}/e-invoice`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'payments'] });
      qc.invalidateQueries({ queryKey: ['admin', 'billing'] });
    },
  });
}

export function useAdminSubscriptions(companyId?: string) {
  return useQuery({
    queryKey: ['admin', 'subscriptions', companyId ?? 'all'],
    queryFn: () =>
      api<AdminSubscriptionItemDto[]>(
        `/admin/subscriptions${companyId ? `?companyId=${companyId}` : ''}`,
      ),
    retry: false,
  });
}

export function useGrantSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GrantSubscriptionInput) =>
      api<AdminSubscriptionItemDto>('/admin/subscriptions/grant', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'subscriptions'] }),
  });
}
