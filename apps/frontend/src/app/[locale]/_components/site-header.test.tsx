import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';
import type { SessionRole } from '@/lib/session-hint';
import { SessionHintProvider } from '@/lib/session-hint-context';
import { SiteHeader, type SiteHeaderVariant } from './site-header';

// Un singur antet pe paginile publice: clientul conectat il vede pe al contului lui, ceilalti pe cel public (F1);
// pagina unei firme are antetul linistit, fara drum spre toate firmele (F12).
const state = vi.hoisted(() => ({ pathname: '/partners' }));
const apiMock = vi.fn();

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: (...args: unknown[]) => apiMock(...args) };
});
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string | { pathname: string; hash: string } }) => (
    <a href={typeof href === 'string' ? href : `${href.pathname}#${href.hash}`} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('./notification-bell', () => ({
  NotificationBell: () => <div data-testid="bell" />,
  BellPlaceholder: () => <div data-testid="bell-placeholder" />,
}));
vi.mock('./account-menu', () => ({ AccountMenu: ({ role }: { role: string }) => <div data-testid="account">{role}</div> }));

function renderHeader(role: SessionRole | null, variant?: SiteHeaderVariant, locale: 'ro' | 'en' = 'ro') {
  apiMock.mockReturnValue(new Promise(() => {})); // sesiunea se confirma mai tarziu: conteaza indiciul de pe server
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        <SessionHintProvider initialRole={role}>
          <SiteHeader variant={variant} />
        </SessionHintProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const linksOf = (nav: HTMLElement) => within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

describe('SiteHeader', () => {
  beforeEach(() => {
    apiMock.mockReset();
    state.pathname = '/partners';
  });

  // ordinea hotarata pe 2026-12-28 (dupa cei cinci cititori ai primei pagini): Caietul de idei si Firmele partenere stau in
  // subsol pana au continut pe site-ul live
  it('vizitatorul: meniul public in ordinea hotarata, cu pagina deschisa marcata', () => {
    state.pathname = '/studio';
    renderHeader(null);
    const nav = screen.getByRole('navigation', { name: ro.Nav.mainNav });
    expect(linksOf(nav)).toEqual([
      ['Cum funcționează', '/#proces'],
      ['Studio 3D', '/studio'],
      ['Întrebări', '/#intrebari'],
      ['Pentru firme', '/#firme'],
    ]);
    expect(within(nav).getByRole('link', { current: 'page' })).toHaveTextContent('Studio 3D');
    expect(screen.getByRole('link', { name: 'Autentificare' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'Cere oferte' })).toHaveAttribute('href', '/requests/new');
    expect(screen.getByRole('link', { name: 'Cozy Home' })).toHaveAttribute('href', '/');
  });

  it('in engleza firmele se numesc „companies”', () => {
    renderHeader(null, 'auto', 'en');
    expect(screen.getByRole('link', { name: 'For companies' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /firms/i })).toBeNull();
  });

  it('clientul conectat: antetul contului lui, si pe o pagina publica', async () => {
    renderHeader('CLIENT');
    // legatura din bara (ecran lat) si pastila de pe telefon
    expect((await screen.findAllByRole('link', { name: 'Cererile mele' }, { timeout: 5000 }))[0]).toHaveAttribute('href', '/requests');
    expect(screen.getByTestId('bell-placeholder')).toBeInTheDocument();
    expect(screen.getByTestId('account')).toHaveTextContent('CLIENT');
    expect(screen.queryByRole('link', { name: 'Cere oferte' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Autentificare' })).toBeNull();
  });

  it('dupa ce a fost incarcat in cont, antetul clientului apare pe loc, fara o clipa doar cu casa', async () => {
    await import('./app-header');
    renderHeader('CLIENT');
    expect(screen.getAllByRole('link', { name: 'Cererile mele' })[0]).toHaveAttribute('href', '/requests');
    expect(screen.getByTestId('account')).toBeInTheDocument();
  });

  it.each(['COMPANY_USER', 'ADMIN'] as const)('%s pe o pagina publica: antetul public, cu „Contul meu” si fara „Cere oferte”', (role) => {
    renderHeader(role);
    expect(screen.getByRole('link', { name: 'Contul meu' })).toHaveAttribute('href', '/dashboard');
    expect(screen.getByRole('link', { name: 'Studio 3D' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cere oferte' })).toBeNull();
    expect(screen.queryByTestId('account')).toBeNull();
  });

  it('antetul linistit (pagina unei firme): sigla, limba si intrarea in cont, cu intoarcere pe pagina ei', () => {
    state.pathname = '/f/firma-test';
    renderHeader(null, 'quiet');
    expect(screen.getByRole('link', { name: 'Cozy Home' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('button', { name: 'Switch to English' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Autentificare' })).toHaveAttribute('href', '/login?redirect=%2Ff%2Ffirma-test');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Meniu' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Cere oferte' })).toBeNull();
  });

  it('antetul linistit pentru cine e deja conectat: „Contul meu”', () => {
    state.pathname = '/f/firma-test';
    renderHeader('CLIENT', 'quiet');
    expect(screen.getByRole('link', { name: 'Contul meu' })).toHaveAttribute('href', '/dashboard');
    expect(screen.queryByRole('link', { name: 'Cererile mele' })).toBeNull();
  });
});
