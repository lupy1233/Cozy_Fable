'use client';

import { useTranslations } from 'next-intl';
import { useBillingReadiness } from '@/hooks/use-billing';
import { BtnLink, Notice } from '../_ui';

// E-admin-platform-4 — doar alertele critice raman pe fiecare pagina: date fiscale incomplete
// (cumpararile si confirmarile sunt oprite) si Stripe in mod test. Facturile de raportat in
// e-Factura sunt acum pe tabloul de bord si la notificari (design Ivoriu).
export function BillingReadinessBanner() {
  const t = useTranslations('Admin.billingBanner');
  const readiness = useBillingReadiness().data;
  if (!readiness) return null;
  const { ready, stripeMode } = readiness;
  if (ready && stripeMode !== 'test') return null;
  return (
    <div className="adm-stack adm-alerts">
      {!ready && (
        <Notice tone="red" role="alert" title={t('title')} action={<BtnLink href="/admin/settings#fiscal">{t('cta')}</BtnLink>}>
          {t('body')}
        </Notice>
      )}
      {stripeMode === 'test' && (
        <Notice tone="orange" title={t('testModeTitle')}>
          {t('testModeBody')}
        </Notice>
      )}
    </div>
  );
}
