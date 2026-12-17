import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { SessionHintProvider } from '@/lib/session-hint-context';
import type { SessionRole } from '@/lib/session-hint';
import { AppHeader } from './app-header';

const apiMock = vi.fn();

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: (...args: unknown[]) => apiMock(...args) };
});

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  usePathname: () => '/marketplace',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

// componentele grele (socket, limba, cont) nu sunt subiectul testului
vi.mock('./notification-bell', () => ({
  NotificationBell: () => <div data-testid="bell" />,
  BellPlaceholder: () => <div data-testid="bell-placeholder" />,
}));
vi.mock('./lang-switch', () => ({ LangSwitch: () => <div /> }));
vi.mock('./account-menu', () => ({ AccountMenu: ({ role }: { role: string }) => <div data-testid="account">{role}</div> }));

function renderHeader(hint: SessionRole | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <SessionHintProvider initialRole={hint}>
          <AppHeader />
        </SessionHintProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('AppHeader — header randat din indiciul de sesiune', () => {
  beforeEach(() => {
    apiMock.mockReset();
  });

  it('cu indiciu COMPANY_USER si useMe pending: linkurile rolului + placeholder de clopotel', () => {
    apiMock.mockReturnValue(new Promise(() => {})); // /auth/me nu raspunde inca
    renderHeader('COMPANY_USER');
    // nav-ul apare si in meniul mobil, asa ca acceptam mai multe aparitii
    expect(screen.getAllByRole('link', { name: ro.Nav.marketplace }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Portofel' }).length).toBeGreaterThan(0);
    expect(screen.getByTestId('bell-placeholder')).toBeInTheDocument();
    expect(screen.queryByTestId('bell')).toBeNull();
    expect(screen.getByTestId('account')).toHaveTextContent('COMPANY_USER');
  });

  it('fara indiciu si pending: fara linkuri, fara meniu de cont', () => {
    apiMock.mockReturnValue(new Promise(() => {}));
    renderHeader(null);
    expect(screen.queryByRole('link', { name: ro.Nav.marketplace })).toBeNull();
    expect(screen.queryByTestId('account')).toBeNull();
    expect(screen.queryByTestId('bell-placeholder')).toBeNull();
  });

  it('useMe in eroare: fara linkuri chiar cu indiciu', async () => {
    apiMock.mockResolvedValue({ user: null }); // fetchMe → 401 local
    renderHeader('COMPANY_USER');
    await vi.waitFor(() => {
      expect(screen.queryByRole('link', { name: ro.Nav.marketplace })).toBeNull();
    });
    expect(screen.queryByTestId('account')).toBeNull();
  });
});

// OR-4 2d (livrabilul 7): „Ofertare” in meniul firmei dupa accesul la unealta (planul + permisiunea QUOTING_USE pe care
// o are orice rol din firma); fara unealta (NONE) sau cu accesul necitit (eroare) legatura nu apare
describe('AppHeader — „Ofertare” in meniul firmei', () => {
  const user = { id: 'u1', role: 'COMPANY_USER', email: 'firma@example.test' };
  const routes = (quoting: unknown) => (path: string) => {
    if (path === '/auth/me') return Promise.resolve({ user });
    if (path === '/quoting/access') return quoting instanceof Error ? Promise.reject(quoting) : Promise.resolve(quoting);
    return new Promise(() => {});
  };
  beforeEach(() => {
    apiMock.mockReset();
  });

  it.each([
    ['FULL', true],
    ['READ_ONLY', true],
    ['NONE', false],
  ] as const)('acces %s → legatura %s', async (mode, shown) => {
    apiMock.mockImplementation(routes({ mode, permissions: { viewCosts: true, manageCatalog: true } }));
    renderHeader('COMPANY_USER');
    await vi.waitFor(() => expect(apiMock.mock.calls.some(([p]) => p === '/quoting/access')).toBe(true));
    if (shown) {
      await vi.waitFor(() => expect(screen.getAllByRole('link', { name: ro.Nav.quoting })[0]).toHaveAttribute('href', '/quoting'));
    } else {
      await vi.waitFor(() => expect(screen.getAllByRole('link', { name: ro.Nav.marketplace }).length).toBeGreaterThan(0));
      expect(screen.queryByRole('link', { name: ro.Nav.quoting })).toBeNull();
    }
  });

  it('accesul in eroare: fara legatura (si fara reincercari)', async () => {
    apiMock.mockImplementation(routes(new Error('down')));
    renderHeader('COMPANY_USER');
    await vi.waitFor(() => expect(apiMock.mock.calls.filter(([p]) => p === '/quoting/access')).toHaveLength(1));
    expect(screen.queryByRole('link', { name: ro.Nav.quoting })).toBeNull();
  });
});
