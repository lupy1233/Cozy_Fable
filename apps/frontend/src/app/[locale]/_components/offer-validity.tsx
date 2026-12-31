'use client';

import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useNow } from '@/hooks/use-now';
import { isOpenQuote } from '@/lib/quote-version';
import { useQuoteDate } from './use-quote-terms';

const DAY_MS = 86_400_000;
// sub acest prag valabilitatea e semnalata cu chihlimbar (la fel ca in tabelul de comparatie)
const EXPIRING_SOON_DAYS = 3;

// Pana cand tine oferta, la client si la firma.
// E-admin-platform-3: pe oferta acceptata valabilitatea nu mai conteaza — data acordului
export function ValidityLine({ quote, v }: { quote: QuoteDto; v: QuoteVersionDto }) {
  const t = useTranslations('Quotes');
  const longDate = useQuoteDate();
  const now = useNow(60_000);
  if (quote.status === 'ACCEPTED' && quote.acceptedAt) {
    return <span className="font-medium text-sage-ink">{t('acceptedOn', { date: longDate(quote.acceptedAt) })}</span>;
  }
  // m2: valabilitatea conteaza doar pe ofertele inca deschise (refuzata / retrasa / inlocuita: nimic)
  if (!isOpenQuote(quote)) return null;
  if (v.isExpired) return <span className="font-medium text-brass-ink">{t('expired')}</span>;
  const soon = Math.floor((Date.parse(v.validUntil) - now) / DAY_MS) <= EXPIRING_SOON_DAYS;
  return (
    <span className={soon ? 'font-medium text-brass-ink' : 'text-muted-foreground'}>
      {t('validUntil', { date: longDate(v.validUntil) })}
    </span>
  );
}
