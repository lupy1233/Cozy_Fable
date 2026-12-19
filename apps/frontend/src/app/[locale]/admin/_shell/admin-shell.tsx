'use client';

import { ChevronRight, ReceiptText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { useKpi } from '@/hooks/use-admin';
import { useBillingReadiness } from '@/hooks/use-billing';
import { AccountButton } from '../../_console/account';
import { ConsoleNotifications } from '../../_console/notifications';
import { ConsoleShell } from '../../_console/shell';
import { NavCount } from '../../_console/sidebar';
import { ADMIN_AREAS, ADMIN_GROUP_ORDER, adminAreasIn, adminCount, type AdminCountKey } from '../_components/admin-areas';
import { Tile } from '../_ui';
import { GuideDialog } from './guide-dialog';

// Consola de admin: scheletul comun + zonele, contoarele, notificarile si ghidul adminului.
// Cu `signedIn` fals (sesiune neconfirmata / alt rol) nu se cere nimic din datele platformei.
export function AdminShell({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const t = useTranslations('Admin');
  const nav = ADMIN_GROUP_ORDER.map((group) => ({
    key: group ?? 'home',
    title: group ? t(`navGroups.${group}`) : undefined,
    items: adminAreasIn(group).map(({ key, href, icon, count }) => ({
      href,
      icon,
      label: t(`nav.${key}`),
      hint: t(`guide.areas.${key}.hint`),
      count: count && signedIn && <AdminCount countKey={count} />,
    })),
  }));
  return (
    <ConsoleShell
      name={t('console')}
      homeHref="/admin"
      navLabel={t('navHeading')}
      guideLabel={t('shell.guide')}
      nav={nav}
      tools={
        signedIn
          ? (openLanguage) => (
              <>
                <AdminNotifications />
                <div className="adm-sep" />
                <AccountButton onLanguage={openLanguage} link={{ href: '/admin/settings', label: t('shell.platformSettings') }} />
              </>
            )
          : undefined
      }
      guide={({ open, onClose, current }) => (
        <GuideDialog open={open} onClose={onClose} area={(ADMIN_AREAS.find((a) => a.href === current) ?? ADMIN_AREAS[0]).key} />
      )}
    >
      {children}
    </ConsoleShell>
  );
}

// Contorul vine din KPI-ul existent (aceeasi cerere ca tabloul de bord). Sarcinile esuate sunt rosii.
function AdminCount({ countKey }: { countKey: AdminCountKey }) {
  const t = useTranslations('Admin');
  const count = adminCount(useKpi().data, countKey) ?? 0;
  return <NavCount count={count} label={t('navPending', { count })} tone={countKey === 'failedJobs' ? 'red' : 'orange'} />;
}

// Facturile de raportat in e-Factura raman prima intrare (inlocuiesc banda de sus).
function AdminNotifications() {
  const t = useTranslations('Admin.shell');
  const invoices = useBillingReadiness().data?.eInvoicePendingCount ?? 0;
  return (
    <ConsoleNotifications
      role="ADMIN"
      pinned={{
        count: invoices,
        render: (close) => (
          <Link href="/admin/payments#export" className="adm-row" onClick={close}>
            <Tile icon={ReceiptText} tone="orange" />
            <div className="adm-grow">
              <b>{t('invoicesToReport', { count: invoices })}</b>
              <small>{t('eInvoice')}</small>
            </div>
            <span className="adm-arrow">
              <ChevronRight size={18} />
            </span>
          </Link>
        ),
      }}
    />
  );
}
