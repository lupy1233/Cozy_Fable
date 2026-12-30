'use client';

import { ArrowRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { numberText } from '../../../_components/settings-fields';
import { sampleSize } from './sample-cabinet';
import type { ChangeRow, Fact, SampleChange } from './sample-change';

const SHOWN_ROWS = 4;
const SHOWN_PLACES = 5;
/* randurile cu locul picioarelor si cu numarul de prinderi sunt despre feronerie, nu despre o placa */
const HARDWARE = new Set(['CONFIRMAT', 'CAM', 'DOWEL', 'SEEN_JOINT', 'RAFIX', 'HINGE', 'RUNNER', 'LEG']);

function useChangeText() {
  const t = useTranslations('Quoting.howWeWork');
  const kinds = useTranslations('Quoting.production.kinds');
  const locale = useLocale();
  const num = (n: number) => numberText(n, locale), list = (parts: string[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(parts);
  const size = (s: string) => s.split(' × ').map((x) => num(Number(x))).join(' × ');
  const text = (fact: Fact | null, other: Fact | null): string => {
    if (!fact) return t('change.none');
    switch (fact.kind) {
      case 'SIZE': {
        const parts = [`${fact.sizes.map(size).join(' · ')} mm`];
        if (fact.cut.join() !== fact.sizes.join()) parts.push(`(${t('change.cut', { size: fact.cut.map(size).join(' · ') })})`);
        /* numarul de bucati se spune doar cand se schimba */
        if (other?.kind !== 'SIZE' || other.count !== fact.count) parts.push(`· ${t('change.pieces', { count: fact.count })}`);
        return parts.join(' ');
      }
      case 'BANDS': return fact.bands.map((b) => t(`change.bands.${b}`)).join(' · ');
      case 'HOLES': return t('change.holes', { count: fact.count, hole: list(fact.holes.map((h) => (h.through ? t('change.holeThrough', { d: num(h.d) }) : t('change.hole', { d: num(h.d), depth: num(h.depth) })))) });
      case 'PLACE': return t('change.at', { list: fact.at.length > SHOWN_PLACES ? `${fact.at.slice(0, SHOWN_PLACES).map(num).join(', ')}…` : list(fact.at.map(num)) });
      default: return String(fact.count);
    }
  };
  const label = (row: ChangeRow): string => {
    const part = HARDWARE.has(row.part) ? t(`hardware.${row.part}`) : kinds(row.part);
    const detail = [row.hole ? t(`holes.${row.hole}`) : null, row.from ? t(`change.from.${row.from}`) : null].filter(Boolean).join(', ');
    return detail ? t('change.label', { part, detail }) : part;
  };
  return { t, text, label };
}

/** Ce iese din raspuns la un corp adevarat, calculat de motorul ofertelor. `change` null = nu se vede nimic; 'waiting' = valoarea scrisa nu e buna */
export function ChangePanel({ change }: { change: SampleChange | null | 'waiting' }) {
  const { t, text, label } = useChangeText();
  const [all, setAll] = useState(false);
  const known = change !== 'waiting' ? change : null, changed = known?.mode === 'CHANGED', rows = known?.rows ?? [];
  const shown = all ? rows : rows.slice(0, SHOWN_ROWS), more = rows.length - SHOWN_ROWS;
  return (
    <section aria-labelledby="hww-change" className="rounded-lg border border-border bg-surface-2/50 p-3 sm:p-4" data-testid="question-change" data-mode={known?.mode ?? (change === 'waiting' ? 'WAITING' : 'NONE')}>
      <h3 id="hww-change" className="text-ui font-semibold">{t(known && !changed ? 'change.result' : 'change.title')}</h3>
      {known && <p className="text-meta text-muted-foreground">{t(`samples.${known.sample}`, { size: t('size', sampleSize(known.sample)) })}</p>}
      {!known && <p className="mt-1 text-ui text-muted-foreground">{t(change === 'waiting' ? 'change.waiting' : 'change.nothing')}</p>}
      {known && (
        <>
          <dl className="mt-2 divide-y divide-border">
            {shown.map((row) => (
              <div key={[row.part, row.hole, row.from, (row.after ?? row.before)?.kind].join('|')} className="grid gap-x-4 py-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <dt className="text-ui text-muted-foreground">{label(row)}</dt>
                <dd className="flex flex-wrap items-center gap-x-2 text-ui">
                  {changed && (
                    <>
                      <span className="text-muted-foreground">{text(row.before, row.after)}</span>
                      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="sr-only">{t('change.arrow')}</span>
                    </>
                  )}
                  <span className="font-medium">{text(row.after, row.before)}</span>
                </dd>
              </div>
            ))}
          </dl>
          {more > 0 && (
            <button type="button" className="mt-1 min-h-11 text-ui font-medium text-walnut underline-offset-4 hover:underline sm:min-h-8" onClick={() => setAll((v) => !v)} aria-expanded={all}>
              {all ? t('change.less') : t('change.more', { count: more })}
            </button>
          )}
          {changed && <p className="mt-1 text-meta text-muted-foreground">{t('change.rest')}</p>}
        </>
      )}
    </section>
  );
}
