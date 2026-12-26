import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CABINET_TYPES, DEFAULT_CABINET_OPTIONS, buildScene, planner3d, priceOfferV2, sceneInputFromPriced,
  type SceneRoom,
} from '@marketplace/pricing';
import {
  PIECE3D_KINDS, STUDIO_FLOOR_COLOR_HEX, STUDIO_ROTATIONS, STUDIO_WALL_COLOR_HEX, STUDIO_WALLS, STUDIO_WALL_IDS,
  defaultPieceConfig, initialPieceConfig, normalizePieceConfig, pieceElevation, placementHalfExtents, quotingDraftSchema, studioSceneToQuoting,
  type Piece3dKind, type PieceConfig3d, type QuotingDraft, type StudioPiece, type StudioRotation, type StudioScene, type StudioWall,
} from '@marketplace/shared';
import { FLOOR_COLORS, WALL_COLORS } from '@/components/studio/palette';

/* Dovada cap la cap, pe motorul adevarat: camera din Studio → maparea in ciorna → calculul → scena 3D a ofertei (buildScene).
   Amprenta fiecarei piese (toate corpurile ei, fara fronturi) = amprenta din Studio, la 1 mm, pe toti cei patru pereti si in
   toate rotatiile; spatele sta exact pe linia peretelui. Fronturile ies din corp cu grosimea lor (regula recorda a adancimii:
   adancimea clientului = carcasa). Catalogul anonimizat (D-OR-5), date inventate. */
const catalog = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../../packages/pricing/test/fixtures/catalog.snapshot.json'), 'utf8'));
const FIRM = { plinthHeightMm: 100, plinthHeightKitchenMm: 120, frontDefaultGroup: 'SHEET', carcassDefaultGroup: 'SHEET' };
const TODAY = '2026-12-10';
type AnyRec = Record<string, any>;
const FRONTS = new Set(['DOOR', 'DRAWER_FRONT', 'APPLIANCE_FRONT']);
const FRONT_MAX_MM = 25;

/** corpul ciornei, ca la import (implicitele tipului, peste ele ce a hotarat maparea) */
function draftOf(scene: StudioScene, pieces: Record<string, StudioPiece>): { draft: QuotingDraft; pieceOf: Map<string, string> } {
  const r = studioSceneToQuoting(scene, pieces, FIRM);
  const pieceOf = new Map<string, string>();
  const corpuri = r.pieces.flatMap((p) => p.plan.cabinets.map((spec) => {
    const { parte, semne, pozitie, culoare, offsets, optiuni, ...fields } = spec as AnyRec;
    void [semne, pozitie, culoare, offsets];
    const id = `${p.placementId}-${parte}`;
    pieceOf.set(id, p.placementId);
    const imp = (CABINET_TYPES as AnyRec)[spec.tip].implicite ?? {};
    const all: AnyRec = {};
    for (const k of Object.keys(DEFAULT_CABINET_OPTIONS)) all[k] = k in imp ? imp[k] : (DEFAULT_CABINET_OPTIONS as AnyRec)[k];
    return { ...fields, id, cameraId: 'cam', optiuni: { ...all, ...optiuni }, palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id, amplasare: p.amplasari[parte] };
  }));
  const draft = { camere: [{ id: 'cam', tip: 'dormitor', nume: scene.name, ...r.room }], corpuri, extra: [], ajustari: {} };
  return { draft: quotingDraftSchema.parse(draft), pieceOf };
}
function sceneOf(scene: StudioScene, pieces: Record<string, StudioPiece>) {
  const { draft, pieceOf } = draftOf(scene, pieces);
  const totals = priceOfferV2(draft as never, catalog, { today: TODAY, rules: { plinthHeightMm: FIRM.plinthHeightMm } } as never) as unknown as AnyRec;
  const input = sceneInputFromPriced(draft, totals, (c) => String(c.nume));
  return { draft, input, room: buildScene(input.rooms, input.cabinets)[0], pieceOf };
}
const boxOf = (ps: SceneRoom['panels']) => ({
  x0: Math.min(...ps.map((p) => p.x - p.w / 2)), x1: Math.max(...ps.map((p) => p.x + p.w / 2)),
  y0: Math.min(...ps.map((p) => p.y - p.h / 2)), y1: Math.max(...ps.map((p) => p.y + p.h / 2)),
  z0: Math.min(...ps.map((p) => p.z - p.d / 2)), z1: Math.max(...ps.map((p) => p.z + p.d / 2)),
});

const ROOM = { widthM: 4.6, depthM: 3.8, wallHeightM: 2.7, wallColor: 'CREM', floorColor: 'FAG' };
const W = 4600, D = 3800;
/** fata spre interior cand spatele e pe perete (rotatia three.js din Studio) */
const ROT_ON: Record<StudioWall, StudioRotation> = { N: 0, W: 90, S: 180, E: 270 };
const piece = (id: string, kind: Piece3dKind, config: PieceConfig3d): StudioPiece => ({ id, name: id, kind, config, updatedAt: 1 });
const desk = defaultPieceConfig('DESK');
const vanity = defaultPieceConfig('BATHROOM_VANITY');
const entry = defaultPieceConfig('ENTRYWAY');
// configuratiile trec prin normalizare, ca in magazinul Studio (schema accepta doar forma canonica)
const VARIANTS = ([
  ...PIECE3D_KINDS.map((k): [string, Piece3dKind, PieceConfig3d] => [k, k, initialPieceConfig(k)]),
  ['DESK, doua casetiere', 'DESK', { ...desk, columns: [desk.columns[0], desk.columns[0]] }],
  ['BATHROOM_VANITY dublu, pe podea', 'BATHROOM_VANITY', { ...vanity, widthM: 1.4, mountingHeightM: undefined, vanity: { ...vanity.vanity!, basins: 'DOUBLE', mounting: 'FLOOR' } }],
  ['ENTRYWAY, oglinda in stanga', 'ENTRYWAY', { ...entry, entryway: { ...entry.entryway!, mirror: 'LEFT' } }],
] as [string, Piece3dKind, PieceConfig3d][]).map(([name, kind, config]) => [name, kind, normalizePieceConfig(kind, config)] as const);

describe('camera din Studio = camera din oferta (buildScene), la 1 mm', () => {
  for (const [name, kind, config] of VARIANTS) {
    it(`${name}: spatele pe fiecare perete si in mijlocul camerei, in toate rotatiile`, () => {
      const cases: { at: { x: number; z: number }; rotation: StudioRotation; wall: StudioWall | null }[] = [
        ...STUDIO_WALLS.map((wall) => {
          const { hx, hz } = placementHalfExtents(config, ROT_ON[wall]);
          const side = { N: { x: 0.3, z: -ROOM.depthM / 2 + hz }, S: { x: -0.2, z: ROOM.depthM / 2 - hz }, W: { x: -ROOM.widthM / 2 + hx, z: 0.1 }, E: { x: ROOM.widthM / 2 - hx, z: -0.1 } }[wall];
          return { at: side, rotation: ROT_ON[wall], wall };
        }),
        ...STUDIO_ROTATIONS.map((rotation) => ({ at: { x: 0.125, z: -0.075 }, rotation, wall: null })),
      ];
      for (const c of cases) {
        const label = `${name} ${c.wall ?? 'liber'} ${c.rotation}°`;
        const { room } = sceneOf({ id: 's', name: 'Camera', room: ROOM, placements: [{ id: 'p', pieceId: 'k', ...c.at, rotation: c.rotation }], openings: [] }, { k: piece('k', kind, config) });
        const { hx, hz } = placementHalfExtents(config, c.rotation);
        const want = { x0: (c.at.x - hx) * 1000 + W / 2, x1: (c.at.x + hx) * 1000 + W / 2, z0: (c.at.z - hz) * 1000 + D / 2, z1: (c.at.z + hz) * 1000 + D / 2 };
        const body = boxOf(room.panels.filter((p) => !FRONTS.has(p.role)));
        for (const k of ['x0', 'x1', 'z0', 'z1'] as const) expect(Math.abs(body[k] - want[k]), `${label} ${k}: ${body[k]} / ${want[k]}`).toBeLessThanOrEqual(1);
        // de la podea sau de la inaltimea de montaj (corpul pe picioare: desenul motorului incepe deasupra lor, la soclul firmei)
        const onLegs = config.vanity?.mounting === 'FLOOR' ? FIRM.plinthHeightMm : 0;
        expect(Math.abs(body.y0 - pieceElevation(config) * 1000 - onLegs), `${label} jos ${body.y0}`).toBeLessThanOrEqual(1);
        expect(Math.abs(body.y1 - (pieceElevation(config) + config.heightM) * 1000), `${label} sus ${body.y1}`).toBeLessThanOrEqual(kind === 'BATHROOM_VANITY' ? 11 : 1);
        // fronturile ies doar in fata, cu grosimea lor
        const all = boxOf(room.panels);
        const out = { 0: all.z1 - want.z1, 90: all.x1 - want.x1, 180: want.z0 - all.z0, 270: want.x0 - all.x0 }[c.rotation];
        expect(out, `${label} fronturi`).toBeLessThanOrEqual(FRONT_MAX_MM);
        const back = { 0: want.z0 - all.z0, 90: want.x0 - all.x0, 180: all.z1 - want.z1, 270: all.x1 - want.x1 }[c.rotation];
        expect(back, `${label} spate`).toBeLessThanOrEqual(1);
        // spatele chiar pe linia peretelui
        if (c.wall) {
          const w = room.walls.find((x) => x.id === STUDIO_WALL_IDS[c.wall!])!;
          const line = { N: body.z0 - w.z0, S: body.z1 - w.z0, W: body.x0 - w.x0, E: body.x1 - w.x0 }[c.wall];
          expect(Math.abs(line), `${label} pe perete`).toBeLessThanOrEqual(1);
        }
      }
    });
  }

  it('planificatorul firmei recunoaste peretele fiecarei piese lipite de el (deci o poate muta pe perete)', () => {
    const wardrobe = initialPieceConfig('DRESSER');
    const placements = STUDIO_WALLS.map((wall) => {
      const { hx, hz } = placementHalfExtents(wardrobe, ROT_ON[wall]);
      return { id: `p${wall}`, pieceId: 'k', rotation: ROT_ON[wall], ...{ N: { x: 0, z: -ROOM.depthM / 2 + hz }, S: { x: 0, z: ROOM.depthM / 2 - hz }, W: { x: -ROOM.widthM / 2 + hx, z: 0 }, E: { x: ROOM.widthM / 2 - hx, z: 0 } }[wall] };
    });
    const { draft, input, room } = sceneOf({ id: 's', name: 'Camera', room: ROOM, placements, openings: [] }, { k: piece('k', 'DRESSER', wardrobe) });
    const pr = planner3d.plannerRoom(room, input.cabinets, draft);
    expect(pr.items.map((it) => [it.cabinetId, planner3d.wallOfItem(pr, it)?.id])).toEqual(STUDIO_WALLS.map((w) => [`p${w}-corp`, STUDIO_WALL_IDS[w]]));
  });

  it('biroul cu casetiere: planificatorul nu le arata ca suprapuse si nu tine casetiera legata de alt corp', () => {
    const placements = [{ id: 'p', pieceId: 'k', x: 0, z: -1.5, rotation: 0 as const }, { id: 'q', pieceId: 'c', x: 0, z: 1, rotation: 0 as const }];
    const { draft, input, room } = sceneOf({ id: 's', name: 'Camera', room: ROOM, placements, openings: [] }, { k: piece('k', 'DESK', normalizePieceConfig('DESK', desk)), c: piece('c', 'DRESSER', initialPieceConfig('DRESSER')) });
    const pr = planner3d.plannerRoom(room, input.cabinets, draft);
    expect(pr.items.map((it) => [it.cabinetId, it.host])).toEqual([['p-blat', undefined], ['p-casetiera1', 'p-blat:0'], ['q-corp', undefined]]);
    expect(planner3d.overlappingKeys(pr).size).toBe(0);
    // biroul mutat pe peretele din spate isi ia casetiera cu el
    const st = planner3d.plannerState({ rooms: [room], cabinets: input.cabinets }, draft, room.id)!;
    const moved = planner3d.commitMove(draft, st, 'p-blat:0', { x: 3200, y: 0, z: 300, rot: 0 })!;
    const at = (id: string) => (moved.corpuri.find((c) => c.id === id) as AnyRec).amplasare[0];
    expect([at('p-blat'), at('p-casetiera1')]).toEqual([{ x: 3200, y: 0, z: 300, rot: 0 }, { x: 3200 - (700 - 18 - 210), y: 20, z: 300, rot: 0 }]);
  });

  it('culorile sunt chiar cele din paleta Studio', () => {
    expect(STUDIO_WALL_COLOR_HEX).toEqual(Object.fromEntries(WALL_COLORS.map((c) => [c.id, c.color])));
    expect(STUDIO_FLOOR_COLOR_HEX).toEqual(Object.fromEntries(FLOOR_COLORS.map((c) => [c.id, c.color])));
  });
});
