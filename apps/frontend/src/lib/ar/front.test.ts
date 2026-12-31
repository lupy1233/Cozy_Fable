import { defaultPieceConfig, normalizePieceConfig, pieceElevation, type Piece3dKind, type PieceConfig3d, type StudioPiece, type StudioPlacement } from '@marketplace/shared';
import { toRoom, type SceneRotation } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import { fromProduction } from '@/components/production3d/room-production';
import { SAMPLE_VISUALS, sampleModel, sampleScene } from '@/components/production3d/sample-model';
import type { RoomBoard, RoomModel } from '@/components/production3d/room-boards';
import { makeArFile, makeArModel } from './ar-file';
import { arModel, type ArModel } from './ar-model';
import { arStudioOf } from './ar-studio';
import type { ArWhat, StudioArScene } from './ar-what';
import { frontOf } from './front';
import { atOnce } from './slices';
import { inspectUsdz } from './usdz-inspect';

const board = (front: RoomBoard['front'], w: number, h: number) => ({ front, size: [w, h, 18] }) as unknown as RoomBoard;
const room = (boards: RoomBoard[], facing: RoomBoard['front'][] = []) => ({ boards, cabinets: facing.map((f) => ({ facing: f })) }) as unknown as RoomModel;
/* [rotatia, latimea, inaltimea] */
const studio = (...list: [StudioPlacement['rotation'], number, number][]): StudioArScene => ({
  placements: list.map(([rotation], i) => ({ id: `loc-${i}`, pieceId: `piesa-${i}`, x: 0, z: 0, rotation })),
  pieces: Object.fromEntries(list.map(([, widthM, heightM], i) => [`piesa-${i}`, { kind: 'WARDROBE', config: { widthM, heightM } } as unknown as StudioPiece])),
});

describe('care parte se intoarce spre om', () => {
  it('peretele cu cele mai multe fronturi, dupa suprafata, nu dupa numar', () => {
    expect(frontOf({ room: room([board('+X', 600, 700), board('-Z', 200, 100), board('-Z', 200, 100), board(null, 5000, 5000)]) })).toBe(90);
    expect(frontOf({ room: room([board('-X', 600, 700)]) })).toBe(-90);
    expect(frontOf({ room: room([board('-Z', 600, 700)]) })).toBe(180);
  });
  it('fara fronturi (rafturi deschise): incotro privesc corpurile; fara nimic, cum e desenata', () => {
    expect(frontOf({ room: room([board(null, 600, 700)], ['+X', '+X', '+Z']) })).toBe(90);
    expect(frontOf({ room: room([]) })).toBe(0);
  });
  it('un singur corp din camera: fata lui', () => {
    expect(frontOf({ room: room([board('+Z', 900, 900)], ['+Z', '-X']), cabinet: 1 })).toBe(-90);
    expect(frontOf({ room: room([], []), cabinet: 4 })).toBe(0);
  });
  it('un corp singur si o piesa vin deja cu fata spre om', () => {
    const model = sampleModel();
    expect(frontOf({ model, cabinetId: model.cabinets[0].id })).toBe(0);
    expect(frontOf({ studio: studio([90, 2, 2.4]), only: 'loc-0' })).toBe(0);
  });
  it('camera din Studio: ca in desen, cat timp o piesa priveste spre om; altfel partea in care se uita cele mai mari', () => {
    expect(frontOf({ studio: studio() })).toBe(0);
    expect(frontOf({ studio: studio([90, 2, 2.4], [0, 1.8, 1]) })).toBe(0);
    expect(frontOf({ studio: studio([90, 2, 2.4]), only: null })).toBe(90);
    expect(frontOf({ studio: studio([270, 2, 2.4], [180, 0.5, 0.5], [180, 0.5, 0.5]) })).toBe(-90);
    expect(frontOf({ studio: studio([180, 2, 2.4]) })).toBe(180);
  });
  it('o asezare a carei piesa nu mai exista nu conteaza', () => {
    const lost = studio([0, 2, 2.4], [90, 1, 1]);
    delete lost.pieces['piesa-0'];
    expect(frontOf({ studio: lost })).toBe(90);
  });
  it('bucataria de proba, cu peretii ei: o directie dintre cele patru', () => {
    const model = sampleModel(), kitchen = fromProduction(model, sampleScene().rooms[0], SAMPLE_VISUALS);
    expect([-90, 0, 90, 180]).toContain(frontOf({ room: kitchen }));
  });
});

/* Aceeasi mobila, desenata pe fiecare perete al camerei, trebuie sa ajunga la fel in fata omului, pe amandoua telefoanele */
const paint = async () => new Uint8Array(1000).fill(7), TURNS = [90, 180, 270] as const;
const made = async (what: ArWhat): Promise<ArModel> => (await makeArModel(what, { paint }))!.model;
const file = async (what: ArWhat): Promise<Uint8Array> => (await makeArFile(what, { paint }))!;
/** camera, intoarsa cu totul in jurul mijlocului ei */
const around = (rot: SceneRotation, x: number, z: number, own: SceneRotation) => { const [nx, , nz] = toRoom({ x: 0, y: 0, z: 0, rot }, x, 0, z); return { x: nx, z: nz, turn: ((own + rot) % 360) as SceneRotation }; };
/** cel mai mare loc in care doua mobile difera (metri); Infinity = alte forme, alte culori sau alta ordine */
function apart(a: ArModel, b: ArModel): number {
  const shape = (m: ArModel) => JSON.stringify([m.triangles, m.meshes.map(({ look, faces, points }) => [look, faces, points.length])]), far = (p: readonly number[], q: readonly number[]) => p.reduce((most, v, i) => Math.max(most, Math.abs(v - q[i])), 0);
  return shape(a) === shape(b) ? Math.max(far(a.size, b.size), ...a.meshes.map((m, i) => Math.max(far(m.points, b.meshes[i].points), far(m.normals, b.meshes[i].normals), far(m.uvs ?? [], b.meshes[i].uvs ?? [])))) : Infinity;
}

describe('fata spre om, pe iPhone si pe Android', () => {
  const model = sampleModel(), scene = sampleScene().rooms, bedroom = scene[1];
  const company = (rot: SceneRotation): RoomModel => fromProduction(model, { ...bedroom, panels: [], items: bedroom.items.map((item) => { const p = item.placement, { x, z, turn } = around(rot, p.x, p.z, p.rot); return { ...item, placement: { ...p, x, z, rot: turn } }; }) }, SAMPLE_VISUALS);
  const pieceOf = (kind: Piece3dKind, over: Partial<PieceConfig3d> = {}) => ({ kind, config: normalizePieceConfig(kind, { ...defaultPieceConfig(kind), ...over }) }) as StudioPiece;
  const wardrobe = pieceOf('WARDROBE', { finish: 'STEJAR', frontStyle: 'HANDLE' }), stand = pieceOf('NIGHTSTAND', { finish: 'NUC' }), upper = pieceOf('WALL_CABINET', { finish: 'STEJAR', widthM: 0.8, heightM: 0.7, depthM: 0.35, mountingHeightM: 1.5 });
  const drawing = (rot: SceneRotation, ...list: [StudioPiece, number, number, SceneRotation?][]): StudioArScene => ({
    placements: list.map(([, x0, z0, own = 0], i) => { const { x, z, turn } = around(rot, x0, z0, own); return { id: `loc-${i}`, pieceId: `piesa-${i}`, x, z, rotation: turn }; }),
    pieces: Object.fromEntries(list.map(([piece], i) => [`piesa-${i}`, piece])),
  });

  it('camera firmei: pe orice perete ar sta randul, ajunge la fel in fata omului; si fisierul, si mobila in cifre', async () => {
    expect(frontOf({ room: company(0) })).toBe(0);
    const straight = await made({ room: company(0) }), own = await file({ room: company(0) });
    for (const rot of TURNS) {
      const room = company(rot);
      expect(frontOf({ room }), `${rot}`).toBe(rot === 270 ? -90 : rot);
      expect(apart(arModel(room)!, straight), `${rot}`).toBeGreaterThan(0.1);
      expect(apart(await made({ room }), straight), `${rot}`).toBeLessThan(1e-9);
      expect(Buffer.compare(await file({ room }), own), `${rot}`).toBe(0);
    }
  });
  it('un singur corp din camera, la fel', async () => {
    const straight = await made({ room: company(0), cabinet: 2 });
    expect(straight.size[0]).toBeGreaterThan(straight.size[2]);
    for (const rot of TURNS) expect(apart(await made({ room: company(rot), cabinet: 2 }), straight), `${rot}`).toBeLessThan(1e-9);
  });
  it('camera din Studio in care nimic nu priveste spre om: se intoarce spre el, la aceeasi marime, tot pe podea', async () => {
    const list: [StudioPiece, number, number][] = [[wardrobe, 0.2, -1.4], [stand, -1.5, -1.2]], straight = await made({ studio: drawing(0, ...list) }), seen = inspectUsdz(await file({ studio: drawing(0, ...list) }));
    for (const rot of TURNS) {
      const studio = drawing(rot, ...list);
      expect(apart(atOnce(arStudioOf({ studio })) as ArModel, straight), `${rot}`).toBeGreaterThan(0.1);
      /* cifrele Studioului sunt rotunjite la a zecea parte de milimetru dupa asezare */
      expect(apart(await made({ studio }), straight), `${rot}`).toBeLessThan(2.5e-4);
      const facts = inspectUsdz(await file({ studio }));
      expect([facts.triangles, facts.meshes.length, facts.pictures.length, facts.min[1]]).toEqual([seen.triangles, seen.meshes.length, seen.pictures.length, 0]);
      facts.size.forEach((v, k) => expect(v).toBeCloseTo(seen.size[k], 3));
    }
    /* un dulap singur pe peretele din stanga arata ca acelasi dulap deschis singur */
    expect(apart(await made({ studio: drawing(90, [wardrobe, 0, 0]) }), await made({ piece: wardrobe }))).toBeLessThan(2.5e-4);
  });
  it('mobila care se uita deja spre om ramane exact cum e desenata', async () => {
    const studio = drawing(0, [wardrobe, -1.4, 0.2, 90], [stand, 0.5, -1.4]), kitchen = fromProduction(model, scene[0], SAMPLE_VISUALS);
    expect(JSON.stringify(await made({ studio })) === JSON.stringify(atOnce(arStudioOf({ studio })))).toBe(true);
    expect(JSON.stringify(await made({ room: kitchen })) === JSON.stringify(arModel(kitchen))).toBe(true);
  });
  it('piesele suspendate raman la inaltimea lor, cu semnul de pe podea', async () => {
    const low = pieceElevation(upper.config);
    expect(low).toBeGreaterThan(1);
    for (const rot of TURNS) {
      const { meshes, size } = await made({ studio: drawing(rot, [upper, 0, 0], [upper, 0.8, 0]) }), ys = meshes.flatMap((m) => m.points.filter((_, i) => i % 3 === 1));
      expect([ys.filter((y) => y === 0).length, Math.min(...ys)], `${rot}`).toEqual([4, 0]);
      expect(Math.min(...ys.filter((y) => y > 0))).toBeCloseTo(low, 3);
      expect(size[0]).toBeCloseTo(1.6, 2);
      expect(size[2]).toBeLessThan(0.45);
    }
  });
});
