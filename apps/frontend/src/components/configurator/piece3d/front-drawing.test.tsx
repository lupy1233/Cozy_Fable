import { fireEvent, render, screen, within } from '@testing-library/react';
import { initialPieceConfig, resolvePieceLayout, type Piece3dKind, type PieceConfig3d } from '@marketplace/shared';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fitSizes, FrontDrawing, neighbourZone, planFront } from './front-drawing';
import type { ZoneRef } from './zone-ref';

// Desenul din fata: la scara, dar cu fiecare compartiment cat un deget; un singur grup radio.
const plan = (kind: Piece3dKind, config: PieceConfig3d, maxWidth = 353) =>
  planFront({ kind, config, layout: resolvePieceLayout(kind, config), maxWidth, height: 136, min: 44 });

describe('fitSizes', () => {
  it('la scara cand toate au loc', () => {
    expect(fitSizes([1, 2, 1], 400, 44)).toEqual([100, 200, 100]);
  });

  it('nimic sub minim; diferenta se ia de la cele mari, suma ramane aceeasi', () => {
    const out = fitSizes([0.15, 1.6, 0.6], 200, 44);
    expect(out[0]).toBe(44);
    expect(Math.min(...out)).toBeGreaterThanOrEqual(44);
    expect(out.reduce((s, v) => s + v, 0)).toBeCloseTo(200);
    expect(out[1]).toBeGreaterThan(out[2]);
  });

  it('fara loc pentru toate: parti egale', () => {
    expect(fitSizes([1, 9], 80, 44)).toEqual([40, 40]);
  });
});

describe('planFront', () => {
  it.each(['WARDROBE', 'BOOKCASE', 'DRESSER', 'TV_UNIT', 'NIGHTSTAND', 'SHOE_CABINET', 'SIDEBOARD', 'WALL_CABINET'] as const)(
    '%s: fiecare compartiment are cel putin 44 px, in desen, fara suprapuneri',
    (kind) => {
      const config = initialPieceConfig(kind);
      const { width, height, zones } = plan(kind, config);
      expect(zones).toHaveLength(config.columns.reduce((n, c) => n + c.zones.length, 0));
      expect(width).toBeLessThanOrEqual(353);
      for (const z of zones) {
        expect(z.width).toBeGreaterThanOrEqual(43.5);
        expect(z.height).toBeGreaterThanOrEqual(43.5);
        expect(z.left).toBeGreaterThanOrEqual(0);
        expect(z.left + z.width).toBeLessThanOrEqual(width);
        expect(z.top + z.height).toBeLessThanOrEqual(height);
        for (const other of zones) {
          if (other === z) continue;
          const apart = z.left + z.width <= other.left || other.left + other.width <= z.left || z.top + z.height <= other.top || other.top + other.height <= z.top;
          expect(apart).toBe(true);
        }
      }
    },
  );

  it('dulapul de 8 coloane incape pe telefon; biroul fara casetiere nu are ce alege', () => {
    const column = () => ({ zones: [{ type: 'OPEN' as const }] });
    const wide: PieceConfig3d = { ...initialPieceConfig('WARDROBE'), widthM: 6, columns: Array.from({ length: 8 }, column) };
    expect(plan('WARDROBE', wide).zones.at(-1)!.left).toBeLessThan(353 - 35);
    const desk: PieceConfig3d = { ...initialPieceConfig('DESK'), columns: [] };
    expect(plan('DESK', desk).zones).toEqual([]);
  });
});

function Harness({ config }: { config: PieceConfig3d }) {
  const [selected, setSelected] = useState<ZoneRef | null>(null);
  return (
    <FrontDrawing kind="WARDROBE" config={config} layout={resolvePieceLayout('WARDROBE', config)} selected={selected} onSelect={setSelected}
      nameOf={(r) => `c${r.col}z${r.zone}`} label="piesa" maxWidth={353} height={136} />
  );
}

describe('FrontDrawing', () => {
  const config: PieceConfig3d = {
    ...initialPieceConfig('WARDROBE'),
    columns: [
      { zones: [{ type: 'OPEN' }, { type: 'DRAWERS', count: 2 }] },
      { zones: [{ type: 'DOOR' }] },
      { zones: [{ type: 'OPEN' }, { type: 'OPEN' }, { type: 'OPEN' }] },
    ],
  };

  it('un singur opritor de tab; apasarea alege, sagetile trec la vecini si muta focusul', () => {
    render(<Harness config={config} />);
    const radios = within(screen.getByRole('radiogroup', { name: 'piesa' })).getAllByRole('radio');
    expect(radios).toHaveLength(6);
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[0]]);
    fireEvent.click(screen.getByRole('radio', { name: 'c0z1' }));
    expect(screen.getByRole('radio', { name: 'c0z1' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'c0z1' }), { key: 'ArrowUp' });
    expect(screen.getByRole('radio', { name: 'c0z0' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'c0z0' }), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'c1z0' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'c1z0' }), { key: 'End' });
    expect(screen.getByRole('radio', { name: 'c2z2' })).toHaveFocus();
    // la margine nu se intampla nimic
    fireEvent.keyDown(screen.getByRole('radio', { name: 'c2z2' }), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'c2z2' })).toHaveAttribute('aria-checked', 'true');
  });

  it('stanga / dreapta duc la compartimentul de la aceeasi inaltime', () => {
    const zones = plan('WARDROBE', config).zones;
    expect(neighbourZone(zones, { col: 2, zone: 2 }, 'ArrowLeft')).toEqual({ col: 1, zone: 0 });
    expect(neighbourZone(zones, { col: 1, zone: 0 }, 'ArrowLeft')).toEqual({ col: 0, zone: 0 });
  });
});
