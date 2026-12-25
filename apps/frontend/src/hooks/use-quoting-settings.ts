'use client';

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { QuotingRuleSectionKey } from '@marketplace/shared';
import { api } from '@/lib/api';
import { QUOTING_KEYS } from './use-quoting';
import { PRODUCTION_KEYS } from './use-quoting-production';
import type {
  CatalogImportBatch,
  CatalogOverviewDto,
  QuotingRecipesDto,
  QuotingRulesDto,
  QuotingTemplateDto,
  QuotingTemplateInputDto,
  SupplierSearchDto,
} from '@/lib/quoting/types';

// OR-4 2c — datele paginilor catalogului, regulilor si sabloanelor. Orice schimbare de pret, de reguli sau de catalog
// schimba amprenta (`catalogStamp` din /quoting/access): accesul se reciteste pe loc, deci un proiect deschis in aceeasi
// fila (sau in alta, la citirea accesului de la 60 s / revenirea in fereastra) isi reincarca datele motorului si se
// recalculeaza — pe calea din browser si pe cea prin server (useLivePricing, „freshness”).
export const QUOTING_SETTINGS_KEYS = {
  overview: ['quoting', 'catalog-overview'] as const,
  supplier: (q: string, group: string, page: number) => ['quoting', 'catalog-supplier', q, group, page] as const,
  rules: ['quoting', 'rules'] as const,
  recipes: ['quoting', 'recipes'] as const,
  imports: ['quoting', 'catalog-imports'] as const,
};

export function afterCatalogChange(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: QUOTING_KEYS.access });
  void qc.invalidateQueries({ queryKey: QUOTING_SETTINGS_KEYS.overview });
  void qc.invalidateQueries({ queryKey: ['quoting', 'catalog'] });
  void qc.invalidateQueries({ queryKey: ['quoting', 'catalog-supplier'] });
  void qc.invalidateQueries({ queryKey: ['quoting', 'engine'] });
  // docs/23: productia (gaurile, fisierele) facuta cu regulile de dinainte nu mai are voie pe ecran la redeschidere; cea
  // deschisa acum se recalculeaza
  qc.removeQueries({ queryKey: PRODUCTION_KEYS.all, type: 'inactive' });
  void qc.invalidateQueries({ queryKey: PRODUCTION_KEYS.all });
  // OR-4 2d: starea asistentului de pornire e dedusa din catalog si din reguli
  void qc.invalidateQueries({ queryKey: ['quoting', 'onboarding'] });
}

export function useCatalogOverview(enabled = true) {
  return useQuery({
    queryKey: QUOTING_SETTINGS_KEYS.overview,
    queryFn: () => api<CatalogOverviewDto>('/quoting/catalog/overview'),
    enabled,
    retry: false,
    staleTime: 15_000,
  });
}

export function useSupplierSearch(q: string, group: string, page: number, enabled: boolean) {
  return useQuery({
    queryKey: QUOTING_SETTINGS_KEYS.supplier(q, group, page),
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (q.trim()) p.set('search', q.trim());
      if (group) p.set('group', group);
      return api<SupplierSearchDto>(`/quoting/catalog/supplier?${p.toString()}`);
    },
    enabled,
    retry: false,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });
}

export interface SelectionInput {
  isActive?: boolean;
  priceOverride?: number | null;
  currencyOverride?: 'RON' | 'EUR' | null;
  confirmPrice?: boolean;
}

export function useUpsertSelection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ supplierItemId, input }: { supplierItemId: string; input: SelectionInput }) =>
      api<{ id: string }>(`/quoting/catalog/selections/${supplierItemId}`, { method: 'PUT', body: JSON.stringify(input) }),
    onSettled: () => afterCatalogChange(qc),
  });
}

export function useSetRoleDefault() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ roleCode, target }: { roleCode: string; target: { supplierItemId: string } | { companyItemId: string } | null }) =>
      target
        ? api(`/quoting/catalog/role-defaults/${encodeURIComponent(roleCode)}`, { method: 'PUT', body: JSON.stringify(target) })
        : api(`/quoting/catalog/role-defaults/${encodeURIComponent(roleCode)}`, { method: 'DELETE' }),
    onSettled: () => afterCatalogChange(qc),
  });
}

export function useUpdateOwnItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: { listPrice?: number; currency?: 'RON' | 'EUR'; isActive?: boolean } }) =>
      api<{ id: string }>(`/quoting/catalog/items/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSettled: () => afterCatalogChange(qc),
  });
}

/* ------------------------------ import / export (D-OR-10: previzualizare → aplicare) ------------------------------ */
export async function fetchCatalogExport(): Promise<{ fileName: string; content: string }> {
  return api<{ fileName: string; contentType: string; content: string }>('/quoting/catalog/export', { cache: 'no-store' });
}

export function usePreviewImport() {
  return useMutation({
    mutationFn: (input: { csv: string; fileName: string }) => api<CatalogImportBatch>('/quoting/catalog/imports', { method: 'POST', body: JSON.stringify(input) }),
  });
}

export function useApplyImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => api<{ id: string; status: 'APPLIED'; count: number }>(`/quoting/catalog/imports/${batchId}/apply`, { method: 'POST' }),
    onSettled: () => afterCatalogChange(qc),
  });
}

export function useDiscardImport() {
  return useMutation({
    mutationFn: (batchId: string) => api(`/quoting/catalog/imports/${batchId}/discard`, { method: 'POST' }),
  });
}

/* ------------------------------ regulile si retetele ------------------------------ */
export function useQuotingRules(enabled = true) {
  return useQuery({
    queryKey: QUOTING_SETTINGS_KEYS.rules,
    queryFn: () => api<QuotingRulesDto>('/quoting/rules'),
    enabled,
    retry: false,
    staleTime: 15_000,
  });
}

// PUT inlocuieste sectiunile trimise intregi (serverul le imbina peste cele stocate pe cheia sectiunii): pagina trimite
// mereu sectiunea intreaga citita, cu campurile schimbate, ca nimic din ce nu se vede pe pagina sa nu se piarda
export function useUpdateRules() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sections: Partial<Record<QuotingRuleSectionKey, Record<string, unknown>>>) =>
      api<QuotingRulesDto>('/quoting/rules', { method: 'PUT', body: JSON.stringify(sections) }),
    onSuccess: (data) => qc.setQueryData(QUOTING_SETTINGS_KEYS.rules, data),
    onSettled: () => afterCatalogChange(qc),
  });
}

export function useQuotingRecipes(enabled = true) {
  return useQuery({
    queryKey: QUOTING_SETTINGS_KEYS.recipes,
    queryFn: () => api<QuotingRecipesDto>('/quoting/catalog/recipes?recipeSet=v2'),
    enabled,
    retry: false,
    staleTime: 15_000,
  });
}

export function useSaveRecipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string; appliesTo: string; recipeSet: 'v1' | 'v2'; lines: unknown[]; isActive: boolean }) =>
      api('/quoting/catalog/recipes', { method: 'PUT', body: JSON.stringify(input) }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: QUOTING_SETTINGS_KEYS.recipes });
      afterCatalogChange(qc);
    },
  });
}

export function useResetRecipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, recipeSet }: { code: string; recipeSet: string }) =>
      api(`/quoting/catalog/recipes/${encodeURIComponent(recipeSet)}/${encodeURIComponent(code)}`, { method: 'DELETE' }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: QUOTING_SETTINGS_KEYS.recipes });
      afterCatalogChange(qc);
    },
  });
}

/* ------------------------------ sabloanele ------------------------------ */
export function useCreateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: QuotingTemplateInputDto) => api<{ id: string }>('/quoting/templates', { method: 'POST', body: JSON.stringify(input) }),
    onSettled: () => void qc.invalidateQueries({ queryKey: QUOTING_KEYS.templates }),
  });
}

export function useUpdateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: Partial<QuotingTemplateInputDto> }) =>
      api<{ id: string }>(`/quoting/templates/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    onSettled: () => void qc.invalidateQueries({ queryKey: QUOTING_KEYS.templates }),
  });
}

export function useArchiveTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/quoting/templates/${id}/archive`, { method: 'POST' }),
    onMutate: (id) => {
      // dispare imediat din lista; la eroare lista se reciteste
      qc.setQueryData<QuotingTemplateDto[]>(QUOTING_KEYS.templates, (old) => old?.filter((t) => t.id !== id));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: QUOTING_KEYS.templates }),
  });
}
