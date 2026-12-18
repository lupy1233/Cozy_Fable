'use client';

import type { AdminCompanyListItemDto } from '@marketplace/shared';
import { ChevronRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { useAdminCompanies } from '@/hooks/use-company';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { CompanyStatusBadge, RiskFlags } from '../_components/company-status';
import { pageSlice } from '../_components/core-list-parts';
import { Btn, BtnLink, DataTable, LoadFailed, Loading, PageHead, Pager, SearchInput, Tags } from '../_ui';

const STATUSES = ['PENDING_VERIFICATION', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
type Filter = '' | (typeof STATUSES)[number];
const isStatus = (value: string | null): value is (typeof STATUSES)[number] => (STATUSES as readonly (string | null)[]).includes(value);

const PAGE_SIZE = 20;

// Cele care asteapta o decizie stau sus, de la cea mai veche; restul raman in ordinea
// serverului (cele mai noi intai).
function pendingFirst(rows: AdminCompanyListItemDto[]): AdminCompanyListItemDto[] {
  const pending = rows.filter((c) => c.status === 'PENDING_VERIFICATION').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [...pending, ...rows.filter((c) => c.status !== 'PENDING_VERIFICATION')];
}

const compact = (s: string) => s.toLowerCase().replace(/\s+/g, '');

export default function AdminCompaniesPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <Companies />
    </Suspense>
  );
}

function Companies() {
  const t = useTranslations('AdminCompanies');
  const tList = useTranslations('Admin.list');
  const format = useFormatter();
  // filtrul sta in adresa (?status=…): asa il deschide si tabloul de bord
  const wanted = useSearchParams().get('status');
  const status: Filter = isStatus(wanted) ? wanted : '';
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  // filtrul de stare merge la server (parametrul existent); cautarea si paginarea se fac
  // pe client, peste randurile incarcate (endpoint-ul nu are parametri pentru ele)
  const list = useAdminCompanies(status || undefined);
  // contoarele filtrelor: lista nefiltrata (aceeasi cerere ca „Toate”, deci din cache cand e activa)
  const all = useAdminCompanies(undefined);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = pendingFirst(list.data ?? []);
    if (!q) return sorted;
    return sorted.filter((c) => c.name.toLowerCase().includes(q) || compact(c.cui).includes(compact(q)));
  }, [list.data, query]);

  const setStatus = (next: Filter) => {
    window.history.replaceState(null, '', next ? `?status=${next}` : window.location.pathname);
    setPage(1);
  };
  const paged = pageSlice(rows, page, PAGE_SIZE);
  const date = (iso: string, timeStyle?: 'short') => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle, timeZone: APP_TIME_ZONE });

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')} />
      <div className="adm-stack">
        <SearchInput
          label={t('searchPlaceholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        <Tags<Filter>
          label={t('filterLabel')}
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: t('filterAll'), count: all.data?.length },
            ...STATUSES.map((s) => ({ value: s, label: t(`statusPlural.${s}`), count: all.data?.filter((c) => c.status === s).length })),
          ]}
        />
        {list.isPending && <Loading rows={8} />}
        {list.isError && <LoadFailed onRetry={() => void list.refetch()} />}
        {list.isSuccess && (
          <div>
            <DataTable
              label={t('title')}
              columns={[
                { label: t('name') },
                { label: t('city') },
                { label: t('status') },
                { label: t('riskFlags') },
                { label: t('registered') },
                { label: t('actions') },
              ]}
              rows={paged.items.map((c) => ({
                id: c.id,
                cells: [
                  <>
                    <b>{c.name}</b>
                    <small>{c.cui}</small>
                  </>,
                  <span key="city" title={c.county}>
                    {c.city}
                  </span>,
                  <CompanyStatusBadge key="status" status={c.status} />,
                  <RiskFlags key="risk" flags={c.riskFlags} />,
                  <time key="date" dateTime={c.createdAt} title={date(c.createdAt, 'short')}>
                    {date(c.createdAt)}
                  </time>,
                  <BtnLink key="open" variant="link" href={`/admin/companies/${c.id}`} aria-label={`${t('details')} — ${c.name}`}>
                    {t('details')} <ChevronRight size={15} />
                  </BtnLink>,
                ],
              }))}
              empty={
                <>
                  <p>{query.trim() ? t('noMatch') : t('empty')}</p>
                  {query.trim() && <Btn onClick={() => setQuery('')}>{t('clearSearch')}</Btn>}
                </>
              }
            />
            {paged.pages > 1 && (
              <Pager
                page={paged.current}
                pages={paged.pages}
                onPage={setPage}
                info={tList('range', { from: paged.from, to: paged.to, total: rows.length })}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}
