'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useAdminPlans } from '@/hooks/use-admin';
import { useAdminSubscriptions } from '@/hooks/use-billing';
import { planDisplayName } from '@/lib/plan-label';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Badge, DataTable, LoadFailed, Loading } from '../../_ui';

// Zona „Abonamente”: lista abonamentelor (curente si expirate), asa cum vine de la server.
export function SubscriptionsZone() {
  const t = useTranslations('AdminPayments');
  const format = useFormatter();
  const locale = useLocale();
  const plans = useAdminPlans();
  const subs = useAdminSubscriptions();
  const planName = (planId: string, code: string) => {
    const p = plans.data?.find((x) => x.id === planId);
    return p ? planDisplayName(p, locale) : code;
  };
  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: APP_TIME_ZONE });

  if (subs.isPending) return <Loading rows={6} />;
  if (!subs.data) return <LoadFailed onRetry={() => void subs.refetch()} />;
  return (
    <DataTable
      label={t('subscriptions.title')}
      columns={[{ label: t('col.company') }, { label: t('subscriptions.plan') }, { label: t('subscriptions.period') }, { label: t('col.status') }]}
      rows={subs.data.map((s) => ({
        id: s.id,
        cells: [
          <b key="company">{s.companyName}</b>,
          <span key="plan" className="adm-actions" title={s.tier}>
            {planName(s.planId, s.tier)}
            {s.isTrial && <Badge tone="orange">{t('subscriptions.trial')}</Badge>}
          </span>,
          `${day(s.startedAt)} → ${day(s.expiresAt)}`,
          s.isCurrent ? (
            <Badge key="state" tone={s.daysLeft <= 7 ? 'orange' : 'green'}>
              {t('subscriptions.daysLeft', { n: s.daysLeft })}
            </Badge>
          ) : (
            <Badge key="state">{t('subscriptions.expired')}</Badge>
          ),
        ],
      }))}
      empty={<p>{t('subscriptions.empty')}</p>}
    />
  );
}
