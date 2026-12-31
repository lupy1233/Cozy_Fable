'use client';

import type { AdminBillingOrderItemDto, BillingOrderType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';

interface KindText {
  /** numele felului de comanda */
  kind: string;
  /** ce primeste firma dupa confirmarea platii, in propozitia din fereastra de verificare */
  delivered: string;
  /** ce s-a comandat, cu numele planului sau cu marimea pachetului */
  detail: (t: ReturnType<typeof useTranslations>, o: AdminBillingOrderItemDto) => string;
}

// Textele unei comenzi, dupa felul ei. Record peste toate felurile: unul nou nu compileaza pana nu are textele lui.
const KIND_TEXT: Record<BillingOrderType, KindText> = {
  SUBSCRIPTION: {
    kind: 'orderType.SUBSCRIPTION',
    delivered: 'delivered.SUBSCRIPTION',
    detail: (t, o) => t('planLabel', { tier: o.planTier ?? '' }),
  },
  CREDIT_PACKAGE: {
    kind: 'orderType.CREDIT_PACKAGE',
    delivered: 'delivered.CREDIT_PACKAGE',
    detail: (t, o) => t('packageLabel', { n: o.credits ?? 0 }),
  },
  AI_MESSAGE_PACKAGE: {
    kind: 'orderType.AI_MESSAGE_PACKAGE',
    delivered: 'delivered.AI_MESSAGE_PACKAGE',
    detail: (t, o) => t('aiPackageLabel', { n: o.aiMessages ?? 0 }),
  },
};

export function useOrderText() {
  const t = useTranslations('AdminPayments');
  return {
    kind: (o: AdminBillingOrderItemDto) => t(KIND_TEXT[o.orderType].kind),
    delivered: (o: AdminBillingOrderItemDto) => t(KIND_TEXT[o.orderType].delivered),
    detail: (o: AdminBillingOrderItemDto) => KIND_TEXT[o.orderType].detail(t, o),
  };
}
