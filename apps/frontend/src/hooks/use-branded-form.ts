'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminBrandedFormInput,
  AttachmentDto,
  BrandedFormDto,
  BrandedFormPublicDto,
  BrandedFormSettingsInput,
  PresignUploadResultDto,
  RequestDto,
  RequestVisibilityDto,
} from '@marketplace/shared';
import { api } from '@/lib/api';
import { waitForSafeUpload } from '@/lib/upload-scan';

// PL-3 (D-OR-36): formularul de cerere cu brandul firmei — pagina publica /f/<slug>, legarea ciornei de firma,
// setarile firmei (dupa pornirea de catre admin), panoul din Admin si „Trimite in marketplace” al clientului.
export const BRANDED_FORM_KEYS = {
  public: (slug: string) => ['branded-form', 'public', slug] as const,
  mine: ['branded-form', 'mine'] as const,
  admin: (companyId: string) => ['branded-form', 'admin', companyId] as const,
};

// aceeasi cheie ca useDraft (hooks/use-requests)
const draftKey = (token: string) => ['request', 'draft', token] as const;

export function usePublicBrandedForm(slug: string) {
  return useQuery({
    queryKey: BRANDED_FORM_KEYS.public(slug),
    queryFn: () => api<BrandedFormPublicDto>(`/branded-forms/${encodeURIComponent(slug)}`),
    enabled: slug.length > 0,
    retry: false,
  });
}

// ciorna (tokenul anonim) trimisa doar firmei din formular / inapoi in marketplace
export function useAttachBrandedForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ token, slug }: { token: string; slug: string }) =>
      api<RequestDto>(`/requests/drafts/${token}/branded-form`, { method: 'POST', body: JSON.stringify({ slug }) }),
    onSuccess: (data, { token }) => qc.setQueryData(draftKey(token), data),
  });
}

export function useDetachBrandedForm(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<RequestDto>(`/requests/drafts/${token}/branded-form`, { method: 'DELETE' }),
    onSuccess: (data) => qc.setQueryData(draftKey(token), data),
  });
}

// cererea directa nepreluata / refuzata → clientul o trimite in marketplace (devine cerere obisnuita)
export function useSendToMarketplace(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<RequestDto>(`/requests/${id}/send-to-marketplace`, { method: 'POST' }),
    onSuccess: (data) => {
      qc.setQueryData(['request', id], data);
      // cardul „Cine vede cererea” nu mai numeste firma nici pana vine raspunsul nou
      qc.setQueryData<RequestVisibilityDto>(['request', id, 'visibility'], (v) => v && { ...v, directCompanyName: null, projectVisibleInMarketplace: true });
      void qc.invalidateQueries({ queryKey: ['request', id, 'visibility'] });
      // lista si lucrurile de facut de pe „acasă”
      void qc.invalidateQueries({ queryKey: ['requests'] });
    },
  });
}

// --- firma ---
export function useCompanyBrandedForm(enabled = true) {
  return useQuery({
    queryKey: BRANDED_FORM_KEYS.mine,
    queryFn: async () => (await api<{ form: BrandedFormDto | null }>('/companies/me/branded-form')).form,
    enabled,
    retry: false,
  });
}

export function useUpdateCompanyBrandedForm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: BrandedFormSettingsInput) =>
      api<BrandedFormDto>('/companies/me/branded-form', { method: 'PATCH', body: JSON.stringify(input) }),
    onSuccess: (data) => qc.setQueryData(BRANDED_FORM_KEYS.mine, data),
  });
}

// --- admin ---
export function useAdminBrandedForm(companyId: string) {
  return useQuery({
    queryKey: BRANDED_FORM_KEYS.admin(companyId),
    queryFn: async () => (await api<{ form: BrandedFormDto | null }>(`/admin/companies/${companyId}/branded-form`)).form,
    enabled: companyId.length > 0,
    retry: false,
  });
}

export function useUpsertAdminBrandedForm(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AdminBrandedFormInput) =>
      api<BrandedFormDto>(`/admin/companies/${companyId}/branded-form`, { method: 'PUT', body: JSON.stringify(input) }),
    onSuccess: (data) => qc.setQueryData(BRANDED_FORM_KEYS.admin(companyId), data),
  });
}

// logo-ul formularului: adresa presemnata → PUT direct in storage → confirmare pana la scanul SAFE
export function brandedFormBase(scope: { kind: 'company' } | { kind: 'admin'; companyId: string }) {
  return scope.kind === 'company' ? '/companies/me/branded-form' : `/admin/companies/${scope.companyId}/branded-form`;
}

export function useBrandedFormLogo(scope: { kind: 'company' } | { kind: 'admin'; companyId: string }) {
  const qc = useQueryClient();
  const base = brandedFormBase(scope);
  const key = scope.kind === 'company' ? BRANDED_FORM_KEYS.mine : BRANDED_FORM_KEYS.admin(scope.companyId);
  const invalidate = () => void qc.invalidateQueries({ queryKey: key });
  const upload = useMutation({
    mutationFn: async (file: File): Promise<AttachmentDto> => {
      const mimeType = file.type;
      const presign = await api<PresignUploadResultDto>(`${base}/logo`, {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, mimeType, sizeBytes: file.size }),
      });
      const put = await fetch(presign.uploadUrl, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: file });
      if (!put.ok) throw new Error('upload failed');
      return waitForSafeUpload(() => api<AttachmentDto>(`${base}/logo/${presign.attachmentId}/confirm`, { method: 'POST' }));
    },
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: () => api<{ removed: number }>(`${base}/logo`, { method: 'DELETE' }),
    onSettled: invalidate,
  });
  return { upload, remove };
}
