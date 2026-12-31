'use client';

import type { BillingOrderDto, BillingOrderType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';

type Translate = ReturnType<typeof useTranslations<'Billing'>>;

// Ce s-a cumparat, dupa felul platii. Record peste toate felurile: unul nou nu compileaza pana nu are numele lui
// (la fel si textele `Billing.orderKind`, verificate in order-kind.test).
const LABEL: Record<BillingOrderType, (tb: Translate, order: BillingOrderDto) => string> = {
  SUBSCRIPTION: (tb, o) => tb('planLabel', { tier: o.planTier ?? '' }),
  CREDIT_PACKAGE: (tb, o) => tb('packageLabel', { n: o.credits ?? 0 }),
  AI_MESSAGE_PACKAGE: (tb, o) => tb('aiPackageLabel', { n: o.aiMessages ?? 0 }),
};

export function useOrderLabel(): (order: BillingOrderDto) => string {
  const tb = useTranslations('Billing');
  return (order) => LABEL[order.orderType](tb, order);
}
