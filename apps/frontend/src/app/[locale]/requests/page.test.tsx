import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardActionItemDto, RequestDraftListItemDto, RequestListItemDto, RequestStatus } from '@marketplace/shared';
import ro from '../../../messages/ro.json';
import MyRequestsPage from './page';

// „Cererile mele”: aceeasi ordine si aceleasi cuvinte ca pe „acasă”; filtrele apar doar cand au ce alege.

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => '/requests',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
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
const DRAFT: RequestDraftListItemDto = { id: 'd1', title: 'Ciorna mea', city: '', roomTypes: ['BATHROOM'], createdAt: at(-2), updatedAt: at(-1) };

interface Server {
  requests: RequestListItemDto[];
  actions: DashboardActionItemDto[];
  drafts: RequestDraftListItemDto[];
  /** comenzile la care firma a cerut anularea si asteapta raspunsul */
  reports: string[];
  fail: string[];
  hang: string[];
}

function open(over: Partial<Server>, search = '', retry = 0) {
  const server: Server = { requests: [], actions: [], drafts: [], reports: [], fail: [], hang: [], ...over };
  window.history.replaceState(null, '', `/ro/requests${search}`);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = String(input).replace(/^.*\/api\/v1/, '').split('?')[0];
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (server.hang.includes(path)) return new Promise<Response>(() => {});
    if (server.fail.includes(path)) return json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 500);
    if (path === '/auth/me') return json({ user: { id: 'u1', role: 'CLIENT', name: 'Ana Popa', email: 'ana@demo.ro' } });
    if (path === '/requests') return json(server.requests);
    if (path === '/requests/dashboard-stats') return json({ actions: server.actions });
    if (path === '/requests/my-drafts') return json(server.drafts);
    if (path.endsWith('/project-case')) {
      const requestId = decodeURIComponent(path.split('/')[2]);
      return json(server.reports.includes(requestId) ? { requestId, status: 'OPEN', openedBy: 'COMPANY', reason: 'MUTUAL_CANCEL_REQUEST', response: null } : null);
    }
    return json({ error: { code: 'NOT_FOUND', message: path } }, 404);
  });
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry, retryDelay: 60_000, refetchOnWindowFocus: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <MyRequestsPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const titles = () => screen.getAllByRole('article').map((x) => within(x).getByRole('heading').textContent);
const chip = (name: string | RegExp) => within(screen.getByRole('group', { name: ro.Requests.tabsLabel })).getByRole('button', { name });
const walnut = (root: HTMLElement) => [...root.querySelectorAll('a, button')].filter((x) => /\bbg-walnut\b/.test(x.className) && !x.hasAttribute('aria-pressed'));

const SEVEN = [
  request('expirată', 'EXPIRED', { publishedAt: at(-40) }),
  request('încheiată', 'COMPLETED', { publishedAt: at(-60) }),
  request('în piață', 'IN_MARKETPLACE', { city: 'Florești' }),
  request('la firme', 'CLAIMED_PARTIAL'),
  request('în lucru', 'IN_EXECUTION'),
  request('livrată', 'DELIVERED_BY_COMPANY'),
  request('cu oferte', 'OFFERS_RECEIVED', { publishedAt: at(-1), quotesCount: 2 }),
];
const TODO = [action('DELIVERY_TO_CONFIRM', 'livrată', { dueAt: at(2) }), action('OFFERS_TO_REVIEW', 'cu oferte', { count: 2 }), action('CLARIFICATION_TO_ANSWER', 'la firme', { count: 1 })];

// fila „Ciorne” se incarca separat: compilata dinainte, ca testul sa nu depinda de cat de ocupat e calculatorul
beforeAll(async () => void (await import('./my-drafts-list')), 60_000);
beforeEach(() => localStorage.clear());

describe('Cererile mele', () => {
  it('intai ce il asteapta pe client, la urma cele incheiate; un singur buton plin', async () => {
    const { container } = open({ requests: SEVEN, actions: TODO });
    // lucrurile de facut vin dupa lista: ordinea se asaza cand sosesc
    expect(await screen.findByText('O firmă așteaptă răspunsul tău.')).toBeInTheDocument();
    const order = titles();
    expect(order.slice(0, 3)).toEqual(['Cererea livrată', 'Cererea cu oferte', 'Cererea la firme']);
    expect(order.slice(-2)).toEqual(['Cererea expirată', 'Cererea încheiată']);
    expect(walnut(container).map((x) => x.textContent)).toEqual(['Confirmă livrarea']);
    expect(screen.getByRole('link', { name: 'Cererea cu oferte' })).toHaveAttribute('href', '/requests/cu oferte');
    expect(screen.getByRole('link', { name: 'Compară ofertele' })).toHaveAttribute('href', '/requests/cu oferte/offers');
  });

  it('raportul firmei la o comanda in lucru o aduce prima', async () => {
    open({ requests: [request('nouă', 'IN_MARKETPLACE'), request('în lucru', 'ACCEPTED', { publishedAt: at(-50) })], reports: ['în lucru'] });
    expect(await screen.findByText(ro.Fulfillment.clientSummary.reported.MUTUAL_CANCEL_REQUEST)).toBeInTheDocument();
    expect(titles()).toEqual(['Cererea în lucru', 'Cererea nouă']);
  });

  it('una sau doua cereri: nici filtre, nici cautare', async () => {
    open({ requests: SEVEN.slice(0, 2) });
    await screen.findByRole('article', { name: 'Cererea expirată' });
    expect(screen.queryByRole('group', { name: ro.Requests.tabsLabel })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('doua cereri si o ciorna: doar „Toate” si „Ciorne”', async () => {
    open({ requests: SEVEN.slice(0, 2), drafts: [DRAFT] });
    const chips = await screen.findByRole('group', { name: ro.Requests.tabsLabel });
    expect(within(chips).getAllByRole('button').map((x) => x.textContent)).toEqual(['Toate2', 'Ciorne1']);
    fireEvent.click(chip(/^Ciorne/));
    expect(await screen.findByRole('article', { name: 'Ciorna mea' })).toBeInTheDocument();
  });

  it('filtrele: doar cele care au ceva; alegerea ramane in adresa', async () => {
    open({ requests: SEVEN, actions: TODO });
    await screen.findByRole('article', { name: 'Cererea livrată' });
    fireEvent.click(chip(/^În lucru/));
    expect(titles()).toEqual(expect.arrayContaining(['Cererea în lucru', 'Cererea livrată']));
    expect(titles()).toHaveLength(2);
    expect(window.location.search).toBe('?tab=in_progress');
    fireEvent.click(chip(/^Toate/));
    expect(window.location.search).toBe('');
    expect(titles()).toHaveLength(7);
    expect(screen.queryByRole('button', { name: /^Ciorne/ })).toBeNull();
  });

  it('fila din adresa se deschide direct, scrisa oricum; una goala inseamna „Toate”', async () => {
    const { unmount } = open({ requests: SEVEN }, '?tab=EXPIRED');
    await waitFor(() => expect(titles()).toEqual(['Cererea expirată']));
    expect(window.location.search).toBe('?tab=EXPIRED');
    unmount();
    open({ requests: SEVEN.slice(2) }, '?tab=done');
    await waitFor(() => expect(titles()).toHaveLength(5));
    expect(chip(/^Toate/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('cautarea nu tine cont de diacritice; cand nu gaseste nimic, se poate sterge', async () => {
    open({ requests: SEVEN });
    fireEvent.change(await screen.findByRole('searchbox', { name: ro.Requests.searchLabel }), { target: { value: 'floresti' } });
    expect(titles()).toEqual(['Cererea în piață']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: ro.Requests.searchClear }));
    expect(titles()).toHaveLength(7);
    fireEvent.change(screen.getByRole('combobox', { name: ro.Requests.sortLabel }), { target: { value: 'NEWEST' } });
    expect(titles()[0]).toBe('Cererea cu oferte');
  });

  it('fara nicio cerere, dar cu ciorne: ciornele se vad direct', async () => {
    open({ drafts: [DRAFT] });
    expect(await screen.findByRole('article', { name: 'Ciorna mea' })).toBeInTheDocument();
    expect(chip(/^Ciorne/)).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(ro.Requests.emptyTitle)).toBeNull();
  });

  it('lista goala: un inceput, cu un singur buton', async () => {
    const { container } = open({});
    const card = (await screen.findByRole('heading', { level: 2, name: ro.Requests.emptyTitle })).closest('section')!;
    expect(within(card).getByRole('link', { name: 'Cerere nouă' })).toHaveAttribute('href', '/requests/new');
    expect(walnut(container)).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Cerere nouă' })).toHaveLength(1);
  });

  it.each([
    ['dau gres si se mai incearca o data', { fail: ['/requests/dashboard-stats'] }],
    ['nu mai vin', { hang: ['/requests/dashboard-stats'] }],
  ])('lucrurile de facut %s: lista nu le asteapta la nesfarsit', async (_name, broken) => {
    open({ requests: SEVEN, ...broken }, '', 1);
    expect(await screen.findByText('Compară ofertele primite și alege una.', undefined, { timeout: 3500 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: ro.Requests.myRequests })).toBeInTheDocument();
  });

  it('fara lucrurile de facut, lista vorbeste dupa status; fara lista, eroarea are „Reîncearcă”', async () => {
    const { unmount } = open({ requests: SEVEN, fail: ['/requests/dashboard-stats'] });
    expect(await screen.findByText('Compară ofertele primite și alege una.')).toBeInTheDocument();
    unmount();
    open({ fail: ['/requests'] });
    expect(within(await screen.findByRole('alert')).getByRole('button', { name: 'Reîncearcă' })).toBeInTheDocument();
    expect(screen.queryByText(ro.Requests.emptyTitle)).toBeNull();
  });
});
