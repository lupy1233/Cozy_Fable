import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { MobileNav, activeHref } from './mobile-nav';

const state = vi.hoisted(() => ({ pathname: '/inspiration/boards' }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, onClick, ...rest }: { children: React.ReactNode; href: string | { pathname: string; hash: string }; onClick?: React.MouseEventHandler }) => (
    <a
      href={typeof href === 'string' ? href : `${href.pathname}#${href.hash}`}
      onClick={(e) => {
        onClick?.(e);
        e.preventDefault(); // jsdom nu navigheaza
      }}
      {...rest}
    >
      {children}
    </a>
  ),
  usePathname: () => state.pathname,
}));

const LINKS = [
  { section: 'proces', label: 'Cum funcționează' },
  { href: '/inspiration', label: 'Caietul de idei' },
  { href: '/partners', label: 'Firme partenere' },
] as const;
const ui = () => (
  <NextIntlClientProvider locale="ro" messages={ro}>
    <MobileNav links={LINKS} action={<a href="#cerere">Cerere nouă</a>} footer={<button type="button">Deconectare</button>} />
    <button type="button">In afara</button>
  </NextIntlClientProvider>
);
const button = () => screen.getByRole('button', { name: 'Meniu' });
const panel = () => screen.queryByRole('navigation', { name: ro.Nav.mainNav });

describe('MobileNav', () => {
  beforeEach(() => {
    state.pathname = '/inspiration/boards';
  });

  it('butonul spune ca e deschis si ce panou deschide; pagina de acum e marcata; actiunea sta prima', () => {
    render(ui());
    expect(button()).toHaveAttribute('aria-expanded', 'false');
    expect(panel()).toBeNull();
    fireEvent.click(button());
    const nav = panel() as HTMLElement;
    expect(button()).toHaveAttribute('aria-expanded', 'true');
    expect(button()).toHaveAttribute('aria-controls', nav.id);
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Cerere nouă', 'Cum funcționează', 'Caietul de idei', 'Firme partenere']);
    expect(within(nav).getByRole('link', { current: 'page' })).toHaveTextContent('Caietul de idei');
    expect(within(nav).getByRole('link', { name: 'Cum funcționează' })).toHaveAttribute('href', '/#proces');
  });

  it('Escape il inchide si da focusul inapoi butonului', () => {
    render(ui());
    fireEvent.click(button());
    within(panel() as HTMLElement).getByRole('link', { name: 'Firme partenere' }).focus();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(panel()).toBeNull();
    expect(button()).toHaveFocus();
  });

  it('un Escape folosit de o fereastra deschisa din meniu nu inchide si meniul', () => {
    render(ui());
    fireEvent.click(button());
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    e.preventDefault();
    act(() => void document.body.dispatchEvent(e));
    expect(panel()).not.toBeNull();
  });

  it('se inchide la alegerea unei legaturi, si spre pagina deja deschisa (ruta nu se schimba)', () => {
    render(ui());
    fireEvent.click(button());
    fireEvent.click(within(panel() as HTMLElement).getByRole('link', { name: 'Caietul de idei' }));
    expect(panel()).toBeNull();
  });

  it('un buton din meniu nu il inchide', () => {
    render(ui());
    fireEvent.click(button());
    fireEvent.click(screen.getByRole('button', { name: 'Deconectare' }));
    expect(panel()).not.toBeNull();
  });

  it('se inchide la o apasare pe pagina de sub el, cand tastatura iese din el si la schimbarea rutei', () => {
    const { rerender } = render(ui());
    fireEvent.click(button());
    fireEvent.click(panel()?.previousElementSibling as Element); // valul dintre pagina si meniu
    expect(panel()).toBeNull();

    fireEvent.click(button());
    act(() => screen.getByRole('button', { name: 'Deconectare' }).focus());
    act(() => screen.getByRole('button', { name: 'In afara' }).focus());
    expect(panel()).toBeNull();

    fireEvent.click(button());
    expect(panel()).not.toBeNull();
    state.pathname = '/partners';
    rerender(ui());
    expect(panel()).toBeNull();
  });
});

describe('activeHref', () => {
  it('alege legatura cea mai apropiata de pagina deschisa', () => {
    expect(activeHref('/marketplace/claims/abc', ['/marketplace', '/marketplace/claims'])).toBe('/marketplace/claims');
    expect(activeHref('/studio-nou', ['/studio'])).toBeNull();
  });
});
