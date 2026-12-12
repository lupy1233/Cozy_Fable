'use client';

import { useTranslations } from 'next-intl';
import type { WorkspaceTotals } from '@/lib/quoting/types';
import { cn } from '@/lib/utils';
import { STALE_VALUE } from './fields';
import { useQuotingFormat } from './format';

// OR-4 — totalurile din bara de sus (produse, discount, montaj, ore, total). Etapa 2a, punctul 0: cat rezultatul de pret
// e al altei ciorne decat cea afisata, totalurile se estompeaza ca preturile de pe randuri (aceeasi regula: niciun pret
// salvat aratat ca actual langa editari). Bara e pe un singur rand: fara text vizibil in plus, doar `title` si un text
// pentru cititorul de ecran (relative: textul ascuns, pozitionat absolut, ramane in bara)
//
// Etapa 2a, R8 (masurat in browser, 960–1440 px, sume de 7 cifre, RO si EN): totalurile sunt partea care cedeaza loc, nu
// butoanele (exportul e singura actiune in doar citire). Randul se aseaza de la dreapta (row-reverse) in ordinea
// importantei — totalul cu TVA, orele, montajul, discountul, produsele — si are inaltimea unui singur rand: ce nu mai incape
// trece pe randul al doilea, ascuns (gap-y-8: nimic din el nu se vede sub primul rand). Asa dispare intai „Produse”, apoi
// discountul si montajul; totalul ramane ultimul.
// Ce se ascunde se vede in ajustari si in modul de prezentare.
export function TotalsBar({ totals, workHours, current }: { totals: WorkspaceTotals | undefined; workHours: number | null; current: boolean }) {
  const t = useTranslations('Quoting');
  const f = useQuotingFormat();
  const stale = !current && !!totals;
  const recalculating = t('panel.recalculating');
  const value = (cls: string) => cn('relative font-mono tabular-nums', cls, stale && STALE_VALUE);
  const mark = { 'data-stale': stale || undefined, title: stale ? recalculating : undefined };
  const item = 'flex shrink-0 items-baseline gap-1';
  return (
    <dl className="flex h-6 min-w-0 flex-row-reverse flex-wrap items-baseline gap-x-3 gap-y-8 overflow-hidden text-meta" data-testid="totals" data-stale={stale || undefined}>
      <div className={item}>
        <dt className="text-muted-foreground">{t('totals.final')}</dt>
        <dd className={value('text-ui font-semibold')} data-testid="total-final" data-final={totals?.final ?? ''} {...mark}>
          {f.money(totals?.final)}
          {stale && <span className="sr-only"> ({recalculating})</span>}
        </dd>
      </div>
      {/* D-OR-18: orele de manopera pentru toti membrii (fara lei pentru cine nu vede costurile) */}
      {workHours != null && (
        <div className={item}>
          <dt className="text-muted-foreground">{t('totals.hours')}</dt>
          <dd className={value('')} data-testid="total-hours" {...mark}>
            {f.hours(workHours)}
          </dd>
        </div>
      )}
      <div className={item}>
        <dt className="text-muted-foreground">{t('totals.installation')}</dt>
        <dd className={value('')} data-testid="total-installation" {...mark}>
          {f.money(totals?.installation)}
        </dd>
      </div>
      {totals?.discount ? (
        <div className={item}>
          <dt className="text-muted-foreground">{t('totals.discount')}</dt>
          <dd className={value('')} data-testid="total-discount" {...mark}>
            −{f.money(totals.discount)}
          </dd>
        </div>
      ) : null}
      <div className={item}>
        <dt className="text-muted-foreground">{t('totals.products')}</dt>
        <dd className={value('')} data-testid="total-products" data-products={totals?.products ?? ''} {...mark}>
          {f.money(totals?.products)}
        </dd>
      </div>
    </dl>
  );
}
