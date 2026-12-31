import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';

const h = vi.hoisted(() => ({ RENDERS: {} as Record<string, unknown>, role: null as string | null }));
vi.mock('@/components/media/renders.generated', () => ({ RENDERS: h.RENDERS }));
vi.mock('@/hooks/use-auth', () => ({ useSessionRole: () => ({ role: h.role, isLoading: false }) }));
vi.mock('../site-header', () => ({ SiteHeader: () => <header /> }));
vi.mock('../site-footer', () => ({ SiteFooter: () => <footer /> }));
vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { LandingPage } = await import('./landing-page');

const ALL = [...['finished', 'exploded', 'sketch', 'mix', 'mix-tall', 'wide-mix'].map((k) => `kitchen-${k}`)];
const ROOMS = ['kitchen', 'living', 'bedroom', 'dressing', 'office', 'bathroom', 'hallway'].map((r) => `room-${r}`);
const publish = (...names: string[]) =>
  names.forEach((n) => (h.RENDERS[n] = { width: 1200, height: 800, hash: 'aaaa1111', widths: [480, 800, 1200], tone: '#c8b59a' }));
const show = (locale: 'ro' | 'en' = 'ro') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
      <LandingPage />
    </NextIntlClientProvider>,
  ).container;
const sections = (c: HTMLElement) => [...c.querySelectorAll('main section')].filter((s) => !s.parentElement?.closest('section'));
// sectiunile de prim nivel, in ordinea paginii: ancora, apoi titlul
const outline = (c: HTMLElement) => sections(c).map((s) => s.id || s.querySelector('h1,h2')?.textContent);

beforeEach(() => {
  for (const name of Object.keys(h.RENDERS)) delete h.RENDERS[name];
  h.role = null;
  // celelalte imagini pot lipsi
  publish('kitchen-finished', 'kitchen-sketch');
});

describe('prima pagina', () => {
  it('raspunde pe rand: ce primesc, ce mobilez, ce risc, cum merge, apoi firmele, ultimele', () => {
    expect(outline(show())).toEqual([
      'Mobilă la comandă Până la trei oferte. Una lângă alta.',
      'Prețul de pornire poate înșela',
      'camere',
      'siguranta',
      'proces',
      'idei',
      '3d',
      'intrebari',
      ro.LandingV2.band.title,
      'firme',
    ]);
  });

  it('titlul spune si ce vindem, si promisiunea; in engleza la fel', () => {
    expect(show('en').querySelector('h1')?.textContent).toBe('Custom furniture Up to three offers. Side by side.');
  });

  it('propozitia despre tabel foloseste chiar cifrele tabelului', () => {
    const block = sections(show())[1];
    const words = block.querySelector('h2 + p')?.textContent?.replace(/\u00a0/g, ' ');
    expect(words).toBe('Firma B pornea de la 19.900 lei. Cu TVA ajunge la 24.079. În tabel vezi totalul, termenul, garanția și ce e inclus.');
    const cells = [...block.querySelectorAll('td')].map((td) => td.textContent?.replace(/\u00a0/g, ' '));
    expect(cells).toContain('19.900 lei');
    expect(cells).toContain('24.079 lei');
  });

  it('blocurile vecine stau pe acelasi fond, fara dungi; doar firmele au fondul lor', () => {
    const own = sections(show()).filter((s) => /(^| )bg-|deep/.test(s.className));
    expect(own.map((s) => s.id)).toEqual(['firme']);
  });

  it('primul ecran cere bucataria lata pe ecranele late si pe cea inalta pe telefon', () => {
    publish(...ALL);
    const hero = sections(show())[0];
    expect(hero.querySelector('img')?.getAttribute('srcset')).toContain('/renders/kitchen-wide-mix.');
    expect(hero.querySelector('source[media="(max-width: 767px)"]')?.getAttribute('srcset')).toContain('/renders/kitchen-mix-tall.');
  });

  it('un singur buton principal al primului ecran, dupa care se ia antetul', () => {
    const c = show();
    const main = c.querySelectorAll('[data-main-cta]');
    expect(main).toHaveLength(1);
    expect(sections(c)[0].contains(main[0])).toBe(true);
    expect(main[0].textContent).toBe('Cere oferte gratuit');
  });
});

describe('prima pagina: ce ramane adevarat orice s-ar schimba in ea', () => {
  it('un singur h1, tabelul exemplu o data, imaginile 3D numite o data', () => {
    const c = show();
    expect(c.querySelectorAll('h1')).toHaveLength(1);
    expect([...c.querySelectorAll('figcaption')].filter((x) => x.textContent === ro.LandingV2.compare.caption)).toHaveLength(1);
    expect(c.textContent?.split(ro.LandingV2.hero.picture)).toHaveLength(2);
  });

  it('ancorele din meniu exista toate, o singura data, si lasa loc antetului', () => {
    const c = show();
    for (const id of ['proces', 'firme', 'intrebari', 'siguranta', 'camere', '3d']) {
      const found = c.querySelectorAll(`[id="${id}"]`);
      expect(found, id).toHaveLength(1);
      expect(found[0].className, id).toMatch(/scroll-mt-/);
    }
    const ids = [...c.querySelectorAll('[id]')].map((e) => e.id);
    expect(ids).toEqual([...new Set(ids)]);
  });

  it('o singura imagine are prioritate, si aceea e in primul ecran', () => {
    publish(...ALL, ...ROOMS);
    const c = show();
    const first = [...c.querySelectorAll('img[fetchpriority="high"]')];
    expect(first).toHaveLength(1);
    expect(first[0].closest('section')).toBe(c.querySelector('main section'));
  });

  it('EN: niciun text lipsa', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const c = show('en');
    expect(c.textContent).not.toMatch(/LandingV2\.|Configurator\./);
    expect(error.mock.calls.filter((x) => String(x[0]).includes('MISSING_MESSAGE'))).toEqual([]);
  });

  it('sub butonul principal: vizitatorului ii spunem si de cont, clientului conectat nu', () => {
    const note = (c: HTMLElement) => c.querySelector('[data-main-cta]')?.parentElement?.querySelector('p')?.textContent?.replace(/\u00a0/g, ' ');
    expect(note(show())).toBe('Fără cont la început, fără obligații.');
    h.role = 'CLIENT';
    expect(note(show())).toBe('Fără obligații.');
  });

  it('firma conectata nu e trimisa sa ceara oferte', () => {
    h.role = 'COMPANY_USER';
    const c = show();
    expect(c.querySelector('a[href="/requests/new"]')).toBeNull();
    expect([...c.querySelectorAll('a[href="/dashboard"]')].every((a) => a.textContent === ro.LandingV2.company.cta)).toBe(true);
  });
});
