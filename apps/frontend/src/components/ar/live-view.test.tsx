import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Visit, VisitState } from '@/lib/ar/live/visit';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { LiveView, type LiveTexts } from './live-view';

/* Ce citeste si ce poate apasa omul in fiecare clipa a vizitei. Vizita insasi (visit.ts) e inlocuita cu una care tine minte. */
const START: VisitState = { phase: 'finding', ready: true, lost: false, slow: false, tip: null };
function show(first: Partial<VisitState> = {}, text: LiveTexts = ro.Production3d.ar.live) {
  const watchers = new Set<() => void>(), live = {
    state: { ...START, ...first }, read: () => live.state, watch: (f: () => void) => { watchers.add(f); return () => watchers.delete(f); },
    put: vi.fn(), carry: vi.fn(), turn: vi.fn(), close: vi.fn(), touch: vi.fn(), report: () => 'L1  30/s',
  };
  const view = render(<LiveView live={live as unknown as Visit} text={text} details={false} />);
  return { live, view, go: (next: Partial<VisitState>) => act(() => { live.state = { ...live.state, ...next }; watchers.forEach((f) => f()); }) };
}
const buttons = () => screen.queryAllByRole('button').map((b) => b.textContent);
const says = () => screen.getByRole('status').textContent;
afterEach(cleanup);

describe('textele si butoanele, pe rand', () => {
  it('pana raspunde telefonul nu e nimic peste pagina', () => {
    const { view } = show({ phase: 'opening' });
    expect(view.container.innerHTML).toBe('');
  });
  it('cautarea podelei: indemnul, linistirea, apoi un sfat', () => {
    const { go } = show();
    expect(says()).toBe('Mișcă încet telefonul, cu camera spre podeaImaginea din cameră rămâne pe telefonul tău.');
    expect(buttons()).toEqual(['Închide']);
    go({ slow: true });
    expect(says()).toContain('Ajută o lumină bună');
  });
  it('alegerea locului: „Pune aici” apare odata cu mobila', () => {
    const { go, live } = show({ phase: 'aiming', ready: false });
    expect(says()).toBe('Se pregătește mobila');
    expect(buttons()).toEqual(['Închide']);
    go({ ready: true });
    expect(says()).toBe('Alege locul, apoi atinge ecranul');
    expect(buttons()).toEqual(['Închide', 'Pune aici']);
    fireEvent.click(screen.getByRole('button', { name: 'Pune aici' }));
    expect(live.put).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Închide' }));
    expect(live.close).toHaveBeenCalledTimes(1);
  });
  it('asezata: cum se misca si ca marimea e reala, apoi ecranul ramane liber', () => {
    const { go, live } = show({ phase: 'placed', tip: 'move' });
    expect(says()).toBe('Trage mobila cu un deget. Cu două degete o întorci.O vezi la mărimea ei reală.');
    go({ tip: null });
    expect(says()).toBe('');
    go({ tip: 'size' });
    expect(says()).toBe('Mobila stă la mărimea ei reală, de aceea nu se mărește.');
    expect(buttons()).toEqual(['Mută', 'Rotește', 'Gata']);
    for (const name of ['Mută', 'Rotește', 'Gata']) fireEvent.click(screen.getByRole('button', { name }));
    expect([live.carry, live.turn, live.close].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });
  it('mutarea si pierderea podelei', () => {
    const { go } = show({ phase: 'carrying' });
    expect([says(), ...buttons()]).toEqual(['Arată locul nou cu camera, apoi atinge ecranul', 'Pune aici']);
    go({ lost: true });
    expect(says()).toBe('Am pierdut podeaua din vedere. Îndreaptă din nou camera spre ea.');
    expect(buttons()).toEqual(['Pune aici']);
  });
  it('in engleza', () => {
    show({ phase: 'placed', tip: 'move' }, en.Production3d.ar.live);
    expect(says()).toBe('Drag the furniture with one finger. Turn it with two.You see it at its real size.');
    expect(buttons()).toEqual(['Move', 'Turn', 'Done']);
  });
});

it('e o fereastra cu nume, care ia atentia cand se deschide; degetele de pe ecran ajung la vizita', () => {
  const { live } = show();
  expect(screen.getByRole('dialog', { name: 'Mobila în camera ta' })).toHaveFocus();
  const surface = screen.getByTestId('ar-touch');
  fireEvent.pointerDown(surface);
  fireEvent.pointerMove(surface);
  fireEvent.pointerUp(surface);
  fireEvent.pointerCancel(surface);
  expect(live.touch.mock.calls.map(([what]) => what)).toEqual(['down', 'move', 'up', 'cancel']);
});
