'use client';

import { Bell, ChevronRight, ReceiptText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link, useRouter } from '@/i18n/routing';
import { useBillingReadiness } from '@/hooks/use-billing';
import {
  useEmailPreference,
  useMarkAllRead,
  useMarkNotificationRead,
  useNotifications,
  useSetEmailPreference,
  useUnreadCount,
} from '@/hooks/use-notifications';
import { useRealtimeSync } from '@/hooks/use-socket';
import { useRelativeTime } from '@/lib/relative-time';
import { cn } from '@/lib/utils';
import { TYPE_ICON, hrefFor, notificationTitle, payloadText } from '../../_components/notification-bell';
import { AdminDialog, Btn, CheckField, IconBtn, LoadFailed, Tile } from '../_ui';

// Clopotelul consolei: aceleasi notificari, legaturi si preferinte ca in restul aplicatiei, in
// dialogul consolei. Facturile de raportat in e-Factura sunt prima intrare (inlocuiesc banda de sus).
export function AdminNotifications() {
  const t = useTranslations('Notifications');
  const ta = useTranslations('Admin');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount().data?.unread ?? 0;
  const list = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllRead();
  const emailPref = useEmailPreference(open);
  const setEmailPref = useSetEmailPreference();
  const relTime = useRelativeTime();
  const invoices = useBillingReadiness().data?.eInvoicePendingCount ?? 0;
  useRealtimeSync();

  const close = () => setOpen(false);
  const waiting = unread > 0 || invoices > 0;
  return (
    <>
      <IconBtn label={unread > 0 ? ta('shell.unread', { count: unread }) : t('title')} className={cn(waiting && 'adm-bell')} onClick={() => setOpen(true)}>
        <Bell size={20} />
      </IconBtn>
      <AdminDialog open={open} onClose={close} title={t('title')}>
        {unread > 0 && (
          <div>
            <Btn variant="link" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
              {t('markAll')}
            </Btn>
          </div>
        )}
        <div>
          {invoices > 0 && (
            <Link href="/admin/payments#export" className="adm-row" onClick={close}>
              <Tile icon={ReceiptText} tone="orange" />
              <div className="adm-grow">
                <b>{ta('shell.invoicesToReport', { count: invoices })}</b>
                <small>{ta('shell.eInvoice')}</small>
              </div>
              <span className="adm-arrow">
                <ChevronRight size={18} />
              </span>
            </Link>
          )}
          {list.data?.map((n) => {
            const href = hrefFor(n.type, n.payload, 'ADMIN');
            const context = [payloadText(n.payload, 'companyName'), payloadText(n.payload, 'requestTitle')].filter(Boolean).join(' · ');
            return (
              <button
                key={n.id}
                type="button"
                className={cn('adm-row', n.read && 'adm-read')}
                onClick={() => {
                  if (!n.read) markRead.mutate(n.id);
                  if (href) {
                    close();
                    router.push(href);
                  }
                }}
              >
                <Tile icon={TYPE_ICON[n.type] ?? Bell} tone={n.read ? '' : 'purple'} />
                <div className="adm-grow">
                  <b>{notificationTitle(t, n.type, n.payload)}</b>
                  <small>{[context, relTime(n.createdAt)].filter(Boolean).join(' · ')}</small>
                </div>
                {!n.read && (
                  <span className="adm-unread">
                    <span className="sr-only">{ta('shell.new')}</span>
                  </span>
                )}
                {href && (
                  <span className="adm-arrow">
                    <ChevronRight size={18} />
                  </span>
                )}
              </button>
            );
          })}
          {list.isSuccess && list.data.length === 0 && invoices === 0 && <p>{t('empty')}</p>}
        </div>
        {list.isError && <LoadFailed onRetry={() => void list.refetch()} />}
        {emailPref.isSuccess && (
          <CheckField label={t('emailToggle')} checked={emailPref.data.enabled} disabled={setEmailPref.isPending} onChange={(e) => setEmailPref.mutate(e.target.checked)} />
        )}
      </AdminDialog>
    </>
  );
}
