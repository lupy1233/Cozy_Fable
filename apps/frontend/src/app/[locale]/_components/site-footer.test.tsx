import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import type { SessionRole } from '@/lib/session-hint';
import { SessionHintProvider } from '@/lib/session-hint-context';
import { AccountFooter } from './account-footer';
import { SiteFooter } from './site-footer';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: () => new Promise(() => {}) };
});
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string | { pathname: string; hash: string }; className?: string }) => (
    <a href={typeof href === 'string' ? href : `${href.pathname}#${href.hash}`} className={className}>
      {children}
    </a>
  ),
  usePathname: () => '/partners',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const show = (ui: React.ReactNode, role: SessionRole | null = null) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="ro" messages={ro}>
        <SessionHintProvider initialRole={role}>{ui}</SessionHintProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
const links = (name: string) => within(screen.getByRole('navigation', { name })).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

describe('SiteFooter', () => {
  it('subsolul intreg: drumurile clientului, ale firmei si paginile legale', () => {
    show(<SiteFooter />);
    expect(links('Pentru clienți')).toEqual([
      ['Cere oferte', '/requests/new'],
      ['Cum funcționează', '/#proces'],
      ['Caietul de idei', '/inspiration'],
      ['Studio 3D', '/studio'],
      ['Ghid de schiță', '/sketch-guide'],
      ['Întrebări', '/#intrebari'],
    ]);
    expect(links('Pentru firme').map(([, href]) => href)).toEqual(['/register?role=company', '/terms/firms', '/firm-rules', '/partners']);
    expect(links('Legal').map(([, href]) => href)).toEqual(['/terms', '/privacy', '/cookies', '/terms']);
    expect(screen.getByRole('button', { name: 'Setări cookie-uri' })).toBeInTheDocument();
  });

  it('pe paginile contului: un rand cu paginile legale si setarile de cookie-uri, pentru client si vizitator', () => {
    for (const role of ['CLIENT', null] as const) {
      const { unmount } = show(<AccountFooter />, role);
      expect(links('Legal').map(([, href]) => href)).toEqual(['/terms', '/privacy', '/cookies']);
      expect(screen.getByRole('button', { name: 'Setări cookie-uri' })).toBeInTheDocument();
      expect(screen.queryByRole('navigation', { name: 'Pentru firme' })).toBeNull();
      unmount();
    }
  });

  it.each(['COMPANY_USER', 'ADMIN'] as const)('%s nu primeste subsolul clientului', (role) => {
    const { container } = show(<AccountFooter />, role);
    expect(container).toBeEmptyDOMElement();
  });
});
