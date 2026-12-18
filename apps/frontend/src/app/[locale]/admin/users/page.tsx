'use client';

import type { AdminUserItemDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useAdminUsers, useBlockUser } from '@/hooks/use-admin';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { pageSlice } from '../_components/list-utils';
import { Badge, Btn, ConfirmDialog, DataTable, LoadFailed, Loading, Notice, PageHead, Pager, SearchInput, Tags } from '../_ui';

// Pasul 6 (audit 2026-08-23, D-L1-2): management utilizatori — cautare, filtrare pe rol,
// blocare (cu confirmare; revoca sesiunile + email) si deblocare. Adminii nu pot fi blocati.
const ROLES = ['ALL', 'CLIENT', 'COMPANY_USER', 'ADMIN'] as const;

const PAGE_SIZE = 25;
// GET /admin/users intoarce cel mult atatea conturi (cele mai noi intai), fara total
const SERVER_LIST_CAP = 100;

type PendingAction = { user: AdminUserItemDto; block: boolean };

export default function AdminUsersPage() {
  const t = useTranslations('AdminUsers');
  const tList = useTranslations('Admin.list');
  const format = useFormatter();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<(typeof ROLES)[number]>('ALL');
  const [page, setPage] = useState(1);
  // cautarea si rolul merg la server (parametrii existenti); paginarea e pe client
  const users = useAdminUsers(q, role === 'ALL' ? undefined : role);
  const blockUser = useBlockUser();
  // blocarea SI deblocarea cer confirmare; `action` ramane setat in animatia de inchidere
  const [action, setAction] = useState<PendingAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const askConfirm = (user: AdminUserItemDto, block: boolean) => {
    blockUser.reset();
    setAction({ user, block });
    setConfirmOpen(true);
  };

  const rows = users.data ?? [];
  const paged = pageSlice(rows, page, PAGE_SIZE);
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: APP_TIME_ZONE });
  const blocking = action?.block !== false;

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')} />
      <div className="adm-stack">
        <SearchInput
          label={t('searchPlaceholder')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <Tags
          label={t('roleFilterLabel')}
          value={role}
          onChange={(v) => {
            setRole(v);
            setPage(1);
          }}
          options={ROLES.map((r) => ({ value: r, label: t(`roleFilter.${r}`) }))}
        />
        {users.isPending && <Loading rows={8} />}
        {users.isError && <LoadFailed onRetry={() => void users.refetch()}>{t('loadError')}</LoadFailed>}
        {users.isSuccess && (
          <div>
            <DataTable
              label={t('title')}
              columns={[
                { label: t('colUser') },
                { label: t('colRole') },
                { label: t('colCompany') },
                { label: t('colStatus') },
                { label: t('colRegistered') },
                { label: t('colActions') },
              ]}
              rows={paged.items.map((u) => ({
                id: u.id,
                cells: [
                  <>
                    <b>{u.name}</b>
                    <small>{u.email}</small>
                  </>,
                  <span key="role" title={u.role} data-code={u.role}>
                    {t(`role.${u.role}`)}
                  </span>,
                  u.companyName ?? '—',
                  u.blockedAt ? (
                    <>
                      <Badge tone="red">{t('blocked')}</Badge>
                      <small>{t('blockedSince', { date: date(u.blockedAt) })}</small>
                    </>
                  ) : u.emailVerified ? (
                    <Badge tone="green">{t('active')}</Badge>
                  ) : (
                    <Badge tone="orange">{t('unverified')}</Badge>
                  ),
                  <time key="date" dateTime={u.createdAt}>
                    {date(u.createdAt)}
                  </time>,
                  u.role === 'ADMIN' ? (
                    '—'
                  ) : u.blockedAt ? (
                    <Btn variant="link" disabled={blockUser.isPending} aria-label={`${t('unblock')} — ${u.name}`} onClick={() => askConfirm(u, false)}>
                      {t('unblockOpen')}
                    </Btn>
                  ) : (
                    <Btn variant="dangerLink" disabled={blockUser.isPending} aria-label={`${t('block')} — ${u.name}`} onClick={() => askConfirm(u, true)}>
                      {t('blockOpen')}
                    </Btn>
                  ),
                ],
              }))}
              empty={<p>{t('empty')}</p>}
            />
            {rows.length > 0 && (
              <Pager
                page={paged.current}
                pages={paged.pages}
                onPage={setPage}
                info={
                  <>
                    {tList('range', { from: paged.from, to: paged.to, total: rows.length })}
                    {rows.length >= SERVER_LIST_CAP && <>. {t('capNote', { count: SERVER_LIST_CAP })}</>}
                  </>
                }
              />
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t(blocking ? 'blockConfirmTitle' : 'unblockConfirmTitle', { name: action?.user.name ?? '' })}
        description={t(blocking ? 'blockConfirmBody' : 'unblockConfirmBody')}
        confirmLabel={t(blocking ? 'blockConfirmCta' : 'unblockConfirmCta')}
        danger={blocking}
        busy={blockUser.isPending}
        onConfirm={() => action && blockUser.mutate({ id: action.user.id, block: action.block }, { onSuccess: () => setConfirmOpen(false) })}
      >
        {blockUser.isError && (
          <Notice tone="red" role="alert">
            {t('actionError')}
          </Notice>
        )}
      </ConfirmDialog>
    </>
  );
}
