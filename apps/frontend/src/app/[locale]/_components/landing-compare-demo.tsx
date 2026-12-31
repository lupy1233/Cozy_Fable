import type { QuoteVatMode } from '@marketplace/shared';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { formatLei } from '@/lib/money';
import { cn } from '@/lib/utils';
import { COMPARE_ROW_KEYS, type CompareRowKey } from './offer-compare-rows';

// Tabelul-exemplu al primei pagini (a3, etapa 4): aceleasi rubrici, cu aceleasi
// etichete (Quotes.compare.*) si in aceeasi ordine ca tabelul real de comparare.
// Proiectarea lipseste: exemplul e o bucatarie fara proiectare cu plata, iar in tabelul real
// rubrica apare doar la cererile cu proiectare cu plata.
// Cifrele sunt ilustrative si scrise ca atare (nu se calculeaza nimic): firma B are pretul de
// pornire cel mai mic, dar fara TVA (21%) iese mai scumpa decat C — exact ce arata tabelul real.
//
// 2026-12-28: totalurile se potrivesc cu estimarea pe care o da formularul pentru o bucatarie de 3,5 m (altfel exemplul
// ar promite un pret mai mic decat vede omul doi pasi mai tarziu), iar garantia nu coboara sub cele 24 de luni din
// intrebarile paginii. Cea mai ieftina are doar eticheta ei: o coloana colorata ar parea recomandarea noastra.
// ACELASI tabel pe orice ecran: sub `sm` fiecare rand e o grila cu trei coloane egale, iar numele rubricii sta deasupra
// lor, deci toate cele trei firme incap pe telefon, fara derulare in lateral. `display: grid` scoate intelesul de tabel in
// Safari, deci rolurile sunt scrise.

type DemoVat = QuoteVatMode;
type DemoFirm = {
  key: 'firmA' | 'firmB' | 'firmC';
  price: number;
  vat: DemoVat;
  totalWithVat: number;
  term: { weeks: number } | { workingDays: number };
  workingDays: number;
  months: number;
  transport: boolean;
  assembly: boolean;
  validDays: number;
};

export const DEMO_FIRMS: DemoFirm[] = [
  { key: 'firmA', price: 24900, vat: 'VAT_INCLUDED', totalWithVat: 24900, term: { weeks: 6 }, workingDays: 30, months: 24, transport: true, assembly: true, validDays: 14 },
  { key: 'firmB', price: 19900, vat: 'VAT_EXCLUDED', totalWithVat: 24079, term: { weeks: 8 }, workingDays: 40, months: 24, transport: true, assembly: false, validDays: 14 },
  { key: 'firmC', price: 23500, vat: 'NOT_VAT_PAYER', totalWithVat: 23500, term: { workingDays: 35 }, workingDays: 35, months: 36, transport: false, assembly: true, validDays: 10 },
];

// rubricile exemplului = rubricile tabelului real, fara proiectare
export const DEMO_ROW_KEYS = COMPARE_ROW_KEYS.filter((k) => k !== 'design');

const lowest = Math.min(...DEMO_FIRMS.map((f) => f.totalWithVat));
const fastest = Math.min(...DEMO_FIRMS.map((f) => f.workingDays));

const ROW = 'border-b max-sm:grid max-sm:grid-cols-3';
const CELL = 'min-w-0 text-pretty pl-3.5 pr-1.5 text-left align-baseline font-normal sm:px-5';
const VALUE_CELL = 'pb-[9px] pt-0.5 text-ui sm:py-[9px] sm:text-sm';

export function LandingCompareDemo({ className }: { className?: string }) {
  const t = useTranslations('LandingV2.compare');
  const tc = useTranslations('Quotes.compare');
  const locale = useLocale();

  const amount = 'whitespace-nowrap text-lead leading-5 tabular-nums';
  const pair = 'flex flex-col items-start gap-x-2 gap-y-1 sm:flex-row sm:flex-wrap sm:items-center';
  const sub = 'text-xs text-muted-foreground';
  const best = 'whitespace-nowrap rounded-full bg-sage-soft px-2 py-px text-xs font-medium text-sage-ink max-[340px]:px-1';
  const vatLabel: Record<DemoVat, string> = {
    VAT_INCLUDED: tc('vatIncluded'),
    VAT_EXCLUDED: tc('vatExcluded'),
    NOT_VAT_PAYER: tc('vatNotPayer'),
  };
  const yesNo = (included: boolean) =>
    included ? tc('included') : <span className="text-muted-foreground">{tc('notIncluded')}</span>;

  const rows: Record<Exclude<CompareRowKey, 'design'>, (f: DemoFirm) => ReactNode> = {
    price: (f) => <span className={amount}>{formatLei(f.price, locale)}</span>,
    // „firma nu e / plătitoare de TVA”, nu „... / de TVA”
    vat: (f) => <span className="block text-balance">{vatLabel[f.vat]}</span>,
    // randul care hotaraste: totalul la care se ajunge, nu pretul de pornire
    totalLeiVat: (f) => (
      <span className={pair}>
        <span className="whitespace-nowrap text-base font-semibold tabular-nums sm:text-lg sm:leading-6">
          {formatLei(f.totalWithVat, locale)}
        </span>
        {f.totalWithVat === lowest && <span className={best}>{tc('lowest')}</span>}
      </span>
    ),
    term: (f) => (
      <span className="flex flex-col items-start gap-0.5">
        <span className={pair}>
          <span className={cn('text-lead leading-5', f.workingDays === fastest && 'font-medium')}>
            {'weeks' in f.term ? tc('weeks', { n: f.term.weeks }) : tc('workingDays', { n: f.term.workingDays })}
          </span>
          {f.workingDays === fastest && <span className={best}>{tc('fastest')}</span>}
        </span>
        {'weeks' in f.term && (
          <span className={sub}>{tc('termEquals', { days: tc('workingDays', { n: f.workingDays }) })}</span>
        )}
      </span>
    ),
    warranty: (f) => <span className="text-lead leading-5">{tc('months', { n: f.months })}</span>,
    transport: (f) => yesNo(f.transport),
    assembly: (f) => yesNo(f.assembly),
    status: (f) => t('validFor', { n: f.validDays }),
  };

  return (
    <figure className={cn('min-w-0 overflow-hidden rounded-xl border border-border bg-surface shadow-lg', className)}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-3.5 py-2.5 sm:px-5 sm:py-3">
        <span className="heading-card">{t('title')}</span>
        <span className="rounded-full border border-border-2 px-2.5 py-px text-ui text-muted-foreground">{t('example')}</span>
      </div>
      <table role="table" className="w-full border-collapse max-sm:block sm:table-fixed">
        <thead role="rowgroup" className="max-sm:block">
          <tr role="row" className={ROW}>
            <th role="columnheader" scope="col" className={cn(CELL, 'max-sm:sr-only sm:w-[20%] sm:py-[9px]')}>
              <span className="label">{tc('field')}</span>
            </th>
            {DEMO_FIRMS.map((f) => (
              <th
                key={f.key}
                role="columnheader"
                scope="col"
                className={cn(CELL, 'pb-2 pt-2.5 text-sm font-semibold sm:py-[9px]')}
              >
                {t(f.key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {DEMO_ROW_KEYS.map((key, i) => {
            const total = key === 'totalLeiVat';
            return (
              <tr
                key={key}
                role="row"
                className={cn(
                  ROW,
                  i === DEMO_ROW_KEYS.length - 1 && 'border-b-0',
                  // totalul sta intre doua linii de alama, ca suma finala de pe o oferta scrisa
                  (total || DEMO_ROW_KEYS[i + 1] === 'totalLeiVat') && 'border-b-brass/60',
                )}
              >
                <th
                  role="rowheader"
                  scope="row"
                  className={cn(
                    CELL,
                    'max-sm:col-span-3 max-sm:pt-2 max-sm:text-xs sm:py-[9px] sm:text-sm',
                    total ? 'font-medium text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {tc(key)}
                </th>
                {DEMO_FIRMS.map((f) => (
                  <td key={f.key} role="cell" className={cn(CELL, VALUE_CELL)}>
                    {rows[key as Exclude<CompareRowKey, 'design'>](f)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <figcaption className="text-balance border-t border-border bg-surface-2 px-3.5 py-3 text-ui text-muted-foreground sm:px-5">
        {t('caption')}
      </figcaption>
    </figure>
  );
}
