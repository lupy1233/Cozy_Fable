'use client';

import type { DashboardActionItemDto, DashboardActionKind, ProjectCaseDto, RequestListItemDto, RequestStatus } from '@marketplace/shared';
import { Clock, Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { useRelativeTime } from '@/lib/relative-time';
import { useDayMonth } from './request-journey';
import { CLIENT_TONE } from './request-progress';

// Unde sta o cerere, pentru „acasă” si pentru „Cererile mele”: cine are mutarea, o propozitie adevarata, un singur buton.
// Statusul singur nu ajunge, asa ca se citeste impreuna cu lista de lucruri de facut a serverului (dashboard-stats):
//   - cate oferte se pot alege ACUM vine doar din ea; `quotesCount` numara si ofertele refuzate, retrase sau expirate
//   - oferte primite, dar niciuna in lista = toate au expirat
//   - livrare fara termen = e deschis un raport, iar comanda nu se confirma automat
// si cu rapoartele deschise ale comenzilor (use-open-reports.ts): al firmei, fara raspuns, inainte de livrare = mutarea e
// a clientului. „Răspunde” se spune doar cat pagina spre care duce chiar are unde raspunde.
// Pagina cererii are mai multe date si propria functie (requests/[id]/_components/request-situation.ts).

/** Un text din fisierele de mesaje; `date` (ISO) devine {date}, ex. „30 decembrie” */
interface Words {
  key: string;
  values?: Record<string, string | number>;
  date?: string;
}

export interface Standing {
  /** urmatoarea mutare e a clientului */
  turn: boolean;
  /** cate lucruri are de facut la cererea asta */
  things: number;
  tone: StatusTone;
  /** cheia din Requests.clientStatus */
  pill: RequestStatus | 'yourTurn' | 'expiring' | 'problem' | 'sentToOne' | 'published';
  /** in locul punctului din pastila: ceas (termen apropiat) sau linie (anulata) */
  mark?: 'clock' | 'stopped';
  line: Words;
  deadline: { kind: 'autoConfirm' | 'expires'; at: string } | null;
  /** al doilea lucru de facut la aceeasi cerere */
  also: Words | null;
  cta: { label: string; href: string };
  /** todo = primele in lista, cu buton pe card; closed = la urma */
  group: 'todo' | 'open' | 'closed';
}

/** ce se citeste dintr-o cerere din lista */
export type ListedRequest = Pick<
  RequestListItemDto,
  'id' | 'status' | 'title' | 'city' | 'publishedAt' | 'expiresAt' | 'createdAt' | 'roomTypes' | 'activeClaims' | 'quotesCount' | 'directCompanyName' | 'companiesLeft'
>;

/** un raport inca deschis la o comanda, al oricarei parti */
export type OpenReport = Pick<ProjectCaseDto, 'openedBy' | 'reason' | 'response'>;

export interface StandingItem {
  request: ListedRequest;
  standing: Standing;
  /** locul in lista serverului (termenul cel mai apropiat primul) */
  place: number;
}

// requests.service.ts: serverul trimite cel mult 20 de lucruri, cel mult 10 de un fel. La capatul listei,
// „nu e in lista” nu mai inseamna „nu mai e nimic de facut”.
const ACTIONS_MAX = 20;
const SAME_KIND_MAX = 10;
const LAST = Number.MAX_SAFE_INTEGER;

const CLIENT_KINDS: Partial<Record<DashboardActionKind, RequestStatus>> = {
  OFFERS_TO_REVIEW: 'OFFERS_RECEIVED',
  DELIVERY_TO_CONFIRM: 'DELIVERED_BY_COMPANY',
  CLARIFICATION_TO_ANSWER: 'CLAIMED_PARTIAL',
  REQUEST_EXPIRING: 'IN_MARKETPLACE',
};

const line = (key: string, values?: Words['values'], date?: string): Words => ({ key: `Requests.next.line.${key}`, values, date });

// motivele firmei care au propozitia lor (Fulfillment.clientSummary.reported)
const COMPANY_REASONS: ReadonlySet<string> = new Set(['CLIENT_UNRESPONSIVE', 'MUTUAL_CANCEL_REQUEST']);

function standingOf(
  r: ListedRequest,
  todo: readonly DashboardActionItemDto[],
  complete: boolean,
  report: OpenReport | undefined,
  now: Date,
): Standing {
  const request = { label: 'Requests.next.cta.view', href: `/requests/${r.id}` };
  const offersHref = `/requests/${r.id}/offers`;
  const go = (label: string) => ({ label, href: offersHref });
  const order = go('Fulfillment.clientSummary.open');
  const company = r.directCompanyName || null;
  // Firmele care au preluat-o au plecat; se citeste doar cand cererea nu e la nicio firma (in piata sau expirata). Un raspuns
  // mai vechi al serverului nu o spune: atunci o arata doar o oferta primita, fiindca cine a trimis-o nu mai lucreaza la ea
  const left = r.companiesLeft ?? r.quotesCount > 0;

  const offers = todo.find((a) => a.kind === 'OFFERS_TO_REVIEW');
  const delivery = todo.find((a) => a.kind === 'DELIVERY_TO_CONFIRM');
  const question = todo.find((a) => a.kind === 'CLARIFICATION_TO_ANSWER');
  const expiring = todo.find((a) => a.kind === 'REQUEST_EXPIRING');
  const asked = question ? line('QUESTION', { n: question.count ?? 1 }) : null;

  const quiet = {
    turn: false,
    things: 0,
    tone: CLIENT_TONE[r.status] ?? 'waiting',
    pill: r.status,
    deadline: null,
    also: null,
    group: 'open',
  } as const;
  const turn = { ...quiet, turn: true, things: 1, tone: 'turn', pill: 'yourTurn', group: 'todo' } as const;
  const answer = (words: Words): Standing => ({ ...turn, line: words, cta: go('Requests.next.cta.answer') });
  const reported = (): Standing =>
    report?.openedBy === 'COMPANY' && !report.response
      ? answer({ key: `Fulfillment.clientSummary.reported.${COMPANY_REASONS.has(report.reason) ? report.reason : 'OTHER'}` })
      : { ...quiet, tone: 'problem', pill: 'problem', line: line('PROBLEM'), cta: order };
  const offersExpired = (): Standing => ({
    ...quiet,
    group: 'todo',
    line: line('OFFERS_EXPIRED', { n: r.quotesCount }),
    cta: go(r.quotesCount === 1 ? 'Requests.next.cta.viewOffer' : 'Requests.next.cta.viewOffers'),
  });

  switch (r.status) {
    case 'DRAFT':
      return { ...quiet, group: 'todo', line: line('DRAFT'), cta: request };

    case 'IN_MARKETPLACE': {
      const until = r.expiresAt && Date.parse(r.expiresAt) > now.getTime() ? r.expiresAt : null;
      return {
        ...quiet,
        // „Disponibilă firmelor” doar pe pagina cererii, unde serverul spune si daca vreo firma lucreaza in zona ei
        ...(expiring ? { pill: 'expiring' as const, mark: 'clock' as const } : { pill: company ? ('sentToOne' as const) : ('published' as const) }),
        // firma aceea a plecat: cererea nu asteapta pe nimeni pana nu o trimite clientul la toate
        ...(company && left ? { group: 'todo' as const } : {}),
        line: company
          ? line(left ? 'DIRECT_LEFT' : 'IN_MARKETPLACE_DIRECT', { company })
          : until
            ? line('IN_MARKETPLACE_DATED', undefined, until)
            : line('IN_MARKETPLACE'),
        // cu data in propozitie, „expiră în 2 zile” ar spune acelasi lucru a doua oara
        deadline: company && expiring?.dueAt ? { kind: 'expires', at: expiring.dueAt } : null,
        cta: request,
      };
    }

    case 'CLAIMED_PARTIAL':
    case 'CLAIMED_FULL':
      if (asked) return answer(asked);
      return {
        ...quiet,
        line: company ? line('CLAIMED_DIRECT', { company }) : line(r.status, { c: r.activeClaims }),
        cta: go(r.activeClaims === 1 ? 'Quotes.compare.openChat' : 'Requests.cardOpenConversations'),
      };

    case 'OFFERS_RECEIVED': {
      if (offers || !complete) {
        const n = offers?.count ?? 0;
        return {
          ...turn,
          things: asked ? 2 : 1,
          line: line('OFFERS_RECEIVED', { n }),
          also: asked,
          cta: go(n === 1 ? 'Requests.next.cta.viewOffer' : 'Requests.next.cta.compare'),
        };
      }
      return asked ? answer(asked) : offersExpired();
    }

    // statusul nu spune cine raspunde acum: fara „E rândul tău” si fara numar, dar ofertele raman la un buton distanta
    case 'NEGOTIATION': {
      if (asked) return answer(asked);
      if (!offers && complete) return offersExpired();
      const n = offers?.count ?? 0;
      return {
        ...quiet,
        group: 'todo',
        line: line('NEGOTIATION'),
        cta: go(n === 1 ? 'Requests.next.cta.viewOffer' : n > 1 ? 'Requests.next.cta.compare' : 'Requests.next.cta.viewOffers'),
      };
    }

    case 'ACCEPTED':
    case 'IN_EXECUTION':
      if (report) return reported();
      // intrebarea firmei alese, ramasa de dinaintea ofertei: pagina comenzii o cere pana la livrare
      return asked ? answer(asked) : { ...quiet, line: line(r.status), cta: order };
    case 'DISPUTED':
      return { ...quiet, line: line('DISPUTED'), cta: order };

    case 'DELIVERED_BY_COMPANY':
      // dupa livrare raportul firmei doar se citeste (order-case.tsx): clientul are de confirmat livrarea, nu de raspuns.
      // Raportul lui, sau unul pe care inca nu l-am citit, e la echipa
      if (report?.openedBy === 'CLIENT' || (!report && delivery && !delivery.dueAt)) return reported();
      return {
        ...turn,
        line: line('DELIVERED_BY_COMPANY'),
        deadline: delivery?.dueAt ? { kind: 'autoConfirm', at: delivery.dueAt } : null,
        cta: go('Requests.next.cta.confirmDelivery'),
      };

    case 'COMPLETED':
      return { ...quiet, group: 'closed', line: line('COMPLETED'), cta: order };
    case 'CANCELLED':
      return { ...quiet, group: 'closed', mark: 'stopped', line: line('CANCELLED'), cta: order };
    case 'EXPIRED':
      return {
        ...quiet,
        group: 'closed',
        // „nu a preluat-o la timp” doar daca nu a preluat-o nimeni
        line: company ? line(left ? 'DIRECT_LEFT' : 'EXPIRED_DIRECT', { company }) : line(left ? 'EXPIRED_LEFT' : 'EXPIRED'),
        cta: request,
      };
  }
}

// Un lucru de facut la o cerere care inca nu e in lista (cele doua raspunsuri vin separat) se arata cu titlul lui si o
// coperta generala. Doar la cerere (`unlisted`): dupa o stergere, lista e noua si lucrurile de facut sunt cele vechi.
function ghost(a: DashboardActionItemDto, status: RequestStatus): ListedRequest {
  return {
    id: a.requestId,
    status,
    title: a.title,
    city: '',
    publishedAt: null,
    expiresAt: a.kind === 'REQUEST_EXPIRING' ? a.dueAt : null,
    createdAt: '',
    roomTypes: [],
    activeClaims: 0,
    quotesCount: a.kind === 'OFFERS_TO_REVIEW' ? (a.count ?? 0) : 0,
  };
}

/**
 * `actions` = lista serverului; null / undefined = nu o avem (nu s-a incarcat), deci vorbeste statusul, fara numere.
 * `reports` = rapoartele deschise, pe cerere (useOpenReports).
 * `unlisted` = arata si lucrurile de facut la cereri care nu sunt in `requests` (vezi ghost).
 */
export function requestStandings(
  requests: readonly ListedRequest[],
  actions: readonly DashboardActionItemDto[] | null | undefined,
  { reports, unlisted = false, now = new Date() }: { reports?: ReadonlyMap<string, OpenReport>; unlisted?: boolean; now?: Date } = {},
): StandingItem[] {
  const complete =
    !!actions && actions.length < ACTIONS_MAX && actions.filter((a) => a.kind === 'OFFERS_TO_REVIEW').length < SAME_KIND_MAX;
  const todo = new Map<string, { place: number; actions: DashboardActionItemDto[] }>();
  const known = new Set(requests.map((r) => r.id));
  const all = [...requests];
  actions?.forEach((a, place) => {
    const status = CLIENT_KINDS[a.kind];
    if (!status) return;
    const mine = todo.get(a.requestId);
    if (mine) mine.actions.push(a);
    else todo.set(a.requestId, { place, actions: [a] });
    if (unlisted && !known.has(a.requestId)) {
      known.add(a.requestId);
      all.push(ghost(a, status));
    }
  });
  return all
    .map((request) => {
      const mine = todo.get(request.id);
      return { request, place: mine?.place ?? LAST, standing: standingOf(request, mine?.actions ?? [], complete, reports?.get(request.id), now) };
    })
    .sort(byAttention);
}

const GROUP = { todo: 0, open: 1, closed: 2 } as const;
const stamp = (r: ListedRequest) => Date.parse(r.publishedAt ?? r.createdAt) || 0;

export const byNewest = (a: StandingItem, b: StandingItem): number => stamp(b.request) - stamp(a.request);

/** intai ce il asteapta pe client (termenul cel mai apropiat primul), apoi cele in desfasurare, la urma cele incheiate */
export const byAttention = (a: StandingItem, b: StandingItem): number =>
  GROUP[a.standing.group] - GROUP[b.standing.group] ||
  Number(b.standing.turn) - Number(a.standing.turn) ||
  a.place - b.place ||
  byNewest(a, b);

// fara nimic de facut: intai mobila care se face, apoi cererile care asteapta, la urma cele incheiate
const CALM_ORDER: Record<RequestStatus, number> = {
  ACCEPTED: 0,
  IN_EXECUTION: 0,
  DELIVERED_BY_COMPANY: 0,
  CLAIMED_PARTIAL: 1,
  CLAIMED_FULL: 1,
  OFFERS_RECEIVED: 1,
  NEGOTIATION: 1,
  IN_MARKETPLACE: 2,
  DISPUTED: 3,
  EXPIRED: 4,
  COMPLETED: 5,
  CANCELLED: 6,
  DRAFT: 7,
};

/**
 * Cererea din cardul mare de acasa: ce are clientul de facut → mesaje necitite → oferte la care mai e ceva de vazut
 * → termen apropiat → dupa stadiu. `unread` = mesajele necitite pe cerere.
 */
export function pickFocus(items: readonly StandingItem[], unread: ReadonlyMap<string, number> = new Map()): StandingItem | null {
  const sorted = [...items].sort(byAttention);
  return (
    sorted.find((x) => x.standing.turn) ??
    sorted.find((x) => x.standing.group !== 'closed' && (unread.get(x.request.id) ?? 0) > 0) ??
    sorted.find((x) => x.standing.group === 'todo') ??
    sorted.find((x) => x.standing.pill === 'expiring') ??
    sorted.sort((a, b) => CALM_ORDER[a.request.status] - CALM_ORDER[b.request.status] || byNewest(a, b))[0] ??
    null
  );
}

/** Textele unei cereri, in limba paginii */
export function useStandingWords() {
  const t = useTranslations();
  const dayMonth = useDayMonth();
  const relative = useRelativeTime();
  const say = ({ key, values, date }: Words) => t(key, { ...values, ...(date ? { date: dayMonth(date) } : {}) });
  return {
    line: (s: Standing) => say(s.line),
    also: (s: Standing) => (s.also ? say(s.also) : null),
    cta: (s: Standing) => t(s.cta.label),
    deadline: (s: Standing) => (s.deadline ? t(`Dashboard.todo.${s.deadline.kind}`, { when: relative(s.deadline.at) }) : null),
  };
}

export function StandingPill({ standing }: { standing: Standing }) {
  const t = useTranslations('Requests.clientStatus');
  return (
    <StatusPill
      tone={standing.tone}
      icon={
        standing.mark === 'clock' ? (
          <Clock aria-hidden />
        ) : standing.mark === 'stopped' ? (
          <Minus aria-hidden strokeWidth={2.5} />
        ) : undefined
      }
    >
      {t(standing.pill)}
    </StatusPill>
  );
}
