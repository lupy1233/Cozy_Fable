import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ChatThreadDto, QuoteDto, RequestDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../../messages/ro.json';
import { ApiError } from '@/lib/api';
import RequestOffersPage from './page';

// Ce se vede pe pagina ofertelor in fiecare stare a cererii; cardul ofertei, conversatia, imaginile si comanda au testele lor.
const Q = ro.Quotes;
const state = vi.hoisted(() => ({
  request: undefined as unknown,
  requestError: null as unknown,
  quotes: [] as unknown[],
  threads: [] as unknown[],
  failed: false,
  order: null as null | { others: { offers: number; unread?: number; render: (go: { offer: () => void; chat: () => void }) => ReactNode } | null; quote: { id: string } | null; offer: ReactNode },
  go: { offer: vi.fn(), chat: vi.fn() },
}));
const query = (data: unknown, error: unknown = null) => ({ data, error, isPending: false, isError: !!error, refetch: vi.fn() });
vi.mock('@/lib/require-auth', () => ({ useRequireAuth: () => ({ status: 'ok' }), RoleOnlyScreen: () => null }));
vi.mock('@/hooks/use-requests', () => ({ useRequest: () => query(state.requestError ? undefined : state.request, state.requestError) }));
vi.mock('@/hooks/use-quotes', () => ({ useRequestQuotes: () => (state.failed ? query(undefined, new Error('x')) : query(state.quotes)) }));
vi.mock('@/hooks/use-chat', () => ({ useThreads: () => query(state.threads) }));
const questions = vi.hoisted(() => ({ isError: false, refetch: vi.fn() }));
vi.mock('@/hooks/use-claims-lifecycle', () => ({ useClientClarifications: () => questions }));
vi.mock('@/hooks/use-socket', () => ({ useRealtimeSync: () => {} }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'r1' }) }));
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href, className }: { children: ReactNode; href: string; className?: string }) => <a href={href} className={className}>{children}</a> }));
vi.mock('@/components/quoting3d/scene-still', () => ({ StillStudio: () => <i data-testid="studio" /> }));
vi.mock('../../../_components/client-clarifications', () => ({ ClientClarifications: ({ only, failureShown }: { only?: string; failureShown?: boolean }) => <div data-testid={`questions-${only ?? 'all'}`} data-failure-shown={failureShown} /> }));
vi.mock('../../../_components/offer-card', () => ({
  OfferCard: (p: { quote: { id: string }; others?: number; hero?: ReactNode; chatButton?: ReactNode; headingLevel?: string }) => (
    <div data-testid="offer" data-quote={p.quote.id} data-others={p.others} data-heading={p.headingLevel}>{p.hero}{p.chatButton}</div>
  ),
}));
vi.mock('../../../_components/chat-panel', () => ({ ChatPanel: (p: { threadId: string; readOnly?: boolean }) => <div data-testid="chat" data-thread={p.threadId} data-readonly={String(!!p.readOnly)} /> }));
vi.mock('../../../_components/offer-picture', () => ({
  OfferHero: ({ quote }: { quote: { id: string } }) => <b data-testid="hero">{quote.id}</b>,
  OfferThumb: ({ quote, rank }: { quote?: { id: string }; rank: number }) => <b data-testid="thumb">{`${quote?.id ?? 'schita'}#${rank}`}</b>,
  FurnitureSketch: () => null,
}));
vi.mock('../../../_components/order-page', async (load) => ({
  ...(await load<typeof import('../../../_components/order-page')>()),
  OrderPage: (p: NonNullable<typeof state.order>) => { state.order = p; return <div data-testid="order">{p.offer}{p.others?.render(state.go)}</div>; },
}));

const thread = (id: string, companyName: string, over: Partial<ChatThreadDto> = {}) =>
  ({ id: `th-${id}`, claimSlotId: `sl-${id}`, requestId: 'r1', companyName, unreadCount: 0, claimStatus: 'OFFER_SENT', readOnly: false, lastMessage: null, createdAt: `2026-12-2${id === 'a' ? 1 : id === 'b' ? 2 : 3}T10:00:00.000Z`, ...over }) as unknown as ChatThreadDto;
const quote = (id: string, total: number, over: Partial<QuoteDto> = {}) =>
  ({
    id: `q-${id}`, claimSlotId: `sl-${id}`, requestId: 'r1', companyName: id, currency: 'RON', status: 'SENT', eurRonRate: 5, eurRonRateDate: null, acceptedVersionId: null, changeRequests: [], consultationInvites: [],
    versions: [{ id: `v-${id}`, version: 1, price: total, priceRon: total, designFee: null, currency: 'RON', total, totalRon: total, totalWithVat: total, vatMode: 'VAT_INCLUDED', vatRatePercent: 21, validUntil: new Date(Date.now() + 9e8).toISOString(), isExpired: false, attachments: [], deliveryTermValue: 6, deliveryTermUnit: 'WEEKS', deliveryWorkingDays: 30, deliveryDate: null, warrantyMonths: 24, includesTransport: true, includesAssembly: true, designIncludes: null }],
    ...over,
  }) as unknown as QuoteDto;
const request = (over: Partial<RequestDto> = {}) =>
  ({ id: 'r1', status: 'OFFERS_RECEIVED', title: 'Bucătărie cu insulă', city: 'Cluj-Napoca', rooms: [{ id: 'room', roomType: 'KITCHEN' }], attachments: [], publishedAt: '2026-12-20T10:00:00.000Z', includesPaidDesign: false, directCompany: null, ...over }) as unknown as RequestDto;
const show = () => render(<NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><RequestOffersPage /></NextIntlClientProvider>);
const place = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('pagina ofertelor', () => {
  beforeEach(() => {
    Object.assign(state, {
      request: request(), requestError: null, failed: false, order: null,
      quotes: [quote('a', 28900), quote('b', 29766), quote('c', 30200)],
      threads: [thread('c', 'Gama'), thread('a', 'Alfa'), thread('b', 'Beta', { unreadCount: 2 }), thread('x', 'Alta cerere', { requestId: 'r2' })],
    });
    state.go.offer.mockClear();
    state.go.chat.mockClear();
  });

  it('trei oferte: intrebarea, comparatia in ordinea preluarii, firmele cu suma lor, oferta deschisa langa conversatie, raspunsurile vechi', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: Q.offersTitle })).toBeInTheDocument();
    expect(screen.getByText('Bucătărie cu insulă, Cluj-Napoca')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: ro.Requests.journey.label })).toHaveTextContent('3 oferte');
    expect(screen.getAllByTestId('thumb').map((e) => e.textContent)).toEqual(['q-a#1', 'q-b#2', 'q-c#3']);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent?.replace(/\s+/g, ' '))).toEqual(['Alfa28.900 lei· Ofertă primită', 'Beta22 mesaje noi29.766 lei· Ofertă primită', 'Gama30.200 lei· Ofertă primită']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    const opened = screen.getByRole('region', { name: Q.offerFrom.replace('{company}', 'Alfa') });
    expect(within(opened).getByTestId('offer')).toHaveAttribute('data-others', '2');
    expect(within(opened).getByTestId('hero')).toHaveTextContent('q-a');
    expect(screen.getAllByTestId('chat')).toHaveLength(1);
    expect(screen.getByTestId('chat')).toHaveAttribute('data-thread', 'th-a');
    // ordinea: ce asteapta raspuns, comparatia, oferta, istoricul
    expect(place(screen.getByTestId('questions-pending'), screen.getByRole('table'))).toBe(true);
    expect(place(screen.getByRole('table'), opened)).toBe(true);
    expect(place(opened, screen.getByTestId('questions-answered'))).toBe(true);
    expect(screen.getAllByTestId('studio')).toHaveLength(1);
  });

  it('din comparatie si din randul firmelor se deschide alta oferta, cu conversatia ei', () => {
    Element.prototype.scrollIntoView = vi.fn();
    show();
    fireEvent.click(screen.getAllByRole('button', { name: Q.compare.openAndChoose })[0]);
    expect(screen.getByTestId('offer')).toHaveAttribute('data-quote', 'q-b');
    expect(screen.getByTestId('chat')).toHaveAttribute('data-thread', 'th-b');
    fireEvent.click(screen.getByRole('tab', { name: /Gama/ }));
    expect(screen.getByTestId('offer')).toHaveAttribute('data-quote', 'q-c');
  });

  it('oferta expirata: randul firmelor o spune, in locul sumei', () => {
    const late = quote('b', 29766);
    state.quotes = [quote('a', 28900), { ...late, versions: late.versions.map((v) => ({ ...v, isExpired: true })) }, quote('c', 30200, { status: 'EXPIRED' })];
    show();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent?.replace(/\s+/g, ' '))).toEqual(['Alfa28.900 lei· Ofertă primită', `Beta22 mesaje noi${Q.expired}`, `Gama${Q.expired}`]);
  });

  it('o singura firma: oferta ei direct, fara comparatie si fara randul firmelor', () => {
    state.threads = [thread('b', 'Beta')];
    state.quotes = [quote('b', 29766)];
    show();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(screen.getByTestId('offer')).toHaveAttribute('data-others', '0');
  });

  it('firma care inca nu a trimis oferta: spune asta, iar conversatia sta deschisa si pe telefon', () => {
    state.threads = [thread('a', 'Alfa', { claimStatus: 'ACTIVE' }), thread('b', 'Beta', { claimStatus: 'ACTIVE' })];
    state.quotes = [];
    state.request = request({ status: 'CLAIMED_PARTIAL' });
    show();
    expect(screen.getByText(Q.noOfferYet.replace('{company}', 'Alfa'))).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['AlfaÎn discuție', 'BetaÎn discuție']);
    expect(screen.getByLabelText(Q.conversationWith.replace('{company}', 'Alfa')).className).not.toMatch(/max-lg:hidden/);
    expect(screen.queryByRole('button', { name: /Mesaje/ })).toBeNull();
  });

  it.each([
    ['in piata', request({ status: 'IN_MARKETPLACE' }), Q.noThreads, true],
    ['trimisa unei singure firme', request({ status: 'IN_MARKETPLACE', directCompany: { companyName: 'Firma Mea' } as never }), Q.noThreadsDirect.replace('{company}', 'Firma Mea'), true],
    ['expirata', request({ status: 'EXPIRED' }), Q.noThreadsExpired, false],
  ])('nicio firma (%s): textul adevarat si drumul spre cerere', (_name, r, text, journey) => {
    state.request = r;
    state.threads = [];
    state.quotes = [];
    show();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: Q.openRequest })).toHaveAttribute('href', '/requests/r1');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(!!screen.queryByRole('list', { name: ro.Requests.journey.label })).toBe(journey);
  });

  it('datele nu s-au incarcat: spune asta, nu „nicio firma”', () => {
    state.failed = true;
    state.threads = [];
    show();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(Q.noThreads)).toBeNull();
  });

  it('cererea nu s-a incarcat (eroare de server): pagina o spune, nu arata doar ofertele ca si cum ar fi totul', () => {
    state.requestError = new ApiError('INTERNAL_ERROR', 500, '');
    show();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ro.Access.requestNotYours })).toBeNull();
    expect(screen.getByTestId('offer')).toBeInTheDocument();
  });

  it('cererea altcuiva: ecranul cunoscut, cu drumul spre cererile mele', () => {
    state.requestError = new ApiError('NOT_FOUND', 404, '');
    show();
    expect(screen.getByRole('heading', { level: 1, name: ro.Access.requestNotYours })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: ro.Requests.myRequests })).toHaveAttribute('href', '/requests');
  });

  it('dupa acceptare: comanda; celelalte oferte raman de citit, iar cea aleasa duce la blocul ei', () => {
    state.request = request({ status: 'IN_EXECUTION' });
    state.quotes = [quote('a', 28900, { status: 'SUPERSEDED' }), quote('b', 29766, { status: 'ACCEPTED' }), quote('c', 30200, { status: 'SUPERSEDED' })];
    state.threads = [thread('a', 'Alfa', { readOnly: true }), thread('b', 'Beta'), thread('c', 'Gama', { readOnly: true })];
    show();
    expect(state.order?.quote?.id).toBe('q-b');
    expect(state.order?.others?.offers).toBe(3);
    // in randul firmelor nu mai apare cea aleasa
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['AlfaConversație închisă', 'GamaConversație închisă']);
    // titlurile coboara: pagina comenzii are titlul ei
    expect(screen.getByRole('heading', { name: Q.compare.title }).tagName).toBe('H3');
    const table = screen.getByRole('table');
    fireEvent.click(within(within(table).getByText(Q.compare.details).closest('tr')!).getAllByRole('button')[1]);
    expect(state.go.offer).toHaveBeenCalledTimes(1);
  });

  it('dupa acceptare, mesajele noi ale firmelor nealese ajung pe pliul lor; ale firmei alese au semnul lor, sus', () => {
    state.request = request({ status: 'ACCEPTED' });
    state.quotes = [quote('a', 28900, { status: 'SUPERSEDED' }), quote('b', 29766, { status: 'ACCEPTED' }), quote('c', 30200, { status: 'SUPERSEDED' })];
    state.threads = [thread('a', 'Alfa', { readOnly: true, unreadCount: 1 }), thread('b', 'Beta', { unreadCount: 5 }), thread('c', 'Gama', { readOnly: true, unreadCount: 2 }), thread('x', 'Alta cerere', { requestId: 'r2', unreadCount: 7 })];
    show();
    expect(state.order?.others?.unread).toBe(3);
  });
});

describe('pagina ofertelor: firmele care lucreaza si „Reîncearcă”', () => {
  beforeEach(() => {
    Object.assign(state, {
      request: request(), requestError: null, failed: false, order: null,
      quotes: [quote('a', 28900), quote('b', 29766)],
      threads: [thread('a', 'Alfa'), thread('b', 'Beta', { readOnly: true })],
    });
  });

  it('firma care a incheiat negocierea online (conversatie inchisa, oferta ramasa) se numara ca firma care lucreaza', () => {
    show();
    expect(screen.getByTestId('offer')).toHaveAttribute('data-quote', 'q-a');
    expect(screen.getByTestId('offer')).toHaveAttribute('data-others', '1');
    expect(screen.getByRole('list', { name: ro.Requests.journey.label })).toHaveTextContent('2 firme');
  });

  it('„Reîncearcă” citeste din nou si intrebarile, doar cand nici ele nu s-au incarcat', () => {
    state.failed = true;
    questions.refetch.mockClear();
    const { unmount } = show();
    fireEvent.click(screen.getByRole('button', { name: ro.Common.loadState.retry }));
    expect(questions.refetch).not.toHaveBeenCalled();
    unmount();
    questions.isError = true;
    show();
    fireEvent.click(screen.getByRole('button', { name: ro.Common.loadState.retry }));
    questions.isError = false;
    expect(questions.refetch).toHaveBeenCalledOnce();
  });
});
