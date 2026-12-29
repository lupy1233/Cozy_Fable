import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SectionLink, useSectionArrival } from './section-link';

const state = vi.hoisted(() => ({ pathname: '/', navigated: [] as string[] }));
vi.mock('@/i18n/routing', () => ({
  // ca Link-ul lui Next: navigheaza doar daca apasarea n-a fost oprita
  Link: ({ children, href, onClick, ...rest }: { children: React.ReactNode; href: { pathname: string; hash: string }; onClick?: React.MouseEventHandler }) => (
    <a
      href={`/ro#${href.hash}`}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) state.navigated.push(`${href.pathname}#${href.hash}`);
        e.preventDefault();
      }}
      {...rest}
    >
      {children}
    </a>
  ),
  usePathname: () => state.pathname,
}));

function Page({ arrive = false }: { arrive?: boolean }) {
  return (
    <>
      {arrive && <Arrival />}
      <SectionLink id="proces">Cum funcționează</SectionLink>
      <section id="proces">
        <div>
          <h2>Drumul în patru pași</h2>
        </div>
      </section>
    </>
  );
}
function Arrival() {
  useSectionArrival();
  return null;
}
const scrolled = vi.fn();

describe('SectionLink', () => {
  beforeEach(() => {
    state.pathname = '/';
    state.navigated = [];
    scrolled.mockReset();
    Element.prototype.scrollIntoView = scrolled;
    window.history.replaceState(null, '', '/ro');
  });

  it('pe prima pagina: saltul se face pe loc, cu ancora in adresa si citirea pe titlul sectiunii', () => {
    render(<Page />);
    fireEvent.click(screen.getByRole('link', { name: 'Cum funcționează' }));
    expect(state.navigated).toEqual([]);
    expect(window.location.hash).toBe('#proces');
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'Drumul în patru pași' })).toHaveFocus();
  });

  it('a doua apasare pe aceeasi ancora deruleaza din nou, fara inca un pas in istoric', () => {
    render(<Page />);
    const link = screen.getByRole('link', { name: 'Cum funcționează' });
    fireEvent.click(link);
    const steps = window.history.length;
    fireEvent.click(link);
    expect(scrolled).toHaveBeenCalledTimes(2);
    expect(window.history.length).toBe(steps);
  });

  it('cu Ctrl sau dintr-o alta pagina ramane o legatura obisnuita', () => {
    const { rerender } = render(<Page />);
    fireEvent.click(screen.getByRole('link', { name: 'Cum funcționează' }), { ctrlKey: true });
    state.pathname = '/partners';
    rerender(<Page />);
    fireEvent.click(screen.getByRole('link', { name: 'Cum funcționează' }));
    expect(state.navigated).toEqual(['/#proces', '/#proces']);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('o ancora stricata in adresa nu strica pagina', () => {
    window.history.replaceState(null, '', '/ro#%E0%A4%A');
    expect(() => render(<Page arrive />)).not.toThrow();
  });

  it('venirea din alta pagina cu ancora in adresa: citirea trece pe titlu, fara alta derulare', async () => {
    window.history.replaceState(null, '', '/ro#proces');
    render(<Page arrive />);
    await vi.waitFor(() => expect(screen.getByRole('heading', { name: 'Drumul în patru pași' })).toHaveFocus());
    expect(scrolled).not.toHaveBeenCalled();
  });
});
