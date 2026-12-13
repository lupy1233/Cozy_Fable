'use client';

import { cheapestPlanWithFeature, type PlanFeatureKey, type SubscriptionPlanDto } from '@marketplace/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useSubscriptionPlans } from '@/hooks/use-billing';
import { planSentenceName } from '@/lib/plan-label';
import { cn } from '@/lib/utils';

// PL-1 (D-OR-24, D-OR-30): „Disponibil cu {plan}” = cel mai ieftin plan activ, cumparabil, care are cheia (functia
// comuna din shared). Numele vine din Admin (date, nu cod); planurile seed-uite fara nume primesc eticheta codului.
// Fara un astfel de plan → nimic (apelantul pastreaza textul lui general, „Vezi planurile”).
export function useUnlockingPlan(feature: PlanFeatureKey): { name: string | null; plan: SubscriptionPlanDto | null } {
  const locale = useLocale();
  const plans = useSubscriptionPlans();
  const plan = cheapestPlanWithFeature(plans.data, feature);
  if (!plan) return { name: null, plan: null };
  const name = planSentenceName({ code: plan.tier, nameRo: plan.nameRo, nameEn: plan.nameEn }, locale) || plan.tier;
  return { name, plan };
}

// Textul scurt „Disponibil cu Gold” (folosit si de butonul inactiv din OR-5a, D-OR-24).
export function AvailableWithPlan({ feature, className }: { feature: PlanFeatureKey; className?: string }) {
  const t = useTranslations('Billing');
  const { name } = useUnlockingPlan(feature);
  if (!name) return null;
  return (
    <span className={cn('font-medium', className)} data-testid={`available-with-${feature}`}>
      {t('availableWith', { plan: name })}
    </span>
  );
}
