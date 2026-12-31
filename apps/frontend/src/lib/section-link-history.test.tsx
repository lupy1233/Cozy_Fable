import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SectionLinkHistory } from './section-link-history';

const nav = vi.hoisted(() => ({ pathname: '/ro/terms' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const SITE = 'http://localhost:3000';
// starea pe care routerul o pune pe intrarea unei pagini
const router = (of: string) => ({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: [of] });
// element nou de fiecare data: pe acelasi, React nu mai randeaza
const page = () => (
  <>
    <div onClick={(e) => e.nativeEvent.stopImmediatePropagation()}>
      <a href="#sharing">Impartirea</a>
    </div>
    <a href="#service">Serviciul</a>
    <SectionLinkHistory />
  </>
);
const popped = () => new Promise((done) => window.addEventListener('popstate', done, { once: true }));
// pagina, asa cum o lasa routerul: adresa si starea lui in istoric, apoi componenta randata din nou
const open = (path: string) => {
  nav.pathname = path;
  window.history.pushState(router(path), '', path);
};
const press = async (link: string) => {
  const pop = popped();
  fireEvent.click(screen.getByText(link));
  await pop;
};
// sectiune deschisa fara apasare: adresa scrisa de mana, lista de teme din Admin cu tastatura
const openByAddress = (hash: string) => {
  window.history.pushState(null, '', hash);
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
};

describe('SectionLinkHistory', () => {
  const reload = vi.fn();
  beforeEach(() => {
    const real = window.location;
    vi.stubGlobal('location', { get pathname() { return real.pathname; }, get search() { return real.search; }, get href() { return real.href; }, reload });
    open('/ro/terms');
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    reload.mockReset();
    window.history.replaceState(null, '', '/');
  });

  it('o legatura din pagina: intrarea ei primeste starea routerului, la aceeasi adresa', async () => {
    render(page());
    const replace = vi.spyOn(window.history, 'replaceState');
    await press('Serviciul');
    expect(window.history.state).toEqual(router('/ro/terms'));
    expect(replace.mock.calls).toEqual([[router('/ro/terms'), '', `${SITE}/ro/terms#service`]]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('si cand pagina opreste apasarea mai departe', async () => {
    render(page());
    await press('Impartirea');
    expect(window.history.state).toEqual(router('/ro/terms'));
  });

  it('doar partea routerului: locul din formular ramane pe intrarea lui', async () => {
    const form = { ...router('/ro/terms'), loculDinFormular: 3 };
    window.history.replaceState(form, '', '/ro/terms');
    render(page());
    await press('Serviciul');
    expect(window.history.state).toEqual(router('/ro/terms'));
    const pop = popped();
    window.history.back();
    await pop;
    expect(window.history.state).toEqual(form);
  });

  it('o intrare cu stare ramane a routerului', async () => {
    render(page());
    open('/ro/privacy');
    const replace = vi.spyOn(window.history, 'replaceState');
    const pop = popped();
    window.history.back();
    await pop;
    expect(window.history.state).toEqual(router('/ro/terms'));
    expect(replace).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('o intrare fara stare a altei pagini: pagina ei se incarca', async () => {
    window.history.pushState(null, '', '/ro/terms#service');
    const view = render(page());
    open('/ro/privacy');
    view.rerender(page());
    const replace = vi.spyOn(window.history, 'replaceState');
    const pop = popped();
    window.history.back();
    await pop;
    expect(window.location.pathname).toBe('/ro/terms');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('dupa o navigare, legatura din pagina noua primeste starea paginii noi', async () => {
    const view = render(page());
    await press('Serviciul');
    open('/ro/privacy');
    view.rerender(page());
    await press('Serviciul');
    expect(window.history.state).toEqual(router('/ro/privacy'));
    expect(reload).not.toHaveBeenCalled();
  });

  it('cat se incarca alta pagina, sectiunea ramane a paginii de pe ecran si routerul nu e intrebat', async () => {
    const view = render(page());
    // routerul randeaza deja pagina urmatoare, dar pe ecran si in adresa e tot cea veche
    nav.pathname = '/ro/privacy';
    view.rerender(page());
    const replace = vi.spyOn(window.history, 'replaceState');
    await press('Serviciul');
    expect(replace.mock.calls).toEqual([[router('/ro/terms'), '', `${SITE}/ro/terms#service`]]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('o sectiune deschisa fara apasare: o completeaza routerul, nu starea altei pagini', () => {
    const view = render(page());
    fireEvent.click(document.body);
    open('/ro/privacy');
    view.rerender(page());
    const replace = vi.spyOn(window.history, 'replaceState');
    openByAddress('#service');
    expect(replace.mock.calls).toEqual([[null, '', `${SITE}/ro/privacy#service`]]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('nici starea luata inainte ca pagina sa-si schimbe adresa', () => {
    window.history.replaceState(router('cu plata'), '', '/ro/terms?payment=success');
    render(page());
    fireEvent.click(document.body);
    window.history.replaceState(router('fara plata'), '', '/ro/terms');
    const replace = vi.spyOn(window.history, 'replaceState');
    openByAddress('#service');
    expect(replace.mock.calls).toEqual([[null, '', `${SITE}/ro/terms#service`]]);
  });

  it('demontata, nu mai asculta nimic', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const ours = (calls: unknown[][]) => calls.filter(([type]) => type === 'click' || type === 'popstate');
    const view = render(page());
    const added = ours(add.mock.calls);
    expect(added.map(([type]) => type)).toEqual(['click', 'popstate']);
    view.rerender(<a href="#service">Serviciul</a>);
    expect(ours(remove.mock.calls)).toEqual(added);
    const replace = vi.spyOn(window.history, 'replaceState');
    await press('Serviciul');
    expect(replace).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
