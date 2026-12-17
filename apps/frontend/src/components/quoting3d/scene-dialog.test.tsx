import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { SceneView } from '@marketplace/pricing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import en from '@/messages/en.json';

// OR-7a: fereastra 3D — firma are toate comenzile, clientul doar camerele si prezentarile. Canvasul (three.js) e inlocuit.
const canvas = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock('next/dynamic', () => ({
  default: () => (props: Record<string, unknown>) => {
    canvas.props.push(props);
    return <div data-testid="canvas-mock" data-quality={String(props.quality)} data-category={String(props.byCategory)} data-room={String(props.roomIndex)} data-preset={String(props.preset)} />;
  },
}));

import Scene3dDialog from './scene-dialog';
import { presetPosition, roomFrame, roomPanels } from './scene-canvas';

const room = (name: string, approximate = false): SceneView['rooms'][number] => ({
  name, approximate,
  walls: [{ x0: 0, z0: 0, x1: 3000, z1: 0, height: 2600 }],
  items: [{ nr: 1, name: 'Corp de probă' }],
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

  it('fara piese: mesajul gol; Esc inchide', () => {
    const onClose = open('firm', 'ro', { rooms: [], materials: [] });
    expect(screen.getByTestId('scene3d-empty')).toHaveTextContent(ro.Scene3d.empty);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('scene-canvas — geometria in metri si cadrarea', () => {
  it('piesele in metri, fronturile marcate; camera la prezentari in fata / sus', () => {
    const r = view.rooms[0];
    const ps = roomPanels(r);
    expect(ps[1]).toMatchObject({ role: 'DOOR_FRONT', x: 0.6, w: 0.596 });
    expect(ps[0].role).toBe('SIDE');
    const { center } = roomFrame(r);
    expect(center).toEqual([1.5, 1.3, 0.3]);
    expect(presetPosition(r, 'front')[2]).toBeGreaterThan(center[2] + 2);
    expect(presetPosition(r, 'top')[1]).toBeGreaterThan(presetPosition(r, 'front')[1]);
  });
});
