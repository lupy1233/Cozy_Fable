import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { ApiError } from '@/lib/api';
import { ownProduction } from '@/lib/quoting/own-production-fixture';
import { MONEY, sampleProduction } from '@/lib/quoting/production-fixture';
import type { CabinetViewerProps } from '@/components/production3d/cabinet-viewer';
import { afterCatalogChange } from '@/hooks/use-quoting-settings';
import { PRODUCTION_START, useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';

// docs/23: pagina Productie. Raspunsurile serverului si vizualizatorul 3D sunt inlocuite; testul ii vede proprietatile si
// ii cheama `onSelectPart`, ca o apasare pe o placa.
const viewer = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('@/components/production3d/cabinet-viewer', () => ({
  CabinetViewer: (props: CabinetViewerProps) => {
    viewer.last = props;
    return <div data-testid="cabinet-viewer" data-cabinet={props.cabinetId} data-part={props.selectedPartId ?? ''} />;
  },
}));
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
const calls: { path: string; method: string; body: unknown }[] = [];
let handler: (path: string, method: string, body: unknown) => unknown;
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return {
    ...real,
    api: vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ path, method, body });
      const r = await handler(path, method, body);
      if (r instanceof Error) throw r;
      return r;
    }),
  };
});
const saved = vi.hoisted(() => ({ files: [] as { name: string; blob: Blob }[] }));
vi.mock('@/lib/download', () => ({ saveBlob: (blob: Blob, name: string) => saved.files.push({ name, blob }) }));
const toasts = vi.hoisted(() => ({ list: [] as string[] }));
vi.mock('@/components/ui/toaster', () => {
  const add = (m: string) => toasts.list.push(m);
  return { toast: { error: add, success: add, info: add, warning: add } };
});

const reported = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('@/lib/monitoring', async (orig) => ({ ...(await orig<typeof import('@/lib/monitoring')>()), reportClientError: (e: unknown) => reported.list.push(e) }));

import * as files from '@/lib/quoting/production-files';
import { ProductionView } from './production-view';

// unele teste asteapta pauza dintre doua calcule ale aceluiasi membru
vi.setConfig({ testTimeout: 20_000 });

const P = 'p1';
// doua calcule ale aceluiasi membru au intre ele cel putin MIN_GAP_MS (3 s): al doilea vine mai tarziu
const SECOND = { timeout: 5000 };
const version = (n: number) => ({ id: `v${n}`, versionNo: n, createdAt: '2026-12-10T10:00:00Z', totals: { products: 0, net: 0, vat: 0, final: 0 } });
const startDraft = (): QuotingDraft =>
  ({ v: 1, camere: [], corpuri: ['cab-C1', 'cab-C2', 'cab-C3'].map((id) => ({ id, tip: 'jos_usi', L: 600, H: 720, A: 560, buc: 1, optiuni: {} })) }) as unknown as QuotingDraft;
let current: QuotingDraft;

// alt membru la fiecare test: bugetul de calcule pe minut e al membrului si tine de modul, nu de pagina
let userId = 'u0';
let users = 0;
interface HarnessProps { readOnly?: boolean; draftSaved?: boolean; conflict?: boolean; stamp?: string; activeId?: string | null; onExit?: () => void }
function Harness({ readOnly = false, draftSaved = true, conflict = false, stamp = 'c1', activeId = null, onExit = () => {} }: HarnessProps) {
  const [draft, setDraft] = useState(startDraft);
  current = draft;
  return (
    <ProductionView projectId={P} userId={userId} projectNumber="OF-0007" projectTitle="Proiect de probă" draft={draft} readOnly={readOnly} draftSaved={draftSaved} catalog={[]} catalogStamp={stamp} conflict={conflict} activeCabinetId={activeId} canEditRules edit={(fn) => setDraft((d) => fn(d))} onExit={onExit} />
  );
}
let qc: QueryClient;
const page = (props: HarnessProps, locale: 'ro' | 'en') => (
  <QueryClientProvider client={qc}>
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <Harness {...props} />
    </NextIntlClientProvider>
  </QueryClientProvider>
);
/** `again` = acelasi membru si aceeasi memorie a paginii: iesirea din „Producție” si intoarcerea */
function show(props: HarnessProps = {}, locale: 'ro' | 'en' = 'ro', again = false) {
  if (!again) {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    userId = `u${(users += 1)}`;
    qc.setQueryData(['auth', 'me'], { id: userId });
  }
  const r = render(page(props, locale));
  return { ...r, change: (next: HarnessProps) => r.rerender(page(next, locale)) };
}
const DOWNLOADS = ['files-cnc-download', 'files-cut-download', 'files-router-download', 'files-step-download'];
const allOff = () => DOWNLOADS.forEach((id) => expect(screen.getByTestId(id), id).toBeDisabled());
const allOn = () => DOWNLOADS.forEach((id) => expect(screen.getByTestId(id), id).toBeEnabled());
const T = ro.Quoting.production;
/** cu doua fronturi de cutie pe care glisiera le cere mai scurte decat in lista */
function withOtherSizes() {
  const dto = sampleProduction();
  dto.model.parts.push({ ...dto.model.parts[2], id: 'C1-05', name: 'Față/spate cutie sertar', kind: 'BOX_FRONT', length: 553, width: 350, quantity: 2, ops: [] });
  dto.model.issues.push({ code: 'RUNNER_BOX_WIDTH', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', params: { box: 553, need: 547, t: 16 }, message: 'Glisiera cere…' });
  return dto;
}
const props = () => viewer.last as CabinetViewerProps;
const openTab = (name: string) => userEvent.click(screen.getByRole('tab', { name }));
const partButton = (id: string) => within(screen.getByTestId('production-parts')).getByRole('button', { name: id });
const drafts = () => calls.filter((c) => c.path === `/quoting/projects/${P}/production`);

beforeEach(() => {
  calls.length = 0;
  saved.files.length = 0;
  toasts.list.length = 0;
  reported.list.length = 0;
  window.localStorage.clear();
  // locul tinut minte (sursa, fila, corpul) nu trece dintr-un test in altul. Un corp e deja cerut: fila se deschide pe el, nu pe
  // toata camera (cabinets-tab.test.tsx are testele camerei)
  useQuotingWorkspace.setState({ projectId: P, productionPlace: { ...PRODUCTION_START, tab: 'cabinets', cabinetId: 'cab-C1' } });
  handler = (path, method) => {
    if (path === `/quoting/projects/${P}/versions` && method === 'GET') return [version(2), version(1)];
    if (path === `/quoting/projects/${P}/versions`) return version(3);
    if (path === `/quoting/projects/${P}/production`) return sampleProduction();
    const v = /versions\/(\d+)\/production$/.exec(path);
    if (v) return sampleProduction({ source: 'VERSION', versionNo: Number(v[1]), rulesSource: 'VERSION', fingerprint: `0000000${v[1]}` });
    if (path.endsWith('/documents')) return { id: 'd1', url: 'https://storage.example.test/x' };
    return {};
  };
});

describe('pagina Producție', () => {
  it('arata proiectul, numerele, amprenta si randul despre panoul de test; focusul e pe iesire', async () => {
    const onExit = vi.fn();
    show({ onExit });
    expect(screen.getByTestId('production-exit')).toHaveFocus();
    expect((await screen.findByTestId('production-totals')).textContent).toContain('4 corpuri · 7 piese · 8 găuri · 4 plăci');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('OF-0007Proiect de probă');
    expect(screen.getByTestId('production-fingerprint').textContent).toBe('Codul calculului AB12CD34');
    // ce inseamna codul se afla si la atingere, nu doar la trecerea cu mausul
    expect(screen.getByTestId('production-code-hint')).not.toBeVisible();
    await userEvent.click(screen.getByTestId('production-fingerprint'));
    expect(screen.getByTestId('production-code-hint')).toBeVisible();
    expect(screen.getByTestId('production-code-hint').textContent).toBe(T.fingerprintHint);
    expect(screen.getByTestId('production-test-panel').textContent).toBe('Fă întâi o probă pe un panou de test.');
    // ciorna de pe ecran pleaca in cerere
    expect(drafts()).toEqual([{ path: `/quoting/projects/${P}/production`, method: 'POST', body: { draft: startDraft() } }]);
    await userEvent.click(screen.getByTestId('production-exit'));
    expect(onExit).toHaveBeenCalled();
  });

  it('sursa: versiunile inghetate se citesc cu GET, au amprenta lor si nu au alegeri de gaurire', async () => {
    show();
    expect(await screen.findByTestId('production-choices')).toBeInTheDocument();
    const source = screen.getByTestId('production-source');
    await waitFor(() => expect(within(source).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ciorna de acum', 'Versiunea 2 · 10 dec. 2026', 'Versiunea 1 · 10 dec. 2026']));
    await userEvent.selectOptions(source, '2');
    // pana vine raspunsul, ce era pe ecran ramane, marcat ca vechi
    expect(screen.getByTestId('production-view')).toHaveAttribute('data-stale', 'true');
    await waitFor(() => expect(screen.getByTestId('production-fingerprint').textContent).toBe('Codul calculului 00000002'), SECOND);
    expect(calls.at(-1)).toMatchObject({ path: `/quoting/projects/${P}/versions/2/production`, method: 'GET' });
    expect(screen.queryByTestId('production-choices')).toBeNull();
    expect(screen.getByTestId('production-choices-frozen')).toBeInTheDocument();
  });

  it('3D ↔ tabel ↔ desen: aceeasi piesa peste tot; alt corp goleste alegerea', async () => {
    show();
    await screen.findByTestId('production-totals');
    expect(props()).toMatchObject({ cabinetId: 'cab-C1', selectedPartId: null });
    // din tabel
    await userEvent.click(partButton('C1-04'));
    expect(props().selectedPartId).toBe('C1-04');
    expect(screen.getByTestId('part-drawing').querySelector('svg')).toHaveAttribute('data-part', 'C1-04');
    // din 3D
    act(() => props().onSelectPart('C1-01'));
    expect(partButton('C1-01')).toHaveAttribute('aria-current', 'true');
    expect(partButton('C1-04')).not.toHaveAttribute('aria-current');
    expect(screen.getByTestId('part-drawing').querySelector('svg')).toHaveAttribute('data-part', 'C1-01');
    // fata a doua a piesei gaurite pe ambele parti
    await userEvent.click(within(screen.getByTestId('part-program')).getByRole('radio', { name: 'Fața 2' }));
    expect(screen.getByTestId('part-drawing').querySelector('svg')).toHaveAttribute('data-side', '2');
    // o gaura de pe desen se aprinde in 3D
    const holeOnDrawing = screen.getByTestId('part-drawing').querySelector('[data-hole]') as Element;
    fireEvent.click(holeOnDrawing);
    expect(props().highlight).toMatchObject({ partId: 'C1-01' });
    act(() => props().onSelectPart(null));
    expect(screen.queryByTestId('part-drawing')).toBeNull();
    await userEvent.click(screen.getAllByTestId('production-cabinet')[1]);
    expect(props()).toMatchObject({ cabinetId: 'cab-C2', selectedPartId: null });
  });

  it('lista corpurilor: cautare, doar cu probleme, starea spusa si in cuvinte', async () => {
    show();
    await screen.findByTestId('production-totals');
    const rows = () => screen.queryAllByTestId('production-cabinet').map((r) => r.getAttribute('data-cabinet'));
    expect(rows()).toEqual(['C1', 'C2', 'C3']);
    expect(screen.getAllByTestId('production-cabinet')[1].textContent).toContain(T.state.ERROR);
    await userEvent.type(screen.getByTestId('production-search'), 'suspendat');
    expect(rows()).toEqual(['C2']);
    await userEvent.clear(screen.getByTestId('production-search'));
    await userEvent.type(screen.getByTestId('production-search'), 'zzz');
    expect(rows()).toEqual([]);
    await userEvent.click(within(screen.getByTestId('production-no-match')).getByRole('button'));
    expect(rows()).toEqual(['C1', 'C2', 'C3']);
    // Esc: intai goleste cautarea (si il consuma, ca sa nu inchida pagina), abia pe campul gol trece mai departe
    await userEvent.type(screen.getByTestId('production-search'), 'suspendat');
    expect(fireEvent.keyDown(screen.getByTestId('production-search'), { key: 'Escape' })).toBe(false);
    expect(screen.getByTestId('production-search')).toHaveValue('');
    expect(rows()).toEqual(['C1', 'C2', 'C3']);
    expect(fireEvent.keyDown(screen.getByTestId('production-search'), { key: 'Escape' })).toBe(true);
  });

  it('alegerea balamalei se scrie pe corpul ciornei si porneste un calcul nou', async () => {
    show();
    const group = await screen.findByTestId('choice-hinge-1');
    expect(within(group).getByRole('radio', { name: 'stânga' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(group).getByRole('radio', { name: 'dreapta' }));
    expect((current.corpuri[0] as { production?: unknown }).production).toEqual({ hinges: ['RIGHT'] });
    // pana vine calculul: ce a ales omul, iar fisierele sunt oprite
    expect(within(screen.getByTestId('choice-hinge-1')).getByRole('radio', { name: 'dreapta' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('production-view')).toHaveAttribute('data-stale', 'true');
    await waitFor(() => expect(drafts()).toHaveLength(2), SECOND);
    expect((drafts()[1].body as { draft: QuotingDraft }).draft.corpuri[0]).toMatchObject({ production: { hinges: ['RIGHT'] } });
    await waitFor(() => expect(screen.getByTestId('production-view')).not.toHaveAttribute('data-stale'), SECOND);
  });

  it('găurire: filtre, tabelul gaurilor, „Arată în 3D” duce la corpul piesei', async () => {
    show();
    await screen.findByTestId('production-totals');
    await openTab('Găurire');
    const ids = () => screen.getAllByTestId('drilling-row').map((r) => r.getAttribute('data-part'));
    expect(ids()).toEqual(['C1-01', 'C1-02', 'C1-04', 'C2-01', 'C2-02', 'C3-01']);
    // nicio piesa aleasa: se vede prima din lista, si dupa filtrare
    const seen = () => within(screen.getByTestId('drilling-detail')).getByTestId('part-detail').getAttribute('data-part');
    expect(seen()).toBe('C1-01');
    expect(screen.getByRole('button', { name: 'C1-01' })).toHaveAttribute('aria-current', 'true');
    // alegerea din fila Corpuri nu se schimba singura
    expect(props().selectedPartId ?? null).toBeNull();
    await userEvent.selectOptions(screen.getByTestId('drilling-cabinet'), 'cab-C2');
    expect(seen()).toBe('C2-01');
    // o gaura apasata pe ea o si alege
    await userEvent.click(screen.getByTestId('hole-row-A'));
    expect(props()).toMatchObject({ selectedPartId: 'C2-01', highlight: { partId: 'C2-01', purpose: 'CAM_BOLT_FACE' } });
    await userEvent.click(screen.getByTestId('hole-row-A'));
    await userEvent.selectOptions(screen.getByTestId('drilling-cabinet'), '');
    await userEvent.click(screen.getByTestId('drilling-only-problems'));
    expect(ids()).toEqual(['C1-02', 'C2-02', 'C3-01']);
    await userEvent.click(screen.getByTestId('drilling-only-problems'));
    await userEvent.selectOptions(screen.getByTestId('drilling-material'), 'm-stejar');
    expect(ids()).toEqual(['C1-04']);
    await userEvent.selectOptions(screen.getByTestId('drilling-material'), '');
    await userEvent.selectOptions(screen.getByTestId('drilling-cabinet'), 'cab-C2');
    await userEvent.click(screen.getByRole('button', { name: 'C2-01' }));
    const table = screen.getByTestId('hole-table');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(table.textContent).toContain(T.purposes.CAM_BOLT_FACE);
    await userEvent.click(screen.getByTestId('hole-row-A'));
    expect(props().highlight).toEqual({ partId: 'C2-01', purpose: 'CAM_BOLT_FACE' });
    await userEvent.click(within(screen.getByTestId('drilling-detail')).getByTestId('part-show3d'));
    expect(screen.getByRole('tab', { name: 'Corpuri' })).toHaveAttribute('aria-selected', 'true');
    expect(props()).toMatchObject({ cabinetId: 'cab-C2', selectedPartId: 'C2-01' });
    // filtrele raman la intoarcere
    await openTab('Găurire');
    expect(ids()).toEqual(['C2-01', 'C2-02']);
  });

  it('debitare: placile la fel o data („× 3”), piesa apasata, piesele care nu incap, setarile si legatura spre reguli', async () => {
    show();
    await screen.findByTestId('production-totals');
    await openTab('Debitare');
    expect(screen.getByTestId('cutting-stats').textContent).toBe('3 plăci · folosit 21\u00a0% · 12,4 m de tăiat · 3 resturi păstrate');
    const sheet = screen.getByTestId('cutting-sheet');
    expect(sheet.textContent).toContain('× 3');
    expect(screen.getByTestId('cutting-unplaced').textContent).toContain('C3-01');
    fireEvent.click(sheet.querySelector('g[data-part="C1-02"]') as Element);
    expect(screen.getByTestId('cutting-piece-info')).toHaveAttribute('data-part', 'C1-02');
    expect(screen.getByTestId('cutting-piece-info').textContent).toContain('Pe plăcile: 1');
    expect(screen.getByTestId('cutting-settings').textContent).toContain('4 mm');
    expect(within(screen.getByTestId('cutting-settings')).getByRole('link')).toHaveAttribute('href', '/quoting/rules?tab=advanced');
    // si fara mouse: lista pieselor de pe placa
    await userEvent.click(screen.getByTestId('cutting-pieces-toggle'));
    await userEvent.click(within(screen.getByTestId('cutting-pieces')).getByRole('button', { name: 'C2-01' }));
    await userEvent.click(screen.getByTestId('cutting-show3d'));
    expect(props()).toMatchObject({ cabinetId: 'cab-C2', selectedPartId: 'C2-01' });
  });

  it('debitare: placa poarta numarul de pe etichete, unde se numara si cele taiate la fel; desenul nu are si el alt numar', async () => {
    const dto = sampleProduction();
    const [plan] = dto.plan.materials;
    const [first] = plan.sheets;
    plan.sheets.push({ ...first, index: 2, repeat: 2, pieces: [first.pieces[0]] }, { ...first, index: 3, repeat: 1, pieces: [first.pieces[1]] });
    plan.sheetCount = 6;
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    show();
    await screen.findByTestId('production-totals');
    await openTab('Debitare');
    const sheets = screen.getAllByTestId('cutting-sheet');
    expect(sheets.map((s) => s.querySelector('figcaption b')!.textContent)).toEqual(['Plăcile 1–3 × 3', 'Plăcile 4–5 × 2', 'Placa 6']);
    expect(sheets.map((s) => within(s).getByRole('group').getAttribute('aria-label'))).toEqual([
      'Plăcile 1–3 din PAL alb de probă 18, 3 piese', 'Plăcile 4–5 din PAL alb de probă 18, o piesă', 'Placa 6 din PAL alb de probă 18, o piesă',
    ]);
    for (const s of sheets) {
      const drawn = s.querySelector('.adm-pr-pl-drawing > svg')!;
      expect(drawn).toHaveAttribute('aria-hidden', 'true');
      expect(drawn).not.toHaveAttribute('aria-label');
    }
    fireEvent.click(sheets[2].querySelector('g[data-part="C1-02"]') as Element);
    expect(screen.getByTestId('cutting-piece-info').textContent).toContain('Pe plăcile: 1–3, 6');
  });

  it('debitare: piesele care nu se taie asa sunt hasurate, cu semn si numarate; motivul e pe fisa piesei, in limba paginii', async () => {
    const dto = withOtherSizes();
    const sheet = dto.plan.materials[0].sheets[0];
    sheet.pieces.push({ partId: 'C1-05', x: 10, y: 900, l: 553, w: 350, rotated: false }, { partId: 'C2-02', x: 700, y: 900, l: 720, w: 560, rotated: false });
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    const { unmount } = show();
    await screen.findByTestId('production-totals');
    await openTab('Debitare');
    // placa se taie de trei ori la fel: 2 piese × 3
    expect(screen.getByTestId('cutting-marked').textContent).toBe('6 piese hașurate au erori sau se taie la altă cotă. Vezi „Verificări”.');
    expect(screen.getAllByTestId('cutting-material-marked').map((e) => e.textContent)).toEqual(['6 piese de verificat']);
    const drawn = (id: string) => screen.getByTestId('cutting-sheet').querySelector(`[data-part="${id}"]`)!;
    expect([...screen.getByTestId('cutting-sheet').querySelectorAll('[data-cut-mark]')].map((m) => [m.closest('[data-part]')!.getAttribute('data-part'), m.getAttribute('data-cut-mark')])).toEqual([['C1-05', 'WARN'], ['C2-02', 'ERROR']]);
    for (const id of ['C1-05', 'C2-02']) {
      // hasura chiar exista, are cotele piesei, iar semnul e langa ea; numele piesei ramane deasupra
      const [piece, hatched] = [...drawn(id).querySelectorAll('rect')];
      const pattern = /^url\(#(.+)\)$/.exec(hatched.getAttribute('fill')!)![1];
      expect(document.getElementById(pattern)?.tagName, id).toBe('pattern');
      for (const a of ['x', 'y', 'width', 'height']) expect(hatched.getAttribute(a), `${id} ${a}`).toBe(piece.getAttribute(a));
      expect(drawn(id).querySelector('[data-cut-mark] > g'), id).not.toBeNull();
      expect(drawn(id).lastElementChild?.tagName, id).toBe('text');
    }
    fireEvent.click(drawn('C1-05'));
    expect(screen.getByTestId('cutting-piece-why').textContent).toContain('corectează cutia înainte de tăiere');
    fireEvent.click(drawn('C2-02'));
    expect(screen.getByTestId('cutting-piece-why').textContent).toContain('iese din placa');
    fireEvent.click(drawn('C1-01'));
    expect(screen.getByTestId('cutting-piece-info')).toHaveAttribute('data-part', 'C1-01');
    expect(screen.queryByTestId('cutting-piece-why')).toBeNull();
    await userEvent.click(screen.getByTestId('cutting-pieces-toggle'));
    const list = within(screen.getByTestId('cutting-pieces'));
    for (const name of ['C1-01', 'C1-05, se taie la altă cotă', 'C2-02, are erori']) expect(list.getByRole('button', { name }), name).toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId('cutting-marked')).getByRole('button', { name: '„Verificări”' }));
    expect(screen.getByRole('tab', { name: 'Verificări' })).toHaveAttribute('aria-selected', 'true');
    // materialul fara astfel de piese nu are randul
    await openTab('Debitare');
    await userEvent.click(screen.getAllByTestId('cutting-material')[1]);
    expect(screen.queryByTestId('cutting-marked')).toBeNull();
    unmount();
    show({}, 'en');
    await screen.findByTestId('production-totals');
    await openTab('Cutting');
    expect(screen.getByTestId('cutting-marked').textContent).toBe('6 hatched pieces have errors or are cut to another size. See “Checks”.');
    fireEvent.click(drawn('C1-05'));
    expect(screen.getByTestId('cutting-piece-why').textContent).toContain('correct the box before cutting');
  });

  it('debitare: si piesele care nu se taie din placa, dar au eroare sau alta cota, o spun in lista lor', async () => {
    const dto = withOtherSizes();
    dto.model.materials[0].sheet = null;
    dto.plan.materials.shift();
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    show();
    await screen.findByTestId('production-totals');
    await openTab('Debitare');
    const rows = within(screen.getByTestId('cutting-ready-made')).getAllByRole('listitem');
    const marked = rows.filter((r) => within(r).queryByTestId('cutting-ready-mark')).map((r) => `${r.textContent!.slice(0, 5)} ${within(r).getByTestId('cutting-ready-mark').textContent}`);
    expect(marked.sort()).toEqual(['C1-05 se taie la altă cotă', 'C2-02 are erori', 'C3-01 are erori']);
    expect(rows.length).toBeGreaterThan(marked.length);
  });

  it('numaratorile sunt pe bucati, ca in capul paginii; unde se numara coduri, scrie „coduri”', async () => {
    const dto = sampleProduction();
    // doua piese la fel, cu acelasi cod
    dto.model.parts.find((p) => p.id === 'C2-02')!.quantity = 2;
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    show();
    expect((await screen.findByTestId('production-totals')).textContent).toContain('8 piese');
    await openTab('Găurire');
    await userEvent.click(screen.getByTestId('drilling-cabinet'));
    expect(screen.getByTestId('drilling-shown').textContent).toMatch(/^\d din 7 coduri$/);
    await openTab('Fișiere');
    expect(screen.getByTestId('files-cnc-left').textContent).toContain('3 piese rămân fără fișier');
    expect(screen.getByTestId('files-cnc-left').textContent).toContain('C2-02 × 2');
    expect(screen.getByTestId('files-cut-errors').textContent).toContain('3 piese au erori și sunt în listă');
    expect(screen.getByTestId('files-router-left').textContent).toBe('3 piese cu erori rămân pe dinafară.');
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'cutrite-ptx');
    expect(screen.getByTestId('files-cut-blocked').textContent).toContain('3 piese din plan au erori');
  });

  it('versiune cu ceva de reparat: regulile ei sunt inghetate, deci se spune calea spre o versiune noua, cu butonul spre ciorna', async () => {
    const from = (v: number, over: (dto: ReturnType<typeof sampleProduction>) => void) => {
      const dto = sampleProduction({ source: 'VERSION', versionNo: v, rulesSource: 'VERSION' });
      over(dto);
      return dto;
    };
    const base = handler;
    let answer = from(2, () => {});
    handler = (path, method, body) => (/versions\/2\/production$/.test(path) ? answer : base(path, method, body));
    const enter = async () => {
      useQuotingWorkspace.setState({ projectId: P, productionPlace: { ...PRODUCTION_START, source: 2, tab: 'checks' } });
      const shown = show();
      await screen.findByTestId('production-checks');
      await waitFor(() => expect(screen.queryByTestId('production-recalculating')).toBeNull(), SECOND);
      return shown;
    };
    const first = await enter();
    const line = screen.getByTestId('production-frozen-rules');
    expect(line.textContent).toContain('Regulile versiunii sunt înghețate. Schimbă regula, alege „Ciorna de acum” și îngheață o versiune nouă.');
    // sub erori, inainte de avertizari
    expect(line.previousElementSibling).toHaveAttribute('data-testid', 'checks-ERROR');
    await openTab('Fișiere');
    const print = within(screen.getByTestId('files-print'));
    expect(print.getByTestId('files-print-errors').textContent).toContain('2 piese au erori');
    expect(print.getByTestId('production-frozen-rules').textContent).toContain(T.frozenRules.text);
    await userEvent.click(print.getByTestId('frozen-rules-draft'));
    expect(screen.getByTestId('production-source')).toHaveValue('draft');
    await waitFor(() => expect(screen.queryByTestId('production-frozen-rules')).toBeNull(), SECOND);
    first.unmount();
    // o avertizare care se rezolva din reguli, fara nicio eroare
    answer = from(2, (dto) => void (dto.model.issues = [{ code: 'BOX_SYSTEM_TEMPLATE', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', message: 'Sertar…' }]));
    const second = await enter();
    expect(screen.getByTestId('production-frozen-rules')).toBeInTheDocument();
    second.unmount();
    // alta avertizare (nu tine de reguli) sau o versiune veche, calculata cu regulile de azi ale firmei: nu e nevoie de alta versiune
    for (const over of [
      (dto: ReturnType<typeof sampleProduction>) => void (dto.model.issues = dto.model.issues.filter((i) => i.severity !== 'ERROR')),
      (dto: ReturnType<typeof sampleProduction>) => void (dto.rulesSource = 'COMPANY'),
    ]) {
      answer = from(2, over);
      const next = await enter();
      expect(screen.queryByTestId('production-frozen-rules')).toBeNull();
      next.unmount();
    }
  });

  it('fișiere: piesele cu erori sunt numite si lasate afara; arhiva se descarca; formatul ramane ales', async () => {
    const { unmount } = show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    expect(screen.getByTestId('files-cnc-ready').textContent).toBe('5 programe pentru 4 bucăți');
    const left = screen.getByTestId('files-cnc-left');
    expect(left.textContent).toContain('2 piese rămân fără fișier');
    expect(within(left).getAllByRole('button').map((b) => b.textContent)).toEqual(['C2-02', 'C3-01']);
    await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), 'KDT');
    await userEvent.click(screen.getByTestId('files-cnc-download'));
    await waitFor(() => expect(saved.files.map((f) => f.name)).toEqual(['OF-0007_AB12CD34_gaurire-KDT.zip']));
    expect(toasts.list.at(-1)).toContain('OF-0007_AB12CD34_gaurire-KDT.zip');
    // lista de debitare are toate piesele: se spune ca unele au erori; planul pentru fierastrau nu se face
    expect(screen.getByTestId('files-cut-errors')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'cutrite-ptx');
    expect(screen.getByTestId('files-cut-download')).toBeDisabled();
    expect(screen.getByTestId('files-cut-blocked')).toBeInTheDocument();
    // placile pentru router: numarul pieselor lasate afara si, dupa descarcare, observatiile
    expect(screen.getByTestId('files-router-left').textContent).toBe('2 piese cu erori rămân pe dinafară.');
    await userEvent.click(screen.getByTestId('files-router-download'));
    await waitFor(() => expect(saved.files.map((f) => f.name)).toContain('OF-0007_AB12CD34_router-DXF.zip'));
    expect((await screen.findByTestId('files-router-warnings')).textContent).toContain('Între piese sunt 12 mm');
    // legatura spre Claude: fila noua, fara referinta; nimic nu se trimite
    const link = within(screen.getByTestId('files-step')).getByRole('link', { name: 'claude.ai' });
    expect(link).toHaveAttribute('href', 'https://claude.ai');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('target', '_blank');
    await userEvent.click(within(left).getByRole('button', { name: 'C2-02' }));
    expect(props()).toMatchObject({ cabinetId: 'cab-C2', selectedPartId: 'C2-02' });
    unmount();
    show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    expect(screen.getByTestId('files-cnc-format')).toHaveValue('KDT');
  });

  it('„Copiază cererea” pentru 3D Builds: numerele si cotele corpurilor, in limba paginii; niciun nume din proiect', async () => {
    const copied: string[] = [];
    const before = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
    try {
      const { unmount } = show();
      await screen.findByTestId('production-totals');
      await openTab('Fișiere');
      await userEvent.selectOptions(screen.getByTestId('files-step-what'), T.files.step.project);
      await userEvent.click(screen.getByTestId('files-step-ask'));
      await waitFor(() => expect(toasts.list.at(-1)).toBe(T.files.step.asked));
      expect(copied[0]).toContain('unui proiect cu 3 corpuri de mobilă: C1 (600 × 720 × 560), C2 (600 × 700 × 560), C3 (600 × 720 × 560).');
      await userEvent.selectOptions(screen.getByTestId('files-step-what'), 'cab-C2');
      await userEvent.click(screen.getByTestId('files-step-ask'));
      await waitFor(() => expect(copied).toHaveLength(2));
      expect(copied[1]).toContain('al unui corp de mobilă: C2 (600 × 700 × 560).');
      // arhiva: cate un fisier de corp, nu „modelul 3D al unui proiect”
      await userEvent.selectOptions(screen.getByTestId('files-step-what'), T.files.step.projectZip);
      await userEvent.click(screen.getByTestId('files-step-ask'));
      await waitFor(() => expect(copied).toHaveLength(3));
      expect(copied[2]).toMatch(/^Am atașat o arhivă cu câte un fișier STEP pentru fiecare dintre cele 3 corpuri de mobilă: C1 \(600 × 720 × 560\), C2 .*Fă un 3D Build cu toate:/);
      unmount();
      show({}, 'en');
      await screen.findByTestId('production-totals');
      await openTab('Files');
      await userEvent.selectOptions(screen.getByTestId('files-step-what'), en.Quoting.production.files.step.projectZip);
      await userEvent.click(screen.getByTestId('files-step-ask'));
      await waitFor(() => expect(copied).toHaveLength(4));
      expect(copied[3]).toMatch(/^I have attached an archive with one STEP file for each of the 3 furniture cabinets: C1 \(600 × 720 × 560\)/);
      const zip = (locale: 'ro' | 'en', n: number) => createTranslator({ locale, messages: locale === 'ro' ? ro : en, namespace: 'Quoting.production.files.step' })('askZip', { n, list: 'C1' });
      expect(zip('ro', 1)).toContain('o arhivă cu fișierul STEP al unui corp de mobilă: C1.');
      expect(zip('ro', 20)).toContain('pentru fiecare dintre cele 20 de corpuri de mobilă: C1.');
      expect(zip('en', 1)).toContain('an archive with the STEP file of one furniture cabinet: C1.');
      for (const text of copied) expect(text).not.toMatch(/Proiect de prob|Bucătărie|Hol|Corp bază|Corp suspendat|OF-0007|probă 18|[{}]/);
      // browserul nu lasa copierea: se spune, nu se tace
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => Promise.reject(new Error('refuzat')) } });
      await userEvent.click(screen.getByTestId('files-step-ask'));
      await waitFor(() => expect(toasts.list.at(-1)).toBe(en.Quoting.production.files.step.askFailed));
    } finally {
      if (before) Object.defineProperty(navigator, 'clipboard', before);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('SCM: fara origine si semnul adancimii alese de om, programele nu se pot descarca; alegerile raman data viitoare', async () => {
    const { unmount } = show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    expect(screen.queryByTestId('files-cnc-through')).toBeNull();
    await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), 'XXL');
    expect(screen.getByTestId('files-xxl-origin')).toHaveValue('');
    expect(screen.getByTestId('files-xxl-depth')).toHaveValue('');
    expect(screen.getByTestId('files-cnc-through')).toBeInTheDocument();
    expect(screen.getByTestId('files-cnc-choose').textContent).toBe(T.files.cnc.chooseMachine);
    expect(screen.getByTestId('files-cnc-download')).toBeDisabled();
    await userEvent.selectOptions(screen.getByTestId('files-xxl-origin'), 'REAR');
    expect(screen.getByTestId('files-cnc-download')).toBeDisabled();
    await userEvent.selectOptions(screen.getByTestId('files-xxl-depth'), 'NEGATIVE');
    expect(screen.queryByTestId('files-cnc-choose')).toBeNull();
    await userEvent.click(screen.getByTestId('files-cnc-download'));
    await waitFor(() => expect(saved.files.map((x) => x.name)).toEqual(['OF-0007_AB12CD34_gaurire-XXL.zip']));
    expect(await screen.findByTestId('files-cnc-warnings')).toBeInTheDocument();
    // alta alegere: ce s-a spus despre arhiva dinainte nu mai e valabil
    await userEvent.selectOptions(screen.getByTestId('files-xxl-origin'), 'FRONT');
    expect(screen.queryByTestId('files-cnc-warnings')).toBeNull();
    unmount();
    show();
    await screen.findByTestId('production-totals', undefined, SECOND);
    await openTab('Fișiere');
    expect(screen.getByTestId('files-cnc-format')).toHaveValue('XXL');
    expect(screen.getByTestId('files-xxl-origin')).toHaveValue('FRONT');
    expect(screen.getByTestId('files-xxl-depth')).toHaveValue('NEGATIVE');
  });

  it('cat ciorna e schimbata si calculul nu a venit, niciun fisier nu se poate face', async () => {
    let release: (v: unknown) => void = () => {};
    show();
    const group = await screen.findByTestId('choice-hinge-1');
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? new Promise((r) => (release = r)) : base(path, method, body));
    await openTab('Fișiere');
    expect(screen.getByTestId('files-cnc-download')).toBeEnabled();
    await openTab('Corpuri');
    await userEvent.click(within(group).getByRole('radio', { name: 'dreapta' }));
    await openTab('Fișiere');
    expect(screen.getByTestId('files-stale')).toBeInTheDocument();
    for (const id of ['files-cnc-download', 'files-cut-download', 'files-router-download', 'files-step-download']) expect(screen.getByTestId(id), id).toBeDisabled();
    await waitFor(() => expect(drafts()).toHaveLength(2), SECOND);
    await act(async () => release(sampleProduction({ fingerprint: 'FFFF0000' })));
    await waitFor(() => expect(screen.getByTestId('files-cnc-download')).toBeEnabled());
    expect(screen.getByTestId('production-fingerprint').textContent).toContain('FFFF0000');
  });

  it('de tipărit: din ciorna cere inghetarea (existenta) si trece pe versiunea noua; de acolo se fac PDF-urile', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    expect(screen.getByTestId('files-print-draft').textContent).toBe(T.files.print.draft);
    await userEvent.click(screen.getByTestId('files-print-freeze'));
    await waitFor(() => expect(calls.some((c) => c.method === 'GET' && c.path.endsWith('/versions/3/production'))).toBe(true), SECOND);
    await userEvent.click(await screen.findByTestId('files-print-sheets'));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/versions/3/documents'))).toMatchObject({ method: 'POST', body: { kind: 'production_sheets_pdf' } }));
    await waitFor(() => expect(screen.getByTestId('files-print-labels')).toBeEnabled());
    await userEvent.click(screen.getByTestId('files-print-labels'));
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith('/documents')).at(-1)?.body).toEqual({ kind: 'production_labels_pdf' }));
  });

  it('doar citire: cere ciorna salvata (fara corp in cerere), nu are alegeri si nu ingheata; fisierele raman', async () => {
    show({ readOnly: true });
    await screen.findByTestId('production-totals');
    expect(drafts()[0].body).toEqual({});
    expect(screen.queryByTestId('production-choices')).toBeNull();
    await openTab('Fișiere');
    expect(screen.getByTestId('files-print-freeze')).toBeDisabled();
    expect(screen.getByTestId('files-print')).toHaveTextContent(ro.Quoting.documents.freezeReadOnly);
    expect(screen.getByTestId('files-cnc-download')).toBeEnabled();
  });

  it('verificările: insigna le deschide; erorile intai, in limba paginii; locul duce la piesa', async () => {
    show();
    const health = await screen.findByTestId('production-health');
    expect(health).toHaveAccessibleName('2 erori · 1 avertizare');
    // pe telefon se vad doar semnele si numerele
    expect(within(health).getByTestId('production-health-short').textContent).toBe('21');
    expect(within(health).getByTestId('production-health-short').querySelectorAll('svg')).toHaveLength(2);
    await userEvent.click(health);
    expect(screen.getByRole('tab', { name: 'Verificări' })).toHaveAttribute('aria-selected', 'true');
    const rows = screen.getAllByTestId('check-row');
    expect(rows.map((r) => r.getAttribute('data-code'))).toEqual(['HOLE_OUTSIDE', 'UNKNOWN_PIECE', 'HOLES_CLOSE', 'HANDLE_TEMPLATE']);
    expect(rows[2].textContent).toContain('rămân doar 1,5 mm');
    await userEvent.click(within(rows[0]).getByTestId('check-show'));
    expect(props()).toMatchObject({ cabinetId: 'cab-C2', selectedPartId: 'C2-02' });
    expect(screen.getByTestId('part-issues').textContent).toContain('iese din placa');
  });

  it('eroarea serverului: pe cod, cu „Recalculează”; un rezultat vechi ramane pe ecran, fara fisiere', async () => {
    const good = handler;
    handler = (path, method, body) => (path.endsWith('/production') ? new ApiError('QUOTING_ENGINE_BUSY', 503, 'busy') : good(path, method, body));
    show();
    const box = await screen.findByTestId('production-error');
    expect(box.textContent).toContain(T.error.title);
    expect(box.textContent).toContain(ro.Quoting.apiErrors.QUOTING_ENGINE_BUSY);
    expect(box.textContent).not.toContain('busy');
    handler = good;
    await userEvent.click(screen.getByTestId('production-retry'));
    expect(await screen.findByTestId('production-totals', {}, SECOND)).toBeInTheDocument();
  });

  it('proiect fara corpuri: se spune ce lipseste, fara file goale', async () => {
    handler = (path) => (path.endsWith('/production') ? { ...sampleProduction(), model: { version: 1, cabinets: [], parts: [], materials: [], issues: [] } } : []);
    show();
    expect(await screen.findByTestId('production-empty')).toHaveTextContent(T.empty.title);
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('nicio suma de bani in nicio fila si in nicio statie; engleza e intreaga (fara chei si fara texte romanesti ale paginii)', async () => {
    const problems: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((...a) => void problems.push(a[0]));
    show({}, 'en');
    await screen.findByTestId('production-totals');
    for (const name of ['Cabinets', 'Drilling', 'Cutting', 'Files', 'Checks']) {
      await openTab(name);
      if (name === 'Drilling') await userEvent.click(screen.getByRole('button', { name: 'C1-01' }));
      const page = screen.getByTestId('production-view');
      expect(within(page).queryAllByText(MONEY), name).toEqual([]);
      // si textele din desene (fisa piesei, placa din planul de debitare)
      expect(page.textContent, name).not.toMatch(/Quoting\.|Laterală|Corpul|Găuri|Piesă|Recalculează|Amprentă|SPATE|FAȚĂ|Cotă|fibr|cant(?![a-z])|Rest de/);
      if (name === 'Drilling') expect(within(screen.getByTestId('drilling-detail')).getByTestId('part-drawing').textContent).toContain('Side panel');
      if (name === 'Cutting') expect(screen.getByTestId('cutting-stats').textContent).toContain('21% used');
    }
    // fluxul de lucru si statiile deschise din el, cu hartia lor cu tot (ea sta langa pagina, in document). Numele materialelor,
    // ale corpurilor si ale camerelor sunt scrise de om: raman cum sunt
    const { model } = sampleProduction();
    const own = [...model.materials.map((m) => m.name), ...model.cabinets.flatMap((c) => [c.name, c.roomName])];
    const whole = (where: string) => {
      expect(screen.queryAllByText(MONEY), where).toEqual([]);
      const text = own.reduce((s, name) => s.replaceAll(name, ''), document.body.textContent!);
      expect(text, where).not.toMatch(/Quoting\.|Laterală|Corpul|Corp |Poliță|Ușă|Găuri|Piesă|Piese|Recalculează|Amprentă|Spate|SPATE|FAȚĂ|Cotă|fibr|[Cc]ant(?![a-z])|Rest de|bucăți|Placă|plăci|Picior|Balama|Ciornă|CIORNĂ|Tipăr|Codul/);
    };
    await openTab('Steps');
    whole('flow');
    const E = en.Quoting.production;
    for (const id of ['order', 'edge', 'deliver'] as const) {
      await userEvent.click(screen.getByTestId(`flow-station-${id}`));
      expect(within(screen.getByTestId(`flow-page-${id}`)).getByRole('heading', { level: 2 })).toHaveTextContent(E.flow.station[id]);
      expect(screen.getByTestId(`${id}-paper`)).toHaveTextContent(E.flow.station[id]);
      whole(id);
      if (id === 'deliver') {
        await userEvent.click(within(screen.getByTestId('deliver-view')).getByRole('radio', { name: E.deliver.collect }));
        expect(screen.getByTestId('collect-paper')).toHaveTextContent(E.collect.boards);
        whole('collect');
      }
      await userEvent.click(screen.getByTestId('station-back'));
    }
    expect(screen.getByTestId('production-fingerprint').textContent).toBe('Calculation code AB12CD34');
    expect(screen.getAllByTestId('check-row')[0].textContent).toContain('A Ø5 mm hole goes outside the board “Side panel”');
    // CITESTE si listele raman in romana: pagina o spune
    await openTab('Files');
    expect(screen.getByTestId('files-language').textContent).toBe(en.Quoting.production.files.language);
    expect(problems).toEqual([]);
  });
});

describe('fișierele se fac doar cu regulile de acum', () => {
  it('reguli salvate, apoi intoarcerea in pagina: descarcarile sunt oprite pana vine calculul nou', async () => {
    const first = show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    allOn();
    first.unmount();
    // pagina Reguli: salvarea scoate raspunsurile facute cu regulile vechi
    let release: (v: unknown) => void = () => {};
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? new Promise((r) => (release = r)) : base(path, method, body));
    afterCatalogChange(qc);
    show({ stamp: 'c2' }, 'ro', true);
    // nimic din calculul vechi pe ecran, nici codul lui
    expect(screen.queryByTestId('production-fingerprint')).toBeNull();
    await waitFor(() => expect(drafts()).toHaveLength(2), SECOND);
    await act(async () => release(sampleProduction({ fingerprint: '8C8C23EE' })));
    // fila tinuta minte se deschide direct
    await waitFor(allOn);
    expect(screen.getByTestId('production-fingerprint').textContent).toContain('8C8C23EE');
  });

  it('intoarcerea fara nicio schimbare aratata: ce era in memorie se vede, dar fisierele asteapta recalcularea', async () => {
    const first = show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    first.unmount();
    let release: (v: unknown) => void = () => {};
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? new Promise((r) => (release = r)) : base(path, method, body));
    show({}, 'ro', true);
    expect(screen.getByTestId('production-fingerprint').textContent).toContain('AB12CD34');
    allOff();
    expect(screen.getByTestId('files-stale').textContent).toBe(T.files.stale);
    await waitFor(() => expect(drafts()).toHaveLength(2), SECOND);
    await act(async () => release(sampleProduction({ fingerprint: '11112222' })));
    await waitFor(allOn);
  });

  it('regulile se schimba cu pagina deschisa si calculul nou e refuzat (429): ramane ce era, cu descarcarile oprite; fara alte cereri singure', async () => {
    const view = show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    allOn();
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? new ApiError('RATE_LIMITED', 429, 'too many') : base(path, method, body));
    view.change({ stamp: 'c2' });
    // din prima clipa, inainte sa plece cererea
    allOff();
    const band = await screen.findByTestId('production-error', {}, SECOND);
    expect(band.textContent).toContain(T.stale);
    expect(screen.getByTestId('production-fingerprint').textContent).toContain('AB12CD34');
    allOff();
    expect(screen.getByTestId('files-stale').textContent).toBe(T.stale);
    const asked = drafts().length;
    await new Promise((r) => setTimeout(r, 1200));
    expect(drafts()).toHaveLength(asked);
    expect(screen.getByTestId('production-retry')).toBeInTheDocument();
  });

  it('versiune cu regulile firmei (fara reguli inghetate): se calculeaza la fiecare intrare; cea cu regulile in ea, o singura data', async () => {
    const base = handler;
    handler = (path, method, body) => {
      const v = /versions\/(\d+)\/production$/.exec(path);
      return v ? sampleProduction({ source: 'VERSION', versionNo: Number(v[1]), rulesSource: v[1] === '1' ? 'COMPANY' : 'VERSION', fingerprint: `0000000${v[1]}` }) : base(path, method, body);
    };
    const reads = (n: number) => calls.filter((c) => c.path.endsWith(`/versions/${n}/production`)).length;
    const pick = async (value: string, code: string) => {
      await userEvent.selectOptions(screen.getByTestId('production-source'), value);
      await waitFor(() => expect(screen.getByTestId('production-fingerprint').textContent).toContain(code), SECOND);
      await waitFor(() => expect(screen.getByTestId('production-view')).not.toHaveAttribute('data-stale'), SECOND);
    };
    show();
    await screen.findByTestId('production-totals');
    await screen.findByRole('option', { name: /Versiunea 1/ });
    await openTab('Fișiere');
    await pick('1', '00000001');
    expect(reads(1)).toBe(1);
    allOn();
    await pick('draft', 'AB12CD34');
    // inapoi pe ea: ce era in memorie nu e destul pentru fisiere
    await userEvent.selectOptions(screen.getByTestId('production-source'), '1');
    allOff();
    await waitFor(() => expect(reads(1)).toBe(2), SECOND);
    await waitFor(allOn, SECOND);
    await pick('2', '00000002');
    await pick('1', '00000001');
    await pick('2', '00000002');
    expect(reads(2)).toBe(1);
  });

  it('conflict de salvare: din ciorna nu se fac fisiere, dintr-o versiune da', async () => {
    show({ conflict: true });
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    allOff();
    expect(screen.getByTestId('files-stale').textContent).toBe(T.files.conflict);
    await screen.findByRole('option', { name: /Versiunea 2/ });
    await userEvent.selectOptions(screen.getByTestId('production-source'), '2');
    await waitFor(allOn, SECOND);
  });

  it('o eroare a aplicatiei nu da vina pe cotele piesei si se raporteaza; refuzul formatului, da', async () => {
    show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    const spy = vi.spyOn(files, 'cutListFile').mockImplementationOnce(() => { throw new TypeError('x is not a function'); });
    await userEvent.click(screen.getByTestId('files-cut-download'));
    await waitFor(() => expect(toasts.list.at(-1)).toContain(T.files.failedGeneric));
    expect(reported.list).toHaveLength(1);
    spy.mockImplementationOnce(() => { throw new Error('cut-files: numar nevalid (NaN)'); });
    await userEvent.click(screen.getByTestId('files-cut-download'));
    await waitFor(() => expect(toasts.list.at(-1)).toContain(T.files.failedSize));
    expect(reported.list).toHaveLength(1);
  });

  it('fara internet: se spune ca se asteapta conexiunea, nu ca se calculeaza; fisierele stau oprite pana revine', async () => {
    const { change, unmount } = show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    allOn();
    try {
      act(() => onlineManager.setOnline(false));
      // regulile s-au schimbat: calculul nou se cere, dar nu are cum sa plece
      change({ stamp: 'c2' });
      expect((await screen.findByTestId('production-offline')).textContent).toBe('Fără conexiune: calculul pornește când revine internetul.');
      expect(screen.getByTestId('files-stale').textContent).toBe(T.offline);
      expect(screen.queryByTestId('production-recalculating')).toBeNull();
      expect(screen.getByTestId('production-recalculate')).toBeDisabled();
      allOff();
      expect(drafts()).toHaveLength(1);
      act(() => onlineManager.setOnline(true));
      await waitFor(allOn, SECOND);
      expect(screen.queryByTestId('production-offline')).toBeNull();
      expect(drafts()).toHaveLength(2);
      unmount();
      // prima deschidere, tot fara internet: acelasi mesaj in locul paginii goale
      act(() => onlineManager.setOnline(false));
      show({}, 'en');
      expect((await screen.findAllByText(en.Quoting.production.offline)).length).toBeGreaterThan(0);
      expect(screen.queryByText(en.Quoting.production.calculating)).toBeNull();
      expect(drafts()).toHaveLength(2);
    } finally {
      act(() => onlineManager.setOnline(true));
    }
  });

  it('piesele care se taie la alta cota: spus langa lista si langa placi, cu legatura spre verificari', async () => {
    const dto = withOtherSizes();
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    for (const id of ['files-cut-other-sizes', 'files-router-other-sizes']) expect(screen.getByTestId(id).textContent, id).toBe('2 piese se taie la alte cote decât în listă. Vezi „Verificări”.');
    await userEvent.click(within(screen.getByTestId('files-cut-other-sizes')).getByRole('button', { name: '„Verificări”' }));
    expect(screen.getByRole('tab', { name: 'Verificări' })).toHaveAttribute('aria-selected', 'true');
  });
  it('la firma cu regulile ei, piesele acestea nu sunt in placile pentru freza CNC, si pagina o spune', async () => {
    const dto = { ...withOtherSizes(), construction: ownProduction().construction };
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    show();
    await screen.findByTestId('production-totals');
    await openTab('Fișiere');
    expect(screen.getByTestId('files-router-other-sizes').textContent).toBe('2 piese nu sunt în desene: se taie la altă cotă decât în plan. Vezi „Verificări”.');
  });
});

describe('locul in pagina', () => {
  it('sursa, fila si corpul se tin minte; prima deschidere porneste de la corpul deschis in spatiul de lucru', async () => {
    useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START, tab: 'cabinets' } });
    const first = show({ activeId: 'cab-C2' });
    await screen.findByTestId('production-totals');
    // intai toata camera; „Corp” porneste de la el
    expect(await screen.findByRole('radio', { name: 'Toată camera' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'Corp' }));
    expect(props().cabinetId).toBe('cab-C2');
    await userEvent.click(screen.getAllByTestId('production-cabinet')[2]);
    await openTab('Debitare');
    first.unmount();
    show({ activeId: 'cab-C2' }, 'ro', true);
    expect(screen.getByRole('tab', { name: 'Debitare' })).toHaveAttribute('aria-selected', 'true');
    expect(props().cabinetId).toBe('cab-C3');
    // alt corp deschis in spatiul de lucru e alegerea cea mai noua; alt proiect o ia de la capat
    act(() => useQuotingWorkspace.getState().setActive('cab-C1'));
    expect(useQuotingWorkspace.getState().productionPlace).toEqual({ source: 'draft', tab: 'cutting', cabinetId: null });
    act(() => useQuotingWorkspace.getState().open('p2'));
    expect(useQuotingWorkspace.getState().productionPlace).toEqual(PRODUCTION_START);
  });

  it('ușile se numesc dupa locul si codul lor, in alegeri si in verificari', async () => {
    const dto = sampleProduction();
    const [c1] = dto.model.cabinets;
    dto.model.parts.push({ ...dto.model.parts[3], id: 'C1-05' });
    c1.doors = [{ ...c1.doors[0], index: 0, y0: 1002, y1: 1998 }, { ...c1.doors[0], index: 1, y0: 2, y1: 998 }];
    c1.motions = [{ key: 'door-0', type: 'ROTATE_Y', instances: [{ partId: 'C1-04', frame: 0 }] }, { key: 'door-1', type: 'ROTATE_Y', instances: [{ partId: 'C1-05', frame: 0 }] }];
    dto.model.issues = [{ code: 'HINGE_NO_PANEL', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-04', params: { door: 1 }, message: 'Ușa 1 nu are…' }];
    dto.plan.materials[0].unplaced = [];
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    show();
    const named = await screen.findByTestId('production-choices');
    expect(within(named).getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label'))).toEqual(['Balamalele, ușa de sus (C1-04)', 'Balamalele, ușa de jos (C1-05)']);
    await openTab('Verificări');
    expect(screen.getByTestId('check-row').textContent).toContain('Ușa de sus (C1-04) nu are o placă verticală');
  });

  it('produsul cumparat are starea lui; un proiect doar cu produse cumparate spune ca nu are ce taia', async () => {
    const dto = sampleProduction();
    dto.model.cabinets.push({ ...dto.model.cabinets[2], id: 'cab-C4', no: 'C4', name: 'Canapea', partIds: [], support: 'CUT_ONLY' });
    const base = handler;
    handler = (path, method, body) => (path.endsWith(`${P}/production`) ? dto : base(path, method, body));
    const first = show();
    await screen.findByTestId('production-totals');
    expect(screen.getAllByTestId('production-cabinet')[3].textContent).toContain(T.state.BOUGHT);
    first.unmount();
    dto.model.cabinets = dto.model.cabinets.slice(3);
    dto.model.parts = [];
    dto.model.issues = [];
    show();
    expect(await screen.findByTestId('production-empty')).toHaveTextContent(T.empty.boughtTitle);
  });
});
