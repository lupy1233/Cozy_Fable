'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CompanyInspirationSubmissionDto,
  CompanyInspirationSubmissionInput,
  CompanyInspirationUpdateInput,
} from '@marketplace/shared';
import { api } from '@/lib/api';

// PL-3 (D-OR-36): lucrarile firmei trimise in Caietul de idei (stare: in asteptare / aprobata / respinsa).
export const COMPANY_INSPIRATION_KEY = ['company', 'inspiration-submissions'] as const;

export function useCompanyInspirationSubmissions(enabled = true) {
  return useQuery({
    enabled,
    queryKey: COMPANY_INSPIRATION_KEY,
    queryFn: () => api<CompanyInspirationSubmissionDto[]>('/inspiration/company/submissions').then((r) => r ?? []),
    retry: false,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: COMPANY_INSPIRATION_KEY });
    void qc.invalidateQueries({ queryKey: ['inspiration'] });
  };
}

export function useSubmitCompanyInspiration() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: CompanyInspirationSubmissionInput) =>
      api<CompanyInspirationSubmissionDto>('/inspiration/company/submissions', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: invalidate,
  });
}

export function useUpdateCompanyInspiration() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CompanyInspirationUpdateInput }) =>
      api<CompanyInspirationSubmissionDto>(`/inspiration/company/submissions/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: invalidate,
  });
}

export function useWithdrawCompanyInspiration() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<{ ok: true }>(`/inspiration/company/submissions/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}
