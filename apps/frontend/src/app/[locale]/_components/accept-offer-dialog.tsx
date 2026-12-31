'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { ApiError } from '@/lib/api';
import { useAcceptQuote, useClientQuote, useRefreshQuotes } from '@/hooks/use-quotes';
import { latestVersion } from '@/lib/quote-version';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { contractAmount } from './contract-amount';
import { clearOrderArrival, markOrderArrival } from './order-arrival';
import { useQuoteDate, useQuoteMoney, useVersionTerms } from './use-quote-terms';

// E-client-1 — confirmarea acceptarii (audit 2026-08-23 P0 UX + C4-15): acceptul e ireversibil
// si deconteaza creditele celorlalte firme, deci clientul vede exact ce accepta — versiunea,
// totalul, proiectarea, livrarea si valabilitatea — citite PROASPAT la deschidere.
// Serverul reverifica versiunea sub lock (409 QUOTE_VERSION_CHANGED).
// Titlul si butoanele raman pe loc, doar mijlocul se deruleaza: se poate accepta sau renunta la orice lungime a ofertei.

/** Suma care conteaza: cu TVA cand firma il adauga peste pret, altfel totalul ofertei. Randurile spun din ce e facuta. */
export function AcceptSummary({ version: v }: { quote: QuoteDto; version: QuoteVersionDto }) {
  const t = useTranslations('Quotes');
  const money = useQuoteMoney();
  const date = useQuoteDate();
  const terms = useVersionTerms();
  // a4: moneda e a variantei confirmate
  const cur = v.currency;
  const other = cur === 'RON' ? 'EUR' : 'RON';
  const alt = (ron: number | null, eur: number | null) => {
    const value = cur === 'RON' ? eur : ron;
    return value == null ? null : `≈ ${money(value, other)}`;
  };
  const hero = contractAmount(v);

  const rows: { key: string; label: string; value: ReactNode; alt?: string | null }[] = [];
  if (v.designFee != null) {
    rows.push(
      // g0-11: proiectarea exista doar la cererile cu proiectare cu plata, unde mobilierul e o estimare
      { key: 'price', label: t('furnitureEstimate'), value: money(v.price, cur), alt: alt(v.priceRon, v.priceEur) },
      { key: 'designFee', label: t('builder.designFee'), value: money(v.designFee, cur), alt: alt(v.designFeeRon, v.designFeeEur) },
    );
  }
  if (hero.withVat) {
    rows.push({ key: 'total', label: t('acceptConfirmTotal'), value: money(v.total, cur), alt: alt(v.totalRon, v.totalEur) });
  }
  // a3: aceleasi rubrici ca pe card (TVA, ce e inclus, garantie); variantele vechi nu le au
  const vat = terms.vat(v);
  if (vat) rows.push({ key: 'vat', label: t('builder.vat.label'), value: vat });
  const included = terms.included(v);
  if (included) rows.push({ key: 'included', label: t('builder.included.label'), value: included });
  rows.push({
    key: 'delivery',
    label: t('acceptConfirmDelivery'),
    value: terms.delivery(v) || <span className="text-muted-foreground">{t('acceptConfirmDeliveryUnset')}</span>,
  });
  const warranty = terms.warranty(v);
  if (warranty) rows.push({ key: 'warranty', label: t('builder.warranty'), value: warranty });

  return (
    <div className="rounded-lg bg-surface-2 px-4 pb-4 pt-3.5 text-sm shadow-well sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-ui text-muted-foreground">{t(hero.withVat ? 'totalWithVat' : 'acceptConfirmTotal')}</p>
        <p className="shrink-0 text-ui text-muted-foreground">{t('versionLabel', { n: v.version })}</p>
      </div>
      <p className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{money(hero.value, cur)}</p>
      <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">≈ {money(hero.alt, other)}</p>
      <dl className="mt-3 border-t border-border">
        {rows.map((r) => (
          <div key={r.key} className="flex items-baseline justify-between gap-5 border-b border-border py-2.5">
            <dt className="max-w-[45%] shrink-0 text-muted-foreground">{r.label}</dt>
            <dd className="min-w-0 break-words text-right tabular-nums">
              {r.value}
              {r.alt && <span className="block text-xs text-muted-foreground">{r.alt}</span>}
            </dd>
          </div>
        ))}
        {v.designFee != null && v.designIncludes && (
          <div className="border-b border-border py-2.5">
            <dt className="text-muted-foreground">{t('builder.design.includes')}</dt>
            <dd className="mt-1">
              <LongText text={v.designIncludes} />
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-3 text-ui text-muted-foreground">{t('validUntil', { date: date(v.validUntil) })}</p>
      {v.designFee != null && <p className="mt-1 text-pretty text-ui text-muted-foreground">{t('designEstimateNote')}</p>}
    </div>
  );
}

/** textul liber al firmei poate avea o mie de semne: trei randuri, restul la cerere */
function LongText({ text }: { text: string }) {
  const t = useTranslations('Quotes');
  const [open, setOpen] = useState(false);
  const long = text.length > 160 || text.split('\n').length > 3;
  return (
    <>
      <p className={cn('whitespace-pre-wrap break-words', long && !open && 'line-clamp-3')}>{text}</p>
      {long && !open && (
        <button type="button" onClick={() => setOpen(true)} className="quiet-link -mb-2 text-sm">
          {t('readAll')}
        </button>
      )}
    </>
  );
}

function WhatHappensNext({ others }: { others?: number }) {
  const t = useTranslations('Quotes');
  const steps = [
    t('acceptNext1'),
    t('acceptNext2'),
    ...(others === 0 ? [] : [t(others ? 'acceptNext3' : 'acceptNext3Maybe')]),
  ];
  return (
    <section className="mt-6">
      <h3 className="heading-card">{t('acceptNextTitle')}</h3>
      <ol className="mt-3 flex flex-col gap-3 text-sm">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-3">
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-walnut-soft text-ui font-semibold tabular-nums text-walnut-deep">
              {i + 1}
            </span>
            <span className="min-w-0 pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// dupa acceptare, cat asteptam datele proaspete cu fereastra pe loc; peste atat, omul nu ramane in fata unui buton blocat
const SWITCH_LIMIT_MS = 4_000;
// versiune noua cu fereastra deschisa: atat asteapta „Da, accept oferta”, ca o atingere pornita spre suma veche sa nu o
// accepte pe cea noua
const READ_NEW_MS = 1_500;

export function AcceptOfferDialog({
  quote,
  open,
  onOpenChange,
  others,
}: {
  quote: QuoteDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** cate alte firme mai lucreaza la cerere; 0 = niciuna, lipsa = nu se stie (textul ramane adevarat in orice caz) */
  others?: number;
}) {
  const t = useTranslations('Quotes');
  const accept = useAcceptQuote();
  const refreshQuotes = useRefreshQuotes();
  // oferta reala la deschidere (nu cea din cache-ul listei)
  const fresh = useClientQuote(quote.id, open);
  // versiunea pe care clientul a vazut-o pe card cand a deschis dialogul
  const [openedWithVersionId, setOpenedWithVersionId] = useState<string | null>(null);
  // versiunea ale carei conditii a avut timp sa le vada: la deschidere cea de pe card, apoi cea aratata destul in fereastra
  const [readVersionId, setReadVersionId] = useState<string | null>(null);
  // acceptata: fereastra dispare odata cu pagina ofertelor, cand cererea devine comanda. O singura trecere, fara sa se mai
  // vada o clipa butonul „Acceptă oferta”
  const [accepted, setAccepted] = useState(false);
  const noticeRef = useRef<HTMLDivElement>(null);
  const { reset } = accept;

  useEffect(() => {
    if (!open) return;
    const seen = latestVersion(quote)?.id ?? null;
    setOpenedWithVersionId(seen);
    setReadVersionId(seen);
    setAccepted(false);
    reset();
    // doar la deschidere: versiunea vazuta nu se actualizeaza cand lista se reimprospateaza
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!accepted) return;
    const timer = setTimeout(() => onOpenChange(false), SWITCH_LIMIT_MS);
    return () => clearTimeout(timer);
    // onOpenChange se schimba la fiecare randare a cardului; ceasul porneste o singura data
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted]);

  const shown = fresh.data ? latestVersion(fresh.data) ?? null : null;
  const errorText = (e: unknown) =>
    e instanceof ApiError
      ? t.has(`apiErrors.${e.code}`)
        ? t(`apiErrors.${e.code}`)
        : t('apiErrors.INTERNAL_ERROR')
      : e
        ? t('apiErrors.INTERNAL_ERROR')
        : null;

  const busy = accept.isPending || accepted;
  let blocked: string | null = null;
  // cat se trimite si dupa acceptare hotaraste raspunsul serverului: oferta care nu mai e SENT e chiar el, iar o recitire
  // picata nu inseamna ca nu s-a acceptat
  if (!busy) {
    if (fresh.isError) blocked = errorText(fresh.error);
    else if (fresh.data?.status === 'EXPIRED') blocked = t('apiErrors.QUOTE_EXPIRED');
    else if (fresh.data && fresh.data.status !== 'SENT') blocked = t('apiErrors.QUOTE_ACCEPT_NOT_ALLOWED');
    else if (shown?.isExpired) blocked = t('apiErrors.QUOTE_EXPIRED');
  }

  const acceptCode = accept.error instanceof ApiError ? accept.error.code : null;
  const versionChanged =
    acceptCode === 'QUOTE_VERSION_CHANGED' ||
    (!!shown && !!openedWithVersionId && shown.id !== openedWithVersionId);
  const acceptError = accept.error && acceptCode !== 'QUOTE_VERSION_CHANGED' ? errorText(accept.error) : null;
  const problem = blocked ?? acceptError;
  const shownId = shown?.id ?? null;
  const unread = shownId !== null && shownId !== readVersionId;
  const canConfirm = !!shown && !blocked && !busy && !unread && !fresh.isFetching;

  // clientul poate fi la capatul textului: anuntul si suma noua vin in ecran, iar butonul asteapta sa le vada
  useLayoutEffect(() => {
    if (!open || busy || !unread) return;
    noticeRef.current?.scrollIntoView?.({ block: 'start' });
    const timer = setTimeout(() => setReadVersionId(shownId), READ_NEW_MS);
    return () => clearTimeout(timer);
  }, [open, busy, unread, shownId]);

  // fereastra a aflat ceva ce cardul de dedesubt nu stie inca: fara recitire, el ar oferi mai departe acceptarea sau suma veche
  const close = () => {
    if (busy) return;
    onOpenChange(false);
    if (problem || versionChanged) refreshQuotes();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <SheetContent>
        <SheetHeader title={t('acceptConfirmTitle', { company: quote.companyName })} description={t('acceptConfirmBody')} />
        <SheetBody>
          {versionChanged && (
            <div ref={noticeRef}>
              <Alert tone="amber" role="status" className="mb-3">
                {t('acceptVersionChanged')}
              </Alert>
            </div>
          )}

          {!fresh.data && !fresh.isError ? (
            <div className="rounded-lg bg-surface-2 px-4 py-4 shadow-well sm:px-5">
              <p className="text-sm text-muted-foreground">{t('acceptConfirmLoading')}</p>
              <Skeleton className="mt-3 h-8 w-48 bg-surface-3" />
              <Skeleton className="mt-4 h-[176px] w-full bg-surface-3" />
            </div>
          ) : (
            shown && fresh.data && <AcceptSummary quote={fresh.data} version={shown} />
          )}

          <WhatHappensNext others={others} />

          {/* a3: indemnul despre TVA ramane doar pe ofertele vechi, fara rubrica de TVA; cat se verifica, dupa cea de pe card */}
          <p className="mt-5 text-pretty text-sm text-muted-foreground">
            {(shown ?? latestVersion(quote))?.vatMode ? t('acceptConfirmPaymentHint') : t('acceptConfirmVatHint')}
          </p>
        </SheetBody>

        {/* lipit de butoane, in afara partii care se deruleaza: motivul se vede oriunde a ajuns clientul cu cititul */}
        {problem && (
          <p role="alert" className="px-5 pb-3 pt-2 text-sm text-crimson sm:px-6">
            {problem}
          </p>
        )}
        <SheetFooter>
          <Button
            type="button"
            variant="walnut"
            size="xl"
            className="w-full sm:w-auto"
            onClick={() => {
              if (!shown) return;
              // semnul se pune inainte: comanda poate aparea (prin realtime) mai repede decat raspunsul
              markOrderArrival(quote.requestId, quote.companyName);
              accept.mutate(
                { quoteId: quote.id, quoteVersionId: shown.id },
                {
                  onSuccess: () => setAccepted(true),
                  onError: (e) => {
                    clearOrderArrival();
                    // ce a citit nu mai e oferta de acum
                    if (e instanceof ApiError && e.code === 'QUOTE_VERSION_CHANGED') setReadVersionId(null);
                  },
                },
              );
            }}
            disabled={!canConfirm}
          >
            {busy ? t('acceptConfirmPending') : t('acceptConfirmCta')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xl"
            className="w-full sm:w-auto"
            onClick={close}
            disabled={busy}
          >
            {t('acceptConfirmCancel')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
