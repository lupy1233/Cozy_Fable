'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useEstimateReport } from '@/hooks/use-claim-estimate';
import { Btn, Card, DataTable, LoadFailed, Loading } from '../../_ui';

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
    <section aria-labelledby="estimate-report-title" className="adm-col adm-gapabove" data-testid="estimate-report">
      <Card as="div" className="adm-padded adm-between adm-wrap">
        <div className="adm-stack adm-grow">
          <h2 id="estimate-report-title">{t('title')}</h2>
          <p>{t('hint')}</p>
          {d && (
            <small>
              {t('sample', { count: d.sampleSize })} · {t('mapping', { version: d.mappingVersion })}
            </small>
          )}
          {d && d.pending > 0 && (
            <small className="adm-warntext" data-testid="estimate-report-pending">
              {t('pending', { count: d.pending })}
            </small>
          )}
        </div>
        {!open ? (
          <Btn onClick={() => setOpen(true)} data-testid="estimate-report-load">
            {t('load')}
          </Btn>
        ) : (
          <Btn disabled={report.isFetching} onClick={() => void report.refetch()}>
            {t('refresh')}
          </Btn>
        )}
      </Card>

      {open && report.isPending && (
        <div aria-live="polite">
          <small>{t('loading')}</small>
          <Loading rows={4} />
        </div>
      )}
      {report.isError && <LoadFailed onRetry={() => void report.refetch()}>{t('error')}</LoadFailed>}

      {d && (
        <div className="adm-col" aria-live="polite">
          <div>
            <h3 className="adm-tabletitle">{t('bySize')}</h3>
            <DataTable
              label={t('bySize')}
              columns={[
                { label: t('size') },
                { label: t('count'), num: true },
                { label: t('cabinets'), num: true },
                { label: t('linear'), num: true },
                { label: t('hours'), num: true },
              ]}
              rows={d.bySize.map((s) => ({
                id: s.size,
                testId: 'estimate-report-size',
                cells: [size(s.size), s.count, n(s.medianCabinets), n(s.medianLinearM), n(s.medianHours)],
              }))}
            />
          </div>
          <div>
            <h3 className="adm-tabletitle">{t('rows')}</h3>
            <DataTable
              label={t('rows')}
              className="adm-scrollbox"
              columns={[
                { label: t('published') },
                { label: t('rooms') },
                { label: t('size') },
                { label: t('score'), num: true },
                { label: t('credits'), num: true },
                { label: t('cabinets'), num: true },
                { label: t('linear'), num: true },
                { label: t('hours'), num: true },
                { label: t('status') },
              ]}
              rows={d.rows.map((r) => {
                const v = r.volume;
                return {
                  id: r.requestId,
                  testId: 'estimate-report-row',
                  cells: [
                    format.dateTime(new Date(r.publishedAt), { dateStyle: 'short' }),
                    r.roomTypes.map((x) => (tRoom.has(x) ? tRoom(x) : x)).join(', '),
                    r.score ? size(r.score.size) : t('none'),
                    n(r.score?.baseScore),
                    n(r.score?.creditCost),
                    n(v?.cabinets),
                    v ? n(v.linearM.lower + v.linearM.upper + v.linearM.tall) : t('none'),
                    n(v?.referenceHours),
                    v ? t(`statusValue.${v.status}`) : t('none'),
                  ],
                };
              })}
            />
          </div>
        </div>
      )}
    </section>
  );
}
