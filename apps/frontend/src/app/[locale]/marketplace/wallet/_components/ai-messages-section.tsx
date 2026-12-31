'use client';

import {
  aiUsesLeft,
  cheapestPlanWithFeature,
  METERED_PLAN_FEATURE_KEYS,
  type AiMessagePackageDto,
  type AiMessagesBlockReason,
  type AiMessagesDto,
  type SubscriptionPlanDto,
} from '@marketplace/shared';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { monthRestart } from '@/components/quoting/ai-allowance';
import { useMoney } from '@/hooks/use-money';
import { Link } from '@/i18n/routing';
import { planSentenceName } from '@/lib/plan-label';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { cn } from '@/lib/utils';
import { focusSection } from '../../../_components/section-link';
import { Meter } from '../../../_firm/meter';
import { FirmSection } from '../../../_firm/section';
import { Btn, Notice } from '../../../admin/_ui';
import './ai-messages-section.css';

// D-OR-41: sectiunea exista doar cand firma are mesaje in cont sau poate cumpara acum. In rest nu apare nimic:
// nici titlu, nici intrare in meniu, nici schelet care dispare.
export function aiMessagesShown(data: AiMessagesDto | null | undefined): data is AiMessagesDto {
  return !!data && (data.balance > 0 || (data.blocked === null && data.packages.length > 0));
}

// Mesajele AI cumparate: soldul, ce mai da abonamentul luna asta, pachetele in vanzare si istoricul (children).
// `id="ai-messages"` e tinta legaturilor din Ofertare.
export function AiMessagesSection({
  data,
  plans,
  ordered = 0,
  canBuy,
  readOnly,
  payDisabled,
  onBuy,
  children,
}: {
  data: AiMessagesDto;
  plans: SubscriptionPlanDto[] | undefined;
  /** mesaje din comenzi cu plata neconfirmata inca: se spun langa sold, altfel firma crede ca nu a cumparat nimic si cumpara iar */
  ordered?: number;
  /** OWNER/MANAGER: butoanele de cumparare si de reactivare */
  canBuy: boolean;
  /** angajat (rolul e cunoscut): in locul butoanelor, cine poate cumpara */
  readOnly: boolean;
  payDisabled: boolean;
  onBuy: (pkg: AiMessagePackageDto) => void;
  children?: ReactNode;
}) {
  const tb = useTranslations('Billing');
  const format = useFormatter();
  const money = useMoney();

  return (
    <FirmSection id="ai-messages" title={tb('aiMessages.title')} note={tb('aiMessages.note')}>
      <div className="adm-padded adm-col">
        <div className={cn('adm-two', data.blocked && 'adm-balance')}>
          <div className="adm-stack">
            <small>{tb('aiMessages.balance')}</small>
            <span className="adm-bignum adm-huge" data-testid="ai-messages-balance">
              {format.number(data.balance)}
            </span>
            <small>{tb('aiMessages.balanceNote')}</small>
            {ordered > 0 && (
              <p>
                {tb('aiMessages.ordered', { n: ordered })}{' '}
                {/* prin router, ca Inapoi sa mearga; routerul muta doar pagina, tastatura ar ramane aici */}
                <Link href="#orders" onClick={() => void focusSection('orders')} className="adm-link adm-inline">
                  {tb('aiMessages.seeOrder')}
                </Link>
              </p>
            )}
          </div>
          {data.blocked ? <Waiting reason={data.blocked} plans={plans} canBuy={canBuy} /> : <PlanThisMonth data={data} />}
        </div>

        {data.blocked === null && data.packages.length > 0 && (
          <div className="adm-stack">
            <div className="adm-offers">
              {data.packages.map((p) => (
                <article key={p.id} className="adm-offer">
                  <h3>{tb('aiMessages.pack', { n: p.messages })}</h3>
                  <div>
                    <b>{tb('priceExVat', { price: money(p.priceRon) })}</b>
                    <small>{tb('totalWithVat', { total: money(p.totalRon), rate: p.vatRate })}</small>
                    <small>{tb('aiMessages.perMessage', { price: money(p.priceRon / p.messages) })}</small>
                  </div>
                  {canBuy && (
                    <Btn
                      className="adm-offerend adm-full"
                      disabled={payDisabled}
                      aria-label={tb('aiMessages.buyAria', { n: p.messages })}
                      onClick={() => onBuy(p)}
                    >
                      {tb('buy')}
                    </Btn>
                  )}
                </article>
              ))}
            </div>
            {readOnly && <p>{tb('aiMessages.whoBuys')}</p>}
          </div>
        )}
      </div>
      {children}
    </FirmSection>
  );
}

// Ce mai da abonamentul luna asta, pe fiecare functie inclusa, si cat ia o folosire dupa ce se termina.
function PlanThisMonth({ data }: { data: AiMessagesDto }) {
  const tb = useTranslations('Billing');
  const format = useFormatter();
  const included = data.plan.filter((p) => p.enabled);

  return (
    <div className="adm-stack">
      <small>{tb('aiMessages.plan')}</small>
      {included.map((p) => {
        const perUse = data.perUse[p.feature];
        const uses = aiUsesLeft({ ...p, pack: { balance: data.balance, perUse } });
        // mai are din abonament / ia din cele cumparate / nu ajung nici cele cumparate / planul nu da nimic lunar
        const state = uses.plan > 0 ? 'left' : p.limit === 0 ? 'none' : uses.pack > 0 ? 'bought' : 'short';
        return (
          <div key={p.feature} className="adm-stack adm-tight" data-testid={`ai-plan-${p.feature}`}>
            <div className="adm-between">
              <span>{tb(`aiMessages.feature.${p.feature}`)}</span>
              <b className="adm-rowend">{tb('aiMessages.planLeft', { left: uses.plan, limit: p.limit })}</b>
            </div>
            {p.limit > 0 && <Meter value={uses.plan} max={p.limit} tone="action" />}
            <small>{tb(`aiMessages.perUse.${p.feature}.${state}`, { n: perUse })}</small>
          </div>
        );
      })}
      {included.some((p) => p.limit > 0) && (
        <small>
          {tb('aiMessages.planResets', {
            date: format.dateTime(monthRestart(data.periodStart), { day: 'numeric', month: 'long', timeZone: APP_TIME_ZONE }),
          })}
        </small>
      )}
    </div>
  );
}

// Mesaje in cont care nu se pot folosi acum: de ce asteapta si, pentru cine plateste, pasul urmator.
function Waiting({ reason, plans, canBuy }: { reason: AiMessagesBlockReason; plans: SubscriptionPlanDto[] | undefined; canBuy: boolean }) {
  const t = useTranslations('Marketplace');
  const tb = useTranslations('Billing');
  const locale = useLocale();
  const next: Record<AiMessagesBlockReason, string | null> = {
    NO_ACTIVE_SUBSCRIPTION: t('subscriptionStatus.reactivate'),
    PLAN_WITHOUT_AI: tb('aiMessages.seePlans'),
    AI_NOT_CONFIGURED: null,
  };
  const [plan] = METERED_PLAN_FEATURE_KEYS.flatMap((key) => cheapestPlanWithFeature(plans, key) ?? []).sort((a, b) => a.priceRon - b.priceRon);

  return (
    <Notice
      action={
        canBuy && next[reason] ? (
          <a href="#subscription" className="adm-btn">
            {next[reason]}
          </a>
        ) : undefined
      }
    >
      {tb(`aiMessages.blocked.${reason}`, {
        plan: (plan && planSentenceName({ code: plan.tier, nameRo: plan.nameRo, nameEn: plan.nameEn }, locale)) || 'none',
      })}
    </Notice>
  );
}
