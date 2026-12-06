import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import { CONSENT_STORAGE_KEY, openCookieSettings, readConsent, writeConsent } from '@/lib/consent';
import type { TrackingConfig } from '@/lib/tracking-config';
import { CookieConsent, CookieSettingsButton } from './cookie-consent';

// Bannerul apare doar cand exista unelte configurate si vizitatorul nu a ales inca; alegerea se
// scrie in browser si ajunge la lib/tracking (testat separat in tracking.test.ts).
const state = vi.hoisted(() => ({ pathname: '/', sync: [] as unknown[][] }));

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  usePathname: () => state.pathname,
}));
vi.mock('@/lib/tracking', () => ({
  syncTracking: (...args: unknown[]) => {
    state.sync.push(args);
    return 'active';
  },
  trackersLoaded: () => false,
  leavingTrackedArea: () => null,
}));

const ALL: TrackingConfig = { gaId: 'G-AB12CD34EF', adsId: 'AW-123456789', pixelId: '123456789012' };
const NONE: TrackingConfig = { gaId: null, adsId: null, pixelId: null };

function renderConsent(config: TrackingConfig) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <CookieConsent config={config} />
      <CookieSettingsButton>Cookie settings link</CookieSettingsButton>
    </NextIntlClientProvider>,
  );
}

describe('CookieConsent', () => {
  beforeEach(() => {
    window.localStorage.clear();
    state.pathname = '/';
    state.sync = [];
  });

  it('fara unelte configurate nu apare niciun banner si nu se sincronizeaza nimic', () => {
    renderConsent(NONE);
    expect(screen.queryByRole('region', { name: 'Cookies' })).not.toBeInTheDocument();
    expect(state.sync).toEqual([]);
  });

  it('cu unelte configurate si fara alegere apare bannerul, cu refuz la fel de usor ca acceptarea', () => {
    renderConsent(ALL);
    const banner = screen.getByRole('region', { name: 'Cookies' });
    expect(banner).toBeInTheDocument();
    const accept = screen.getByRole('button', { name: 'Accept all' });
    const reject = screen.getByRole('button', { name: 'Necessary only' });
    expect(reject.className).toBe(accept.className);
    expect(screen.getByRole('button', { name: 'Let me choose' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cookie Policy' })).toHaveAttribute('href', '/cookies');
    // fara alegere: lib/tracking primeste null (nu porneste nimic)
    expect(state.sync.at(-1)).toEqual([ALL, null, '/']);
  });

  it('„Accept all” salveaza acordul pentru ambele categorii si ascunde bannerul', () => {
    renderConsent(ALL);
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
    expect(readConsent()).toMatchObject({ statistics: true, marketing: true });
    expect(screen.queryByRole('region', { name: 'Cookies' })).not.toBeInTheDocument();
    expect(state.sync.at(-1)?.[1]).toMatchObject({ statistics: true, marketing: true });
  });

  it('„Necessary only” salveaza refuzul si ascunde bannerul', () => {
    renderConsent(ALL);
    fireEvent.click(screen.getByRole('button', { name: 'Necessary only' }));
    expect(readConsent()).toMatchObject({ statistics: false, marketing: false });
    expect(screen.queryByRole('region', { name: 'Cookies' })).not.toBeInTheDocument();
  });

  it('bannerul nu apare in cont sau pe paginile de autentificare', () => {
    for (const pathname of ['/dashboard', '/login', '/requests/new', '/company/wallet']) {
      state.pathname = pathname;
      const { unmount } = renderConsent(ALL);
      expect(screen.queryByRole('region', { name: 'Cookies' })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('bannerul nu mai apare dupa o alegere valabila', () => {
    writeConsent({ statistics: false, marketing: false });
    renderConsent(ALL);
    expect(screen.queryByRole('region', { name: 'Cookies' })).not.toBeInTheDocument();
  });

  it('„Let me choose” deschide setarile; o singura categorie pornita se salveaza singura', () => {
    renderConsent(ALL);
    fireEvent.click(screen.getByRole('button', { name: 'Let me choose' }));
    const dialog = screen.getByRole('dialog', { name: 'Cookie settings' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('Always active')).toBeInTheDocument();
    const statistics = screen.getByRole('switch', { name: 'Statistics' });
    const marketing = screen.getByRole('switch', { name: 'Advertising' });
    expect(statistics).toHaveAttribute('aria-checked', 'false');
    expect(marketing).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Providers: Google')).toBeInTheDocument();
    expect(screen.getByText('Providers: Google, Meta')).toBeInTheDocument();
    fireEvent.click(statistics);
    fireEvent.click(screen.getByRole('button', { name: 'Save choice' }));
    expect(readConsent()).toMatchObject({ statistics: true, marketing: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('butonul din subsol deschide setarile cu alegerea de acum si permite retragerea acordului', () => {
    writeConsent({ statistics: true, marketing: true });
    renderConsent(ALL);
    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings link' }));
    const statistics = screen.getByRole('switch', { name: 'Statistics' });
    expect(statistics).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Advertising' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(statistics);
    fireEvent.click(screen.getByRole('button', { name: 'Save choice' }));
    expect(readConsent()).toMatchObject({ statistics: false, marketing: true });
    expect(state.sync.at(-1)?.[1]).toMatchObject({ statistics: false, marketing: true });
  });

  it('o categorie fara unealta configurata apare ca nefolosita si nu poate fi pornita', () => {
    renderConsent({ gaId: 'G-AB12CD34EF', adsId: null, pixelId: null });
    act(() => openCookieSettings());
    const marketing = screen.getByRole('switch', { name: 'Advertising' });
    expect(marketing).toBeDisabled();
    expect(screen.getByText('This category is not currently used on the site.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Statistics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save choice' }));
    expect(readConsent()).toMatchObject({ statistics: true, marketing: false });
  });

  it('fara nicio unealta, setarile se deschid si arata ca nimic optional nu e folosit', () => {
    renderConsent(NONE);
    act(() => openCookieSettings());
    expect(screen.getByRole('dialog', { name: 'Cookie settings' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Statistics' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Advertising' })).toBeDisabled();
    expect(screen.getAllByText('This category is not currently used on the site.')).toHaveLength(2);
  });

  it('o alegere expirata readuce bannerul', () => {
    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ v: 1, statistics: true, marketing: true, at: Date.now() - 200 * 24 * 60 * 60 * 1000 }),
    );
    renderConsent(ALL);
    expect(screen.getByRole('region', { name: 'Cookies' })).toBeInTheDocument();
    expect(state.sync.at(-1)?.[1]).toBeNull();
  });
});
