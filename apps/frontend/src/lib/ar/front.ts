import type { AxisDir, RoomModel } from '@/components/production3d/room-boards';
import type { ArModel } from './ar-model';
import type { ArWhat, StudioArScene } from './ar-what';

/* Care parte a mobilei e fata: aceea se uita spre om (+Z) cand o aseaza, la fel pe iPhone si pe Android. Un corp sau o piesa
   singura vin deja cu fata acolo (cabinetRoom, ar-studio.ts); intr-o camera de productie, fata e partea cu cele mai multe usi
   si sertare. Intoarcerea se face pe cifrele gata facute (ar-file.ts), deci mobila care se uita deja spre om nu se schimba. */

/** cu cat e intoarsa fata mobilei fata de +Z, in grade: doar sferturi de cerc */
export type Front = 0 | 90 | 180 | -90;
const SIDES: Partial<Record<AxisDir, Front>> = { '+Z': 0, '+X': 90, '-Z': 180, '-X': -90 };

function mostFronts({ boards, cabinets }: RoomModel): AxisDir | undefined {
  const area = new Map<AxisDir, number>(), add = (dir: AxisDir, a: number) => area.set(dir, (area.get(dir) ?? 0) + a);
  for (const b of boards) if (b.front) add(b.front, b.size[0] * b.size[1]);
  if (!area.size) for (const c of cabinets) add(c.facing, 1);
  return [...area].sort((a, b) => b[1] - a[1])[0]?.[0];
}
/* camera din Studio se arata ca in desen, privita dinspre +Z; daca acolo nu se uita nicio piesa (un dulap singur pe peretele din stanga),
   dinspre partea in care se uita cele mai mari */
function studioFront({ placements, pieces }: StudioArScene): Front {
  const area = new Map<Front, number>();
  for (const { pieceId, rotation } of placements) { const c = pieces[pieceId]?.config, side = rotation === 270 ? -90 : rotation; if (c) area.set(side, (area.get(side) ?? 0) + c.widthM * c.heightM); }
  return area.has(0) ? 0 : [...area].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}
export function frontOf(what: ArWhat): Front {
  if ('studio' in what) return what.only == null ? studioFront(what.studio) : 0;
  if (!('room' in what)) return 0;
  const { room, cabinet = null } = what, dir = cabinet === null ? mostFronts(room) : room.cabinets[cabinet]?.facing;
  return (dir && SIDES[dir]) ?? 0;
}

/** mobila intoarsa cu fata spre om. Sferturi de cerc: fara sinus, deci fara cifre stricate (si fara -0); podeaua, inaltimile, fetele
    si fibra raman cele de dinainte */
export function toPerson(model: ArModel, front: Front): ArModel {
  if (front === 0) return model;
  const turned = (from: readonly number[]): number[] => {
    const to = [...from];
    for (let i = 0; i < from.length; i += 3) {
      const x = from[i], z = from[i + 2];
      to[i] = front === 90 ? 0 - z : front === 180 ? 0 - x : z;
      to[i + 2] = front === 90 ? x : front === 180 ? 0 - z : 0 - x;
    }
    return to;
  };
  const [w, h, d] = model.size;
  return { ...model, size: front === 180 ? [w, h, d] : [d, h, w], meshes: model.meshes.map((m) => ({ ...m, points: turned(m.points), normals: turned(m.normals) })) };
}
