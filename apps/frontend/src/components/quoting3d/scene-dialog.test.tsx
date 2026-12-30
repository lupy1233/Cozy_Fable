import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { SceneView } from '@marketplace/pricing';
import { PerspectiveCamera, Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import en from '@/messages/en.json';

// OR-7a: fereastra 3D — firma are toate comenzile, clientul camerele, prezentarile si corpurile. Canvasul (three.js) e inlocuit.
const canvas = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock('next/dynamic', () => ({
  default: () => (props: Record<string, unknown>) => {
    canvas.props.push(props);
    return <div data-testid="canvas-mock" data-quality={String(props.quality)} data-category={String(props.byCategory)} data-room={String(props.roomIndex)} data-preset={String(props.preset)} />;
  },
}));

import { presetView, SCENE_FOV } from './room-view';
import Scene3dDialog from './scene-dialog';
import { presetPosition, roomFrame } from './scene-canvas';

const room = (name: string, approximate = false): SceneView['rooms'][number] => ({
  name, approximate,
  walls: [{ x0: 0, z0: 0, x1: 3000, z1: 0, height: 2600 }],
  items: [{ nr: 1, name: 'Corp de probă', size: [600, 720, 560] }],
  panels: [{ i: 0, m: 0, f: false, b: [300, 360, 280, 18, 720, 560] }, { i: 0, m: 1, f: true, b: [600, 360, 570, 596, 716, 18] }],
  bounds: { min: [0, 0, 0], max: [3000, 2600, 600] },
});
const view: SceneView = {
  rooms: [room('Bucătărie', true), room('Dormitor'), { ...room('Goală'), panels: [] }],
  materials: [
    { color: '#e6dfd2', gloss: 'MATTE', grain: false, kind: 'PAL', fromCatalog: false },
    { color: '#123456', gloss: 'GLOSS', grain: true, kind: 'MDF', fromCatalog: true },
  ],
};

beforeAll(() => {
  // jsdom nu are WebGL: contextul se simuleaza
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never;
});

function open(mode: 'firm' | 'client', locale: 'ro' | 'en' = 'ro', v: SceneView | null = view) {
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
      <Scene3dDialog mode={mode} title="Titlu" view={v} onClose={onClose} />
    </NextIntlClientProvider>,
  );
  return onClose;
}

describe('Scene3dDialog', () => {
  it('firma: camerele cu piese, prezentarile, nivelul, culorile pe categorii (cu legenda) si captura', () => {
    open('firm');
    expect(screen.getByTestId('scene3d-room-0')).toHaveTextContent('Bucătărie');
    expect(screen.getByTestId('scene3d-room-1')).toHaveTextContent('Dormitor');
    expect(screen.queryByTestId('scene3d-room-2')).toBeNull();
    expect(screen.getByTestId('scene3d-approximate')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('scene3d-quality-fast'));
    expect(screen.getByTestId('canvas-mock').dataset.quality).toBe('fast');
    fireEvent.click(screen.getByTestId('scene3d-colors-category'));
    expect(screen.getByTestId('canvas-mock').dataset.category).toBe('true');
    expect(screen.getByTestId('scene3d-legend')).toHaveTextContent('Sticlă');
    fireEvent.click(screen.getByTestId('scene3d-preset-top'));
    expect(screen.getByTestId('canvas-mock').dataset.preset).toBe('top');
    fireEvent.click(screen.getByTestId('scene3d-room-1'));
    expect(screen.getByTestId('canvas-mock').dataset.room).toBe('1');
    expect(screen.queryByTestId('scene3d-approximate')).toBeNull();
    expect(screen.getByTestId('scene3d-capture')).toBeInTheDocument();
  });

  it('clientul: doar camerele si prezentarile (fara nivel, categorii, captura); mereu la calitate, culorile din catalog', () => {
    open('client', 'en');
    expect(screen.getByTestId('scene3d-preset-front')).toHaveTextContent('Front');
    expect(screen.queryByTestId('scene3d-quality-fast')).toBeNull();
    expect(screen.queryByTestId('scene3d-colors-category')).toBeNull();
    expect(screen.queryByTestId('scene3d-capture')).toBeNull();
    const el = screen.getByTestId('canvas-mock');
    expect([el.dataset.quality, el.dataset.category]).toEqual(['quality', 'false']);
  });

  it('clientul: apasa pe un corp si ii vede numele si marimea; „doar corpul acesta”, glisorul si schimbarea camerei', () => {
    open('client');
    const last = () => canvas.props.at(-1) as { choice: { selected: number | null; isolate: boolean; onSelect: (i: number | null) => void }; apart: number; smooth: boolean };
    expect([last().choice.selected, last().choice.isolate, last().apart, last().smooth]).toEqual([null, false, 0, true]);
    /* lista: numarul, numele si marimea in centimetri; cardul de pe telefon are acelasi corp */
    const row = screen.getByTestId('scene3d-piece-0');
    expect(row).toHaveTextContent('Corp de probă');
    expect(row).toHaveTextContent('60 × 72 × 56 cm');
    act(() => last().choice.onSelect(0));
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('scene3d-name')).toHaveTextContent('Corp de probă');
    fireEvent.click(screen.getByTestId('scene3d-only-list'));
    expect([last().choice.selected, last().choice.isolate]).toEqual([0, true]);
    /* apasarea in gol renunta la alegere si aduce inapoi toata camera */
    act(() => last().choice.onSelect(null));
    expect([last().choice.selected, last().choice.isolate]).toEqual([null, false]);
    fireEvent.change(screen.getByTestId('scene3d-apart'), { target: { value: '60' } });
    expect(last().apart).toBe(0.6);
    expect(screen.getByLabelText(ro.Scene3d.client.apart)).toHaveValue('60');
    // sagetile muta din 5 in 5, iar trasul merge lin, din 1 in 1
    fireEvent.keyDown(screen.getByTestId('scene3d-apart'), { key: 'ArrowRight' });
    expect(last().apart).toBe(0.65);
    fireEvent.keyDown(screen.getByTestId('scene3d-apart'), { key: 'ArrowLeft' });
    fireEvent.change(screen.getByTestId('scene3d-apart'), { target: { value: '61' } });
    expect(last().apart).toBe(0.61);
    fireEvent.click(screen.getByTestId('scene3d-next'));
    expect(last().choice.selected).toBe(0);
    fireEvent.click(screen.getByTestId('scene3d-room-1'));
    expect([last().choice.selected, last().apart, (last() as unknown as { roomIndex: number }).roomIndex]).toEqual([null, 0, 1]);
  });

  it.each(['client', 'firm'] as const)('%s: cand browserul ia placa video, pagina o spune si scena se face din nou', (mode) => {
    open(mode);
    const context = (alive: boolean) => act(() => (canvas.props.at(-1) as { onContext: (alive: boolean) => void }).onContext(alive));
    const before = screen.getByTestId('canvas-mock');
    context(false);
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Scene3d.lost);
    expect(screen.queryByTestId('scene3d-numbers')).toBeNull();
    /* browserul refuza inca 3D-ul: mesajul si butonul raman, nu o imagine goala */
    const works = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
    fireEvent.click(screen.getByRole('button', { name: ro.Scene3d.retry }));
    HTMLCanvasElement.prototype.getContext = works;
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Scene3d.lostStill);
    expect(screen.getByTestId('canvas-mock')).toBe(before);
    fireEvent.click(screen.getByRole('button', { name: ro.Scene3d.retry }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('canvas-mock')).not.toBe(before);
    /* butonul a disparut: focusul ramane pe imagine, in fereastra, nu cade in pagina din spate */
    expect(document.activeElement).toBe(screen.getByTestId('canvas-mock').closest('[role="img"]'));
    /* browserul il da inapoi singur: fara nicio apasare */
    context(false);
    context(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clientul fara WebGL: mesajul in locul imaginii, iar numele corpurilor raman', () => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
    try {
      open('client');
      expect(screen.getByTestId('scene3d-no-webgl')).toBeInTheDocument();
      expect(screen.queryByTestId('canvas-mock')).toBeNull();
      expect(screen.queryByTestId('scene3d-apart')).toBeNull();
      expect(screen.getByTestId('scene3d-piece-0')).toHaveTextContent('Corp de probă');
    } finally { HTMLCanvasElement.prototype.getContext = real; }
  });

  it('un browser doar cu WebGL vechi primeste mesajul, nu o fereastra goala', () => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn((kind: string) => (kind === 'webgl' ? {} : null)) as never;
    try {
      open('firm');
      expect(screen.getByTestId('scene3d-no-webgl')).toHaveTextContent(ro.Scene3d.noWebgl);
      expect(screen.queryByTestId('canvas-mock')).toBeNull();
    } finally { HTMLCanvasElement.prototype.getContext = real; }
  });

  it('imaginea are nume pentru cititorul de ecran, si la client, si la firma', () => {
    open('client');
    const picture = screen.getByRole('img', { name: 'Bucătărie în 3D, un corp. Numele și dimensiunile sunt scrise lângă imagine.' });
    expect(picture).toContainElement(screen.getByTestId('canvas-mock'));
    /* numerele si butoanele de peste imagine nu intra in ea: un element cu rol de imagine isi ascunde continutul */
    expect(picture).not.toContainElement(screen.getByTestId('scene3d-preset-top'));
    cleanup();
    open('firm', 'en', { ...view, rooms: [{ ...view.rooms[1], items: [...view.rooms[1].items, { nr: 2, name: 'B' }] }] });
    expect(screen.getByRole('img', { name: 'Dormitor in 3D, 2 units' })).toContainElement(screen.getByTestId('canvas-mock'));
  });

  it('fara piese: mesajul gol; Esc inchide', () => {
    const onClose = open('firm', 'ro', { rooms: [], materials: [] });
    expect(screen.getByTestId('scene3d-empty')).toHaveTextContent(ro.Scene3d.empty);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('scene-canvas — cadrarea', () => {
  it('centrul camerei in metri; camera la prezentari in fata / sus', () => {
    const r = view.rooms[0];
    const { center } = roomFrame(r);
    expect(center).toEqual([1.5, 1.3, 0.3]);
    expect(presetPosition(r, 'front')[2]).toBeGreaterThan(center[2] + 2);
    expect(presetPosition(r, 'top')[1]).toBeGreaterThan(presetPosition(r, 'front')[1]);
  });

  it('pe orice forma de ecran incap toate corpurile: pe telefon camera se departeaza', () => {
    const wide: SceneView['rooms'][number] = { ...room('Lunga'), items: [{ nr: 1, name: 'A' }, { nr: 2, name: 'B' }], panels: [{ i: 0, m: 0, f: false, b: [300, 360, 280, 600, 720, 560] }, { i: 1, m: 0, f: false, b: [2700, 1100, 280, 600, 2200, 560] }] };
    for (const preset of ['front', 'corner', 'top'] as const) for (const aspect of [0.55, 1, 1.9]) {
      const { position, target } = presetView(wide, preset, aspect), camera = new PerspectiveCamera(SCENE_FOV, aspect, 0.05, 80);
      camera.position.set(...position);
      camera.lookAt(...target);
      camera.updateMatrixWorld();
      for (const { b: [x, y, z, w, h, d] } of wide.panels) for (const k of [-0.5, 0.5]) for (const q of [-0.5, 0.5]) for (const l of [-0.5, 0.5]) {
        const p = new Vector3((x + k * w) / 1000, (y + q * h) / 1000, (z + l * d) / 1000).project(camera);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y)), `${preset} ${aspect}`).toBeLessThanOrEqual(0.93);
      }
    }
    const far = (aspect: number) => { const { position, target } = presetView(wide, 'corner', aspect); return new Vector3(...position).distanceTo(new Vector3(...target)); };
    expect(far(0.55)).toBeGreaterThan(far(1.9));
  });
});
