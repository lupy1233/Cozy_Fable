'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminCompanySiteDto, CompanySitePhotosDto, CompanySiteSourceInput } from '@marketplace/shared';
import { api } from '@/lib/api';

// D-E15-3: pozele aduse de pe site-ul firmei. Fiecare actiune intoarce starea intreaga, pusa direct in cache.
const KEY = ['company', 'site-photos'] as const;
const BASE = '/companies/me/site-photos';
// cat timp cautarea e la rand sau ruleaza
const SEARCH_POLL_MS = 4000;

export function useCompanySitePhotos(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: KEY,
    queryFn: () => api<CompanySitePhotosDto>(BASE),
    retry: false,
    refetchInterval: (query) => (query.state.data?.available && query.state.data.status === 'QUEUED' ? SEARCH_POLL_MS : false),
  });
}

function useSiteAction<T>(request: (input: T) => Promise<CompanySitePhotosDto>, after?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data) => {
      qc.setQueryData(KEY, data);
      if (after) void qc.invalidateQueries({ queryKey: [after] });
    },
  });
}

export const useSaveCompanySite = () =>
  useSiteAction((input: CompanySiteSourceInput) => api<CompanySitePhotosDto>(`${BASE}/source`, { method: 'PUT', body: JSON.stringify(input) }));

export const useWithdrawCompanySiteConsent = () =>
  useSiteAction((_: void) => api<CompanySitePhotosDto>(`${BASE}/consent`, { method: 'DELETE' }));

export const useSearchCompanySite = () =>
  useSiteAction((_: void) => api<CompanySitePhotosDto>(`${BASE}/search`, { method: 'POST' }));

export const useAddSitePhotoToPortfolio = () =>
  useSiteAction(
    ({ id, title }: { id: string; title: string }) =>
      api<CompanySitePhotosDto>(`${BASE}/${id}/portfolio`, { method: 'POST', body: JSON.stringify({ title }) }),
    'company',
  );

export const useDismissSitePhoto = () =>
  useSiteAction((id: string) => api<CompanySitePhotosDto>(`${BASE}/${id}`, { method: 'DELETE' }));

// Fisa firmei din Admin: adresa + acordul (null = firma nu a completat nimic)
export function useAdminCompanySite(companyId: string) {
  return useQuery({
    queryKey: ['admin', 'companies', companyId, 'site'],
    queryFn: () => api<AdminCompanySiteDto | null>(`/admin/companies/${companyId}/site`).then((r) => r ?? null),
    enabled: companyId.length > 0,
    retry: false,
  });
}
