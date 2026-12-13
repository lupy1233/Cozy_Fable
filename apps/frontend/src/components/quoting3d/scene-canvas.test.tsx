import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Revizie OR-7a: fibra din catalog urmeaza lungimea fiecarui panou (axa lotului ajunge la material), ca in configurator.
vi.mock('@/components/configurator/piece3d/showroom-panel', () => ({
  ShowroomMaterial: (p: { grainAxis?: string; spec: { grain?: boolean; body: string; roughness: number } }) => (
    <div data-testid="mat" data-axis={p.grainAxis} data-grain={String(p.spec.grain)} data-color={p.spec.body} data-rough={p.spec.roughness} />
  ),
}));
vi.mock('@/components/configurator/piece3d/showroom-environment', () => ({ useShowroomLighting: () => ({ map: null, intensity: 0, overview: false }) }));

import { createShowroomBatches } from '@/components/configurator/piece3d/showroom-batches';
import { BatchMaterial, lookOf, roomPanels } from './scene-canvas';

const room = {
  name: 'R', approximate: false, walls: [], items: [{ nr: 1, name: 'C' }],
  bounds: { min: [0, 0, 0] as [number, number, number], max: [600, 720, 560] as [number, number, number] },
  panels: [
    { i: 0, m: 0, f: false, b: [300, 9, 280, 564, 18, 560] as [number, number, number, number, number, number] }, // fund (orizontal, lung pe X)
    { i: 0, m: 0, f: false, b: [9, 360, 280, 18, 720, 560] as [number, number, number, number, number, number] }, // lateral (vertical)
  ],
};
const oak = { color: '#b88e63', gloss: 'SATIN' as const, grain: true, kind: 'PAL' as const, fromCatalog: true };

describe('scene-canvas — fibra si luciul', () => {
  it('loturile au axa fibrei pe lungimea panoului, iar materialul o primeste', () => {
    const batches = createShowroomBatches(roomPanels(room), false, true, (_p, i) => String(room.panels[i].m));
    const axes = batches.map((b) => b.grainAxis).sort();
    expect(axes).toEqual(['X', 'Y']);
    for (const b of batches) {
      const { unmount } = render(<BatchMaterial look={lookOf(oak, false)} front={b.front} grainAxis={b.grainAxis} />);
      expect(screen.getByTestId('mat').dataset.axis).toBe(b.grainAxis);
      unmount();
      b.geometry.dispose();
    }
  });

  it('luciul din catalog da rugozitatea; pe categorii: culoarea categoriei, fara fibra', () => {
    render(<BatchMaterial look={lookOf(oak, false)} front={false} grainAxis="X" />);
    expect(screen.getByTestId('mat').dataset).toMatchObject({ grain: 'true', color: '#b88e63', rough: '0.5' });
    const cat = lookOf(oak, true);
    expect([cat.color, cat.grain]).toEqual(['#7f9a7a', false]);
  });
});
