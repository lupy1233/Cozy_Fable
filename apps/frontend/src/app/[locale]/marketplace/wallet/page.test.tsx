import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import {
  AI_MESSAGES_BLOCK_REASONS,
  resolvePlanFeatures,
  type AiMessageHistoryItemDto,
  type AiMessagesDto,
  type BillingOrderDto,
  type PlanFeatureKey,
  type SubscriptionPlanDto,
} from '@marketplace/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/toaster';
import { ApiError } from '@/lib/api';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import WalletPage from './page';

// D-OR-41: mesajele AI in Portofel, cu raspunsurile serverului din situatiile hotarate: ce apare, cui si ce nu apare deloc.
const api = vi.hoisted(() => vi.fn());
const address = vi.hoisted(() => ({ query: '' }));
// „Inapoi” in browser: pagina se monteaza dintr-un ascultator pus inaintea celor din pagina (routerul Next)
const router = vi.hoisted(() => {
  const state = { onBack: () => {} };
  window.addEventListener('popstate', () => state.onBack());
  return state;
});
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api }));
vi.mock('@/lib/require-auth', () => ({ useRequireAuth: () => ({ status: 'ok', me: { data: { role: 'COMPANY_USER' } } }), RoleOnlyScreen: () => null }));
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useSearchParams: () => new URLSearchParams(address.query) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/marketplace/wallet',
}));

const T = ro.Billing.aiMessages;
const price = (priceRon: number) => ({ priceRon, vatRate: 21, vatRon: priceRon * 0.21, totalRon: priceRon * 1.21 });
const pack = (messages: number, priceRon: number) => ({ id: `00000000-0000-4000-8000-0000000${messages}`.padEnd(36, '0'), messages, ...price(priceRon) });
const PACKS = [pack(50, 100), pack(150, 250), pack(400, 500)];
const features = (on: Partial<Record<PlanFeatureKey, number | true>>) => ({
  ...resolvePlanFeatures([]),
  ...Object.fromEntries(Object.entries(on).map(([key, v]) => [key, { enabled: true, limit: v === true ? null : v }])),
});
const GOLD = { id: 'gold', tier: 'GOLD', nameRo: 'Gold', nameEn: 'Gold', isFree: false, includedCredits: 10, features: features({ QUOTING_TOOL: true, AI_SKETCH_READS: 30, AI_3D_CHAT: 150 }), ...price(299) } as SubscriptionPlanDto;
const SILVER = { ...GOLD, id: 'silver', tier: 'SILVER', nameRo: 'Silver', nameEn: 'Silver', features: features({}), ...price(199) } as SubscriptionPlanDto;

const ai = (over: Partial<AiMessagesDto> = {}): AiMessagesDto => ({
  balance: 42,
  perUse: { AI_SKETCH_READS: 3, AI_3D_CHAT: 1 },
  periodStart: '2026-12-01',
  plan: [
    { feature: 'AI_SKETCH_READS', enabled: true, limit: 30, used: 12 },
    { feature: 'AI_3D_CHAT', enabled: true, limit: 150, used: 150 },
  ],
  blocked: null,
  packages: PACKS,
  ...over,
});
const off = [
  { feature: 'AI_SKETCH_READS' as const, enabled: false, limit: 0, used: 0 },
  { feature: 'AI_3D_CHAT' as const, enabled: false, limit: 0, used: 0 },
];
// situatiile din contract
const SCENES = {
  pachete: ai(),
  oprit: ai({ balance: 0, packages: [] }),
  'fara-plan': ai({ blocked: 'NO_ACTIVE_SUBSCRIPTION', plan: off }),
  'fara-ai': ai({ balance: 0, blocked: 'PLAN_WITHOUT_AI', plan: off }),
  'fara-cheie': ai({ balance: 0, blocked: 'AI_NOT_CONFIGURED' }),
  'fara abonament': ai({ balance: 0, blocked: 'NO_ACTIVE_SUBSCRIPTION', plan: off }),
};

const move = (over: Partial<AiMessageHistoryItemDto>): AiMessageHistoryItemDto => ({
  id: 'm', createdAt: '2026-12-29T10:15:00.000Z', type: 'USE', amount: 1, feature: 'AI_3D_CHAT', memberName: 'Mihai Test', ...over,
});
const order = (over: Partial<BillingOrderDto> = {}): BillingOrderDto => ({
  id: 'abcdef12-3456-4789-8abc-def012345678', orderType: 'AI_MESSAGE_PACKAGE', status: 'PENDING', planTier: null, credits: null, aiMessages: 150,
  baseAmountRon: 250, vatRate: 21, vatAmountRon: 52.5, totalRon: 302.5, invoiceSeries: null, invoiceNumber: null, invoiceLabel: null,
  paymentSource: null, hasStripeSession: false, createdAt: '2026-12-30T10:00:00.000Z', confirmedAt: null, testMode: false, paymentClaimedAt: null,
  transferExpiresAt: null, ...over,
});

type Answer = unknown | (() => unknown);
function open(over: Record<string, Answer> = {}, { role = 'OWNER', locale = 'ro' }: { role?: 'OWNER' | 'EMPLOYEE'; locale?: 'ro' | 'en' } = {}) {
  const manager = role === 'OWNER';
  const answers: Record<string, Answer> = {
    'GET /companies/me': { id: 'c', myRole: role, permissions: manager ? ['BILLING_MANAGE'] : [] },
    'GET /billing/wallet': { balance: 40, reserved: 0, available: 40 },
    'GET /billing/subscription': { id: 's', planId: 'gold', tier: 'GOLD', status: 'ACTIVE', isTrial: false, expiresAt: '2027-01-19T10:00:00.000Z', daysLeft: 20 },
    'GET /billing/entitlements': null,
    'GET /billing/credit-packages': [{ id: 'k', credits: 10, ...price(100) }],
    'GET /billing/plans': [SILVER, GOLD],
    'GET /billing/payment-instructions': { stripeEnabled: false, stripeMode: null, billingReady: true, vatRate: 21, bankTransfer: null },
    'GET /billing/orders': [],
    'GET /billing/credit-history': { items: [], nextCursor: null },
    'GET /billing/ai-messages': SCENES.pachete,
    'GET /billing/ai-messages/history': { items: [], nextCursor: null },
    'GET /penalties/me': () => Promise.reject(new ApiError('NOT_FOUND', 404, '')),
    ...over,
  };
  api.mockImplementation((path: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${path.split('?')[0]}`;
    if (!(key in answers)) return Promise.reject(new Error(`cerere neasteptata: ${key}`));
    const answer = answers[key];
    return Promise.resolve(typeof answer === 'function' ? (answer as () => unknown)() : answer);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['auth', 'me'], { id: 'u', role: 'COMPANY_USER' });
  const view = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        <WalletPage />
        {/* ca in lib/providers: dupa pagina, deci incepe sa asculte dupa efectele ei */}
        <Toaster />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...view, answers, client };
}
const calls = (key: string) => api.mock.calls.filter(([path, init]) => `${init?.method ?? 'GET'} ${path.split('?')[0]}` === key);
const sections = () => [...document.querySelectorAll('section[id]')].map((s) => s.id);
const menu = () => within(screen.getByRole('navigation', { name: ro.Marketplace.wallet.sectionsNav })).getAllByRole('link').map((a) => a.getAttribute('href'));
const section = () => screen.findByRole('region', { name: T.title });
/** ce era de incarcat s-a incarcat: pachetele de credite (sau abonamentul, la angajat) si raspunsul despre mesajele AI */
const settled = async (client: QueryClient) => {
  await waitFor(() => expect(client.isFetching()).toBe(0));
};

/** sectiunile aduse in vedere, in ordine (jsdom nu stie sa deruleze) */
const scrolled: string[] = [];
beforeEach(() => {
  api.mockReset();
  address.query = '';
  scrolled.length = 0;
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    scrolled.push(this.id);
  };
  window.history.replaceState(null, '', '/ro/marketplace/wallet');
});

describe('Portofel: cand nu e nimic de vandut si nimic in cont, firma nu vede nimic nou', () => {
  it.each(['oprit', 'fara-ai', 'fara-cheie', 'fara abonament'] as const)('%s: fara titlu, fara intrare in meniu, fara loc gol', async (scene) => {
    const { client, container } = open({ 'GET /billing/ai-messages': SCENES[scene] });
    await settled(client);
    expect(calls('GET /billing/ai-messages')).toHaveLength(1);
    expect(sections()).toEqual(['credits', 'history', 'subscription', 'packages', 'orders']);
    expect(menu()).toEqual(['#credits', '#history', '#subscription', '#packages', '#orders']);
    expect(container).not.toHaveTextContent(T.title);
    // istoricul nici nu se cere
    expect(calls('GET /billing/ai-messages/history')).toHaveLength(0);
  });

  it('cat raspunsul nu a venit, la fel: niciun schelet care ar disparea apoi', async () => {
    const { container, client } = open({ 'GET /billing/ai-messages': () => new Promise(() => {}) });
    await waitFor(() => expect(client.isFetching()).toBe(1));
    expect(sections()).toEqual(['credits', 'history', 'subscription', 'packages', 'orders']);
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('raspuns refuzat sau de alta forma (server mai vechi): pagina ramane cum era', async () => {
    for (const answer of [() => Promise.reject(new ApiError('NOT_FOUND', 404, '')), [], undefined]) {
      const { client, unmount } = open({ 'GET /billing/ai-messages': answer });
      await settled(client);
      expect(sections()).toEqual(['credits', 'history', 'subscription', 'packages', 'orders']);
      unmount();
    }
  });
});

describe('Portofel: sectiunea Mesaje AI', () => {
  it('sta dupa pachetele de credite, in pagina si in meniu; soldul, luna din abonament si pachetele, cu pretul unui mesaj', async () => {
    open();
    const s = within(await section());
    expect(s.getByTestId('ai-messages-balance')).toHaveTextContent(/^42$/);
    expect(s.getByText(T.balanceNote)).toBeInTheDocument();
    await waitFor(() => expect(sections()).toEqual(['credits', 'history', 'subscription', 'packages', 'ai-messages', 'orders']));
    expect(menu()).toEqual(['#credits', '#history', '#subscription', '#packages', '#ai-messages', '#orders']);

    expect(s.getByTestId('ai-plan-AI_SKETCH_READS')).toHaveTextContent('18 din 30');
    expect(s.getByTestId('ai-plan-AI_SKETCH_READS')).toHaveTextContent('Când se termină, citirea unei schițe sau propunerea din cerere ia 3 din mesajele cumpărate.');
    expect(s.getByTestId('ai-plan-AI_3D_CHAT')).toHaveTextContent('0 din 150');
    expect(s.getByTestId('ai-plan-AI_3D_CHAT')).toHaveTextContent('S-au terminat. Acum fiecare mesaj trimis ia 1 din mesajele cumpărate.');
    expect(s.getByText('Cele din abonament se refac pe 1 ianuarie.')).toBeInTheDocument();

    const cards = s.getAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(cards[1]).toHaveTextContent('150 de mesaje AI250,00 lei + TVA302,50 lei cu TVA 21%1,67 lei / mesajCumpără');
    expect(s.queryByText(T.whoBuys)).not.toBeInTheDocument();
  });

  it('angajatul vede pachetele, dar fara buton: o propozitie ii spune cine poate cumpara', async () => {
    open({}, { role: 'EMPLOYEE' });
    const s = within(await section());
    expect(await s.findByText(T.whoBuys)).toBeInTheDocument();
    expect(s.getAllByRole('article')).toHaveLength(3);
    expect(s.queryByRole('button', { name: /Cumpără/ })).not.toBeInTheDocument();
    expect(menu()).toEqual(['#credits', '#history', '#subscription', '#ai-messages']);
  });

  it('cat rolul nu se stie, nici buton, nici propozitia pentru angajati', async () => {
    open({ 'GET /companies/me': () => new Promise(() => {}) });
    const s = within(await section());
    expect(s.queryByRole('button', { name: /Cumpără/ })).not.toBeInTheDocument();
    expect(s.queryByText(T.whoBuys)).not.toBeInTheDocument();
  });

  it('fara-plan: soldul asteapta, cu motivul si drumul spre reactivare; nimic de cumparat', async () => {
    open({ 'GET /billing/ai-messages': SCENES['fara-plan'], 'GET /billing/subscription': null });
    const s = within(await section());
    expect(s.getByTestId('ai-messages-balance')).toHaveTextContent('42');
    expect(s.getByText(T.blocked.NO_ACTIVE_SUBSCRIPTION)).toBeInTheDocument();
    expect(await s.findByRole('link', { name: ro.Marketplace.subscriptionStatus.reactivate })).toHaveAttribute('href', '#subscription');
    expect(s.queryByRole('article')).not.toBeInTheDocument();
    expect(s.queryByRole('button')).not.toBeInTheDocument();
    expect(s.queryByText(T.plan)).not.toBeInTheDocument();
  });

  it('istoricul: ce s-a cumparat, folosit si intors, cate 20, cu „Vezi mai multe”; se cere pagina urmatoare', async () => {
    const pages = [
      {
        items: [
          move({ id: 'a' }),
          move({ id: 'b', type: 'REFUND', amount: 3, feature: 'AI_SKETCH_READS', memberName: null }),
          move({ id: 'c', type: 'PURCHASE', amount: 50, feature: null, memberName: null }),
        ],
        nextCursor: 'c',
      },
      { items: [move({ id: 'd', amount: 3, feature: 'AI_SKETCH_READS' })], nextCursor: null },
    ];
    open({ 'GET /billing/ai-messages/history': () => pages.shift() });
    const s = within(await section());
    const rows = await s.findAllByTestId('ai-message-history-row');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Mesaj în chatul 3D29 dec. 2026, 12:15 · Mihai Test-1 mesaj',
      'Dat înapoi: fără rezultatCitirea unei schițe sau propunerea din cerere29 dec. 2026, 12:15+3 mesaje',
      'Pachet cumpărat29 dec. 2026, 12:15+50 de mesaje',
    ]);
    fireEvent.click(s.getByRole('button', { name: T.history.loadMoreAria }));
    await waitFor(() => expect(s.getAllByTestId('ai-message-history-row')).toHaveLength(4));
    expect(calls('GET /billing/ai-messages/history').map(([path]) => path)).toEqual(['/billing/ai-messages/history?limit=20', '/billing/ai-messages/history?limit=20&cursor=c']);
    expect(s.queryByRole('button', { name: T.history.loadMoreAria })).not.toBeInTheDocument();
  });

  it('nimic cumparat inca: doar pachetele, fara un istoric gol', async () => {
    const { client } = open({ 'GET /billing/ai-messages': ai({ balance: 0 }) });
    const s = within(await section());
    await settled(client);
    expect(s.getAllByRole('article')).toHaveLength(3);
    expect(s.queryByText(T.history.title)).not.toBeInTheDocument();
  });
});

describe('Portofel: soldul mesajelor AI ramane adevarat', () => {
  it('cat plata nu e confirmata, langa sold scrie cate mesaje mai vin, cu drumul spre plata; dupa confirmare, propozitia dispare', async () => {
    const { answers, client } = open({
      'GET /billing/ai-messages': ai({ balance: 0 }),
      'GET /billing/orders': [order(), order({ id: 'b', aiMessages: 50 }), order({ id: 'c', status: 'CANCELLED', aiMessages: 400 }), order({ id: 'd', orderType: 'CREDIT_PACKAGE', credits: 10, aiMessages: null })],
    });
    const s = within(await section());
    expect(await s.findByText(/^În așteptarea plății: 200 de mesaje AI\. Intră în cont după ce se confirmă plata\./)).toBeInTheDocument();
    expect(s.getByRole('link', { name: T.seeOrder })).toHaveAttribute('href', '#orders');
    expect(sections()).toContain('orders');
    fireEvent.click(s.getByRole('link', { name: T.seeOrder }));
    expect(document.getElementById('orders')).toContainElement(document.activeElement as HTMLElement);

    // Admin confirma plata cat firma e in alta fila: la intoarcere, soldul si platile spun acelasi lucru
    await settled(client);
    answers['GET /billing/orders'] = [order({ status: 'CONFIRMED' })];
    answers['GET /billing/ai-messages'] = ai({ balance: 150 });
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(s.getByTestId('ai-messages-balance')).toHaveTextContent('150'));
    await waitFor(() => expect(s.queryByText(/după ce se confirmă plata/)).toBeNull());
  });

  it('un coleg a folosit din mesaje cat firma era in alta fila: la intoarcere, soldul si istoricul se citesc din nou', async () => {
    const { answers, client } = open({ 'GET /billing/ai-messages/history': { items: [move({ id: '1', type: 'PURCHASE', amount: 50, feature: null })], nextCursor: null } });
    const s = within(await section());
    await settled(client);
    answers['GET /billing/ai-messages'] = ai({ balance: 41 });
    answers['GET /billing/ai-messages/history'] = { items: [move({ id: '2' }), move({ id: '1', type: 'PURCHASE', amount: 50, feature: null })], nextCursor: null };
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(s.getByTestId('ai-messages-balance')).toHaveTextContent('41'));
    await waitFor(() => expect(s.getAllByTestId('ai-message-history-row')).toHaveLength(2));
  });
});

describe('Portofel: intoarcerea dupa plata cu cardul', () => {
  it.each([
    ['success', ro.Billing.paymentSuccessToast],
    ['cancelled', ro.Billing.paymentCancelledToast],
  ])('%s: mesajul apare, desi pagina s-a incarcat de la zero', async (payment, text) => {
    address.query = `payment=${payment}&order=x`;
    open();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});

describe('Portofel: cumpararea unui pachet de mesaje AI', () => {
  const buy = async () => {
    const s = within(await section());
    fireEvent.click(await s.findByRole('button', { name: 'Cumpără pachetul de 150 de mesaje AI' }));
    return within(await screen.findByRole('dialog'));
  };
  const PURCHASE = 'POST /billing/ai-messages/purchase';

  it('confirmarea arata pachetul, TVA-ul si conditiile; apoi datele de transfer, in lista de plati la fel', async () => {
    const orders: BillingOrderDto[] = [];
    const { client } = open({
      [PURCHASE]: () => {
        orders.push(order());
        return { order: order(), checkoutUrl: null };
      },
      'GET /billing/orders': () => [...orders],
    });
    const dialog = await buy();
    expect(dialog.getByText('Pachet de 150 de mesaje AI pentru firma ta.')).toBeInTheDocument();
    for (const amount of ['250,00 lei', '52,50 lei', '302,50 lei']) expect(dialog.getByText(amount)).toBeInTheDocument();
    expect(dialog.getByText(T.terms)).toBeInTheDocument();
    // creditele au regulile lor; aici nu e vorba de ele
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/credit/i);

    fireEvent.click(dialog.getByRole('button', { name: ro.Billing.confirmButtonBank }));
    const transfer = await screen.findByRole('region', { name: ro.Billing.bankTransfer.title });
    expect(transfer).toHaveTextContent('Mesajele AI intră în cont după ce confirmăm încasarea');
    const [[, init]] = calls(PURCHASE);
    expect(JSON.parse(String(init.body))).toEqual({ aiMessagePackageId: PACKS[1].id });
    expect(init.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(await within(screen.getByRole('region', { name: ro.Billing.orders })).findByText(/Pachet de 150 de mesaje AI/)).toBeInTheDocument();
    // soldul se cere din nou dupa cumparare
    await waitFor(() => expect(calls('GET /billing/ai-messages').length).toBeGreaterThan(1));
    await waitFor(() => expect(scrolled).toEqual(['bank-transfer']));

    // banii au ajuns: panoul nu mai cere transferul
    orders[0] = order({ status: 'CONFIRMED' });
    await act(() => client.invalidateQueries({ queryKey: ['billing'] }));
    await waitFor(() => expect(screen.queryByRole('region', { name: ro.Billing.bankTransfer.title })).toBeNull());
  });

  it('reteaua cade la cumparare: a doua incercare pleaca cu aceeasi cheie, deci nu se fac doua comenzi', async () => {
    let down = true;
    open({
      [PURCHASE]: () => {
        if (!down) return { order: order(), checkoutUrl: null };
        down = false;
        return Promise.reject(new TypeError('Failed to fetch'));
      },
    });
    const dialog = await buy();
    const confirm = () => fireEvent.click(dialog.getByRole('button', { name: ro.Billing.confirmButtonBank }));
    confirm();
    await dialog.findByRole('alert');
    confirm();
    await screen.findByRole('region', { name: ro.Billing.bankTransfer.title });
    const keys = calls(PURCHASE).map(([, init]) => init.headers['Idempotency-Key']);
    expect(keys).toEqual([keys[0], keys[0]]);
  });

  it.each(AI_MESSAGES_BLOCK_REASONS)('refuz %s: dialogul spune de ce si ce e de facut', async (reason) => {
    open({ [PURCHASE]: () => Promise.reject(new ApiError('AI_MESSAGES_NOT_AVAILABLE', 409, '', { reason })) });
    const dialog = await buy();
    fireEvent.click(dialog.getByRole('button', { name: ro.Billing.confirmButtonBank }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(T.notAvailable[reason]);
  });

  it('refuz fara motiv cunoscut: textul general; pachet scos din vanzare: dispare si din pagina', async () => {
    const { answers } = open({ [PURCHASE]: () => Promise.reject(new ApiError('AI_MESSAGES_NOT_AVAILABLE', 409, '', { reason: 'ALTCEVA' })) });
    const dialog = await buy();
    const confirm = () => fireEvent.click(dialog.getByRole('button', { name: ro.Billing.confirmButtonBank }));
    confirm();
    expect(await dialog.findByRole('alert')).toHaveTextContent(ro.Billing.apiErrors.AI_MESSAGES_NOT_AVAILABLE);

    answers[PURCHASE] = () => Promise.reject(new ApiError('AI_MESSAGE_PACKAGE_INACTIVE', 409, ''));
    answers['GET /billing/ai-messages'] = ai({ packages: [PACKS[0]] });
    confirm();
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent(ro.Billing.apiErrors.AI_MESSAGE_PACKAGE_INACTIVE));
    await waitFor(() => expect(document.querySelectorAll('#ai-messages article')).toHaveLength(1));
  });

  it('„Continuă plata” la o comanda de mesaje refuzata: acelasi motiv, langa lista de plati', async () => {
    open({
      'GET /billing/orders': [order()],
      'GET /billing/payment-instructions': { stripeEnabled: true, stripeMode: 'live', billingReady: true, vatRate: 21, bankTransfer: null },
      [`POST /billing/orders/${order().id}/checkout`]: () => Promise.reject(new ApiError('AI_MESSAGES_NOT_AVAILABLE', 409, '', { reason: 'NO_ACTIVE_SUBSCRIPTION' })),
    });
    fireEvent.click(await screen.findByRole('button', { name: ro.Billing.continuePayment }));
    expect(await screen.findByRole('alert')).toHaveTextContent(T.notAvailable.NO_ACTIVE_SUBSCRIPTION);
  });
});

describe('Portofel: legatura /marketplace/wallet#ai-messages', () => {
  beforeEach(() => window.history.replaceState(null, '', '/ro/marketplace/wallet#ai-messages'));
  const late = () => {
    let arrive: (d: AiMessagesDto) => void = () => {};
    const answer = new Promise<AiMessagesDto>((resolve) => (arrive = resolve));
    const view = open({ 'GET /billing/ai-messages': () => answer });
    return { ...view, arrive: () => act(async () => arrive(SCENES.pachete)) };
  };

  it('datele vin dupa prima afisare: pagina se deschide la sectiune abia cand apare, cu focusul pe titlul ei', async () => {
    const { arrive, client } = late();
    await waitFor(() => expect(client.isFetching()).toBe(1));
    expect(scrolled).toEqual([]);
    await arrive();
    await waitFor(() => expect(scrolled).toContain('ai-messages'));
    expect(new Set(scrolled)).toEqual(new Set(['ai-messages']));
    expect(screen.getByRole('heading', { name: T.title })).toHaveFocus();
  });

  it('dupa o legatura din pagina apasata chiar inainte (popstate fara starea routerului), la fel: aceea nu e „Inapoi”', async () => {
    window.dispatchEvent(new PopStateEvent('popstate'));
    open();
    await waitFor(() => expect(scrolled).toContain('ai-messages'));
  });

  it('omul a inceput sa deruleze intre timp: pagina nu ii mai fuge de sub deget', async () => {
    const { arrive, client } = late();
    await waitFor(() => expect(client.isFetching()).toBe(1));
    fireEvent.wheel(window);
    await arrive();
    await section();
    expect(scrolled).toEqual([]);
  });

  it('la „Inapoi” pozitia ramane cea pusa de browser', async () => {
    router.onBack = () => void open();
    window.dispatchEvent(new PopStateEvent('popstate', { state: { __NA: true } }));
    router.onBack = () => {};
    await section();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(scrolled).toEqual([]);
  });
});

describe('Portofel: Mesaje AI in engleza', () => {
  it('aceleasi fapte, cu pluralele lor', async () => {
    const history = { items: [1, 2, 20].map((amount) => move({ id: `m${amount}`, amount })), nextCursor: null };
    open({ 'GET /billing/ai-messages': ai({ packages: [pack(1, 2), pack(50, 100)] }), 'GET /billing/ai-messages/history': history }, { locale: 'en' });
    const s = within(await screen.findByRole('region', { name: en.Billing.aiMessages.title }));
    expect(s.getAllByRole('heading', { level: 3 }).slice(0, 2).map((h) => h.textContent)).toEqual(['1 AI message', '50 AI messages']);
    expect(s.getByTestId('ai-plan-AI_SKETCH_READS')).toHaveTextContent('18 of 30');
    expect(s.getByText('The ones in your plan start again on January 1.')).toBeInTheDocument();
    const rows = await s.findAllByTestId('ai-message-history-row');
    expect(rows.map((r) => r.querySelector('.adm-rowend')?.textContent)).toEqual(['-1 message', '-2 messages', '-20 messages']);
  });
});
