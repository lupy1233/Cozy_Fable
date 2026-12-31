import type { SceneViewRoom } from '@marketplace/pricing';
import { InstancedMesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { GLOSS_ROUGHNESS } from '@/components/configurator/piece3d/showroom-gloss';
import { fromOffer, settleRoom } from '@/components/production3d/room-offer';
import { RoomScene } from '@/components/production3d/room-scene';
import { lookOf } from './scene-canvas';

// Revizie OR-7a: fibra din catalog urmeaza lungimea fiecarui panou, iar luciul din catalog da rugozitatea, ca in configurator.
const room: SceneViewRoom = {
  name: 'R', approximate: false, walls: [], items: [{ nr: 1, name: 'C' }],
  bounds: { min: [0, 0, 0], max: [600, 720, 560] },
  panels: [
    { i: 0, m: 0, f: false, b: [300, 9, 280, 564, 18, 560] }, // fund (orizontal, lung pe X)
    { i: 0, m: 0, f: false, b: [9, 360, 280, 18, 720, 560] }, // lateral (vertical)
    { i: 0, m: 0, f: true, b: [300, 360, 569, 596, 236, 18] }, // fata de sertar: lata, dar fibra merge de jos in sus, ca la debitare
  ],
};
const oak = { color: '#b88e63', gloss: 'SATIN' as const, grain: true, kind: 'PAL' as const, fromCatalog: true };

describe('scene-canvas — fibra si luciul', () => {
  it('fibra merge pe lungimea fiecarui panou; la fronturi, de jos in sus', () => {
    const { boards } = fromOffer(settleRoom(room, [oak]), [oak], (m) => lookOf(m, false));
    expect(boards.map((b) => b.u)).toEqual(['+X', '+Y', '+Y']);
    expect(boards.map((b) => b.size)).toEqual([[564, 560, 18], [720, 560, 18], [236, 596, 18]]);
  });

  it('sticla se vede prin ea, oglinda nu: e opaca si neteda, iar pe categorii ramane la sticla', () => {
    const glass = { color: '#cfe3ee', gloss: 'GLOSS' as const, grain: false, kind: 'GLASS' as const, fromCatalog: false }, mirror = { ...glass, mirrorGlass: true as const };
    expect(lookOf(glass, false)).toMatchObject({ glass: true, mirror: false });
    expect(lookOf(mirror, false)).toMatchObject({ glass: false, mirror: true, roughness: GLOSS_ROUGHNESS.GLOSS });
    expect(lookOf(mirror, true)).toMatchObject({ glass: false, color: lookOf(glass, true).color });
  });

  it('luciul din catalog da rugozitatea (tabelul comun); pe categorii: culoarea categoriei, fara fibra', () => {
    expect(lookOf(oak, false)).toMatchObject({ grain: true, color: '#b88e63', roughness: GLOSS_ROUGHNESS.SATIN, metal: false });
    expect(GLOSS_ROUGHNESS).toEqual({ MATTE: 0.58, SATIN: 0.4, GLOSS: 0.12 });
    const cat = lookOf(oak, true);
    expect([cat.color, cat.grain]).toEqual(['#7f9a7a', false]);
    const scene = new RoomScene(fromOffer(settleRoom(room, [oak]), [oak], (m) => lookOf(m, false)));
    const boards = scene.root.children.find((o): o is InstancedMesh => o instanceof InstancedMesh && o.count === 3)!, material = boards.material as MeshStandardMaterial;
    expect([`#${material.color.getHexString()}`, material.roughness, material.metalness]).toEqual(['#b88e63', 0.4, 0]);
    scene.dispose();
  });
});
