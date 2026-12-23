'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api';

export function useGroupLabel() {
  const t = useTranslations('Quoting.catalogPage.groups');
  return (g: string) => (t.has(g) ? t(g) : g);
}

export const roleName = (r: { nameRo: string; nameEn: string; code: string }, locale: string) =>
  // multe roluri au in engleza doar codul: atunci numele romanesc e mai clar
  locale === 'en' && r.nameEn && r.nameEn !== r.code ? r.nameEn : r.nameRo;

export function useCatalogMoney() {
  const tag = useLocale() === 'en' ? 'en-GB' : 'ro-RO';
  return (v: number, currency?: string | null) => `${new Intl.NumberFormat(tag, { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v)} ${currency ?? ''}`.trim();
}

export function useCatalogError() {
  const t = useTranslations('AdminSupplierCatalog.apiErrors');
  return (err: unknown) => {
    const code = err instanceof ApiError ? err.code : 'GENERIC';
    return t.has(code) ? t(code) : t('GENERIC');
  };
}
