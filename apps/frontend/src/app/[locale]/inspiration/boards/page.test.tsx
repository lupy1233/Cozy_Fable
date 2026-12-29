import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { api, ApiError } from '@/lib/api';
import BoardsPage from './page';

// Colectiile mele: intai colectiile, crearea pe un buton; fara nicio colectie, formularul e in pagina. O eroare de server
// nu trimite omul la login si nu spune ca nu are colectii.

// cand ruleaza mai multe suite deodata, prima randare trece de secunda cat asteapta testele de obicei
configure({ asyncUtilTimeout: 4000 });
const PATIENT = { timeout: 20_000 };

const T = ro.Inspiration;
const me = vi.hoisted(() => ({ data: { id: 'u1' } as object | undefined, isError: false, error: null as unknown, refetch: vi.fn() }));
const session = vi.hoisted(() => ({ role: 'CLIENT' as string }));
const toLogin = vi.hoisted(() => vi.fn());

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/use-auth', () => ({ useMe: () => me, useSessionRole: () => ({ role: session.role, user: me.data, pending: false }) }));
vi.mock('@/lib/use-login-redirect', () => ({ useLoginRedirect: () => toLogin }));
vi.mock('../../_components/public-shell', () => ({ PublicShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api: vi.fn() }));

let boards: unknown = [];
let created: unknown = null;
const posts: unknown[] = [];
const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <BoardsPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  Object.assign(me, { data: { id: 'u1' }, isError: false, error: null });
  session.role = 'CLIENT';
  toLogin.mockReset();
  posts.length = 0;
  boards = [];
  created = { id: 'b9', name: 'Hol', itemsCount: 0, coverUrls: [] };
  vi.mocked(api).mockImplementation(async (_path: string, init?: RequestInit) => {
    const answer = init?.method === 'POST' ? created : boards;
    if (init?.method === 'POST') posts.push(JSON.parse(String(init.body)));
    if (answer instanceof Error) throw answer;
    return answer as never;
  });
});

describe('Colectiile mele', PATIENT, () => {
  it('colectiile stau primele, iar tot cardul duce la colectie', async () => {
    boards = [{ id: 'b1', name: 'Bucătăria mea', itemsCount: 3, coverUrls: ['https://poze.test/1.jpg'] }];
    show();
    expect(await screen.findByRole('link', { name: 'Bucătăria mea' })).toHaveAttribute('href', '/inspiration/boards/b1');
    expect(screen.getByText('3 idei')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: T.createBoard }));
    const dialog = await screen.findByRole('dialog', { name: T.createBoard });
    await userEvent.type(within(dialog).getByRole('textbox', { name: T.boardNameLabel }), ' Hol ');
    await userEvent.click(within(dialog).getByRole('button', { name: T.createBoardCta }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posts).toEqual([{ name: 'Hol' }]);
  });

  it('fara nicio colectie formularul e in pagina; fara nume te duce la camp', async () => {
    show();
    expect(await screen.findByRole('heading', { name: T.noBoardsTitle })).toBeInTheDocument();
    const field = screen.getByRole('textbox', { name: T.boardNameLabel });
    await userEvent.click(screen.getByRole('button', { name: T.createBoardCta }));
    expect(field).toHaveFocus();
    expect(posts).toEqual([]);
  });

  it('numele folosit deja se spune la camp si dispare cand il schimbi', async () => {
    created = new ApiError('BOARD_NAME_TAKEN', 409, 'x');
    show();
    const field = await screen.findByRole('textbox', { name: T.boardNameLabel });
    await userEvent.type(field, 'Hol{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(T.boardNameTaken);
    await userEvent.type(field, ' nou');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('eroarea de server ramane pe pagina, cu reincercare; doar lipsa sesiunii duce la login', async () => {
    boards = new ApiError('INTERNAL_ERROR', 500, 'x');
    show();
    expect(await screen.findByText(T.boardsLoadError)).toBeInTheDocument();
    expect(screen.queryByText(T.noBoardsTitle)).toBeNull();
    expect(toLogin).not.toHaveBeenCalled();
  });

  it('serverul care nu raspunde la „cine sunt” nu inseamna sesiune pierduta', () => {
    Object.assign(me, { data: undefined, isError: true, error: new ApiError('INTERNAL_ERROR', 500, 'x') });
    show();
    expect(screen.getByRole('button', { name: ro.Common.loadState.retry })).toBeInTheDocument();
    expect(toLogin).not.toHaveBeenCalled();
  });

  it('401 duce la login', () => {
    Object.assign(me, { data: undefined, isError: true, error: new ApiError('UNAUTHORIZED', 401, 'x') });
    show();
    expect(toLogin).toHaveBeenCalled();
  });

  it('firma isi poate strange idei, dar textul nu ii vorbeste de cerere', async () => {
    session.role = 'COMPANY_USER';
    show();
    expect(await screen.findByText(T.boardsSubtitleShort)).toBeInTheDocument();
    expect(screen.queryByText(T.boardsSubtitle)).toBeNull();
  });
});
