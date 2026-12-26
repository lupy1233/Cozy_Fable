import { describe, expect, it } from 'vitest';
import { PIECE3D_KINDS, defaultPieceConfig, initialPieceConfig, normalizePieceConfig, type Piece3dKind, type PieceConfig3d } from './questionnaire/piece3d';
import type { ImportFirmDefaults } from './quoting-import';
import { quotingDraftSchema } from './quoting.schemas';
import { placementHalfExtents } from './studio-placement-geometry';
import {
  OPENING_SPECS,
  STUDIO_ROTATIONS,
  STUDIO_WALLS,
  studioDraftDataSchema,
  type StudioOpening,
  type StudioPiece,
  type StudioRotation,
  type StudioScene,
  type StudioWall,
} from './studio.schemas';
import {
  STUDIO_WALL_IDS,
  samePlacements,
  sameRoomPlan,
  sameRoomWalls,
  studioCabinetPlacements,
  studioDataForQuoting,
  studioPiecePose,
  studioRoomPlan,
  studioSceneToQuoting,
} from './studio-to-quoting';

// Camera din Studio → camera din oferta (date inventate). Dovada pe motorul adevarat (buildScene) e in frontend, studio-room.test.ts:
// aici sunt numerele calculate de mana si amprentele din cotele corpurilor.
const FIRM: ImportFirmDefaults = { plinthHeightMm: 100, plinthHeightKitchenMm: 120, frontDefaultGroup: 'SHEET', carcassDefaultGroup: 'SHEET' };
const ROOM = { widthM: 4.2, depthM: 3.4, wallHeightM: 2.6, wallColor: 'SALVIE', floorColor: 'NUC' };
const piece = (id: string, kind: Piece3dKind, config: PieceConfig3d = initialPieceConfig(kind)): StudioPiece => ({ id, name: id, kind, config, updatedAt: 1 });
const scene = (over: Partial<StudioScene> = {}): StudioScene => ({ id: 's1', name: 'Dormitor', room: ROOM, placements: [], openings: [], ...over });

describe('peretii si culorile', () => {
  it('patru pereti in sensul acelor de ceasornic, din coltul din spate-stanga, cu inaltimea camerei', () => {
    expect(studioRoomPlan(ROOM).pereti).toEqual([
      { id: 'A', x0: 0, z0: 0, x1: 4200, z1: 0, heightMm: 2600 },
      { id: 'B', x0: 4200, z0: 0, x1: 4200, z1: 3400, heightMm: 2600 },
      { id: 'C', x0: 4200, z0: 3400, x1: 0, z1: 3400, heightMm: 2600 },
      { id: 'D', x0: 0, z0: 3400, x1: 0, z1: 0, heightMm: 2600 },
    ]);
  });
  it('culorile clientului ca hex; un id necunoscut cade pe prima culoare; camera fara goluri nu are campul', () => {
    expect(studioRoomPlan(ROOM).culori).toEqual({ pereti: '#b3c0af', podea: '#8a6544' });
    expect(studioRoomPlan({ ...ROOM, wallColor: 'NU_EXISTA', floorColor: 'toString' }).culori).toEqual({ pereti: '#efe9df', podea: '#c29a6e' });
    expect(studioRoomPlan({ ...ROOM, wallColor: '#ABCDEF' }).culori.pereti).toBe('#abcdef');
    // podeaua cu model („culoare:model”); un model necunoscut = culoare plata
    expect(studioRoomPlan({ ...ROOM, floorColor: 'FAG:SPIC' }).culori).toEqual({ pereti: '#b3c0af', podea: '#d8c096', model: 'SPIC' });
    expect(studioRoomPlan({ ...ROOM, floorColor: 'FAG:MOZAIC' }).culori).toEqual({ pereti: '#b3c0af', podea: '#d8c096' });
    expect('goluri' in studioRoomPlan(ROOM)).toBe(false);
  });
});

describe('golurile', () => {
  const at = (wall: StudioWall, offset: number, over: Partial<StudioOpening> = {}) => studioRoomPlan(ROOM, [{ id: 'g', wall, kind: 'DOOR', offset, ...over }]).goluri![0];
  it('cota de la capatul din stanga, privind peretele din camera (numere calculate de mana)', () => {
    // N: mijlocul la 2100 + 500 = 2600, usa de 900 → 2150; S (privit din camera, stanga = +x): 2100 − 500 = 1600 → 1150
    expect(at('N', 0.5)).toEqual({ id: 'g', perete: 'A', fel: 'DOOR', cotaMm: 2150, latimeMm: 900, inaltimeMm: 2050, parapetMm: 0 });
    expect(at('S', 0.5)).toMatchObject({ perete: 'C', cotaMm: 1150 });
    // E: 1700 + 500 = 2200 → 1750; W (stanga = +z): 1700 − 500 = 1200 → 750
    expect(at('E', 0.5)).toMatchObject({ perete: 'B', cotaMm: 1750 });
    expect(at('W', 0.5)).toMatchObject({ perete: 'D', cotaMm: 750 });
  });
  it('fiecare fel pe fiecare perete: centrul golului in camera ofertei = centrul lui din Studio', () => {
    for (const wall of STUDIO_WALLS) for (const kind of Object.keys(OPENING_SPECS) as (keyof typeof OPENING_SPECS)[]) for (const offset of [-0.6, 0, 0.35]) {
      const plan = studioRoomPlan(ROOM, [{ id: 'g', wall, kind, offset }]);
      const g = plan.goluri![0];
      const w = plan.pereti.find((p) => p.id === g.perete)!;
      const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
      const u = g.cotaMm + g.latimeMm / 2;
      const got = [w.x0 + ((w.x1 - w.x0) / len) * u, w.z0 + ((w.z1 - w.z0) / len) * u];
      const along = wall === 'N' || wall === 'S';
      const want = [(along ? offset : wall === 'E' ? 2.1 : -2.1) * 1000 + 2100, (along ? (wall === 'S' ? 1.7 : -1.7) : offset) * 1000 + 1700];
      expect([wall, kind, offset, ...got.map(Math.round)]).toEqual([wall, kind, offset, ...want.map(Math.round)]);
      expect([g.latimeMm, g.inaltimeMm, g.parapetMm]).toEqual([OPENING_SPECS[kind].w, OPENING_SPECS[kind].h, OPENING_SPECS[kind].sill].map((v) => Math.round(v * 1000)));
    }
  });
  it('dimensiunile proprii ale clientului si golul impins peste colt ramane in perete', () => {
    expect(at('N', 0, { kind: 'WINDOW', w: 1.8, h: 1.1, sill: 1 })).toMatchObject({ latimeMm: 1800, inaltimeMm: 1100, parapetMm: 1000, cotaMm: 1200 });
    expect(at('N', 19)).toMatchObject({ cotaMm: 4200 - 900 });
    expect(at('N', -19)).toMatchObject({ cotaMm: 0 });
  });
});

describe('locul corpurilor', () => {
  it('exemplul calculat de mana: piesa la x −1,8 / z 0,4, intoarsa la 90°', () => {
    const p = { x: -1.8, z: 0.4, rotation: 90 as const };
    expect(studioCabinetPlacements(ROOM, p, {})).toEqual([{ x: 300, y: 0, z: 2100, rot: 90 }]);
    expect(studioCabinetPlacements(ROOM, p, { offsets: [{ x: 300, y: 450, z: 100 }] })).toEqual([{ x: 400, y: 450, z: 1800, rot: 90 }]);
  });

  /* amprenta corpurilor unei piese, din cotele lor (fara motor): cutia W × D a fiecarei bucati, la locul ei */
  const footprint = (config: PieceConfig3d, kind: Piece3dKind, rotation: StudioRotation, at: { x: number; z: number }) => {
    const r = studioSceneToQuoting(scene({ placements: [{ id: 'p', pieceId: 'k', ...at, rotation }] }), { k: piece('k', kind, config) }, FIRM);
    const boxes = r.pieces[0].plan.cabinets.flatMap((c) => r.pieces[0].amplasari[c.parte].map((a) => {
      const turned = a.rot === 90 || a.rot === 270;
      const hx = (turned ? c.adancime : c.latime) / 2, hz = (turned ? c.latime : c.adancime) / 2;
      return { parte: c.parte, y: a.y, x0: a.x - hx, x1: a.x + hx, z0: a.z - hz, z1: a.z + hz };
    }));
    return { boxes, all: [Math.min(...boxes.map((b) => b.x0)), Math.max(...boxes.map((b) => b.x1)), Math.min(...boxes.map((b) => b.z0)), Math.max(...boxes.map((b) => b.z1))] };
  };
  const twoColumns = (() => { const c = defaultPieceConfig('DESK'); return { ...c, columns: [c.columns[0], c.columns[0]] }; })();
  // configuratiile trec prin normalizare, ca in magazinul Studio (schema accepta doar forma canonica)
  const variants = ([
    ...PIECE3D_KINDS.map((k): [string, Piece3dKind, PieceConfig3d] => [k, k, initialPieceConfig(k)]),
    ['DESK cu doua casetiere', 'DESK', twoColumns],
    ['lavoar dublu pe podea', 'BATHROOM_VANITY', { ...defaultPieceConfig('BATHROOM_VANITY'), widthM: 1.4, mountingHeightM: undefined, vanity: { ...defaultPieceConfig('BATHROOM_VANITY').vanity!, basins: 'DOUBLE', mounting: 'FLOOR' } }],
    ['hol cu oglinda in stanga', 'ENTRYWAY', { ...defaultPieceConfig('ENTRYWAY'), entryway: { ...defaultPieceConfig('ENTRYWAY').entryway!, mirror: 'LEFT' } }],
    ['hol fara oglinda', 'ENTRYWAY', { ...defaultPieceConfig('ENTRYWAY'), entryway: { ...defaultPieceConfig('ENTRYWAY').entryway!, mirror: 'NONE' } }],
  ] as [string, Piece3dKind, PieceConfig3d][]).map(([name, kind, config]) => [name, kind, normalizePieceConfig(kind, config)] as const);
  it('toate piesele, in toate rotatiile: corpurile acopera exact amprenta piesei din Studio', () => {
    for (const [name, kind, config] of variants) for (const rotation of STUDIO_ROTATIONS) {
      const { hx, hz } = placementHalfExtents(config, rotation);
      const at = { x: 0.35, z: -0.2 };
      const { all, boxes } = footprint(config, kind, rotation, at);
      const want = [at.x - hx + 2.1, at.x + hx + 2.1, at.z - hz + 1.7, at.z + hz + 1.7].map((v) => v * 1000);
      all.forEach((v, i) => expect(Math.abs(v - want[i]), `${name} ${rotation}° latura ${i}: ${all} / ${want}`).toBeLessThanOrEqual(1));
      for (const b of boxes) expect(b.y, `${name} ${b.parte}`).toBeGreaterThanOrEqual(0);
    }
  });
  it('biroul cu doua casetiere: sub blat, lipite de picioare, la 2 cm de podea', () => {
    const { boxes } = footprint(twoColumns, 'DESK', 0, { x: 0, z: 0 });
    const W = 1400;
    expect(boxes.map((b) => [b.parte, b.y, b.x0 - 2100, b.x1 - 2100])).toEqual([
      ['blat', 0, -W / 2, W / 2],
      ['casetiera1', 20, -W / 2 + 18, -W / 2 + 18 + 420],
      ['casetiera2', 20, W / 2 - 18 - 420, W / 2 - 18],
    ]);
  });
  it('holul: oglinda la capatul ales, cuierul pe restul latimii, amandoua cu spatele pe perete, deasupra bancii', () => {
    for (const side of ['LEFT', 'RIGHT'] as const) {
      const config: PieceConfig3d = { ...defaultPieceConfig('ENTRYWAY'), entryway: { ...defaultPieceConfig('ENTRYWAY').entryway!, mirror: side } };
      const { boxes } = footprint(config, 'ENTRYWAY', 0, { x: 0, z: -1.7 + config.depthM / 2 });
      const by = Object.fromEntries(boxes.map((b) => [b.parte, b]));
      expect(by.cuier.z0).toBe(0);
      expect(by.oglinda.z0).toBe(0);
      expect([by.cuier.y, by.oglinda.y]).toEqual([450, 520]);
      // cap la cap, fara suprapunere
      if (side === 'LEFT') expect([by.oglinda.x0, by.oglinda.x1, by.cuier.x1]).toEqual([by.banca.x0, by.cuier.x0, by.banca.x1]);
      else expect([by.cuier.x0, by.cuier.x1, by.oglinda.x1]).toEqual([by.banca.x0, by.oglinda.x0, by.banca.x1]);
    }
  });
  it('corpul suspendat si lavoarul pe perete isi pastreaza inaltimea de montaj; cuvele stau pe corp', () => {
    const wall = { ...defaultPieceConfig('WALL_CABINET'), mountingHeightM: 1.45 };
    expect(footprint(wall, 'WALL_CABINET', 180, { x: 0, z: 1 }).boxes.map((b) => b.y)).toEqual([1450]);
    const base = defaultPieceConfig('BATHROOM_VANITY');
    const vanity: PieceConfig3d = { ...base, widthM: 1.4, heightM: 0.65, mountingHeightM: 0.25, vanity: { ...base.vanity!, basins: 'DOUBLE', mounting: 'WALL' } };
    const { boxes } = footprint(vanity, 'BATHROOM_VANITY', 0, { x: 0, z: 0 });
    expect(boxes.map((b) => [b.parte, b.y, b.x0 - 2100, b.x1 - 2100])).toEqual([
      ['corp', 250, -700, 700], ['lavoar', 250 + 510, -700, 0], ['lavoar', 250 + 510, 0, 700],
    ]);
  });
  it('piesa care nu atinge camera nu primeste loc (planificatorul ii gaseste unul); cea care doar trece prin perete il pastreaza', () => {
    const at = (x: number, z: number, rotation: StudioRotation = 0) =>
      studioSceneToQuoting(scene({ placements: [{ id: 'p', pieceId: 'k', x, z, rotation }] }), { k: piece('k', 'NIGHTSTAND') }, FIRM).pieces[0];
    const { plan, amplasari } = at(1, 0);
    const [{ latime, adancime }] = plan.cabinets;
    expect(amplasari.corp).toHaveLength(1);
    // camera de 4200 × 3400: marginea piesei exact pe perete = nu o mai atinge; cu un milimetru mai aproape, da
    const edge = 2.1 + latime / 2000, deep = 1.7 + adancime / 2000;
    expect([at(edge, 0).amplasari, at(-40, 0).amplasari, at(0, deep).amplasari]).toEqual([{}, {}, {}]);
    expect(at(edge - 0.001, 0).amplasari.corp).toHaveLength(1);
    // rotita un sfert, latimea ei e pe adancimea camerei
    expect([at(0, 1.7 + latime / 2000 - 0.001, 90).amplasari.corp?.length, at(0, 1.7 + latime / 2000, 90).amplasari.corp]).toEqual([1, undefined]);
  });
  it('o noptiera asezata = o singura bucata; piesa fara corp in biblioteca e sarita', () => {
    const r = studioSceneToQuoting(scene({ placements: [{ id: 'n1', pieceId: 'n', x: -1, z: 0, rotation: 0 }, { id: 'n2', pieceId: 'n', x: 1, z: 0, rotation: 0 }, { id: 'x', pieceId: 'lipsa', x: 0, z: 0, rotation: 0 }] }), { n: piece('n', 'NIGHTSTAND') }, FIRM);
    expect(r.pieces.map((p) => [p.placementId, p.plan.roomId, p.plan.cabinets.map((c) => c.cantitate), p.amplasari.corp.map((a) => a.x)])).toEqual([['n1', 'n1', [1], [1100]], ['n2', 'n2', [1], [3100]]]);
  });
});

describe('in proiect', () => {
  it('camera cu pereti, goluri si culori si corpurile cu loc trec prin schema ciornei', () => {
    const r = studioSceneToQuoting(scene({ placements: [{ id: 'p', pieceId: 'k', x: 0, z: 0, rotation: 270 }], openings: [{ id: 'g', wall: 'E', kind: 'WINDOW', offset: 0.2 }] }), { k: piece('k', 'DESK') }, FIRM);
    const corpuri = r.pieces.flatMap((p) => p.plan.cabinets.map((c, i) => ({ id: `c${i}`, tip: c.tip, latime: c.latime, inaltime: c.inaltime, adancime: c.adancime, cameraId: 'cam', cantitate: c.cantitate, amplasare: p.amplasari[c.parte] })));
    const draft = { camere: [{ id: 'cam', tip: 'dormitor', nume: 'Dormitor', ...r.room }], corpuri, extra: [], ajustari: {} };
    const parsed = quotingDraftSchema.safeParse(draft);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data!.camere[0]).toEqual(draft.camere[0]);
    // golul gresit sau culoarea care nu e hex sunt refuzate
    const bad = (cam: object) => quotingDraftSchema.safeParse({ ...draft, camere: [{ ...draft.camere[0], ...cam }] }).success;
    expect(bad({ goluri: [{ ...r.room.goluri![0], fel: 'GATE' }] })).toBe(false);
    expect(bad({ goluri: [{ ...r.room.goluri![0], cotaMm: -1 }] })).toBe(false);
    expect(bad({ culori: { pereti: 'red', podea: '#000000' } })).toBe(false);
  });
  it('sameRoomWalls: aceiasi pereti in alta ordine da, alta camera nu, camera fara pereti nu', () => {
    const { pereti } = studioRoomPlan(ROOM);
    expect(sameRoomWalls([...pereti].reverse(), pereti)).toBe(true);
    expect(sameRoomWalls(studioRoomPlan({ ...ROOM, widthM: 4.3 }).pereti, pereti)).toBe(false);
    expect(sameRoomWalls(undefined, pereti)).toBe(false);
    expect(sameRoomWalls([], [])).toBe(false);
  });
  it('sameRoomPlan: si inaltimea peretilor, golurile si culorile; ordinea si rotunjirea la 1 mm nu conteaza', () => {
    const openings: StudioOpening[] = [{ id: 'usa', wall: 'S', kind: 'DOOR', offset: 0.5 }, { id: 'geam', wall: 'E', kind: 'WINDOW', offset: 0 }];
    const plan = studioRoomPlan(ROOM, openings);
    const same = { pereti: [...plan.pereti].reverse().map((w) => ({ ...w, x1: w.x1 + 0.6 })), goluri: [...plan.goluri!].reverse(), culori: { ...plan.culori, pereti: plan.culori.pereti.toUpperCase() } };
    expect(sameRoomPlan(same, plan)).toBe(true);
    const others = [
      studioRoomPlan({ ...ROOM, widthM: 4.3 }, openings),
      studioRoomPlan({ ...ROOM, wallHeightM: 2.7 }, openings),
      studioRoomPlan({ ...ROOM, wallColor: 'GRI' }, openings),
      studioRoomPlan({ ...ROOM, floorColor: 'NUC:PARCHET' }, openings),
      studioRoomPlan(ROOM, [openings[0]]),
      studioRoomPlan(ROOM, [openings[0], { ...openings[1], offset: 0.3 }]),
      studioRoomPlan(ROOM, [openings[0], { ...openings[1], kind: 'WINDOW_WIDE' }]),
    ];
    expect(others.map((o) => [sameRoomPlan(o, plan), sameRoomPlan(plan, o)])).toEqual(others.map(() => [false, false]));
    expect([sameRoomPlan(null, plan), sameRoomPlan({}, {}), sameRoomPlan({ pereti: plan.pereti }, plan)]).toEqual([false, false, false]);
  });
  it('samePlacements: aceleasi locuri la 1 mm, aceeasi rotire si acelasi numar de bucati', () => {
    const at = [{ x: 1000, y: 0, z: 300, rot: 0 as const }, { x: 2000, y: 0, z: 300, rot: 0 as const }];
    expect(samePlacements(at.map((p) => ({ ...p, x: p.x + 0.9 })), at)).toBe(true);
    expect([samePlacements([{ ...at[0], x: 1002 }, at[1]], at), samePlacements([{ ...at[0], rot: 180 }, at[1]], at), samePlacements([at[0]], at), samePlacements(null, at), samePlacements([], [])]).toEqual([false, false, false, false, false]);
  });
  it('studioPiecePose: mijlocul piesei in cotele camerei, acelasi cu locul unui corp cat piesa', () => {
    const placement = { x: -1.1, z: -1.4, rotation: 90 as const };
    expect(studioPiecePose(ROOM, placement)).toEqual({ x: 1000, z: 300, rot: 90 });
    expect(studioCabinetPlacements(ROOM, placement, {})).toEqual([{ ...studioPiecePose(ROOM, placement), y: 0 }]);
  });
  it('studioDataForQuoting: doar camerele alese care au mobila si piesele lor; rezultatul trece schema Studio', () => {
    const scenes = [
      scene({ id: 'a', placements: [{ id: 'p1', pieceId: 'k1', x: 0, z: 0, rotation: 0 }] }),
      scene({ id: 'b', placements: [{ id: 'p2', pieceId: 'k2', x: 0, z: 0, rotation: 0 }] }),
      scene({ id: 'goala' }),
    ];
    const pieces = { k1: piece('k1', 'BED'), k2: piece('k2', 'TABLE'), k3: piece('k3', 'SOFA') };
    expect(STUDIO_WALL_IDS).toEqual({ N: 'A', E: 'B', S: 'C', W: 'D' });
    const one = studioDataForQuoting({ pieces, scenes }, ['a'])!;
    expect([one.scenes.map((s) => s.id), Object.keys(one.pieces), one.activeSceneId]).toEqual([['a'], ['k1'], 'a']);
    const all = studioDataForQuoting({ pieces, scenes }, ['a', 'b', 'goala'])!;
    expect([all.scenes.map((s) => s.id), Object.keys(all.pieces)]).toEqual([['a', 'b'], ['k1', 'k2']]);
    expect(studioDraftDataSchema.safeParse(all).success).toBe(true);
    expect(studioDataForQuoting({ pieces, scenes }, ['goala'])).toBeNull();
  });
});
