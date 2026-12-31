'use client';

import type { RequestStatus } from '@marketplace/shared';
import { Check } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { APP_TIME_ZONE } from '@/lib/app-time-zone';
import { cn } from '@/lib/utils';

// Drumul cererii — UNA singura pentru tot site-ul: acasa, pagina cererii, pagina ofertelor.
// Cinci pasi, fiecare cu ce se stie sigur despre el (data, cate firme, cate oferte, etapele bifate de firma);
// ce nu se stie nu se scrie. Culoarea sta in bara, cuvintele raman in cerneala.
//   telefon (sau `compact`): barele si un rand, „Pasul 3 din 5: Oferte primite        3 oferte”
//   de la 640px: numele fiecarui pas sub bara lui, cu ce se stie dedesubt
// Pentru cititoarele de ecran si teste: `ol[aria-label]` cu exact cinci `li`, cel curent cu aria-current="step".

const JOURNEY_STEPS = ['PUBLISHED', 'CLAIMED', 'OFFERS', 'ACCEPTED', 'DELIVERED'] as const;
type JourneyStep = (typeof JOURNEY_STEPS)[number];

// reached = cati pasi a atins cererea; ongoing = ultimul atins e pasul curent
// (false cand drumul s-a incheiat sau s-a oprit: finalizata, expirata, anulata).
const JOURNEY_PROGRESS: Record<RequestStatus, { reached: number; ongoing: boolean }> = {
  DRAFT: { reached: 0, ongoing: false },
  IN_MARKETPLACE: { reached: 1, ongoing: true },
  CLAIMED_PARTIAL: { reached: 2, ongoing: true },
  CLAIMED_FULL: { reached: 2, ongoing: true },
  OFFERS_RECEIVED: { reached: 3, ongoing: true },
  NEGOTIATION: { reached: 3, ongoing: true },
  ACCEPTED: { reached: 4, ongoing: true },
  IN_EXECUTION: { reached: 4, ongoing: true },
  DELIVERED_BY_COMPANY: { reached: 5, ongoing: true },
  COMPLETED: { reached: 5, ongoing: false },
  // mobila a fost livrata, dar o problema e deschisa: ultimul pas nu e „in regula”
  DISPUTED: { reached: 5, ongoing: false },
  // expirata fara preluare: a ramas la „Publicata”
  EXPIRED: { reached: 1, ongoing: false },
  // comanda anulata dupa acceptarea unei oferte
  CANCELLED: { reached: 4, ongoing: false },
};

// drumul s-a oprit: pasii atinsi raman scrisi, dar fara verde
const STOPPED: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['EXPIRED', 'CANCELLED']);
// cat clientul alege: abia atunci numarul firmelor si al ofertelor e cel adevarat (dupa acceptare lista se strange)
const CHOOSING: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['CLAIMED_PARTIAL', 'CLAIMED_FULL', 'OFFERS_RECEIVED', 'NEGOTIATION']);
const IN_WORK: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['ACCEPTED', 'IN_EXECUTION']);

type JourneyState = 'done' | 'current' | 'upcoming' | 'stopped' | 'problem';

const BAR: Record<JourneyState, string> = {
  done: 'bg-sage',
  current: 'bg-walnut',
  upcoming: 'bg-border-2',
  stopped: 'bg-muted-2',
  problem: 'bg-crimson',
};
const WORDS: Record<JourneyState, string> = {
  done: 'text-ink-2',
  current: 'font-semibold text-foreground',
  upcoming: 'text-muted-foreground',
  stopped: 'text-ink-2',
  problem: 'font-semibold text-foreground',
};

/** Ce se stie despre cerere. Totul e optional: lipsa sau `null` = nu se scrie nimic sub pasul acela. */
export interface JourneyFacts {
  publishedAt?: string | null;
  /** firme care lucreaza acum la cerere */
  claims?: number | null;
  /** oferte deschise, din care clientul poate alege acum */
  offers?: number | null;
  acceptedAt?: string | null;
  /** etapele bifate de firma, din cate sunt (Măsurători, Contract, Producție, Montaj) */
  stagesDone?: number | null;
  stagesTotal?: number | null;
  deliveredAt?: string | null;
  completedAt?: string | null;
  /** trimisa unei singure firme: pasii vorbesc despre „firma”, nu despre „firme” */
  direct?: boolean;
}

export interface RequestJourneyProps {
  status: RequestStatus;
  facts?: JourneyFacts;
  /** barele si un singur rand la orice latime (cardul de pe acasa, o coloana ingusta) */
  compact?: boolean;
  className?: string;
}

/** „8 decembrie”; cu anul doar cand nu e anul acesta */
export function useDayMonth(): (iso: string) => string {
  const format = useFormatter();
  return (iso) => {
    const date = new Date(iso);
    const year = (d: Date) => format.dateTime(d, { year: 'numeric', timeZone: APP_TIME_ZONE });
    return format.dateTime(date, {
      day: 'numeric',
      month: 'long',
      ...(year(date) === year(new Date()) ? {} : { year: 'numeric' as const }),
      timeZone: APP_TIME_ZONE,
    });
  };
}

export function RequestJourney({ status, facts = {}, compact = false, className }: RequestJourneyProps) {
  const t = useTranslations('Requests.journey');
  const tStatus = useTranslations('Requests.clientStatus');
  const tOrder = useTranslations('Fulfillment.clientSummary');
  const dayMonth = useDayMonth();

  const { reached, ongoing } = JOURNEY_PROGRESS[status] ?? JOURNEY_PROGRESS.DRAFT;
  const disputed = status === 'DISPUTED';
  const stateOf = (i: number): JourneyState => {
    if (i >= reached) return 'upcoming';
    if (disputed && i === reached - 1) return 'problem';
    if (STOPPED.has(status)) return 'stopped';
    return ongoing && i === reached - 1 ? 'current' : 'done';
  };
  // cererea trimisa unei singure firme nu a fost „publicata”, iar ofertele vin de la o singura firma;
  // pasul trecut spune ce s-a intamplat („Preluată de firme”), nu ce se mai face („Firmele pregătesc oferte”)
  const labelOf = (step: JourneyStep) => {
    const state = stateOf(JOURNEY_STEPS.indexOf(step));
    const direct = facts.direct && (step === 'PUBLISHED' || step === 'CLAIMED' || step === 'OFFERS') ? '_DIRECT' : '';
    const past = (state === 'done' || state === 'stopped') && (step === 'CLAIMED' || step === 'ACCEPTED') ? '_DONE' : '';
    return t(`step.${step}${direct}${past}`);
  };

  const { stagesDone, stagesTotal } = facts;
  const stages = IN_WORK.has(status) && typeof stagesDone === 'number' && !!stagesTotal ? { done: stagesDone, total: stagesTotal } : null;
  const detailOf = (step: JourneyStep): string | null => {
    switch (step) {
      case 'PUBLISHED':
        return facts.publishedAt ? dayMonth(facts.publishedAt) : null;
      case 'CLAIMED':
        return CHOOSING.has(status) && facts.claims ? t('claims', { count: facts.claims }) : null;
      case 'OFFERS':
        return CHOOSING.has(status) && facts.offers ? t('offers', { count: facts.offers }) : null;
      case 'ACCEPTED':
        return (
          [
            // „din 8 decembrie” cat se lucreaza; dupa aceea ramane ziua in care s-a ales oferta
            reached >= 4 && facts.acceptedAt ? (IN_WORK.has(status) ? t('since', { date: dayMonth(facts.acceptedAt) }) : dayMonth(facts.acceptedAt)) : null,
            // „0 din 4 etape” nu ajuta pe nimeni
            stages && stages.done > 0 ? t('stages', stages) : null,
          ]
            .filter(Boolean)
            .join(', ') || null
        );
      case 'DELIVERED':
        return reached >= 5 && facts.deliveredAt ? dayMonth(facts.deliveredAt) : null;
    }
  };

  // randul de pe telefon: unde a ajuns cererea, in cuvinte
  const current = ongoing ? JOURNEY_STEPS[reached - 1] : null;
  const line = current
    ? t('now', { n: reached, step: labelOf(current) })
    : status === 'COMPLETED' && facts.completedAt
      ? tOrder('completedOn', { date: dayMonth(facts.completedAt) })
      : tStatus(status);
  const lineDetail = current ? detailOf(current) : null;

  return (
    <div data-request-journey="" className={className}>
      <ol aria-label={t('label')} className={cn('grid grid-cols-5 gap-1.5', !compact && 'sm:gap-3')}>
        {JOURNEY_STEPS.map((step, i) => {
          const state = stateOf(i);
          const detail = detailOf(step);
          return (
            <li key={step} aria-current={state === 'current' ? 'step' : undefined} className="min-w-0">
              <span aria-hidden className={cn('relative block h-1 overflow-hidden rounded-full', state === 'current' && stages ? 'bg-walnut/25' : BAR[state])}>
                {/* in lucru: bara se umple cu etapele bifate; un varf ramane mereu plin, pasul a inceput */}
                {state === 'current' && stages && (
                  <span
                    className="absolute inset-y-0 left-0 rounded-full bg-walnut"
                    style={{ width: `${Math.max(12, Math.min(100, Math.round((100 * stages.done) / stages.total)))}%` }}
                  />
                )}
              </span>
              <span className={cn('sr-only', !compact && 'sm:not-sr-only sm:mt-2.5 sm:block')}>
                <span className={cn('flex items-start gap-1.5 text-pretty text-sm leading-snug', WORDS[state])}>
                  {state === 'done' && <Check aria-hidden strokeWidth={2.5} className="mt-[3px] size-3.5 shrink-0 text-sage" />}
                  <span className="min-w-0 break-words">
                    {labelOf(step)}
                    <span className="sr-only"> ({state === 'problem' ? tStatus('DISPUTED') : t(`state.${state === 'stopped' ? 'done' : state}`)})</span>
                  </span>
                </span>
                {detail && <span className={cn('mt-0.5 block text-ui text-muted-foreground', state === 'done' && 'sm:pl-5')}>{detail}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p aria-hidden className={cn('mt-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-ui', !compact && 'sm:hidden')}>
        <span className="min-w-0 font-medium text-ink-2">{line}</span>
        {lineDetail && <span className="tabular-nums text-muted-foreground">{lineDetail}</span>}
      </p>
    </div>
  );
}
