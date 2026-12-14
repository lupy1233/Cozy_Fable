'use client';

import { useQuery } from '@tanstack/react-query';
import type { ClaimEstimateDto, EstimateReportDto } from '@marketplace/shared';
import { api } from '@/lib/api';

// OR-8a — „Estimare cu prețurile tale” pe fisa de lucru (dupa preluare). Ruleaza motorul pe server si numara in contorul
// de calcule al membrului, deci se cere doar cat tabul e deschis, o data pe amprenta catalogului, fara reincercari.
export const ESTIMATE_KEYS = {
  claim: (claimSlotId: string, catalogStamp: string | null) => ['quoting', 'claim-estimate', claimSlotId, catalogStamp] as const,
  report: ['admin', 'sizing', 'estimate-report'] as const,
};

export function useClaimEstimate(claimSlotId: string, catalogStamp: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ESTIMATE_KEYS.claim(claimSlotId, catalogStamp),
    queryFn: () => api<ClaimEstimateDto>(`/quoting/claims/${claimSlotId}/estimate`),
    enabled: enabled && !!claimSlotId,
    retry: false,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

// Admin → Marime proiect: raportul se cere la apasare (calculeaza volumele lipsa prin piscina)
export function useEstimateReport(enabled: boolean) {
  return useQuery({
    queryKey: ESTIMATE_KEYS.report,
    queryFn: () => api<EstimateReportDto>('/admin/sizing/estimate-report'),
    enabled,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}
