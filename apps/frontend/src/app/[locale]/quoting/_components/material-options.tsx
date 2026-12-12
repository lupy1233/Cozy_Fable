'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';
import type { QuotingCatalogItem } from '@/lib/quoting/types';

// OR-4 — numele unui articol de catalog in limba paginii (nameEn in engleza, cand exista)
export function useCatalogName(catalog: Map<string, QuotingCatalogItem>) {
  const locale = useLocale();
  return useCallback(
    (id: string | null | undefined, fallback?: string | null): string | null => {
      const item = id ? catalog.get(id) : undefined;
      if (!item) return fallback ?? null;
      return (locale === 'en' && item.nameEn) || item.name;
    },
    [catalog, locale],
  );
}

type SheetGroup = 'SHEET' | 'MDF_FINISHED';
const GROUP_KIND: Record<SheetGroup, 'PAL' | 'MDF'> = { SHEET: 'PAL', MDF_FINISHED: 'MDF' };

/* optiunile unui select de material, grupate pe PAL / MDF (eticheta grupei din traduceri, fara prefixul „PAL · ” pe
   fiecare rand). Valoarea curenta care nu e in lista (material inactiv sau scos din catalog) apare separat, marcata, ca
   selectul sa arate materialul calculat, nu primul rand (select-shows-first-option-for-unmatched-value). */
export function MaterialOptions({ items, current, catalog, groups }: { items: QuotingCatalogItem[]; current: string | undefined; catalog: Map<string, QuotingCatalogItem>; groups: SheetGroup[] }) {
  const t = useTranslations('Quoting.list');
  const tm = useTranslations('Quoting.material');
  const name = useCatalogName(catalog);
  const listed = !current || items.some((i) => i.id === current && i.active && (groups as string[]).includes(i.group));
  return (
    <>
      {!listed && current && <option value={current}>{catalog.has(current) ? t('inactive', { name: name(current) ?? current }) : t('missing', { id: current })}</option>}
      {groups.map((g) => {
        const list = items.filter((i) => i.group === g && i.active);
        return list.length ? (
          <optgroup key={g} label={tm(GROUP_KIND[g])}>
            {list.map((i) => (
              <option key={i.id} value={i.id}>
                {name(i.id, i.name)}
              </option>
            ))}
          </optgroup>
        ) : null;
      })}
    </>
  );
}
