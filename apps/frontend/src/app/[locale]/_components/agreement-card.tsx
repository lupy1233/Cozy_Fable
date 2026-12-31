'use client';

import { CheckCircle2, ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { StatusPill } from '@/components/ui/status-pill';
import { displayedVersion } from '@/lib/quote-version';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { cn } from '@/lib/utils';
import { contractAmount } from './contract-amount';
import { OfferPdfButton, offerPdfFileName } from './offer-pdf-button';
import { useQuoteDate, useQuoteMoney, useVersionTerms } from './use-quote-terms';

// E-admin-platform-3 — "Acordul vostru": ce s-a convenit la acceptare (firma, pret, termen,
// garantie, data acordului), vizibil clientului si firmei castigatoare. Data de livrare
// depasita pe un proiect inca in lucru primeste semnalul "Termen depasit".
const ACTIVE_STATUSES = ['ACCEPTED', 'IN_EXECUTION'];

// ziua de azi (YYYY-MM-DD) in ora Romaniei, nu a browserului
function bucharestToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** data livrarii din oferta a trecut, iar comanda e inca in lucru */
export const isPastDelivery = (version: Pick<QuoteVersionDto, 'deliveryDate'>, requestStatus: string): boolean =>
  !!version.deliveryDate && ACTIVE_STATUSES.includes(requestStatus) && version.deliveryDate < bucharestToday();

/** clientul: acordul e varianta scurta a ofertei; documentul intreg se deschide la cerere, in blocul `controls` */
export interface FullOffer {
  open: boolean;
  onToggle: () => void;
  controls: string;
}

export function AgreementCard({
  quote,
  requestStatus,
  mode,
  fullOffer,
}: {
  quote: QuoteDto;
  requestStatus: string;
  mode: 'client' | 'company';
  fullOffer?: FullOffer;
}) {
  // E-client-1: versiunea confirmata la accept (fallback: ultima, pe accepturile vechi)
  const version = displayedVersion(quote);
  if (!version) return null;
  const props: AgreementProps = { quote, version, overdue: isPastDelivery(version, requestStatus) };
  return mode === 'client' ? <ClientAgreement {...props} fullOffer={fullOffer} /> : <CompanyAgreement {...props} />;
}

interface AgreementProps {
  quote: QuoteDto;
  version: QuoteVersionDto;
  overdue: boolean;
}

// Clientul: suma de platit cea dintai, aceeasi ca in fereastra de acceptare, apoi din ce e facuta si termenele.
function ClientAgreement({ quote, version: v, overdue, fullOffer }: AgreementProps & { fullOffer?: FullOffer }) {
  const t = useTranslations('Fulfillment.agreement');
  const tq = useTranslations('Quotes');
  const titleId = useId();
  const money = useQuoteMoney();
  const date = useQuoteDate();
  const terms = useVersionTerms();
  const other = v.currency === 'RON' ? 'EUR' : 'RON';
  const amount = contractAmount(v);
  const design = v.designFee != null;
  const agreed = t(design ? 'total' : 'price');

  const rows: { label: string; value: ReactNode; note?: string }[] = [];
  if (design) {
    // proiectare cu plata: pretul mobilierului ramane o estimare pana la proiect
    rows.push({ label: tq('furnitureEstimate'), value: money(v.price, v.currency) }, { label: t('designFee'), value: money(v.designFee!, v.currency) });
  }
  if (amount.withVat) rows.push({ label: agreed, value: money(design ? v.total : v.price, v.currency), note: tq('vatShown.VAT_EXCLUDED') });
  const included = terms.included(v);
  if (included) rows.push({ label: tq('builder.included.label'), value: included });
  if (v.deliveryDate) rows.push({ label: t('deliveryDate'), value: date(v.deliveryDate) });
  const term = terms.term(v);
  if (term) rows.push({ label: t('deliveryTerm'), value: term });
  const warranty = terms.warranty(v);
  if (warranty) rows.push({ label: t('warranty'), value: warranty });
  if (quote.acceptedAt) rows.push({ label: t('acceptedAt'), value: date(quote.acceptedAt) });

  return (
    <Card as="section" aria-labelledby={titleId} className="sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="heading-section">
          {t('title')}
        </h2>
        {overdue && <StatusPill tone="problem">{t('overdue')}</StatusPill>}
      </div>
      <p className="mt-3 text-ui text-muted-foreground">{amount.withVat ? tq('totalWithVat') : agreed}</p>
      <p className="mt-0.5 text-3xl font-semibold leading-tight tracking-tight tabular-nums">{money(amount.value, v.currency)}</p>
      <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">≈ {money(amount.alt, other)}</p>
      {!amount.withVat && v.vatMode && <p className="mt-1.5 text-ui text-muted-foreground">{tq(`vatShown.${v.vatMode}`)}</p>}
      <dl className="mt-4 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-5 border-t border-border py-2.5 last:pb-0">
            <dt className="shrink-0 text-muted-foreground">{r.label}</dt>
            <dd className="min-w-0 break-words text-right tabular-nums">
              {r.value}
              {r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {design && <p className="mt-3 text-pretty text-ui text-muted-foreground">{tq('designEstimateNote')}</p>}
      {fullOffer && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 border-t border-border pt-1.5">
          <button type="button" className="quiet-link" onClick={fullOffer.onToggle} aria-expanded={fullOffer.open} aria-controls={fullOffer.controls}>
            {tq(fullOffer.open ? 'hideFullOffer' : 'showFullOffer')}
            <ChevronDown aria-hidden className={cn('size-4 transition-transform', fullOffer.open && 'rotate-180')} />
          </button>
          {!fullOffer.open && <OfferPdfButton quoteId={quote.id} mode="client" fileName={offerPdfFileName(quote.companyName, v.version)} />}
        </div>
      )}
    </Card>
  );
}

function CompanyAgreement({ quote, version: current, overdue }: AgreementProps) {
  const t = useTranslations('Fulfillment.agreement');
  const tq = useTranslations('Quotes');
  const titleId = useId();
  // e7: sume si date ca pe cardul ofertei — limba aplicatiei, "lei", ora Romaniei
  const money = useQuoteMoney();
  const date = useQuoteDate();
  const terms = useVersionTerms();
  // a4: moneda e a variantei confirmate (o varianta noua poate fi in alta moneda)
  const currency = current.currency;
  const other = currency === 'RON' ? 'EUR' : 'RON';
  // data calendaristica (YYYY-MM-DD) — useQuoteDate o ia la pranz UTC, fara zi sarita
  const deliveryLabel = current.deliveryDate ? date(current.deliveryDate) : null;

  const rows: { label: string; value: ReactNode }[] = [];
  rows.push({
    label: t('price'),
    value: (
      <>
        <span className="font-mono font-medium">{money(current.price, currency)}</span>
        <span className="ml-2 text-xs text-muted-foreground">
          ≈ {money(currency === 'RON' ? current.priceEur : current.priceRon, other)}
        </span>
      </>
    ),
  });
  if (current.designFee != null) {
    rows.push({
      label: t('designFee'),
      value: (
        <>
          <span className="font-mono">{money(current.designFee, currency)}</span>
          <span className="ml-2 text-xs text-muted-foreground">
            ≈ {money((currency === 'RON' ? current.designFeeEur : current.designFeeRon) ?? 0, other)}
          </span>
        </>
      ),
    });
    // E-client-1: totalul convenit = lucrare + proiectare (docs/03)
    rows.push({
      label: t('total'),
      value: (
        <>
          <span className="font-mono text-base font-medium">{money(current.total, currency)}</span>
          <span className="ml-2 text-xs text-muted-foreground">
            ≈ {money(currency === 'RON' ? current.totalEur : current.totalRon, other)}
          </span>
        </>
      ),
    });
  }
  // aceeasi propozitie ca pe oferta: clientul vede suma cu TVA, firma trebuie sa stie la fel; ofertele vechi nu o au
  const vat = terms.vat(current);
  if (vat) rows.push({ label: tq('builder.vat.label'), value: vat });
  if (deliveryLabel) {
    rows.push({ label: t('deliveryDate'), value: <span className="font-mono">{deliveryLabel}</span> });
  }
  if (current.deliveryTerm) rows.push({ label: t('deliveryTerm'), value: current.deliveryTerm });
  if (current.warranty) rows.push({ label: t('warranty'), value: current.warranty });
  if (quote.acceptedAt) {
    rows.push({
      label: t('acceptedAt'),
      value: <span className="font-mono">{date(quote.acceptedAt)}</span>,
    });
  }

  // salvie = acord incheiat; carmin doar cand data de livrare a trecut pe un proiect inca in lucru
  return (
    <Card as="section" aria-labelledby={titleId} className={cn(overdue && 'border-crimson/40')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="heading-card">
          {t('title')}
        </h2>
        {overdue ? (
          <Badge tone="crimson" dot>
            {t('overdue')}
          </Badge>
        ) : (
          <CheckCircle2 className="h-5 w-5 shrink-0 text-sage" aria-hidden />
        )}
      </div>
      <dl className="mt-3 flex flex-col text-sm">
        {rows.map((r) => (
          <div
            key={r.label}
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-border py-2 first:border-t-0 first:pt-0 last:pb-0"
          >
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="min-w-0 text-right">{r.value}</dd>
          </div>
        ))}
      </dl>
      {overdue && <p className="mt-3 text-sm text-crimson">{t('overdueHint')}</p>}
    </Card>
  );
}
