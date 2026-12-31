import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';

// redarile se publica pe rand: sectiunile trebuie sa mearga si fara ele
const renders = vi.hoisted(() => ({ RENDERS: {} as Record<string, unknown> }));
vi.mock('@/components/media/renders.generated', () => renders);
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { TrustBlock } = await import('./trust-block');
const { Road } = await import('./road');
const { RealFurniture, srcSet } = await import('./real-furniture');
const { SeeIt } = await import('./see-it');
const { Faq } = await import('./faq');
const { FirmsBlock } = await import('./firms-block');
const { LandingJsonLd, landingJsonLd } = await import('./json-ld');

const info = { width: 1200, height: 800, hash: 'aaaa1111', widths: [480, 800, 1200], tone: '#c8b59a' };
// ca la publicare: o camera are si `blur`, corpul decupat nu are
const publish = (...names: string[]) => names.forEach((n) => (renders.RENDERS[n] = n === 'cabinet-exploded' ? info : { ...info, blur: 'data:image/webp;base64,AAAA' }));
const show = (node: ReactNode, locale: 'ro' | 'en' = 'ro') =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
      {node}
    </NextIntlClientProvider>,
  );

// textul de pe ecran are spatii fixe dupa cuvintele scurte (glue): pentru comparatie devin spatii obisnuite
const words = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\u00a0/g, ' ');

beforeEach(() => {
  for (const name of Object.keys(renders.RENDERS)) delete renders.RENDERS[name];
});

describe('TrustBlock: „Ce vede o firma”', () => {
  it('numele, adresa si contactele sunt ascunse pana la preluare; proiectul si zona se vad de la inceput', () => {
    show(<TrustBlock />);
    const table = screen.getByRole('table', { name: 'Ce vede o firmă' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Înainte să preia cererea', 'După ce o preia']);
    const rows = within(table)
      .getAllByRole('rowheader')
      .map((head) => [head.textContent, ...within(head.closest('tr')!).getAllByRole('cell').map((c) => c.textContent)]);
    expect(rows).toEqual([
      ['Proiectul, pozele și schițele', 'vede', 'vede'],
      ['Orașul, județul, distanța aproximativă', 'vede', 'vede'],
      ['Bugetul, dacă îl spui', 'vede', 'vede'],
      ['Numele tău', 'ascuns', 'vede'],
      ['Adresa completă', 'ascuns', 'vede'],
      ['Datele de contact', 'ascuns', 'vede'],
    ]);
  });

  it('intai ce se intampla daca iese prost si contractul, abia apoi ce spunem despre firme si pret; tabelul dupa ele', () => {
    const { container } = show(<TrustBlock />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Dacă apare o problemă',
      'Contract scris înainte de orice plată',
      'Firmele sunt verificate la înscriere',
      'Nu plătești nimic pe site',
    ]);
    expect(container.querySelector('ul')!.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Numele și adresa le văd doar firmele care îți preiau cererea.')).toBeTruthy();
    expect(screen.getByText('Camerele de pe pagină sunt imagini 3D.')).toBeTruthy();
  });

  it('spune si ce NU garanteaza verificarea', () => {
    show(<TrustBlock />, 'en');
    expect(screen.getByText('The check covers the company’s details. It does not guarantee the quality of the furniture.')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4);
  });
});

describe('Road: aceeasi bucatarie, din desen in placi si apoi gata', () => {
  const STATES = ['sketch', 'exploded', 'finished'] as const;
  const all = (set: string) => publish(...STATES.map((s) => `${set}-${s}`));
  const pressed = () => screen.getAllByRole('button').findIndex((b) => b.getAttribute('aria-pressed') === 'true') + 1;

  // cat se vede din scena; `past` = s-a trecut de ea, a iesit prin susul ecranului
  type Seen = Partial<IntersectionObserverEntry>;
  const at = (ratio: number, past = false): Seen => ({ intersectionRatio: ratio, isIntersecting: ratio > 0, boundingClientRect: { bottom: past ? -40 : 900 } as DOMRect });

  // jsdom nu are IntersectionObserver: il conducem noi, ca derularea paginii
  function onScreen({ below = true, reduced = false }: { below?: boolean; reduced?: boolean } = {}) {
    let report: (entries: Seen[]) => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private callback: IntersectionObserverCallback) {}
        observe() {
          report = (entries) => this.callback(entries as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
        }
        disconnect() {
          report = () => undefined;
        }
      },
    );
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: below ? window.innerHeight + 200 : 80 } as DOMRect);
    HTMLImageElement.prototype.decode = () => Promise.resolve();
    return async (seen: number | Seen[], past?: boolean) => {
      await act(async () => {
        report(typeof seen === 'number' ? [at(seen, past)] : seen);
        await vi.advanceTimersByTimeAsync(0);
      });
    };
  }
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode;
  });

  it('fara derulare automata (script lipsa, browser vechi): bucataria gata si toate cuvintele', () => {
    all('kitchen');
    show(<Road />);
    expect(screen.getAllByRole('heading', { level: 3 }).map(words)).toEqual(['1 Arăți ce vrei', '2 Firmele calculează', '3 Alegi și urmărești']);
    expect(screen.getByText('În cont vezi etapele bifate de firmă', { exact: false })).toBeTruthy();
    expect(pressed()).toBe(3);
    expect(screen.getAllByRole('img').map((i) => i.getAttribute('alt'))).toEqual([ro.LandingV2.alt.finished]);
  });

  it('fiecare pas e un buton care arata starea lui, inainte si inapoi', () => {
    all('kitchen');
    show(<Road />);
    for (const [n, alt] of [[1, ro.LandingV2.alt.sketch], [2, ro.LandingV2.alt.boards], [3, ro.LandingV2.alt.finished]] as const) {
      fireEvent.click(screen.getAllByRole('button')[n - 1]);
      expect(pressed()).toBe(n);
      expect(screen.getAllByRole('img').map((i) => i.getAttribute('alt'))).toEqual([alt]);
    }
  });

  it('cat e sub ecran se da inapoi la schita; vazuta, trece o data prin placi si ramane gata', async () => {
    const scroll = onScreen();
    all('kitchen');
    show(<Road />);
    expect(pressed()).toBe(1);
    await scroll(0.3);
    await wait(5000);
    expect(pressed()).toBe(1);
    await scroll(0.7);
    await wait(1000);
    expect(pressed()).toBe(2);
    await wait(2000);
    expect(pressed()).toBe(3);
    await scroll(0);
    await scroll(0.9);
    await wait(5000);
    expect(pressed()).toBe(3);
  });

  it('pagina s-a blocat o clipa: placile isi pastreaza timpul lor, nu sunt acoperite imediat', async () => {
    const scroll = onScreen();
    all('kitchen');
    show(<Road />);
    const planned = vi.spyOn(globalThis, 'setTimeout');
    await scroll(1);
    const overdue = planned.mock.calls.filter(([, ms]) => ms && ms < 3000).map(([run]) => run as () => void);
    planned.mockRestore();
    // tot ce era programat pentru primele trei secunde vine deodata, ca dupa o blocare
    act(() => overdue.forEach((run) => run()));
    expect(pressed()).toBe(2);
    await wait(1800);
    expect(pressed()).toBe(2);
    await wait(200);
    expect(pressed()).toBe(3);
  });

  it('o apasare opreste derularea si ramane la pasul ales', async () => {
    const scroll = onScreen();
    all('kitchen');
    show(<Road />);
    await scroll(1);
    await wait(1000);
    fireEvent.click(screen.getAllByRole('button')[0]);
    await wait(10000);
    expect(pressed()).toBe(1);
  });

  it.each([
    ['miscare redusa', { reduced: true }],
    ['deja pe ecran la incarcare (#proces)', { below: false }],
  ])('%s: nu se da nimic inapoi, ramane gata', async (_, how) => {
    const scroll = onScreen(how);
    all('kitchen');
    show(<Road />);
    await scroll(1);
    await wait(10000);
    expect(pressed()).toBe(3);
  });

  it('s-a trecut repede peste ea: ramane gata, nu o schita uitata; doar atinsa si parasita in jos, mai asteapta', async () => {
    const scroll = onScreen();
    all('kitchen');
    show(<Road />);
    await scroll(0.2);
    await scroll(0);
    expect(pressed()).toBe(1);
    await scroll(0.2);
    await scroll(0, true);
    expect(pressed()).toBe(3);
  });

  it('derulare repede: mai multe treceri intr-un singur apel, conteaza cea mai noua', async () => {
    const scroll = onScreen();
    all('kitchen');
    const { unmount } = show(<Road />);
    await scroll([at(0), at(0.2), at(0.8)]);
    await wait(1000);
    expect(pressed()).toBe(2);
    unmount();
    // si invers: a fost vazuta o clipa, dar ultima veste e ca s-a trecut de ea
    const again = onScreen();
    show(<Road />);
    await again([at(0.8), at(0, true)]);
    expect(pressed()).toBe(3);
  });

  it('telefon mic, culcat: scena mai inalta decat ecranul porneste cand il umple', async () => {
    const scroll = onScreen();
    all('kitchen');
    show(<Road />);
    const part = (height: number): Seen => ({ ...at(height / 395), intersectionRect: { height } as DOMRect, rootBounds: { height: 228 } as DOMRect });
    await scroll([part(160)]);
    await wait(1000);
    expect(pressed()).toBe(1);
    await scroll([part(200)]);
    await wait(1000);
    expect(pressed()).toBe(2);
  });

  it('imaginile nu vin: nu se asteapta la nesfarsit, ramane bucataria gata', async () => {
    const scroll = onScreen();
    HTMLImageElement.prototype.decode = () => new Promise(() => undefined);
    all('kitchen');
    show(<Road />);
    await scroll(1);
    await wait(5000);
    expect(pressed()).toBe(3);
  });

  it('nu amesteca seturile: poza lata se foloseste doar cand sunt toate trei', () => {
    all('kitchen');
    publish('story-sketch', 'story-finished');
    const wide = (c: Element) => [...c.querySelectorAll('img')].map((i) => i.getAttribute('src')!.split('/').pop()!.split('.')[0]);
    const { container, unmount } = show(<Road />);
    expect(wide(container)).toEqual(['kitchen-sketch', 'kitchen-exploded', 'kitchen-finished']);
    unmount();
    publish('story-exploded');
    const full = show(<Road />);
    expect(wide(full.container)).toEqual(['story-sketch', 'story-exploded', 'story-finished']);
    // telefonul primeste in continuare pozele 3:2
    expect([...full.container.querySelectorAll('source[media]')].every((s) => s.getAttribute('srcset')!.includes('/kitchen-'))).toBe(true);
  });
});

describe('RealFurniture: fotografii, nu imagini 3D', () => {
  it('patru printuri cu numele lor, incarcate abia cand se apropie, si linkul catre toate ideile', () => {
    const { container } = show(<RealFurniture />);
    const prints = [...container.querySelectorAll('figure')];
    expect(prints.map((p) => p.querySelector('figcaption')?.textContent)).toEqual(['Bucătărie albă cu insulă', 'Bucătărie neagră cu mânere aurii', 'Perete TV cu piatră și lemn', 'Dressing walk-in din stejar']);
    for (const img of container.querySelectorAll('img')) {
      expect(img.getAttribute('loading')).toBe('lazy');
      expect(Number(img.getAttribute('width'))).toBeGreaterThan(0);
      expect(img.getAttribute('sizes')).toBeTruthy();
    }
    expect([...new Set(screen.getAllByRole('link').map((a) => a.getAttribute('href')))]).toEqual(['/inspiration']);
  });

  it('variantele mici ale pozei sunt numite cum le numeste gazda', () => {
    expect(srcSet('https://x.test/a%201.png', { width: 962, small: [500, 800] })).toBe('https://x.test/a%201-p-500.png 500w, https://x.test/a%201-p-800.png 800w, https://x.test/a%201.png 962w');
    expect(srcSet('https://x.test/b.jpg', { width: 2000, small: [] })).toBe('https://x.test/b.jpg 2000w');
  });

  it('o poza care nu vine lasa printul cu numele lui; daca nu vine niciuna, dispare sectiunea', () => {
    const { container } = show(<RealFurniture />);
    const first = container.querySelector('img')!;
    fireEvent.error(first);
    expect(container.querySelectorAll('img')).toHaveLength(3);
    expect(screen.getByText('Bucătărie albă cu insulă')).toBeTruthy();
    for (const img of [...container.querySelectorAll('img')]) fireEvent.error(img);
    expect(container.innerHTML).toBe('');
  });
});

describe('SeeIt: Studio 3D si oferta in 3D', () => {
  it('un singur link catre Studio, cu captura in limba paginii', () => {
    publish('studio-phone', 'studio-phone-en', 'cabinet-exploded', 'room-living');
    const { container, unmount } = show(<SeeIt />);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/studio']);
    expect(container.querySelector('img[src*="/studio-phone."]')).toBeTruthy();
    unmount();
    const english = show(<SeeIt />, 'en');
    expect(english.container.querySelector('img[src*="/studio-phone-en."]')).toBeTruthy();
  });

  it('captura ofertei in 3D, odata publicata, sta pe al doilea telefon, langa corpul desfacut', () => {
    publish('studio-phone', 'cabinet-exploded');
    const before = show(<SeeIt />);
    expect(screen.queryByRole('img', { name: ro.LandingV2.alt.offer })).toBeNull();
    before.unmount();
    publish('offer-phone', 'offer-phone-en');
    const { unmount } = show(<SeeIt />);
    expect(screen.getByRole('img', { name: ro.LandingV2.alt.offer }).getAttribute('src')).toContain('/offer-phone.');
    unmount();
    show(<SeeIt />, 'en');
    expect(screen.getByRole('img', { name: en.LandingV2.alt.offer }).getAttribute('src')).toContain('/offer-phone-en.');
  });

  it('fara redari publicate: nicio rama goala de telefon si nicio bucatarie langa Studio', () => {
    publish('kitchen-finished');
    const { container } = show(<SeeIt />);
    expect(screen.queryByRole('img', { name: ro.LandingV2.alt.studio })).toBeNull();
    expect(container.innerHTML).not.toContain('kitchen-finished');
    expect(screen.getByRole('link', { name: 'Deschide Studio 3D' })).toBeTruthy();
  });

  it('descrierea imaginii spune ce se vede: corpul doar cand e publicat, altfel placile bucatariei', () => {
    publish('kitchen-exploded');
    const { unmount } = show(<SeeIt />);
    expect(screen.getByRole('img', { name: ro.LandingV2.alt.boards })).toBeTruthy();
    expect(screen.queryByRole('img', { name: ro.LandingV2.alt.cabinet })).toBeNull();
    unmount();
    publish('cabinet-exploded');
    show(<SeeIt />);
    expect(screen.getByRole('img', { name: ro.LandingV2.alt.cabinet })).toBeTruthy();
  });

  // corpul desfacut e decupat (fond transparent): o rama sau o culoare in spate ar fi un dreptunghi in jurul lui
  it('corpul decupat sta direct pe pagina, bucataria in rama ei', () => {
    const frame = (c: Element, name: string) => c.querySelector<HTMLImageElement>(`img[src*="/${name}."]`)!;
    publish('kitchen-exploded');
    const kitchen = show(<SeeIt />);
    expect(frame(kitchen.container, 'kitchen-exploded').closest('div')!.className).toContain('bg-surface-3');
    kitchen.unmount();
    publish('cabinet-exploded');
    const { container } = show(<SeeIt />);
    const cabinet = frame(container, 'cabinet-exploded');
    expect(cabinet.style.backgroundColor).toBe('');
    expect(cabinet.closest('div')!.className).not.toMatch(/bg-|shadow/);
  });

  it('spune „cand”: oferta in 3D exista doar daca firma lucreaza in Ofertare', () => {
    show(<SeeIt />);
    expect(screen.getByText(/^Când firma își face oferta cu instrumentul nostru 3D/)).toBeTruthy();
  });
});

describe('Faq si FirmsBlock', () => {
  it('opt intrebari pentru client, cea despre pret prima si deschisa; niciun numar promis', () => {
    const { container } = show(<Faq />);
    const questions = [...container.querySelectorAll('details')];
    expect(questions.map((q) => q.querySelector('summary')!.textContent)).toEqual([
      'Aflu un preț înainte de oferte?',
      'Am nevoie de cont?',
      'Primesc sigur trei oferte?',
      'Cât durează?',
      'Trebuie să accept o ofertă?',
      'Ce urmează după ce aleg?',
      'Nu știu exact ce vreau. Pot cere oferte?',
      'Cum sunt ordonate ofertele?',
    ]);
    expect(questions.map((q) => q.open)).toEqual([true, false, false, false, false, false, false, false]);
    expect(words(questions[2])).toContain('Nu putem promite un număr.');
    expect(words(questions[2])).toContain('Dacă nu avem încă o firmă în zona ta, îți spunem înainte să publici.');
    expect(words(questions[7])).toContain('Ordinea ofertelor nu se cumpără.');
    expect(screen.getAllByRole('link', { hidden: true }).map((a) => a.getAttribute('href'))).toEqual(['/terms']);
  });

  it('firmele: inscriere si reguli, fara preturi si fara fisiere de masina; intrebarile lor stau stranse', () => {
    const { container } = show(<FirmsBlock />);
    expect(screen.getAllByRole('link', { hidden: true }).map((a) => a.getAttribute('href'))).toEqual(['/register?role=company', '/firm-rules', '/firm-rules']);
    expect(container.textContent).not.toMatch(/\d+ lei|\blei\b|CNC|G-code|DXF/i);
    expect(words(container)).toContain('Nu toate planurile includ Ofertare și Producție.');
    const folds = [...container.querySelectorAll('details')];
    expect(folds.map((d) => [d.querySelector('summary')!.textContent, d.open])).toEqual([['Întrebările firmelor', false]]);
    expect(folds[0].querySelectorAll('dt')).toHaveLength(4);
  });
});

describe('ancorele din meniu si subsol', () => {
  it('fiecare sectiune isi pastreaza id-ul si numele', () => {
    const { container } = show(
      <>
        <TrustBlock />
        <Road />
        <RealFurniture />
        <SeeIt />
        <Faq />
        <FirmsBlock />
      </>,
    );
    const sections = [...container.querySelectorAll('section')];
    expect(sections.map((s) => s.id)).toEqual(['siguranta', 'proces', 'idei', '3d', 'intrebari', 'firme']);
    for (const s of sections) {
      expect(s.className).toContain('scroll-mt-');
      expect(document.getElementById(s.getAttribute('aria-labelledby')!)?.tagName).toBe('H2');
    }
  });
});

describe('datele structurate', () => {
  const read = (container: Element) => JSON.parse(container.querySelector('script[type="application/ld+json"]')!.innerHTML) as ReturnType<typeof landingJsonLd>;

  it('spun cine suntem si care e site-ul, fara identitatea juridica a operatorului', () => {
    const { container } = show(<LandingJsonLd locale="ro" />);
    const data = read(container);
    expect(data['@graph'].map((n) => n['@type'])).toEqual(['Organization', 'WebSite', 'FAQPage']);
    expect(data['@graph'][1]).toMatchObject({ inLanguage: 'ro', name: 'Cozy Home' });
    expect(container.querySelector('script')!.innerHTML).not.toMatch(/<|taxID|vatID|address/);
  });

  it.each(['ro', 'en'] as const)('intrebarile din date sunt exact cele de pe pagina, cu aceleasi raspunsuri (%s)', (locale) => {
    const { container } = show(
      <>
        <LandingJsonLd locale={locale} />
        <Faq />
      </>,
      locale,
    );
    const page = read(container)['@graph'][2] as { mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    const visible = [...container.querySelectorAll('details')].map((d) => [words(d.querySelector('summary')), words(d.querySelector('p'))]);
    expect(page.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(visible);
  });
});
