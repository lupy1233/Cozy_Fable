'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';

// OR-4 — formatarea sumelor si a dimensiunilor, cu limba paginii (fara toLocaleString fara limba). Sumele au 2 zecimale,
// ca in restul platformei: subtotalurile afisate se aduna vizibil la total (whole-lei-rounding-breaks-subtotal-sum).
// Unitatile (lei, h, mm) vin din traduceri.
export function useQuotingFormat() {
  const locale = useLocale();
  const t = useTranslations('Quoting.units');
  return useMemo(() => {
    const tag = locale === 'en' ? 'en-GB' : 'ro-RO';
    const lei2 = new Intl.NumberFormat(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dec1 = new Intl.NumberFormat(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const int = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 });
    const date = new Intl.DateTimeFormat(tag, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Europe/Bucharest' });
    const money = (n: number | null | undefined) => (n == null ? '—' : t('lei', { value: lei2.format(n) }));
    return {
      money,
      money2: money,
      hours: (n: number | null | undefined) => (n == null ? '—' : t('hours', { value: dec1.format(n) })),
      mm: (n: number | null | undefined) => (n == null ? '—' : t('mm', { value: int.format(n) })),
      dims: (w: number, h: number, d: number) => `${w}×${h}×${d}`,
      date: (iso: string) => date.format(new Date(iso)),
    };
  }, [locale, t]);
}
