'use client';

import { Bell, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useRouter } from '@/i18n/routing';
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
import type { SessionRole } from '@/lib/session-hint';
import { cn } from '@/lib/utils';
import { TYPE_ICON, hrefFor, notificationTitle, payloadText } from '../_components/notification-bell';
import { AdminDialog, Btn, CheckField, IconBtn, LoadFailed, Tile } from '../admin/_ui';

// Clopotelul consolelor: aceleasi notificari, legaturi si preferinte ca in restul aplicatiei, in
// dialogul consolei. `pinned` = randuri care raman sus cat asteapta ceva (la admin, e-Factura).
export function ConsoleNotifications({
  role,
  pinned,
}: {
  role: SessionRole;
  pinned?: { count: number; render: (close: () => void) => ReactNode };
}) {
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
  useRealtimeSync();

  const close = () => setOpen(false);
  const pinnedCount = pinned?.count ?? 0;
  const waiting = unread > 0 || pinnedCount > 0;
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
          {pinnedCount > 0 && pinned?.render(close)}
          {list.data?.map((n) => {
            const href = hrefFor(n.type, n.payload, role);
            // firma isi stie numele; adminul are nevoie de el
            const context = [role === 'ADMIN' && payloadText(n.payload, 'companyName'), payloadText(n.payload, 'requestTitle')].filter(Boolean).join(' · ');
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
          {list.isSuccess && list.data.length === 0 && pinnedCount === 0 && <p>{t('empty')}</p>}
        </div>
        {list.isError && <LoadFailed onRetry={() => void list.refetch()} />}
        {emailPref.isSuccess && (
          <CheckField label={t('emailToggle')} checked={emailPref.data.enabled} disabled={setEmailPref.isPending} onChange={(e) => setEmailPref.mutate(e.target.checked)} />
        )}
      </AdminDialog>
    </>
  );
}
