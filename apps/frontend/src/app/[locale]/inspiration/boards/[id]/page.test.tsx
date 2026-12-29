import type { InspirationBoardDetailDto, InspirationPhotoDto } from '@marketplace/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { api, ApiError } from '@/lib/api';
import BoardDetailPage from './page';

// O colectie: scoaterea care nu reuseste spune ce nu a mers, „nu există” nu se confunda cu o eroare de server,
// stergerea se confirma, iar butonul cererii promite doar ce se intampla cu adevarat.

// cand ruleaza mai multe suite deodata, prima randare trece de secunda cat asteapta testele de obicei
configure({ asyncUtilTimeout: 4000 });
const PATIENT = { timeout: 20_000 };

const T = ro.Inspiration;
const photo = (n: number): InspirationPhotoDto => ({
  id: `p${n}`,
  title: `Idee ${n}`,
  roomType: 'KITCHEN',
  colors: ['WHITE'],
  materials: ['MDF_VOPSIT'],
  systems: ['GOLA'],
  imageUrl: `https://poze.test/${n}.jpg`,
  sourceUrl: null,
  company: { id: 'c1', name: 'Firma de probă' },
  published: true,
  featured: false,
  createdAt: '2026-12-01T00:00:00.000Z',
});
const board = (count: number): InspirationBoardDetailDto => ({
  id: 'b1',
  name: 'Bucătăria mea',
  itemsCount: count,
  photos: Array.from({ length: count }, (_, i) => photo(i)),
  items: Array.from({ length: count }, (_, i) => ({ photoId: `p${i}`, note: i === 0 ? 'Mânerele aurii' : null, roomType: i === 0 ? 'KITCHEN' : null })),
}) as InspirationBoardDetailDto;

const session = vi.hoisted(() => ({ role: 'CLIENT' as string }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useParams: () => ({ id: 'b1' }),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => router,
}));
vi.mock('@/hooks/use-auth', () => ({
  useMe: () => ({ data: { id: 'u1', role: session.role }, isPending: false, isSuccess: true, error: null, refetch: vi.fn() }),
  useSessionRole: () => ({ role: session.role, user: { id: 'u1' }, pending: false }),
}));
vi.mock('../../../_components/public-shell', () => ({ PublicShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), api: vi.fn() }));

/** raspunsurile serverului, pe „METODA cale”; o eroare se arunca */
let answers: Record<string, unknown> = {};
const calls: string[] = [];

const show = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <BoardDetailPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { ...view, client };
};
const openMenu = async (title: string) => userEvent.click(await screen.findByRole('button', { name: `Mai multe pentru „${title}”` }));

const scrolled = vi.fn();
beforeAll(() => {
  // jsdom nu il are
  Element.prototype.scrollIntoView = scrolled;
});
beforeEach(() => {
  session.role = 'CLIENT';
  router.replace.mockReset();
  scrolled.mockClear();
  calls.length = 0;
  answers = {
    'GET /inspiration/boards/b1': board(2),
    'GET /inspiration/boards/saved': [],
    'GET /inspiration/boards': [],
  };
  vi.mocked(api).mockImplementation(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${path}`;
    calls.push(key);
    const answer = answers[key];
    if (answer instanceof Error) throw answer;
    return answer as never;
  });
});

describe('pagina unei colectii', PATIENT, () => {
  it('arata notita clientului si duce la cerere, fara sa promita ca ideile se adauga singure', async () => {
    show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Bucătăria mea' })).toBeInTheDocument();
    expect(screen.getByText('Mânerele aurii')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: T.useInRequest })).toHaveAttribute('href', '/requests/new');
    expect(screen.getByText(T.useInRequestHint)).toBeInTheDocument();
  });

  it('peste 10 idei spune cate intra intr-o cerere', async () => {
    answers['GET /inspiration/boards/b1'] = board(12);
    show();
    expect(await screen.findByText(T.useInRequestHintMax.replace('{max}', '10'))).toBeInTheDocument();
  });

  it('firma care isi strange idei nu primeste butonul de cerere', async () => {
    session.role = 'COMPANY_USER';
    show();
    await screen.findByRole('heading', { level: 1, name: 'Bucătăria mea' });
    expect(screen.queryByRole('link', { name: T.useInRequest })).toBeNull();
    expect(screen.queryByText(T.notesPrivate)).toBeNull();
  });

  it('scoaterea care nu reuseste lasa ideea pe loc si spune ce nu a mers', async () => {
    answers['DELETE /inspiration/boards/b1/items/p1'] = new ApiError('INTERNAL_ERROR', 500, 'x');
    show();
    await openMenu('Idee 1');
    await userEvent.click(await screen.findByRole('menuitem', { name: T.removePin }));
    expect(await screen.findByRole('alert')).toHaveTextContent(T.removeError);
    expect(screen.getByRole('button', { name: 'Idee 1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T.undo })).toBeNull();
  });

  // Mesajul sta pe cardul ideii, sub poza, iar locul acela poate fi in afara ecranului: vine in ecran cardul intreg, apoi randul
  // cu mesajul (cand cardul e mai inalt decat ecranul)
  describe('ce nu a mers se vede fara sa fie cautat', () => {
    const boom = new ApiError('INTERNAL_ERROR', 500, 'x');
    beforeEach(() => {
      answers['GET /inspiration/boards/saved'] = [{ photoId: 'p1', boardId: 'b1' }];
      answers['GET /inspiration/boards'] = [
        { id: 'b1', name: 'Bucătăria mea', itemsCount: 2, coverUrls: [] },
        { id: 'b2', name: 'Hol', itemsCount: 0, coverUrls: [] },
      ];
    });
    const seen = async (text: string) => {
      const message = await screen.findByText(text);
      const card = message.closest('li')!;
      expect(within(card).getByRole('button', { name: 'Idee 1' })).toBeInTheDocument();
      expect(scrolled.mock.contexts.at(-2)).toBe(card);
      expect(scrolled.mock.contexts.at(-1)).toBe(message);
      expect(scrolled.mock.calls.slice(-2)).toEqual([[{ block: 'nearest' }], [{ block: 'nearest' }]]);
    };

    it('debifata in fereastra mare, dupa ce s-a trecut cu sageata la ea: fereastra s-a inchis, cardul ei vine in ecran', async () => {
      answers['DELETE /inspiration/boards/b1/items/p1'] = boom;
      show();
      await userEvent.click(await screen.findByRole('button', { name: 'Idee 0' }));
      await userEvent.click(within(await screen.findByRole('dialog', { name: 'Idee 0' })).getByRole('button', { name: T.nextPin }));
      const dialog = await screen.findByRole('dialog', { name: 'Idee 1' });
      await userEvent.click(await within(dialog).findByRole('button', { name: /^Salvat/ }));
      await userEvent.click(await within(dialog).findByRole('checkbox', { name: /^Bucătăria mea/ }));
      await seen(T.removeError);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('din meniul „⋯”, care sta sus, pe poza: scoaterea', async () => {
      answers['DELETE /inspiration/boards/b1/items/p1'] = boom;
      show();
      await openMenu('Idee 1');
      await userEvent.click(await screen.findByRole('menuitem', { name: T.removePin }));
      await seen(T.removeError);
    });

    it('din meniul „⋯”: mutarea', async () => {
      answers['POST /inspiration/boards/b1/items/p1/move'] = boom;
      show();
      await openMenu('Idee 1');
      await userEvent.click(await screen.findByRole('menuitem', { name: T.moveTo }));
      await userEvent.click(await within(await screen.findByRole('dialog', { name: T.moveTo })).findByRole('button', { name: /^Hol/ }));
      await seen(T.moveError);
    });
  });

  it('notita se editeaza din meniu; foaia inchisa da focusul inapoi butonului ei', async () => {
    show();
    await openMenu('Idee 0');
    await userEvent.click(await screen.findByRole('menuitem', { name: T.noteEdit }));
    const dialog = await screen.findByRole('dialog', { name: 'Idee 0' });
    const field = within(dialog).getByRole('textbox', { name: T.noteLabel });
    expect(field).toHaveValue('Mânerele aurii');
    await userEvent.type(field, ', mate');
    await userEvent.click(within(dialog).getByRole('button', { name: T.noteSave }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls).toContain('PATCH /inspiration/boards/b1/items/p0');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mai multe pentru „Idee 0”' })).toHaveFocus());
  });

  it('mutarea: singura colectie nu inseamna „nicio colecție”, iar o lista neincarcata o spune', async () => {
    answers['GET /inspiration/boards'] = [{ id: 'b1', name: 'Bucătăria mea', itemsCount: 2, coverUrls: [] }];
    show();
    await openMenu('Idee 1');
    await userEvent.click(await screen.findByRole('menuitem', { name: T.moveTo }));
    const dialog = await screen.findByRole('dialog', { name: T.moveTo });
    expect(await within(dialog).findByText(T.noOtherBoards)).toBeInTheDocument();
    expect(within(dialog).queryByText(T.noBoardsYet)).toBeNull();
  });

  it('mutarea cand lista de colectii nu s-a incarcat: o spune si se poate reincerca', async () => {
    answers['GET /inspiration/boards'] = new ApiError('INTERNAL_ERROR', 500, 'x');
    show();
    await openMenu('Idee 1');
    await userEvent.click(await screen.findByRole('menuitem', { name: T.moveTo }));
    const dialog = await screen.findByRole('dialog', { name: T.moveTo });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(T.boardsLoadError);
    answers['GET /inspiration/boards'] = [{ id: 'b2', name: 'Hol', itemsCount: 0, coverUrls: [] }];
    await userEvent.click(within(dialog).getByRole('button', { name: ro.Common.loadState.retry }));
    expect(await within(dialog).findByRole('button', { name: /^Hol/ })).toBeInTheDocument();
  });

  it('serverul da alte linkuri la fiecare raspuns: o notita salvata nu incarca din nou pozele vazute', async () => {
    const { container } = show();
    await openMenu('Idee 0');
    await userEvent.keyboard('{Escape}');
    const src = () => [...container.querySelectorAll('li img')].map((img) => img.getAttribute('src'));
    expect(src()).toEqual(['https://poze.test/0.jpg', 'https://poze.test/1.jpg']);
    fireEvent.load(container.querySelector('li img')!);
    const again = board(2);
    answers['GET /inspiration/boards/b1'] = { ...again, photos: again.photos.map((p) => ({ ...p, imageUrl: `${p.imageUrl}?semnat=2` })) };
    await openMenu('Idee 0');
    await userEvent.click(await screen.findByRole('menuitem', { name: T.noteEdit }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: T.noteSave }));
    // prima era deja pe ecran; a doua, inca neincarcata, primeste linkul nou
    await waitFor(() => expect(src()).toEqual(['https://poze.test/0.jpg', 'https://poze.test/1.jpg?semnat=2']));
  });

  it('o poza cu linkul expirat cere lista din nou, o singura data pe minut', async () => {
    const { container } = show();
    await screen.findByRole('heading', { level: 1, name: 'Bucătăria mea' });
    const asked = () => calls.filter((c) => c === 'GET /inspiration/boards/b1').length;
    const again = board(2);
    answers['GET /inspiration/boards/b1'] = { ...again, photos: again.photos.map((p) => ({ ...p, imageUrl: `${p.imageUrl}?semnat=2` })) };
    fireEvent.error(container.querySelector('li img')!);
    await waitFor(() => expect(container.querySelector('li img')).toHaveAttribute('src', 'https://poze.test/0.jpg?semnat=2'));
    expect(asked()).toBe(2);
    fireEvent.error(container.querySelector('li img')!);
    expect(asked()).toBe(2);
  });

  it('„Anulează” salveaza ideea la loc, cu notita ei', async () => {
    show();
    await openMenu('Idee 0');
    await userEvent.click(await screen.findByRole('menuitem', { name: T.removePin }));
    await userEvent.click(await screen.findByRole('button', { name: T.undo }));
    await waitFor(() => expect(calls).toContain('PATCH /inspiration/boards/b1/items/p0'));
    expect(calls).toContain('POST /inspiration/boards/b1/items');
    await waitFor(() => expect(screen.queryByRole('button', { name: T.undo })).toBeNull());
  });

  // ideea 0 e in colectia aceasta (cu notita) si in „Hol”
  const openSaved = async () => {
    answers['GET /inspiration/boards/saved'] = [{ photoId: 'p0', boardId: 'b1' }, { photoId: 'p0', boardId: 'b2' }];
    answers['GET /inspiration/boards'] = [
      { id: 'b1', name: 'Bucătăria mea', itemsCount: 2, coverUrls: [] },
      { id: 'b2', name: 'Hol', itemsCount: 1, coverUrls: [] },
    ];
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Idee 0' }));
    const dialog = await screen.findByRole('dialog', { name: 'Idee 0' });
    const list = await within(dialog).findByRole('button', { name: 'Salvat în 2 colecții' });
    await userEvent.click(list);
    await within(dialog).findByRole('checkbox', { name: /^Hol/ });
    return { dialog, list };
  };

  it('scoasa din colectie chiar in fereastra mare, ideea se poate pune la loc, cu notita ei', async () => {
    const { dialog } = await openSaved();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^Bucătăria mea/ }));
    // fereastra nu sare la ideea urmatoare: se inchide, ca bara cu „Anulează” sa se vada
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.filter((c) => c.startsWith('DELETE'))).toEqual(['DELETE /inspiration/boards/b1/items/p0']);
    expect(await screen.findByText(T.removedFromBoard.replace('{title}', 'Idee 0'))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: T.undo }));
    await waitFor(() => expect(calls).toContain('PATCH /inspiration/boards/b1/items/p0'));
    expect(calls).toContain('POST /inspiration/boards/b1/items');
    const patch = vi.mocked(api).mock.calls.filter(([path, init]) => init?.method === 'PATCH' && path.endsWith('/p0')).at(-1)!;
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ note: 'Mânerele aurii', roomType: 'KITCHEN' });
  });

  describe('cardul scos dispare cu focusul pe el', () => {
    // raspunsul de dupa DELETE: colectia fara ideea 0
    const serverRemoves = () => {
      const { photos, items, ...rest } = board(2);
      answers['GET /inspiration/boards/b1'] = { ...rest, itemsCount: 1, photos: photos.slice(1), items: items.slice(1) };
    };
    const removeFromMenu = async () => {
      const { client } = show();
      await openMenu('Idee 0');
      serverRemoves();
      await userEvent.click(await screen.findByRole('menuitem', { name: T.removePin }));
      return client;
    };
    const removeInWindow = async () => {
      const { dialog } = await openSaved();
      serverRemoves();
      await userEvent.click(within(dialog).getByRole('checkbox', { name: /^Bucătăria mea/ }));
    };
    const cardGone = () => waitFor(() => expect(screen.queryByRole('button', { name: 'Idee 0' })).toBeNull());

    it.each([
      ['din meniul cardului', removeFromMenu],
      ['din fereastra mare', removeInWindow],
    ])('%s: de la tastatura se continua de la bara, iar „Anulează” e la un Tab', async (_where, remove) => {
      await remove();
      await cardGone();
      const text = screen.getByText(T.removedFromBoard.replace('{title}', 'Idee 0'));
      // pe bara, nu pe buton: un Enter tinut apasat ar pune ideea la loc
      await waitFor(() => expect(text.closest('[role="status"]')).toHaveFocus());
      await userEvent.tab();
      expect(screen.getByRole('button', { name: T.undo })).toHaveFocus();
    });

    it('o reimprospatare de mai tarziu nu mai aduce pe nimeni la bara, care ramane deschisa', async () => {
      const client = await removeFromMenu();
      await cardGone();
      await waitFor(() => expect(document.activeElement).toHaveAttribute('role', 'status'));
      (document.activeElement as HTMLElement).blur();
      // salvata intre timp din alta fila
      const { photos, items, ...rest } = answers['GET /inspiration/boards/b1'] as InspirationBoardDetailDto;
      answers['GET /inspiration/boards/b1'] = { ...rest, itemsCount: 2, photos: [...photos, photo(5)], items: [...items, { photoId: 'p5', note: null, roomType: null }] };
      await act(() => client.invalidateQueries());
      expect(await screen.findByRole('button', { name: 'Idee 5' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: T.undo })).toBeInTheDocument();
      expect(document.body).toHaveFocus();
    });

    it('dupa „Anulează” se continua de la ideea intoarsa in colectie', async () => {
      await removeFromMenu();
      await cardGone();
      answers['GET /inspiration/boards/b1'] = board(2);
      await userEvent.click(screen.getByRole('button', { name: T.undo }));
      await waitFor(() => expect(screen.queryByRole('button', { name: T.undo })).toBeNull());
      await waitFor(() => expect(screen.getByRole('button', { name: 'Idee 0' })).toHaveFocus());
    });

    it('dupa ce bara e inchisa se continua de la titlul colectiei', async () => {
      await removeFromMenu();
      await cardGone();
      await userEvent.click(within(screen.getByRole('status')).getByRole('button', { name: T.close }));
      expect(screen.queryByRole('button', { name: T.undo })).toBeNull();
      expect(screen.getByRole('heading', { level: 1, name: 'Bucătăria mea' })).toHaveFocus();
    });

    it('cine a trecut intre timp la alta idee ramane acolo', async () => {
      await removeFromMenu();
      const other = screen.getByRole('button', { name: 'Idee 1' });
      other.focus();
      await cardGone();
      expect(await screen.findByRole('button', { name: T.undo })).toBeInTheDocument();
      expect(other).toHaveFocus();
    });
  });

  it('debifata din alta colectie, ideea ramane aici: fereastra sta deschisa', async () => {
    const { dialog } = await openSaved();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^Hol/ }));
    await waitFor(() => expect(calls).toContain('DELETE /inspiration/boards/b2/items/p0'));
    expect(calls).not.toContain('DELETE /inspiration/boards/b1/items/p0');
    expect(screen.getByRole('dialog', { name: 'Idee 0' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T.undo })).toBeNull();
  });

  it('Escape inchide intai lista de colectii, abia a doua oara poza mare', async () => {
    const { dialog, list } = await openSaved();
    await userEvent.type(within(dialog).getByRole('textbox', { name: T.boardNameLabel }), 'Dormitor{Escape}');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Idee 0' })).toBeInTheDocument();
    expect(list).toHaveFocus();
    expect(list).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stergerea colectiei se confirma intr-o fereastra; eroarea ramane in ea', async () => {
    answers['DELETE /inspiration/boards/b1'] = new ApiError('INTERNAL_ERROR', 500, 'x');
    show();
    await userEvent.click(await screen.findByRole('button', { name: T.boardMenu }));
    await userEvent.click(await screen.findByRole('menuitem', { name: T.deleteBoard }));
    const dialog = await screen.findByRole('dialog', { name: 'Ștergi colecția „Bucătăria mea”?' });
    expect(calls).not.toContain('DELETE /inspiration/boards/b1');
    await userEvent.click(within(dialog).getByRole('button', { name: T.deleteBoard }));
    expect(await within(dialog).findByText(T.deleteBoardError)).toBeInTheDocument();
    answers['DELETE /inspiration/boards/b1'] = undefined;
    await userEvent.click(within(dialog).getByRole('button', { name: T.deleteBoard }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/inspiration/boards'));
  });

  it('redenumirea se inchide cu Escape, fara nicio cerere la server', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: T.boardMenu }));
    await userEvent.click(await screen.findByRole('menuitem', { name: T.renameBoard }));
    const field = await screen.findByRole('textbox', { name: T.renameBoard });
    await userEvent.type(field, ' nouă{Escape}');
    expect(screen.getByRole('heading', { level: 1, name: 'Bucătăria mea' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T.boardMenu })).toHaveFocus();
    expect(calls.some((c) => c.startsWith('PATCH'))).toBe(false);
  });

  it('404 = colectia nu exista; 500 = nu s-a putut incarca, cu reincercare', async () => {
    answers['GET /inspiration/boards/b1'] = new ApiError('NOT_FOUND', 404, 'x');
    show();
    expect(await screen.findByRole('heading', { name: T.boardNotFound })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ro.Common.loadState.retry })).toBeNull();
  });

  it('o eroare de server nu spune ca ai pierdut colectia', async () => {
    answers['GET /inspiration/boards/b1'] = new ApiError('INTERNAL_ERROR', 500, 'x');
    show();
    expect(await screen.findByText(T.boardLoadError)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: T.myBoards })).toHaveAttribute('href', '/inspiration/boards');
    expect(screen.queryByText(T.boardNotFound)).toBeNull();
    answers['GET /inspiration/boards/b1'] = board(1);
    await userEvent.click(screen.getByRole('button', { name: ro.Common.loadState.retry }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Bucătăria mea' })).toBeInTheDocument();
  });
});
