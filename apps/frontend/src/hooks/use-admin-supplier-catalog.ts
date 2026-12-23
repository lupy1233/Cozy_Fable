'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CatalogItemInput } from '@marketplace/shared';
import { api } from '@/lib/api';
import type { CatalogImportBatch } from '@/lib/quoting/types';

// Catalogul comun de materiale (docs/19 §2.3), scris doar de admin: articole, roluri, import / export.
const KEY = ['admin', 'supplier-catalog'] as const;
const BASE = '/admin/supplier-catalog';

export type SupplierPriceStatus = 'LIST' | 'ESTIMATED' | 'CONFIRMED';
export interface SupplierCatalogItemDto {
  id: string;
  roleCode: string;
  group: CatalogItemInput['group'];
  supplierName: string;
  supplierCode: string | null;
  nameRo: string;
  nameEn: string | null;
  unit: CatalogItemInput['unit'];
  price: number;
  currency: CatalogItemInput['currency'];
  attributes: Partial<CatalogItemInput['attributes']> | null;
  colorHex: string | null;
  grain: CatalogItemInput['grain'];
  status: SupplierPriceStatus;
  sourceUrl: string | null;
  priceUpdatedAt: string;
  priceCheckedAt: string | null;
  isActive: boolean;
}
export interface SupplierCatalogRoleDto {
  id: string;
  code: string;
  group: CatalogItemInput['group'];
  nameRo: string;
  nameEn: string;
  defaultUnit: CatalogItemInput['unit'];
  isActive: boolean;
  /** articole active cu pret, pe acest rol */
  activeItems: number;
}
export interface SupplierItemsQuery {
  search: string;
  group: string;
  status: string;
  page: number;
}
export const SUPPLIER_PAGE_SIZE = 25;

export function useSupplierCatalogItems(q: SupplierItemsQuery) {
  return useQuery({
    queryKey: [...KEY, 'items', q],
    queryFn: () => {
      const p = new URLSearchParams({ page: String(q.page), pageSize: String(SUPPLIER_PAGE_SIZE) });
      if (q.search) p.set('search', q.search);
      if (q.group) p.set('group', q.group);
      if (q.status) p.set('status', q.status);
      return api<{ items: SupplierCatalogItemDto[]; total: number; page: number; pageSize: number }>(`${BASE}/items?${p}`);
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useSupplierCatalogRoles() {
  return useQuery({ queryKey: [...KEY, 'roles'], queryFn: () => api<SupplierCatalogRoleDto[]>(`${BASE}/roles`), retry: false });
}

function useCatalogMutation<V, R>(mutationFn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
}

const send = (method: string, body?: unknown) => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const useSaveSupplierItem = () =>
  useCatalogMutation(({ id, input }: { id: string | null; input: CatalogItemInput }) =>
    api<SupplierCatalogItemDto>(id ? `${BASE}/items/${id}` : `${BASE}/items`, send(id ? 'PATCH' : 'POST', input)),
  );

export const useConfirmSupplierPrice = () => useCatalogMutation((id: string) => api<SupplierCatalogItemDto>(`${BASE}/items/${id}/checked`, send('POST')));

export const fetchSupplierExport = () => api<{ fileName: string; content: string }>(`${BASE}/export`, { cache: 'no-store' });

// previzualizarea nu schimba nimic in catalog, deci nu reimprospateaza lista
export const usePreviewSupplierImport = () =>
  useMutation({ mutationFn: (input: { csv: string; fileName: string }) => api<CatalogImportBatch>(`${BASE}/imports`, send('POST', input)) });
export const useApplySupplierImport = () => useCatalogMutation((id: string) => api<{ count: number }>(`${BASE}/imports/${id}/apply`, send('POST')));
export const useDiscardSupplierImport = () => useMutation({ mutationFn: (id: string) => api(`${BASE}/imports/${id}/discard`, send('POST')) });
