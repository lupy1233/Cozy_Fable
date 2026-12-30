'use client';

import type { ChatThreadDto, QuoteDto } from '@marketplace/shared';
import { ArrowDown, Check, MessageSquare, Minus } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Fragment, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { BELOW_SM, useMediaQuery } from '@/components/ui/use-media-query';
import { useNow } from '@/hooks/use-now';
import { formatInCurrency, formatLei, formatRate, toLei } from '@/lib/money';
import {
  canConvertToLei,
  isLiveForBadges,
  pickFastest,
  pickLowest,
  rawTotalLei,
  totalWithVatLei,
} from '@/lib/offer-compare';
import { displayedVersion } from '@/lib/quote-version';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { cn } from '@/lib/utils';
import { COMPARE_ROW_KEYS, type CompareRowKey } from './offer-compare-rows';
import { missingServices, sameRows, type SameRowKey } from './offer-compare-same';
import { stageFor } from './offer-stage';

// Pagina "Oferte si conversatii" (Laws of UX, PO 2026-11-08 + canvas 2026-11 + 2026-12-28):
// - OffersComparison: ofertele una langa alta, cu imaginea mobilei fiecareia, pe aceleasi rubrici (Jakob, Miller);
//   apare de la prima oferta. Trei coloane si pe telefon: imaginea, numele, apoi suma finala, toate pe primul ecran.
// - UnreadBanner: firmele cu mesaje noi (pe pagina de oferte locul lui l-au luat pastila din
//   capul de coloana si contorul din taburi)
// Doar campuri structurate care exista in oferta; nimic inventat. Firmele raman in ordinea preluarii si nicio coloana nu e
// colorata ca recomandare: ce spunem noi sunt cele doua etichete, „cel mai mic” si „cel mai rapid”.

const DAY_MS = 86_400_000;
// sub acest prag valabilitatea e semnalata cu chihlimbar + zilele ramase
const EXPIRING_SOON_DAYS = 3;

export function UnreadBanner({ threads }: { threads: ChatThreadDto[] }) {
  const t = useTranslations('Quotes');
  const unread = threads.filter((th) => th.unreadCount > 0);
  if (unread.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-crimson/25 bg-crimson-soft px-4 py-3">
      {unread.map((th) => (
        <a
          key={th.id}
          href={`#firm-${th.claimSlotId}`}
          className="flex items-center gap-2 text-sm font-medium text-crimson hover:underline"
        >
          <MessageSquare className="h-4 w-4 shrink-0" />
          {t('unreadFrom', { company: th.companyName, n: th.unreadCount })}
        </a>
      ))}
    </div>
  );
}

// data calendaristica (YYYY-MM-DD) la pranz UTC, ca sa ramana aceeasi zi in ora Romaniei;
// ISO complet ramane ca atare
const toDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);

const PILL = 'inline-flex items-center rounded-full px-2 py-px text-xs font-medium';
// de la cate firme se deruleaza in lateral pe telefon, si cat de lata e atunci o coloana (se vad 3,2 coloane: mai urmeaza ceva)
const FIT_ON_PHONE = 3;
const PHONE_COLUMN = 115;
// randurile de bani stau impreuna, sub imagini; actiunile vin imediat dupa suma finala
const MONEY: readonly CompareRowKey[] = ['price', 'vat', 'totalLeiVat'];
const TERMS = COMPARE_ROW_KEYS.filter((key) => !MONEY.includes(key));

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export interface OffersComparisonProps {
  threads: ChatThreadDto[];
  quoteByClaim: Map<string, QuoteDto>;
  // firma deschisa mai jos pe pagina — coloana ei e evidentiata
  selectedClaimSlotId?: string | null;
  // cu onSelect actiunile sunt butoane (pagina arata o firma pe rand) si se apasa si imaginea;
  // fara el raman ancore spre #firm-<claimSlotId>
  onSelect?: (claimSlotId: string) => void;
  /** imaginea fiecarei oferte (OfferThumb), dupa claimSlotId; lipsa = doar numele firmelor */
  stills?: ReadonlyMap<string, ReactNode>;
  /** cererea are proiectare cu plata: pretul mobilierului e o estimare */
  includesPaidDesign?: boolean;
  /** `h3` cand tabelul sta intr-o sectiune care are deja titlu (comanda, „toate ofertele primite”) */
  headingLevel?: 'h2' | 'h3';
}

export function OffersComparison({
  threads,
  quoteByClaim,
  selectedClaimSlotId,
  onSelect,
  stills,
  includesPaidDesign = false,
  headingLevel: Title = 'h2',
}: OffersComparisonProps) {
  const t = useTranslations('Quotes.compare');
  const tq = useTranslations('Quotes');
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow(60_000);
  const uid = useId();
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  // j1 (etapa 8): sub 640 px tabelul devine o lista de rubrici cu cate o coloana pe firma — un singur fel
  // randat odata, ca textele si butoanele sa nu apara de doua ori
  const asCards = useMediaQuery(BELOW_SM);

  const cols = threads.map((th) => {
    const quote = quoteByClaim.get(th.claimSlotId);
    const v = quote ? displayedVersion(quote) : undefined;
    // a4: moneda e a variantei (variantele vechi o primesc din oferta, prin backfill)
    const currency = v?.currency ?? quote?.currency ?? 'RON';
    const rate = quote?.eurRonRate ?? 0;
    // m7: fara curs pozitiv, sumele in euro nu se aduc in lei ("—", fara "≈ lei")
    const convertible = canConvertToLei(currency, rate);
    const withVatLei = v ? totalWithVatLei(v, rate) : null;
    const closed = !!quote && !!v && !isLiveForBadges(quote, v);
    return { th, quote, v, currency, rate, convertible, withVatLei, closed };
  });
  type Col = (typeof cols)[number];
  // tabelul apare de la prima oferta primita; fara nicio oferta nu are ce arata
  if (!cols.some((c) => c.quote && c.v)) return null;

  // a3: insignele se calculeaza doar intre ofertele care mai pot fi alese (trimise si in
  // valabilitate / acceptate, m6); cele retrase, expirate, inlocuite sau refuzate raman in
  // tabel cu starea lor, fara insigna
  const live = cols.filter((c) => c.v && c.quote && isLiveForBadges(c.quote, c.v));
  const lowestClaim = pickLowest(
    live.map((c) => ({ id: c.th.claimSlotId, withVatLei: c.withVatLei, rawLei: rawTotalLei(c.v!, c.rate) })),
  );
  const fastestClaim = pickFastest(
    live.map((c) => ({ id: c.th.claimSlotId, workingDays: c.v!.deliveryWorkingDays })),
  );

  // cursul folosit (BNR, cu data lui — PO 2026-12-10; fara data doar cand a fost scris de mana in Admin;
  // acelasi pentru toate ofertele) — afisat cand avem euro
  // m7: nota cu cursul doar cand cursul e pozitiv
  const eurCol = cols.find((c) => c.v && c.currency === 'EUR' && c.convertible);
  const showDesign = cols.some((c) => c.v && (c.v.designFee != null || c.v.designIncludes));

  const shortDate = (iso: string, withYear = false) =>
    format.dateTime(toDate(iso), {
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' as const } : {}),
      timeZone: APP_TIME_ZONE,
    });

  const dash = <span className="text-muted-foreground">—</span>;
  const sub = 'block text-xs leading-4 text-muted-foreground';
  const quiet = 'block text-ui leading-5 tabular-nums text-muted-foreground';
  const badge = (label: string) => <span className={cn(PILL, 'whitespace-nowrap bg-sage-soft text-sage-ink')}>{label}</span>;
  const yesNo = (b: boolean | null | undefined) => {
    if (b == null) return dash;
    const Mark = b ? Check : Minus;
    return (
      <span className="flex items-start gap-1.5">
        <Mark aria-hidden strokeWidth={2.25} className={cn('mt-[3px] size-3.5 shrink-0', b ? 'text-sage' : 'text-brass')} />
        <span className="min-w-0">{b ? t('included') : t('notIncluded')}</span>
      </span>
    );
  };
  const termOf = (v: NonNullable<Col['v']>) =>
    v.deliveryTermValue != null && v.deliveryTermUnit
      ? v.deliveryTermUnit === 'WEEKS'
        ? t('weeks', { n: v.deliveryTermValue })
        : t('workingDays', { n: v.deliveryTermValue })
      : null;

  // continutul fiecarei rubrici; null = rubrica nu se arata (proiectarea, fara proiectare cu plata)
  const rows: Record<CompareRowKey, ((c: Col) => ReactNode) | null> = {
    price: ({ th, v, quote, currency, rate, convertible }) =>
      v && quote ? (
        <span className="flex flex-col items-start gap-0.5">
          <span className={quiet}>{formatInCurrency(v.price, currency, locale)}</span>
          {currency === 'EUR' && convertible && (
            <span className={cn(sub, 'tabular-nums')}>
              {t('approx', { amount: formatLei(toLei(v.price, 'EUR', rate), locale) })}
            </span>
          )}
          {/* g0-11: la proiectarea cu plata, pretul mobilierului se stabileste dupa proiect */}
          {includesPaidDesign && v.designFee != null && <span className={sub}>{tq('estimateTag')}</span>}
        </span>
      ) : (
        <span className="text-ui text-muted-foreground">{t(stageFor(th, quote) === 'CLOSED' ? 'noOffer' : 'pending')}</span>
      ),
    vat: ({ v }) => {
      if (!v?.vatMode) return dash;
      if (v.vatMode === 'VAT_INCLUDED') return <span className={quiet}>{t('vatIncluded')}</span>;
      if (v.vatMode === 'NOT_VAT_PAYER') return <span className={quiet}>{t('vatNotPayer')}</span>;
      return (
        <span className="flex flex-col items-start gap-0.5">
          <span className={quiet}>{t('vatExcluded')}</span>
          {v.vatRatePercent != null && (
            <span className={sub}>{t('vatAdded', { rate: format.number(v.vatRatePercent) })}</span>
          )}
        </span>
      );
    },
    totalLeiVat: ({ th, v, withVatLei }) => {
      if (!v) return dash;
      if (withVatLei == null) {
        // m7: oferta in euro fara curs pozitiv — doar "—", nu "0 lei"
        if (v.totalWithVat != null) return dash;
        // oferta trimisa inainte de rubrica de TVA: nu calculam nimic
        return (
          <span className="flex flex-col items-start gap-0.5">
            {dash}
            <span className={sub}>{t('vatUnknown')}</span>
          </span>
        );
      }
      return (
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-lg font-semibold leading-6 tabular-nums max-[359px]:text-lead sm:text-xl lg:text-2xl lg:leading-7">
            {formatLei(withVatLei, locale)}
          </span>
          {lowestClaim === th.claimSlotId && badge(t('lowest'))}
        </span>
      );
    },
    design: showDesign
      ? ({ v, currency, rate, convertible }) =>
          v?.designFee != null ? (
            <span className="flex flex-col items-start gap-0.5">
              <span className="tabular-nums">{formatInCurrency(v.designFee, currency, locale)}</span>
              {currency === 'EUR' && convertible && (
                <span className={cn(sub, 'tabular-nums')}>
                  {t('approx', { amount: formatLei(toLei(v.designFee, 'EUR', rate), locale) })}
                </span>
              )}
              {/* textul intreg e in oferta deschisa mai jos */}
              {v.designIncludes && <span className="line-clamp-3 text-ui text-muted-foreground">{v.designIncludes}</span>}
            </span>
          ) : (
            dash
          )
      : null,
    term: ({ th, v }) => {
      if (!v) return dash;
      const date = v.deliveryDate ? tq('deliveryBy', { date: shortDate(v.deliveryDate, true) }) : null;
      // oferta veche: textul firmei, fara calcul
      const main = termOf(v) ?? v.deliveryTerm ?? null;
      const detail =
        v.deliveryTermUnit === 'WEEKS' && v.deliveryTermValue != null && v.deliveryWorkingDays != null
          ? t('termEquals', { days: t('workingDays', { n: v.deliveryWorkingDays }) })
          : null;
      if (!main && !date) return dash;
      return (
        <span className="flex flex-col items-start gap-0.5">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{main ?? date}</span>
            {fastestClaim === th.claimSlotId && badge(t('fastest'))}
          </span>
          {detail && <span className={sub}>{detail}</span>}
          {main && date && <span className={sub}>{date}</span>}
        </span>
      );
    },
    warranty: ({ v }) => {
      if (v?.warrantyMonths != null) return t('months', { n: v.warrantyMonths });
      return v?.warranty || dash;
    },
    transport: ({ v }) => (v ? yesNo(v.includesTransport) : dash),
    assembly: ({ v }) => (v ? yesNo(v.includesAssembly) : dash),
    status: ({ quote, v }) => {
      if (!quote || !v) return dash;
      if (quote.status === 'SENT' && !v.isExpired) {
        const daysLeft = Math.max(0, Math.floor((Date.parse(v.validUntil) - now) / DAY_MS));
        const soon = daysLeft <= EXPIRING_SOON_DAYS;
        return (
          <span className={soon ? 'font-medium text-brass-ink' : undefined}>
            {t('validUntil', { date: shortDate(v.validUntil) })}
            {soon && ` · ${t('daysLeft', { n: daysLeft })}`}
          </span>
        );
      }
      // termenul a trecut, dar starea se schimba abia la verificarea urmatoare: aici e deja expirata, ca in capul coloanei
      if (quote.status === 'SENT') return tq('status.EXPIRED');
      // retrasa / expirata / refuzata (DECLINED, a4): doar starea, fara insigne. SUPERSEDED = clientul a acceptat alta firma
      return quote.status === 'SUPERSEDED' ? tq('choseOther') : tq(`status.${quote.status}`);
    },
  };

  // „Doar diferențele”: ce spun la fel toate ofertele de ales se strange intr-o singura propozitie
  const same = sameRows(live.map((c) => c.v!));
  const hidden: readonly SameRowKey[] = onlyDifferences ? same : [];
  const factOf: Record<SameRowKey, (v: NonNullable<Col['v']>) => string> = {
    term: (v) => `${t('term')} ${termOf(v) ?? v.deliveryTerm ?? ''}`,
    warranty: (v) => `${t('warranty')} ${t('months', { n: v.warrantyMonths ?? 0 })}`,
    transport: (v) => tq(v.includesTransport ? 'includedShown.transportYes' : 'includedShown.transportNo'),
    assembly: (v) => tq(v.includesAssembly ? 'includedShown.assemblyYes' : 'includedShown.assemblyNo'),
  };
  const sameNote = hidden.length > 0 && (
    <p className="text-pretty text-ui text-muted-foreground">
      {t('sameForAll', { facts: hidden.map((key) => lowerFirst(factOf[key](live[0].v!))).join(', ') })}
    </p>
  );
  const shown = (key: CompareRowKey) => !(hidden as readonly CompareRowKey[]).includes(key);
  const onlyDifferencesSwitch = same.length > 0 && (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-medium">
      {t('onlyDifferences')}
      <Switch checked={onlyDifferences} onCheckedChange={setOnlyDifferences} aria-label={t('onlyDifferences')} />
    </label>
  );

  // ce nu se vede din cifre; fiecare nota apare doar cand e adevarata pentru ofertele de acum
  const names = (at: number[]) => at.map((i) => live[i].th.companyName).join(', ');
  const received = cols.filter((c) => c.v && !c.closed);
  const silent = received.some(({ v, withVatLei }) =>
    !v!.vatMode || withVatLei == null || v!.includesTransport == null || v!.includesAssembly == null || (v!.warrantyMonths == null && !v!.warranty),
  );
  const notes: ReactNode[] = [
    ...missingServices(live.map((c) => c.v!)).map(({ service, without }) => (
      <span key={service} className="text-foreground">
        {t(service === 'assembly' ? 'assemblyMissing' : 'transportMissing', { companies: names(without) })}
      </span>
    )),
    includesPaidDesign && showDesign ? tq('designEstimateNote') : null,
    silent ? t('dashNote') : null,
    eurCol
      ? eurCol.quote?.eurRonRateDate
        ? t('rateNoteBnr', {
            rate: formatRate(eurCol.rate, locale),
            // zi calendaristica (YYYY-MM-DD): amiaza UTC o tine in aceeasi zi la Bucuresti
            date: format.dateTime(new Date(`${eurCol.quote.eurRonRateDate}T12:00:00Z`), {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: APP_TIME_ZONE,
            }),
          })
        : t('rateNote', { rate: formatRate(eurCol.rate, locale) })
      : null,
  ].filter(Boolean);
  const noteList = (extra: ReactNode) => {
    const all = [...notes, extra].filter(Boolean);
    return all.length > 0 && (
      <div className="flex flex-col gap-1.5 border-t border-border px-3 py-3.5 text-pretty text-ui text-muted-foreground sm:px-4 lg:px-5" data-compare-notes="">
        {all.map((note, i) => <p key={i}>{note}</p>)}
      </div>
    );
  };
  // o firma singura nu are ordine
  const orderHint = cols.length > 1 ? t('hint') : null;

  // sub nume: mesajele noi, altfel a cata varianta e (doar cand au fost mai multe). Pe telefon, scurt: un singur rand in 96px
  const underName = ({ th, v }: Col, short = false): ReactNode =>
    th.unreadCount > 0 ? (
      <span className={cn(PILL, 'gap-1 whitespace-nowrap bg-crimson-soft text-crimson')}>
        {short && <MessageSquare aria-hidden className="size-3" />}
        {tq(short ? 'unreadShort' : 'unreadMessages', { n: th.unreadCount })}
      </span>
    ) : v && v.version > 1 ? (
      <span className="text-xs text-muted-foreground">{tq('versionLabel', { n: v.version })}</span>
    ) : null;

  const opened = (c: Col) => c.th.claimSlotId === selectedClaimSlotId;
  const pictureOf = (c: Col) => stills?.get(c.th.claimSlotId);
  // imaginea si numele se apasa si ele, dar pentru tastatura si cititorul de ecran exista un singur buton pe firma, cel de jos
  const tapProps = (c: Col) => ({ type: 'button' as const, tabIndex: -1, 'aria-hidden': true, onClick: () => onSelect?.(c.th.claimSlotId) });
  const frame = (c: Col) =>
    cn(
      'block w-full rounded-lg outline-none',
      opened(c) && 'ring-2 ring-walnut ring-offset-2 ring-offset-surface',
      c.closed && '[&_img]:opacity-60 [&_svg]:opacity-60',
    );
  const picture = (c: Col) => {
    const own = pictureOf(c);
    if (!own) return null;
    return onSelect ? <button {...tapProps(c)} className={frame(c)}>{own}</button> : <span aria-hidden className={frame(c)}>{own}</span>;
  };

  // actiunea per firma, imediat sub suma finala
  const actionFor = ({ th, quote, v, closed }: Col, className?: string) => {
    const claim = th.claimSlotId;
    // fara oferta duce la conversatie; o oferta care nu se mai poate alege se poate totusi citi
    const label = !quote || !v ? t('openChat') : quote.status === 'SENT' && !closed ? t('openAndChoose') : t('openOffer');
    const describedBy = `${uid}-${claim}`;
    if (claim === selectedClaimSlotId) {
      const openedClass = cn(
        'inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-semibold leading-tight text-walnut-deep hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut',
        className && 'w-full justify-center text-center text-ui',
      );
      const inside = (
        <>
          <span className={className && 'text-balance'}>{t('openedBelow')}</span>
          {!className && <ArrowDown className="size-4 shrink-0" aria-hidden />}
        </>
      );
      return onSelect ? (
        <button type="button" onClick={() => onSelect(claim)} aria-describedby={describedBy} className={openedClass}>
          {inside}
        </button>
      ) : (
        <a href={`#firm-${claim}`} aria-describedby={describedBy} className={openedClass}>
          {inside}
        </a>
      );
    }
    return onSelect ? (
      <Button type="button" variant="outline" size="lg" onClick={() => onSelect(claim)} aria-describedby={describedBy} className={className}>
        {label}
      </Button>
    ) : (
      <Button asChild variant="outline" size="lg" className={className}>
        <a href={`#firm-${claim}`} aria-describedby={describedBy}>{label}</a>
      </Button>
    );
  };

  // telefon: capul cu imagini, apoi cate un rand pe rubrica, cu valorile in coloanele firmelor lor;
  // aceleasi functii din `rows` ca tabelul (aceleasi valori, aceleasi insigne)
  if (asCards) {
    const wide = cols.length > FIT_ON_PHONE;
    const columns: CSSProperties = { gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` };
    const Rubric = Title === 'h2' ? 'h3' : 'h4';
    // ce nu tine de o coloana ramane pe ecran cand coloanele se deruleaza: latimea ecranului fara marginile paginii si ale listei
    const inView = cn(wide && 'sticky left-3 w-[calc(100vw-56px)]');
    const rubric = (key: CompareRowKey) => {
      const render = rows[key];
      if (!render || !shown(key)) return null;
      const total = key === 'totalLeiVat';
      return (
        <li key={key} data-compare-rubric={key} className={cn('px-3', total ? 'border-y border-brass/50 bg-surface-2 py-2' : key === 'price' || key === 'vat' ? 'py-1.5' : 'py-2.5')}>
          {/* numele rubricii ramane pe loc cand coloanele se deruleaza in lateral */}
          <Rubric className={cn('mb-0.5 w-fit text-xs leading-4', wide && 'sticky left-3', total ? 'font-medium text-ink-2' : 'text-muted-foreground')}>
            {t(key)}
          </Rubric>
          <dl className="grid gap-2" style={columns}>
            {cols.map((c) => (
              // relative: numele ascuns (absolut) nu mai lateste pagina
              <div key={c.th.id} className="relative min-w-0">
                <dt className="sr-only">{c.th.companyName}</dt>
                <dd className={cn('min-w-0 break-words text-sm leading-5 [overflow-wrap:anywhere]', c.closed && 'text-muted-foreground')}>
                  {render(c)}
                </dd>
              </div>
            ))}
          </dl>
        </li>
      );
    };
    const heads = (
      <>
        {stills && (
          <div aria-hidden className="grid gap-2 px-3 pb-1.5 pt-2.5" style={columns} data-compare-head="">
            {cols.map((c) => <Fragment key={c.th.id}>{picture(c) ?? <span />}</Fragment>)}
          </div>
        )}
        {/* numele raman sub antet cat se citesc rubricile (nu si cand coloanele se deruleaza in lateral) */}
        <div
          aria-hidden
          className={cn('grid items-start gap-2 bg-surface px-3', stills ? 'pt-1' : 'pt-3', !wide && 'sticky top-[65px] z-10')}
          style={columns}
          data-compare-names=""
        >
          {cols.map((c) => {
            const name = (
              <span className={cn('line-clamp-2 break-words text-left text-ui font-semibold leading-[17px]', opened(c) ? 'text-walnut-deep' : c.closed && 'text-muted-foreground')}>
                {c.th.companyName}
              </span>
            );
            return onSelect ? (
              // ::after: 44 px pentru deget, doar in sus, peste poza aceleiasi firme. In jos ar acoperi ce se deruleaza pe sub
              // randul lipit („Doar diferențele”, butoanele); un rand mai inalt ar cobori suma finala si butoanele
              <button key={c.th.id} {...tapProps(c)} className="relative block w-full min-w-0 pb-1.5 outline-none after:absolute after:inset-x-0 after:bottom-0 after:h-11 after:content-['']">{name}</button>
            ) : (
              <span key={c.th.id} className="block min-w-0 pb-1.5">{name}</span>
            );
          })}
        </div>
        {cols.some((c) => underName(c)) && (
          <div aria-hidden className="grid gap-2 px-3 pb-1.5" style={columns}>
            {cols.map((c) => <span key={c.th.id} className="min-w-0 leading-4">{underName(c, true)}</span>)}
          </div>
        )}
      </>
    );
    const list = (
      <ul className="flex flex-col divide-y divide-border border-t border-border">
        {MONEY.map(rubric)}
        <li data-compare-rubric="actions" className="px-3 pb-2.5 pt-2">
          <Rubric className="sr-only">{t('actionsTitle')}</Rubric>
          <ul className="grid gap-2" style={columns}>
            {cols.map((c) => (
              <li key={c.th.id} className="relative flex min-w-0">
                <span id={`${uid}-${c.th.claimSlotId}`} className="sr-only">
                  <span>{c.th.companyName}</span> {c.th.unreadCount > 0 && <span>{tq('unreadMessages', { n: c.th.unreadCount })}</span>}
                </span>
                {actionFor(c, 'h-auto min-h-11 w-full whitespace-normal px-1.5 py-1 text-center text-ui leading-tight')}
              </li>
            ))}
          </ul>
        </li>
        {onlyDifferencesSwitch && <li className="px-3"><div className={inView}>{onlyDifferencesSwitch}</div></li>}
        {TERMS.map(rubric)}
        {sameNote && <li className="px-3 py-3"><div className={inView}>{sameNote}</div></li>}
      </ul>
    );
    return (
      <Card as="section" tone="raised" padding="none" aria-labelledby="compare-title" className="overflow-clip" data-compare-cards="">
        {/* imaginile si numele spun deja ce e aici; titlul ramane pentru cititorul de ecran */}
        <Title id="compare-title" className="sr-only">{t('title')}</Title>
        {wide ? (
          <div className="overflow-x-auto overscroll-x-contain">
            <div style={{ width: cols.length * PHONE_COLUMN }}>
              {heads}
              {list}
            </div>
          </div>
        ) : (
          <>
            {heads}
            {list}
          </>
        )}
        {noteList(orderHint)}
      </Card>
    );
  }

  const cell = 'border-b border-border px-4 py-3 align-top text-sm lg:px-5';
  const rowHead = cn(cell, 'text-left font-normal text-muted-foreground');
  const colBg = (c: Col) => (opened(c) ? 'bg-surface-2' : undefined);
  const row = (key: CompareRowKey) => {
    const render = rows[key];
    if (!render || !shown(key)) return null;
    const total = key === 'totalLeiVat';
    // totalul sta intre doua linii de alama, ca suma finala de pe o oferta scrisa (la fel ca in exemplul de pe prima pagina)
    const line = (total || key === 'vat') && 'border-b-brass/60';
    return (
      <tr key={key}>
        <th scope="row" className={cn(rowHead, line, total && 'pt-4 font-medium text-foreground')}>
          {t(key)}
        </th>
        {cols.map((c) => (
          <td key={c.th.id} className={cn(cell, line, colBg(c), 'break-words', c.closed && 'text-muted-foreground')}>
            {render(c)}
          </td>
        ))}
      </tr>
    );
  };
  return (
    <Card as="section" tone="raised" padding="none" aria-labelledby="compare-title" className="overflow-hidden">
      <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-border px-4 py-2 lg:px-5">
        <div className="min-w-0 py-1.5">
          <Title id="compare-title" className="heading-section">
            {t('title')}
          </Title>
          {orderHint && <p className="text-ui text-muted-foreground">{orderHint}</p>}
        </div>
        {onlyDifferencesSwitch}
      </div>
      <div className="overflow-x-auto">
        <table
          className="w-full table-fixed border-collapse text-left"
          style={{ minWidth: 130 + cols.length * 190 }}
        >
          <colgroup>
            <col className="w-[130px] lg:w-[176px]" />
            {cols.map((c) => <col key={c.th.id} />)}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={cn(cell, 'relative')}>
                <span className="sr-only">{t('field')}</span>
              </th>
              {cols.map((c) => (
                <th key={c.th.id} scope="col" className={cn(cell, 'pb-3.5 pt-4 font-normal', colBg(c))}>
                  {picture(c)}
                  <span className={cn('flex flex-wrap items-center gap-x-2.5 gap-y-1', pictureOf(c) && 'mt-3.5')}>
                    <span id={`${uid}-${c.th.claimSlotId}`} className={cn('heading-card min-w-0 break-words', c.closed && 'text-muted-foreground')}>{c.th.companyName}</span>
                    {underName(c)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MONEY.map(row)}
            <tr>
              <th scope="row" className={cn(rowHead, 'relative')}>
                <span className="sr-only">{t('details')}</span>
              </th>
              {cols.map((c) => (
                <td key={c.th.id} className={cn(cell, colBg(c))}>
                  {actionFor(c)}
                </td>
              ))}
            </tr>
            {TERMS.map(row)}
          </tbody>
        </table>
      </div>
      {sameNote && <div className="px-4 py-3.5 lg:px-5">{sameNote}</div>}
      {noteList(null)}
    </Card>
  );
}
