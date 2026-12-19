'use client';

import type { CompanySetupDto, CompanySetupStepKey, EntitlementsDto } from '@marketplace/shared';
import { ChevronRight, Circle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { useEntitlements } from '@/hooks/use-billing';
import { useMyCompany } from '@/hooks/use-company';
import { companyCan } from '@/lib/company-permissions';
import { planSentenceName } from '@/lib/plan-label';
import { useLongDate } from '../../_components/use-long-date';
import { Meter } from '../../_firm/meter';
import { Badge, BtnLink, Card, Head, Notice } from '../../admin/_ui';
import { CircleCheck } from '../../admin/_ui/icons';

// h1 (etapa 11): fiecare pas duce direct la sectiunea lui din pagina firmei.
export const SETUP_STEP_HREF: Record<CompanySetupStepKey, string> = {
  PORTFOLIO: '/company#portfolio',
  LOCATIONS: '/company#locations',
  TEAM: '/company#team',
  BILLING_EMAIL: '/company#profile',
  OFFER_PERMISSIONS: '/company#permissions',
};

// „Pregateste-ti firma”: pasii si progresul vin de la server (dashboard-stats.setup), nimic
// din browser. Cand pasii obligatorii sunt facuti (sau pentru angajati: setup null), dispare.
export function CompanySetupCard({ setup }: { setup: CompanySetupDto | null | undefined }) {
  const t = useTranslations('Dashboard.setup');

  if (!setup || setup.complete) return null;

  return (
    <Card className="adm-tasks" aria-labelledby="company-setup-title">
      <Head id="company-setup-title" title={t('title')}>
        <span className="adm-muted">{t('progress', { done: setup.requiredDone, total: setup.requiredTotal })}</span>
      </Head>
      <div className="adm-padded adm-stack">
        <p>{t('intro')}</p>
        <Meter
          role="progressbar"
          tone="action"
          value={setup.requiredDone}
          max={setup.requiredTotal}
          label={t('progressLabel', { done: setup.requiredDone, total: setup.requiredTotal })}
        />
      </div>
      <div className="adm-foottop">
        {setup.steps.map((step) => (
          <div key={step.key} className="adm-row">
            <span className={step.done ? 'adm-oktext' : 'adm-arrow'}>{step.done ? <CircleCheck size={22} /> : <Circle size={22} />}</span>
            <div className="adm-grow">
              <b>
                {t(`step.${step.key}.title`)}
                <span className="sr-only"> — {step.done ? t('done') : t('todo')}</span>
              </b>
              <small>{t(`step.${step.key}.hint`)}</small>
            </div>
            {step.optional && <Badge>{t('optional')}</Badge>}
            {/* un singur link pe rand, intins peste tot randul */}
            <Link href={SETUP_STEP_HREF[step.key]} className="adm-link adm-rowlink">
              {step.done ? t('review') : t('go')}
              <span className="sr-only">: {t(`step.${step.key}.title`)}</span>
              <ChevronRight size={16} />
            </Link>
          </div>
        ))}
      </div>
    </Card>
  );
}

// Fraza despre proba gratuita: aceleasi date ca mesajul unificat de abonament (h2,
// GET /billing/entitlements): planul, data pana la care tine (ora Romaniei, limba aplicatiei)
// si ce urmeaza (fara reinnoire automata; creditele raman in cont — decizia PO h2-2).
// Fara proba activa → nimic (lipsa abonamentului o spune deja SubscriptionStatusNotice).
export function TrialSentence({ entitlements }: { entitlements: EntitlementsDto | null | undefined }) {
  const t = useTranslations('Dashboard.trial');
  const locale = useLocale();
  const longDate = useLongDate();
  if (!entitlements?.planId || !entitlements.isTrial || !entitlements.expiresAt) return null;
  const plan =
    planSentenceName({ code: entitlements.planCode, nameRo: entitlements.nameRo, nameEn: entitlements.nameEn }, locale) ||
    entitlements.planCode ||
    '';
  return (
    <Notice
      tone="blue"
      role="status"
      data-testid="trial-sentence"
      action={<BtnLink href="/marketplace/wallet#subscription">{t('toWallet')}</BtnLink>}
    >
      {t('active', { plan, date: longDate(entitlements.expiresAt) })}
    </Notice>
  );
}

// Revizuire m4: fraza trimite la alegerea unui plan → doar cine poate plati (BILLING_MANAGE:
// proprietar / manager). Angajatul nu vede nimic in plus.
export function TrialNotice() {
  const company = useMyCompany();
  const canBuy = companyCan(company.data, 'BILLING_MANAGE');
  const entitlements = useEntitlements(canBuy);
  if (!canBuy) return null;
  return <TrialSentence entitlements={entitlements.data} />;
}
