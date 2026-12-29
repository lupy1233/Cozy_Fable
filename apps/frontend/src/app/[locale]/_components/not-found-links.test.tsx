import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';
import type { SessionRole } from '@/lib/session-hint';
import { SessionHintProvider } from '@/lib/session-hint-context';
import ErrorPage from '../error';
import NotFoundPage from '../not-found';
import { AppHeader } from './app-header';

// „Acasă” e un singur loc: in antetul clientului duce in contul lui, deci butonul spre pagina publica spune „prima pagină”.
vi.mock('@/lib/api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/api')>('@/lib/api')),
  api: () => new Promise(() => {}), // conteaza indiciul de sesiune de pe server
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => '/nu-exista',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('./notification-bell', () => ({ NotificationBell: () => null, BellPlaceholder: () => null }));
vi.mock('./account-menu', () => ({ AccountMenu: () => null }));
// antetul contului, cel adevarat, deasupra paginii (fara subsol)
vi.mock('./public-shell', () => ({
  PublicShell: ({ children }: { children: ReactNode }) => (
    <>
      <AppHeader />
      {children}
    </>
  ),
}));

function show(role: SessionRole | null, page: ReactNode = <NotFoundPage />, locale: 'ro' | 'en' = 'ro') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        <SessionHintProvider initialRole={role}>{page}</SessionHintProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
/** textul si adresa legaturilor; sigla are doar aria-label („Cozy Home”) */
const links = (where: HTMLElement = document.body) =>
  within(where)
    .getAllByRole('link')
    .filter((a) => !a.hasAttribute('aria-label'))
    .map((a) => `${a.textContent} ${a.getAttribute('href')}`);
const moreLinks = () => links(screen.getByRole('navigation', { name: ro.NotFound.moreLinks }));

describe('pagina care nu exista', () => {
  it('clientul conectat: „Acasă” duce mereu in contul lui, iar butonul spre pagina publica are alt nume', () => {
    const { unmount } = show('CLIENT');
    expect(moreLinks()).toEqual(['Cere oferte /requests/new', 'Caietul de idei /inspiration', 'Firme partenere /partners', 'Acasă /dashboard']);
    expect(new Set(links().filter((l) => /acas[ăa]/i.test(l)))).toEqual(new Set(['Acasă /dashboard']));
    expect(links()).toContain('Înapoi la prima pagină /');
    unmount();
    show('CLIENT', <NotFoundPage />, 'en');
    expect(new Set(links().filter((l) => /home/i.test(l)))).toEqual(new Set(['Home /dashboard']));
    expect(links()).toContain('Back to the main page /');
  });

  it('firma si vizitatorul: legaturile lor, ca pana acum', () => {
    const { unmount } = show('COMPANY_USER');
    expect(moreLinks()).toEqual(['Caietul de idei /inspiration', 'Firme partenere /partners', 'Contul meu /dashboard']);
    unmount();
    show(null);
    expect(moreLinks()).toEqual(['Cere oferte /requests/new', 'Caietul de idei /inspiration', 'Firme partenere /partners', 'Autentificare /login']);
  });

  it('pagina de eroare numeste la fel drumul spre prima pagina', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    show(null, <ErrorPage error={new Error('proba')} reset={() => {}} />);
    expect(links()).toEqual(['Înapoi la prima pagină /']);
  });
});
