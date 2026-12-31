import { act, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';

// Antetul pe prima pagina: bara stravezie cat esti chiar sus, iar „Cere oferte” sta linistit cat se vede butonul mare
// din primul ecran. Pe orice alta pagina, ca pana acum.
const state = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('@/hooks/use-auth', () => ({ useSessionRole: () => ({ role: null, isLoading: false }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string | { pathname: string; hash: string } }) => (
    <a href={typeof href === 'string' ? href : `${href.pathname}#${href.hash}`} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const { PublicHeader } = await import('./public-header');
const { LandingCta } = await import('./landing/landing-cta');

let seen: ((...visible: boolean[]) => void) | null = null;
class Observer {
  constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
    seen = (...visible) => tell(visible.map((isIntersecting) => ({ isIntersecting })));
  }
  observe() {}
  disconnect() {
    seen = null;
  }
}

const show = (withMainButton: boolean) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <PublicHeader />
      {withMainButton && <LandingCta main />}
    </NextIntlClientProvider>,
  );
const button = () => screen.getByRole('link', { name: 'Cere oferte' });
const filled = () => /(^| )bg-walnut( |$)/.test(button().className);
const scrollTo = (y: number) =>
  act(() => {
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
    window.dispatchEvent(new Event('scroll'));
  });

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', Observer);
  state.pathname = '/';
});
afterEach(() => {
  scrollTo(0);
  vi.unstubAllGlobals();
});

describe('prima pagina', () => {
  it('un singur buton plin: cel din antet devine nuc abia cand butonul mare a iesit din ecran', () => {
    show(true);
    expect(filled()).toBe(false);
    act(() => seen?.(false));
    expect(filled()).toBe(true);
    act(() => seen?.(true));
    expect(filled()).toBe(false);
  });

  it('derulare repede in jos si inapoi: browserul aduna vestile, iar ultima hotaraste', () => {
    show(true);
    act(() => seen?.(false, true));
    expect(filled()).toBe(false);
    act(() => seen?.(true, false));
    expect(filled()).toBe(true);
  });

  it('bara e stravezie doar chiar sus', () => {
    show(true);
    const bar = screen.getByRole('banner');
    expect(bar).toHaveAttribute('data-at-top');
    scrollTo(9);
    expect(bar).not.toHaveAttribute('data-at-top');
    scrollTo(0);
    expect(bar).toHaveAttribute('data-at-top');
  });
});

it('pe alta pagina: bara cu suprafata ei si butonul plin de la inceput', () => {
  state.pathname = '/partners';
  show(false);
  expect(screen.getByRole('banner')).not.toHaveAttribute('data-at-top');
  expect(filled()).toBe(true);
});

it('in Studio butonul din antet sta linistit: deschide un formular gol, iar cel plin de sub el duce mobila desenata', () => {
  state.pathname = '/studio';
  show(false);
  expect(filled()).toBe(false);
});
