import type { InspirationPhotoDto } from '@marketplace/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { api } from '@/lib/api';
import { InspirationGallery } from './gallery';

// Caietul de idei: gol cu adevarat / gol pentru filtre / inca se aduc pagini, filtrele in adresa (fara firma), fereastra
// unei idei cu etichetele ei.

// cand ruleaza mai multe suite deodata, prima randare trece de secunda cat asteapta testele de obicei
configure({ asyncUtilTimeout: 4000 });
const PATIENT = { timeout: 20_000 };

const T = ro.Inspiration;
const COMPANY = '11111111-1111-4111-8111-111111111111';
const photo = (n: number, over: Partial<InspirationPhotoDto> = {}): InspirationPhotoDto => ({
  id: `p${n}`,
  title: `Idee ${n}`,
  roomType: 'KITCHEN',
  colors: ['WHITE'],
  materials: ['MDF_VOPSIT'],
  systems: ['GOLA'],
  imageUrl: `https://poze.test/${n}.jpg`,
  sourceUrl: null,
  company: { id: COMPANY, name: 'Firma de probă' },
  published: true,
  featured: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

const state = vi.hoisted(() => ({
  search: '',
  role: 'CLIENT' as string | null,
  list: { isPending: false, isSuccess: true, isError: false, hasNextPage: false, isFetchNextPageError: false, pages: [] as unknown[][] },
  asked: [] as unknown[],
  refetch: null as null | (() => void),
}));
const push = vi.hoisted(() => vi.fn());
const handOver = vi.hoisted(() => vi.fn());
const nextPage = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push }),
}));
vi.mock('@/hooks/use-auth', () => ({ useSessionRole: () => ({ role: state.role, user: state.role ? { id: 'u1' } : null, pending: false }) }));
vi.mock('@/hooks/use-inspiration-boards', () => ({
  useBoards: () => ({ data: [{ id: 'b1' }, { id: 'b2' }] }),
  useSavedRefs: () => ({ data: [{ photoId: 'p0', boardId: 'b1' }] }),
  useSavePhoto: () => ({ mutateAsync: vi.fn() }),
  useUnsavePhoto: () => ({ mutateAsync: vi.fn() }),
  useCreateBoard: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }),
}));
vi.mock('@/hooks/use-inspiration', () => ({
  useInfiniteInspiration: (filters: unknown) => {
    state.asked.push(filters);
    const { pages, ...rest } = state.list;
    return { ...rest, data: rest.isSuccess ? { pages } : undefined, isFetchingNextPage: false, fetchNextPage: nextPage, refetch: () => state.refetch?.() };
  },
}));
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api: vi.fn() }));
vi.mock('../../_components/landing/room-handover', () => ({ handOverRooms: handOver }));

const show = (over: Partial<typeof state.list> = {}) => {
  Object.assign(state.list, { isPending: false, isSuccess: true, isError: false, hasNextPage: false, isFetchNextPageError: false, pages: [[]] }, over);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <InspirationGallery />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { ...view, again: () => view.rerender(tree()) };
};
const published = (n: number) => vi.mocked(api).mockResolvedValue(Array.from({ length: n }, (_, i) => photo(i)));
const lastAsked = () => state.asked.at(-1);

beforeEach(() => {
  state.search = '';
  state.role = 'CLIENT';
  state.asked = [];
  state.refetch = null;
  push.mockReset();
  nextPage.mockReset();
  handOver.mockReset().mockResolvedValue(true);
  vi.mocked(api).mockReset();
  window.history.replaceState(null, '', '/ro/inspiration');
  window.scrollTo = vi.fn() as never;
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  } as never;
});

describe('Caietul de idei', PATIENT, () => {
  it('nimic publicat: o spune, fara filtre, si lasa omul sa plece de la o camera', async () => {
    show();
    expect(screen.getByText(T.none.lead)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: T.roomFilterLabel })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Începe o cerere: Baie' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/requests/new'));
    expect(handOver).toHaveBeenCalledWith(['BATHROOM']);
    expect(api).not.toHaveBeenCalled();
  });

  it('venit cu ?type= intr-un Caiet gol: nu da vina pe filtru, iar camera ceruta e prima', async () => {
    state.search = 'type=BATHROOM';
    window.history.replaceState(null, '', '/ro/inspiration?type=BATHROOM');
    published(0);
    show();
    expect(await screen.findByText(T.none.lead)).toBeInTheDocument();
    expect(screen.queryByText(T.emptyFilters)).toBeNull();
    expect(screen.getAllByRole('link', { name: /^Începe o cerere:/ })[0]).toHaveAccessibleName('Începe o cerere: Baie');
  });

  it('firmele vad camerele fara indemn la cerere', () => {
    state.role = 'COMPANY_USER';
    show();
    expect(screen.queryByRole('link', { name: /Începe o cerere/ })).toBeNull();
  });

  it('cat afla daca exista vreo idee, nu scrie „0 idei”: Caietul poate fi gol cu totul', async () => {
    state.search = 'type=BATHROOM';
    window.history.replaceState(null, '', '/ro/inspiration?type=BATHROOM');
    let answer = (_: unknown[]) => {};
    vi.mocked(api).mockReturnValue(new Promise((done) => { answer = done; }) as never);
    show();
    expect(screen.queryByText('0 idei')).toBeNull();
    answer([photo(1)]);
    expect(await screen.findByText('0 idei')).toHaveAttribute('role', 'status');
  });

  it('nimic pentru filtre, dar Caietul are idei: mesajul filtrelor si iesirea din ele', async () => {
    state.search = 'type=BATHROOM';
    window.history.replaceState(null, '', '/ro/inspiration?type=BATHROOM');
    published(1);
    show();
    expect(await screen.findByText(T.emptyFilters)).toBeInTheDocument();
    expect(screen.getByText(T.emptyHintFilters)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: T.clearFilters }));
    expect(lastAsked()).toMatchObject({ roomType: undefined });
    expect(window.location.search).toBe('');
  });

  it('cautarea fara rezultat asteapta ultima pagina inainte sa spuna ca nu e nimic', async () => {
    const view = show({ pages: [[photo(0)]], hasNextPage: true });
    await userEvent.type(screen.getByRole('searchbox', { name: T.searchLabel }), 'șemineu');
    expect(screen.queryByText('Nicio idee pentru „șemineu”.')).toBeNull();
    state.list.hasNextPage = false;
    view.again();
    expect(screen.getByText('Nicio idee pentru „șemineu”.')).toBeInTheDocument();
    // si cine nu vede ecranul afla: numarul e intr-o zona anuntata
    expect(screen.getByText('0 idei')).toHaveAttribute('role', 'status');
    // fara filtre alese, sfatul nu vorbeste de ele
    expect(screen.getByText(T.emptyHintSearch)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: T.clearSearch }));
    expect(screen.getByRole('button', { name: 'Idee 0' })).toBeInTheDocument();
  });

  it('numarul ideilor apare doar cand e cel adevarat', () => {
    const view = show({ pages: [[photo(0), photo(1)]], hasNextPage: true });
    expect(screen.queryByText('2 idei')).toBeNull();
    state.list.hasNextPage = false;
    view.again();
    expect(screen.getByText('2 idei')).toBeInTheDocument();
  });

  it('eroarea nu e „nicio idee” si se poate reincerca', async () => {
    const refetch = vi.fn();
    state.refetch = refetch;
    show({ isSuccess: false, isError: true });
    expect(screen.getByRole('alert')).toHaveTextContent(T.loadError);
    expect(screen.queryByText(T.emptyFilters)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: ro.Common.loadState.retry }));
    expect(refetch).toHaveBeenCalled();
  });

  it('pagina urmatoare vine singura, dar una care nu a venit nu se cere fara oprire', async () => {
    globalThis.IntersectionObserver = class {
      constructor(private seen: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.seen([{ isIntersecting: true }]);
      }
      disconnect() {}
    } as never;
    const view = show({ pages: [[photo(0)]], hasNextPage: true });
    expect(nextPage).toHaveBeenCalledTimes(1);
    state.list.isFetchNextPageError = true;
    view.again();
    view.again();
    expect(nextPage).toHaveBeenCalledTimes(1);
    // ce a venit ramane pe pagina, iar omul poate incerca din nou
    expect(screen.getByRole('alert')).toHaveTextContent(T.moreError);
    expect(screen.getByRole('button', { name: 'Idee 0' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: T.loadMore }));
    expect(nextPage).toHaveBeenCalledTimes(2);
  });

  it('camera aleasa ajunge in adresa si in intrebarea catre server; a doua atingere o scoate', async () => {
    show({ pages: [[photo(0)]] });
    const rooms = within(screen.getByRole('group', { name: T.roomFilterLabel }));
    expect(rooms.getByRole('button', { name: T.all })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(rooms.getByRole('button', { name: 'Bucătărie' }));
    expect(window.location.search).toBe('?type=KITCHEN');
    expect(lastAsked()).toMatchObject({ roomType: 'KITCHEN' });
    await userEvent.click(rooms.getByRole('button', { name: 'Bucătărie' }));
    expect(window.location.search).toBe('');
  });

  it('o legatura din antet catre Caiet (fara filtre) goleste filtrele de pe pagina', () => {
    state.search = 'type=KITCHEN';
    window.history.replaceState(null, '', '/ro/inspiration?type=KITCHEN');
    const view = show({ pages: [[photo(0)]] });
    expect(lastAsked()).toMatchObject({ roomType: 'KITCHEN' });
    state.search = '';
    window.history.replaceState(null, '', '/ro/inspiration');
    view.again();
    expect(lastAsked()).toMatchObject({ roomType: undefined });
  });

  it('o idee se deschide mare, cu numele ei; o eticheta lasa doar filtrul acela', async () => {
    show({ pages: [[photo(0), photo(1, { colors: ['BLACK'] })]] });
    await userEvent.click(screen.getByRole('button', { name: 'Idee 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Idee 1' });
    expect(within(dialog).getByRole('button', { name: T.saveToBoard })).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: T.viewProject })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: T.colors.BLACK }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.search).toBe('?colors=BLACK');
    expect(screen.getByRole('button', { name: `Scoate filtrul ${T.colors.BLACK}` })).toBeInTheDocument();
  });

  it('„Toate ideile firmei” filtreaza fara sa puna firma in adresa', async () => {
    show({ pages: [[photo(0)]] });
    await userEvent.click(screen.getByRole('button', { name: 'Idee 0' }));
    const dialog = await screen.findByRole('dialog', { name: 'Idee 0' });
    expect(within(dialog).getByRole('button', { name: 'Salvat' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: T.allFromCompany }));
    expect(lastAsked()).toMatchObject({ companyId: COMPANY });
    expect(window.location.search).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Scoate filtrul Firmă: Firma de probă' }));
    expect(lastAsked()).toMatchObject({ companyId: undefined });
  });

  it('vizitatorul care salveaza merge la login si se intoarce la aceleasi filtre', async () => {
    state.role = null;
    state.search = 'type=KITCHEN';
    window.history.replaceState(null, '', '/ro/inspiration?type=KITCHEN');
    show({ pages: [[photo(4)]] });
    await userEvent.click(screen.getByRole('button', { name: T.save }));
    expect(push).toHaveBeenCalledWith(`/login?redirect=${encodeURIComponent('/inspiration?type=KITCHEN')}`);
  });
});
