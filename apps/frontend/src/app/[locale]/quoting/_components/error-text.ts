'use client';

import { PRICING_INPUT_ERROR_CODES } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { ApiError } from '@/lib/api';

// OR-4 — erorile spatiului de lucru pe COD, cu textele din Quoting.apiErrors / Quoting.pricingErrors (invarianta 3.10):
// codul de pret vine din details.pricing al unui 400 (server) sau din PricingInputError.code (motorul din browser).
// Mesajul brut al serverului nu se arata (e in engleza); un cod necunoscut primeste textul generic.
const PRICING = new Set<string>(PRICING_INPUT_ERROR_CODES);

export function pricingCodeOf(e: unknown): string | null {
  if (e instanceof ApiError) {
    const pricing = (e.details as { pricing?: unknown } | undefined)?.pricing;
    return typeof pricing === 'string' && PRICING.has(pricing) ? pricing : null;
  }
  if (e && typeof e === 'object' && 'code' in e) {
    const code = (e as { code?: unknown }).code;
    return typeof code === 'string' && PRICING.has(code) ? code : null;
  }
  return null;
}

export function useQuotingErrorText(): (e: unknown) => string {
  const t = useTranslations('Quoting');
  return useCallback(
    (e: unknown) => {
      const pricing = pricingCodeOf(e);
      if (pricing && t.has(`pricingErrors.${pricing}`)) return t(`pricingErrors.${pricing}`);
      if (e instanceof ApiError) {
        if (t.has(`apiErrors.${e.code}`)) return t(`apiErrors.${e.code}`);
        if (!e.status || e.status >= 500) return t('apiErrors.INTERNAL_ERROR');
        return t('errors.generic');
      }
      // fetch respins (fara retea, server oprit): TypeError
      if (e instanceof TypeError) return t('errors.network');
      return t('errors.generic');
    },
    [t],
  );
}
