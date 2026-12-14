import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode, useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { presentationModel } from '@/lib/quoting/presentation';
import type { QuotingAccessDto, WorkspaceCabinetView, WorkspacePricing } from '@/lib/quoting/types';
import { MAX_DRAFT_CABINETS, addCabinet, duplicateCabinet, type DraftCabinet } from '@/lib/quoting/workspace-model';
import { useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import ro from '../../../../messages/ro.json';
import { SidePanel } from './side-panel';
import { Workspace } from './workspace';

// OR-4 etapa 2a — modul de prezentare si scurtaturile (aplicatia veche: „Mod prezentare”; configuratorul: Enter / Ctrl+Enter /
// Esc). Spatiul de lucru adevarat; doar datele (proiect, ciorna, pret) vin din hook-uri inlocuite.
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const h = vi.hoisted(() => ({ draft: null as unknown, pricing: null as unknown, current: true, edits: 0, path: 'server' as 'server' | 'local', priced: null as unknown, error: null as unknown, retry: null as unknown }));
vi.mock('@/hooks/use-quoting', async (orig) => {
  const real = await orig<typeof import('@/hooks/use-quoting')>();
  return {
    ...real,
    useQuotingProject: () => ({
      data: {
        id: 'p1',
        number: 'OF-0001',
        title: 'Bucătărie demo',
        status: 'DRAFT',
        // D-OR-37: un raspuns vechi cu „client” (cache, server vechi) nu ajunge pe ecran
        client: { name: 'Client Demo', email: 'client@example.test', phone: '0700000000', addressText: 'Strada Exemplu 1' },
        recipeSet: 'v1',
        draftRevision: 1,
      },
      error: null,
      refetch: vi.fn(),
    }),
    useQuotingCatalog: () => ({ data: { items: [], stalePriceDays: 180 } }),
    useProjectDraft: () => {
      const [draft, setDraft] = useState(h.draft as QuotingDraft);
      h.draft = draft;
      return {
        draft,
        // ca DraftSaver.edit: editarea se aplica pe loc, pe ciorna curenta (doua editari la rand se compun)
        edit: (fn: (d: QuotingDraft) => QuotingDraft) => {
          h.edits += 1;
          const next = fn(h.draft as QuotingDraft);
          h.draft = next;
          setDraft(next);
        },
        save: { state: 'saved', error: null, retryAt: null, unsaved: false, version: 1, retry: vi.fn() },
        heldEdits: false,
        reloadFromServer: vi.fn(),
      };
    },
    useLivePricing: () => ({
      pricing: h.pricing,
      current: h.current,
      pricedDraft: h.priced ?? h.draft,
      retry: h.retry,
      busy: false,
      error: h.error,
      retryAt: null,
      waitUntil: null,
      path: h.path,
      lastMs: null,
      engine: null,
    }),
  };
});

const access: QuotingAccessDto = {
  mode: 'FULL',
  readOnlyReason: null,
  lastExpired: null,
  permissions: { viewCosts: false, manageCatalog: false },
  engineVersion: 'x',
  today: '2026-12-12',
  catalogStamp: 'c1',
};

function startDraft(): QuotingDraft {
  let d = { camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft;
  d = addCabinet(d, 'buc_baza').draft;
  d = addCabinet(d, 'buc_suspendat').draft;
  return d;
}
// desenul unui corp (ca in quoting-ui.test.tsx): doua laterale si o usa
const LAYOUT = {
  width: 650,
  height: 720,
  base: 100,
  depth: 560,
  approximate: false,
  panels: [
    { role: 'SIDE', name: 'L', component: null, kind: 'corp', materialId: null, x: -316.5, y: 460, z: 0, w: 18, h: 720, d: 560, normal: 'x', hinge: null },
    { role: 'DOOR', name: 'U', component: 'DOOR', kind: 'front', materialId: null, x: 0, y: 460, z: 290, w: 646, h: 716, d: 18, normal: 'z', hinge: 'LEFT' },
  ],
};
const view = (c: DraftCabinet, sale: number, layout: unknown = null): WorkspaceCabinetView =>
  ({ cabinetId: c.id, quantity: 1, zone: 'base', carcass: null, front: null, layout, warnings: ['Avertizare internă'], workHours: 2, sale, contents: { pieces: [], hardware: [], consumables: [] } }) as unknown as WorkspaceCabinetView;
function pricingFor(d: QuotingDraft): WorkspacePricing {
  const [a, b] = d.corpuri as DraftCabinet[];
  return {
    source: 'server',
    engineVersion: 'x',
    totals: { products: 1500, discount: 0, afterDiscount: 1500, installation: 0, transport: 0, net: 1500, vat: 285, final: 1785 },
    cabinets: [view(a, 1000), view(b, 450)],
    toComplete: [],
    warnings: [],
    draftKey: 'k',
    projectWarnings: ['Avertizarea proiectului'],
    stalePrices: [],
    workHours: 4,
    usedSavedDraft: false,
  };
}

// StrictMode ca in Next (dev): un panou montat din nou isi ruleaza efectele de doua ori, dupa ale parintelui
function renderWorkspace() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
          <Workspace projectId="p1" userId="u1" access={access} />
        </NextIntlClientProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}

beforeEach(() => {
  h.draft = startDraft();
  h.pricing = pricingFor(h.draft as QuotingDraft);
  h.current = true;
  h.edits = 0;
  h.path = 'server';
  h.priced = null;
  h.error = null;
  h.retry = vi.fn();
  useQuotingWorkspace.setState({ projectId: null, selected: new Set(), activeId: null, presenting: false, panelTab: 'main' });
});

describe('modul de prezentare', () => {
  it('doar preturile de vanzare, pe camere; fara datele clientului (D-OR-37); fara ore, avertizari, cost; Esc revine', async () => {
    renderWorkspace();
    const enter = screen.getByTestId('presentation-enter');
    await userEvent.click(enter);
    const p = screen.getByTestId('presentation');
    expect(screen.queryByTestId('side-panel')).toBeNull();
    expect(screen.queryByTestId('totals')).toBeNull();
    expect(screen.getByTestId('presentation-exit')).toHaveFocus();
    expect(within(p).getByTestId('presentation-date').textContent).toBe('12 dec. 2026');
    expect(within(p).queryByTestId('presentation-client')).toBeNull();
    const text = p.textContent ?? '';
    for (const hidden of ['Client Demo', 'client@example.test', '0700000000', 'Strada Exemplu', 'Avertizare', 'Ore', 'h', 'Cost']) expect(text, hidden).not.toContain(hidden === 'h' ? ' h ' : hidden);
    expect(within(p).getAllByTestId('presentation-line')).toHaveLength(2);
    expect(within(p).getByTestId('presentation-other').textContent).toContain('50,00');
    expect(within(p).getByTestId('presentation-total-final').textContent).toContain('1.785,00');
    // discount, montaj si transport zero nu apar
    expect(within(p).queryByTestId('presentation-total-discount')).toBeNull();
    expect(within(p).queryByTestId('presentation-total-installation')).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByTestId('presentation')).toBeNull();
    expect(screen.getByTestId('side-panel')).toBeTruthy();
    expect(screen.getByTestId('presentation-enter')).toHaveFocus();
  });

  it('OR-P: produsul fara pret apare ca „Preț de completat” (nu 0 lei), cu nota sub totaluri; fara el nota lipseste', async () => {
    const d = addCabinet(h.draft as QuotingDraft, 'prod_lavoar').draft;
    const lavoar = d.corpuri[2] as DraftCabinet;
    const base = pricingFor(d);
    h.draft = d;
    h.pricing = { ...base, cabinets: [...base.cabinets, { ...view(lavoar, 0), toComplete: true }], toComplete: [{ cabinetId: lavoar.id, name: 'Lavoar' }] };
    renderWorkspace();
    await userEvent.click(screen.getByTestId('presentation-enter'));
    const p = screen.getByTestId('presentation');
    const lines = within(p).getAllByTestId('presentation-line');
    expect(lines).toHaveLength(3);
    expect(within(lines[2]).getByTestId('presentation-line-to-complete').textContent).toBe('Preț de completat');
    expect(lines[2].textContent).not.toContain('0,00');
    expect(within(p).getByTestId('presentation-to-complete').textContent).toBe(ro.Quoting.presentation.toCompleteNote);
    // cu montaj: montajul are pret si intra in subtotal, deci se vede langa „Preț de completat”
    const views = new Map([[lavoar.id, { ...view(lavoar, 120), toComplete: true }]]);
    const withInstall = presentationModel(d, views, undefined).rooms.flatMap((g) => g.lines).find((l) => l.id === lavoar.id)!;
    expect([withInstall.toComplete, withInstall.sale]).toEqual([true, 120]);
    const m = presentationModel(startDraft(), new Map(), undefined);
    expect(m.toComplete).toBe(false);
  });

  it('pretul altei ciorne: sumele estompate si „se recalculează”; niciun pret aratat ca actual', async () => {
    h.current = false;
    renderWorkspace();
    await userEvent.click(screen.getByTestId('presentation-enter'));
    const p = screen.getByTestId('presentation');
    expect(p.getAttribute('data-stale')).toBe('true');
    expect(screen.getByTestId('presentation-recalculating')).toBeTruthy();
    const final = within(screen.getByTestId('presentation-total-final')).getByText(/1\.785,00/);
    expect(final.getAttribute('data-stale')).toBe('true');
  });

  it('runda 1 2a (presentation-quantity-from-stale-pricing): cantitatea e a ciornei; un pret pe alta cantitate asteapta', async () => {
    const d = h.draft as QuotingDraft;
    const [a, b] = d.corpuri as DraftCabinet[];
    // cantitatea schimbata 1 → 3, pretul e inca al cantitatii vechi
    h.draft = { ...d, corpuri: [{ ...a, cantitate: 3 }, b] };
    h.current = false;
    renderWorkspace();
    await userEvent.click(screen.getByTestId('presentation-enter'));
    const [first] = within(screen.getByTestId('presentation')).getAllByTestId('presentation-line');
    expect(first.textContent).toContain('× 3');
    expect(first.textContent).not.toContain('× 1');
    expect(first.textContent).toContain('…');
    const m = presentationModel(h.draft as QuotingDraft, new Map([[a.id, view(a, 10)], [b.id, view(b, 20)]]), undefined);
    expect(m.rooms.flatMap((r) => r.lines).map((l) => [l.quantity, l.sale])).toEqual([[3, null], [1, 20]]);
  });

  it('runda 1 2a (presentation-hides-pricing-error): calculul esuat — fara „se recalculează…” fara sfarsit; mesaj neutru si Recalculează', async () => {
    h.current = false;
    h.error = new Error('detaliu tehnic');
    renderWorkspace();
    await userEvent.click(screen.getByTestId('presentation-enter'));
    const p = screen.getByTestId('presentation');
    expect(within(p).queryByTestId('presentation-recalculating')).toBeNull();
    expect(within(p).getByTestId('presentation-price-failed').textContent).toContain('Prețul nu s-a putut actualiza.');
    expect(p.textContent).not.toContain('detaliu tehnic');
    await userEvent.click(within(p).getByTestId('presentation-retry'));
    expect(h.retry).toHaveBeenCalledTimes(1);
  });

  it('runda 1 2a (presenting-flag-survives-leaving-page): iesirea din proiect in prezentare; proiectul redeschis arata spatiul de lucru', async () => {
    const first = renderWorkspace();
    await userEvent.click(screen.getByTestId('presentation-enter'));
    expect(screen.getByTestId('presentation')).toBeTruthy();
    first.unmount();
    expect(useQuotingWorkspace.getState().presenting).toBe(false);
    renderWorkspace();
    expect(screen.queryByTestId('presentation')).toBeNull();
    expect(screen.getByTestId('side-panel')).toBeTruthy();
  });

  it('modelul: corpurile fara camera la sfarsit; subtotalul lipseste cat un corp n-are pret', () => {
    const d = startDraft();
    const [a, b] = d.corpuri as DraftCabinet[];
    const orphan = { ...b, id: 'o1', cameraId: 'nu-exista' };
    const withOrphan = { ...d, corpuri: [...d.corpuri, orphan] } as QuotingDraft;
    const m = presentationModel(withOrphan, new Map([[a.id, view(a, 10)]]), undefined);
    expect(m.rooms.map((r) => r.key)).toEqual([d.camere[0].id, 'none']);
    expect(m.rooms[0].subtotal).toBeNull();
    expect(m.totals).toBeNull();
    expect(m.other).toBeNull();
  });
});

describe('scurtaturile (configuratorul vechi: Enter / Ctrl+Enter / Esc)', () => {
  it('Ctrl+Enter in latime: valoarea scrisa intra, corpul se dubleaza si copia se deschide cu latimea in focus', async () => {
    renderWorkspace();
    const width = screen.getByTestId('panel-width') as HTMLInputElement;
    await userEvent.clear(width);
    await userEvent.type(width, '750');
    fireEvent.keyDown(width, { key: 'Enter', ctrlKey: true });
    const d = h.draft as QuotingDraft;
    expect(d.corpuri).toHaveLength(3);
    const [first, copy] = d.corpuri as DraftCabinet[];
    expect(first.latime).toBe(750);
    expect(copy.latime).toBe(750);
    expect(copy.tip).toBe(first.tip);
    expect(copy.id).not.toBe(first.id);
    expect(useQuotingWorkspace.getState().activeId).toBe(copy.id);
    await act(async () => undefined);
    expect(screen.getByTestId('panel-width')).toHaveFocus();
    // focusul pe latime e o singura data: panoul remontat dupa prezentare nu-l mai fura de pe butonul prezentarii
    await userEvent.click(screen.getByTestId('presentation-enter'));
    await userEvent.keyboard('{Escape}');
    await act(async () => undefined);
    expect(screen.getByTestId('side-panel')).toBeTruthy();
    expect(screen.getByTestId('presentation-enter')).toHaveFocus();
  });

  it('R8: exportul sta intr-un grup care nu se strange; cedeaza totalurile, iar titlul ia doar ce ramane', () => {
    renderWorkspace();
    const exportGroup = screen.getByTestId('export-project').parentElement as HTMLElement;
    expect(exportGroup.className).toContain('shrink-0');
    expect(within(exportGroup).getByTestId('presentation-enter')).toBeTruthy();
    const totalsWrap = screen.getByTestId('totals').parentElement as HTMLElement;
    expect(totalsWrap.className).not.toContain('shrink-0');
    expect(totalsWrap.nextElementSibling).toBe(exportGroup);
    const h1 = screen.getByRole('heading', { level: 1 });
    for (const cls of ['flex-1', 'max-w-max', 'min-w-[5rem]']) expect(h1.className, cls).toContain(cls);
  });

  it('Ctrl+Enter pe o latime refuzata (in afara limitelor): nicio copie, campul ramane marcat cu motivul', async () => {
    renderWorkspace();
    const width = screen.getByTestId('panel-width') as HTMLInputElement;
    await userEvent.clear(width);
    await userEvent.type(width, '25000');
    fireEvent.keyDown(width, { key: 'Enter', ctrlKey: true });
    await act(async () => undefined);
    expect((h.draft as QuotingDraft).corpuri).toHaveLength(2);
    expect(h.edits).toBe(0);
    expect(screen.getByTestId('panel-width')).toBe(width);
    expect(width.getAttribute('aria-invalid')).toBe('true');
    expect(width.value).toBe('25000');
  });

  it('Esc: intai anuleaza textul din camp; al doilea Esc duce focusul pe randul corpului din lista', async () => {
    renderWorkspace();
    const width = screen.getByTestId('panel-width') as HTMLInputElement;
    const before = width.value;
    await userEvent.clear(width);
    await userEvent.type(width, '9');
    await userEvent.keyboard('{Escape}');
    expect(width.value).toBe(before);
    expect(width).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    const row = screen.getAllByTestId('row-open').find((b) => b.getAttribute('aria-current') === 'true');
    expect(row).toHaveFocus();
    expect(h.edits).toBe(0);
  });

  it('runda 1 2a (ctrl-enter-autorepeat-duplicates): Ctrl+Enter tinut apasat face o singura copie', async () => {
    renderWorkspace();
    fireEvent.keyDown(screen.getByTestId('panel-width'), { key: 'Enter', ctrlKey: true });
    await act(async () => undefined);
    expect((h.draft as QuotingDraft).corpuri).toHaveLength(3);
    // repetarile tastei tinute ajung in latimea copiei
    for (let i = 0; i < 3; i++) fireEvent.keyDown(screen.getByTestId('panel-width'), { key: 'Enter', ctrlKey: true, repeat: true });
    await act(async () => undefined);
    expect((h.draft as QuotingDraft).corpuri).toHaveLength(3);
  });

  it('runda 1 2a (ctrl-enter-from-position-advanced-tab-loses-focus): Ctrl+Enter din fila Avansat deschide copia pe fila principala, cu latimea in focus', async () => {
    renderWorkspace();
    act(() => useQuotingWorkspace.getState().setPanelTab('advanced'));
    expect(screen.queryByTestId('panel-width')).toBeNull();
    fireEvent.keyDown(screen.getByTestId('side-panel'), { key: 'Enter', ctrlKey: true });
    await act(async () => undefined);
    expect((h.draft as QuotingDraft).corpuri).toHaveLength(3);
    expect(useQuotingWorkspace.getState().panelTab).toBe('main');
    expect(screen.getByTestId('panel-width')).toHaveFocus();
  });

  it('runda 1 2a (drawing-hold-resets-on-panel-remount): pretul vechi pe calea locala — redeschis, corpul nu arata desenul vechi ca exact', () => {
    vi.useFakeTimers();
    try {
      const d = h.draft as QuotingDraft;
      const [a, b] = d.corpuri as DraftCabinet[];
      h.path = 'local';
      h.current = false;
      // pretul e al ciornei de dinainte: corpul a avea alt numar de usi
      h.priced = { ...d, corpuri: [{ ...a, usi: (Number(a.usi) || 0) + 1 }, b] };
      h.pricing = { ...pricingFor(d), cabinets: [view(a, 1000, LAYOUT), view(b, 450, LAYOUT)] };
      renderWorkspace();
      expect(useQuotingWorkspace.getState().activeId).toBe(a.id);
      act(() => void vi.advanceTimersByTime(400));
      expect(screen.getByTestId('front-drawing-empty').textContent).toBe('Se calculează desenul…');
      act(() => useQuotingWorkspace.getState().setActive(b.id));
      act(() => useQuotingWorkspace.getState().setActive(a.id));
      expect(screen.getByTestId('front-drawing-empty').textContent).toBe('Se calculează desenul…');
    } finally {
      vi.useRealTimers();
    }
  });

  it('runda 1 2a (new-cabinet-drawing-placeholder-on-ctrl-enter): copia facuta cu Ctrl+Enter se deseneaza din sursa pana la pret', () => {
    vi.useFakeTimers();
    try {
      const d = h.draft as QuotingDraft;
      const [a, b] = d.corpuri as DraftCabinet[];
      h.path = 'local';
      h.pricing = { ...pricingFor(d), cabinets: [view(a, 1000, LAYOUT), view(b, 450, LAYOUT)] };
      renderWorkspace();
      expect(screen.getByTestId('front-drawing')).toBeTruthy();
      // calculul local al copiei abia porneste
      h.current = false;
      fireEvent.keyDown(screen.getByTestId('panel-width'), { key: 'Enter', ctrlKey: true });
      act(() => undefined);
      expect((h.draft as QuotingDraft).corpuri).toHaveLength(3);
      expect(useQuotingWorkspace.getState().activeId).not.toBe(a.id);
      expect(screen.getByTestId('front-drawing')).toBeTruthy();
      // fara pret dupa asteptare: „Se calculează desenul…”
      act(() => void vi.advanceTimersByTime(400));
      expect(screen.getByTestId('front-drawing-empty')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Esc in afara panoului goleste selectia', async () => {
    renderWorkspace();
    const ids = (h.draft as QuotingDraft).corpuri.map((c) => c.id);
    act(() => useQuotingWorkspace.getState().setSelected(ids));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useQuotingWorkspace.getState().selected.size).toBe(0);
  });
});

describe('runda 1 2a — corpul nou langa corpul deschis (adds-after-template-go-to-first-room-of-type)', () => {
  it('„Adaugă” pune corpul in camera corpului deschis (de ex. camera unui sablon), nu in prima bucatarie', async () => {
    const d = h.draft as QuotingDraft;
    const second = { id: 'r-sablon', tip: 'bucatarie', nume: 'Șablon' };
    const inSecond = { ...(d.corpuri[0] as DraftCabinet), id: 'k-sablon', cameraId: second.id };
    h.draft = { ...d, camere: [...d.camere, second], corpuri: [...d.corpuri, inSecond] };
    renderWorkspace();
    act(() => useQuotingWorkspace.getState().setActive('k-sablon'));
    await userEvent.click(screen.getByTestId('add-cabinet'));
    const added = (h.draft as QuotingDraft).corpuri.at(-1) as DraftCabinet;
    expect(added.id).not.toBe('k-sablon');
    expect(added.cameraId).toBe(second.id);
  });
});

describe('Ctrl+Enter oprit', () => {
  const panel = (readOnly: boolean, canDuplicate: boolean, onAddAnother: () => void) => {
    const d = startDraft();
    return render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <SidePanel cabinet={d.corpuri[0] as DraftCabinet} draft={d} view={undefined} catalog={new Map()} catalogItems={[]} viewCosts={false} readOnly={readOnly} pricingPending={false} onPatch={vi.fn()} onDuplicate={vi.fn()} onAddAnother={onAddAnother} canDuplicate={canDuplicate} onRemove={vi.fn()} />
      </NextIntlClientProvider>,
    );
  };
  it('in doar citire si cu ciorna plina nu se dubleaza nimic; butonul de dublare e oprit la limita', () => {
    const add = vi.fn();
    const a = panel(true, true, add);
    fireEvent.keyDown(screen.getByTestId('panel-width'), { key: 'Enter', ctrlKey: true });
    a.unmount();
    panel(false, false, add);
    fireEvent.keyDown(screen.getByTestId('panel-width'), { key: 'Enter', ctrlKey: true });
    expect(add).not.toHaveBeenCalled();
    const dup = screen.getByRole('button', { name: ro.Quoting.panel.duplicate }) as HTMLButtonElement;
    expect(dup.disabled).toBe(true);
    expect(dup.title).toContain('1000');
  });
});

describe('limita ciornei la dublare', () => {
  it('la 1.000 de corpuri dublarea e refuzata (salvarea ar fi respinsa de schema)', () => {
    let d = startDraft();
    const one = d.corpuri[0] as DraftCabinet;
    d = { ...d, corpuri: Array.from({ length: MAX_DRAFT_CABINETS }, (_, i) => ({ ...one, id: `c${i}` })) } as QuotingDraft;
    expect(duplicateCabinet(d, 'c0')).toEqual({ draft: d, id: null });
    const fewer = { ...d, corpuri: d.corpuri.slice(1) } as QuotingDraft;
    expect(duplicateCabinet(fewer, 'c1').draft.corpuri).toHaveLength(MAX_DRAFT_CABINETS);
  });
});
