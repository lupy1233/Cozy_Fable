import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { METALS } from '@/components/configurator/piece3d/showroom-gloss';
import { M } from './board-geometry';
import type { RoomFitting } from './room-boards';

/* Manerele si picioarele din camera intreaga: aceleasi locuri si marimi ca in corpul detaliat (hardware-geometry.ts), dar cel
   mult 60 de triunghiuri bucata, fiindca intr-un proiect mare sunt sute. +Z = in lungul manerului, respectiv in sus la picior. */

const BLACK = '#34312f';
type Part = { geometry: BufferGeometry; color: string; metal: number };
function join(parts: Part[]): BufferGeometry {
  const ready = parts.map(({ geometry, color, metal }) => {
    const g = geometry.toNonIndexed(), n = g.getAttribute('position').count, c = new Color(color);
    geometry.dispose();
    g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    g.setAttribute('aMetal', new Float32BufferAttribute(new Array<number>(n).fill(metal), 1));
    g.deleteAttribute('uv');
    return g;
  });
  const merged = mergeGeometries(ready, false);
  ready.forEach((g) => g.dispose());
  return merged.scale(M, M, M);
}
/* prisma pe Z intre doua cote; fara capete cand nu se vad */
const prism = (r0: number, r1: number, z0: number, z1: number, sides: number, open: boolean): BufferGeometry =>
  new CylinderGeometry(r1, r0, z1 - z0, sides, 1, open).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);

export function roomFittingGeometry(kind: RoomFitting['kind'], size: number): BufferGeometry {
  if (kind === 'LEG') {
    const h = Math.max(20, size || 100), foot = Math.min(12, h * 0.2);
    return join([{ geometry: prism(15, 17, -h + foot, 0, 8, true), color: BLACK, metal: 0 }, { geometry: prism(25, 22, -h, -h + foot, 10, false), color: BLACK, metal: 0 }]);
  }
  const brass = (geometry: BufferGeometry): Part => ({ geometry, color: METALS.BRASS.color, metal: 0.85 });
  if (kind === 'KNOB') return join([brass(new CylinderGeometry(14, 11, 12, 10, 1).rotateZ(-Math.PI / 2).translate(21, 0, 0)), brass(new CylinderGeometry(5, 7, 16, 6, 1, true).rotateZ(-Math.PI / 2).translate(8, 0, 0))]);
  const post = (z: number) => brass(new BoxGeometry(28, 8, 8).translate(14, 0, z));
  return join([brass(prism(5.5, 5.5, -size / 2 - 14, size / 2 + 14, 8, false).translate(30, 0, 0)), post(-size / 2), post(size / 2)]);
}
