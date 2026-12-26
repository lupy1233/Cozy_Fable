'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';
import type { Part } from './viewer-model';

/* Productie — numele unei piese, ca in lista din pagina: in romana cel din motor; in engleza felul placii (motorul scrie romaneste).
   Piesele de mobilier au nume proprii, deci raman cum sunt. */
export function usePartName(): (part: Pick<Part, 'kind' | 'name'>) => string {
  const t = useTranslations('Quoting.production.kinds'), locale = useLocale();
  return useCallback((part) => (locale === 'en' && part.kind !== 'FURNITURE' && t.has(part.kind) ? t(part.kind) : part.name), [t, locale]);
}
