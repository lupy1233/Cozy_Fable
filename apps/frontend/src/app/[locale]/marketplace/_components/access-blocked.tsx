'use client';

import { Lock, RefreshCw, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api';
import { Btn, BtnLink, Tile } from '../../admin/_ui';

// Ecran de blocaj pentru paginile firmei (marketplace, preluari, mesaje) cand API-ul
// raspunde 403/404: firma neaprobata / suspendata / fara abonament → mesaj + CTA,
// altfel eroare generica cu "Reincearca". Fara pagina goala (audit 2026-08-19, P1).
// E-admin-platform-58: PLAN_FEATURE_REQUIRED = abonament activ, dar planul nu include marketplace-ul.
const KNOWN = ['SUBSCRIPTION_INACTIVE', 'PLAN_FEATURE_REQUIRED', 'COMPANY_NOT_APPROVED', 'COMPANY_SUSPENDED'] as const;
type Known = (typeof KNOWN)[number];

// true cand eroarea e un blocaj de acces al firmei (nu o eroare de incarcare obisnuita) —
// paginile de detaliu aleg intre acest ecran si mesajul lor de "nu mai e disponibila".
export function isAccessBlocked(error: unknown): boolean {
  return error instanceof ApiError && (KNOWN as readonly string[]).includes(error.code);
}

// h2: lipsa abonamentului activ (nu planul fara marketplace) — acoperita de mesajul comun
export function isSubscriptionInactive(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'SUBSCRIPTION_INACTIVE';
}

export function AccessBlocked({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTranslations('Marketplace');
  const code = error instanceof ApiError ? error.code : null;
  const known = (KNOWN as readonly string[]).includes(code ?? '') ? (code as Known) : null;

  const isSubscription = known === 'SUBSCRIPTION_INACTIVE' || known === 'PLAN_FEATURE_REQUIRED';
  const isCompany = known === 'COMPANY_NOT_APPROVED' || known === 'COMPANY_SUSPENDED';

  const action = isSubscription ? (
    <BtnLink variant="primary" href="/marketplace/wallet#subscription">
      {t('accessBlocked.cta.subscription')}
    </BtnLink>
  ) : isCompany ? (
    <BtnLink variant="primary" href="/company">
      {t('accessBlocked.cta.company')}
    </BtnLink>
  ) : onRetry ? (
    <Btn onClick={onRetry}>
      <RefreshCw size={16} /> {t('accessBlocked.cta.retry')}
    </Btn>
  ) : null;

  return (
    <div role="alert" className="adm-card adm-empty adm-blocked">
      <Tile icon={known ? Lock : TriangleAlert} tone={known ? 'orange' : 'red'} />
      <h2>{known ? t(`accessBlocked.title.${known}`) : t('accessBlocked.title.generic')}</h2>
      <p>{known ? t(`apiErrors.${known}`) : t('apiErrors.INTERNAL_ERROR')}</p>
      {action}
    </div>
  );
}
