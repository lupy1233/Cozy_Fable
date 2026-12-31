'use client';

import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { Check, FileText, Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { StickyActionBar } from '@/components/configurator/sticky-action-bar';
import { Photo } from '@/components/media/photo';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { BELOW_LG, useMediaQuery } from '@/components/ui/use-media-query';
import { useRequestChange, useRequestExtension } from '@/hooks/use-quotes';
import { ApiError } from '@/lib/api';
import { displayedVersion, latestVersion } from '@/lib/quote-version';
import { cn } from '@/lib/utils';
import { AcceptOfferDialog } from './accept-offer-dialog';
import { contractAmount } from './contract-amount';
import { imagesOf, useImagesLarge } from './offer-images';
import { OfferPdfButton, offerPdfFileName } from './offer-pdf-button';
import { ValidityLine } from './offer-validity';
import { useQuoteDate, useQuoteMoney, useVersionTerms } from './use-quote-terms';

// Oferta, asa cum o citeste clientul: mobila, suma, cand e gata, ce intra in pret, apoi restul. Un singur buton de nuc, in bara
// de jos, la orice latime. Firma isi vede oferta pe fisa ei de lucru (OfferCard, mode="company"); de acolo vin si partile comune.

const PAD = 'px-5 sm:px-6';
// tastatura si derularea lasa loc barei de jos
const ABOVE_BAR = 'scroll-mb-28';
// pasul mare al barei: pe un telefon ingust (si in engleza) numele lui trece pe doua randuri, altfel butonul iese din foaie
const MAIN = 'min-w-0 flex-1 text-balance whitespace-normal px-3 text-lead leading-tight lg:flex-none lg:px-6';

export interface ClientOfferProps {
  quote: QuoteDto;
  includesPaidDesign: boolean;
  headingLevel: 'h2' | 'h3';
  /** cererea de modificare la care firma inca nu a raspuns */
  pendingChange: { requestedText: string } | null;
  /** imaginea mobilei, sus */
  hero?: ReactNode;
  /** „Mesaje”, in bara de jos (doar pe telefon si pe tableta) */
  chatButton?: ReactNode;
  /** duce la conversatia cu firma; nu scrie si nu trimite nimic */
  onAsk?: () => void;
  /** cate alte firme mai asteapta raspunsul clientului; lipsa = nu se stie */
  others?: number;
  /** firma a incheiat negocierea (vine din conversatie): oferta ramane de acceptat sau refuzat, dar nu i se mai pot cere modificari */
  negotiationEnded?: boolean;
  onDecline: () => void;
  /** parti comune cu fisa firmei, din OfferCard */
  model3d?: ReactNode;
  history?: ReactNode;
  declined?: ReactNode;
  invites?: ReactNode;
}

export function ClientOffer({ quote, includesPaidDesign, headingLevel: Heading, pendingChange, hero, chatButton, onAsk, others, negotiationEnded, onDecline, model3d, history, declined, invites }: ClientOfferProps) {
  const t = useTranslations('Quotes');
  const date = useQuoteDate();
  const v = displayedVersion(quote);
  const about = [
    v && v.version > 1 ? t('versionLabel', { n: v.version }) : null,
    v?.isExtra ? t('extraTag') : null,
    v ? t('history.sentOn', { date: date(v.sentAt) }) : null,
    // SUPERSEDED: clientul a acceptat alta oferta; „înlocuită” e cuvantul firmei
    quote.status === 'SENT' ? null : quote.status === 'SUPERSEDED' ? t('choseOther') : t(`status.${quote.status}`),
  ].filter(Boolean);

  return (
    // overflow-clip, nu hidden: bara de jos se lipeste de ecran
    <Card tone="raised" padding="none" className="flex flex-col overflow-clip">
      {hero}
      <div className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-1 pt-5', PAD)}>
        <div className="min-w-0">
          <Heading className="break-words font-serif text-2xl leading-tight">{quote.companyName}</Heading>
          <p className="mt-1 text-ui text-muted-foreground">{about.join(' · ')}</p>
        </div>
        {/* g4: descarcare prin aplicatie, cu mesaj la eroare */}
        <OfferPdfButton quoteId={quote.id} mode="client" fileName={offerPdfFileName(quote.companyName, v?.version)} />
      </div>
      {declined && <div className="mt-4">{declined}</div>}
      {v && <Terms v={v} quote={quote} includesPaidDesign={includesPaidDesign} onAsk={onAsk} />}
      {model3d && <div className={cn('pt-4', PAD)}>{model3d}</div>}
      {v?.description && (
        <Part title={t('builder.description')}>
          <LongText key={v.id}>{v.description}</LongText>
        </Part>
      )}
      {v && v.attachments.length > 0 && <Files v={v} hasHero={!!hero && !v.has3d} />}
      <div className="mt-6 empty:hidden">
        {history}
        {invites}
      </div>
      <Actions quote={quote} pendingChange={pendingChange} chatButton={chatButton} others={others} negotiationEnded={negotiationEnded} onDecline={onDecline} />
    </Card>
  );
}

function Part({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn('pt-6', PAD, className)}>
      <p id={id} className="text-sm font-semibold">{title}</p>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Terms({ v, quote, includesPaidDesign, onAsk }: { v: QuoteVersionDto; quote: QuoteDto; includesPaidDesign: boolean; onAsk?: () => void }) {
  const t = useTranslations('Quotes');
  const tc = useTranslations('Configurator');
  const money = useQuoteMoney();
  const date = useQuoteDate();
  const terms = useVersionTerms();
  // a4: moneda e a variantei; conversia e informativa (D-v6-12)
  const cur = v.currency, other = cur === 'RON' ? 'EUR' : 'RON';
  const approx = (ron: number | null, eur: number | null) => {
    const value = cur === 'RON' ? eur : ron;
    return value == null ? null : `≈ ${money(value, other)}`;
  };
  // aceeasi suma ca in confirmare si in acord: cu TVA cand firma il adauga peste pret
  const sum = contractAmount(v);
  const vat = terms.vat(v);
  const term = terms.term(v), by = v.deliveryDate ? t('deliveryBy', { date: date(v.deliveryDate) }) : null;
  const warranty = terms.warranty(v);
  // g0-11: la proiectarea cu plata, pretul mobilierului e o estimare
  const estimate = includesPaidDesign && v.designFee != null;
  // o singura camera, cu pretul intregului: nu e nimic de defalcat
  const rooms = v.roomPrices.length > 1 || v.roomPrices.some((r) => r.price !== v.price) ? v.roomPrices : [];
  const breakdown = rooms.length > 0 || v.designFee != null || sum.withVat;
  const services = [
    v.includesTransport == null ? null : { yes: v.includesTransport, text: t(v.includesTransport ? 'includedShown.transportYes' : 'includedShown.transportNo') },
    v.includesAssembly == null ? null : { yes: v.includesAssembly, text: t(v.includesAssembly ? 'includedShown.assemblyYes' : 'includedShown.assemblyNo') },
  ].filter((s) => s !== null);
  const missing = services.some((s) => !s.yes);

  return (
    <div className={cn('pt-5', PAD)}>
      {/* doua linii de alama, ca suma finala de pe o oferta scrisa (la fel ca in comparatie) */}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-brass/50 pb-4 pt-3.5 sm:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <dt className="flex items-center gap-2 text-ui text-muted-foreground">
            <span>{t(sum.withVat ? 'totalWithVat' : 'offerTotal')}</span>
            {estimate && <span className="rounded-full bg-walnut-soft px-2 py-px text-xs font-medium text-walnut-deep">{t('estimateTag')}</span>}
          </dt>
          <dd className="mt-0.5">
            <span className="block text-3xl font-semibold tracking-tight tabular-nums xl:text-4xl">{money(sum.value, cur)}</span>
            <span className="mt-0.5 block text-ui tabular-nums text-muted-foreground">≈ {money(sum.alt, other)}</span>
          </dd>
        </div>
        {(term || by) && <Fact label={t('compare.term')} value={term ?? by!} detail={term ? by : null} />}
        {warranty && <Fact label={t('compare.warranty')} value={warranty} />}
      </dl>
      <div className="flex flex-col gap-1 pt-3 text-pretty text-ui text-muted-foreground">
        {!sum.withVat && <p>{vat ?? t('vatUnsaid')}</p>}
        {includesPaidDesign && v.designFee == null && <p>{t('noDesignFee')}</p>}
        {estimate && <p>{t('designEstimateNote')}</p>}
        <p className="empty:hidden"><ValidityLine quote={quote} v={v} /></p>
      </div>

      {(services.length > 0 || breakdown) && (
        <div className={cn('grid gap-x-8 gap-y-6 pt-6', services.length > 0 && breakdown && 'sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')}>
          {services.length > 0 && (
            <Part title={t('whatsIncluded')} className="px-0 pt-0 sm:px-0">
              <ul className="flex flex-col gap-2 text-lead">
                {services.map((s) => {
                  const Mark = s.yes ? Check : Minus;
                  return (
                    <li key={s.text} className="flex items-center gap-2.5">
                      <span aria-hidden className={cn('grid size-6 shrink-0 place-items-center rounded-full', s.yes ? 'bg-sage-soft text-sage' : 'bg-surface-3 text-brass-ink')}>
                        <Mark strokeWidth={2.5} className="size-3.5" />
                      </span>
                      <span>{s.text}</span>
                    </li>
                  );
                })}
              </ul>
              {missing && onAsk && quote.status !== 'ACCEPTED' && (
                <button type="button" onClick={onAsk} className="quiet-link -mb-2 text-sm">{t('askPrice')}</button>
              )}
            </Part>
          )}
          {breakdown && (
            <Part title={t('priceBreakdown')} className="px-0 pt-0 sm:px-0">
              <dl className="flex flex-col divide-y divide-border text-sm">
                {/* defalcarea pe camere (F7, item 22) — pretul per camera */}
                {rooms.map((rp) => <Row key={rp.requestRoomId} label={tc(`rooms.type.${rp.roomType}`)} value={money(rp.price, cur)} />)}
                {v.designFee != null && (
                  <>
                    <Row label={t(includesPaidDesign ? 'furnitureEstimate' : 'workSubtotal')} value={money(v.price, cur)} detail={approx(v.priceRon, v.priceEur)} />
                    <Row label={t('builder.designFee')} value={money(v.designFee, cur)} detail={approx(v.designFeeRon, v.designFeeEur)} />
                    {v.designIncludes && (
                      <div className="flex flex-col gap-0.5 py-2">
                        <dt className="text-muted-foreground">{t('builder.design.includes')}</dt>
                        <dd className="whitespace-pre-wrap break-words">{v.designIncludes}</dd>
                      </div>
                    )}
                  </>
                )}
                {/* E-client-1: totalul ofertei = lucrare + proiectare (docs/03); suma de sus e aceeasi, cu TVA */}
                {sum.withVat && <Row label={t('offerTotal')} value={money(v.total, cur)} detail={approx(v.totalRon, v.totalEur)} />}
                {sum.withVat && vat && (
                  <div className="py-2">
                    <dt className="sr-only">{t('builder.vat.label')}</dt>
                    <dd className="text-pretty tabular-nums text-muted-foreground">{vat}</dd>
                  </div>
                )}
              </dl>
            </Part>
          )}
        </div>
      )}
    </div>
  );
}

function Fact({ label, value, detail }: { label: string; value: string; detail?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-ui text-muted-foreground">{label}</dt>
      {/* o oferta veche are aici textul liber al firmei, uneori lung */}
      <dd className={cn('mt-0.5 break-words', value.length > 24 ? 'text-lead' : 'text-lg font-semibold leading-6 sm:pt-1.5')}>
        {value}
        {detail && <span className="block text-ui font-normal text-muted-foreground">{detail}</span>}
      </dd>
    </div>
  );
}

function Row({ label, value, detail }: { label: string; value: string; detail?: string | null }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="min-w-0 break-words text-muted-foreground">{label}</dt>
      <dd className="shrink-0 text-right tabular-nums">
        {value}
        {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
      </dd>
    </div>
  );
}

/** cel mult sase randuri; restul la cerere */
function LongText({ children }: { children: string }) {
  const t = useTranslations('Quotes');
  const box = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || all) return;
    const look = () => setLong(el.scrollHeight > el.clientHeight + 2);
    look();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [all]);
  return (
    <>
      <p ref={box} className={cn('max-w-[62ch] whitespace-pre-wrap break-words text-lead leading-6', !all && 'line-clamp-6')}>{children}</p>
      {long && !all && (
        <button type="button" onClick={() => setAll(true)} className="quiet-link text-sm">{t('readAll')}</button>
      )}
    </>
  );
}

/** pozele se deschid mari in pagina; restul (PDF, planse) in fila noua */
function Files({ v, hasHero }: { v: QuoteVersionDto; hasHero: boolean }) {
  const t = useTranslations('Quotes');
  const { open, viewer } = useImagesLarge(v);
  const images = imagesOf(v);
  const others = v.attachments.filter((a) => !images.some((i) => i.id === a.id));
  // singura poza e deja sus, mare
  const thumbs = hasHero && images.length === 1 ? [] : images;
  if (thumbs.length === 0 && others.length === 0) return null;
  return (
    <Part title={t('files')}>
      {thumbs.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {thumbs.map((a, i) => (
            <li key={a.id}>
              <button type="button" onClick={() => open(i)} className="photo-frame relative block aspect-[4/3] w-full overflow-hidden rounded-lg bg-surface-2 outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2">
                <Photo src={a.downloadUrl} alt={a.filename} loading="lazy" className="h-full w-full object-cover" fallback={<span className="absolute inset-0 grid place-items-center break-all p-2 text-xs text-muted-foreground">{a.filename}</span>} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <ul className={cn('flex flex-col divide-y divide-border', thumbs.length > 0 && 'mt-2')}>
          {others.map((a) => {
            const inside = (
              <>
                <FileText aria-hidden className="size-[18px] shrink-0 text-walnut" />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">{a.filename}</span>
              </>
            );
            const row = 'flex min-h-12 items-center gap-3 py-2 text-sm';
            return (
              <li key={a.id}>
                {a.downloadUrl ? (
                  <a href={a.downloadUrl} target="_blank" rel="noreferrer" className={cn(row, 'rounded-md underline-offset-2 hover:text-walnut-deep hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut')}>{inside}</a>
                ) : (
                  <span className={cn(row, 'text-muted-foreground')}>{inside}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {viewer}
    </Part>
  );
}

function Actions({ quote, pendingChange, chatButton, others, negotiationEnded, onDecline }: Pick<ClientOfferProps, 'quote' | 'pendingChange' | 'chatButton' | 'others' | 'negotiationEnded' | 'onDecline'>) {
  const t = useTranslations('Quotes');
  const change = useRequestChange();
  const extension = useRequestExtension();
  const narrow = useMediaQuery(BELOW_LG);
  const current = latestVersion(quote);
  const [text, setText] = useState('');
  // formularul "Cere modificare" se deschide din buton, sub actiuni
  const [changeOpen, setChangeOpen] = useState(false);
  const changeFormId = useId();
  const changeFieldRef = useRef<HTMLTextAreaElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  // audit 2026-08-23 (P0 UX): acceptul e ireversibil si deconteaza creditele celorlalte
  // firme — niciodata dintr-un singur click; dialog de confirmare cu consecintele pe fata.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const sent = quote.status === 'SENT';
  const acceptable = sent && !!current && !current.isExpired;
  const expired = quote.status === 'EXPIRED' || (sent && !acceptable);
  const canExtend = quote.status === 'EXPIRED' && !current?.extensionRequestedAt;
  const canRequestChange = acceptable && !negotiationEnded && !pendingChange && !quote.versionLimitReached;
  // si fara retea (fetch arunca o eroare obisnuita, nu ApiError) clientul afla ca nu s-a trimis
  const err = (m: { error: unknown }) =>
    !m.error ? null : m.error instanceof ApiError && t.has(`apiErrors.${m.error.code}`) ? t(`apiErrors.${m.error.code}`) : t('apiErrors.INTERNAL_ERROR');

  useEffect(() => {
    if (changeOpen) changeFieldRef.current?.focus();
  }, [changeOpen]);

  // butonul prelungirii e in bara lipita de ecran, raspunsul mult mai sus sau mai jos: vine in ecran, cu tot cu focusul
  const answered = extension.isError || (extension.isSuccess && !!current?.extensionRequestedAt);
  useEffect(() => {
    if (!answered) return;
    answerRef.current?.scrollIntoView?.({ block: 'center' });
    answerRef.current?.focus({ preventScroll: true });
  }, [answered]);

  const hint = acceptable && <p className="max-w-[56ch] text-pretty text-ui text-muted-foreground">{t(others === 0 ? 'acceptHintOnly' : 'acceptHint')}</p>;
  // un singur pas mare pe ecran, in bara de jos
  const main = acceptable ? (
    <Button type="button" variant="walnut" size="xl" onClick={() => setConfirmOpen(true)} className={MAIN}>
      {t('accept')}
    </Button>
  ) : canExtend ? (
    // E-admin-platform-3: oferta expirata nu mai poate fi acceptata — clientul poate cere firmei prelungirea
    // (o singura data per versiune; firma decide)
    <Button type="button" variant="walnut" size="xl" onClick={() => extension.mutate(quote.id)} disabled={extension.isPending} className={MAIN}>
      {t('requestExtension')}
    </Button>
  ) : null;

  const words = (
    <>
      {expired && (
        <div ref={answerRef} tabIndex={-1} className="flex flex-col gap-3 focus:outline-none">
          <p className="text-sm">
            {t('expiredClientHint')}
            {/* doar impreuna cu butonul care o cere */}
            {canExtend && <span> {t('expiredCanExtend')}</span>}
          </p>
          {current?.extensionRequestedAt && <p className="text-sm font-medium text-info">{t('extensionRequested')}</p>}
          {err(extension) && <p role="alert" className="text-sm text-crimson">{err(extension)}</p>}
        </div>
      )}
      {/* retrasa / inlocuita: nimic de facut pe ea (refuzata: anuntul cu data si motivul e deja sus) */}
      {(quote.status === 'WITHDRAWN' || quote.status === 'SUPERSEDED') && <p className="text-sm text-muted-foreground">{t('inactiveNote')}</p>}
      {pendingChange && (sent || quote.status === 'EXPIRED') && (
        <Alert tone="info">
          <p>{t('changeRequested')}: “{pendingChange.requestedText}”</p>
          {sent && <p className="mt-1">{t('awaitingFirm')}</p>}
        </Alert>
      )}
      {acceptable && quote.versionLimitReached && !pendingChange && <p className="text-pretty text-sm text-muted-foreground">{t('limitNoticeClient')}</p>}
      {acceptable && (
        <div className="flex flex-col gap-3">
          {canRequestChange && <p className="max-w-[56ch] text-pretty text-sm text-muted-foreground">{t('changeIntro')}</p>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {canRequestChange && (
              <Button type="button" variant="outline" size="lg" aria-expanded={changeOpen} aria-controls={changeOpen ? changeFormId : undefined} onClick={() => setChangeOpen((o) => !o)} className={ABOVE_BAR}>
                {t('requestChange')}
              </Button>
            )}
            {/* a4: refuzul ofertei — dialog cu consecintele si motivul optional */}
            <button type="button" onClick={onDecline} className={cn('inline-flex min-h-11 items-center rounded-md text-sm font-medium text-crimson hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-crimson/40', ABOVE_BAR)}>
              {t('decline.open')}
            </button>
          </div>
          {canRequestChange && changeOpen && (
            <div id={changeFormId} className="flex flex-col gap-2.5 rounded-lg bg-surface-2 p-3.5 shadow-well">
              <label htmlFor={`${changeFormId}-text`} className="text-sm font-medium">{t('changePlaceholder')}</label>
              <Textarea ref={changeFieldRef} id={`${changeFormId}-text`} value={text} onChange={(e) => setText(e.target.value)} rows={3} className={cn('min-h-[72px] bg-surface', ABOVE_BAR)} />
              {/* deasupra butonului apasat: sub el ar intra, pe telefon, sub bara lipita de ecran */}
              {err(change) && <p role="alert" className="text-sm text-crimson">{err(change)}</p>}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className={ABOVE_BAR}
                  onClick={() =>
                    change.mutate(
                      { quoteVersionId: current!.id, requestedText: text.trim() },
                      {
                        onSuccess: () => {
                          setText('');
                          setChangeOpen(false);
                        },
                      },
                    )
                  }
                  disabled={text.trim().length < 3 || change.isPending}
                >
                  {t('sendChangeRequest')}
                </Button>
                <Button type="button" variant="ghost" size="lg" onClick={() => setChangeOpen(false)}>{t('changeCancel')}</Button>
              </div>
            </div>
          )}
        </div>
      )}
      {narrow && hint}
    </>
  );

  return (
    <>
      <div className={cn('flex flex-col gap-3 pb-5 pt-6 empty:pt-0', PAD)}>{words}</div>
      {(main || chatButton) && (
        <StickyActionBar bleed={false} className={cn('flex-nowrap gap-2.5 lg:sticky lg:bottom-0 lg:z-20 lg:gap-6 lg:bg-surface/95 lg:py-4 lg:backdrop-blur', PAD, !main && '[&>button]:flex-1 lg:hidden')}>
          {chatButton}
          {!narrow && (hint || <span />)}
          {main}
        </StickyActionBar>
      )}
      {/* E-client-1: dialogul reciteste oferta si trimite versiunea confirmata. Montat si cand oferta nu mai e SENT (ca refuzul,
          in OfferCard): deschis, spune ca a expirat, nu dispare fara un cuvant. O oferta retrasa iese din lista clientului, cu tot
          cu fereastra */}
      <AcceptOfferDialog quote={quote} open={confirmOpen} onOpenChange={setConfirmOpen} others={others} />
    </>
  );
}
