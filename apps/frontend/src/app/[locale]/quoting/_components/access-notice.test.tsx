import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingAccessDto } from '@/lib/quoting/types';
import ro from '../../../../messages/ro.json';
import { ReadOnlyBanner } from './access-notice';

// runda 1 2a (heldbody-left-project-renew-same-tab): banda din lista de proiecte, cu si fara editari pastrate in fila;
// runda 2 2a (renew-from-other-project-workspace-same-tab): aceeasi banda in spatiul de lucru al altui proiect
const held = vi.hoisted(() => ({ projects: 0 }));
vi.mock('@/lib/quoting/saver-registry', () => ({ unsavedSummary: () => ({ projects: held.projects, cabinets: held.projects * 2 }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const access = {
  mode: 'READ_ONLY',
  readOnlyReason: 'SUBSCRIPTION_EXPIRED',
  lastExpired: null,
  permissions: { viewCosts: true, manageCatalog: true },
  engineVersion: 'x',
  today: '2026-12-12',
  catalogStamp: 'c1',
} as unknown as QuotingAccessDto;

const banner = (newTab?: boolean) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <ReadOnlyBanner access={access} {...(newTab === undefined ? {} : { newTab })} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  held.projects = 0;
});

describe('ReadOnlyBanner', () => {
  it('fara editari pastrate: reinnoirea se deschide in aceeasi fila', () => {
    banner();
    expect(screen.getByTestId('quoting-renew').getAttribute('target')).toBeNull();
  });

  it('cu editari pastrate in fila (proiectul parasit): reinnoirea se deschide in alta fila, ca in proiect', () => {
    held.projects = 1;
    banner();
    const link = screen.getByTestId('quoting-renew');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener');
  });

  it('in spatiul de lucru al unui proiect fara editari pastrate, cu editarile altui proiect tinute in fila: tot in alta fila', () => {
    held.projects = 1;
    banner(false);
    expect(screen.getByTestId('quoting-renew').getAttribute('target')).toBe('_blank');
  });

  it('proiectul deschis isi tine editarile (newTab): in alta fila; nimic tinut nicaieri: aceeasi fila', () => {
    const { unmount } = banner(true);
    expect(screen.getByTestId('quoting-renew').getAttribute('target')).toBe('_blank');
    unmount();
    banner(false);
    expect(screen.getByTestId('quoting-renew').getAttribute('target')).toBeNull();
  });
});
