import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ENGINE_VERSION, sampleKitchenL } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import baseCatalog from '../../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import { EditHistory } from '@/lib/quoting/edit-history';
import { pricingFromTotals, priceDraftLocal, type LocalEngine } from '@/lib/quoting/price-local';

// OR-7b: planificatorul 3D din spatiul de lucru. Canvasul (three.js) e inlocuit: testul ii vede proprietatile (ce se poate
// trage, ce e ales) si cheama `onSelect` / `onCommit` / `resolve` ca tragerea reala.
type CanvasProps = {
  editable: boolean; selectedKey: string | null; picks: { key: string; movable: boolean; placement: { x: number; z: number; rot: number }; box: { minX: number; maxX: number; minZ: number; maxZ: number } }[];
  onContext: (alive: boolean) => void; onSelect: (k: string, dragged?: boolean) => void; onCommit: (k: string, p: unknown) => boolean; resolve: (k: string, p: { x: number; z: number }) => { x: number; z: number; y: number; rot: number } | null;
};
const canvas = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('next/dynamic', () => ({
  default: () => (props: CanvasProps) => {
    canvas.last = props;
    return <div data-testid="canvas-mock" data-editable={String(props.editable)} />;
  },
}));
vi.mock('@/components/ui/toaster', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { PlannerView } from './planner-view';

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never;
});

const eng: LocalEngine = { catalog: baseCatalog as never, resolved: undefined, warnings: [], today: '2026-07-22', engineVersion: ENGINE_VERSION };
const start = sampleKitchenL() as unknown as QuotingDraft;
const cabinetsOf = (d: QuotingDraft) => pricingFromTotals(priceDraftLocal(d, eng), 'local', ENGINE_VERSION, 'k').cabinets;
const props = () => canvas.last as CanvasProps;
type AnyRec = Record<string, unknown>;

/** spatiul de lucru in miniatura: ciorna, istoria, editarea urmarita (ca in workspace.tsx) */
function Harness({ readOnly = false, onActive }: { readOnly?: boolean; onActive?: (id: string, quiet?: boolean) => void }) {
  const [draft, setDraft] = useState(start);
  const [history] = useState(() => new EditHistory<QuotingDraft>());
  const [cabinets] = useState(() => cabinetsOf(start));
  const [active, setActive] = useState<string | null>(null);
  const edit = (fn: (d: QuotingDraft) => QuotingDraft, group?: string | null) => {
    if (readOnly) return;
    setDraft((d) => {
      const next = fn(d);
      if (next !== d) history.record(d, group);
      (window as unknown as { __draft: QuotingDraft }).__draft = next;
      return next;
    });
  };
  return (
    <NextIntlClientProvider locale="ro" messages={ro}>
      <PlannerView draft={draft} cabinets={cabinets} catalog={[]} readOnly={readOnly} edit={edit} history={history}
        onUndo={() => setDraft((d) => track(history.undo(d) ?? d))} onRedo={() => setDraft((d) => track(history.redo(d) ?? d))}
        activeId={active} onOpenCabinet={(id, quiet) => { setActive(id); onActive?.(id, quiet); }} onExit={() => {}} />
    </NextIntlClientProvider>
  );
}
const track = (d: QuotingDraft) => { (window as unknown as { __draft: QuotingDraft }).__draft = d; return d; };
const current = () => (window as unknown as { __draft: QuotingDraft }).__draft;
const corp = (d: QuotingDraft, id: string) => d.corpuri.find((c) => c.id === id) as unknown as AnyRec & { optiuni: AnyRec; amplasare?: { x: number; z: number }[] };

describe('PlannerView', () => {
  it('browserul ia placa grafica: planificatorul o spune; pleaca singur cand o da inapoi, iar butonul face imaginea de la capat', () => {
    render(<Harness />);
    const lost = () => screen.queryByTestId('scene3d-lost');
    expect(lost()).toBeNull();
    act(() => props().onContext(false));
    expect(lost()).toHaveTextContent(ro.Scene3d.lost);
    act(() => props().onContext(true));
    expect(lost()).toBeNull();
    act(() => props().onContext(false));
    const before = screen.getByTestId('canvas-mock');
    fireEvent.click(screen.getByRole('button', { name: ro.Scene3d.retry }));
    expect(lost()).toBeNull();
    expect(screen.getByTestId('canvas-mock')).not.toBe(before);
    /* cat imaginea lipseste nu se poate salva o captura goala; alta calitate face o imagine noua, deci mesajul pleaca */
    act(() => props().onContext(false));
    expect(screen.getByTestId('planner-capture')).toBeDisabled();
    const lit = ['fast', 'quality'].map((q) => screen.getByTestId(`planner-quality-${q}`)), on = lit.findIndex((b) => b.getAttribute('aria-pressed') === 'true');
    fireEvent.click(lit[on]);
    expect(lost()).not.toBeNull();
    fireEvent.click(lit[1 - on]);
    expect(lost()).toBeNull();
    expect(screen.getByTestId('planner-capture')).toBeEnabled();
  });

  it('un browser doar cu WebGL vechi primeste mesajul, nu o suprafata goala; contextul de proba se inchide', () => {
    const real = HTMLCanvasElement.prototype.getContext, loseContext = vi.fn();
    const only = (kind: string) => { HTMLCanvasElement.prototype.getContext = vi.fn((k: string) => (k === kind ? { getExtension: () => ({ loseContext }) } : null)) as never; };
    try {
      only('webgl');
      const { unmount } = render(<Harness />);
      expect(screen.getByTestId('planner-no-webgl')).toBeInTheDocument();
      unmount();
      only('webgl2');
      render(<Harness />);
      expect(screen.getByTestId('canvas-mock')).toBeInTheDocument();
      expect(loseContext).toHaveBeenCalledTimes(1);
    } finally { HTMLCanvasElement.prototype.getContext = real; }
  });

  it('clic pe corp (onSelect) deschide corpul in panou', () => {
    const onActive = vi.fn();
    render(<Harness onActive={onActive} />);
    act(() => props().onSelect('k-b2:0'));
    expect(onActive).toHaveBeenCalledWith('k-b2', false);
    expect(props().selectedKey).toBe('k-b2:0');
  });

  it('revizia OR-7b: inceputul tragerii alege corpul fara sa ceara panoul (quiet), clicul il cere', () => {
    const onActive = vi.fn();
    render(<Harness onActive={onActive} />);
    act(() => props().onSelect('k-b3:0', true));
    expect(onActive).toHaveBeenLastCalledWith('k-b3', true);
    expect(props().selectedKey).toBe('k-b3:0');
    act(() => props().onSelect('k-b2:0'));
    expect(onActive).toHaveBeenLastCalledWith('k-b2', false);
  });

  it('tragerea: un singur pas schimba locul, capetele si perechile; Anuleaza il ia inapoi intreg', () => {
    render(<Harness />);
    const b3 = props().picks.find((p) => p.key === 'k-b3:0')!;
    expect(b3.movable).toBe(true);
    const at = props().resolve('k-b3:0', { x: (b3.box.minX + b3.box.maxX) / 2, z: (b3.box.minZ + b3.box.maxZ) / 2 + 400 })!;
    let ok = false;
    act(() => { ok = props().onCommit('k-b3:0', at); });
    expect(ok).toBe(true);
    const d = current();
    expect(corp(d, 'k-b3').amplasare?.[0].z).toBeCloseTo(at.z, 3);
    expect(corp(d, 'k-b2').optiuni.lateralaVazutaSt).toBe(true);
    expect((d.camere[0] as AnyRec & { optiuni: AnyRec }).optiuni.perechiVecine).toEqual(expect.any(Number));
    // anularea: ciorna de la inceput, intr-un singur pas
    fireEvent.click(screen.getByTestId('planner-undo'));
    expect(corp(current(), 'k-b3').amplasare).toBeUndefined();
    expect(screen.getByTestId('planner-undo')).toBeDisabled();
    fireEvent.click(screen.getByTestId('planner-redo'));
    expect(corp(current(), 'k-b3').amplasare?.[0].z).toBeCloseTo(at.z, 3);
  });

  it('sagetile muta corpul ales cu 10 mm (Shift 100 mm); apasarile repetate sunt un singur pas de anulare', () => {
    render(<Harness />);
    act(() => props().onSelect('k-b3:0'));
    const stage = screen.getByTestId('planner-stage');
    // b3 sta pe peretele din stanga (rot 90): dreapta lui = spre colt (z mai mic); stanga = spre capatul liber
    const z0 = (() => { const p = props().picks.find((x) => x.key === 'k-b3:0')!; return p.placement.z; })();
    fireEvent.keyDown(stage, { key: 'ArrowLeft' });
    expect(corp(current(), 'k-b3').amplasare?.[0].z).toBeCloseTo(z0 + 10, 3);
    fireEvent.keyDown(stage, { key: 'ArrowLeft', shiftKey: true });
    expect(corp(current(), 'k-b3').amplasare?.[0].z).toBeCloseTo(z0 + 110, 3);
    // spre colt e lipit de b2: nu se misca (fara suprapunere), nicio editare noua
    fireEvent.click(screen.getByTestId('planner-undo'));
    expect(screen.getByTestId('planner-undo')).toBeDisabled();
  });

  it('adaugarea pune corpul nou pe perete, fara suprapuneri, si il deschide in panou', () => {
    const onActive = vi.fn();
    render(<Harness onActive={onActive} />);
    fireEvent.change(screen.getByTestId('planner-add-type'), { target: { value: 'buc_baza' } });
    fireEvent.click(screen.getByTestId('planner-add'));
    const d = current();
    const added = d.corpuri[d.corpuri.length - 1] as unknown as AnyRec & { amplasare?: unknown[]; optiuni: AnyRec };
    expect(added.tip).toBe('buc_baza');
    expect(added.amplasare).toHaveLength(1);
    expect(added.optiuni).toHaveProperty('lateralaVazutaSt');
    expect(onActive).toHaveBeenCalledWith(added.id, undefined);
  });

  it('doar citire: se vede si se alege corpul, dar nu se trage, nu se adauga si nu exista anulare', () => {
    const onActive = vi.fn();
    render(<Harness readOnly onActive={onActive} />);
    expect(screen.getByTestId('canvas-mock')).toHaveAttribute('data-editable', 'false');
    expect(props().picks.every((p) => !p.movable)).toBe(true);
    expect(props().resolve('k-b3:0', { x: 0, z: 0 })).toBeNull();
    expect(props().onCommit('k-b3:0', { x: 0, y: 0, z: 3000, rot: 90 })).toBe(false);
    expect(screen.queryByTestId('planner-add')).toBeNull();
    expect(screen.queryByTestId('planner-undo')).toBeNull();
    expect(screen.getByTestId('planner-readonly')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('planner-stage'), { key: 'ArrowLeft' });
    act(() => props().onSelect('k-b2:0'));
    expect(onActive).toHaveBeenCalledWith('k-b2', false);
  });

  it('rezumatul camerei: panouri de capat, umpleri, perechi', () => {
    render(<Harness />);
    expect(screen.getByTestId('planner-summary').textContent).toMatch(/Panouri de capăt: \d+.*Umpleri: \d+.*Perechi alăturate: \d+/);
  });
});
