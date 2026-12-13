import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingAccessDto } from '@/lib/quoting/types';
import ro from '../../../../messages/ro.json';
import { NoAccessScreen, ReadOnlyBanner } from './access-notice';

// runda 1 2a (heldbody-left-project-renew-same-tab): banda din lista de proiecte, cu si fara editari pastrate in fila;
// runda 2 2a (renew-from-other-project-workspace-same-tab): aceeasi banda in spatiul de lucru al altui proiect
const held = vi.hoisted(() => ({ projects: 0 }));
vi.mock('@/lib/quoting/saver-registry', () => ({ unsavedSummary: () => ({ projects: held.projects, cabinets: held.projects * 2 }) }));
// PL-1: planurile de la GET /billing/plans (grila de pornire; numele vin din Admin)
const billing = vi.hoisted(() => ({ plans: [] as unknown[] }));
vi.mock('@/hooks/use-billing', () => ({ useSubscriptionPlans: () => ({ data: billing.plans }) }));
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

const OFF = { enabled: false, limit: null };
const ON = { enabled: true, limit: null };
const features = (quoting: boolean) => ({
  MARKETPLACE_ACCESS: ON,
  QUOTING_TOOL: quoting ? ON : OFF,
  AI_SKETCH_READS: { enabled: quoting, limit: quoting ? 10 : 0 },
  AI_3D_CHAT: { enabled: quoting, limit: quoting ? 30 : 0 },
  PORTFOLIO_INSPIRATION: OFF,
  BRANDED_REQUEST_FORM: OFF,
});
const GRID = [
  { id: 'p3', tier: 'PLATINUM', nameRo: 'Platinum', nameEn: 'Platinum', priceRon: 2999, features: features(true) },
  { id: 'p1', tier: 'SILVER', nameRo: 'Silver', nameEn: 'Silver', priceRon: 899, features: features(false) },
  { id: 'p2', tier: 'GOLD', nameRo: 'Gold', nameEn: 'Gold', priceRon: 1499, features: features(true) },
];

beforeEach(() => {
  held.projects = 0;
  billing.plans = GRID;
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

// PL-1 (D-OR-24, D-OR-16): pe un plan fara Ofertare apare planul care o deblocheaza (cel mai ieftin cu unealta)
describe('Disponibil cu {plan}', () => {
  const withIntl = (ui: ReactNode) =>
    render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        {ui}
      </NextIntlClientProvider>,
    );

  it('Silver fara proiecte: ecranul Ofertare arata „Disponibil cu Gold”', () => {
    withIntl(<NoAccessScreen />);
    expect(screen.getByTestId('available-with-QUOTING_TOOL').textContent).toBe('Disponibil cu Gold');
  });

  it('numele vine din Admin: Gold redenumit → numele nou; fara nume → eticheta codului', () => {
    billing.plans = GRID.map((p) => (p.tier === 'GOLD' ? { ...p, nameRo: 'Aur' } : p));
    const { unmount } = withIntl(<NoAccessScreen />);
    expect(screen.getByTestId('available-with-QUOTING_TOOL').textContent).toBe('Disponibil cu Aur');
    unmount();
    billing.plans = GRID.map((p) => ({ ...p, nameRo: null, nameEn: null }));
    withIntl(<NoAccessScreen />);
    expect(screen.getByTestId('available-with-QUOTING_TOOL').textContent).toBe('Disponibil cu Gold');
  });

  it('niciun plan cu Ofertare → doar textul general (fara „Disponibil cu”)', () => {
    billing.plans = [GRID[1]];
    withIntl(<NoAccessScreen />);
    expect(screen.queryByTestId('available-with-QUOTING_TOOL')).toBeNull();
    expect(screen.getByText('Vezi planurile')).toBeTruthy();
  });

  it('banda doar-citire: pe un plan fara unealta (Gold → Silver) arata planul; la expirare nu', () => {
    const { unmount } = withIntl(<ReadOnlyBanner access={{ ...access, readOnlyReason: 'PLAN_WITHOUT_FEATURE' }} />);
    expect(screen.getByTestId('available-with-QUOTING_TOOL').textContent).toBe('Disponibil cu Gold');
    expect(screen.getByTestId('quoting-renew').textContent).toBe('Vezi planurile');
    unmount();
    withIntl(<ReadOnlyBanner access={{ ...access, readOnlyReason: 'NO_ACTIVE_SUBSCRIPTION' }} />);
    expect(screen.queryByTestId('available-with-QUOTING_TOOL')).toBeNull();
  });
});
