'use client';

import type { AdminRequestDetailDto } from '@marketplace/shared';
import { ArrowLeft } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useAdminRequest } from '@/hooks/use-admin';
import { Link } from '@/i18n/routing';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { useQuoteDate } from '../../../_components/use-quote-terms';
import { daysSinceDateOnly } from '../../_components/list-utils';
import { StatusBadge } from '../../_components/status-badge';
import { Trail } from '../../../_console/trail';
import { Badge, BtnLink, Card, DataTable, Empty, Head, Loading, PageHead, Pair } from '../../_ui';
import { CasesSection, CloseProject } from './case-actions';
import { LedgerReason, Timeline } from './timeline';

// E-admin-platform-3 — detaliul unui proiect acceptat: parti, caz raportat, cronologie,
// preluari, miscari de credite si inchiderea DEFINITIVA (rezultatul creditelor ales
// explicit, fara valoare implicita; nota obligatorie, ramane in audit).
export default function AdminRequestDetailPage() {
  const t = useTranslations('Admin.requests');
  const tr = useTranslations('Requests');
  const format = useFormatter();
  // data livrarii e „doar zi” (AAAA-LL-ZZ): la pranz UTC, afisata in ora Romaniei (etapa 12)
  const quoteDate = useQuoteDate();
  const { id } = useParams<{ id: string }>();
  const detail = useAdminRequest(id);

  if (detail.isPending) return <Loading rows={10} />;
  if (!detail.data)
    return (
      <Empty title={t('notFound')}>
        <BtnLink variant="link" href="/admin/requests">
          <ArrowLeft size={16} />
          {t('back')}
        </BtnLink>
      </Empty>
    );

  const d = detail.data;
  const winnerSlot = d.winner ? d.slots.find((s) => s.id === d.winner!.claimSlotId) : undefined;
  // oferta castigatoare = cea acceptata de pe preluarea castigatoare
  const winnerQuote = d.winner ? d.quotes.find((q) => q.claimSlotId === d.winner!.claimSlotId && q.status === 'ACCEPTED') : undefined;
  const openCase = d.cases.some((c) => c.status === 'OPEN');
  const lateDays = d.overdue && d.deliveryDate ? daysSinceDateOnly(d.deliveryDate) : 0;
  const dateTime = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE });
  const title = d.title || tr('untitled');

  return (
    <>
      <Trail>{title}</Trail>
      <PageHead
        title={title}
        badge={
          <>
            <StatusBadge status={d.status} label={tr(`statusValue.${d.status}`)} />
            {openCase && <Badge tone="orange">{t('flag.openCase')}</Badge>}
            {d.overdue && <Badge tone="red">{lateDays > 0 ? t('overdueByFlag', { days: lateDays }) : t('flag.overdue')}</Badge>}
          </>
        }
      >
        {d.closable && <CloseProject detail={d} amount={winnerSlot?.claimCostCreditsSnapshot ?? 0} />}
      </PageHead>

      <div className="adm-withside">
        <div className="adm-col">
          <CasesSection detail={d} />

          <Card aria-labelledby="parties-title">
            <Head id="parties-title" title={t('detail.parties')} />
            <div className="adm-padded adm-pairs">
              <Pair name={t('detail.client')}>
                {d.client ? (
                  <>
                    {d.client.name}
                    <small>{d.client.email}</small>
                  </>
                ) : (
                  '—'
                )}
              </Pair>
              <Pair name={t('detail.winner')}>
                {d.winner ? (
                  <>
                    <Link href={`/admin/companies/${d.winner.companyId}`} className="adm-link">
                      {d.winner.companyName}
                    </Link>
                    {winnerQuote && <small>{t('detail.acceptedQuote', { price: `${format.number(winnerQuote.price)} ${winnerQuote.currency}` })}</small>}
                  </>
                ) : (
                  '—'
                )}
              </Pair>
              <Pair name={t('detail.deliveryDate')}>
                <span className={d.overdue ? 'adm-error' : undefined}>{d.deliveryDate ? quoteDate(d.deliveryDate) : '—'}</span>
                {winnerSlot && <small>{t('detail.claimCredits', { n: winnerSlot.claimCostCreditsSnapshot })}</small>}
              </Pair>
              {d.cancelledAt && <Pair name={t('detail.cancelledAt')}>{dateTime(d.cancelledAt)}</Pair>}
            </div>
          </Card>

          <section aria-labelledby="slots-title">
            <h2 id="slots-title" className="adm-tabletitle">
              {t('detail.slots')}
            </h2>
            <SlotsTable detail={d} />
          </section>

          <section aria-labelledby="credits-title">
            <h2 id="credits-title" className="adm-tabletitle">
              {t('detail.credits')}
            </h2>
            <DataTable
              compact
              label={t('detail.credits')}
              columns={[{ label: t('col.date') }, { label: t('col.company') }, { label: t('col.type') }, { label: t('col.amount'), num: true }]}
              rows={d.creditMovements.map((m) => ({
                id: m.id,
                cells: [
                  dateTime(m.createdAt),
                  m.companyName,
                  <>
                    {t.has(`creditType.${m.type}`) ? t(`creditType.${m.type}`) : m.type}
                    {/* motivul din registru, sub tip: in cuvinte, cu codul in tooltip */}
                    {m.reason && (
                      <small>
                        <LedgerReason code={m.reason} />
                      </small>
                    )}
                  </>,
                  <b key="amount">{m.amount}</b>,
                ],
              }))}
              empty={<p>{t('detail.noCredits')}</p>}
            />
          </section>
        </div>

        <Timeline entries={d.timeline} />
      </div>
    </>
  );
}

function SlotsTable({ detail }: { detail: AdminRequestDetailDto }) {
  const t = useTranslations('Admin.requests');
  const tm = useTranslations('Marketplace');
  const tq = useTranslations('Quotes');
  const format = useFormatter();
  const quoteBySlot = new Map(detail.quotes.map((q) => [q.claimSlotId, q]));
  return (
    <DataTable
      compact
      label={t('detail.slots')}
      columns={[{ label: t('col.company') }, { label: t('col.claimStatus') }, { label: t('col.quote') }, { label: t('col.cost'), num: true }]}
      rows={detail.slots.map((s) => {
        const q = quoteBySlot.get(s.id);
        const winner = detail.winner?.claimSlotId === s.id;
        return {
          id: s.id,
          cells: [
            <>
              {winner ? <b>{s.companyName}</b> : s.companyName}
              <small>
                {t('detail.claimedOn', { date: format.dateTime(new Date(s.createdAt), { dateStyle: 'medium', timeZone: APP_TIME_ZONE }) })}
              </small>
            </>,
            <StatusBadge key="status" status={s.status} label={tm(`claimStatus.${s.status}`)} />,
            q ? (
              <>
                {format.number(q.price)} {q.currency}
                <small>{tq(`status.${q.status}`)}</small>
              </>
            ) : (
              '—'
            ),
            s.claimCostCreditsSnapshot,
          ],
        };
      })}
    />
  );
}
