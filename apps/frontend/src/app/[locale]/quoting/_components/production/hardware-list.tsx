'use client';

import type { production } from '@marketplace/pricing';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { groupOfHardware } from '@/components/production3d/legend';
import { LegendIcon } from '@/components/production3d/legend-icon';
import type { HardwareRow } from '@/lib/quoting/production-lists';
import { useProductionText } from './bits';

// docs/23 — feroneria numarata din modelul 3D: semnul din legenda 3D, numele, felul si marimea, cate bucati (glisierele in perechi).
// Fara articole si coduri: modelul nu le stie, sunt in „Necesarul pe furnizor”.

export interface HardwareText {
  name: (h: HardwareRow) => string;
  /** „aplicată”, „500 mm, din setul sertarului metalic”; gol cand nu e nimic de spus */
  detail: (h: HardwareRow) => string;
  count: (h: HardwareRow) => string;
  /** tot, pe un rand: pentru text si pentru hartie */
  line: (h: HardwareRow) => string;
}

export function useHardwareText(): HardwareText {
  const t = useTranslations('Quoting.production.hardware');
  const tPart = useTranslations('Quoting.production.part');
  const x = useProductionText();
  return useMemo(() => {
    const name = (h: HardwareRow) => t(`name.${h.kind as production.HardwareKind}`);
    const detail = (h: HardwareRow) => [h.variant && t.has(`variant.${h.variant}`) ? t(`variant.${h.variant}`) : '', h.size ? t('size', { mm: x.mm(h.size) }) : '', h.fromSet ? t('fromSet') : ''].filter(Boolean).join(', ');
    return { name, detail, count: (h) => (h.unit === 'PAIR' ? t('pairs', { n: h.count }) : tPart('pieces', { n: h.count })), line: (h) => [name(h), detail(h)].filter(Boolean).join(', ') };
  }, [t, tPart, x]);
}

export function HardwareList({ rows, showTemplate = false, testId }: { rows: readonly HardwareRow[]; /** spune la fiecare rand ca se pune dupa sablon */ showTemplate?: boolean; testId?: string }) {
  const t = useTranslations('Quoting.production.hardware');
  const text = useHardwareText();
  return (
    <ul className="adm-pr-st-hw" data-testid={testId}>
      {rows.map((h) => {
        const detail = [text.detail(h), showTemplate && !h.drilled ? t('byTemplate') : ''].filter(Boolean).join(', ');
        return (
          <li key={[h.kind, h.variant, h.size, h.drilled, h.fromSet].join()}>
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
    </ul>
  );
}
