import type {
  ClarificationRequestDto,
  ClientFulfillmentDto,
  ProjectCaseDto,
  QuoteDto,
  RequestDto,
  RequestStatus,
  RequestVisibilityClosedReasonDto,
  RequestVisibilityDto,
  ReviewDto,
} from '@marketplace/shared';
import type { StatusTone } from '@/components/ui/status-pill';
import { APP_TIME_ZONE } from '@/lib/app-time-zone';
import { displayedVersion } from '@/lib/quote-version';
import type { JourneyFacts } from '../../../_components/request-journey';

// Unde a ajuns cererea, spus clientului: un titlu adevarat, cel mult doua randuri si un singur buton.
// Statusul singur nu ajunge (ofertele pot fi expirate, o firma poate astepta un raspuns, un raport poate fi deschis),
// asa ca toate datele paginii se citesc aici, intr-un singur loc. Regula: ce nu s-a incarcat nu se afirma.
//   undefined = inca nu stim (se incarca sau a esuat)        null = serverul a raspuns ca nu exista

export type ClientQuestion = ClarificationRequestDto & { companyName?: string | null };

type SituationQuote = Pick<QuoteDto, 'status' | 'changeRequests' | 'claimSlotId'> & Partial<Pick<QuoteDto, 'versions' | 'acceptedVersionId'>>;
/** termenul ei a trecut, chiar daca serverul inca nu a inchis-o: pagina ofertelor o numara la fel */
const lapsed = ({ status, versions, acceptedVersionId = null }: SituationQuote) => status === 'EXPIRED' || (status === 'SENT' && !!versions?.length && !!displayedVersion({ versions, acceptedVersionId })?.isExpired);

export interface SituationFacts {
  request: Pick<RequestDto, 'status' | 'expiresAt' | 'publishedAt' | 'repostUsed' | 'cancelledAt' | 'directCompany'>;
  visibility?: (RequestVisibilityDto & RequestVisibilityClosedReasonDto) | null;
  quotes?: readonly SituationQuote[] | null;
  questions?: readonly ClientQuestion[] | null;
  order?: ClientFulfillmentDto | null;
  review?: Pick<ReviewDto, 'createdAt'> | null;
  report?: Pick<ProjectCaseDto, 'status' | 'openedBy' | 'reason' | 'note' | 'response' | 'createdAt'> | null;
  /** varianta acceptata are 3D */
  has3d?: boolean;
  /** data livrarii din oferta acceptata (YYYY-MM-DD) */
  deliveryDate?: string | null;
}

/** Butoanele paginii; ce face fiecare hotaraste pagina (request-hero.tsx) */
export type SituationAction =
  | 'compareOffers'
  | 'viewOffer'
  | 'viewOffers'
  | 'answer'
  | 'conversations'
  | 'furniture3d'
  | 'order'
  | 'confirmDelivery'
  | 'review'
  | 'sendToAll'
  | 'repostWithChanges'
  | 'repost'
  | 'newRequest';

export interface Situation {
  tone: StatusTone;
  label: string;
  /** in locul punctului din pastila: ceas (termen apropiat) sau linie (anulata) */
  mark?: 'clock' | 'stopped';
  title: string;
  body: string | null;
  /** cuvintele firmei, neschimbate: intrebarea sau motivul raportului */
  quote?: string;
  /** al doilea lucru de stiut, mai mic */
  note?: string;
  primary: SituationAction | null;
  quiet: SituationAction | null;
}

export interface SituationWords {
  t: (key: string, values?: Record<string, string | number>) => string;
  /** „8 decembrie” */
  day: (iso: string) => string;
  now?: Date;
}

const CLAIMED: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['CLAIMED_PARTIAL', 'CLAIMED_FULL']);
/** cat clientul alege; dupa acceptare lista firmelor si a ofertelor se strange si nu mai spune nimic adevarat */
export const CHOOSING: ReadonlySet<RequestStatus> = new Set<RequestStatus>([...CLAIMED, 'OFFERS_RECEIVED', 'NEGOTIATION']);
export const IN_WORK: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['ACCEPTED', 'IN_EXECUTION']);
/** starile in care exista o oferta acceptata */
export const AFTER_ACCEPT: ReadonlySet<RequestStatus> = new Set<RequestStatus>([
  ...IN_WORK,
  'DELIVERED_BY_COMPANY',
  'COMPLETED',
  'DISPUTED',
  'CANCELLED',
]);

/** ziua din calendarul Romaniei, YYYY-MM-DD */
export function romanianDay(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** a trecut ziua livrarii din oferta acceptata (YYYY-MM-DD) */
export const isOverdue = (deliveryDate: string | null | undefined, now: Date): boolean => !!deliveryDate && deliveryDate < romanianDay(now);

/**
 * Aceeasi fereastra ca mementoul serverului (docs/03 4.4): din ziua lucratoare de dinaintea expirarii.
 * Sarbatorile legale nu se stiu aici; in cel mai rau caz semnul apare cu o zi mai tarziu decat mementoul.
 */
export function expiresSoon(expiresAt: string, now: Date): boolean {
  const end = new Date(expiresAt);
  if (end <= now) return false;
  const day = new Date(`${romanianDay(end)}T12:00:00Z`);
  do day.setUTCDate(day.getUTCDate() - 1);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  return romanianDay(now) >= day.toISOString().slice(0, 10);
}

/** cate firme lucreaza si cate oferte sunt deschise acum; null = nu stim */
export function countOffers({ request, visibility, quotes }: Pick<SituationFacts, 'request' | 'visibility' | 'quotes'>) {
  const holders = visibility?.contactHolders.filter((h) => h.claimStatus !== 'COMPLETED') ?? null;
  const sent = holders?.filter((h) => h.claimStatus === 'OFFER_SENT').length ?? null;
  // ofertele stiu mai mult decat preluarile: una cu termenul trecut nu se mai poate accepta
  const live = quotes?.filter((q) => q.status === 'SENT' && !lapsed(q)) ?? null;
  const expired = quotes?.filter(lapsed).length ?? 0;
  const pending = live?.filter((q) => (q.changeRequests ?? []).some((c) => c.status === 'PENDING')).length ?? 0;
  return {
    claims: holders?.length ?? null,
    preparing: holders?.filter((h) => h.claimStatus === 'ACTIVE').length ?? null,
    offers: CHOOSING.has(request.status) ? (live?.length || expired ? (live?.length ?? 0) : sent) : null,
    expired,
    pending,
  };
}

/** ce scrie drumul cererii sub fiecare pas */
export function journeyFacts(facts: SituationFacts): JourneyFacts {
  const { claims, offers } = countOffers(facts);
  const stages = facts.order?.stages ?? [];
  return {
    publishedAt: facts.request.publishedAt,
    claims,
    offers,
    acceptedAt: facts.order?.acceptedAt,
    stagesDone: stages.length > 0 ? stages.filter((s) => s.done).length : null,
    stagesTotal: stages.length > 0 ? stages.length : null,
    deliveredAt: facts.order?.deliveredAt,
    completedAt: facts.order?.completedAt,
    direct: directCompanyName(facts) !== null,
  };
}

/**
 * Firma careia i-a fost trimisa cererea, cand a plecat prin formularul ei; altfel null. Doar din cerere, ca si cardul cu butonul
 * „Trimite la toate firmele”: „Cine vede cererea” vine separat si, dupa apasare, o mai numeste o clipa pe cea dinainte.
 */
export const directCompanyName = ({ request }: Pick<SituationFacts, 'request'>): string | null => request.directCompany?.companyName ?? null;

export function requestSituation(facts: SituationFacts, { t, day, now = new Date() }: SituationWords): Situation {
  const { request: r, visibility, questions, order, review, report } = facts;
  const { status } = r;
  const title = (key: string, values?: Record<string, string | number>) => t(`Requests.next.title.${key}`, values);
  const body = (key: string, values?: Record<string, string | number>) => t(`Requests.next.body.${key}`, values);
  const label = (key: string) => t(`Requests.clientStatus.${key}`);
  const directName = directCompanyName(facts);
  const direct = !!directName;
  const company = order?.company?.name ?? null;
  // Firmele care au preluat-o au plecat. Se citeste doar cand nu mai lucreaza nimeni la cerere (in piata sau expirata): la o
  // cerere trimisa unei singure firme, chiar ea. Ramane adevarat si dupa republicare. Un raspuns mai vechi al serverului
  // spune doar firmele care vazusera datele, deci nu si pe cea plecata in primele 30 de minute. Necitit = null: atunci nu
  // spunem nici ca au plecat, nici ca nu a preluat-o nimeni.
  const left = visibility ? (visibility.companiesLeft ?? !!visibility.pastContactAccess?.length) : null;

  const asked = (questions ?? []).filter((q) => q.status === 'PENDING');
  // numele vine cu intrebarea; la un raspuns vechi al serverului, dupa preluarea firmei
  const asker =
    asked[0]?.companyName || visibility?.contactHolders.find((h) => h.claimSlotId === asked[0]?.claimSlotId)?.companyName || t('Requests.next.someCompany');
  const question = (): Situation => ({
    tone: 'turn',
    label: label('yourTurn'),
    title: title('QUESTION', { n: asked.length, company: asker }),
    body: null,
    quote: asked[0].questionText,
    primary: 'answer',
    quiet: null,
  });

  switch (status) {
    case 'DRAFT':
      return { tone: 'turn', label: label(status), title: title(status), body: body(status), primary: null, quiet: null };

    case 'IN_MARKETPLACE': {
      const date = r.expiresAt && new Date(r.expiresAt) > now ? day(r.expiresAt) : null;
      const waiting = { tone: 'waiting', label: label(status), primary: null, quiet: null } as const;
      const dated = (key: string) => (date ? body(`${key}_DATED`, { date }) : body(key));
      if (directName) {
        const one = { ...waiting, label: label('sentToOne') };
        // refuzata sau cu termenul depasit, firma nu mai vede cererea; daca a renuntat singura, o mai poate prelua, dar nu e nimic sigur de asteptat
        if (left) return { ...one, title: title('DIRECT_LEFT', { company: directName }), body: body('DIRECT_LEFT'), primary: 'sendToAll' };
        return { ...one, title: left === null ? t('Requests.direct.title', { company: directName }) : title('IN_MARKETPLACE_DIRECT', { company: directName }), body: dated('IN_MARKETPLACE_DIRECT') };
      }
      // „din zona ta” si „Disponibilă firmelor” doar cand serverul a spus ca cererea chiar e in lista unor firme
      const listed = visibility?.projectVisibleInMarketplace === true;
      if (listed && visibility.coverage === 'NONE') {
        return {
          ...waiting,
          label: label('published'),
          title: t('Requests.visibility.noCoverage.title').replace(/\.$/, ''),
          body: date ? body('NO_COVERAGE_DATED', { date }) : t('Requests.visibility.noCoverage.body'),
        };
      }
      if (date && expiresSoon(r.expiresAt!, now)) {
        return {
          ...waiting,
          label: label('expiring'),
          mark: 'clock',
          title: title('EXPIRING', { date }),
          body: body(`${r.repostUsed ? 'EXPIRING_LAST' : 'EXPIRING'}${left === null ? '_UNKNOWN' : left ? '_LEFT' : ''}`),
        };
      }
      return { ...waiting, label: label(listed ? status : 'published'), title: title(status), body: dated(listed ? 'IN_MARKETPLACE' : 'IN_MARKETPLACE_QUIET') };
    }

    case 'CLAIMED_PARTIAL':
    case 'CLAIMED_FULL':
    case 'OFFERS_RECEIVED':
    case 'NEGOTIATION': {
      const { claims, preparing, offers, expired, pending } = countOffers(facts);
      if (CLAIMED.has(status)) {
        if (asked.length > 0) return question();
        const full = status === 'CLAIMED_FULL' || visibility?.marketplaceClosedReason === 'SLOTS_FULL';
        // o singura firma: ii spunem pe nume
        const only = direct ? directName : claims === 1 ? visibility?.contactHolders[0]?.companyName : null;
        return {
          tone: 'waiting',
          label: label(status),
          title: only ? title('PREPARING_ONE', { company: only }) : title('CLAIMED_PARTIAL', { c: claims ?? 0 }),
          body: body(direct ? 'CLAIMED_DIRECT' : visibility?.projectVisibleInMarketplace ? 'CLAIMED_PARTIAL' : full ? 'CLAIMED_FULL' : 'CLAIMED', { c: claims ?? 0 }),
          primary: null,
          quiet: 'conversations',
        };
      }

      const negotiating = status === 'NEGOTIATION';
      // intrebarea unei firme care inca pregateste oferta: al doilea lucru, nu cel dintai
      const alsoAsked = asked.length > 0 ? t('Requests.next.note.question', { n: asked.length, company: asker }) : undefined;
      if (offers === 0 && expired > 0) {
        return {
          tone: 'waiting',
          label: label(status),
          title: title('OFFERS_EXPIRED', { n: expired }),
          body: body('OFFERS_EXPIRED', { n: expired }),
          note: alsoAsked,
          primary: expired === 1 ? 'viewOffer' : 'viewOffers',
          quiet: null,
        };
      }
      const open = offers === null ? null : offers - pending;
      if (negotiating && open === 0 && pending > 0) {
        return {
          tone: 'waiting',
          label: label(status),
          title: title('NEGOTIATION_PENDING', { p: pending }),
          body: body('NEGOTIATION_PENDING', { p: pending }),
          note: alsoAsked,
          primary: null,
          quiet: pending === 1 ? 'viewOffer' : 'viewOffers',
        };
      }
      // ofertele nu s-au incarcat, deci nu stim cine raspunde acum
      if (negotiating && (facts.quotes == null || !open)) {
        return {
          tone: 'waiting',
          label: label(status),
          title: title(status),
          body: body(status),
          note: alsoAsked,
          primary: 'viewOffers',
          quiet: null,
        };
      }
      return {
        tone: 'turn',
        label: label(status),
        title: title('OFFERS_RECEIVED', { n: open ?? 0 }),
        body: body('OFFERS_RECEIVED', { w: preparing ?? 0 }),
        note: alsoAsked ?? (pending > 0 ? t('Requests.next.note.pendingChange', { p: pending }) : undefined),
        primary: open === 1 ? 'viewOffer' : 'compareOffers',
        quiet: null,
      };
    }

    case 'ACCEPTED':
    case 'IN_EXECUTION': {
      const reported = openReport(facts, { t, day });
      if (reported) return reported;
      // intrebarea firmei alese, ramasa de dinaintea ofertei: „acasă” si pagina comenzii o cer si ele, pana la livrare
      if (asked.length > 0) return question();
      const stages = order?.stages ?? [];
      const done = stages.filter((s) => s.done);
      // firma le poate bifa in orice ordine: ultima = cea mai noua bifa
      const last = done.reduce<(typeof done)[number] | null>((a, b) => (a && (a.completedAt ?? '') > (b.completedAt ?? '') ? a : b), null);
      const summary = 'Fulfillment.clientSummary';
      const started = done.length > 0 || status === 'IN_EXECUTION';
      const overdue = isOverdue(facts.deliveryDate, now);
      return {
        tone: 'good',
        label: label(status),
        title: company ? t(`${summary}.${started ? 'working' : 'preparing'}`, { company }) : title(started ? 'IN_EXECUTION' : 'ACCEPTED'),
        body: [
          last ? t(`${summary}.stages`, { done: done.length, total: stages.length, last: t(`Fulfillment.stages.name.${last.stage}`) }) : body(started ? 'IN_EXECUTION' : 'ACCEPTED'),
          facts.deliveryDate && !overdue ? t(`${summary}.delivery`, { date: day(facts.deliveryDate) }) : null,
        ]
          .filter(Boolean)
          .join(' '),
        note: overdue ? t('Fulfillment.agreement.overdueHint') : undefined,
        primary: facts.has3d ? 'furniture3d' : null,
        quiet: 'order',
      };
    }

    case 'DELIVERED_BY_COMPANY': {
      const reported = openReport(facts, { t, day });
      if (reported) return reported;
      return {
        tone: 'turn',
        label: label(status),
        title: title(status),
        // comanda fara data = e deschis raportul firmei, care tine ceasul oprit: atunci nimic nu se confirma singur
        body: order?.autoCompleteAt
          ? t('Fulfillment.clientProject.autoCompleteOn', { date: day(order.autoCompleteAt) })
          : order || report?.status === 'OPEN'
            ? t('Fulfillment.order.now.DELIVERED.body')
            : body(status),
        primary: 'confirmDelivery',
        quiet: null,
      };
    }

    case 'COMPLETED': {
      const reported = openReport(facts, { t, day });
      if (reported) return reported;
      const finished = { tone: 'done', label: label(status) } as const;
      if (review === null) {
        return {
          ...finished,
          title: title('COMPLETED_REVIEW'),
          body: company ? body('COMPLETED_REVIEW', { company }) : body('COMPLETED_REVIEW_UNNAMED'),
          primary: 'review',
          quiet: null,
        };
      }
      return {
        ...finished,
        title: title(status),
        body: review ? t('Fulfillment.clientSummary.reviewDone', { date: day(review.createdAt) }) : body(status),
        primary: null,
        quiet: 'order',
      };
    }

    case 'DISPUTED':
      return { tone: 'problem', label: label(status), title: title(status), body: body(status), primary: null, quiet: 'order' };

    case 'EXPIRED': {
      const stopped = { tone: 'waiting', label: label(status), title: title(status) } as const;
      // Republicata, cererea ajunge tot la firma aceea, iar republicarea e una singura. Trimisa la toate, primeste un termen
      // nou fara sa o consume (requests.service.ts, sendToMarketplaceForClient), deci acolo duce butonul principal.
      if (directName && (left !== false || r.repostUsed)) {
        return {
          ...stopped,
          body: left ? `${title('DIRECT_LEFT', { company: directName })}. ${body('DIRECT_LEFT')}` : left === null ? body('DIRECT_LEFT') : body('DIRECT_LATE', { company: directName }),
          primary: 'sendToAll',
          quiet: r.repostUsed ? 'newRequest' : 'repostWithChanges',
        };
      }
      if (r.repostUsed) return { ...stopped, body: t('Requests.repostUsedNote'), primary: null, quiet: 'newRequest' };
      return {
        ...stopped,
        body: directName ? t('Requests.repostHintDirect', { company: directName }) : t(left === null ? 'Requests.repostHintUnknown' : left ? 'Requests.repostHintLeft' : 'Requests.repostHint'),
        primary: 'repostWithChanges',
        quiet: 'repost',
      };
    }

    case 'CANCELLED':
      return {
        tone: 'done',
        label: label(status),
        mark: 'stopped',
        title: title(status),
        body: [r.cancelledAt ? t('Fulfillment.projectCase.cancelledBody', { date: day(r.cancelledAt) }) : null, body(status)].filter(Boolean).join(' '),
        primary: null,
        quiet: 'order',
      };
  }
}

// Un raport deschis (comanda blocata, problema la livrare sau in garantie) schimba tot ce are de spus pagina.
function openReport({ request, report }: SituationFacts, { t, day }: Pick<SituationWords, 't' | 'day'>): Situation | null {
  if (report?.status !== 'OPEN') return null;
  const problem = { tone: 'problem', label: t('Requests.clientStatus.problem') } as const;
  const texts = 'Fulfillment.projectCase';
  if (report.openedBy === 'COMPANY') {
    // doar pana la livrare clientul are de confirmat sau de contestat ceva (project-case-panel.tsx)
    if (!IN_WORK.has(request.status)) return null;
    if (!report.response) {
      return {
        tone: 'turn',
        label: t('Requests.clientStatus.yourTurn'),
        title: t(`${texts}.respondTitle`),
        body: t(`Fulfillment.clientSummary.reported.${report.reason === 'CLIENT_UNRESPONSIVE' || report.reason === 'MUTUAL_CANCEL_REQUEST' ? report.reason : 'OTHER'}`),
        quote: report.note ?? undefined,
        primary: 'answer',
        quiet: null,
      };
    }
    return {
      ...problem,
      title: t(`${texts}.respondTitle`),
      // cu vorbele butonului apasat (order-case.tsx)
      body: t(`Fulfillment.order.case.answered.${report.response}`),
      primary: null,
      quiet: 'order',
    };
  }
  return {
    ...problem,
    title: t('Requests.next.title.PROBLEM'),
    body: t(request.status === 'DELIVERED_BY_COMPANY' ? 'Fulfillment.clientSummary.problemDelivered' : 'Requests.next.body.PROBLEM', { date: day(report.createdAt) }),
    note: report.response ? t(`Fulfillment.order.case.firmSaid.${report.response}`) : undefined,
    primary: null,
    quiet: 'order',
  };
}
