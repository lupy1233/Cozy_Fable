'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AttachmentDto, PresignUploadResultDto, QuotingCommonCatalogResultDto, QuotingOnboardingStatusDto } from '@marketplace/shared';
import { api } from '@/lib/api';
import { waitForSafeUpload } from '@/lib/upload-scan';
import { DOCUMENT_KEYS } from './use-quoting-documents';
import { afterCatalogChange } from './use-quoting-settings';

// OR-4 2d — asistentul de pornire: starea pasilor (dedusa pe server din date), catalogul comun dintr-un clic si logo-ul
// firmei (adresa presemnata → PUT direct in storage → confirmare pana la scanul SAFE).
export const ONBOARDING_KEYS = {
  status: ['quoting', 'onboarding'] as const,
};

export function useOnboardingStatus(enabled = true) {
  return useQuery({
    queryKey: ONBOARDING_KEYS.status,
    queryFn: () => api<QuotingOnboardingStatusDto>('/quoting/onboarding'),
    enabled,
    retry: false,
    staleTime: 0,
  });
}

export function useAdoptCommonCatalog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<QuotingCommonCatalogResultDto>('/quoting/onboarding/common-catalog', { method: 'POST' }),
    onSettled: () => {
      afterCatalogChange(qc);
      void qc.invalidateQueries({ queryKey: ONBOARDING_KEYS.status });
    },
  });
}

export function useUploadQuotingLogo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<AttachmentDto> => {
      const mimeType = file.type;
      const presign = await api<PresignUploadResultDto>('/quoting/logo', {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, mimeType, sizeBytes: file.size }),
      });
      const put = await fetch(presign.uploadUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: file });
      if (!put.ok) throw new Error('upload failed');
      return waitForSafeUpload(() => api<AttachmentDto>(`/quoting/logo/${presign.attachmentId}/confirm`, { method: 'POST' }));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ONBOARDING_KEYS.status });
      void qc.invalidateQueries({ queryKey: DOCUMENT_KEYS.header });
    },
  });
}

export function useRemoveQuotingLogo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ removed: number }>('/quoting/logo', { method: 'DELETE' }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ONBOARDING_KEYS.status });
      void qc.invalidateQueries({ queryKey: DOCUMENT_KEYS.header });
    },
  });
}
