'use client';

import { useFormatter, useTranslations } from 'next-intl';
import type { SizingPreviewDto } from '@marketplace/shared';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { ClaimCostNote } from '../../_components/claim-cost-note';
import { Card, DataTable, Head, Loading, Pair } from '../../_ui';

const SIZES = ['SMALL', 'MEDIUM', 'LARGE'] as const;

export type PreviewState = 'idle' | 'stale' | 'loading' | 'ready';

// Panoul din dreapta: efectul modificarilor asupra cererilor recente (previzualizarea de pe server).
export function PreviewPanel({ state, data }: { state: PreviewState; data: SizingPreviewDto | undefined }) {
  const t = useTranslations('Admin.sizing');
  const tr = useTranslations('Requests');
  const format = useFormatter();
  const credits = (n: number) => format.number(n, { maximumFractionDigits: 2 });
  const size = (s: string) => (tr.has(`sizeValue.${s}`) ? tr(`sizeValue.${s}`) : s);

  return (
    <aside className="adm-side-panel" aria-labelledby="sizing-preview-title">
      <Card as="div">
        <Head id="sizing-preview-title" title={t('previewTitle')} />
        <div className="adm-padded adm-stack">
          {state === 'idle' && <p>{t('previewIdle')}</p>}
          {state === 'stale' && <p className="adm-warntext">{t('previewRequired')}</p>}
          {state === 'loading' && <Loading rows={5} className="adm-inner" />}

          {state === 'ready' && data && (
            <div className="adm-stack" aria-live="polite">
              <small>
                {t('sampleSize', { count: data.sampleSize })}
                {data.skipped > 0 && ` · ${t('skipped', { count: data.skipped })}`}
              </small>
              <DataTable
                compact
                label={t('previewTitle')}
                columns={[{ label: t('sizeCol') }, { label: t('current'), num: true }, { label: t('proposed'), num: true }]}
                rows={SIZES.map((s) => ({
                  id: s,
                  cells: [
                    size(s),
                    data.current[s],
                    <b key="p" className={cn(data.proposed[s] !== data.current[s] && 'adm-warntext')}>
                      {data.proposed[s]}
                    </b>,
                  ],
                }))}
              />
              <div>
                <Pair name={t('changedSizeLabel')}>{data.changedSize}</Pair>
                <Pair name={t('changedCostLabel')}>{data.changedCreditCost}</Pair>
                <Pair name={t('avgCostLabel')}>
                  {t('avgCostValue', { current: credits(data.avgCreditCostCurrent), proposed: credits(data.avgCreditCostProposed) })}
                </Pair>
              </div>
              {data.examples.length > 0 && (
                <div>
                  <h3>{t('examples')}</h3>
                  {data.examples.map((e) => (
                    <small key={e.requestId} className="adm-mono">
                      {e.requestId.slice(0, 8)} · {size(e.currentSize)} → {size(e.proposedSize)} · {e.currentCreditCost} → {e.proposedCreditCost}
                    </small>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        {/* E-company-21: ponderile si setarile de cost (valoare credit + interval) impreuna */}
        <div className="adm-padded adm-stack adm-foottop">
          <ClaimCostNote />
          <Link href="/admin/settings#thresholds" className="adm-link">
            {t('thresholdsLink')}
          </Link>
        </div>
      </Card>
    </aside>
  );
}
