import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  sortDashboardActions,
  type AuthUser,
  type ChatThreadDto,
  type DashboardActionItemDto,
  type ProjectCaseDto,
  type RequestDraftListItemDto,
  type RequestListItemDto,
  type RequestStatus,
} from '@marketplace/shared';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { ClientHome } from './client-home';

// „Acasă” a clientului, cu hook-urile adevarate; doar `fetch` e simulat. Ce se verifica: cererea din cardul mare, un singur
// buton plin, si ca pagina nu spune nimic ce nu stie („nu ai nimic de făcut”, „cont nou”) cand un raspuns lipseste.

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const USER = { id: 'u1', role: 'CLIENT', name: 'Ana Popa', email: 'ana@demo.ro' } as AuthUser;

const request = (id: string, status: RequestStatus, over: Partial<RequestListItemDto> = {}) =>
  ({
    id,
    status,
    title: `Cererea ${id}`,
    city: 'Cluj-Napoca',
    county: 'Cluj',
    publishedAt: at(-5),
    expiresAt: at(25),
    createdAt: at(-6),
    roomTypes: ['KITCHEN'],
    activeClaims: 1,
    quotesCount: 0,
    directCompanyName: null,
    ...over,
  }) as RequestListItemDto;
const action = (kind: DashboardActionItemDto['kind'], requestId: string, over: Partial<DashboardActionItemDto> = {}): DashboardActionItemDto => ({
  kind,
  requestId,
  claimSlotId: null,
  title: `Cererea ${requestId}`,
  count: null,
  dueAt: null,
  ...over,
});
const thread = (requestId: string, unreadCount: number) =>
  ({ id: `t-${requestId}`, requestId, companyName: 'Beta Interior', unreadCount, claimSlotId: 'c', lastMessage: null }) as unknown as ChatThreadDto;
const draft = (id: string, days: number, title = `Ciorna ${id}`): RequestDraftListItemDto => ({
  id,
  title,
  city: 'Cluj-Napoca',
  roomTypes: ['BATHROOM'],
  createdAt: at(days),
  updatedAt: at(days),
});

interface Server {
  requests: RequestListItemDto[];
  actions: DashboardActionItemDto[];
  threads: ChatThreadDto[];
  drafts: RequestDraftListItemDto[];
  order: unknown;
  review: unknown;
  /** raportul deschis al comenzii in lucru */
  report: Partial<ProjectCaseDto> | null;
  /** cai care raspund cu eroare / care nu raspund deloc / care raspund mai tarziu */
  fail: string[];
  hang: string[];
  slow: string[];
}
let server: Server;
const EMPTY: Server = { requests: [], actions: [], threads: [], drafts: [], order: null, review: null, report: null, fail: [], hang: [], slow: [] };

function mockFetch() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = String(input).replace(/^.*\/api\/v1/, '').split('?')[0];
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (server.hang.includes(path)) return new Promise<Response>(() => {});
    if (server.slow.includes(path)) await new Promise((r) => setTimeout(r, 40));
    if (server.fail.includes(path)) return json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 500);
    if (path === '/requests') return json(server.requests);
    // ordinea adevarata a serverului: termenul cel mai apropiat primul, fara termen la urma
    if (path === '/requests/dashboard-stats') return json({ actions: sortDashboardActions(server.actions) });
    if (path === '/requests/my-drafts') return json(server.drafts);
    if (path === '/chat/threads') return json(server.threads);
    if (path.endsWith('/fulfillment')) return json(server.order);
    if (path.endsWith('/review')) return json(server.review);
    if (path.endsWith('/project-case')) return json(server.report && { ...server.report, requestId: path.split('/')[2] });
    if (path === '/inspiration') return json([]);
    return json({ error: { code: 'NOT_FOUND', message: path } }, 404);
  });
}

function open(over: Partial<Server>, { locale = 'ro', user = USER, retry = 0 }: { locale?: 'ro' | 'en'; user?: AuthUser; retry?: number } = {}) {
  server = { ...EMPTY, ...over };
  mockFetch();
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry, retryDelay: 60_000, refetchOnWindowFocus: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        <ClientHome user={user} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
/** cardul mare: titlul cererii + butonul lui */
const card = async (title: string) => (await screen.findByRole('heading', { level: 2, name: title })).closest('section')!;
const NOTHING_TO_DO = /^Nu ai nimic de făcut acum\./;
const walnut = (root: HTMLElement) => [...root.querySelectorAll('a, button')].filter((x) => /\bbg-walnut\b/.test(x.className));

// cardul ciornei se incarca separat: compilat dinainte, ca testul sa nu depinda de cat de ocupat e calculatorul
beforeAll(async () => void (await import('./saved-draft-card')), 60_000);
beforeEach(() => localStorage.clear());

describe('cardul mare', () => {
  it('oferte de comparat trec inaintea unei cereri care expira curand; un singur buton plin pe pagina', async () => {
    const { container } = open({
      requests: [request('hol', 'IN_MARKETPLACE', { roomTypes: ['HALLWAY'], expiresAt: at(1.5) }), request('buc', 'OFFERS_RECEIVED', { quotesCount: 3 })],
      actions: [action('REQUEST_EXPIRING', 'hol', { dueAt: at(1.5) }), action('OFFERS_TO_REVIEW', 'buc', { count: 3 })],
    });
    const focus = await card('Cererea buc');
    expect(within(focus).getByText('E rândul tău')).toBeInTheDocument();
    expect(within(focus).getByText('Ai 3 oferte de comparat.')).toBeInTheDocument();
    expect(within(focus).getByRole('link', { name: 'Compară ofertele' })).toHaveAttribute('href', '/requests/buc/offers');
    expect(within(focus).getByRole('link', { name: 'Cererea buc' })).toHaveAttribute('href', '/requests/buc');
    expect(screen.getByRole('heading', { level: 1, name: 'Bună, Ana' })).toBeInTheDocument();
    expect(screen.getByText('Ai un lucru de făcut.')).toBeInTheDocument();
    expect(walnut(container).map((x) => x.textContent)).toEqual(['Compară ofertele']);

    // cealalta cerere sta sub el, cu starea ei adevarata
    const other = within(screen.getByRole('region', { name: 'Celelalte cereri' })).getByRole('article', { name: 'Cererea hol' });
    expect(within(other).getByText('Expiră curând')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Toate cererile (2)' })).toHaveAttribute('href', '/requests');
    // are ceva de ales si alte cereri de urmarit: fara idei in plus
    expect(screen.queryByRole('region', { name: 'Cât aștepți' })).toBeNull();
  });

  it('livrare: termenul e si in salut; intrebarea si mesajele aceleiasi cereri stau in card', async () => {
    open({
      requests: [request('baie', 'DELIVERED_BY_COMPANY'), request('buc', 'OFFERS_RECEIVED', { quotesCount: 2 })],
      actions: [
        action('DELIVERY_TO_CONFIRM', 'baie', { dueAt: at(3.5) }),
        action('OFFERS_TO_REVIEW', 'buc', { count: 2 }),
        action('CLARIFICATION_TO_ANSWER', 'buc', { count: 1 }),
      ],
      threads: [thread('baie', 2), thread('buc', 0)],
    });
    const focus = await card('Cererea baie');
    expect(screen.getByText('Ai 3 lucruri de făcut. Cel mai apropiat termen este în 3 zile.')).toBeInTheDocument();
    expect(within(focus).getByText('se confirmă automat în 3 zile')).toBeInTheDocument();
    expect(await within(focus).findByRole('link', { name: 'Beta Interior ți-a scris: 2 mesaje noi' })).toHaveAttribute('href', '/requests/baie/offers');
    // a doua cerere are doua lucruri de facut: butonul pentru oferte, aici doar pe card
    const other = screen.getByRole('article', { name: 'Cererea buc' });
    expect(within(other).getByRole('link', { name: 'Compară ofertele' })).toBeInTheDocument();
  });

  it('in lucru: numele firmei si ce urmeaza vin din comanda; butonul nu e plin, nu are nimic de facut', async () => {
    const { container } = open({
      requests: [request('liv', 'ACCEPTED', { roomTypes: ['LIVING'] })],
      order: {
        requestId: 'liv',
        acceptedAt: at(-20),
        company: { name: 'Alfa Mobilier' },
        stages: [
          { stage: 'MEASUREMENTS', done: true },
          { stage: 'CONTRACT', done: true },
          { stage: 'PRODUCTION', done: false },
          { stage: 'INSTALLATION', done: false },
        ],
      },
    });
    expect(await screen.findByText('Alfa Mobilier lucrează la mobila ta.')).toBeInTheDocument();
    expect(screen.getByText('Urmează producția.')).toBeInTheDocument();
    expect(screen.getByText('Nu ai nimic de făcut acum. Te anunțăm când apare ceva.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vezi comanda' })).toHaveAttribute('href', '/requests/liv/offers');
    expect(walnut(container)).toEqual([]);
    expect(screen.getByRole('region', { name: 'Cât aștepți' })).toBeInTheDocument();
  });

  it('in lucru, dar firma cere un raspuns: nu mai spune „nimic de făcut”', async () => {
    const work = { requests: [request('liv', 'IN_EXECUTION')], order: { acceptedAt: at(-20), company: { name: 'Alfa Mobilier' }, stages: [] } };
    const { container, unmount } = open({ ...work, report: { status: 'OPEN', openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE', response: null } });
    expect(await screen.findByText(ro.Fulfillment.clientSummary.reported.CLIENT_UNRESPONSIVE)).toBeInTheDocument();
    expect(screen.getByText('Ai un lucru de făcut.')).toBeInTheDocument();
    expect(walnut(container).map((x) => x.textContent)).toEqual(['Răspunde']);
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
    unmount();

    // raportul clientului: il citeste echipa, iar un raport inchis nu mai schimba nimic
    const mine = open({ ...work, report: { status: 'OPEN', openedBy: 'CLIENT', reason: 'FIRM_UNRESPONSIVE', response: null } });
    expect(await screen.findByText('Problemă raportată')).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
    mine.unmount();
    open({ ...work, report: { status: 'DISMISSED', openedBy: 'COMPANY', reason: 'OTHER', response: null } });
    expect(await screen.findByText(NOTHING_TO_DO)).toBeInTheDocument();
    expect(screen.getByText('Alfa Mobilier lucrează la mobila ta.')).toBeInTheDocument();
  });

  it('raportul nu se poate citi: nu afirma ca nu are nimic de facut', async () => {
    open({ requests: [request('liv', 'ACCEPTED')], order: { company: { name: 'Alfa Mobilier' }, stages: [] }, fail: ['/requests/liv/project-case'] });
    expect(await screen.findByText('Alfa Mobilier pregătește comanda ta.')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
  });

  it('incheiata: cere recenzia doar daca nu exista', async () => {
    const { unmount } = open({ requests: [request('bir', 'COMPLETED')], order: { stages: [], completedAt: at(-3) }, review: null });
    expect(await screen.findByRole('link', { name: 'Lasă o recenzie' })).toHaveAttribute('href', '/requests/bir/offers');
    // „nimic de făcut” langa un buton plin s-ar contrazice
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
    unmount();

    open({ requests: [request('bir', 'COMPLETED')], order: { stages: [], completedAt: at(-3) }, review: { createdAt: '2026-11-02T10:00:00Z' } });
    expect(await screen.findByText(/^Ai lăsat o recenzie pe 2 noiembrie/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Lasă o recenzie' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Idei pentru casa ta' })).toBeInTheDocument();
  });

  it('anulata: nimic de facut, dar nici de asteptat', async () => {
    open({ requests: [request('anu', 'CANCELLED')] });
    await card('Cererea anu');
    expect(await screen.findByText('Nu ai nimic de făcut acum.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cât aștepți' })).toBeNull();
  });

  it('expirata: fara „nu ai nimic de făcut” si fara drumul cererii', async () => {
    const { container } = open({ requests: [request('dre', 'EXPIRED')] });
    const focus = await card('Cererea dre');
    expect(within(focus).getByText('Nicio firmă nu a preluat-o la timp. Vezi ce poți face.')).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
    expect(container.querySelector('[data-request-journey]')).toBeNull();
  });

  it('un mesaj nou la o cerere care asteapta o aduce sus si o spune in salut', async () => {
    open({
      requests: [request('nou', 'IN_MARKETPLACE', { publishedAt: at(-1) }), request('vechi', 'CLAIMED_PARTIAL')],
      threads: [thread('vechi', 1)],
    });
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Cererea vechi' }).closest('article')).toBeNull());
    expect(screen.getByText('Ai un mesaj nou.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Beta Interior ți-a scris: un mesaj nou' })).toBeInTheDocument();
  });

  it('trimisa unei singure firme, care a plecat: nu „te anunțăm când apare ceva”, ci ce poate face', async () => {
    const direct = (quotesCount: number) => ({ requests: [request('hol', 'IN_MARKETPLACE', { directCompanyName: 'Beta Interior', quotesCount, activeClaims: 0 })] });
    // cat firma inca poate raspunde, propozitia de sus e cea linistita
    const { unmount } = open(direct(0));
    expect(await screen.findByText(NOTHING_TO_DO)).toBeInTheDocument();
    unmount();
    open(direct(1));
    const focus = await card('Cererea hol');
    expect(within(focus).getByText('Beta Interior nu mai lucrează la cerere. O poți trimite la toate firmele.')).toBeInTheDocument();
    expect(within(focus).getByText('Trimisă unei firme')).toBeInTheDocument();
    // acelasi ragaz ca mai sus, ca lipsa ei sa insemne ceva
    await expect(screen.findByText(NOTHING_TO_DO)).rejects.toThrow();
  });

  it.each([
    ['IN_MARKETPLACE', 'Beta Interior', 'Beta Interior nu mai lucrează la cerere. O poți trimite la toate firmele.'],
    ['EXPIRED', 'Beta Interior', 'Beta Interior nu mai lucrează la cerere. O poți trimite la toate firmele.'],
    ['EXPIRED', null, 'Nicio firmă nu mai lucrează la cerere. Vezi ce poți face.'],
  ] as const)('%s, la o singura firma: %s. Preluata, dar termenul a trecut fara oferta: spune ca firma a plecat', async (status, directCompanyName, line) => {
    open({ requests: [request('hol', status, { directCompanyName, quotesCount: 0, activeClaims: 0, companiesLeft: true })] });
    expect(within(await card('Cererea hol')).getByText(line)).toBeInTheDocument();
    await expect(screen.findByText(NOTHING_TO_DO)).rejects.toThrow();
  });

  it('mesajul necitit al unei cereri sterse nu se anunta: nu mai are unde fi deschis', async () => {
    // serverul pastreaza conversatiile unei cereri sterse, cu tot cu numarul de necitite
    open({ requests: [request('hol', 'IN_MARKETPLACE'), request('buc', 'CLAIMED_PARTIAL')], threads: [thread('stearsa', 1)] });
    expect(await screen.findByText(NOTHING_TO_DO)).toBeInTheDocument();
    expect(screen.queryByText(/mesaj/)).toBeNull();
  });

  it('comanda in lucru, cu o intrebare a firmei alese ramasa fara raspuns: o cere, ca pagina comenzii', async () => {
    const { container } = open({
      requests: [request('liv', 'ACCEPTED')],
      actions: [action('CLARIFICATION_TO_ANSWER', 'liv', { count: 1 })],
      order: { acceptedAt: at(-2), company: { name: 'Alfa Mobilier' }, stages: [] },
    });
    const focus = await card('Cererea liv');
    expect(within(focus).getByText('O firmă așteaptă răspunsul tău.')).toBeInTheDocument();
    expect(within(focus).getByRole('link', { name: 'Răspunde' })).toHaveAttribute('href', '/requests/liv/offers');
    expect(screen.getByText('Ai un lucru de făcut.')).toBeInTheDocument();
    expect(walnut(container)).toHaveLength(1);
  });

  it.each([
    ['dau gres si se mai incearca o data', { fail: ['/requests/dashboard-stats'] }],
    ['nu mai vin', { hang: ['/requests/dashboard-stats'] }],
  ])('lucrurile de facut %s: pagina vorbeste dupa status, fara numere', async (_name, broken) => {
    open({ requests: [request('k', 'OFFERS_RECEIVED', { quotesCount: 3 })], ...broken }, { retry: 1 });
    await screen.findByRole('heading', { level: 2, name: 'Cererea k' }, { timeout: 3500 });
    expect(screen.getByText('Compară ofertele primite și alege una.')).toBeInTheDocument();
    expect(screen.queryByText(/lucruri? de făcut/)).toBeNull();
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
  });

  it('cat vin mesajele nu arata alta cerere; un chat care nu raspunde nu tine pagina pe loc', async () => {
    const { container } = open({ requests: [request('nou', 'IN_MARKETPLACE', { publishedAt: at(-1) }), request('vechi', 'CLAIMED_PARTIAL')], hang: ['/chat/threads'] });
    await new Promise((r) => setTimeout(r, 300));
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    await screen.findByRole('heading', { level: 2, name: 'Cererea vechi' }, { timeout: 3000 });
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
  });
});

describe('contul nou si ciornele', () => {
  it('nimic: o intrebare, un buton, camerele din Caietul de idei', async () => {
    const { container } = open({});
    const first = await card('Ce mobilă îți dorești?');
    expect(within(first).getByRole('link', { name: 'Cerere nouă' })).toHaveAttribute('href', '/requests/new');
    expect(walnut(container)).toHaveLength(1);
    expect(screen.getByText('Aici urmărești mobila ta, de la prima idee până la montaj.')).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
    const rooms = within(screen.getByRole('region', { name: 'Caută idei pe camere' })).getAllByRole('listitem');
    expect(rooms).toHaveLength(7);
    expect(within(rooms[0]).getByRole('link', { name: 'Bucătărie' })).toHaveAttribute('href', '/inspiration?type=KITCHEN');
    expect(within(screen.getByRole('region', { name: 'Cum decurge' })).getAllByRole('listitem')).toHaveLength(3);
  });

  it('doar ciorne in cont: cea mai noua e cardul mare, cu un singur buton', async () => {
    const { container } = open({ drafts: [draft('veche', -9), draft('noua', -1)] });
    const main = await card('Ciorna noua');
    expect(within(main).getByRole('button', { name: 'Continuă' })).toBeEnabled();
    expect(within(main).getByRole('link', { name: 'Toate ciornele (2)' })).toHaveAttribute('href', '/requests?tab=drafts');
    expect(walnut(container)).toHaveLength(1);
    expect(screen.queryByText('Ciorna veche')).toBeNull();
    expect(screen.queryByText('Ce mobilă îți dorești?')).toBeNull();
  });

  it('ciorna din acest browser: una singura pe pagina, chiar daca exista si in cont', async () => {
    localStorage.setItem('mm_configurator_v1', JSON.stringify({ state: { roomInstances: [{ localId: 'r', roomType: 'BEDROOM' }], details: {} }, version: 0 }));
    open({ requests: [request('hol', 'IN_MARKETPLACE')], drafts: [draft('noua', -1)] });
    await card('Cererea hol');
    const slim = screen.getByRole('region', { name: 'Ai o cerere începută' });
    expect(within(slim).getByRole('link', { name: 'Continuă' })).toHaveAttribute('href', '/requests/new');
    expect(screen.queryByText('Ciorna noua')).toBeNull();
  });
});

describe('cand un raspuns intarzie sau lipseste', () => {
  it('cat nu stie, scheletul: nici „cont nou”, nici „nimic de făcut”', async () => {
    const { container } = open({ hang: ['/requests/my-drafts'] });
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('Ce mobilă îți dorești?')).toBeNull();
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
  });

  it('fara lista de lucruri de facut: vorbeste statusul, fara numere si fara „nimic de făcut”', async () => {
    const { unmount } = open({ requests: [request('buc', 'OFFERS_RECEIVED', { quotesCount: 3 })], fail: ['/requests/dashboard-stats'] });
    const focus = await card('Cererea buc');
    expect(within(focus).getByText('Compară ofertele primite și alege una.')).toBeInTheDocument();
    expect(screen.queryByText(/de făcut/)).toBeNull();
    unmount();

    // poate o firma asteapta un raspuns: nu stim, deci nu spunem
    open({ requests: [request('dor', 'CLAIMED_PARTIAL')], fail: ['/requests/dashboard-stats'] });
    await card('Cererea dor');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
  });

  it('mesajele, ciornele si ideile lipsesc: pagina ramane intreaga', async () => {
    open({ requests: [request('hol', 'IN_MARKETPLACE')], fail: ['/chat/threads', '/requests/my-drafts', '/inspiration'] });
    await card('Cererea hol');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(NOTHING_TO_DO)).toBeNull();
    expect(screen.getByRole('link', { name: /Caietul de idei/ })).toHaveAttribute('href', '/inspiration');
  });

  it('cererile nu se pot incarca: salutul ramane, eroarea are „Reîncearcă”, contul nu e luat drept nou', async () => {
    open({ actions: [action('OFFERS_TO_REVIEW', 'buc', { count: 2 })], fail: ['/requests'] });
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('button', { name: 'Reîncearcă' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Bună, Ana' })).toBeInTheDocument();
    expect(screen.queryByText('Ce mobilă îți dorești?')).toBeNull();
    expect(screen.queryByText('Aici urmărești mobila ta, de la prima idee până la montaj.')).toBeNull();
    expect(screen.queryByText(/de făcut/)).toBeNull();
  });

  it('cele doua raspunsuri vin separat: cel mai nou are dreptate', async () => {
    const actions = [action('OFFERS_TO_REVIEW', 'noua', { count: 1 })];
    // lucrurile de facut sunt mai noi: cererea exista, dar lista inca nu o stie
    const { unmount } = open({ actions, slow: ['/requests/dashboard-stats'] });
    const focus = await card('Cererea noua');
    expect(within(focus).getByRole('link', { name: 'Vezi oferta' })).toHaveAttribute('href', '/requests/noua/offers');
    unmount();
    // lista e mai noua: cererea tocmai a fost stearsa, deci nu mai apare
    open({ actions, slow: ['/requests'] });
    await card('Ce mobilă îți dorești?');
    expect(screen.queryByText('Cererea noua')).toBeNull();
  });

  it('fara nume: titlul paginii, fara salut; in engleza la fel', async () => {
    const { unmount } = open({}, { user: { ...USER, name: '' } });
    expect(screen.getByRole('heading', { level: 1, name: 'Acasă' })).toBeInTheDocument();
    unmount();
    open({ requests: [request('hol', 'IN_MARKETPLACE')] }, { locale: 'en' });
    expect(await screen.findByText("Nothing to do right now. We'll let you know when something comes up.")).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'While you wait' })).toBeInTheDocument();
  });
});
