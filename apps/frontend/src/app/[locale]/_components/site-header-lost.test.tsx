import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { SessionHintProvider } from '@/lib/session-hint-context';
import { loadTwice, SiteHeader } from './site-header';

// Bucata cu antetul contului se incarca separat. Pierduta pe drum (retea slaba), nu are voie sa dea jos pagina.
const tries = vi.hoisted(() => ({ n: 0 }));
vi.mock('./app-header', () => {
  tries.n += 1;
  throw new Error('ChunkLoadError');
});
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={String(href)}>{children}</a>,
  usePathname: () => '/partners',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

it('antetul contului nu se mai incarca: mai incearca o data, apoi clientul vede antetul public, iar pagina ramane', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <SessionHintProvider initialRole="CLIENT">
          <SiteHeader />
          <p>pagina</p>
        </SessionHintProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('navigation', { name: ro.Nav.mainNav }, { timeout: 6000 })).toBeInTheDocument();
  expect(screen.getByText('pagina')).toBeInTheDocument();
  expect(tries.n).toBeGreaterThanOrEqual(1);
}, 10_000);

it('pierdut o singura data: a doua incercare il aduce, dupa o pauza, si nu mai e ceruta a treia', async () => {
  const wait = vi.fn(async () => undefined), load = vi.fn<() => Promise<string>>();
  load.mockRejectedValueOnce(new Error('ChunkLoadError')).mockResolvedValue('antetul contului');
  await expect(loadTwice(load, wait)).resolves.toBe('antetul contului');
  expect([load.mock.calls.length, wait.mock.calls.length]).toEqual([2, 1]);
  /* pierdut de tot: doar doua cereri, apoi hotaraste cine a cerut */
  const never = vi.fn(async () => { throw new Error('ChunkLoadError'); });
  await expect(loadTwice(never, wait)).rejects.toThrow('ChunkLoadError');
  expect(never).toHaveBeenCalledTimes(2);
});
