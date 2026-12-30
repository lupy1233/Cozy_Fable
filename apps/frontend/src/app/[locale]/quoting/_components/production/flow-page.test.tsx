import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { production, resolveConstruction } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CabinetViewerProps } from '@/components/production3d/cabinet-viewer';
import { ownProduction } from '@/lib/quoting/own-production-fixture';
import { MONEY, sampleProduction } from '@/lib/quoting/production-fixture';
import type { Issue } from '@/lib/quoting/production-model';
import { PRODUCTION_START, useQuotingWorkspace, type ProductionPlace } from '@/stores/quoting-workspace-store';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import type { StationProps } from './station-props';

// docs/23: fila „Flux”, verificarile ca hotarari, „Caută piesa după cod” si ecranul „O piesă”, in pagina intreaga. Raspunsurile
// serverului, 3D-ul si paginile celor trei statii (au testele lor) sunt inlocuite.
const viewer = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('@/components/production3d/cabinet-viewer', () => ({
  CabinetViewer: (props: CabinetViewerProps) => {
    viewer.last = props;
    return <div data-testid="cabinet-viewer" data-cabinet={props.cabinetId} data-part={props.selectedPartId ?? ''} />;
  },
}));
const stations = vi.hoisted(() => ({ last: null as unknown }));
function StandIn({ name, ...props }: StationProps & { name: string }) {
  stations.last = props;
  return (
    <button type="button" onClick={props.onBack} data-testid={`station-${name}`}>
      {name}
    </button>
  );
}
vi.mock('./station-order', () => ({ StationOrder: (props: StationProps) => <StandIn name="order" {...props} /> }));
vi.mock('./station-edge', () => ({ StationEdge: (props: StationProps) => <StandIn name="edge" {...props} /> }));
vi.mock('./station-deliver', () => ({ StationDeliver: (props: StationProps) => <StandIn name="deliver" {...props} /> }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const calls: { path: string; method: string }[] = [];
let answer: (path: string) => unknown;
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, method: init?.method ?? 'GET' });
    return answer(path);
  }),
}));
vi.mock('@/components/ui/toaster', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

import { cutProject } from '@/lib/quoting/cut-fixture';
import { ProductionView } from './production-view';

vi.setConfig({ testTimeout: 20_000 });

const SECOND = { timeout: 6000 };
const P = 'p1';
const T = ro.Quoting.production;
type Dto = production.ProductionDto;
/** usa glisanta fara loc de sine: o hotarare care se ia in Reguli, grupa ușilor glisante */
const sliding: Issue = { code: 'SLIDING_DOOR_SIZE', severity: 'ERROR', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-04', params: { h: 716 }, message: 'Ușa glisantă nu lasă loc șinelor.' };
/** proiectul-proba, cu mesajele date; toate piesele incap pe placi */
const withIssues = (issues: Issue[], over: Partial<Dto> = {}): Dto => {
  const dto = sampleProduction(over);
  dto.model.issues = issues;
  for (const m of dto.plan.materials) m.unplaced = [];
  return dto;
};
/** doua piese ale lui C1 care nu incap pe placa: planul nu le are, iar motorul nu scrie nimic despre ele */
const tooBig = (over: Partial<Dto> = {}): Dto => {
  const dto = withIssues([], over);
  const [white] = dto.plan.materials;
  white.sheets[0].pieces = white.sheets[0].pieces.filter((p) => p.partId !== 'C1-02');
  white.unplaced = [{ partId: 'C1-02', count: 1 }, { partId: 'C1-03', count: 1 }];
  return dto;
};
const frozen = (n: number, issues: Issue[] = []): Dto => withIssues(issues, { source: 'VERSION', versionNo: n, rulesSource: 'VERSION', fingerprint: `0000000${n}` });
let draftAnswer: () => Dto;
let versions: { id: string; versionNo: number; createdAt: string; totals: object }[];

interface Options { readOnly?: boolean; draftSaved?: boolean; canEditRules?: boolean; onExit?: () => void }
const START = { v: 1, camere: [], corpuri: ['cab-C1', 'cab-C2', 'cab-C3'].map((id) => ({ id, tip: 'jos_usi', L: 600, H: 720, A: 560, buc: 1, optiuni: {} })) } as unknown as QuotingDraft;
let users = 0;
function Page({ readOnly = false, draftSaved = true, canEditRules = true, onExit = () => {} }: Options) {
  const [draft, setDraft] = useState(START);
  return (
    <ProductionView projectId={P} userId={`f${users}`} projectNumber="OF-0007" projectTitle="Proiect de probă" draft={draft} readOnly={readOnly} draftSaved={draftSaved} catalog={[]} catalogStamp="c1" conflict={false} activeCabinetId={null} canEditRules={canEditRules} edit={(fn) => setDraft((d) => fn(d))} onExit={onExit} />
  );
}
async function show(options: Options = {}, place: Partial<ProductionPlace> = {}, locale: 'ro' | 'en' = 'ro') {
  useQuotingWorkspace.setState({ projectId: P, productionPlace: { ...PRODUCTION_START, ...place } });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  users += 1;
  // cererea de inghetare poarta membrul: vine din sesiunea deja citita
  qc.setQueryData(['auth', 'me'], { id: `f${users}` });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        <Page {...options} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('tablist');
}
/** ecranul de telefon: raspunde doar la intrebarile despre latime */
const wide = window.matchMedia;
const phone = () => {
  window.matchMedia = ((query: string) => ({ ...wide(query), matches: /max-width/.test(query), media: query })) as typeof window.matchMedia;
};
const primaries = () => [...document.querySelectorAll('[data-testid="production-view"] .adm-primary')].filter((el) => !el.closest('[hidden]')).map((el) => el.textContent);
const place = () => useQuotingWorkspace.getState().productionPlace;
const field = () => screen.getByTestId<HTMLInputElement>('production-find');
const search = async (text: string) => {
  await userEvent.clear(field());
  await userEvent.type(field(), text);
};
/** cititorul de coduri: tastele vin una dupa alta, fara pauza, apoi Enter */
// un cititor lasa cateva milisecunde intre taste; ora vine de la el, nu din cat de ocupat e calculatorul care ruleaza testul
const scan = (code: string, target: Element | Window = window) => {
  let stopped = false;
  let first = 0;
  [...code, 'Enter'].forEach((key, i) => {
    const e = createEvent.keyDown(target, { key });
    first ||= e.timeStamp;
    Object.defineProperty(e, 'timeStamp', { value: first + i * 5 });
    stopped = !fireEvent(target, e);
  });
  return stopped;
};

beforeEach(() => {
  calls.length = 0;
  versions = [{ id: 'v2', versionNo: 2, createdAt: '2026-12-10T10:00:00Z', totals: { products: 0, net: 0, vat: 0, final: 0 } }];
  draftAnswer = () => withIssues([]);
  answer = (path) => {
    if (path === `/quoting/projects/${P}/versions`) {
      // aceeasi adresa pentru lista si pentru inghetare
      if (calls.at(-1)?.method === 'GET') return versions;
      versions = [{ ...versions[0], id: 'v3', versionNo: 3 }, ...versions];
      return versions[0];
    }
    if (path === `/quoting/projects/${P}/production`) return draftAnswer();
    const v = /versions\/(\d+)\/production$/.exec(path);
    return v ? frozen(Number(v[1])) : {};
  };
});
afterEach(() => {
  window.matchMedia = wide;
});

describe('fila „Flux”', () => {
  it('pagina se deschide aici: sapte statii in ordinea lucrului, sase file, un singur buton principal', async () => {
    draftAnswer = () => withIssues([sliding]);
    await show();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Flux', 'Verificări', 'Debitare', 'Găurire', 'Corpuri', 'Fișiere']);
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Flux' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Fluxul de lucru' })).toBeInTheDocument();
    const rows = [...document.querySelectorAll('[data-testid^="flow-station-"]')].map((el) => el.getAttribute('data-testid')!.slice('flow-station-'.length));
    expect(rows).toEqual(['check', 'order', 'cut', 'edge', 'drill', 'assemble', 'deliver']);
    // un singur calcul la intrare
    expect(calls.filter((c) => c.path.endsWith('/production'))).toHaveLength(1);
    // ce e de hotarat, cate placi asteapta si butonul care duce acolo
    const now = screen.getByTestId('flow-station-check');
    expect(now.textContent).toContain('1 de hotărât');
    expect(now.textContent).toContain('Ușile glisante (C1)');
    expect(now.textContent).toContain('O hotărâre ține pe loc 1 din 4 plăci');
    expect(primaries()).toEqual(['Vezi ce e de hotărât']);
    expect(screen.getAllByTestId('production-test-panel')).toHaveLength(1);
    // placile sunt cele din planul de debitare, spus langa numar (oferta le poate numara altfel)
    expect(screen.getByTestId('flow-station-order').textContent).toContain('4 plăci din planul de debitare');
    await userEvent.click(screen.getByTestId('flow-main'));
    expect(place().tab).toBe('checks');
  });

  it('cat e ceva de hotarat, celelalte statii se deschid totusi: e sfat, nu lacat', async () => {
    draftAnswer = () => withIssues([sliding]);
    await show();
    for (const id of ['order', 'cut', 'edge', 'drill', 'assemble', 'deliver']) expect(screen.getByTestId(`flow-station-${id}`), id).toBeEnabled();
    expect(screen.getByTestId('flow-station-cut')).toHaveAttribute('data-state', 'WAIT');
    await userEvent.click(screen.getByTestId('flow-station-cut'));
    // debitarea porneste pe rand, de la inceput, din calculul de acum
    expect(place()).toMatchObject({ tab: 'cutting', step: { kind: 'cut', fingerprint: 'AB12CD34', n: 0 } });
  });

  it('nimic de hotarat, din ciorna: intai se ingheata; pagina trece pe versiunea noua, iar butonul principal devine lista de materiale', async () => {
    await show();
    expect(screen.getByTestId('flow-station-check').textContent).toContain('Lucrezi din ciornă. Îngheață versiunea înainte să tai.');
    expect(primaries()).toEqual([T.files.print.freeze]);
    await userEvent.click(screen.getByTestId('flow-main'));
    await waitFor(() => expect(place().source).toBe(3));
    expect(calls).toContainEqual({ path: `/quoting/projects/${P}/versions`, method: 'POST' });
    // al doilea calcul al aceluiasi membru vine dupa pauza obisnuita; pana atunci datele de pe ecran sunt cele vechi
    await waitFor(() => expect(primaries()).toEqual(['Vezi ce e de cumpărat']), SECOND);
    expect(screen.getByTestId('flow-station-order').textContent).toContain('Versiunea 3 e înghețată');
    // statiile versiunii: gata de lucru, sau cu o parte facuta manual
    expect(screen.getByTestId('flow-station-cut')).toHaveAttribute('data-state', 'READY');
    expect(screen.getByTestId('flow-station-drill')).toHaveAttribute('data-state', 'PART');
  });

  it('versiune inghetata inainte de regulile de gaurire: placile raman, gaurile urmeaza regulile de azi, si pagina o spune', async () => {
    const base = answer;
    let rulesSource: Dto['rulesSource'] = 'COMPANY';
    answer = (path) => (/versions\/2\/production$/.test(path) ? { ...frozen(2), rulesSource } : base(path));
    const line = () => screen.getByTestId('flow-station-order').textContent!;
    await show({}, { source: 2 });
    expect(line()).toContain('Versiunea 2: plăcile sunt înghețate, dar găurile se fac după regulile de azi ale firmei.');
    expect(line()).not.toContain('nu se mai schimbă');
    cleanup();
    rulesSource = 'VERSION';
    await show({}, { source: 2 });
    expect(line()).toContain('Versiunea 2 e înghețată: foile și fișierele din ea nu se mai schimbă.');
  });

  it('„Taie” numara bucatile de pe placi, ca planul; fara plan nu scrie „0 piese”', async () => {
    await show();
    const row = () => screen.getByTestId('flow-station-cut').textContent!;
    // 9 si 1 bucati pe cele patru placi ale planului; proiectul are 7 piese in lista
    expect(row()).toContain('4 plăci · 10 piese');
    cleanup();
    draftAnswer = () => {
      const dto = withIssues([]);
      dto.plan.materials = [];
      return dto;
    };
    await show();
    expect(row()).toContain(T.flow.state.NONE);
    expect(row()).not.toMatch(/\d+ (de )?piese/);
  });

  it('nu poate ingheta: spune de ce, iar principalul duce la ultima versiune inghetata', async () => {
    await show({ readOnly: true });
    expect(screen.getByTestId('flow-station-check').textContent).toContain(ro.Quoting.documents.freezeReadOnly);
    await waitFor(() => expect(primaries()).toEqual(['Folosește versiunea 2']));
    await userEvent.click(screen.getByTestId('flow-use-version'));
    expect(place().source).toBe(2);
  });

  it('materialele, cantul si livrarea se deschid chiar aici; intoarcerea duce focusul pe randul statiei', async () => {
    await show();
    for (const id of ['order', 'edge', 'deliver']) {
      await userEvent.click(screen.getByTestId(`flow-station-${id}`));
      expect(screen.getByTestId(`flow-page-${id}`)).toContainElement(screen.getByTestId(`station-${id}`));
      expect(screen.getByTestId(`flow-page-${id}`)).toHaveFocus();
      expect(screen.getByTestId('production-flow')).not.toBeVisible();
      expect(stations.last).toMatchObject({ projectId: P, source: 'draft', readOnly: false, stale: false, filesOff: null });
      await userEvent.click(screen.getByTestId(`station-${id}`));
      expect(screen.queryByTestId(`flow-page-${id}`)).toBeNull();
      expect(screen.getByTestId(`flow-station-${id}`)).toHaveFocus();
    }
    // Esc inchide pagina statiei, nu pagina intreaga; a doua apasare pe „Flux” face la fel
    await userEvent.click(screen.getByTestId('flow-station-edge'));
    await userEvent.keyboard('{Escape}');
    expect(place()).toMatchObject({ tab: 'flow' });
    expect(place().station).toBeUndefined();
    await userEvent.click(screen.getByTestId('flow-station-order'));
    await userEvent.click(screen.getByRole('tab', { name: 'Flux' }));
    expect(screen.getByTestId('production-flow')).toBeVisible();
  });

  it('gaurirea deschide prima piesa care are program, niciodata una oprita de o eroare; montajul deschide un corp', async () => {
    const stop: Issue = { code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-01', params: { d: 5, board: 'Laterală' }, message: 'O gaură iese din placă.' };
    draftAnswer = () => withIssues([stop]);
    await show();
    await userEvent.click(screen.getByTestId('flow-station-drill'));
    expect(place()).toMatchObject({ tab: 'drilling', step: { kind: 'drill', partId: 'C1-02' } });
    await userEvent.click(screen.getByRole('tab', { name: 'Flux' }));
    await userEvent.click(screen.getByTestId('flow-station-assemble'));
    expect(place()).toMatchObject({ tab: 'cabinets', step: { kind: 'assemble' } });
    expect(screen.getByTestId('cabinet-viewer')).toBeInTheDocument();
  });

  it('intors la aceeasi statie, omul e la pasul lui; dupa alt calcul se ia de la inceput', async () => {
    await show();
    await userEvent.click(screen.getByTestId('flow-station-cut'));
    const kept = { kind: 'cut' as const, fingerprint: 'AB12CD34', material: 'm-stejar', sheet: 1, n: 0 };
    useQuotingWorkspace.getState().setProductionPlace({ step: kept });
    await userEvent.click(screen.getByRole('tab', { name: 'Flux' }));
    await userEvent.click(screen.getByTestId('flow-station-drill'));
    await userEvent.click(screen.getByRole('tab', { name: 'Flux' }));
    await userEvent.click(screen.getByTestId('flow-station-cut'));
    expect(place().step).toEqual(kept);
  });

  it.each([['pe lat', /max-width|max-height/, 1], ['drept', /max-width/, 0]] as const)('telefon tinut %s: o pagina noua se deschide de sus doar cand se deruleaza toata pagina', async (_, asked, times) => {
    window.matchMedia = ((query: string) => ({ ...wide(query), matches: asked.test(query), media: query })) as typeof window.matchMedia;
    const into = vi.fn(), before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = into;
    try {
      await show();
      const panel = document.querySelector('.adm-pr-sh-panel')!;
      const moved = () => into.mock.calls.filter((c, i) => into.mock.contexts[i] === panel && c[0]?.block === 'start').length;
      // fila e deja la vedere: nu se misca nimic
      await userEvent.click(screen.getByRole('tab', { name: 'Verificări' }));
      expect(moved()).toBe(0);
      // omul a coborat in flux pana la „Montează”: corpul se deschide de sus, nu de la jumatatea listei lui de piese
      await userEvent.click(screen.getByRole('tab', { name: 'Flux' }));
      vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ top: -700 } as DOMRect);
      await userEvent.click(screen.getByTestId('flow-station-assemble'));
      expect(moved()).toBe(times);
      expect(screen.getByTestId('production-view')).toHaveAttribute('data-tab', 'cabinets');
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it('regula „întâi găurirea” schimba locul cantului cu al gauririi', async () => {
    const dto = withIssues([]);
    dto.rules = { ...dto.rules, files: { ...dto.rules.files, programSize: 'CUT' } };
    draftAnswer = () => dto;
    await show();
    const rows = [...document.querySelectorAll('[data-testid^="flow-station-"]')].map((el) => el.getAttribute('data-testid'));
    expect(rows.slice(2, 5)).toEqual(['flow-station-cut', 'flow-station-drill', 'flow-station-edge']);
  });

  it('pe telefon: aceeasi bara de file, o singura data, si acelasi singur buton principal; numele statiei raman intregi', async () => {
    phone();
    draftAnswer = () => withIssues([sliding]);
    await show();
    expect(screen.getByTestId('production-view')).toHaveAttribute('data-size', 'S');
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(primaries()).toEqual(['Vezi ce e de hotărât']);
    // sursa, codul, regulile si inghetarea stau in „Calculul”
    expect(screen.queryByTestId('production-source')).toBeNull();
    await userEvent.click(screen.getByTestId('production-calc-open'));
    const sheet = within(await screen.findByRole('dialog', { name: 'Calculul' }));
    expect(sheet.getByTestId('production-source')).toBeInTheDocument();
    expect(sheet.getByTestId('production-fingerprint').textContent).toBe('Codul calculului AB12CD34');
    expect(sheet.getByTestId('calc-freeze')).toBeEnabled();
  });
});

describe('verificarile ca hotarari', () => {
  it('fiecare mesaj apare o singura data; hotararea are butonul spre grupa buna din Reguli', async () => {
    draftAnswer = () => {
      const dto = sampleProduction();
      dto.model.issues.push(sliding);
      return dto;
    };
    await show({}, { tab: 'checks' });
    const codes = screen.getAllByTestId('check-row').map((r) => r.getAttribute('data-code'));
    expect([...codes].sort()).toEqual(['HANDLE_TEMPLATE', 'HOLES_CLOSE', 'HOLE_OUTSIDE', 'SLIDING_DOOR_SIZE', 'UNKNOWN_PIECE']);
    const row = screen.getAllByTestId('check-row').find((r) => r.getAttribute('data-code') === 'SLIDING_DOOR_SIZE')!;
    const link = within(row).getByTestId('check-fix');
    expect(link).toHaveAttribute('href', '/quoting/rules?tab=production&group=sliding');
    // calculul ramane deschis in fila asta
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAccessibleName('Scrie cota în Reguli (se deschide în filă nouă)');
    expect(primaries()).toHaveLength(1);
  });

  it('de la un mesaj la piesa lui si inapoi, chiar la locul de unde s-a plecat', async () => {
    draftAnswer = () => withIssues([sliding]);
    await show({}, { tab: 'checks' });
    const from = screen.getByTestId('check-show');
    await userEvent.click(from);
    expect(place().tab).toBe('cabinets');
    expect(viewer.last).toMatchObject({ cabinetId: 'cab-C1', selectedPartId: 'C1-04' });
    await userEvent.click(screen.getByRole('button', { name: 'Înapoi la verificări' }));
    expect(place().tab).toBe('checks');
    await waitFor(() => expect(screen.getByTestId('check-show')).toHaveFocus());
    expect(screen.queryByTestId('production-return')).toBeNull();
  });

  it('piesele care nu incap pe placa sunt de hotarat, desi nu opresc nicio placa: in flux, in antet si aici, un rand pe corp', async () => {
    draftAnswer = () => tooBig();
    const onExit = vi.fn();
    await show({ onExit });
    const now = screen.getByTestId('flow-station-check').textContent!;
    expect(now).toContain('1 de hotărât');
    expect(now).toContain('Piese (C1)');
    expect(now).toContain(T.issueTitles.PART_TOO_BIG);
    expect(screen.getByTestId('flow-station-cut')).toHaveAttribute('data-state', 'WAIT');
    expect(screen.getByTestId('production-health')).toHaveAccessibleName('2 avertizări');
    expect(primaries()).toEqual(['Vezi ce e de hotărât']);
    await userEvent.click(screen.getByTestId('flow-main'));
    // nicio placa nu asteapta: se spun doar piesele („Așteaptă 2 piese” sub „Piese (C1)” se citea ca o lipsa de piese)
    expect(within(screen.getByTestId('check-decision')).getByText('În așteptare: 2 piese')).toBeInTheDocument();
    const row = screen.getByTestId('check-row');
    expect(row).toHaveTextContent(T.issueTitles.PART_TOO_BIG);
    expect(row).toHaveTextContent(T.pageIssues.PART_TOO_BIG);
    expect(within(row).getAllByTestId('check-show').map((b) => b.textContent)).toEqual(['C1-02', 'C1-03']);
    // codurile interne nu ajung la om
    expect(document.body.textContent).not.toMatch(/cab-C1|PART_TOO_BIG|pageIssues/);
    // locul duce la piesa, care isi spune si ea motivul
    await userEvent.click(within(row).getAllByTestId('check-show')[1]);
    expect(viewer.last).toMatchObject({ cabinetId: 'cab-C1', selectedPartId: 'C1-03' });
    expect(screen.getByTestId('part-issues')).toHaveTextContent(T.pageIssues.PART_TOO_BIG);
    await userEvent.click(screen.getByTestId('production-return'));
    await userEvent.click(screen.getByTestId('check-fix'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('fasia de cornisa mai mare decat placa: fara corp, deci fara loc de aratat in titlu si fara buton spre proiect', async () => {
    draftAnswer = () => {
      const dto = withIssues([]);
      dto.model.parts.push({ ...dto.model.parts[2], id: 'CAM-01', cabinetId: '', cabinetNo: 'CAM', name: 'Fâșie cornișă', kind: 'CORNICE', length: 3000, cutLength: 3000, width: 100, cutWidth: 100, ops: [] });
      dto.plan.materials[0].unplaced = [{ partId: 'CAM-01', count: 1 }];
      return dto;
    };
    await show({}, { tab: 'checks' });
    expect(within(screen.getByTestId('check-decision')).getByRole('heading', { level: 3 }).textContent).toBe(T.checks.topic.part);
    expect(screen.getByTestId('check-show')).toHaveTextContent(/^CAM-01$/);
    expect(screen.queryByTestId('check-fix')).toBeNull();
  });

  it('cine nu poate schimba regulile afla cine poate, fara buton', async () => {
    draftAnswer = () => withIssues([sliding]);
    await show({ canEditRules: false }, { tab: 'checks' });
    expect(screen.queryByTestId('check-fix')).toBeNull();
    expect(screen.getByTestId('check-decision').textContent).toContain(T.checks.do.askRules);
  });

  it('o hotarare luata se spune o data, dupa recalculare', async () => {
    draftAnswer = () => withIssues([sliding]);
    await show();
    expect(primaries()).toEqual(['Vezi ce e de hotărât']);
    draftAnswer = () => withIssues([], { fingerprint: 'CD34AB12' });
    await userEvent.click(screen.getByTestId('production-recalculate'));
    await waitFor(() => expect(screen.getByTestId('production-flow').textContent).toContain('Rezolvat: Ușile glisante (C1)'), SECOND);
    expect(primaries()).toEqual([T.files.print.freeze]);
  });
});

describe('„Caută piesa după cod” si ecranul „O piesă”', () => {
  it('codul deschide piesa din orice fila: cu litere mari, cota finita, cota de taiere, cantul in cuvinte, gaurile', async () => {
    await show({}, { tab: 'files' });
    await search('c1 4{Enter}');
    const part = screen.getByTestId('part-screen');
    expect(within(part).getByRole('heading', { level: 2 }).textContent).toContain('C1-04');
    expect(part.textContent).toContain('716 × 596 × 18');
    expect(within(part).getByTestId('part-screen-cut').textContent).toBe('712 × 592');
    expect(part.textContent).toContain('2 mm de jur împrejur');
    expect(part.textContent).toContain('Ø35');
    expect(part.textContent).toContain('cupă balama');
    // textul ramane selectat: urmatorul cod il inlocuieste
    expect(field()).toHaveFocus();
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 'c1 4'.length]);
    await userEvent.keyboard('1-1{Enter}');
    expect(screen.getByTestId('part-screen')).toHaveAttribute('data-part', 'C1-01');
    expect(screen.getByTestId('part-screen').textContent).toContain('0,4 mm pe 720');
  });

  it('piesa cu doua programe: codul cu _2 deschide fata 2, iar desenul mare se deschide tot pe ea', async () => {
    await show();
    await search('c1-01_2{Enter}');
    const side = within(screen.getByTestId('part-screen-side'));
    expect(side.getByRole('radio', { name: 'Fața 2' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByTestId('part-screen-drawing'));
    expect(place().tab).toBe('drilling');
    expect(screen.queryByTestId('part-screen')).toBeNull();
  });

  it('gaura din muchie spune muchia pe numele ei si partea mesei, cu aceleasi cuvinte ca in „Găurire”', async () => {
    draftAnswer = () => {
      const dto = withIssues([]);
      // un fund cu excentricele pe fata de jos: pe masa sta intors, deci muchia lui dreapta e la stanga omului
      const part = dto.model.parts[0];
      const cam: production.HoleOp = { kind: 'HOLE', face: 'B', p: 60, q: 60, d: 15, depth: 12.5, purpose: 'OTHER' };
      const bolt: production.HoleOp = { kind: 'HOLE', face: 'W2', p: 60, q: 9, d: 8, depth: 34, purpose: 'OTHER' };
      Object.assign(part, { kind: 'BOTTOM', position: undefined, frames: [{ origin: [0, 0, 0], u: '+X', v: '+Z', n: '+Y' }], ops: [cam, bolt] });
      return dto;
    };
    await show();
    await search('c1-01{Enter}');
    expect(screen.getByTestId('part-screen').textContent).toContain('În muchia DREAPTA, la stânga ta');
  });

  it('un cod din alt calcul spune ca nu exista si nu lasa pe ecran piesa dinainte', async () => {
    await show();
    await search('c1-02{Enter}');
    expect(screen.getByTestId('part-screen')).toBeInTheDocument();
    await search('c9-07{Enter}');
    expect(screen.queryByTestId('part-screen')).toBeNull();
    expect(screen.getByTestId('find-none').textContent).toBe('Nu există C9-07 în calculul AB12CD34. Verifică dacă eticheta are același cod.');
    // numarul nu se potriveste „pe aproape”
    await search('c1-05{Enter}');
    expect(screen.queryByTestId('part-screen')).toBeNull();
  });

  it('cuvintele cauta in numele spuse in limba paginii; corpul deschide corpul', async () => {
    await show();
    await search('polita');
    const found = screen.getAllByTestId('find-option');
    expect(found[0]).toHaveAttribute('role', 'option');
    expect(found.map((o) => o.getAttribute('data-code'))).toEqual(['C1-03']);
    await userEvent.keyboard('{Enter}');
    expect(screen.getByTestId('part-screen')).toHaveAttribute('data-part', 'C1-03');
    await search('C2{Enter}');
    expect(screen.queryByTestId('part-screen')).toBeNull();
    expect(place()).toMatchObject({ tab: 'cabinets', cabinetId: 'cab-C2' });
  });

  it('o piesa cu eroare spune intai sa nu fie taiata; nu isi arata nici cota de taiere, nici programul', async () => {
    draftAnswer = () => sampleProduction();
    await show();
    await search('c2-02{Enter}');
    const part = screen.getByTestId('part-screen');
    const stop = within(part).getByTestId('part-screen-stop');
    expect(stop.textContent).toContain('Nu tăia încă piesa asta');
    expect(within(part).queryByTestId('part-screen-cut')).toBeNull();
    expect(within(part).queryByTestId('part-screen-drawing')).toBeNull();
    expect(part.textContent).not.toContain('Se taie la');
    // fraza erorii spune gaura, dar tabelul gaurilor lipseste
    expect(part.textContent).not.toContain('mm adânc');
    expect(within(part).queryByRole('table')).toBeNull();
  });

  it('o piesa care se taie la alta cota, la firma cu regulile ei: spune ce e de facut si nu trimite la un desen de gaurit care nu exista', async () => {
    const held = () => {
      const dto = ownProduction(), cabinet = dto.model.cabinets[1], part = dto.model.parts.find((p) => p.cabinetId === cabinet.id && p.ops.length)!;
      dto.model.issues.push({ code: 'RUNNER_OTHER_BOX', severity: 'WARN', cabinetId: cabinet.id, cabinetNo: cabinet.no, message: 'Glisiera cere altă cutie.' });
      part.kind = 'BOX_FRONT';
      return { dto, id: part.id };
    };
    draftAnswer = () => held().dto;
    await show();
    await search(`${held().id}{Enter}`);
    const part = screen.getByTestId('part-screen');
    expect(within(part).getByTestId('part-screen-stop').textContent).toContain('Nu tăia piesa ca în plan');
    expect([within(part).queryByTestId('part-screen-cut'), within(part).queryByTestId('part-screen-drawing'), within(part).queryByRole('table')]).toEqual([null, null, null]);
    expect(part.textContent).not.toContain('apoi găurirea');
  });

  it('inainte si inapoi merg prin piesele corpului; tasta Esc inchide intai lista, apoi piesa, nu pagina', async () => {
    const onExit = vi.fn();
    await show({ onExit });
    await search('c1-04{Enter}');
    expect(screen.getByTestId('part-screen').textContent).toContain('4 din 4 în C1');
    await userEvent.click(screen.getByTestId('part-screen-next'));
    expect(screen.getByTestId('part-screen')).toHaveAttribute('data-part', 'C1-01');
    await userEvent.click(screen.getByTestId('part-screen-prev'));
    expect(screen.getByTestId('part-screen')).toHaveAttribute('data-part', 'C1-04');
    await search('c1');
    expect(field()).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Escape}');
    expect(field()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('part-screen')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('part-screen')).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
  });

  it('numerele placilor sunt cele de pe etichete, cu tot cu placile la fel; butonul deschide chiar placa aceea', async () => {
    draftAnswer = () => {
      const dto = withIssues([]);
      const [white] = dto.plan.materials;
      const [first] = white.sheets;
      const on = (id: string) => ({ ...first.pieces[0], partId: id });
      // asezarea 1 de trei ori, asezarea 2 o data, asezarea 3 de doua ori: placile 1–3, 4 si 5–6
      white.sheets.push({ ...first, index: 2, repeat: 1, pieces: [on('C1-01')] }, { ...first, index: 3, repeat: 2, pieces: [on('C1-03')] });
      white.sheetCount = 6;
      return dto;
    };
    await show();
    await userEvent.click(screen.getByTestId('flow-station-cut'));
    await search('c1-01{Enter}');
    expect(screen.getByTestId('part-screen').textContent).toContain('PAL alb de probă 18, plăcile 1–3,\u00a04');
    await search('c1-03{Enter}');
    expect(screen.getByTestId('part-screen').textContent).toContain('PAL alb de probă 18, plăcile 5–6');
    await userEvent.click(screen.getByTestId('part-screen-board'));
    expect(place()).toMatchObject({ tab: 'cutting', step: { kind: 'cut', material: 'm-alb', sheet: 3 } });
  });

  it('„Arată pe placă”: debitarea deschisa pe rand trece la placa piesei', async () => {
    await show();
    await userEvent.click(screen.getByTestId('flow-station-cut'));
    await search('c1-04{Enter}');
    await userEvent.click(screen.getByTestId('part-screen-board'));
    expect(place()).toMatchObject({ tab: 'cutting', step: { kind: 'cut', material: 'm-stejar', sheet: 1, n: 0 } });
    expect(screen.queryByTestId('part-screen')).toBeNull();
  });

  it('de la o piesa in 3D si inapoi in flux; de la o piesa la alta, focusul nu se pierde', async () => {
    await show();
    await search('c1-01{Enter}');
    // perechea in oglinda: butonul apasat dispare odata cu piesa, focusul trece pe ecranul celei noi
    await userEvent.click(screen.getByTestId('part-screen-pair'));
    expect(screen.getByTestId('part-screen')).toHaveAttribute('data-part', 'C1-02');
    expect(screen.getByTestId('part-screen')).toHaveFocus();
    const next = screen.getByTestId('part-screen-next');
    await userEvent.click(next);
    expect(next).toHaveFocus();
    await userEvent.click(screen.getByTestId('part-screen-3d'));
    expect(place().tab).toBe('cabinets');
    expect(viewer.last).toMatchObject({ selectedPartId: 'C1-03' });
    await userEvent.click(screen.getByTestId('production-return'));
    expect(place().tab).toBe('flow');
  });

  it('dupa o recalculare fara piesa de pe ecran, ecranul ei se inchide: nu ramane o pagina goala', async () => {
    await show();
    await search('c1-03{Enter}');
    draftAnswer = () => {
      const dto = withIssues([], { fingerprint: 'CD34AB12' });
      dto.model.parts = dto.model.parts.filter((p) => p.id !== 'C1-03');
      dto.model.cabinets[0].partIds = dto.model.cabinets[0].partIds.filter((id) => id !== 'C1-03');
      return dto;
    };
    await userEvent.click(screen.getByTestId('production-recalculate'));
    // cat se calculeaza, ecranul spune ca piesa e din calculul dinainte
    await waitFor(() => expect(screen.getByTestId('part-screen').textContent).toContain(T.recalculating));
    await waitFor(() => expect(screen.queryByTestId('part-screen')).toBeNull(), SECOND);
    expect(screen.getByTestId('production-flow')).toBeVisible();
    expect(document.querySelector('[data-covered]')).toBeNull();
  });

  it('fara erori si avertizari, semnul de sus e cel de „bine”, nu de avertizare', async () => {
    await show();
    const pill = screen.getByTestId('production-health');
    expect(pill).toHaveTextContent(T.badge.ok);
    expect(pill.querySelector('svg')).toHaveClass('adm-oktext');
  });

  it('randul P001 scanat cu focusul in player nu porneste derularea; tasta P apasata de om, da', async () => {
    draftAnswer = () => cutProject().dto;
    await show();
    await userEvent.click(screen.getByTestId('flow-station-cut'));
    const auto = await screen.findByTestId('player-auto');
    auto.focus();
    scan('P001', auto);
    await new Promise((r) => setTimeout(r, 150));
    expect(auto).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('production-find')).toHaveValue('P001');
    auto.focus();
    fireEvent.keyDown(auto, { key: 'p' });
    await waitFor(() => expect(auto).toHaveAttribute('aria-pressed', 'true'));
    // o singura data: aceeasi apasare nu ajunge de doua ori la player
    await new Promise((r) => setTimeout(r, 150));
    expect(auto).toHaveAttribute('aria-pressed', 'true');
  });

  it('spatiul apasat de om nu incepe un cod: tasta de dupa el, apasata repede, ajunge la player', async () => {
    draftAnswer = () => cutProject().dto;
    await show();
    await userEvent.click(screen.getByTestId('flow-station-cut'));
    const auto = await screen.findByTestId('player-auto');
    auto.focus();
    const space = createEvent.keyDown(auto, { key: ' ' });
    const letter = createEvent.keyDown(auto, { key: 'p' });
    Object.defineProperty(letter, 'timeStamp', { value: space.timeStamp + 40 });
    fireEvent(auto, space);
    fireEvent(auto, letter);
    await waitFor(() => expect(auto).toHaveAttribute('aria-pressed', 'true'));
  });

  it('alta fila inchide ecranul piesei', async () => {
    await show();
    await search('c1-04{Enter}');
    await userEvent.click(screen.getByRole('tab', { name: 'Debitare' }));
    expect(screen.queryByTestId('part-screen')).toBeNull();
    expect(place().tab).toBe('cutting');
  });

  it('cititorul de coduri merge din orice loc al paginii; „/” duce in camp', async () => {
    await show({}, { tab: 'cutting' });
    // Enter-ul cititorului nu apasa si butonul pe care e focusul
    expect(scan('C1-02')).toBe(true);
    expect(await screen.findByTestId('part-screen')).toHaveAttribute('data-part', 'C1-02');
    // codul scanat e in camp, selectat: urmatorul il inlocuieste
    expect(field()).toHaveValue('C1-02');
    expect(field()).toHaveFocus();
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 5]);
    await userEvent.keyboard('C1-03{Enter}');
    expect(field()).toHaveValue('C1-03');
    expect(screen.getByTestId('part-screen')).toHaveAttribute('data-part', 'C1-03');
    await userEvent.click(screen.getByTestId('part-screen-close'));
    // cateva taste apasate rar nu sunt un cod
    scan('C1');
    expect(screen.queryByTestId('part-screen')).toBeNull();
    // un cod strain se spune, nu se inghite
    scan('C7-31');
    expect((await screen.findByTestId('find-none')).textContent).toContain('Nu există C7-31');
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: '/' });
    await waitFor(() => expect(field()).toHaveFocus());
  });

  it('in alt camp sau intr-o fereastra, tastele raman acolo', async () => {
    await show();
    scan('C1-02', screen.getByTestId('production-source'));
    expect(screen.queryByTestId('part-screen')).toBeNull();
  });

  it('pe telefon: lupa din antet deschide cautarea; campul ramane acelasi cat se schimba piesa', async () => {
    phone();
    await show();
    expect(screen.queryByTestId('production-find')).toBeNull();
    await userEvent.click(screen.getByTestId('production-find-open'));
    await waitFor(() => expect(field()).toHaveFocus());
    const same = field();
    await search('c1-02{Enter}');
    expect(screen.getByTestId('part-screen')).toHaveAttribute('data-part', 'C1-02');
    expect(field()).toBe(same);
    await userEvent.click(screen.getByRole('button', { name: 'Închide piesa' }));
    expect(screen.queryByTestId('find-sheet')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('production-find-open')).toHaveFocus());
  });
});

describe('„De știut”: gaurile care lipsesc pana raspunde firma', () => {
  it('randul are drumul spre intrebarea lui; celelalte randuri si versiunile inghetate, nu', async () => {
    const legs: Issue = { code: 'LEG_TEMPLATE', severity: 'INFO', cabinetId: 'cab-C1', cabinetNo: 'C1', message: '…' };
    const other: Issue = { code: 'NICHE_AT_TOP', severity: 'INFO', cabinetId: 'cab-C1', cabinetNo: 'C1', message: '…' };
    draftAnswer = () => withIssues([legs, other], { construction: resolveConstruction() });
    await show({}, { tab: 'checks' });
    await userEvent.click(screen.getByTestId('checks-info-toggle'));
    const links = within(screen.getByTestId('checks-INFO')).getAllByTestId('check-fix');
    expect(links.map((a) => [a.closest('[data-testid="check-row"]')!.getAttribute('data-code'), a.getAttribute('href')])).toEqual([['LEG_TEMPLATE', expect.stringContaining('/quoting/rules/how-we-work?q=legs.holes')]]);
    expect(links[0]).toHaveTextContent(T.checks.do.answer);
    cleanup();
    const base = answer;
    answer = (path) => (/versions\/2\/production$/.test(path) ? { ...frozen(2, [legs]), construction: resolveConstruction() } : base(path));
    await show({}, { source: 2, tab: 'checks' });
    await userEvent.click(screen.getByTestId('checks-info-toggle'));
    expect(within(screen.getByTestId('checks-INFO')).queryByTestId('check-fix')).toBeNull();
  });
});

describe('in engleza', () => {
  it('fluxul, verificarile si o piesa nu au cuvinte romanesti, chei lipsa sau preturi', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dto = sampleProduction();
    dto.model.issues.push(sliding);
    // si o piesa care nu incape pe placa: textul ei nu vine din motor
    dto.plan.materials[0].unplaced.push({ partId: 'C1-03', count: 1 });
    draftAnswer = () => dto;
    await show({}, {}, 'en');
    const clean = (where: string) => {
      expect(document.body.textContent, where).not.toMatch(/Quoting\.|Laterală|Corpul|Găuri|Piesă|Recalculează|Amprentă|SPATE|FAȚĂ|Cotă|fibr|cant(?![a-z])|Rest de/);
      expect(screen.queryAllByText(MONEY), where).toEqual([]);
    };
    expect(screen.getByRole('tab', { name: 'Steps' })).toHaveAttribute('aria-selected', 'true');
    clean('flow');
    await search('c1-04{Enter}');
    expect(screen.getByTestId('part-screen').textContent).toContain('2 mm all round');
    clean('part');
    await search('c2-02{Enter}');
    clean('part with an error');
    await search('door');
    clean('results');
    await userEvent.click(screen.getByRole('tab', { name: 'Checks' }));
    await userEvent.click(screen.getByTestId('checks-info-toggle'));
    // mesajele motorului fara fraza proprie vin in romana doar daca nu au cod cunoscut: aici toate au
    expect(screen.getByTestId('production-checks').textContent).not.toContain('Quoting.');
    expect(screen.queryAllByText(MONEY)).toEqual([]);
    expect(screen.getByTestId('production-checks').textContent).toContain(en.Quoting.production.pageIssues.PART_TOO_BIG);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
