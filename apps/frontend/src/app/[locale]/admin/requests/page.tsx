'use client';

import { ADMIN_REQUEST_FILTERS, type AdminRequestFilter } from '@marketplace/shared';
import { ChevronRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useAdminRequests } from '@/hooks/use-admin';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { daysSinceDateOnly } from '../_components/list-utils';
import { StatusBadge } from '../_components/status-badge';
import { Badge, Btn, BtnLink, DataTable, LoadFailed, Loading, PageHead, Pager, SearchInput, Tags } from '../_ui';

// E-admin-platform-3 — proiectele acceptate: in lucru, cu caz raportat, intarziate.
// Detaliul (/admin/requests/[id]) are cronologia, creditele si inchiderea auditata.
export default function AdminRequestsPage() {
  const t = useTranslations('Admin.requests');
  const tr = useTranslations('Requests');
  const format = useFormatter();
  const [filter, setFilter] = useState<AdminRequestFilter>('accepted');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const list = useAdminRequests(filter, page);
  const counts = useFilterCounts();

  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const fmtDate = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: APP_TIME_ZONE });

  // endpoint-ul nu are parametru de cautare: filtram randurile paginii incarcate
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const items = list.data?.items ?? [];
    if (!q) return items;
    return items.filter((r) => [r.title, r.clientName, r.winnerCompanyName].some((v) => !!v && v.toLowerCase().includes(q)));
  }, [list.data, q]);

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')} />
      <div className="adm-stack">
        <SearchInput label={t('searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
        <Tags
          label={t('title')}
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setPage(1);
          }}
          options={ADMIN_REQUEST_FILTERS.map((v) => ({ value: v, label: t(`filter.${v}`), count: counts[v] }))}
        />
        {list.isPending && <Loading rows={8} />}
        {list.isError && <LoadFailed onRetry={() => void list.refetch()}>{t('loadError')}</LoadFailed>}
        {list.isSuccess && (
          <div>
            <DataTable
              label={t('title')}
              columns={[
                { label: t('col.title') },
                { label: t('col.status') },
                { label: t('col.flags') },
                { label: t('col.parties') },
                { label: t('col.deliveryDate') },
                { label: t('col.actions') },
              ]}
              rows={rows.map((r) => {
                const title = r.title || tr('untitled');
                const lateDays = r.overdue && r.deliveryDate ? daysSinceDateOnly(r.deliveryDate) : 0;
                return {
                  id: r.id,
                  cells: [
                    <>
                      <b>{title}</b>
                      {r.acceptedAt && <small>{t('acceptedOn', { date: fmtDate(r.acceptedAt) })}</small>}
                    </>,
                    <StatusBadge key="status" status={r.status} label={tr(`statusValue.${r.status}`)} />,
                    r.openCase || r.overdue ? (
                      <span key="flags" className="adm-actions">
                        {r.openCase && <Badge tone="orange">{t('flag.openCase')}</Badge>}
                        {r.overdue && <Badge tone="red">{t('flag.overdue')}</Badge>}
                      </span>
                    ) : (
                      '—'
                    ),
                    <>
                      {r.clientName ?? '—'}
                      <small>{r.winnerCompanyName ?? '—'}</small>
                    </>,
                    <>
                      {r.deliveryDate ? fmtDate(`${r.deliveryDate}T12:00:00Z`) : '—'}
                      {lateDays > 0 && <small className="adm-error">{t('overdueBy', { days: lateDays })}</small>}
                    </>,
                    <BtnLink key="open" variant="link" href={`/admin/requests/${r.id}`} aria-label={`${t('open')} — ${title}`}>
                      {t('open')} <ChevronRight size={15} />
                    </BtnLink>,
                  ],
                };
              })}
              empty={
                <>
                  <p>{list.data.items.length === 0 ? t('empty') : t('noMatch')}</p>
                  {list.data.items.length > 0 && <Btn onClick={() => setQuery('')}>{t('clearSearch')}</Btn>}
                </>
              }
            />
            {/* cautarea vede doar pagina incarcata; o spunem cand mai sunt si alte pagini */}
            <Pager page={page} pages={pages} onPage={setPage} info={q && pages > 1 ? t('searchPageOnly') : null} />
          </div>
        )}
      </div>
    </>
  );
}

// Contorul unui filtru = totalul listei lui (prima pagina, aceeasi cheie de query ca lista).
function useFilterCounts(): Record<AdminRequestFilter, number | undefined> {
  const accepted = useAdminRequests('accepted', 1).data?.total;
  const openCases = useAdminRequests('openCases', 1).data?.total;
  const overdue = useAdminRequests('overdue', 1).data?.total;
  const all = useAdminRequests('all', 1).data?.total;
  return { accepted, openCases, overdue, all };
}
