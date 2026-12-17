'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useEstimateReport } from '@/hooks/use-claim-estimate';

// OR-8a (docs/20 §OR-8, livrabilul 5) — volumul propus din raspunsuri langa scorul de azi, pe ultimele 200 de cereri
// publicate. Fara lei. PO alege din el pragurile pentru sprintul 16 (D-OR-20); scorul nu se schimba aici.
// Se cere la apasare: prima citire calculeaza volumele lipsa (cel mult 40, prin piscina), restul la reincarcare.
export function EstimateReport() {
  const t = useTranslations('Admin.sizing.report');
  const tr = useTranslations('Requests');
  const tRoom = useTranslations('Requests.roomType');
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const report = useEstimateReport(open);
  const n = (x: number | null | undefined) => (x == null ? t('none') : format.number(x, { maximumFractionDigits: 2 }));
  const size = (s: string) => (tr.has(`sizeValue.${s}`) ? tr(`sizeValue.${s}`) : s);
  const d = report.data;

  return (
    <section aria-labelledby="estimate-report-title" className="flex flex-col gap-4 rounded-xl border border-border-2 bg-surface p-6" data-testid="estimate-report">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex max-w-3xl flex-col gap-1">
          <h2 id="estimate-report-title" className="heading-section">
            {t('title')}
          </h2>
          <p className="text-ui text-muted-foreground">{t('hint')}</p>
        </div>
        {!open ? (
          <Button type="button" variant="outline" onClick={() => setOpen(true)} data-testid="estimate-report-load">
            {t('load')}
          </Button>
        ) : (
          <Button type="button" variant="ghost" disabled={report.isFetching} onClick={() => void report.refetch()}>
            {t('refresh')}
          </Button>
        )}
      </div>

      {open && report.isPending && (
        <div aria-live="polite">
          <p className="text-ui text-muted-foreground">{t('loading')}</p>
          <SkeletonText lines={4} />
        </div>
      )}
      {report.isError && <Alert tone="crimson" title={t('error')} />}

      {d && (
        <div className="flex flex-col gap-4" aria-live="polite">
          <p className="text-ui text-muted-foreground">
            {t('sample', { count: d.sampleSize })} · {t('mapping', { version: d.mappingVersion })}
          </p>
          {d.pending > 0 && <p className="text-ui text-amber" data-testid="estimate-report-pending">{t('pending', { count: d.pending })}</p>}

          <h3 className="font-medium">{t('bySize')}</h3>
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <THead>
                <TR>
                  <TH scope="col">{t('size')}</TH>
                  <TH scope="col" className="text-right">{t('count')}</TH>
                  <TH scope="col" className="text-right">{t('cabinets')}</TH>
                  <TH scope="col" className="text-right">{t('linear')}</TH>
                  <TH scope="col" className="text-right">{t('hours')}</TH>
                </TR>
              </THead>
              <TBody>
                {d.bySize.map((s) => (
                  <TR key={s.size} data-testid="estimate-report-size">
                    <TD>{size(s.size)}</TD>
                    <TD className="text-right tabular-nums">{s.count}</TD>
                    <TD className="text-right tabular-nums">{n(s.medianCabinets)}</TD>
                    <TD className="text-right tabular-nums">{n(s.medianLinearM)}</TD>
                    <TD className="text-right tabular-nums">{n(s.medianHours)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>

          <h3 className="font-medium">{t('rows')}</h3>
          <div className="max-h-[480px] overflow-auto rounded-lg border border-border">
            <Table>
              <THead>
                <TR>
                  <TH scope="col">{t('published')}</TH>
                  <TH scope="col">{t('rooms')}</TH>
                  <TH scope="col">{t('size')}</TH>
                  <TH scope="col" className="text-right">{t('score')}</TH>
                  <TH scope="col" className="text-right">{t('credits')}</TH>
                  <TH scope="col" className="text-right">{t('cabinets')}</TH>
                  <TH scope="col" className="text-right">{t('linear')}</TH>
                  <TH scope="col" className="text-right">{t('hours')}</TH>
                  <TH scope="col">{t('status')}</TH>
                </TR>
              </THead>
              <TBody>
                {d.rows.map((r) => {
                  const v = r.volume;
                  return (
                    <TR key={r.requestId} data-testid="estimate-report-row">
                      <TD className="whitespace-nowrap tabular-nums">{format.dateTime(new Date(r.publishedAt), { dateStyle: 'short' })}</TD>
                      <TD>{r.roomTypes.map((x) => (tRoom.has(x) ? tRoom(x) : x)).join(', ')}</TD>
                      <TD>{r.score ? size(r.score.size) : t('none')}</TD>
                      <TD className="text-right tabular-nums">{n(r.score?.baseScore)}</TD>
                      <TD className="text-right tabular-nums">{n(r.score?.creditCost)}</TD>
                      <TD className="text-right tabular-nums">{n(v?.cabinets)}</TD>
                      <TD className="text-right tabular-nums">{v ? n(v.linearM.lower + v.linearM.upper + v.linearM.tall) : t('none')}</TD>
                      <TD className="text-right tabular-nums">{n(v?.referenceHours)}</TD>
                      <TD>{v ? t(`statusValue.${v.status}`) : t('none')}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </div>
        </div>
      )}
    </section>
  );
}
