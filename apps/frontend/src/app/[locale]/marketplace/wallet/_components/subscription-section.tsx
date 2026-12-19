'use client';

import { cheapestPlanWithFeature, planFeatureUsable, type EntitlementsDto, type SubscriptionDetailDto, type SubscriptionPlanDto } from '@marketplace/shared';
import { Check, Minus } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useMoney } from '@/hooks/use-money';
import { formatAmount } from '@/lib/money';
import { planDisplayName, planSentenceName } from '@/lib/plan-label';
import { cn } from '@/lib/utils';
import { FirmSection } from '../../../_firm/section';
import { Badge, Btn, Loading, Notice } from '../../../admin/_ui';

const EXPIRING_DAYS = 7;

// Abonament — starea planului curent + planurile disponibile (PO 2026-08-19).
// `id="subscription"` e tinta linkurilor din alte pagini (/marketplace/wallet#subscription).
export function SubscriptionSection({
  subscriptionPending,
  subscriptionLoaded,
  subscription,
  plansPending,
  plansLoaded,
  plans,
  entitlements,
  canBuy,
  payDisabled,
  onBuy,
}: {
  subscriptionPending: boolean;
  /** raspuns primit (cu sau fara abonament); false dupa incarcare = eroare */
  subscriptionLoaded: boolean;
  subscription: SubscriptionDetailDto | null;
  plansPending: boolean;
  plansLoaded: boolean;
  plans: SubscriptionPlanDto[] | undefined;
  /** E-admin-platform-58: ce include planul activ (acces marketplace) */
  entitlements: EntitlementsDto | null | undefined;
  canBuy: boolean;
  payDisabled: boolean;
  onBuy: (plan: SubscriptionPlanDto) => void;
}) {
  const t = useTranslations('Marketplace');
  const tb = useTranslations('Billing');
  const format = useFormatter();
  const locale = useLocale();
  const money = useMoney();
  const sub = subscription;

  const currentPlanName = (s: SubscriptionDetailDto) => {
    const known =
      plans?.find((p) => p.id === s.planId) ?? (entitlements?.planId === s.planId ? entitlements : null);
    return known
      ? planDisplayName({ code: s.tier, nameRo: known.nameRo, nameEn: known.nameEn }, locale)
      : s.tier;
  };

  // PL-1 (D-OR-24, D-OR-30): planul care deblocheaza Ofertarea (cel mai ieftin activ, cumparabil); fara el → doar textul
  const quotingPlan = cheapestPlanWithFeature(plans, 'QUOTING_TOOL');
  const quotingPlanName = quotingPlan
    ? planSentenceName({ code: quotingPlan.tier, nameRo: quotingPlan.nameRo, nameEn: quotingPlan.nameEn }, locale) || quotingPlan.tier
    : null;

  const renderStatus = () => {
    if (subscriptionPending) return <Loading rows={2} className="adm-inner" />;
    if (sub) {
      const expiring = sub.daysLeft <= EXPIRING_DAYS;
      return (
        <Notice
          role="status"
          tone={expiring ? 'orange' : 'green'}
          title={
            <>
              {sub.status === 'ACTIVE'
                ? t('subscription.activeLine', { plan: currentPlanName(sub) })
                : `${currentPlanName(sub)} · ${t(`subscription.statusValue.${sub.status}`)}`}{' '}
              {t('subscription.expires', { date: format.dateTime(new Date(sub.expiresAt), { dateStyle: 'medium' }) })}
              {' · '}
              {t('subscription.daysLeft', { n: sub.daysLeft })} {sub.isTrial && <Badge tone="blue">{t('subscription.trial')}</Badge>}
            </>
          }
        >
          {entitlements?.planCode && (
            <div>
              {entitlements.features.MARKETPLACE_ACCESS.enabled
                ? t('subscription.marketplaceAccess.included')
                : t('subscription.marketplaceAccess.notIncluded')}
            </div>
          )}
          {entitlements?.planCode && !entitlements.features.QUOTING_TOOL.enabled && (
            <div data-testid="subscription-quoting-missing">
              {t('subscription.quotingMissing')}
              {quotingPlanName && <span> {tb('availableWith', { plan: quotingPlanName })}</span>}
            </div>
          )}
          {expiring && <div className="adm-strong">{t('subscription.expiringSoon', { n: sub.daysLeft })}</div>}
          {canBuy && <div>{t('subscription.extendHint')}</div>}
        </Notice>
      );
    }
    if (subscriptionLoaded) return <Notice tone="red">{t('subscription.expired')}</Notice>;
    return <Notice tone="orange">{t('accessBlocked.title.generic')}</Notice>;
  };

  return (
    <FirmSection id="subscription" title={t('subscription.title')} padded>
      {renderStatus()}

      {plansPending && <Loading rows={4} className="adm-inner" />}
      {plansLoaded && plans?.length === 0 && <p>{tb('noPlans')}</p>}
      {plans && plans.length > 0 && (
        <div className="adm-offers">
          {plans.map((p) => {
            const isCurrent = sub?.planId === p.id;
            const marketplace = p.features.MARKETPLACE_ACCESS.enabled;
            return (
              <article key={p.id} className={cn('adm-offer', isCurrent && 'adm-current')}>
                <div className="adm-between">
                  <h3>{planDisplayName(p, locale)}</h3>
                  <span className="adm-flex">
                    {p.isFree && <Badge>{tb('freePlan')}</Badge>}
                    {isCurrent && <Badge tone="green">{t('subscription.current')}</Badge>}
                  </span>
                </div>
                <div>
                  <p>
                    <span className="adm-bignum">{formatAmount(p.priceRon, locale)}</span>{' '}
                    {p.isFree ? t('subscription.priceSuffixFree') : t('subscription.priceSuffix')}
                  </p>
                  {/* totalul cu TVA ramane la vedere pentru cine plateste (acelasi calcul ca pe comanda) */}
                  {canBuy && !p.isFree && <small>{tb('totalWithVat', { total: money(p.totalRon), rate: p.vatRate })}</small>}
                </div>
                <ul className="adm-checklist">
                  <PlanFeature>{t('subscription.includedCredits', { n: p.includedCredits })}</PlanFeature>
                  <PlanFeature included={marketplace}>
                    {marketplace
                      ? t('subscription.planMarketplaceAccess.included')
                      : t('subscription.planMarketplaceAccess.notIncluded')}
                  </PlanFeature>
                  {/* PL-1 (D-OR-30): Ofertarea, limitele AI si avantajele Platinum, din cheile planului (Admin) */}
                  <PlanFeature included={p.features.QUOTING_TOOL.enabled}>
                    {p.features.QUOTING_TOOL.enabled ? t('subscription.planFeatures.quoting') : t('subscription.planFeatures.noQuoting')}
                  </PlanFeature>
                  {planFeatureUsable(p.features, 'AI_SKETCH_READS') && (
                    <PlanFeature>{t('subscription.planFeatures.aiSketchReads', { n: p.features.AI_SKETCH_READS.limit ?? 0 })}</PlanFeature>
                  )}
                  {planFeatureUsable(p.features, 'AI_3D_CHAT') && (
                    <PlanFeature>{t('subscription.planFeatures.ai3dChat', { n: p.features.AI_3D_CHAT.limit ?? 0 })}</PlanFeature>
                  )}
                  {p.features.PORTFOLIO_INSPIRATION.enabled && <PlanFeature>{t('subscription.planFeatures.portfolio')}</PlanFeature>}
                  {p.features.BRANDED_REQUEST_FORM.enabled && <PlanFeature>{t('subscription.planFeatures.brandedForm')}</PlanFeature>}
                </ul>
                {/* planul de 0 lei nu se cumpara online (409 PLAN_NOT_PURCHASABLE) — il activeaza adminul */}
                {p.isFree ? (
                  <small className="adm-offerend">{tb('freePlanNote')}</small>
                ) : (
                  canBuy && (
                    <Btn
                      variant={isCurrent ? 'primary' : 'plain'}
                      className="adm-offerend adm-full"
                      disabled={payDisabled}
                      onClick={() => onBuy(p)}
                    >
                      {isCurrent ? t('subscription.extend') : t('subscription.activate')}
                    </Btn>
                  )
                )}
              </article>
            );
          })}
        </div>
      )}
    </FirmSection>
  );
}

function PlanFeature({ included = true, children }: { included?: boolean; children: ReactNode }) {
  return (
    <li className={included ? undefined : 'adm-muted adm-off'}>
      {included ? <Check size={16} /> : <Minus size={16} />}
      <span>{children}</span>
    </li>
  );
}
