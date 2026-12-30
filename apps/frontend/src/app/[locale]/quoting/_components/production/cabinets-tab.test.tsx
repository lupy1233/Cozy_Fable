import { ENGINE_VERSION, production, sampleKitchenL } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CabinetViewerProps } from '@/components/production3d/cabinet-viewer';
import type { RoomViewerProps } from '@/components/production3d/room-viewer';
import { pricingFromTotals, priceDraftLocal, type LocalEngine } from '@/lib/quoting/price-local';
import { productionIndex } from '@/lib/quoting/production-model';
import { PRODUCTION_START, useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import baseCatalog from '../../../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { CabinetsTab, type CabinetsTabProps } from './cabinets-tab';
import type { PageSize } from './flow-tab';
import { LeftCorners } from './room-view';

/* docs/23 — fila „Corpuri”: un corp sau toata camera. Scenele WebGL sunt inlocuite: aici se verifica ce li se cere si ce face pagina
   cu raspunsul lor. Bucataria in L de proba (coltul ei e pe stanga) si doua noptiere la fel, cu catalogul anonimizat (D-OR-5). */

const three = vi.hoisted(() => ({ cabinet: null as unknown, room: null as unknown, ar: [] as unknown[] }));
vi.mock('@/components/production3d/cabinet-viewer', () => ({
  CabinetViewer: (props: CabinetViewerProps) => {
    three.cabinet = props;
    return <div data-testid="cabinet-viewer" data-cabinet={props.cabinetId} />;
  },
}));
vi.mock('@/components/production3d/room-viewer', () => ({
  RoomViewer: (props: RoomViewerProps) => {
    if (!props.quiet) three.room = props;
    return <div data-testid={props.quiet ? 'room-still-scene' : 'room-viewer'} role={props.quiet ? undefined : 'img'} aria-label={props.label || undefined} />;
  },
}));
vi.mock('@/components/production3d/ar-button', () => ({ ArButton: ({ what }: { what: unknown }) => { three.ar.push(what); return null; } }));
const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (load) => ({ ...(await load<object>()), api }));

const TODAY = '2026-07-22';
const eng: LocalEngine = { catalog: baseCatalog as never, resolved: undefined, warnings: [], today: TODAY, engineVersion: ENGINE_VERSION };
const kitchen = sampleKitchenL();
const inKitchen = kitchen.corpuri.map((c) => String(c.id));
const draft = {
  camere: [{ ...kitchen.camere[0], nume: 'Bucătărie în L' }, { id: 'dormitor', nume: 'Dormitor', tip: 'dormitor' }],
  corpuri: [...kitchen.corpuri, { id: 'd1', tip: 'dor_noptiera', cameraId: 'dormitor', cantitate: 2, latime: 450, inaltime: 500, adancime: 400, usi: 1, sertare: 1, polite: 0, optiuni: {} }],
} as unknown as QuotingDraft;
const views = pricingFromTotals(priceDraftLocal(draft, eng), 'local', ENGINE_VERSION, 'k').cabinets;
const { model } = production.productionResult(draft as never, baseCatalog as never, { azi: TODAY });
const indexOf = (versionNo: number | null) =>
  productionIndex({ model, plan: { version: 1, settings: production.DEFAULT_CUT_SETTINGS, materials: [] }, rules: production.DEFAULT_PRODUCTION_RULES, fingerprint: 'A1B2C3D4', source: versionNo === null ? 'DRAFT' : 'VERSION', versionNo, rulesSource: 'DEFAULT', projectNumber: 'OF-2026-00001', projectTitle: 'Probă' });
const draftIndex = indexOf(null);
const no = (id: string) => draftIndex.cabinets.get(id)!.no;
const room = () => three.room as RoomViewerProps;
const viewer = () => three.cabinet as CabinetViewerProps;

const outside = { jump: (_id: string) => {}, turn: (_size: PageSize) => {} };
/* tableta intoarsa: aceeasi pagina, alta asezare */
function Tablet({ size: first }: { size: PageSize }) {
  const [size, setSize] = useState(first);
  outside.turn = setSize;
  return <Page size={size} />;
}
function Page({ size, version = null, over }: { size: PageSize; version?: number | null; over?: Partial<CabinetsTabProps> }) {
  const index = version === null ? draftIndex : indexOf(version);
  const [held] = useState(index);
  const [id, setId] = useState('k-a2');
  const [partId, setPartId] = useState<string | null>(null);
  const [detail, setDetail] = useState(false);
  outside.jump = (next) => { setId(next); setPartId(null); setDetail(true); };
  return (
    <CabinetsTab index={held} stale={false} visuals={{}} cabinet={held.cabinets.get(id)!} part={(partId && held.parts.get(partId)) || null} side={1} onSide={() => {}} onCabinet={(c) => { setId(c); setPartId(null); }} onPart={setPartId}
      highlight={null} onHighlight={() => {}} onOpenDrilling={() => {}} choices={null} size={size} room={{ projectId: 'p1', draft, cabinets: views }} detail={detail} onDetail={setDetail} {...over} />
  );
}
function show(node: ReactNode, locale: 'ro' | 'en' = 'ro') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ro} timeZone="Europe/Bucharest">{node}</NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const open = (size: PageSize = 'L', o: { version?: number | null; locale?: 'ro' | 'en'; over?: Partial<CabinetsTabProps> } = {}) => show(<Page size={size} version={o.version} over={o.over} />, o.locale);
const user = () => userEvent.setup({ pointerEventsCheck: 0 });
const at = (id: string, copy = 0) => {
  const list = room().room.items.filter((i) => draftIndex.partsOf(i.cabinetId).some((p) => p.frames.length > 0));
  return list.findIndex((i) => i.cabinetId === id && i.copy === copy);
};
/* cineva a cerut deja un corp (o verificare, cautarea, fluxul): fila se deschide pe el, nu pe camera */
const asked = () => useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START, tab: 'cabinets', cabinetId: 'k-a2' } });
const wholeRoom = async () => { await user().click(screen.getByRole('radio', { name: 'Toată camera' })); await screen.findByTestId('room-viewer'); };

beforeEach(() => {
  three.cabinet = three.room = null;
  three.ar = [];
  api.mockReset();
  useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START, tab: 'cabinets' } });
});
afterEach(cleanup);

describe('Corpuri: „Corp | Toată camera”', { timeout: 30_000 }, () => {
  it('se deschide pe toata camera, fara nimic ales (Escape ramane al paginii); „Corp” arata corpul de acum', async () => {
    open();
    expect(await screen.findByTestId('room-viewer')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Toată camera' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByTestId('cabinet-viewer')).toBeNull();
    expect(room().selected).toBeNull();
    expect(screen.queryByTestId('room-chosen')).toBeNull();
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
    await user().click(screen.getByRole('radio', { name: 'Corp' }));
    expect(viewer().cabinetId).toBe('k-a2');
  });

  it('camera deschisa de la sine, fara locuri de aratat, lasa corpul pe ecran, nu un mesaj', async () => {
    api.mockRejectedValueOnce(new Error('retea'));
    open('L', { version: 2 });
    expect(await screen.findByTestId('cabinet-viewer')).toHaveAttribute('data-cabinet', 'k-a2');
    expect(screen.queryByTestId('room-failed')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Corp' })).toHaveAttribute('aria-checked', 'true');
  });

  it('cine a cerut un corp il vede pe el; comutatorul arata camera intreaga, iar cele doua vederi 3D nu stau niciodata impreuna', async () => {
    asked();
    open();
    expect(screen.getByTestId('cabinet-viewer')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Corp' })).toHaveAttribute('aria-checked', 'true');
    await wholeRoom();
    expect(screen.queryByTestId('cabinet-viewer')).toBeNull();
    /* fiecare corp al camerei, la locul lui; nimic ales, nimic desfacut */
    expect(room()).toMatchObject({ selected: null, isolate: false, apart: 0, tints: null, preset: 'corner' });
    expect(room().room.items).toHaveLength(inKitchen.length);
    expect(screen.getByRole('img', { name: new RegExp(`^Bucătărie în L, în 3D, cu ${inKitchen.length} (de )?corpuri`) })).toBeInTheDocument();
    expect(screen.getAllByTestId('room-cabinet').map((x) => x.dataset.cabinet)).toEqual(inKitchen.map(no));
    expect(api).not.toHaveBeenCalled();
    /* si cealalta camera; doua bucati la fel sunt doua corpuri in imagine si un rand in lista */
    await user().click(within(screen.getByTestId('room-pick')).getByRole('radio', { name: 'Dormitor' }));
    expect(room().room.items).toHaveLength(2);
    expect(screen.getAllByTestId('room-cabinet')).toHaveLength(1);
    expect(screen.getByTestId('room-cabinet')).toHaveTextContent('× 2');
    await user().click(screen.getByRole('radio', { name: 'Corp' }));
    expect(screen.queryByTestId('room-viewer')).toBeNull();
    expect(viewer().cabinetId).toBe('k-a2');
  });

  it('o apasare alege corpul (cardul, lista, vocea), a doua il deschide; la intoarcere e tot el ales', async () => {
    open();
    await wholeRoom();
    act(() => room().onPick!(at('k-a3')));
    const card = screen.getByTestId('room-chosen');
    expect(card).toHaveAttribute('data-cabinet', no('k-a3'));
    expect(within(card).getByText(/^\d+ × \d+ × \d+ mm$/)).toBeInTheDocument();
    expect(room().selected).toBe(at('k-a3'));
    expect(screen.getAllByTestId('room-cabinet').filter((x) => x.getAttribute('aria-current') === 'true').map((x) => x.dataset.cabinet)).toEqual([no('k-a3')]);
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent(`Corpul ${no('k-a3')}`);
    /* in gol: nimic ales */
    act(() => room().onPick!(null));
    expect(screen.queryByTestId('room-chosen')).toBeNull();
    /* a doua apasare pe acelasi corp, oricat de tarziu */
    act(() => room().onPick!(at('k-a4')));
    act(() => room().onPick!(at('k-a4')));
    expect(viewer().cabinetId).toBe('k-a4');
    expect(screen.queryByTestId('room-viewer')).toBeNull();
    await wholeRoom();
    expect(room().selected).toBe(at('k-a4'));
    /* si cele doua apasari repezi din imagine, si butonul */
    act(() => room().onOpen!(at('k-a2')));
    expect(viewer().cabinetId).toBe('k-a2');
    await wholeRoom();
    await user().click(screen.getByTestId('room-open'));
    expect(screen.getByTestId('cabinet-viewer')).toHaveAttribute('data-cabinet', 'k-a2');
  });

  it('cine apasa pe un numar alege corpul acelui numar, si cand sub el se vede alt corp sau nimic', async () => {
    open();
    await wholeRoom();
    const put = (id: string, left: number) => {
      const el = document.querySelector<HTMLElement>(`.adm-pr-rm-numbers [data-cabinet="${at(id)}"]`)!;
      el.style.visibility = 'visible';
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ left, right: left + 36, top: 100, bottom: 122 } as DOMRect);
    };
    put('k-a3', 100);
    put('k-a4', 200);
    /* `hit` = ce gaseste scena sub deget */
    const tap = (x: number, hit: number | null, how: 'onPick' | 'onOpen' = 'onPick') => { fireEvent.pointerUp(screen.getByTestId('room-viewer'), { clientX: x, clientY: 110 }); act(() => room()[how]!(hit as number)); };
    const chosen = () => screen.queryByTestId('room-chosen')?.dataset.cabinet ?? null;
    tap(118, at('k-a2'));
    expect(chosen()).toBe(no('k-a3'));
    tap(218, null);
    expect(chosen()).toBe(no('k-a4'));
    /* putin pe langa numar: corpul de sub deget, iar in gol tot numarul; mai departe, in gol inseamna nimic */
    tap(140, at('k-a2'));
    expect(chosen()).toBe(no('k-a2'));
    tap(140, null);
    expect(chosen()).toBe(no('k-a3'));
    tap(170, null);
    expect(chosen()).toBeNull();
    /* si a doua apasare, si cele doua repezi deschid tot corpul numarului */
    tap(118, at('k-a2'));
    tap(118, at('k-a2'));
    expect(viewer().cabinetId).toBe('k-a3');
    await wholeRoom();
    put('k-a4', 200);
    tap(218, at('k-a2'), 'onOpen');
    expect(viewer().cabinetId).toBe('k-a4');
    vi.restoreAllMocks();
  });

  it('lista face tot ce face imaginea: alege, sagetile muta randul, inca o apasare deschide', async () => {
    open();
    await wholeRoom();
    const rows = screen.getAllByTestId('room-cabinet');
    await user().click(rows[2]);
    expect(room().selected).toBe(2);
    rows[2].focus();
    fireEvent.keyDown(rows[2], { key: 'ArrowDown' });
    expect(rows[3]).toHaveFocus();
    await user().keyboard('{Enter}');
    expect(room().selected).toBe(3);
    await user().keyboard('{Enter}');
    expect(screen.getByTestId('cabinet-viewer')).toHaveAttribute('data-cabinet', inKitchen[3]);
  });

  it('„Desfă camera”: intai corpurile, apoi placile; din taste cate 5, cu locul spus in cuvinte', async () => {
    open();
    await wholeRoom();
    const slider = screen.getByRole('slider', { name: 'Desfă camera' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Camera întreagă');
    fireEvent.change(slider, { target: { value: '30' } });
    expect(room().apart).toBe(0.3);
    expect(slider).toHaveAttribute('aria-valuetext', 'Corpurile depărtate, 60 %');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(room().apart).toBe(0.35);
    fireEvent.change(slider, { target: { value: '80' } });
    expect(slider).toHaveAttribute('aria-valuetext', 'Plăcile desfăcute, 60 %');
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(room().apart).toBe(0.75);
    /* raman desfacute cat se deschide un corp si se revine */
    act(() => room().onOpen!(1));
    await wholeRoom();
    expect(room().apart).toBe(0.75);
  });

  it('„Arată singur” merge pana la capat si se opreste, apoi pune camera la loc', async () => {
    open();
    await wholeRoom();
    const frames = new Map<number, FrameRequestCallback>();
    let clock = 0, id = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => { frames.set(++id, f); return id; });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((x) => void frames.delete(x));
    const run = (ms: number) => { for (const end = clock + ms; clock < end; ) { clock += 50; const now = [...frames.values()]; frames.clear(); act(() => now.forEach((f) => f(clock))); } };
    fireEvent.click(screen.getByRole('button', { name: 'Arată singur' }));
    run(3000);
    /* o clipa de ragaz cu corpurile departate */
    expect(room().apart).toBeCloseTo(0.5, 2);
    expect(screen.getByRole('button', { name: 'Oprește' })).toBeInTheDocument();
    run(4000);
    expect(room().apart).toBe(1);
    expect(frames.size).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Pune la loc' }));
    run(1000);
    /* glisorul atins opreste miscarea */
    fireEvent.change(screen.getByRole('slider', { name: 'Desfă camera' }), { target: { value: '20' } });
    run(1000);
    expect(room().apart).toBe(0.2);
    vi.restoreAllMocks();
  });

  it('„Izolează” si Escape: intai revin celelalte corpuri, apoi se lasa alegerea, abia apoi e al paginii', async () => {
    open();
    await wholeRoom();
    act(() => room().onPick!(at('k-a3')));
    await user().click(screen.getByRole('button', { name: 'Izolează' }));
    expect(room().isolate).toBe(true);
    const esc = () => fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Arată restul' })).toBeInTheDocument();
    expect(esc()).toBe(false);
    expect(room()).toMatchObject({ isolate: false, selected: at('k-a3') });
    expect(esc()).toBe(false);
    expect(room().selected).toBeNull();
    expect(esc()).toBe(true);
    /* alt corp ales nu ramane izolat in locul celui dinainte */
    act(() => room().onPick!(at('k-a3')));
    await user().click(screen.getByRole('button', { name: 'Izolează' }));
    act(() => room().onPick!(at('k-a4')));
    expect(room()).toMatchObject({ isolate: false, selected: at('k-a4') });
  });

  it('„Stare”: culoarea fiecarui corp, spusa si in cuvinte, cu numarul lor', async () => {
    open();
    await wholeRoom();
    expect(screen.queryByTestId('room-legend')).toBeNull();
    expect(screen.getByText('Așezarea din ofertă')).toBeInTheDocument();
    await user().click(screen.getByRole('radio', { name: 'Stare' }));
    /* legenda ii ia locul: cele doua, una peste alta, ar acoperi mobila */
    expect(screen.queryByText('Așezarea din ofertă')).toBeNull();
    const states = inKitchen.map((id) => draftIndex.stateOf(id));
    expect(room().tints).toHaveLength(states.length);
    /* aceeasi stare = aceeasi culoare, stari diferite = culori diferite */
    expect(new Set(states.map((s, i) => `${s}${room().tints![i]}`)).size).toBe(new Set(states).size);
    expect(new Set(room().tints).size).toBe(new Set(states).size);
    const legend = within(screen.getByTestId('room-legend')).getAllByRole('listitem').map((x) => x.textContent);
    expect(legend).toEqual((['READY', 'WARN', 'ERROR', 'CUT_ONLY'] as const).filter((s) => states.includes(s)).map((s) => `${ro.Quoting.production.state[s]} ${states.filter((x) => x === s).length}`));
    await user().click(screen.getByRole('radio', { name: 'Materiale' }));
    expect(room().tints).toBeNull();
  });

  it('coltul care in camera e pe stanga o spune, si in camera, si langa corpul lui', async () => {
    open();
    await wholeRoom();
    act(() => room().onPick!(at('k-a1')));
    expect(within(screen.getByTestId('room-chosen')).getByTestId('corner-left')).toHaveTextContent('Colțul din cameră este pe stânga. Numele pieselor și pașii de montaj sunt pentru colț pe dreapta.');
    await user().click(screen.getByTestId('room-open'));
    expect(screen.getByTestId('corner-left')).toBeInTheDocument();
    await user().click(screen.getAllByTestId('production-cabinet')[1]);
    expect(screen.queryByTestId('corner-left')).toBeNull();
    /* semnul e doar al paginii: modelul de productie nu il are */
    expect(JSON.stringify(model.issues)).not.toMatch(/CORNER_HAND|st[âa]nga ta/);
  });

  it('randul pentru „Verificări”: colturile de pe stanga, cu butonul spre fiecare; fara ele, nimic', () => {
    const onShow = vi.fn(), from = { projectId: 'p1', draft, cabinets: views };
    const { unmount } = show(<LeftCorners index={draftIndex} from={from} onShow={onShow} />);
    fireEvent.click(within(screen.getByTestId('checks-corner-left')).getByRole('button', { name: no('k-a1') }));
    expect(onShow).toHaveBeenCalledWith('k-a1');
    unmount();
    const without = { ...draft, corpuri: draft.corpuri.filter((c) => (c as { id: string }).id !== 'k-a1') } as QuotingDraft;
    show(<LeftCorners index={draftIndex} from={{ ...from, draft: without }} onShow={onShow} />);
    expect(screen.queryByTestId('checks-corner-left')).toBeNull();
  });

  it('EN: aceleasi comenzi, in engleza', async () => {
    open('L', { locale: 'en' });
    await user().click(screen.getByRole('radio', { name: 'Whole room' }));
    await screen.findByTestId('room-viewer');
    act(() => room().onPick!(0));
    for (const name of ['Corner', 'Front', 'Top', 'Cabinet numbers', 'Save the image', 'Full screen', 'Isolate', 'Open the cabinet', 'Play']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    for (const name of ['Materials', 'State']) expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Take the room apart' })).toHaveAttribute('aria-valuetext', 'The whole room');
  });
});

describe('Corpuri: versiunea inghetata', { timeout: 30_000 }, () => {
  it('versiunea se cere o singura data, abia cand se deschide camera; locurile vin din ea', async () => {
    /* cine nu vede costurile primeste rezultatul fara desenul corpurilor */
    api.mockResolvedValue({ versionNo: 2, data: draft, result: { totals: {} } });
    asked();
    open('L', { version: 2 });
    expect(api).not.toHaveBeenCalled();
    await wholeRoom();
    expect(api.mock.calls).toEqual([['/quoting/projects/p1/versions/2']]);
    expect(room().room.items.map((i) => i.cabinetId)).toEqual(inKitchen);
    await user().click(screen.getByRole('radio', { name: 'Corp' }));
    await wholeRoom();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('daca nu vine, pagina o spune si mai incearca; corpurile raman la un buton distanta', async () => {
    api.mockRejectedValueOnce(new Error('retea'));
    open('L', { version: 2 });
    await user().click(screen.getByRole('radio', { name: 'Toată camera' }));
    expect(await screen.findByTestId('room-failed')).toHaveTextContent('Așezarea corpurilor nu s-a putut încărca.');
    api.mockResolvedValue({ versionNo: 2, data: draft, result: {} });
    await user().click(screen.getByRole('button', { name: 'Încearcă din nou' }));
    expect(await screen.findByTestId('room-viewer')).toBeInTheDocument();
  });
});

describe('Corpuri pe telefon si pe tableta', { timeout: 30_000 }, () => {
  it('telefon: lista cu imaginea camerei, camera, corpul; fiecare „Înapoi” duce de unde s-a plecat, cu focusul la locul lui', async () => {
    open('S');
    expect(screen.queryByTestId('cabinet-viewer')).toBeNull();
    expect(screen.getByTestId('room-still-scene')).toBeInTheDocument();
    await user().click(screen.getByRole('button', { name: /^Vezi toată camera/ }));
    expect(screen.queryByTestId('room-still-scene')).toBeNull();
    expect(screen.getByTestId('room-viewer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Înapoi la corpuri' })).toHaveFocus();
    expect(screen.getByTestId('room-pick')).toHaveValue(String(kitchen.camere[0].id));
    act(() => room().onPick!(at('k-a3')));
    await user().click(screen.getByRole('button', { name: `Deschide corpul ${no('k-a3')}` }));
    expect(screen.getByTestId('production-cabinet-detail')).toBeInTheDocument();
    expect(screen.getByTestId('cabinet-viewer')).toHaveAttribute('data-cabinet', 'k-a3');
    const back = screen.getByRole('button', { name: 'Înapoi la cameră' });
    expect(back).toHaveFocus();
    await user().click(back);
    expect(room().selected).toBe(at('k-a3'));
    await user().click(screen.getByRole('button', { name: 'Înapoi la corpuri' }));
    expect(screen.getByRole('button', { name: /^Vezi toată camera/ })).toHaveFocus();
    /* din lista, inapoi la randul corpului */
    await user().click(screen.getAllByTestId('production-cabinet')[4]);
    await user().click(screen.getByRole('button', { name: 'Înapoi la corpuri' }));
    expect(screen.getAllByTestId('production-cabinet')[4]).toHaveFocus();
  });

  it('telefon: piesa aleasa se deschide sub randul ei; cota de taiere se scrie doar cand e alta', async () => {
    open('S');
    await user().click(screen.getAllByTestId('production-cabinet')[1]);
    const rows = within(screen.getByTestId('production-parts')).getAllByTestId('part-open');
    const parts = draftIndex.partsOf('k-a2');
    expect(rows).toHaveLength(parts.length);
    parts.forEach((p, i) => expect(/de tăiat/.test(rows[i].textContent!), p.id).toBe(p.length !== p.cutLength || p.width !== p.cutWidth));
    await user().click(rows[0]);
    expect(rows[0]).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('part-detail')).toHaveAttribute('data-part', parts[0].id);
  });

  it('la piesa oprita, lista si tabelul nu scriu nicio cota de taiere: ar fi citita ca o comanda', async () => {
    const [stopped, good] = model.parts.filter((p) => p.cabinetId === 'k-a2'), parts = model.parts.map((p) => (p === stopped || p === good ? { ...p, cutLength: p.length - 2 } : p));
    const issue: production.ProductionIssue = { code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: stopped.cabinetId, cabinetNo: no('k-a2'), partId: stopped.id, params: { d: 5, board: 'Laterală' }, message: 'O gaură iese din placă.' };
    const marked = productionIndex({ ...draftIndex.dto, model: { ...model, parts, issues: [...model.issues, issue] } });
    expect([marked.cutMark(stopped.id), marked.cutMark(good.id)]).toEqual(['ERROR', null]);
    for (const size of ['S', 'L'] as const) {
      if (size === 'L') asked();
      open(size, { over: { index: marked, cabinet: marked.cabinets.get('k-a2')! } });
      if (size === 'S') await user().click(screen.getAllByTestId('production-cabinet')[1]);
      const text = (id: string) => screen.getAllByTestId(size === 'S' ? 'part-open' : 'part-row').find((r) => r.dataset.part === id)!.textContent;
      expect([size, text(stopped.id)]).toEqual([size, expect.not.stringContaining('de tăiat')]);
      expect([size, text(good.id)]).toEqual([size, expect.stringContaining('de tăiat')]);
      cleanup();
    }
  });

  it('tableta: corpul se schimba din titlu, cu cautare, sau cu sagetile; piesa aleasa ia locul listei', async () => {
    asked();
    open('M');
    expect(screen.queryByTestId('production-cabinets')).toBeNull();
    const title = screen.getByTestId('production-cabinet-pick');
    await user().click(title);
    expect(screen.getByTestId('production-search')).toHaveFocus();
    await user().type(screen.getByTestId('production-search'), no('k-a4'));
    /* primul Escape goleste campul, al doilea inchide lista */
    fireEvent.keyDown(screen.getByTestId('production-search'), { key: 'Escape' });
    expect(screen.getByTestId('production-search')).toHaveValue('');
    fireEvent.keyDown(screen.getByTestId('production-search'), { key: 'Escape' });
    expect(screen.queryByTestId('production-cabinets')).toBeNull();
    expect(title).toHaveFocus();
    await user().click(title);
    await user().click(screen.getAllByTestId('production-cabinet')[0]);
    expect(viewer().cabinetId).toBe('k-a1');
    expect(screen.getByRole('button', { name: 'Corpul dinainte' })).toBeDisabled();
    await user().click(screen.getByRole('button', { name: 'Corpul următor' }));
    expect(viewer().cabinetId).toBe('k-a2');
    await user().click(within(screen.getByTestId('production-parts')).getAllByTestId('part-open')[0]);
    expect(screen.queryByTestId('production-parts')).toBeNull();
    await user().click(screen.getByRole('button', { name: 'Înapoi la piese' }));
    expect(screen.getByTestId('production-parts')).toBeInTheDocument();
  });
});

describe('Corpuri: ce vine din alta fila', { timeout: 30_000 }, () => {
  const assemble = () => act(() => useQuotingWorkspace.setState((s) => ({ productionPlace: { ...s.productionPlace, step: { kind: 'assemble', fingerprint: 'A1B2C3D4', n: 0 } } })));

  it('un corp cerut din alta fila se vede in „Corp”, chiar daca era deschisa camera', async () => {
    open();
    await wholeRoom();
    act(() => outside.jump('k-a4'));
    expect(screen.getByTestId('cabinet-viewer')).toHaveAttribute('data-cabinet', 'k-a4');
    await wholeRoom();
    expect(room().selected).toBe(at('k-a4'));
  });

  it('statia „Montează”: montajul porneste si ramane pornit la urmatorul corp; la inchidere inapoi la flux', async () => {
    asked();
    open();
    expect(viewer().startStep).toBeNull();
    assemble();
    expect(viewer().startStep).toBe(0);
    await user().click(screen.getAllByTestId('production-cabinet')[3]);
    expect(viewer()).toMatchObject({ cabinetId: inKitchen[3], startStep: 0 });
    // montajul inchis la pasul 3 se uita: data viitoare incepe de la primul pas
    viewer().stepMemory!.current = { cabinetId: inKitchen[3], n: 2 };
    act(() => viewer().onStepsClose!());
    expect(viewer().stepMemory!.current).toBeNull();
    expect(useQuotingWorkspace.getState().productionPlace).toMatchObject({ tab: 'flow' });
    expect(useQuotingWorkspace.getState().productionPlace.step).toBeUndefined();
    expect(viewer()).toMatchObject({ startStep: null, onStepsClose: undefined });
  });

  it('telefon: montajul pornit din flux si paginile corpului si camerei se vad de sus, oricat era derulata pagina dinainte', async () => {
    open('S');
    const page = () => document.querySelector<HTMLElement>('.adm-pr-cb-page')!;
    page().scrollTop = 300;
    await user().click(screen.getAllByTestId('production-cabinet')[4]);
    expect(page().scrollTop).toBe(0);
    page().scrollTop = 500;
    assemble();
    expect(viewer().startStep).toBe(0);
    expect(page().scrollTop).toBe(0);
  });

  it('tableta intoarsa in picioare ramane la corpul deschis si la pasul montajului lui, si inapoi; „Înapoi” si camera uita pasul', async () => {
    asked();
    show(<Tablet size="M" />);
    const step = { cabinetId: 'k-a2', n: 4 };
    viewer().stepMemory!.current = step;
    act(() => outside.turn('S'));
    expect(within(screen.getByTestId('production-cabinet-detail')).getByTestId('cabinet-viewer')).toHaveAttribute('data-cabinet', 'k-a2');
    expect(viewer().stepMemory!.current).toEqual(step);
    act(() => outside.turn('M'));
    expect(screen.getByTestId('cabinet-viewer')).toBeInTheDocument();
    expect(viewer().stepMemory!.current).toEqual(step);
    act(() => outside.turn('S'));
    await user().click(screen.getByTestId('production-list-back'));
    expect(screen.queryByTestId('cabinet-viewer')).toBeNull();
    expect(viewer().stepMemory!.current).toBeNull();
    cleanup();

    show(<Tablet size="M" />);
    viewer().stepMemory!.current = step;
    await wholeRoom();
    expect(viewer().stepMemory!.current).toBeNull();
    /* cine privea camera ramane in camera, iar o fila ascunsa nu deschide nimic */
    act(() => outside.turn('S'));
    expect(document.querySelector('.adm-pr-cb-page')).toHaveAttribute('data-view', 'room');
    cleanup();
    act(() => useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START, tab: 'checks', cabinetId: 'k-a2' } }));
    show(<Tablet size="M" />);
    act(() => outside.turn('S'));
    expect(document.querySelector('.adm-pr-cb-page')).toHaveAttribute('data-view', 'list');
  });

  it('alt calcul sau un corp cerut din alta fila nu pornesc montajul', async () => {
    asked();
    open();
    act(() => useQuotingWorkspace.setState((s) => ({ productionPlace: { ...s.productionPlace, step: { kind: 'assemble', fingerprint: 'ALTUL', n: 0 } } })));
    expect(viewer().startStep).toBeNull();
    assemble();
    expect(viewer().startStep).toBe(0);
    act(() => outside.jump('k-a4'));
    expect(viewer()).toMatchObject({ cabinetId: 'k-a4', startStep: null });
    await waitFor(() => expect(useQuotingWorkspace.getState().productionPlace.step).toBeUndefined());
  });
});
