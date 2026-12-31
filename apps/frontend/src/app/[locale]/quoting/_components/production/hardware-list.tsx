'use client';

import type { production } from '@marketplace/pricing';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { groupOfHardware } from '@/components/production3d/legend';
import { LegendIcon } from '@/components/production3d/legend-icon';
import type { HardwareRow } from '@/lib/quoting/production-lists';
import { useProductionText } from './bits';

// docs/23 — feroneria numarata din modelul 3D: semnul din legenda 3D, numele, felul si marimea, cate bucati (glisierele in perechi).
// Fara articole si coduri: modelul nu le stie, sunt in „Necesarul pe furnizor”. La firma cu regulile ei se spune ce nu are cod sau articol.

export interface HardwareText {
  name: (h: HardwareRow) => string;
  /** „aplicată”, „500 mm, din setul sertarului metalic”; gol cand nu e nimic de spus */
  detail: (h: HardwareRow) => string;
  count: (h: HardwareRow) => string;
  /** tot, pe un rand: pentru text si pentru hartie */
  line: (h: HardwareRow) => string;
  /** ce nu e in model si nu are cod: numele, apoi numele cu tot cu „cod lipsă” */
  fitting: (f: production.OrderFitting) => string;
  fittingLine: (f: production.OrderFitting) => string;
}

/** `own` = proiect facut dupa regulile firmei: confirmatul se numeste eurosurub 7 × 50 */
export function useHardwareText(own = false): HardwareText {
  const t = useTranslations('Quoting.production.hardware');
  const tPart = useTranslations('Quoting.production.part');
  const x = useProductionText();
  return useMemo(() => {
    const name = (h: HardwareRow) => (h.hidden ? t('own.RUNNER') : h.side ? t('own.RUNNER_SIDE') : own && h.kind === 'CONFIRMAT' ? t('own.CONFIRMAT') : t(`name.${h.kind as production.HardwareKind}`));
    const detail = (h: HardwareRow) => [h.variant && t.has(`variant.${h.variant}`) ? t(`variant.${h.variant}`) : '', h.size ? t('size', { mm: x.mm(h.size) }) : '', h.push ? t('push') : '', h.fromSet ? t('fromSet') : '', h.article ? t('article', { code: h.article }) : '', h.missing ? t(`missing.${h.missing}`) : '', h.priced ? t('priced', { name: h.priced }) : '', h.mismatch ? t(`mismatch.${h.mismatch}`) : '', h.notPriced ? t(`notPriced.${h.notPriced}`) : ''].filter(Boolean).join(', ');
    const fitting = (f: production.OrderFitting) => t(`fitting.${f.kind}`);
    return { fitting, fittingLine: (f) => `${fitting(f)}, ${t('noCode')}`, name, detail, count: (h) => (h.unit === 'PAIR' ? t('pairs', { n: h.count }) : tPart('pieces', { n: h.count })), line: (h) => [name(h), detail(h)].filter(Boolean).join(', ') };
  }, [t, tPart, x, own]);
}

export function HardwareList({ rows, fittings = [], own = false, showTemplate = false, placeOf, testId }: {
  rows: readonly HardwareRow[];
  fittings?: readonly production.OrderFitting[];
  own?: boolean;
  /** spune la fiecare rand ca se pune dupa sablon */
  showTemplate?: boolean;
  /** locul masurat, in locul sablonului: „axul la 1906 mm peste fața de sus a fundului…”; gol = nu il are */
  placeOf?: (h: HardwareRow) => string;
  testId?: string;
}) {
  const t = useTranslations('Quoting.production.hardware');
  const tPart = useTranslations('Quoting.production.part');
  const text = useHardwareText(own);
  return (
    <ul className="adm-pr-st-hw" data-testid={testId}>
      {rows.map((h) => {
        const detail = [text.detail(h), h.drilled ? '' : h.hidden ? t('runnerTemplate') : placeOf?.(h) || (showTemplate ? t('byTemplate') : '')].filter(Boolean).join(', ');
        return (
          <li key={[h.kind, h.variant, h.size, h.drilled, h.fromSet, h.hidden, h.side, h.push, h.article, h.missing, h.priced, h.mismatch, h.notPriced].join()}>
            <span aria-hidden>
              <LegendIcon group={groupOfHardware(h.kind)} color="var(--adm-action)" />
            </span>
            <span>
              <b>{text.name(h)}</b>
              {detail && <small>{detail}</small>}
            </span>
            <span>{text.count(h)}</span>
          </li>
        );
      })}
      {fittings.map((f) => (
        <li key={f.kind}>
          <span aria-hidden>
            <LegendIcon group="OTHER" color="var(--adm-action)" />
          </span>
          <span>
            <b>{text.fitting(f)}</b>
            <small>{t('noCode')}</small>
          </span>
          <span>{tPart('pieces', { n: f.count })}</span>
        </li>
      ))}
    </ul>
  );
}
