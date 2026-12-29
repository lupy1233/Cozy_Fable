import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { initialPieceConfig, type Piece3dKind, type PieceConfig3d } from '@marketplace/shared';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import Configurator3dStepUI from './configurator3d-step';

const seen = vi.hoisted(() => ({ canvas: null as null | { onZoneClick?: (z: { col: number; zone: number }) => void; activeZone?: unknown; openZones?: ReadonlySet<string> }, ar: [] as unknown[] }));
vi.mock('./piece-canvas', () => ({
  PieceCanvas: (props: typeof seen.canvas) => {
    seen.canvas = props;
    return <div data-testid="canvas" />;
  },
  zoneKey: () => '',
}));
vi.mock('@/components/production3d/ar-button', () => ({
  ArButton: ({ what }: { what: unknown }) => {
    seen.ar.push(what);
    return null;
  },
}));

// Editorul nou: aceleasi parti deschise pe lat si pe file pe telefon, alegerea din desen, pozele,
// pasul de un centimetru, "Pune piesa la loc".
const c3 = ro.Configurator.config3d;
const onChange = vi.fn();
const last = () => onChange.mock.calls.at(-1)?.[0] as PieceConfig3d;

function Harness({ piece, initial }: { piece: Piece3dKind; initial?: PieceConfig3d }) {
  const [value, setValue] = useState<PieceConfig3d>(() => initial ?? initialPieceConfig(piece));
  return <Configurator3dStepUI piece={piece} value={value} onChange={(v) => { onChange(v); setValue(v); }} />;
}
const show = (piece: Piece3dKind = 'WARDROBE', initial?: PieceConfig3d) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <Harness piece={piece} initial={initial} />
    </NextIntlClientProvider>,
  );
const editorWidth = (width: number) => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);

describe('editorul 3D pe parti', () => {
  beforeEach(() => {
    onChange.mockClear();
    seen.canvas = null;
    seen.ar = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(['WARDROBE', 'BENCH'] as const)('%s nou: locul editorului ramane pana la configuratia de pornire, ca pagina sa nu se scurteze', (piece) => {
    const step = (value: PieceConfig3d | null) => (
      <NextIntlClientProvider locale="ro" messages={ro}>
        <Configurator3dStepUI piece={piece} value={value} onChange={onChange} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(step(null));
    expect(screen.getByTestId('editor-placeholder')).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(last()).toEqual(initialPieceConfig(piece));
    rerender(step(last()));
    expect(screen.queryByTestId('editor-placeholder')).toBeNull();
    expect(screen.getByTestId('canvas')).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('pe lat: modelul si toate partile deschise, fara file', () => {
    show();
    expect(screen.queryByRole('tablist')).toBeNull();
    for (const name of [c3.parts.size, c3.parts.inside, c3.parts.look]) expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: c3.width })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: c3.frontDrawing })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: c3.finishes.NUC })).toBeInTheDocument();
  });

  it('pe telefon: file cu sageti; un singur panou; aceeasi scena, nedemontata', () => {
    editorWidth(353);
    show();
    const scene = screen.getByTestId('canvas');
    const tab = (name: string) => screen.getByRole('tab', { name });
    expect(tab(c3.parts.size)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('slider', { name: c3.width })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: c3.finishes.NUC })).toBeNull();
    fireEvent.keyDown(tab(c3.parts.size), { key: 'ArrowLeft' });
    expect(tab(c3.parts.look)).toHaveFocus();
    expect(screen.getByRole('button', { name: c3.finishes.NUC })).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: c3.width })).toBeNull();
    fireEvent.click(tab(c3.parts.inside));
    // pe fila Interior e deja ales un compartiment
    expect(screen.getAllByRole('radio').filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tab(c3.parts.inside).id);
    expect(screen.getByTestId('canvas')).toBe(scene);
  });

  it('pe telefon motivele raman la vedere si pe alta fila decat cea unde s-a schimbat', () => {
    editorWidth(353);
    show('WARDROBE', { ...initialPieceConfig('WARDROBE'), depthM: 0.6, columns: [{ zones: [{ type: 'OPEN', fill: 'HANGING', count: 1 }] }, { zones: [{ type: 'OPEN' }] }] });
    const depth = screen.getByRole('textbox', { name: c3.depth });
    fireEvent.change(depth, { target: { value: '40' } });
    fireEvent.blur(depth);
    expect(screen.getAllByTestId('cleanup-reasons')).toHaveLength(1);
    expect(screen.getByTestId('cleanup-reasons')).toHaveTextContent(c3.hangingNeeds.replace('{depth}', '55').replace('{height}', '80'));
    fireEvent.click(screen.getByRole('tab', { name: c3.parts.look }));
    expect(screen.getByTestId('cleanup-reasons')).not.toBeEmptyDOMElement();
    // inchis de om: textul nu mai acopera modelul, dar ramane pentru cititorul de ecran
    fireEvent.click(screen.getByRole('button', { name: c3.gotIt }));
    expect(screen.queryByRole('button', { name: c3.gotIt })).toBeNull();
    expect(screen.getByTestId('cleanup-reasons')).not.toBeEmptyDOMElement();
  });

  it('atingerea modelului alege compartimentul, ii deschide usa si duce la Interior', () => {
    editorWidth(353);
    show();
    act(() => seen.canvas!.onZoneClick!({ col: 1, zone: 0 }));
    expect(screen.getByRole('tab', { name: c3.parts.inside })).toHaveAttribute('aria-selected', 'true');
    expect(seen.canvas!.activeZone).toEqual({ col: 1, zone: 0 });
    expect(seen.canvas!.openZones?.has('1:0')).toBe(true);
    // pe celelalte file modelul nu poarta marcajul alegerii
    fireEvent.click(screen.getByRole('tab', { name: c3.parts.look }));
    expect(seen.canvas!.activeZone).toBeNull();
  });

  it('desen → poze: sertare, polite, bara; pozele ascunse au motivul', () => {
    show();
    fireEvent.click(screen.getAllByRole('radio')[0]);
    const tiles = (name: string) => within(screen.getByRole('group', { name }));
    // sertarele nu incap atat de sus: poza lipseste, iar motivul sta sub randul ei
    expect(tiles(c3.zoneTypeLabel).queryByRole('button', { name: c3.zoneTypes.DRAWERS })).toBeNull();
    expect(screen.getByTestId('zone-hidden-reasons')).toHaveTextContent(c3.drawersTooHigh.replace('{cm}', '160'));
    expect(screen.getByRole('group', { name: c3.zoneTypeLabel }).nextElementSibling).toBe(screen.getByTestId('zone-hidden-reasons'));
    // o singura bara incape: nu e nimic de numarat
    expect(screen.queryByRole('group', { name: c3.countOf.HANGING })).toBeNull();
    fireEvent.click(tiles(c3.zoneTypeLabel).getByRole('button', { name: c3.zoneTypes.OPEN }));
    expect(last().columns[0].zones[0].type).toBe('OPEN');
    fireEvent.click(tiles(c3.fillLabel).getByRole('button', { name: c3.fills.SHELVES }));
    expect(last().columns[0].zones[0]).toMatchObject({ fill: 'SHELVES', count: 3 });
    expect(tiles(c3.fillLabel).getByRole('button', { name: c3.fills.SHELVES })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(tiles(c3.countOf.SHELVES).getByRole('button', { name: c3.more }));
    expect(last().columns[0].zones[0].count).toBe(4);
  });

  it('o alegere facuta in spatele unei usi inchise deschide usa', () => {
    show('WARDROBE', { ...initialPieceConfig('WARDROBE'), columns: [{ zones: [{ type: 'DOOR' }] }, { zones: [{ type: 'DOOR' }] }] });
    fireEvent.click(screen.getAllByRole('radio')[1]);
    expect(seen.canvas!.openZones?.size).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: c3.fills.SHELVES }));
    expect(seen.canvas!.openZones?.has('1:0')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: c3.closeFront }));
    expect(seen.canvas!.openZones?.size).toBe(0);
  });

  it('minus / plus: cate un centimetru, repetat cat e tinut apasat, oprit la limita', () => {
    vi.useFakeTimers();
    // ca in pagina: intre doua repetari ecranul apuca sa se redeseneze
    const wait = (ms: number) => { for (let at = 0; at < ms; at += 45) act(() => { vi.advanceTimersByTime(45); }); };
    show('WARDROBE', { ...initialPieceConfig('WARDROBE'), depthM: 0.455 });
    const more = screen.getByRole('button', { name: c3.dimMore.replace('{name}', c3.depth) });
    const less = screen.getByRole('button', { name: c3.dimLess.replace('{name}', c3.depth) });
    fireEvent.click(more);
    expect(last().depthM).toBeCloseTo(0.46);
    fireEvent.click(less);
    expect(last().depthM).toBeCloseTo(0.45);
    fireEvent.pointerDown(more, { button: 0 });
    wait(450 + 90 * 4);
    fireEvent.pointerUp(more);
    fireEvent.click(more, { detail: 1 });
    expect(last().depthM).toBeCloseTo(0.5);
    wait(2000);
    expect(last().depthM).toBeCloseTo(0.5);
    // tastatura face pasul si dupa o tinere fara clic la capat
    fireEvent.click(more);
    expect(last().depthM).toBeCloseTo(0.51);
    // la limita se opreste singur
    fireEvent.pointerDown(more, { button: 0 });
    wait(4000);
    expect(last().depthM).toBeCloseTo(0.8);
    expect(more).toBeDisabled();
    const calls = onChange.mock.calls.length;
    wait(1000);
    expect(onChange.mock.calls).toHaveLength(calls);
  });

  it('"Pastreaza marimea asta" pune si scoate lacatul compartimentului', () => {
    show('WARDROBE', { ...initialPieceConfig('WARDROBE'), columns: [{ zones: [{ type: 'OPEN' }, { type: 'OPEN' }] }, { zones: [{ type: 'OPEN' }] }] });
    fireEvent.click(screen.getAllByRole('radio')[0]);
    const keep = () => screen.getByRole('button', { name: `${c3.keepSize}: ${c3.rowHeight}` });
    expect(keep()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(keep());
    expect(last().columns[0].zones[0].heightM).toBeGreaterThan(0.5);
    expect(keep()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(keep());
    expect(last().columns[0].zones[0].heightM).toBeUndefined();
  });

  it('scoaterea compartimentului de jos il lasa ales pe cel la care se lucreaza', () => {
    show('WARDROBE', { ...initialPieceConfig('WARDROBE'), columns: [{ zones: [{ type: 'OPEN' }, { type: 'OPEN' }, { type: 'OPEN' }] }, { zones: [{ type: 'OPEN' }] }] });
    fireEvent.click(screen.getAllByRole('radio')[0]);
    const count = () => within(screen.getByRole('group', { name: c3.rowsInColumn }));
    fireEvent.click(count().getByRole('button', { name: c3.fewer }));
    expect(last().columns[0].zones).toHaveLength(2);
    expect(screen.getAllByRole('radio')[0]).toHaveAttribute('aria-checked', 'true');
    // unul adaugat devine cel ales: urmeaza sa spui ce pui in el
    fireEvent.click(count().getByRole('button', { name: c3.more }));
    expect(last().columns[0].zones).toHaveLength(3);
    expect(screen.getAllByRole('radio')[2]).toHaveAttribute('aria-checked', 'true');
  });

  it('"De la capat" se poate intoarce, pana la urmatoarea schimbare', () => {
    show('WARDROBE', { ...initialPieceConfig('WARDROBE'), widthM: 3.21 });
    fireEvent.click(screen.getByRole('button', { name: c3.finishes.NUC }));
    const mine = last();
    fireEvent.click(screen.getByRole('button', { name: c3.reset }));
    expect(last()).toEqual(initialPieceConfig('WARDROBE'));
    fireEvent.click(screen.getByRole('button', { name: c3.undoReset }));
    expect(last()).toEqual(mine);
    expect(screen.getByRole('button', { name: c3.reset })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: c3.reset }));
    fireEvent.click(screen.getByRole('button', { name: c3.finishes.GRI }));
    expect(screen.queryByRole('button', { name: c3.undoReset })).toBeNull();
  });

  it('"La fel in toate coloanele" copiaza compartimentele, nu si latimea', () => {
    show('WARDROBE', {
      ...initialPieceConfig('WARDROBE'),
      columns: [{ zones: [{ type: 'OPEN', fill: 'SHELVES', count: 4 }, { type: 'DRAWERS', count: 2 }], widthM: 0.6 }, { zones: [{ type: 'OPEN' }] }, { zones: [{ type: 'OPEN' }] }],
    });
    fireEvent.click(screen.getAllByRole('radio')[0]);
    fireEvent.click(screen.getByRole('button', { name: c3.sameColumns }));
    expect(last().columns.map((c) => c.zones.map((z) => [z.type, z.fill, z.count]))).toEqual(Array(3).fill([['OPEN', 'SHELVES', 4], ['DRAWERS', undefined, 2]]));
    expect(last().columns.map((c) => c.widthM !== undefined)).toEqual([true, false, false]);
  });

  it('piesa ajunge la "Vezi piesa in camera ta" exact ca obiectul salvat', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: c3.finishes.NUC }));
    expect(seen.ar.at(-1)).toEqual({ piece: { kind: 'WARDROBE', config: last() } });
    expect((seen.ar.at(-1) as { piece: { config: unknown } }).piece.config).toBe(last());
  });

  it('piesele fara compartimente: un singur panou, fara file, cu mostrele de culoare', () => {
    editorWidth(353);
    show('BENCH');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('group', { name: c3.furniture.visualFinish })).getByRole('button', { name: c3.finishes.NUC }));
    expect(last().finish).toBe('NUC');
    fireEvent.click(screen.getByRole('button', { name: c3.modeFields }));
    expect(screen.getByRole('combobox', { name: c3.furniture.visualFinish })).toHaveValue('NUC');
    fireEvent.click(screen.getByRole('button', { name: c3.mode3d }));
    expect(screen.getByTestId('canvas')).toBeInTheDocument();
  });

  // „Câmpuri clasice” si „Înapoi la 3D” schimba tot ecranul; cine lucreaza cu tastatura nu ramane pe nimic
  it.each([['WARDROBE', 353], ['WARDROBE', 1000], ['BENCH', 353], ['BENCH', 1000]] as const)('%s la %i px: comutarea duce focusul in ecranul nou, la deschidere nu il ia', async (piece, width) => {
    editorWidth(width);
    const { container } = show(piece);
    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: c3.modeFields }));
    expect(screen.getByRole('button', { name: c3.mode3d })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: c3.mode3d }));
    await waitFor(() => expect(container.querySelector('[data-piece3d] button')).toHaveFocus());
  });
});
