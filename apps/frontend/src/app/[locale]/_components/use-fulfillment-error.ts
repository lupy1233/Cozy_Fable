'use client';

import { useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api';

/** textul erorii API pe cod (Fulfillment.apiErrors.<COD>), cu varianta generala; null = fara eroare */
export function useFulfillmentError(): (m: { error: unknown }) => string | null {
  const t = useTranslations('Fulfillment');
  return ({ error }) => {
    if (!error) return null;
    return error instanceof ApiError && t.has(`apiErrors.${error.code}`) ? t(`apiErrors.${error.code}`) : t('apiErrors.INTERNAL_ERROR');
  };
}
