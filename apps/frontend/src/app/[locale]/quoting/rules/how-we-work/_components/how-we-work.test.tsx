import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { newFirmSections, production as engine } from '@marketplace/pricing';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUOTING_KEYS } from '@/hooks/use-quoting';
import { ApiError } from '@/lib/api';
import { clearQuotingMemory } from '@/lib/quoting/saver-registry';
import type { QuotingAccessDto } from '@/lib/quoting/types';
import en from '../../../../../../messages/en.json';
import ro from '../../../../../../messages/ro.json';
import HowWeWorkPage from '../page';
import { HowWeWork } from './how-we-work';
import { agreeAll, applyAnswers, askedQuestions, FIRST_QUESTIONS, firmRules, questionById, questionProgress, type AnswersBody } from './registry';

// Ecranul „Cum lucreaza firma”: raspunsurile se salveaza unul cate unul prin PATCH /quoting/rules/answers. Serverul de aici imbina ca
// cel adevarat (apps/backend, rule-answers.ts); corpul de proba e calculat de motorul adevarat.
type Rec = Record<string, unknown>;
// Fiecare scriere muta `updatedAt`; cu alta versiune in If-Match raspunde 409 si nu scrie nimic.
const calls: { path: string; method: string; body: AnswersBody | undefined; seen: string | undefined }[] = [];
let stored: Rec, advanced: Rec, version: number, refuse: Error | null, hold: Promise<void> | null, manager = true;
const stamp = () => (version ? `2026-12-30T08:00:${String(version).padStart(2, '0')}.000Z` : null);
/** catalogul firmei: articolele si care e ales la fiecare rol */
const article = (id: string, name: string, more: Rec = {}) => ({ id, name, nameEn: null, supplierCode: null, thicknessMm: null, ...more });
let catalog: Rec | Error;
/** un coleg raspunde de pe alt calculator */
const colleague = (body: AnswersBody) => { stored = applyAnswers(stored, body); version += 1; };
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET', body = init?.body ? (JSON.parse(String(init.body)) as AnswersBody) : undefined;
    const seen = (init?.headers as Record<string, string> | undefined)?.['If-Match'];
    if (path.startsWith('/quoting/catalog')) { if (catalog instanceof Error) throw catalog; return catalog; }
    if (path === '/quoting/access') return { mode: 'FULL', readOnlyReason: null, permissions: { viewCosts: true, manageCatalog: manager } };
    calls.push({ path, method, body, seen });
    if (method === 'PATCH') {
      await hold;
      if (refuse) throw refuse;
      if (seen !== (stamp() ?? 'none')) throw new ApiError('CONCURRENT_MODIFICATION', 409, 'The rules changed since they were read', { updatedAt: stamp() });
      stored = applyAnswers(stored, body!);
      version += 1;
    }
    const firm = newFirmSections();
    return { sections: { ...firm, advanced: { ...firm.advanced, ...advanced }, production: stored }, schemaVersion: 1, updatedAt: stamp(), isDefault: false, rates: { eurRate: 5, eurRateUpdatedAt: null } };
  }),
}));
vi.mock('@/lib/require-auth', () => ({ useRequireAuth: () => ({ status: 'ok' }), RoleOnlyScreen: () => null }));
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));
/* ca in Next: adresa schimbata cu pushState / replaceState / „inapoi” ajunge in useSearchParams */
vi.mock('next/navigation', async (orig) => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (on: () => void) => { window.addEventListener('place', on); window.addEventListener('popstate', on); return () => { window.removeEventListener('place', on); window.removeEventListener('popstate', on); }; };
  return { ...(await orig<Rec>()), useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search, () => window.location.search)) };
});
for (const name of ['pushState', 'replaceState'] as const) {
  const real = window.history[name].bind(window.history);
  window.history[name] = (...args: Parameters<History['pushState']>) => { real(...args); window.dispatchEvent(new Event('place')); };
}

const PAGE = '/ro/quoting/rules/how-we-work';
/* `keep` = regulile raman cum le-a lasat firma pana aici */
function open({ search = '', production = {}, old = {}, canEdit = true, viewCosts = true, lang = 'ro' as 'ro' | 'en', keep = false } = {}) {
  if (!keep) stored = production;
  advanced = old;
  window.history.replaceState(null, '', `${PAGE}${search}`);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }), renewed = vi.spyOn(qc, 'invalidateQueries');
  /* StrictMode ca in dezvoltare: fiecare efect porneste de doua ori */
  render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale={lang} messages={lang === 'ro' ? ro : en} timeZone="Europe/Bucharest">
          <HowWeWork access={{ permissions: { viewCosts, manageCatalog: canEdit } } as QuotingAccessDto} canEdit={canEdit} />
        </NextIntlClientProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  return { user: userEvent.setup(), qc, renewed, asked: () => qc.getQueryState(QUOTING_KEYS.catalog('v2'))?.fetchStatus };
}
const T = ro.Quoting.howWeWork;
const sent = () => calls.filter((c) => c.method === 'PATCH').map((c) => ({ path: c.path, ...c.body }));
const question = async (id: string) => { await waitFor(() => expect(screen.getByTestId('how-question')).toHaveAttribute('data-question', id)); return screen.getByTestId('how-question'); };
const main = () => screen.getByTestId('question-main');
const box = (path: string) => screen.getByTestId(`answer-${path}`);
/* butoanele ferestrei: cautate doar in ea, fiindca o cautare dupa rol in toata pagina cu capitole tine secunde pe un calculator ocupat */
const inWindow = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name });
/* ferestrele trec prin toate cele ~60 de raspunsuri de cateva ori */
const SLOW = 20_000;
const at = (o: unknown, path: string) => path.split('.').reduce<unknown>((x, k) => (x as Rec | undefined)?.[k], o);

beforeEach(() => { clearQuotingMemory(); calls.length = 0; version = 0; refuse = null; hold = null; catalog = { items: [], roleDefaults: {}, stalePriceDays: 90 }; });

describe('capitolele', () => {
  it('spun raspunsurile in cuvinte si numara intrebarile pentru primul corp', async () => {
    open();
    const total = askedQuestions(firmRules({}), FIRST_QUESTIONS).length;
    expect(await screen.findByRole('heading', { name: `Primul corp: 0 din ${total} de răspunsuri` })).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByTestId('how-row-carcass.bottom')).toHaveTextContent('Lateralelestau pe fund');
    expect(screen.getByTestId('how-row-fronts.gapMm')).toHaveTextContent('1,5 mm');
    expect(screen.getByTestId('how-next')).toHaveTextContent('Cum stau lateralele față de fund?');
    /* ce tine de o marca se vede ca neconfirmat; ce e de verificat se foloseste deja, deci are alt cuvant */
    expect(screen.getByTestId('how-row-hinges.fix')).toHaveAttribute('data-state', 'BRAND');
    expect(screen.getByTestId('how-row-hinges.fix')).toHaveTextContent('De confirmat');
    expect(screen.getByTestId('how-row-carcass.backGapMm')).not.toHaveTextContent('De confirmat');
  });

  it('la gaurile inca neconfirmate se citeste intai ce se face acum, apoi propunerea; la fel in lista si in textul copiat', async () => {
    const { user } = open();
    expect(await screen.findByTestId('how-row-drawers.runner')).toHaveTextContent('alt model, găurit după șablonpropunere: Häfele Matrix Runner UM A, 30 kg');
    expect(screen.getByTestId('how-row-hinges.fix')).toHaveTextContent('cu șuruburi, fără găuri în programpropunere: cu dibluri');
    /* glisiera e inca dupa sablon, deci gaurile ei nu se dau deloc */
    expect(screen.getByTestId('how-row-drawers.runnerHoles')).toHaveTextContent('fără găuri în programpropunere: ');
    /* unde se lucreaza deja cu valoarea completata nu e nimic de propus */
    expect(screen.getByTestId('how-row-fronts.gapMm')).not.toHaveTextContent('propunere');
    await user.click(screen.getByTestId('how-list'));
    await user.click(await screen.findByTestId('how-filter-BRAND'));
    const row = screen.getByTestId('how-list-drawers.runner').closest('li')!;
    expect(row).toHaveTextContent('la noi: alt model, găurit după șablonpropunere: Häfele Matrix Runner UM A, 30 kg');
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(screen.getByTestId('how-copy'));
    expect(write.mock.lastCall![0]).toMatch(/- .*; la noi: alt model, găurit după șablon; propunere: Häfele Matrix Runner UM A, 30 kg; De confirmat/);
  }, SLOW);

  it('„3 de aflat” deschide chiar intrebarile acelea; lista porneste cu ele cand nu e nimic schimbat', async () => {
    const { user } = open({ production: { later: ['hinges.endMm', 'fronts.gapMm'] } });
    await user.click(await screen.findByRole('button', { name: '2 de aflat' }));
    const list = await screen.findByTestId('how-answers');
    expect(screen.getByTestId('how-filter-LATER')).toHaveAttribute('aria-pressed', 'true');
    expect(within(list).getByTestId('how-list-hinges.endMm')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T.question.toChapters }));
    await user.click(await screen.findByTestId('how-list'));
    await waitFor(() => expect(screen.getByTestId('how-filter-LATER')).toHaveAttribute('aria-pressed', 'true'));
    await user.click(screen.getByTestId('how-filter-CHANGED'));
    expect(screen.getByTestId('how-empty')).toHaveTextContent(T.list.emptyCHANGED);
  });

  it('cu ceva schimbat, lista porneste cu schimbarile', async () => {
    const { user } = open({ production: { construction: { fronts: { gapMm: 4 } }, later: ['hinges.endMm'] } });
    await user.click(await screen.findByTestId('how-list'));
    expect(await screen.findByTestId('how-filter-CHANGED')).toHaveAttribute('aria-pressed', 'true');
  });

  it('capitolul cu o singura intrebare lasata pe mai tarziu se continua chiar cu ea', async () => {
    const all = agreeAll(firmRules({})).body.production as Rec, { screwPattern: _, ...hinges } = all.hinges as Rec;
    const { user } = open({ production: { ...all, hinges, later: ['hinges.fix'] } });
    const button = await screen.findByTestId('how-open-doors');
    expect(button).toHaveTextContent(T.chaptersView.resume);
    await user.click(button);
    await question('hinges.fix');
  });

  it('„Mai multe cote” sta inchis si ramane deschis la intoarcere', async () => {
    const { user } = open();
    const more = await screen.findByTestId('how-more-body');
    expect(more).not.toHaveAttribute('open');
    await user.click(within(more).getByText(/Mai multe cote/));
    await waitFor(() => expect(screen.getByTestId('how-more-body')).toHaveAttribute('open'));
    await user.click(screen.getByTestId('how-row-sizes.new'));
    await question('sizes.new');
    await user.click(screen.getByTestId('question-back'));
    await waitFor(() => expect(screen.getByTestId('how-more-body')).toHaveAttribute('open'));
  });

  it('„Toate sunt ca la noi” salveaza doar cotele sigure ale capitolului si spune ce ramane de intrebat', async () => {
    const { user } = open();
    await user.click(await screen.findByTestId('how-agree-doors'));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Rostul, pe fiecare latură: 1,5 mm');
    expect(dialog).toHaveTextContent('O întrebare rămâne de răspuns separat, fiindcă ține de o marcă sau trebuie verificată: Balamaua, prinsă de ușă.');
    expect(dialog).toHaveTextContent('Balamaua, prinsă de ușă');
    await user.click(within(dialog).getByRole('button', { name: T.agreeChapter.confirm }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(at(sent()[0]!.production, 'construction.fronts.gapMm')).toBe(3);
    expect(at(sent()[0]!.production, 'hinges.screwPattern')).toBeUndefined();
    expect(await screen.findByTestId('how-note')).toHaveTextContent('din „Ușile și balamalele”');
    expect(screen.queryByRole('dialog')).toBeNull();
  }, SLOW);

  it.each([
    ['how-agree-doors', T.agreeChapter.confirm],
    ['how-agree-all', T.agreeAll.confirm],
  ])('un raspuns scris si nesalvat nu se confirma pe deasupra (%s): fereastra o spune, cota de pornire nu se salveaza, iar nimeni nu e „coleg”', async (button, confirm) => {
    const { user } = open({ search: '?q=hinges.endMm&in=chapter' });
    await question('hinges.endMm');
    await user.clear(box('hinges.endMm'));
    await user.type(box('hinges.endMm'), '110');
    await user.click(screen.getByTestId('question-back'));
    await user.click(await screen.findByTestId(button));
    const typed = T.q.hinges.endMm.short;
    expect(screen.getByTestId('agree-typed')).toHaveTextContent(`Un răspuns scris de tine nu e salvat încă și nu intră aici; salvează-l la întrebarea lui: ${typed}.`);
    expect(screen.getByTestId('agree-lines')).not.toHaveTextContent(typed);
    await user.click(inWindow(confirm));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(at(sent()[0]!.production, 'construction.fronts.gapMm')).toBe(3);
    expect(at(sent()[0]!.production, 'hinges.endMm')).toBeUndefined();
    await screen.findByTestId('how-note');
    /* nu mai e nimic de confirmat in capitol: ramane doar raspunsul scris */
    expect(screen.queryByTestId('how-agree-doors')).toBeNull();
    await user.click(screen.getByTestId('how-row-hinges.endMm'));
    await question('hinges.endMm');
    expect(box('hinges.endMm')).toHaveValue('110');
    expect(screen.queryByTestId('question-error')).toBeNull();
    await user.click(main());
    await waitFor(() => expect(at(stored, 'hinges.endMm')).toBe(110));
  }, SLOW);

  it('o cota scrisa si pusa la loc, apoi confirmata: la urmatoarea schimbare nimeni nu e luat drept altcineva', async () => {
    const { user } = open({ search: '?q=hinges.endMm&in=chapter' });
    await question('hinges.endMm');
    await user.clear(box('hinges.endMm'));
    await user.type(box('hinges.endMm'), '110');
    await user.clear(box('hinges.endMm'));
    await user.type(box('hinges.endMm'), '100');
    await user.click(screen.getByTestId('question-back'));
    await user.click(await screen.findByTestId('how-agree-doors'));
    await user.click(inWindow(T.agreeChapter.confirm));
    await waitFor(() => expect(sent()).toHaveLength(1));
    await user.click(await screen.findByTestId('how-row-hinges.endMm'));
    await question('hinges.endMm');
    await user.clear(box('hinges.endMm'));
    await user.type(box('hinges.endMm'), '120');
    expect(screen.queryByTestId('question-error')).toBeNull();
    await user.click(main());
    await waitFor(() => expect(at(stored, 'hinges.endMm')).toBe(120));
  }, SLOW);
});

describe('o intrebare', () => {
  it('raspunsul completat se confirma dintr-o apasare, se scrie si cand e egal cu pornirea, apoi vine intrebarea urmatoare', async () => {
    const { user, renewed } = open();
    await user.click(await screen.findByTestId('how-begin'));
    await question('carcass.bottom');
    expect(screen.getByTestId('question-position')).toHaveTextContent(/Corpul · 1 din \d+/);
    expect(screen.getByRole('radio', { name: /Stau pe fund/ })).toBeChecked();
    expect(main()).toHaveTextContent(T.actions.agree);
    await user.click(main());
    await question('carcass.railWidthMm');
    expect(sent()).toEqual([{ path: '/quoting/rules/answers', production: { construction: { carcass: { bottom: 'UNDER_SIDES' } } } }]);
    /* valoarea de pornire, confirmata: in proiecte nu se schimba nimic, deci pagina nu spune ca se recalculeaza */
    expect(screen.getByTestId('how-note').textContent).toBe(T.actions.saved);
    /* focusul e pe titlul intrebarii noi */
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
    /* o confirmare fara schimbare nu recalculeaza proiectele */
    expect(renewed).not.toHaveBeenCalled();
  });

  it('un raspuns schimbat: Enter in camp salveaza, virgula e buna, iar ofertele se recalculeaza', async () => {
    const { user, renewed } = open({ search: '?q=fronts.gapMm' });
    await question('fronts.gapMm');
    const gap = box('construction.fronts.gapMm');
    expect(gap).toHaveValue('1,5');
    await user.clear(gap);
    await user.type(gap, '2,25');
    expect(main()).toHaveTextContent(T.actions.save);
    expect(screen.getByRole('button', { name: 'Înapoi la 1,5 mm' })).toBeInTheDocument();
    await user.type(gap, '{Enter}');
    await waitFor(() => expect(sent()).toHaveLength(1));
    /* rostul se intreaba pe latura si se scrie intreg */
    expect(sent()[0]!.production).toEqual({ construction: { fronts: { gapMm: 4.5 } } });
    await waitFor(() => expect(renewed).toHaveBeenCalled());
    expect(screen.getByTestId('how-note').textContent).toBe(T.actions.savedChanged);
  });

  it('gaurile legate de o marca pornesc abia dupa raspuns, deci si confirmarea propunerii recalculeaza proiectele', async () => {
    const { user } = open({ search: '?q=hinges.fix' });
    await question('hinges.fix');
    await user.click(main());
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('how-note').textContent).toBe(T.actions.savedChanged));
  });

  it('„Intra in” spune ce se schimba la alegerile de acum: cantul ajunge in programe doar cand se gaureste inainte de cant', async () => {
    open({ search: '?q=bands.bodyMm' });
    expect(await question('bands.bodyMm')).toHaveTextContent('Intră în: lista de debitare, fișe și ce ai de cumpărat.');
    cleanup();
    open({ search: '?q=bands.bodyMm', production: { files: { programSize: 'CUT' } } });
    expect(await question('bands.bodyMm')).toHaveTextContent('Intră în: lista de debitare, programele de găurire, fișe și ce ai de cumpărat.');
  });

  describe('o regula mai veche, din fila cu toate cotele', () => {
    it('prinderea aleasa acolo se vede ca raspuns, iar alt raspuns o sterge: altfel masina ar gauri in continuare dupa ea', async () => {
      const { user } = open({ search: '?q=joints.hidden', production: { joinery: { system: 'ECCENTRIC', seen: 'CUP25' } } });
      await question('joints.hidden');
      expect(screen.getByRole('radio', { name: /excentric/i })).toBeChecked();
      await user.click(screen.getByRole('radio', { name: /euroșurub/i }));
      await user.click(main());
      await waitFor(() => expect(sent()[0]).toMatchObject({ production: { construction: { joints: { screw: 'EURO' } } }, unset: ['joinery.system'] }));
      expect([at(stored, 'construction.joints.screw'), at(stored, 'joinery.system'), at(stored, 'joinery.seen')]).toEqual(['EURO', undefined, 'CUP25']);
    });

    it('grila de 32: prima prindere e cota de acolo, cu drumul spre ea; alta cota trece la distante egale', async () => {
      const { user } = open({ search: '?q=joints.endMm', production: { construction: { joints: { screw: 'CAM' } }, joinery: { grid: 'SNAP32', frontMm: 40 } } });
      await question('joints.endMm');
      const first = box('construction.joints.endMm'), note = screen.getByTestId('question-grid');
      expect(first).toHaveValue('40');
      expect(note).toHaveTextContent('prima la 40 mm');
      expect(within(note).getByRole('link')).toHaveAttribute('href', '/quoting/rules?tab=production&group=joinery');
      expect(main()).toHaveTextContent(T.actions.next);
      await user.clear(first);
      await user.type(first, '60{Enter}');
      await waitFor(() => expect(sent()[0]).toMatchObject({ production: { construction: { joints: { endMm: 60 } } }, unset: ['joinery.grid'] }));
    });
  });

  describe('langa raspuns, ce il muta sau il opreste', () => {
    it('placa intreaga sub blat: intrebarile despre traverse o spun, cu drumul spre setare', async () => {
      const advancedTab = { worktopRails: false };
      for (const id of ['carcass.railWidthMm', 'bands.where']) {
        open({ search: `?q=${id}`, old: advancedTab });
        await question(id);
        expect(screen.getByTestId('question-no-rails')).toHaveTextContent('sub blat vine o placă întreagă');
        expect(within(screen.getByTestId('question-no-rails')).getByRole('link', { name: T.question.advancedLink })).toHaveAttribute('href', '/quoting/rules?tab=advanced');
        expect(screen.queryByTestId('question-not-asked')).toBeNull();
        cleanup();
      }
      open({ search: '?q=bands.where' });
      await question('bands.where');
      expect(screen.queryByTestId('question-no-rails')).toBeNull();
    });

    it('alta cutie de sertar decat cea pe glisiere ascunse: spune unde se scriu cotele ei', async () => {
      const { user } = open({ search: '?q=drawers.kind' });
      await question('drawers.kind');
      expect(screen.queryByTestId('question-box-sizes')).toBeNull();
      await user.click(screen.getByRole('radio', { name: /glisiere cu bile/ }));
      expect(within(screen.getByTestId('question-box-sizes')).getByRole('link', { name: T.question.advancedLink })).toHaveAttribute('href', '/quoting/rules?tab=advanced');
    });

    it('corpul cu excentrice: gaurile de euro-surub sunt doar ale cutiei de sertar', async () => {
      open({ search: '?q=joints.euroHoles', production: { construction: { joints: { screw: 'CAM' } }, joinery: { boxJoint: 'MINIFIX' } } });
      await question('joints.euroHoles');
      expect(screen.getByTestId('question-euro-box')).toHaveTextContent('doar cutia de sertar');
    });

    it('randul din fata mutat de motor: spune unde se da de fapt, la amandoua cotele de care tine', async () => {
      const rules = { construction: { shelves: { frontMm: 40 } }, shelves: { frontMm: 37 } }, cover = engine.shelfFrontCover(firmRules(rules).construction);
      const { user } = open({ search: '?q=shelves.rowMm', production: rules });
      await question('shelves.rowMm');
      const row = () => screen.getByTestId('question-row');
      expect(row()).toHaveTextContent(`se dă la ${37 + 32} mm, nu la 37 mm: suportul stă la cel puțin ${cover} mm`);
      await user.click(within(row()).getByRole('button'));
      await question('shelves.setbackMm');
      expect(row()).toHaveTextContent('retrasă cu 40 mm');
      const setback = box('construction.shelves.frontMm');
      await user.clear(setback);
      await user.type(setback, String(37 - cover));
      expect(screen.queryByTestId('question-row')).toBeNull();
    });
  });

  it('raspunsul ales se scrie mai apasat decat celelalte, care raman subtiri', async () => {
    open({ search: '?q=carcass.bottom' });
    await question('carcass.bottom');
    const labels = screen.getAllByRole('radio').map((r) => [(r as HTMLInputElement).checked, r.closest('label')!.className] as const);
    expect(labels.length).toBeGreaterThan(1);
    for (const [on, look] of labels) expect(look.split(' '), look).toContain(on ? 'font-semibold' : 'font-normal');
  });

  it('pe telefon variantele stau inaintea avertizarii despre marca sau de verificat', async () => {
    for (const [id, note] of [['hinges.fix', 'question-brand'], ['plinth.kind', 'question-confirm']] as const) {
      open({ search: `?q=${id}` });
      await question(id);
      expect(screen.getByTestId(note)).toHaveClass('max-sm:order-1');
      expect(screen.getByTestId('question-answer')).toHaveClass('flex', 'flex-col');
      cleanup();
    }
  });

  it('fara semnal: spune pe loc ca nu s-a salvat, raspunsul ramane scris, iar dupa ce revine reteaua a doua apasare il salveaza', async () => {
    const { user } = open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    const end = box('hinges.endMm');
    await user.clear(end);
    await user.type(end, '110');
    onlineManager.setOnline(false);
    refuse = new TypeError('Failed to fetch');
    try {
      await user.click(main());
      expect(await screen.findByTestId('question-error')).toHaveTextContent(ro.Quoting.errors.network);
      expect(end).toHaveValue('110');
      expect(end).toBeEnabled();
    } finally {
      onlineManager.setOnline(true);
      refuse = null;
    }
    await user.click(main());
    await waitFor(() => expect(stored).toEqual({ hinges: { endMm: 110 } }));
  });

  describe('laterala de sertar', () => {
    const SIDES = 'construction.drawers.sideHeightsMm', heights = () => within(box(SIDES)).getAllByRole('textbox').map((x) => (x as HTMLInputElement).value);
    it('cea mai joasa e cea care se poate face; una mai joasa nu se salveaza, cu limita spusa in cuvinte', async () => {
      const { user } = open({ search: '?q=drawers.sideHeightsMm' });
      await question('drawers.sideHeightsMm');
      expect(heights()).toEqual(['90', '200', '400']);
      expect(box(SIDES)).toHaveTextContent('Sub 90 mm nu mai încap găurile cutiei și glisiera.');
      expect(box(SIDES)).toHaveTextContent('Între 90 și 500 mm');
      const first = within(box(SIDES)).getAllByRole('textbox')[0]!;
      await user.clear(first);
      await user.type(first, '60');
      await user.click(main());
      expect(sent()).toEqual([]);
      expect(within(box(SIDES)).getByRole('alert')).toHaveTextContent('Scrie o valoare între 90 și 500 mm.');
      expect(first).toHaveFocus();
    });
    it('una de 60, salvata de dinainte, se vede cum e, cu nota ei; trecerea mai departe nu o schimba, iar salvarea o cere buna', async () => {
      const production = { construction: { drawers: { sideHeightsMm: [60, 200] } } };
      const { user } = open({ search: '?q=drawers.sideHeightsMm&in=chapter', production });
      await question('drawers.sideHeightsMm');
      expect(heights()).toEqual(['60', '200']);
      expect(screen.getByTestId('question-outside')).toHaveTextContent('Ai salvat o laterală de 60 mm, dar cea mai joasă care se poate face are 90 mm');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(await screen.findByTestId('question-change')).not.toHaveAttribute('data-mode', 'WAITING');
      expect(main()).toHaveTextContent(T.actions.next);
      await user.click(main());
      await question('drawers.boxSizes');
      expect([sent(), stored]).toEqual([[], production]);
      await user.click(screen.getByTestId('question-back'));
      await question('drawers.sideHeightsMm');
      await user.click(within(box(SIDES)).getByRole('button', { name: T.table.remove.replace('{value}', '200') }));
      await user.click(main());
      expect(within(box(SIDES)).getByRole('alert')).toHaveTextContent('între 90 și 500 mm');
      expect(sent()).toEqual([]);
    });
    it('fundul cutiei mutat mai sus: spune ca laterala din lista a ramas prea joasa si duce la ea', async () => {
      const { user } = open({ search: '?q=drawers.boxSizes', production: { construction: { drawers: { sideHeightsMm: [90, 200] } } } });
      await question('drawers.boxSizes');
      expect(screen.queryByTestId('question-sides')).toBeNull();
      const lift = box('construction.drawers.bottomLiftMm');
      await user.clear(lift);
      await user.type(lift, '14');
      expect(screen.getByTestId('question-sides')).toHaveTextContent('cea mai joasă laterală posibilă are 93 mm, iar în lista ta e una de 90 mm');
      await user.click(within(screen.getByTestId('question-sides')).getByRole('button', { name: T.question.sidesLink }));
      await question('drawers.sideHeightsMm');
      /* raspunsul de dincolo nu s-a pierdut */
      expect(screen.getByTestId('how-unsaved')).toHaveTextContent('Cotele cutiei');
    });
  });

  describe('articolul din catalogul firmei', () => {
    const items = [
      article('band', 'Cant 22×0,4', { supplierCode: 'C-04', thicknessMm: 0.4 }), article('thick', 'Cant 23×2', { thicknessMm: 2 }),
      article('slide', 'Glisiere cu bile 450', { nameEn: 'Ball-bearing runners 450' }), article('system', 'Sertar cu laterale de metal'),
    ];
    const roleDefaults = { EDGE_BAND_THIN: 'band', EDGE_BAND_THICK: 'thick', DRAWER_BALL_SLIDE: 'slide', DRAWER_BOX_SYSTEM: 'system' };
    it('sub grosimea cantului: articolul, cu grosimea lui cand e alta decat raspunsul', async () => {
      catalog = { items, roleDefaults, stalePriceDays: 90 };
      const { user } = open({ search: '?q=bands.bodyMm' });
      const line = await screen.findByTestId('question-article');
      expect(line).toHaveTextContent('Cantul din catalogul vostru: Cant 22×0,4 (C-04). El are 0,4 mm, iar răspunsul de aici spune 1 mm. Schimbă articolul în catalog');
      const link = within(line).getByRole('link');
      expect(link).toHaveAttribute('href', '/quoting/catalog');
      expect(link).not.toHaveAttribute('target');
      const mm = box('construction.bands.thinMm');
      await user.clear(mm);
      await user.type(mm, '0,4');
      expect(line).toHaveTextContent('Cantul din catalogul vostru: Cant 22×0,4 (C-04). Schimbă articolul în catalog');
      /* cu un raspuns nesalvat, catalogul se deschide alaturi */
      expect(within(line).getByRole('link')).toHaveAttribute('target', '_blank');
      cleanup();
      open({ search: '?q=bands.frontMm' });
      expect((await screen.findByTestId('question-article')).textContent).toBe('Cantul din catalogul vostru: Cant 23×2. Schimbă articolul în catalog');
    });
    it('sub cutia de sertar: glisiera sau, la lateralele de metal, sistemul lor; in engleza numele englezesc', async () => {
      catalog = { items, roleDefaults, stalePriceDays: 90 };
      const { user } = open({ search: '?q=drawers.kind' });
      expect(await screen.findByTestId('question-article')).toHaveTextContent('Glisiera din catalogul vostru: Glisiere cu bile 450.');
      await user.click(screen.getByRole('radio', { name: /Laterale de metal/ }));
      expect(screen.getByTestId('question-article')).toHaveTextContent('Sistemul de sertar din catalogul vostru: Sertar cu laterale de metal.');
      cleanup();
      open({ search: '?q=drawers.runner', lang: 'en', canEdit: false });
      expect((await screen.findByTestId('question-article')).textContent).toBe('The runner in your catalogue: Ball-bearing runners 450. ');
    });
    it('nimic, cand firma nu are articol ales, cand nu vede catalogul sau cand intrebarea nu tine de unul', async () => {
      catalog = { items, roleDefaults: { EDGE_BAND_THIN: 'sters' }, stalePriceDays: 90 };
      for (const [id, answer] of [['bands.bodyMm', catalog], ['drawers.kind', catalog], ['bands.frontMm', new ApiError('FORBIDDEN', 403, 'no')], ['fronts.gapMm', { items, roleDefaults, stalePriceDays: 90 }]] as const) {
        catalog = answer;
        const { asked } = open({ search: `?q=${id}` });
        await question(id);
        if (id !== 'fronts.gapMm') await waitFor(() => expect(asked()).toBe('idle'));
        expect(screen.queryByTestId('question-article')).toBeNull();
        cleanup();
      }
    });
  });

  it('desenul arata raspunsul de pe ecran, inca nesalvat, si se citeste si fara ochi', async () => {
    const { user } = open({ search: '?q=fronts.gapMm' });
    await question('fronts.gapMm');
    const drawing = () => within(screen.getByTestId('question-drawing')).getByRole('img');
    const before = drawing().getAttribute('aria-label');
    expect(before).toContain('1,5 mm');
    const gap = box('construction.fronts.gapMm');
    await user.clear(gap);
    await user.type(gap, '2,5');
    expect(drawing().getAttribute('aria-label')).toContain('2,5 mm');
    expect(sent()).toEqual([]);
  });

  it('desenul arata piesa de pe randul la care se lucreaza, si in tabelul cu muchii', async () => {
    const { user } = open({ search: '?q=bands.where' });
    await question('bands.where');
    const drawing = () => within(screen.getByTestId('question-drawing')).getByRole('img').getAttribute('aria-label');
    expect(drawing()).toContain('Piesa laterală');
    await user.selectOptions(screen.getByTestId('answer-construction.bands.plinth'), 'FRONT');
    expect(drawing()).toContain('Piesa plintă');
  });

  it('spune ce se schimba la corpul de proba, calculat de motor', async () => {
    const { user } = open({ search: '?q=fronts.gapMm' });
    await question('fronts.gapMm');
    await waitFor(() => expect(screen.getByTestId('question-change')).toHaveAttribute('data-mode', 'SAME'));
    const gap = box('construction.fronts.gapMm');
    await user.clear(gap);
    await waitFor(() => expect(screen.getByTestId('question-change')).toHaveAttribute('data-mode', 'WAITING'));
    await user.type(gap, '2');
    const panel = screen.getByTestId('question-change');
    await waitFor(() => expect(panel).toHaveAttribute('data-mode', 'CHANGED'));
    expect(panel).toHaveTextContent('600 × 530 × 750 mm (lățime × adâncime × înălțime)');
    expect(panel).toHaveTextContent('747 × 597 mm');
    expect(panel).toHaveTextContent('746 × 596 mm');
  });

  it('o valoare gresita nu se salveaza: greseala se spune langa camp, iar ce s-a scris ramane', async () => {
    const { user } = open({ search: '?q=fronts.gapMm' });
    await question('fronts.gapMm');
    const gap = box('construction.fronts.gapMm');
    await user.clear(gap);
    await user.type(gap, '80');
    await user.click(main());
    expect(sent()).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent('Scrie o valoare între 0,5 și 5 mm.');
    expect(gap).toHaveAttribute('aria-invalid', 'true');
    expect(gap).toHaveFocus();
    expect(gap).toHaveValue('80');
  });

  it('„Nu stiu acum”: trece mai departe fara raspuns, iar intrebarea ramane la „De aflat”', async () => {
    const { user } = open({ search: '?q=carcass.bottom' });
    await question('carcass.bottom');
    await user.click(screen.getByTestId('question-later'));
    await question('carcass.railWidthMm');
    expect(sent()).toEqual([{ path: '/quoting/rules/answers', production: {}, later: ['carcass.bottom'] }]);
    expect(screen.getByTestId('how-note')).toHaveTextContent('De aflat');
    await user.click(screen.getByRole('button', { name: T.question.toChapters }));
    expect(await screen.findByTestId('how-row-carcass.bottom')).toHaveAttribute('data-state', 'LATER');
  });

  it('eroarea de salvare se spune langa raspuns, raspunsul ramane scris si se poate incerca iar', async () => {
    const { user } = open({ search: '?q=legs.kitchenMm' });
    await question('legs.kitchenMm');
    const height = box('construction.legs.kitchenMm');
    await user.clear(height);
    await user.type(height, '100');
    refuse = new TypeError('fetch failed');
    await user.click(main());
    expect(await screen.findByTestId('question-error')).toHaveTextContent(`Răspunsul nu s-a salvat. ${ro.Quoting.errors.network} Ce ai scris a rămas aici.`);
    expect(screen.getByTestId('how-question')).toHaveAttribute('data-question', 'legs.kitchenMm');
    expect(box('construction.legs.kitchenMm')).toHaveValue('100');
    expect(main()).toHaveFocus();
    /* pleaca si se intoarce: raspunsul nesalvat e tot acolo, iar pagina spune ca il are */
    await user.click(screen.getByRole('button', { name: T.question.toChapters }));
    expect(await screen.findByTestId('how-unsaved')).toHaveTextContent('Picioarele, la bucătărie');
    await user.click(within(screen.getByTestId('how-unsaved')).getByRole('button'));
    await question('legs.kitchenMm');
    expect(box('construction.legs.kitchenMm')).toHaveValue('100');
    refuse = null;
    await user.click(main());
    await waitFor(() => expect(at(stored, 'construction.legs.kitchenMm')).toBe(100));
    expect(screen.queryByTestId('how-unsaved')).toBeNull();
  });

  it('prea multe salvari intr-un minut: isi are textul ei, raspunsul ramane scris, iar a doua apasare il salveaza', async () => {
    const { user } = open({ search: '?q=legs.kitchenMm' });
    await question('legs.kitchenMm');
    await user.clear(box('construction.legs.kitchenMm'));
    await user.type(box('construction.legs.kitchenMm'), '100');
    refuse = new ApiError('RATE_LIMITED', 429, 'Too many requests');
    await user.click(main());
    /* nu textul preturilor, care promite ca se reia singur */
    expect(await screen.findByTestId('question-error')).toHaveTextContent(T.actions.failed.replace('{reason}', T.actions.tooMany));
    expect(box('construction.legs.kitchenMm')).toHaveValue('100');
    refuse = null;
    await user.click(main());
    await waitFor(() => expect(at(stored, 'construction.legs.kitchenMm')).toBe(100));
    expect(screen.queryByTestId('question-error')).toBeNull();
  });

  it('fiecare salvare spune din ce versiune a regulilor raspunde', async () => {
    const { user } = open();
    await user.click(await screen.findByTestId('how-begin'));
    for (const id of ['carcass.bottom', 'carcass.railWidthMm']) { await question(id); await user.click(main()); }
    await question('carcass.backGapMm');
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.seen)).toEqual(['none', '2026-12-30T08:00:01.000Z']);
    /* raspunsul salvarii ajunge: regulile nu se citesc din nou dupa fiecare intrebare */
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(1);
  });

  it('un coleg a raspuns intre timp la altceva: o spune, raspunsul scris ramane, iar a doua apasare le pastreaza pe amandoua', async () => {
    const { user } = open({ search: '?q=legs.kitchenMm' });
    await question('legs.kitchenMm');
    const height = box('construction.legs.kitchenMm');
    await user.clear(height);
    await user.type(height, '120');
    colleague({ production: { construction: { fronts: { gapMm: 4 } } }, later: ['hinges.endMm'] });
    await user.click(main());
    const error = await screen.findByTestId('question-error');
    expect(error).toHaveTextContent(T.actions.meanwhile);
    expect(error).toHaveTextContent('Ce ai scris a rămas aici.');
    expect(screen.getByTestId('how-question')).toHaveAttribute('data-question', 'legs.kitchenMm');
    expect(box('construction.legs.kitchenMm')).toHaveValue('120');
    expect(stored).toEqual({ construction: { fronts: { gapMm: 4 } }, later: ['hinges.endMm'] });
    await user.click(main());
    await waitFor(() => expect(stored).toEqual({ construction: { fronts: { gapMm: 4 }, legs: { kitchenMm: 120 } }, later: ['hinges.endMm'] }));
    expect(screen.queryByTestId('question-error')).toBeNull();
  });

  it('un coleg a raspuns intre timp chiar la intrebarea de pe ecran: se vede ce a spus el, dar raspunsul de aici nu se schimba singur', async () => {
    const { user } = open({ search: '?q=legs.kitchenMm' });
    await question('legs.kitchenMm');
    /* omul e de acord cu valoarea propusa, fara sa scrie nimic */
    const proposed = (box('construction.legs.kitchenMm') as HTMLInputElement).value;
    colleague({ production: { construction: { legs: { kitchenMm: 150 } } } });
    await user.click(main());
    expect(await screen.findByTestId('question-error')).toHaveTextContent('chiar la întrebarea asta: „150 mm”');
    expect(box('construction.legs.kitchenMm')).toHaveValue(proposed);
    expect(main()).toHaveTextContent(T.actions.save);
    await user.click(main());
    await waitFor(() => expect(at(stored, 'construction.legs.kitchenMm')).toBe(Number(proposed)));
  });

  it('regulile citite din nou cat raspunsul sta nesalvat: ce a spus colegul se vede inainte de salvare, fara sa ia focusul din camp', async () => {
    const { user, qc } = open({ search: '?q=legs.kitchenMm' }), again = () => act(() => qc.refetchQueries());
    await question('legs.kitchenMm');
    const height = box('construction.legs.kitchenMm');
    await user.clear(height);
    await user.type(height, '120');
    /* a raspuns la altceva, apoi chiar aici, dar la fel: nimic de spus */
    colleague({ production: { construction: { fronts: { gapMm: 4 } } } });
    await again();
    expect(screen.queryByTestId('question-error')).toBeNull();
    colleague({ production: { construction: { legs: { kitchenMm: 150 } } } });
    await again();
    expect(await screen.findByTestId('question-error')).toHaveTextContent('chiar la întrebarea asta: „150 mm”');
    expect(height).toHaveValue('120');
    expect(height).toHaveFocus();
    expect(sent()).toHaveLength(0);
    /* scrie mai departe: anuntul ramane cat raspunsul lui ar sterge altul */
    await user.type(height, '{Backspace}5');
    expect(screen.getByTestId('question-error')).toHaveTextContent('„150 mm”');
    await user.click(main());
    await waitFor(() => expect(at(stored, 'construction.legs.kitchenMm')).toBe(125));
    expect(at(stored, 'construction.fronts.gapMm')).toBe(4);
    expect(screen.queryByTestId('question-error')).toBeNull();
  });

  it('la fel si pentru raspunsul ramas in fila dupa „Inapoi” al browserului; daca un coleg a spus acelasi lucru, nu mai e nimic nesalvat', async () => {
    const { user } = open({ search: '?q=legs.kitchenMm' });
    await question('legs.kitchenMm');
    await user.clear(box('construction.legs.kitchenMm'));
    await user.type(box('construction.legs.kitchenMm'), '120');
    cleanup();
    colleague({ production: { construction: { legs: { kitchenMm: 150 } } } });
    open({ search: '?q=legs.kitchenMm', keep: true });
    expect(await screen.findByTestId('question-error')).toHaveTextContent('„150 mm”');
    expect(box('construction.legs.kitchenMm')).toHaveValue('120');
    cleanup();
    colleague({ production: { construction: { legs: { kitchenMm: 120 } } } });
    open({ keep: true });
    await screen.findByTestId('how-chapters');
    expect(screen.queryByTestId('how-unsaved')).toBeNull();
  });

  it('„Nu stiu acum” nu sterge intrebarile amanate intre timp de un coleg', async () => {
    const { user } = open({ search: '?q=legs.kitchenMm' });
    await question('legs.kitchenMm');
    colleague({ production: {}, later: ['hinges.endMm'] });
    await user.click(screen.getByTestId('question-later'));
    expect(await screen.findByTestId('question-error')).toHaveTextContent(T.actions.meanwhile);
    await user.click(screen.getByTestId('question-later'));
    await waitFor(() => expect(stored.later).toEqual(['hinges.endMm', 'legs.kitchenMm']));
  });

  it('salvat deja, dar confirmarea s-a pierdut pe drum: a doua apasare merge mai departe, nu da vina pe un coleg', async () => {
    const { user } = open({ search: '?q=carcass.bottom' });
    await question('carcass.bottom');
    refuse = new TypeError('fetch failed');
    await user.click(main());
    await screen.findByTestId('question-error');
    /* serverul scrisese totusi raspunsul */
    colleague(sent()[0]! as AnswersBody);
    refuse = null;
    await user.click(main());
    await waitFor(() => expect(screen.getByTestId('how-question')).not.toHaveAttribute('data-question', 'carcass.bottom'));
    expect(screen.queryByTestId('question-error')).toBeNull();
    expect(version).toBe(1);
  });

  it('doua apasari repezi trimit un singur raspuns', async () => {
    const { user } = open({ search: '?q=carcass.bottom' });
    await question('carcass.bottom');
    let go = () => {};
    hold = new Promise<void>((r) => { go = r; });
    await user.click(main());
    expect(main()).toHaveTextContent(T.actions.saving);
    await user.click(main());
    await act(async () => go());
    await question('carcass.railWidthMm');
    expect(sent()).toHaveLength(1);
  });

  it('salvarea terminata dupa ce omul a trecut in alta parte nu il muta de acolo si nu scrie in adresa altei pagini', async () => {
    const { user } = open({ search: '?q=hinges.endMm' });
    const slowly = () => { let go = () => {}; hold = new Promise<void>((r) => { go = r; }); return () => act(async () => go()); };
    const typed = async (value: string) => { const end = box('hinges.endMm'); await user.clear(end); await user.type(end, value); };
    await question('hinges.endMm');
    await typed('110');
    let finish = slowly();
    await user.click(main());
    await user.click(screen.getByRole('button', { name: T.question.toChapters }));
    await user.click(await screen.findByTestId('how-row-fronts.gapMm'));
    await question('fronts.gapMm');
    await finish();
    await waitFor(() => expect(stored).toEqual({ hinges: { endMm: 110 } }));
    expect(screen.getByTestId('how-note').textContent).toBe(T.actions.savedChanged);
    expect(screen.getByTestId('how-question')).toHaveAttribute('data-question', 'fronts.gapMm');
    expect(screen.queryByTestId('how-unsaved')).toBeNull();
    /* si cand a plecat de tot */
    cleanup();
    open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    await typed('120');
    finish = slowly();
    await user.click(main());
    window.history.pushState(null, '', '/ro/quoting');
    await finish();
    await waitFor(() => expect(stored).toEqual({ hinges: { endMm: 120 } }));
    expect(`${window.location.pathname}${window.location.search}`).toBe('/ro/quoting');
  });

  it('„Inapoi” se intoarce la intrebarea dinainte, cu raspunsul ei', async () => {
    const { user } = open();
    await user.click(await screen.findByTestId('how-begin'));
    await question('carcass.bottom');
    await user.click(screen.getByRole('radio', { name: /Fundul stă între ele/ }));
    await user.click(main());
    await question('carcass.railWidthMm');
    await user.click(screen.getByTestId('question-back'));
    await question('carcass.bottom');
    expect(screen.getByRole('radio', { name: /Fundul stă între ele/ })).toBeChecked();
    /* deja salvat si neschimbat: se merge mai departe fara o noua salvare */
    expect(main()).toHaveTextContent(T.actions.next);
    await user.click(main());
    await question('carcass.railWidthMm');
    expect(sent()).toHaveLength(1);
  });

  it('venit direct pe o intrebare, „Inapoi” duce la capitole, nu afara din pagina', async () => {
    const { user } = open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    await user.click(screen.getByTestId('question-back'));
    expect(await screen.findByTestId('how-chapters')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('gaurile legate de o marca: spune ca pornesc abia dupa raspuns, iar varianta gata facuta scrie toate cotele', async () => {
    const { user } = open({ search: '?q=hinges.fix&in=list' });
    await question('hinges.fix');
    expect(screen.getByTestId('question-brand')).toHaveTextContent('nu sunt în program, iar fișa de producție o spune');
    /* avertizarea poate fi sub marginea ecranului: ce se confirma o spune chiar butonul */
    expect(main()).toHaveTextContent('Am comparat, așa lucrăm');
    expect(screen.getByRole('radio', { name: /Cu dibluri/ })).toBeChecked();
    await user.click(main());
    await waitFor(() => expect(sent()[0]?.production).toEqual({ hinges: { screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 } }));
  });

  it('gaurile unei marci: propunerea sta prima, ca pe un telefon mic sa nu se salveze ascunsa sub bara; la celelalte ordinea ramane', async () => {
    const order = () => screen.getAllByRole('radio').map((r) => [(r as HTMLInputElement).checked, /propus|pornire/.test(r.closest('label')!.textContent!)]);
    for (const id of ['legs.holes', 'drawers.boxJoint']) {
      open({ search: `?q=${id}&in=chapter` });
      await question(id);
      expect(order()[0], id).toEqual([true, true]);
      expect(order().slice(1).flat(), id).not.toContain(true);
      cleanup();
    }
    /* cu alt raspuns ales, propunerea ramane prima, dar nebifata */
    open({ search: '?q=legs.holes&in=chapter', production: { legs: { holes: 'NONE' } } });
    await question('legs.holes');
    expect(order()).toEqual([[false, true], [true, false]]);
    cleanup();
    /* firma care lucra deja altfel (valoarea veche din „Avansat”): varianta ei, cea bifata, sta prima; firma noua are ordinea obisnuita */
    for (const [old, first] of [[{ joinery: 'demontabil' }, [true, false]], [{}, [true, true]]] as const) {
      open({ search: '?q=joints.hidden&in=chapter', old });
      await question('joints.hidden');
      expect(order()[0]).toEqual(first);
      cleanup();
    }
  });

  it('„alta varianta” deschide cotele, iar alegerea unei variante le inchide', async () => {
    const { user } = open({ search: '?q=joints.euroHoles' });
    await question('joints.euroHoles');
    expect(screen.queryByTestId('answer-joinery.confirmatEdgeDepthMm')).toBeNull();
    await user.click(screen.getByRole('radio', { name: /Alte cote/ }));
    const depth = box('joinery.confirmatEdgeDepthMm');
    await user.clear(depth);
    await user.type(depth, '40');
    await user.click(main());
    await waitFor(() => expect(sent()[0]?.production).toEqual({ joinery: { confirmatFaceDiameterMm: 8, confirmatEdgeDiameterMm: 4.5, confirmatEdgeDepthMm: 40 } }));
  });

  it('euro-surubul: gaura prin placa cat cea din capat nu se salveaza, iar motivul se spune in cuvinte', async () => {
    const { user } = open({ search: '?q=joints.euroHoles' });
    await question('joints.euroHoles');
    await user.click(screen.getByRole('radio', { name: /Alte cote/ }));
    const edge = box('joinery.confirmatEdgeDiameterMm');
    await user.clear(edge);
    await user.type(edge, '8');
    await user.click(main());
    expect(screen.getByRole('alert')).toHaveTextContent('altfel șurubul nu ține în nimic');
    expect(sent()).toEqual([]);
    await user.clear(edge);
    await user.type(edge, '5');
    await user.click(main());
    await waitFor(() => expect(sent()[0]?.production).toMatchObject({ joinery: { confirmatFaceDiameterMm: 8, confirmatEdgeDiameterMm: 5 } }));
  });

  it('euro-surubul salvat de dinainte asa: motivul se vede de la deschidere, fiindca omul vine aici din avertizarea productiei', async () => {
    open({ search: '?q=joints.euroHoles', production: { joinery: { confirmatFaceDiameterMm: 6, confirmatEdgeDiameterMm: 6, confirmatEdgeDepthMm: 40 } } });
    expect(await question('joints.euroHoles')).toHaveAttribute('data-state', 'ANSWERED');
    expect(screen.getByRole('alert')).toHaveTextContent(T.problems.SCREW_HOLD);
    expect(main()).toHaveTextContent(T.actions.next);
  });

  it('glisiera aleasa mai demult, care nu se potriveste cu cutia: spune de ce gaurile ei nu mai sunt in program, iar intrebarea se pune din nou', async () => {
    const { user } = open({ search: '?q=drawers.runner', production: { runners: { ball: 'TANDEM_560H' } } });
    const view = await question('drawers.runner');
    expect(view).toHaveAttribute('data-state', 'OPEN');
    expect(screen.getByTestId('question-lost-runner')).toHaveTextContent('„Blum TANDEM 560H”, dar ea cere altă cutie de sertar decât cea de acum. Cât rămâne așa, nici găurile ei, nici îmbinarea cutiei nu sunt în program.');
    expect(screen.queryByRole('radio', { name: /TANDEM/ })).toBeNull();
    await user.click(main());
    await waitFor(() => expect(stored).toEqual({ runners: { ball: 'MATRIX_UM_A30' } }));
    cleanup();
    /* cutia cu bile isi are imbinarea: lipsesc doar gaurile glisierei */
    open({ search: '?q=drawers.runner', production: { construction: { drawers: { box: 'BALL' } }, runners: { ball: 'MATRIX_UM_A30' } } });
    await question('drawers.runner');
    expect(screen.getByTestId('question-lost-runner')).toHaveTextContent('Cât rămâne așa, găurile ei nu sunt în program.');
    cleanup();
    open({ search: '?q=drawers.runner' });
    await question('drawers.runner');
    expect(screen.queryByTestId('question-lost-runner')).toBeNull();
  });

  it('masina: cat timp nu raspunde, firma isi primeste fisierele cu avertizari; dupa raspuns, randul dispare', async () => {
    for (const id of ['machine.bits', 'machine.depths', 'machine.minPartMm', 'machine.maxDrillMm']) {
      open({ search: `?q=${id}` });
      await question(id);
      expect(screen.getByTestId('question-machine'), id).toHaveTextContent('Cât timp nu răspunzi, îți dăm fișierele și doar te avertizăm.');
      cleanup();
    }
    /* cele care nu opresc niciun fisier nu promit nimic */
    open({ search: '?q=machine.dialect' });
    await question('machine.dialect');
    expect(screen.queryByTestId('question-machine')).toBeNull();
    cleanup();
    open({ search: '?q=machine.depths', production: agreeAll(firmRules({})).body.production });
    expect(await question('machine.depths')).toHaveAttribute('data-state', 'ANSWERED');
    expect(screen.queryByTestId('question-machine')).toBeNull();
  });

  it('cu tastatura: un camp ajuns la marginea ecranului nu ramane sub bara cu butoane, iar butoanele barei nu misca pagina', async () => {
    const lift = '[&_:is(a,button,input,select)]:scroll-mb-24';
    open({ search: '?q=bands.where' });
    const view = await question('bands.where'), card = screen.getByTestId('question-card');
    expect(card.className).toContain(lift);
    expect(card).toContainElement(screen.getByTestId('question-answer'));
    expect(card).not.toContainElement(main());
    expect(view.className).not.toContain('scroll-mb');
  });

  it('o intrebare necunoscuta (legatura veche) nu strica pagina', async () => {
    open({ search: '?q=nu.exista' });
    expect(await screen.findByTestId('how-unknown')).toHaveTextContent(T.question.unknown);
    expect(screen.getByTestId('how-chapters')).toBeInTheDocument();
  });

  it('valoarea veche din „Avansat” se arata ca raspuns, cu nota ei', async () => {
    open({ search: '?q=legs.kitchenMm', old: { plinthHeightKitchenMm: 150 } });
    await question('legs.kitchenMm');
    expect(box('construction.legs.kitchenMm')).toHaveValue('150');
    expect(screen.getByTestId('question-old')).toBeInTheDocument();
  });
});

describe('tabelele', () => {
  it('codurile pieselor: litera mica devine mare, un cod gresit nu trece', async () => {
    const { user } = open({ search: '?q=lists.partCodes' });
    await question('lists.partCodes');
    const side = screen.getByLabelText(T.partCodes.SIDE_LEFT);
    await user.clear(side);
    await user.type(side, '9a');
    await user.click(main());
    expect(sent()).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent(T.problems.CODE);
    expect(side).toHaveAttribute('aria-invalid', 'true');
    await user.clear(side);
    await user.type(side, 'lat_st');
    await user.click(main());
    await waitFor(() => expect(at(sent()[0]?.production, 'lists.codes.SIDE_LEFT')).toBe('LAT_ST'));
  });

  it('un cod corectat la inceput ramane in ordinea scrisa: litera mare nu muta cursorul la capat', async () => {
    for (const [id, field] of [['lists.partCodes', () => screen.getByLabelText(T.partCodes.SIDE_LEFT)], ['lists.bandCodes', () => within(screen.getByTestId('how-question')).getAllByRole('textbox')[0]!]] as const) {
      const { user } = open({ search: `?q=${id}` });
      await question(id);
      const code = field() as HTMLInputElement;
      await user.clear(code);
      await user.type(code, 'ab');
      code.setSelectionRange(0, 0);
      await user.keyboard('cd');
      expect([id, code.value, code.selectionStart]).toEqual([id, 'CDAB', 2]);
      cleanup();
    }
  });

  it('burghiele: se adauga, se scot si pleaca in ordine, fara dubluri', async () => {
    const { user } = open({ search: '?q=machine.bits' });
    await question('machine.bits');
    const face = box('machine.drills'), before = within(face).getAllByRole('textbox').length;
    await user.click(within(face).getByRole('button', { name: /Adaugă/ }));
    const boxes = within(face).getAllByRole('textbox');
    expect(boxes).toHaveLength(before + 1);
    expect(boxes.at(-1)).toHaveFocus();
    await user.keyboard('4,5');
    await user.click(within(face).getAllByRole('button', { name: /Scoate/ })[0]!);
    expect(within(face).getByRole('button', { name: /Adaugă/ })).toHaveFocus();
    await user.click(main());
    await waitFor(() => expect(sent()).toHaveLength(1));
    const drills = at(sent()[0]!.production, 'machine.drills') as number[];
    expect(drills).toContain(4.5);
    expect(drills).toEqual([...new Set(drills)].sort((a, b) => a - b));
  });

  it('balamalele dupa inaltime: un rand nou intra inaintea lui „usa mai inalta”', async () => {
    const { user } = open({ search: '?q=hinges.count' });
    await question('hinges.count');
    const table = box('construction.hinges.byHeight'), rows = within(table).getAllByRole('row').length;
    await user.click(within(table).getByRole('button', { name: T.table.addRow }));
    expect(within(table).getAllByRole('row')).toHaveLength(rows + 1);
    await user.click(main());
    expect(sent()).toEqual([]);
    await user.type(within(table).getByLabelText(`Rândul ${rows - 1}: ușă până la`), '2600');
    await user.click(main());
    await waitFor(() => expect((at(sent()[0]?.production, 'construction.hinges.byHeight') as Rec[]).slice(-2)).toEqual([{ maxHeightMm: 2600, hinges: 5 }, { maxHeightMm: null, hinges: 6 }]));
  });

  it('focusul nu se pierde cand butonul apasat dispare: rand scos, ultimul rand adaugat, „Inapoi la …”', async () => {
    const { user } = open({ search: '?q=hinges.count' });
    await question('hinges.count');
    const table = box('construction.hinges.byHeight'), add = () => within(table).queryByRole('button', { name: T.table.addRow });
    await user.click(within(table).getAllByRole('button', { name: /Scoate/ })[0]!);
    expect(add()).toHaveFocus();
    /* pana la ultimul rand care incape: butonul dispare, iar focusul e pe inaltimea randului nou */
    while (add()) await user.click(add()!);
    expect(within(table).getAllByRole('textbox').at(-3)).toHaveFocus();
    cleanup();
    const { user: next } = open({ search: '?q=fronts.gapMm' });
    await question('fronts.gapMm');
    await next.clear(box('construction.fronts.gapMm'));
    await next.type(box('construction.fronts.gapMm'), '2');
    screen.getByRole('button', { name: /^Înapoi la 1,5/ }).focus();
    await next.keyboard('{Enter}');
    expect(box('construction.fronts.gapMm')).toHaveValue('1,5');
    expect(screen.queryByRole('button', { name: /^Înapoi la 1,5/ })).toBeNull();
    /* pe raspuns, nu pe pagina si nici in camp (ar deschide tastatura telefonului) */
    expect(document.activeElement).toContainElement(box('construction.fronts.gapMm'));
    expect(document.activeElement).toHaveAttribute('data-field');
  }, SLOW);
});

describe('toate raspunsurile propuse', () => {
  it('fereastra spune ce gauri pornesc si ca primul corp se incearca pe un rest de placa, apoi salveaza tot dintr-o cerere', async () => {
    const { user, renewed } = open();
    await user.click(await screen.findByTestId('how-agree-all'));
    const dialog = screen.getByRole('dialog'), firm = firmRules({}), { agreed } = agreeAll(firm);
    expect(dialog).toHaveTextContent(`Salvăm ${agreed.length}`);
    const [numbers, brand] = within(dialog).getAllByRole('list');
    expect(dialog).toHaveTextContent(T.agreeAll.deciding);
    expect(within(numbers!).getAllByRole('listitem').map((x) => x.textContent)).toEqual([
      'Cantul de pe corp1 mm', 'Cantul de pe uși2 mm', 'Rostul, pe fiecare latură1,5 mm', 'Găurile de euroșurubØ8 prin placă și Ø4,5 × 33 în capăt',
      'Plăcuța balamalei, de la fața lateralei37 mm', 'Șuruburile glisierei, peste fundul corpului46 mm',
    ]);
    expect(dialog).toHaveTextContent(T.agreeAll.brand);
    expect(within(brand!).getAllByRole('listitem')).toHaveLength(agreed.filter((q) => q.certainty === 'brand').length);
    expect(screen.getByTestId('agree-row-drawers.runner')).toHaveTextContent('Häfele Matrix Runner UM A, 30 kg');
    expect(dialog).toHaveTextContent('rest de placă');
    expect(sent()).toEqual([]);
    await user.click(inWindow(T.agreeAll.confirm));
    await waitFor(() => expect(sent()).toHaveLength(1));
    const after = questionProgress(firmRules(stored));
    expect({ open: after.open, answered: after.answered, changed: after.changed }).toEqual({ open: 0, answered: after.total, changed: 0 });
    expect(await screen.findByTestId('how-next')).toHaveTextContent(T.chaptersView.done);
    expect(screen.queryByTestId('how-agree-all')).toBeNull();
    /* pornesc gauri noi: productia se recalculeaza */
    expect(renewed).toHaveBeenCalled();
  }, SLOW);

  it('fiecare rand duce la intrebarea lui, fara sa salveze; placuta balamalei, la cota ei din fila „Producție”; toate, in lista lor', async () => {
    const { user } = open();
    await user.click(await screen.findByTestId('how-agree-all'));
    expect(screen.getByTestId('agree-row-hinges.plateSetbackMm')).toHaveAttribute('href', '/quoting/rules?tab=production&group=hinges');
    await user.click(screen.getByTestId('agree-row-fronts.gapMm'));
    await question('fronts.gapMm');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toHaveFocus());
    await user.click(screen.getByTestId('question-back'));
    await user.click(await screen.findByTestId('how-agree-all'));
    await user.click(screen.getByTestId('agree-see-all'));
    expect(await screen.findByTestId('how-answers')).toHaveTextContent(T.list.title);
    expect(screen.getByTestId('how-list-carcass.bottom')).toBeInTheDocument();
    expect(sent()).toEqual([]);
  }, SLOW);

  it('o glisiera aleasa pentru alta cutie nu se inlocuieste pe ascuns: fereastra spune ca intrebarea ei ramane', async () => {
    const { user } = open({ production: { runners: { ball: 'TANDEM_560H' } } });
    await user.click(await screen.findByTestId('how-agree-all'));
    expect(screen.getByTestId('agree-left')).toHaveTextContent(`rămâne de răspuns separat, fiindcă ține de o marcă sau trebuie verificată: ${T.q.drawers.runner.short}.`);
    await user.click(inWindow(T.agreeAll.confirm));
    await waitFor(() => expect(version).toBe(1));
    expect(at(stored, 'runners.ball')).toBe('TANDEM_560H');
  }, SLOW);

  it('ce a raspuns deja firma nu mai e printre cotele de citit', async () => {
    const { user } = open({ production: { construction: { fronts: { gapMm: 4 }, drawers: { box: 'METAL' } } } });
    await user.click(await screen.findByTestId('how-agree-all'));
    expect(screen.getByTestId('agree-row-bands.bodyMm')).toBeInTheDocument();
    for (const id of ['fronts.gapMm', 'drawers.boxSizes']) expect(screen.queryByTestId(`agree-row-${id}`)).toBeNull();
  }, SLOW);

  it('un raspuns dat ramane neatins, iar renuntarea nu salveaza nimic', async () => {
    const { user } = open({ production: { construction: { fronts: { gapMm: 4 } } } });
    await user.click(await screen.findByTestId('how-agree-all'));
    await user.click(inWindow(T.agreeAll.cancel));
    expect(sent()).toEqual([]);
    await user.click(screen.getByTestId('how-agree-all'));
    await user.click(inWindow(T.agreeAll.confirm));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(at(stored, 'construction.fronts.gapMm')).toBe(4);
    expect(at(sent()[0]!.production, 'construction.fronts.gapMm')).toBeUndefined();
  }, SLOW);

  it('un coleg a raspuns intre timp: lista se citeste din nou, iar raspunsul lui ramane al lui', async () => {
    const { user } = open();
    await user.click(await screen.findByTestId('how-agree-all'));
    const confirm = () => inWindow(T.agreeAll.confirm);
    const before = agreeAll(firmRules({})).agreed.length;
    colleague({ production: { construction: { fronts: { gapMm: 4 } } } });
    await user.click(confirm());
    expect(await screen.findByRole('alert')).toHaveTextContent(T.agreeAll.meanwhile);
    expect(screen.getByRole('dialog')).toHaveTextContent(`Salvăm ${before - 1}`);
    expect(stored).toEqual({ construction: { fronts: { gapMm: 4 } } });
    await user.click(confirm());
    await waitFor(() => expect(questionProgress(firmRules(stored)).open).toBe(0));
    expect(at(stored, 'construction.fronts.gapMm')).toBe(4);
  }, SLOW);

  it('un coleg le-a confirmat deja pe toate: fereastra se inchide si spune ca sunt salvate', async () => {
    const { user } = open();
    await user.click(await screen.findByTestId('how-agree-all'));
    colleague(agreeAll(firmRules({})).body);
    await user.click(inWindow(T.agreeAll.confirm));
    expect(await screen.findByTestId('how-note')).toHaveTextContent(T.agreeAll.already);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(version).toBe(1);
  }, SLOW);

  it('eroarea ramane in fereastra, cu butonul la indemana', async () => {
    const { user } = open();
    await user.click(await screen.findByTestId('how-agree-all'));
    refuse = new ApiError('INTERNAL_ERROR', 500, 'boom');
    await user.click(inWindow(T.agreeAll.confirm));
    expect(await screen.findByRole('alert')).toHaveTextContent(ro.Quoting.apiErrors.INTERNAL_ERROR);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    refuse = new ApiError('RATE_LIMITED', 429, 'Too many requests');
    await user.click(inWindow(T.agreeAll.confirm));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(T.actions.tooMany));
    expect(stored).toEqual({});
  }, SLOW);
});

describe('ce e altfel la noi', () => {
  const production = { construction: { fronts: { gapMm: 4 }, legs: { kitchenMm: 120 } }, later: ['hinges.endMm'] };
  it('arata doar ce difera, cu valoarea de pornire; intrebarea deschisa de aici se intoarce in lista', async () => {
    const { user } = open({ search: '?view=changed', production });
    const list = await screen.findByTestId('how-answers');
    expect(list).toHaveTextContent('Rostul, pe fiecare latură');
    expect(list).toHaveTextContent('la noi: 2 mm');
    expect(list).toHaveTextContent('pornire: 1,5 mm');
    expect(list).not.toHaveTextContent('Picioarele, la bucătărie');
    await user.click(screen.getByTestId('how-filter-LATER'));
    expect(screen.getByTestId('how-list-hinges.endMm')).toBeInTheDocument();
    await user.click(screen.getByTestId('how-list-hinges.endMm'));
    await question('hinges.endMm');
    expect(main()).toHaveTextContent(T.actions.agreeOnly);
    await user.click(main());
    expect(await screen.findByTestId('how-empty')).toHaveTextContent(T.list.emptyLATER);
    expect(stored.later).toEqual([]);
  });

  it('lista se copiaza ca text simplu', async () => {
    const { user } = open({ search: '?view=changed', production });
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.click(await screen.findByTestId('how-copy'));
    expect(write).toHaveBeenCalledWith(['Ce e altfel la noi', '', 'Ușile și balamalele', '- Rostul, pe fiecare latură; la noi: 2 mm; pornire: 1,5 mm; Schimbat'].join('\n'));
    expect(await screen.findByText(T.list.copied)).toBeInTheDocument();
  });
});

describe('locul pe ecran', () => {
  const scrolled = vi.fn();
  beforeEach(() => { scrolled.mockClear(); Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.getAttribute('data-testid') ?? this.tagName); }; });
  afterEach(() => { delete (Element.prototype as Partial<Element>).scrollIntoView; });

  it('la deschidere pagina sta de sus si nu ia focusul; la fiecare trecere focusul merge pe titlul nou', async () => {
    const { user } = open();
    await screen.findByTestId('how-chapters');
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
    await user.click(screen.getByTestId('how-row-hinges.endMm'));
    await question('hinges.endMm');
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
    expect(scrolled.mock.calls).toEqual([['how-we-work']]);
    /* inapoi: la capitolul din care a plecat, nu la inceputul paginii */
    await user.click(screen.getByTestId('question-back'));
    await waitFor(() => expect(screen.getByRole('heading', { level: 3, name: 'Ușile și balamalele' })).toHaveFocus());
    expect(scrolled.mock.calls.slice(1)).toEqual([['H3']]);
  });

  it('deschisa de la o adresa (din avertizarile productiei), intrebarea incepe tot de sus, fara sa ia focusul', async () => {
    open({ search: '?q=hinges.fix' });
    await question('hinges.fix');
    expect(scrolled.mock.calls.length).toBeGreaterThan(0);
    expect(new Set(scrolled.mock.calls.flat())).toEqual(new Set(['how-we-work']));
    expect(document.body).toHaveFocus();
  });

  it('raspunsul nesalvat: motivul se aduce deasupra barei cu butoane, iar focusul ramane pe butonul care incearca iar', async () => {
    const { user } = open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    refuse = new TypeError('fetch failed');
    await user.click(main());
    const error = await screen.findByTestId('question-error');
    await waitFor(() => expect(scrolled.mock.lastCall).toEqual(['question-error']));
    expect(error).toHaveClass('scroll-mb-24');
    expect(main()).toHaveFocus();
  });

  it('plecat cu un raspuns nesalvat: capitolele se deschid la anuntul lui, iar randul intrebarii il arata', async () => {
    const { user } = open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    await user.clear(box('hinges.endMm'));
    await user.type(box('hinges.endMm'), '110');
    await user.click(screen.getByTestId('question-back'));
    const warning = await screen.findByTestId('how-unsaved');
    await waitFor(() => expect(warning).toHaveFocus());
    expect(scrolled.mock.lastCall).toEqual(['how-we-work']);
    expect(screen.getByTestId('how-row-hinges.endMm')).toHaveTextContent('100 mmNesalvat: 110 mm');
    expect(screen.queryByTestId('how-unsaved-fronts.gapMm')).toBeNull();
    /* de aici raspunsul se regaseste */
    await user.click(screen.getByTestId('how-row-hinges.endMm'));
    await question('hinges.endMm');
    expect(box('hinges.endMm')).toHaveValue('110');
  });
});

describe('plecarea de pe pagina cu un raspuns nesalvat', () => {
  /* ce ajunge la legatura: `true` = nu a oprit-o nimeni */
  const followed: boolean[] = [];
  const link = (href: string, more: Rec = {}) => {
    const a = Object.assign(document.createElement('a'), { href, textContent: href, ...more });
    a.addEventListener('click', (e) => { followed.push(!e.defaultPrevented); e.preventDefault(); });
    return document.body.appendChild(a);
  };
  const typed = async (user: ReturnType<typeof userEvent.setup>) => { await user.clear(box('hinges.endMm')); await user.type(box('hinges.endMm'), '110'); };
  beforeEach(() => { followed.length = 0; });
  afterEach(() => document.querySelectorAll('body > a').forEach((a) => a.remove()));

  it('o legatura spre alta pagina intreaba intai; „Raman aici” pastreaza raspunsul, „Pleaca” ii da drumul', async () => {
    const { user } = open({ search: '?q=hinges.endMm' }), projects = link('/ro/quoting');
    await question('hinges.endMm');
    /* fara nimic scris, drumul e liber */
    await user.click(projects);
    expect(followed).toEqual([true]);
    await typed(user);
    await user.click(projects);
    expect(followed).toEqual([true]);
    expect(screen.getByTestId('leave-text')).toHaveTextContent(`Răspunsul la „${T.q.hinges.endMm.short}” nu e salvat. Dacă pleci acum, se pierde.`);
    await user.click(inWindow(T.leaveSite.stay));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(box('hinges.endMm')).toHaveValue('110');
    await user.click(projects);
    await user.click(inWindow(T.leaveSite.confirm));
    expect(followed).toEqual([true, true]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent()).toEqual([]);
  });

  it('o fila noua, un loc din aceeasi pagina si alt site trec; reincarcarea o opreste browserul', async () => {
    const { user } = open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    const reload = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(reload()).toBe(false);
    await typed(user);
    expect(reload()).toBe(true);
    for (const a of [link('/ro/quoting', { target: '_blank' }), link(`${PAGE}#sus`), link('https://example.test/x')]) await user.click(a);
    await user.keyboard('{Control>}');
    await user.click(link('/ro/quoting'));
    await user.keyboard('{/Control}');
    expect(followed).toEqual([true, true, true, true]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('„Inapoi” al browserului nu poate fi oprit: raspunsul scris ramane in fila si se vede la intoarcere, si in alta limba; „Pleaca” si iesirea din cont il uita', async () => {
    const { user } = open({ search: '?q=hinges.endMm' }), projects = link('/ro/quoting');
    await question('hinges.endMm');
    await typed(user);
    cleanup();
    /* limba noua remonteaza tot, cu un client de date nou: `open` face mereu unul */
    open({ lang: 'en' });
    expect(await screen.findByTestId('how-unsaved')).toHaveTextContent(en.Quoting.howWeWork.q.hinges.endMm.short);
    cleanup();
    const { user: again } = open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    expect(box('hinges.endMm')).toHaveValue('110');
    await again.click(projects);
    await again.click(inWindow(T.leaveSite.confirm));
    cleanup();
    open({ search: '?q=hinges.endMm' });
    await question('hinges.endMm');
    expect(box('hinges.endMm')).toHaveValue('100');
    await typed(userEvent.setup());
    cleanup();
    clearQuotingMemory();
    open();
    await screen.findByTestId('how-list');
    expect(screen.queryByTestId('how-unsaved')).toBeNull();
  });

  it('daca raspunsul se salveaza cat e fereastra deschisa, drumul continua singur', async () => {
    const { user } = open({ search: '?q=hinges.endMm' }), projects = link('/ro/quoting');
    await question('hinges.endMm');
    await typed(user);
    let finish = () => {};
    hold = new Promise<void>((r) => { finish = r; });
    await user.click(main());
    await user.click(projects);
    expect(screen.getByTestId('leave-text')).toBeInTheDocument();
    expect(followed).toEqual([]);
    await act(async () => finish());
    await waitFor(() => expect(followed).toEqual([true]));
    expect(stored).toEqual({ hinges: { endMm: 110 } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('fara drept de schimbare', () => {
  it('cine nu vede costurile afla de ce nu vede regulile; ele nici nu se cer', async () => {
    open({ viewCosts: false, canEdit: false });
    expect(screen.getByTestId('how-no-costs')).toHaveTextContent('firma a ascuns costurile pentru angajați');
    expect(screen.queryByTestId('how-we-work')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('raspunsurile se citesc ca text; nimic nu se poate salva', async () => {
    const { user } = open({ canEdit: false });
    expect(await screen.findByTestId('how-chapters')).toBeInTheDocument();
    /* „Urmeaza …” e o invitatie la raspuns: nu pentru cine nu poate raspunde */
    expect(screen.queryByTestId('how-next')).toBeNull();
    expect(screen.queryByTestId('how-agree-all')).toBeNull();
    expect(screen.queryByTestId('how-begin')).toBeNull();
    expect(screen.queryByText(T.agreeChapter.button)).toBeNull();
    await user.click(screen.getByTestId('how-row-fronts.gapMm'));
    const view = await question('fronts.gapMm');
    expect(within(view).queryByRole('textbox')).toBeNull();
    expect(screen.getByTestId('question-answer')).toHaveTextContent('1,5 mm');
    expect(screen.getByTestId('question-unanswered')).toHaveTextContent('Firma nu a răspuns încă la întrebarea asta.');
    expect(screen.queryByTestId('question-later')).toBeNull();
    expect(main()).toHaveTextContent(T.actions.next);
    await user.click(main());
    await question('hinges.endMm');
    /* la gaurile legate de o marca afla urmarea, fara indemnul de a raspunde */
    await user.click(main());
    await question('hinges.cupCentreMm');
    await user.click(main());
    await question('hinges.fix');
    expect(screen.getByTestId('question-unanswered')).toHaveTextContent('găurile acestea nu sunt în program');
    expect(screen.getByTestId('question-answer')).toHaveTextContent('la noi: cu șuruburi, fără găuri în programpropunere: cu dibluri');
    expect(screen.queryByTestId('question-brand')).toBeNull();
    expect(sent()).toEqual([]);
  });
});

it('antetul paginii: indemnul de a confirma e doar pentru cine poate raspunde; pe o intrebare ramane doar titlul', async () => {
  const page = (search = '') => {
    window.history.replaceState(null, '', `${PAGE}${search}`);
    return render(<QueryClientProvider client={new QueryClient()}><NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><HowWeWorkPage /></NextIntlClientProvider></QueryClientProvider>);
  };
  stored = {};
  advanced = {};
  const first = page();
  expect(await screen.findByText(T.subtitle)).toBeInTheDocument();
  first.unmount();
  manager = false;
  const second = page();
  expect(await screen.findByText(T.subtitleRead)).toBeInTheDocument();
  expect(screen.queryByText(T.subtitle)).toBeNull();
  second.unmount();
  manager = true;
  page('?q=fronts.gapMm');
  await question('fronts.gapMm');
  expect(screen.getByRole('heading', { level: 1, name: T.title })).toBeInTheDocument();
  expect(screen.queryByText(T.subtitle)).toBeNull();
}, SLOW);

it('in engleza: aceeasi pagina, cu punctul zecimal', async () => {
  const { user } = open({ lang: 'en' });
  expect(await screen.findByRole('heading', { name: /First cabinet: 0 of \d+ answers/ })).toBeInTheDocument();
  await user.click(screen.getByTestId('how-row-fronts.gapMm'));
  await question('fronts.gapMm');
  expect(box('construction.fronts.gapMm')).toHaveValue('1.5');
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('What gap do you leave around a door, on each side?');
  expect(questionById('fronts.gapMm')).toBeDefined();
});

it('reincarcarea: contul e citit deja cand pagina se leaga de ce a trimis serverul; React nu gaseste alta pagina decat a lui', async () => {
  window.history.replaceState(null, '', PAGE);
  stored = {};
  advanced = {};
  const app = (qc: QueryClient) => <QueryClientProvider client={qc}><NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><HowWeWorkPage /></NextIntlClientProvider></QueryClientProvider>;
  const host = document.body.appendChild(document.createElement('div')), qc = new QueryClient(), problems = vi.fn();
  host.innerHTML = renderToString(app(new QueryClient()));
  expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
  qc.setQueryData(QUOTING_KEYS.access, { mode: 'FULL', readOnlyReason: null, permissions: { viewCosts: true, manageCatalog: true } });
  let root: ReturnType<typeof hydrateRoot> | undefined;
  await act(async () => { root = hydrateRoot(host, app(qc), { onRecoverableError: problems }); });
  try {
    expect(await screen.findByTestId('how-chapters')).toBeInTheDocument();
    expect(problems).not.toHaveBeenCalled();
  } finally {
    act(() => root?.unmount());
    host.remove();
  }
});
