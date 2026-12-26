'use client';

import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Fragment, useMemo, useState } from 'react';
import { EmptyState } from '@/components/ui/empty-state';
import { issueGroups, type IssueGroup, type ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { FrozenRules, useProductionText } from './bits';

// docs/23 — fila „Verificări”: tot ce a gasit motorul, erorile intai. Acelasi mesaj la mai multe corpuri sta pe un singur
// rand, cu locurile lui ca butoane: apasarea arata corpul (si piesa) in 3D.

const LOOK = {
  ERROR: { icon: CircleX, color: 'text-crimson' },
  WARN: { icon: TriangleAlert, color: 'text-amber' },
  INFO: { icon: Info, color: 'text-info' },
} as const;
// locurile aratate din prima; restul la cerere
const FIRST_PLACES = 12;

export function ChecksTab({ index, onShow, onDraft }: { index: ProductionIndex; onShow: (cabinetId: string | undefined, partId: string | undefined) => void; onDraft: () => void }) {
  const t = useTranslations('Quoting.production.checks');
  const groups = useMemo(() => issueGroups(index.dto.model.issues), [index]);
  if (!groups.length) {
    return <EmptyState icon={CircleCheck} title={t('none')} hint={t('noneHint')} />;
  }
  return (
    <div className="mx-auto h-full w-full max-w-4xl overflow-y-auto px-4 py-4" data-testid="production-checks">
      {(['ERROR', 'WARN', 'INFO'] as const).map((severity) => {
        const own = groups.filter((g) => g.severity === severity);
        const { icon: Icon, color } = LOOK[severity];
        return (
          <Fragment key={severity}>
            {own.length > 0 && (
              <section className="mb-6 last:mb-0" aria-label={t(severity)} data-testid={`checks-${severity}`}>
                <h2 className={cn('mb-2 flex items-center gap-2 text-sm font-semibold', severity === 'ERROR' && color)}>
                  <Icon className={cn('h-4 w-4 shrink-0', color)} aria-hidden />
                  {t(severity)}
                </h2>
                <ul className="divide-y divide-border border-y border-border">
                  {own.flatMap((g) => g.rows.map((row, k) => <CheckRow key={`${g.code}-${k}`} index={index} group={g} row={row} onShow={onShow} />))}
                </ul>
              </section>
            )}
            {/* sub erori; fara erori, deasupra avertizarilor */}
            {severity === 'ERROR' && <FrozenRules index={index} onDraft={onDraft} className={cn('mb-6', own.length > 0 && '-mt-3')} />}
          </Fragment>
        );
      })}
    </div>
  );
}

function CheckRow({ index, group, row, onShow }: { index: ProductionIndex; group: IssueGroup; row: IssueGroup['rows'][number]; onShow: (cabinetId: string | undefined, partId: string | undefined) => void }) {
  const t = useTranslations('Quoting.production.checks');
  const x = useProductionText();
  const [all, setAll] = useState(false);
  const places = row.places.filter((p) => p.cabinetId || p.partId);
  const shown = all ? places : places.slice(0, FIRST_PLACES);
  const labelOf = (p: IssueGroup['rows'][number]['places'][number]): string => {
    const part = p.partId ? index.parts.get(p.partId) : undefined;
    if (part) return `${part.id} ${x.partName(part)}`;
    const c = p.cabinetId ? index.cabinets.get(p.cabinetId) : undefined;
    return c ? `${c.no} ${x.cabinetName(c)}` : (p.cabinetNo ?? p.partId ?? '');
  };
  return (
    <li className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:gap-4" data-testid="check-row" data-code={group.code}>
      <p className="min-w-0 flex-1 text-ui leading-snug">{x.issue(row.issue, index)}</p>
      <div className="flex shrink-0 flex-wrap content-start items-center gap-1 sm:w-[46%]">
        {!places.length && <span className="text-meta text-muted-foreground">{t('project')}</span>}
        {shown.map((p, i) => {
          const name = labelOf(p);
          const code = p.partId ?? p.cabinetNo ?? name;
          return (
            <button
              key={`${p.cabinetId}-${p.partId}-${i}`}
              type="button"
              onClick={() => onShow(p.cabinetId, p.partId)}
              title={t('showPlace', { place: name })}
              aria-label={t('showPlace', { place: name })}
              data-testid="check-show"
              className="inline-flex min-h-7 items-center rounded border border-border-2 bg-surface px-2 font-mono text-meta tabular-nums transition-colors hover:bg-walnut-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-lg:min-h-11 max-lg:px-3"
            >
              {code}
            </button>
          );
        })}
        {places.length > FIRST_PLACES && (
          <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="min-h-7 px-2 text-meta text-walnut underline-offset-2 hover:underline max-lg:min-h-11">
            {all ? t('less') : t('more', { n: places.length - FIRST_PLACES })}
          </button>
        )}
      </div>
    </li>
  );
}
