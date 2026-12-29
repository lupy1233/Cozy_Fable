/* OR-7a (docs/20 §OR-7a): scena 3D a proiectului. Acceptarea: fiecare piesa platita apare o data; culorile vin din catalog;
   asezarea e determinista (aceleasi pozitii la acelasi proiect, si dupa inghetare). Catalogul e cel anonimizat (D-OR-5). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildScene, markMirrors, newCabinetFromType, panelLook, placeAlongWall, planner3d, sceneCopies, SCENE_MAX_ITEMS, priceOfferV2, sampleKitchenL, sceneInputFromPriced, scenePlacements, sceneView, sceneVisuals,
  SAMPLE_KITCHEN_ROOM_ID, SCENE_CATEGORY_COLORS, SCENE_NEUTRAL_COLORS, type SceneCabinetInput, type SceneRoom,
} from '../src/index';
import { AZI } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
type AnyRec = Record<string, any>;
const DRAWING_ONLY = new Set(['LEG', 'MIRROR', 'PRODUCT', 'WORKTOP']);

const price = (draft: { camere: AnyRec[]; corpuri: AnyRec[] }) => priceOfferV2(draft as never, catalog, { today: AZI }) as unknown as AnyRec;
const sceneOf = (draft: { camere: AnyRec[]; corpuri: AnyRec[] }) => {
  const totals = price(draft);
  const input = sceneInputFromPriced(draft, totals, (c) => String(c.nume ?? c.tip));
  return { totals, input, scene: buildScene(input.rooms, input.cabinets) };
};
const itemPanels = (room: SceneRoom, cabinetId: string) => room.panels.filter((p) => room.items[p.item].cabinetId === cabinetId);
const box = (ps: { x: number; y: number; z: number; w: number; h: number; d: number }[]) => ({
  x0: Math.min(...ps.map((p) => p.x - p.w / 2)), x1: Math.max(...ps.map((p) => p.x + p.w / 2)),
  y0: Math.min(...ps.map((p) => p.y - p.h / 2)), y1: Math.max(...ps.map((p) => p.y + p.h / 2)),
  z0: Math.min(...ps.map((p) => p.z - p.d / 2)), z1: Math.max(...ps.map((p) => p.z + p.d / 2)),
});

describe('OR-7a — bucataria in L din formatul kitchen3d (cote pe pereti)', () => {
  const { totals, scene } = sceneOf(sampleKitchenL());
  const room = scene[0];

  it('o camera, doi pereti; B se lipeste la capatul cu coltul (stanga A) si porneste din colt', () => {
    expect(scene).toHaveLength(1);
    expect(room.id).toBe(SAMPLE_KITCHEN_ROOM_ID);
    expect(room.walls.map((w) => w.id)).toEqual(['A', 'B']);
    const [a, b] = room.walls;
    expect([a.x0, a.z0, a.z1]).toEqual([0, 0, 0]);
    expect(a.x1).toBe(3600);
    expect([b.x0, b.z0, b.x1]).toEqual([0, 0, 0]);
    expect(b.z1).toBe(2900);
  });

  it('fiecare piesa platita apare o data (Σ buc × cantitate = piesele din scena, pe fiecare corp)', () => {
    let total = 0;
    for (const row of totals.rezultate as AnyRec[]) {
      const paid = (row.r.panouri as AnyRec[]).filter((p) => p.l1 > 0 && p.l2 > 0 && p.buc > 0).reduce((s, p) => s + p.buc, 0) * row.q;
      const shown = itemPanels(room, row.corp.id).filter((p) => !DRAWING_ONLY.has(p.role)).length;
      expect([row.corp.id, shown]).toEqual([row.corp.id, paid]);
      total += paid;
    }
    expect(total).toBeGreaterThan(100);
    expect(room.items).toHaveLength((totals.rezultate as AnyRec[]).length);
  });

  it('cotele din cerere: corpul B1 la 900 mm de colt pe peretele din stanga, cu fata spre interior', () => {
    const b1 = room.items.find((it) => it.cabinetId === 'k-b1')!;
    expect(b1.placement.rot).toBe(90);
    expect(b1.placement.z).toBe(900 + 300);
    expect(b1.placement.x).toBe(280);
    const bx = box(itemPanels(room, 'k-b1'));
    expect(bx.z0).toBeCloseTo(900, 0);
    expect(bx.z1).toBeCloseTo(1500, 0);
    expect(bx.x0).toBeGreaterThanOrEqual(-0.5);
  });

  it('coltul cu brate inegale (1000 pe A, 900 pe B) e oglindit: bratul merge pe peretele din stanga, spre fata', () => {
    const c = room.items.find((it) => it.cabinetId === 'k-a1')!;
    expect(c.placement.mirror).toBe(true);
    // carcasa (fronturile coltului sunt aproximative in layoutFromResult, approximate: true)
    const bx = box(itemPanels(room, 'k-a1').filter((p) => !['DOOR', 'PLINTH'].includes(p.role)));
    expect(room.items.find((it) => it.cabinetId === 'k-a1')!.approximate).toBe(true);
    expect(bx.x0).toBeGreaterThanOrEqual(-0.5);       // nimic in spatele peretelui din stanga
    expect(bx.x1).toBeLessThanOrEqual(1000.5);       // nu intra in chiuveta
    expect(bx.z1).toBeGreaterThan(560 + 100);        // bratul iese spre fata, de-a lungul peretelui B
    // corpurile peretelui B incep dupa brat (900): nu se suprapun cu el pe randul de jos
    const b1 = box(itemPanels(room, 'k-b1'));
    expect(b1.z0).toBeGreaterThanOrEqual(bx.z1 - 1);
  });

  it('suspendatele stau la montajul din cerere; frontul frigiderului sta in fata coloanei, nu in ea', () => {
    const a7 = box(itemPanels(room, 'k-a7'));
    expect(a7.y0).toBeGreaterThanOrEqual(1450 - 1);
    const hood = box(itemPanels(room, 'k-a9'));
    expect(hood.y0).toBeGreaterThanOrEqual(1810 - 1);
    const col = box(itemPanels(room, 'k-a5').filter((p) => p.role !== 'DOOR'));
    const front = box(itemPanels(room, 'k-a6'));
    expect(front.z0).toBeGreaterThanOrEqual(col.z1 - 30);
    expect(front.x0).toBeGreaterThanOrEqual(3000 - 1);
    const dw = box(itemPanels(room, 'k-a3'));
    expect(dw.z1).toBeGreaterThan(500);   // frontul masinii de vase e in linia fronturilor, nu lipit de perete
  });

  it('e determinista si inghetarea pastreaza locurile (amplasare + pereti scrisi in date dau aceeasi scena)', () => {
    const again = sceneOf(sampleKitchenL()).scene;
    expect(again).toEqual(scene);
    const { cabinets, walls } = scenePlacements(scene);
    const frozen = sampleKitchenL();
    frozen.corpuri = frozen.corpuri.map((c) => ({ ...c, amplasare: cabinets.get(String(c.id)) }));
    frozen.camere = frozen.camere.map((c) => ({ ...c, pereti: walls.get(String(c.id)) }));
    const back = sceneOf(frozen).scene[0];
    expect(back.panels).toEqual(room.panels);
    expect(back.walls).toEqual(room.walls);
  });
});

describe('OR-7a — asezarea automata (corpuri fara pereti, camerele proiectului)', () => {
  it('un singur perete, in ordinea listei; suspendatele au randul lor; coloana ocupa ambele randuri', () => {
    expect(placeAlongWall([
      { width: 600, row: 'base', xMm: null, mountMm: null },
      { width: 800, row: 'wall', xMm: null, mountMm: null },
      { width: 600, row: 'tall', xMm: null, mountMm: null },
      { width: 400, row: 'wall', xMm: null, mountMm: 1500 },
    ])).toEqual([{ x0: 0, y0: 0 }, { x0: 0, y0: 1450 }, { x0: 800, y0: 0 }, { x0: 1400, y0: 1500 }]);
  });

  it('bucataria fara pozitii: un perete, nicio suprapunere pe randul de jos', () => {
    const { scene } = sceneOf(sampleKitchenL({ withPositions: false }));
    const room = scene[0];
    expect(room.walls.map((w) => w.id)).toEqual(['~']);
    const base = room.items.filter((it) => it.placement.y === 0).map((it) => box(itemPanels(room, it.cabinetId).filter((p) => p.role !== 'PLINTH')));
    const thin = new Set(['k-a3', 'k-a6']);
    const solid = room.items.filter((it) => it.placement.y === 0 && !thin.has(it.cabinetId)).map((it) => box(itemPanels(room, it.cabinetId).filter((p) => p.role === 'SIDE')));
    solid.sort((a, b) => a.x0 - b.x0);
    for (let i = 1; i < solid.length; i++) expect(solid[i].x0).toBeGreaterThanOrEqual(solid[i - 1].x1 - 1);
    expect(base.length).toBeGreaterThan(5);
  });

  it('cantitatea 2 = doua bucati alaturate, cu piesele de doua ori; piesa fara corp sta libera, in fata', () => {
    const draft = {
      camere: [{ id: 'r1', tip: 'living', nume: 'Living' }],
      corpuri: [
        { id: 'c1', cameraId: 'r1', tip: 'buc_baza', latime: 600, inaltime: 742, adancime: 560, usi: 1, sertare: 0, polite: 1, cantitate: 2 },
        { id: 'm1', cameraId: 'r1', tip: 'mob_masa', latime: 1400, inaltime: 750, adancime: 800, usi: 0, sertare: 0, polite: 0, cantitate: 1 },
      ],
    };
    const { totals, scene } = sceneOf(draft);
    const room = scene[0];
    const copies = room.items.filter((it) => it.cabinetId === 'c1');
    expect(copies.map((c) => c.copy)).toEqual([0, 1]);
    expect(copies[1].placement.x - copies[0].placement.x).toBe(600);
    const row = (totals.rezultate as AnyRec[]).find((r) => r.corp.id === 'c1')!;
    const paid = (row.r.panouri as AnyRec[]).filter((p) => p.l1 > 0 && p.l2 > 0 && p.buc > 0).reduce((s, p) => s + p.buc, 0);
    expect(itemPanels(room, 'c1').length).toBe(paid * 2);
    const table = room.items.find((it) => it.cabinetId === 'm1');
    expect(table).toBeDefined();
    expect(box(itemPanels(room, 'm1')).z0).toBeGreaterThan(560);
  });

  it('revizie: bucataria in U (colt la ambele capete ale peretelui A): coltul stang e oglindit, peretele C porneste dupa bratul coltului drept', () => {
    const base = sampleKitchenL();
    const a1 = base.corpuri.find((c) => c.id === 'k-a1')!;
    const b1 = base.corpuri.find((c) => c.id === 'k-b1')!;
    const draft = {
      camere: base.camere,
      corpuri: [
        ...base.corpuri.filter((c) => c.id !== 'k-fr' && c.id !== 'k-frf'),
        { ...a1, id: 'k-ar', sursa: { ...(a1.sursa as AnyRec), pozitie: { perete: 'A', ordine: 50, cotaMm: 3000 } } },
        { ...b1, id: 'k-c1', sursa: { ...(b1.sursa as AnyRec), pozitie: { perete: 'C', ordine: 0 } } },
      ],
    };
    const { scene } = sceneOf(draft);
    const room = scene[0];
    expect(room.walls.map((w) => w.id)).toEqual(['A', 'B', 'C']);
    const left = room.items.find((it) => it.cabinetId === 'k-a1')!;
    const right = room.items.find((it) => it.cabinetId === 'k-ar')!;
    expect(left.placement.mirror).toBe(true);
    expect(right.placement.mirror).toBeUndefined();
    // bratul coltului stang ramane langa peretele din stanga (nu iese spre mijlocul camerei)
    const lb = box(itemPanels(room, 'k-a1').filter((p) => !['DOOR', 'PLINTH'].includes(p.role)));
    expect(lb.x1).toBeLessThanOrEqual(1000.5);
    // peretele C e la capatul drept, corpul lui porneste dupa bratul coltului drept
    const c = room.walls.find((w) => w.id === 'C')!;
    expect(c.x0).toBe(room.walls[0].x1);
    const rb = box(itemPanels(room, 'k-ar').filter((p) => !['DOOR', 'PLINTH'].includes(p.role)));
    expect(box(itemPanels(room, 'k-c1')).z0).toBeGreaterThanOrEqual(rb.z1 - 0.5);
  });

  it('revizie: cantitati uriase nu blocheaza scena (cel mult SCENE_MAX_ITEMS bucati, camera marcata aproximativa)', () => {
    const panel = { role: 'SIDE', mat: 'corp', materialId: null, x: 0, y: 350, z: 0, w: 18, h: 700, d: 500 };
    const cabs: SceneCabinetInput[] = Array.from({ length: 300 }, (_, i) => ({ id: `c${i}`, name: 'C', roomId: 'r1', quantity: 1000, row: 'base', layout: { width: 500, height: 700, depth: 500, panels: [panel] } }));
    cabs.push({ id: 'mic', name: 'M', roomId: 'r1', quantity: 2, row: 'base', layout: { width: 500, height: 700, depth: 500, panels: [panel] } });
    const t0 = performance.now();
    const scene = buildScene([{ id: 'r1', name: 'R' }], cabs);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(scene[0].items.length).toBeLessThanOrEqual(SCENE_MAX_ITEMS);
    expect(scene[0].items.filter((it) => it.cabinetId === 'mic')).toHaveLength(2);
    expect(scene[0].approximate).toBe(true);
    // sub limita: toate bucatile, ca pana acum
    expect(sceneCopies(cabs.slice(0, 1)).get('c0')).toBe(1000);
  });

  it('revizie: un singur colt care ocupa tot peretele A = colt in dreapta (peretele B dupa brat); coltul suspendat fara colt jos nu se oglindeste', () => {
    const arm = (x0: number) => ({ role: 'SIDE', mat: 'corp', materialId: null, x: x0, y: 360, z: 170, w: 18, h: 720, d: 900 });
    const corner: SceneCabinetInput = { id: 'k', name: 'K', roomId: 'r1', quantity: 1, row: 'base', corner: true, pozitie: { perete: 'A', ordine: 0 }, layout: { width: 1000, height: 720, depth: 560, panels: [arm(491)] } };
    const b: SceneCabinetInput = { id: 'b', name: 'B', roomId: 'r1', quantity: 1, row: 'base', pozitie: { perete: 'B', ordine: 0 }, layout: { width: 600, height: 720, depth: 560, panels: [{ ...arm(0), z: 0, d: 560 }] } };
    const [room] = buildScene([{ id: 'r1', name: 'R' }], [corner, b]);
    expect(room.items.find((it) => it.cabinetId === 'k')!.placement.mirror).toBeUndefined();
    const wb = room.walls.find((w) => w.id === 'B')!;
    expect(wb.x0).toBe(1000);
    expect(room.items.find((it) => it.cabinetId === 'b')!.placement.z).toBeGreaterThan(620 + 300 - 1);
    // coltul suspendat la stanga, fara colt jos: peretele B in dreapta, suspendatul neoglindit
    const w1: SceneCabinetInput = { ...corner, id: 'w', row: 'wall', pozitie: { perete: 'A', ordine: 0 } };
    const base2: SceneCabinetInput = { ...b, id: 'b2', pozitie: { perete: 'A', ordine: 1, cotaMm: 0 } };
    const [r2] = buildScene([{ id: 'r1', name: 'R' }], [w1, base2, { ...base2, id: 'b3', pozitie: { perete: 'A', ordine: 2, cotaMm: 600 } }, b]);
    expect(r2.items.find((it) => it.cabinetId === 'w')!.placement.mirror).toBeUndefined();
  });

  it('corpurile fara camera stau intr-o camera separata (ca „Alte corpuri” din desene)', () => {
    const c: SceneCabinetInput = { id: 'x', name: 'X', roomId: 'nu-exista', quantity: 1, row: 'base', layout: { width: 500, height: 700, depth: 500, panels: [{ role: 'SIDE', mat: 'corp', materialId: null, x: 0, y: 350, z: 0, w: 18, h: 700, d: 500 }] } };
    const scene = buildScene([{ id: 'r1', name: 'R' }], [c]);
    expect(scene.map((r) => r.id)).toEqual(['']);
  });
});

describe('OR-7a — culoarea, textura (fibra) si luciul din catalog; modul pe categorii', () => {
  const visuals = sceneVisuals([
    { id: 'pal-alb', group: 'SHEET', colorHex: '#F2F0EA', gloss: 'MATTE', grain: 'NONE' },
    { id: 'pal-stejar', group: 'SHEET', colorHex: '#a67c52', gloss: 'SATIN', grain: 'LENGTH' },
    { id: 'mdf-lucios', group: 'MDF_FINISHED', colorHex: '#123', gloss: 'GLOSS', grain: null },
    { id: 'fara-culoare', group: 'SHEET', colorHex: null, gloss: null, grain: null },
    { id: 'gresit', group: 'SHEET', colorHex: 'rosu', gloss: 'X', grain: null },
  ]);

  it('culoarea, luciul si fibra vin din randul de catalog', () => {
    expect(panelLook({ mat: 'corp', role: 'SIDE', materialId: 'pal-stejar' }, visuals)).toEqual({ color: '#a67c52', gloss: 'SATIN', grain: true, kind: 'PAL', fromCatalog: true });
    expect(panelLook({ mat: 'front', role: 'DOOR', materialId: 'mdf-lucios' }, visuals)).toEqual({ color: '#112233', gloss: 'GLOSS', grain: false, kind: 'MDF', fromCatalog: true });
    expect(panelLook({ mat: 'corp', role: 'SIDE', materialId: 'pal-alb' }, visuals).color).toBe('#f2f0ea');
  });

  it('fara culoare in catalog: culoarea neutra a categoriei, marcata „nu din catalog”', () => {
    expect(panelLook({ mat: 'corp', role: 'SIDE', materialId: 'fara-culoare' }, visuals)).toMatchObject({ color: SCENE_NEUTRAL_COLORS.PAL, fromCatalog: false });
    expect(panelLook({ mat: 'corp', role: 'SIDE', materialId: 'gresit' }, visuals)).toMatchObject({ color: SCENE_NEUTRAL_COLORS.PAL, gloss: 'MATTE', fromCatalog: false });
    expect(panelLook({ mat: 'front', role: 'DOOR', materialId: 'necunoscut' }, visuals).fromCatalog).toBe(false);
  });

  it('oglinda e argintie si opaca, sticla vitrinei ramane sticla; pe categorii amandoua stau la sticla', () => {
    const at = { x: 0, y: 0, z: 0, w: 1, h: 1, d: 1 }, door = { role: 'DOOR', mat: 'sticla', materialId: 'geam', ...at }, side = { role: 'SIDE', mat: 'corp', materialId: null, ...at }, glass = { role: 'MIRROR', mat: 'sticla', materialId: null, ...at };
    const flags = (tip: string, list: (typeof door | typeof side)[]) => markMirrors(tip, list).map((p) => p.mirrorGlass ?? false);
    expect([flags('bai_oglinda', [door, side]), flags('liv_vitrina', [door, side]), flags('mob_oglinda', [glass, side])]).toEqual([[true, false], [false, false], [true, false]]);
    const [mirror] = markMirrors('bai_oglinda', [door]), own = { geam: { color: '#cfe3ee', gloss: null, grain: false, kind: 'GLASS' as const } };
    expect(panelLook(mirror, own)).toMatchObject({ kind: 'GLASS', gloss: 'GLOSS', mirrorGlass: true, fromCatalog: false });
    expect(panelLook(door, own)).toEqual({ color: '#cfe3ee', gloss: 'GLOSS', grain: false, kind: 'GLASS', fromCatalog: true });
    expect(panelLook(mirror, own, true)).toEqual(panelLook(door, own, true));
  });

  it('modul pe categorii: PAL / MDF / sticla / spate / blat, ca etichetele listei', () => {
    expect(panelLook({ mat: 'front', role: 'DOOR', materialId: 'mdf-lucios' }, visuals, true).color).toBe(SCENE_CATEGORY_COLORS.MDF);
    expect(panelLook({ mat: 'corp', role: 'SIDE', materialId: 'pal-alb' }, visuals, true).color).toBe(SCENE_CATEGORY_COLORS.PAL);
    expect(panelLook({ mat: 'sticla', role: 'DOOR', materialId: null }, visuals, true).kind).toBe('GLASS');
    expect(panelLook({ mat: 'pfl', role: 'BACK', materialId: null }, visuals, true).kind).toBe('BACK');
    expect(panelLook({ mat: 'blat', role: 'WORKTOP', materialId: null }, visuals, true).kind).toBe('WORKTOP');
    expect(new Set(Object.values(SCENE_CATEGORY_COLORS)).size).toBe(Object.keys(SCENE_CATEGORY_COLORS).length);
  });
});

describe('camera desenata de client in Studio: golurile si culorile', () => {
  const pereti = [
    { id: 'A', x0: 0, z0: 0, x1: 4000, z1: 0, heightMm: 2600 }, { id: 'B', x0: 4000, z0: 0, x1: 4000, z1: 3000, heightMm: 2600 },
    { id: 'C', x0: 4000, z0: 3000, x1: 0, z1: 3000, heightMm: 2600 }, { id: 'D', x0: 0, z0: 3000, x1: 0, z1: 0, heightMm: 2600 },
  ];
  const usa = { id: 'g1', perete: 'C', fel: 'DOOR', cotaMm: 300, latimeMm: 900, inaltimeMm: 2050, parapetMm: 0 };
  const geam = { id: 'g2', perete: 'B', fel: 'WINDOW', cotaMm: 900, latimeMm: 1200, inaltimeMm: 1300, parapetMm: 900 };
  const corp = (id: string, over: AnyRec = {}) => ({ id, tip: 'dor_comoda', cameraId: 'r', nume: id, latime: 1000, inaltime: 800, adancime: 450, sertare: 3, cantitate: 1, palId: catalog.pal[0].id, optiuni: {}, ...over });
  const draft = (cam: AnyRec, corpuri: AnyRec[]) => ({ camere: [{ id: 'r', tip: 'dormitor', nume: 'Dormitor', ...cam }], corpuri });
  const asezat = { amplasare: [{ x: 500, y: 0, z: 225, rot: 0 }] };

  it('trec prin scena si prin vedere (peretele = index), camera fara ele nu are campurile', () => {
    const { scene } = sceneOf(draft({ pereti, goluri: [usa, geam], culori: { pereti: '#B3C0AF', podea: '#8a6544' } }, [corp('k', asezat)]));
    expect(scene[0].openings).toEqual([
      { wall: 'C', kind: 'DOOR', offset: 300, width: 900, height: 2050, sill: 0 },
      { wall: 'B', kind: 'WINDOW', offset: 900, width: 1200, height: 1300, sill: 900 },
    ]);
    expect(scene[0].colors).toEqual({ wall: '#b3c0af', floor: '#8a6544' });
    const [room] = sceneView(scene, {}).rooms;
    expect(room.openings).toEqual([{ w: 2, kind: 'DOOR', offset: 300, width: 900, height: 2050, sill: 0 }, { w: 1, kind: 'WINDOW', offset: 900, width: 1200, height: 1300, sill: 900 }]);
    expect(room.colors).toEqual({ wall: '#b3c0af', floor: '#8a6544' });
    const tiled = sceneOf(draft({ pereti, culori: { pereti: '#b3c0af', podea: '#8a6544', model: 'GRESIE' } }, [corp('k', asezat)])).scene;
    expect(sceneView(tiled, {}).rooms[0].colors).toEqual({ wall: '#b3c0af', floor: '#8a6544', pattern: 'GRESIE' });
    const plain = sceneOf(draft({ pereti }, [corp('k', asezat)])).scene;
    for (const r of [plain[0], sceneView(plain, {}).rooms[0]]) expect(Object.keys(r).filter((k) => k === 'openings' || k === 'colors')).toEqual([]);
    // geometria corpurilor si a peretilor nu depinde de goluri
    expect({ ...scene[0], openings: undefined, colors: undefined }).toEqual({ ...plain[0], openings: undefined, colors: undefined });
  });

  it('golul de pe un perete care nu mai exista sau care nu mai incape nu se deseneaza; datele gresite se ignora', () => {
    const { scene } = sceneOf(draft({
      pereti: pereti.filter((w) => w.id !== 'D').map((w) => (w.id === 'B' ? { ...w, z1: 2000 } : w)),
      goluri: [usa, geam, { ...usa, perete: 'D' }, { ...usa, fel: 'GATE' }, { ...usa, latimeMm: 'x' }, { ...geam, perete: 'A', parapetMm: 1400 }],
      culori: { pereti: 'red', podea: '#8a6544' },
    }, [corp('k', asezat)]));
    expect(scene[0].openings!.map((o) => [o.wall, o.kind])).toEqual([['C', 'DOOR']]);
    expect(scene[0].colors).toBeUndefined();
  });

  it('corpul adaugat din lista (inca neasezat) nu pune alt perete peste cel din spate al clientului', () => {
    const cam = { pereti, goluri: [geam], culori: { pereti: '#b3c0af', podea: '#8a6544' } };
    const { scene } = sceneOf(draft(cam, [corp('k', asezat), corp('nou')]));
    expect(scene[0].walls.map((w) => w.id).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(scene[0].items.map((it) => it.cabinetId)).toEqual(['k', 'nou']);
    // fara camera clientului: ca inainte, sirul are peretele lui
    expect(sceneOf(draft({ pereti }, [corp('k', asezat), corp('nou')])).scene[0].walls.map((w) => w.id).sort()).toEqual(['A', 'B', 'C', 'D', '~']);
  });

  it('inghetarea (locurile si peretii scrisi din scena) da aceeasi camera, cu golurile si culorile ei', () => {
    const cam = { pereti, goluri: [usa, geam], culori: { pereti: '#b3c0af', podea: '#8a6544' } };
    const d = draft(cam, [corp('k', asezat), corp('nou')]);
    const { scene } = sceneOf(d);
    const { cabinets, walls } = scenePlacements(scene);
    const frozen = { camere: [{ ...d.camere[0], pereti: walls.get('r') }], corpuri: d.corpuri.map((c) => ({ ...c, amplasare: cabinets.get(c.id) })) };
    const again = sceneOf(frozen).scene;
    expect(again[0].openings).toEqual(scene[0].openings);
    expect(again[0].colors).toEqual(scene[0].colors);
    expect(again[0].panels).toEqual(scene[0].panels);
    expect(again[0].walls).toEqual(expect.arrayContaining(scene[0].walls));
  });
});

describe('lista clientului: marimea din oferta si corpurile prinse pe perete', () => {
  const unit = (id: string, tip: string, over: AnyRec = {}): AnyRec => { const c = newCabinetFromType(tip, id, 'r') as AnyRec; return { ...c, nume: id, palId: catalog.pal[0].id, ...over, optiuni: { ...c.optiuni, ...over.optiuni } }; };
  const units = [
    unit('pat', 'mob_pat', { latime: 1730, inaltime: 1000, adancime: 2200 }),
    unit('polite inguste', 'dre_modul_polite', { latime: 400, inaltime: 2300, adancime: 600 }),
    unit('coloana', 'buc_coloana', { latime: 600, inaltime: 2140, adancime: 560, optiuni: { lateralaVazutaSt: true, lateralaVazutaDr: true } }),
    unit('baza cu umplere', 'buc_baza', { latime: 600, inaltime: 742, adancime: 560, optiuni: { umplereDr: 50 } }),
    unit('colt', 'buc_colt'),
    unit('masca', 'bai_masca_suspendata', { latime: 1000, inaltime: 510, adancime: 500, sursa: { pozitie: { perete: 'B', ordine: 0, inaltimeMontajMm: 200 } } }),
    unit('pereche', 'buc_suspendat', { cantitate: 2 }),
  ];
  const draft = { camere: [{ id: 'r', tip: 'altul', nume: 'Camera' }], corpuri: units };
  const { scene, totals } = sceneOf(draft), [room] = sceneView(scene, {}).rooms;
  const said = (name: string) => room.items.filter((it) => it.name === name);

  it('marimea fiecarui corp e cea din calcul, oricum ar fi asezat sau intors; coltul are doua latimi, deci lipseste', () => {
    for (const row of totals.rezultate as AnyRec[]) for (const it of said(row.corp.id)) expect([it.name, it.size]).toEqual([it.name, row.corp.id === 'colt' ? undefined : [row.r.W, row.r.H, row.r.D].map(Math.round)]);
    expect(said('pat')[0].size).toEqual([1730, 1000, 2200]);
    expect(said('polite inguste')[0].size).toEqual([400, 2300, 600]);
    expect(said('coloana')[0].size).toEqual([600, 2140, 560]);
    expect(said('baza cu umplere')[0].size).toEqual([600, 742, 560]);
    expect('size' in said('colt')[0]).toBe(false);
  });

  it('corpul prins pe perete e insemnat si la 200 mm de podea; cele de pe podea nu', () => {
    expect(room.items.filter((it) => it.hung).map((it) => it.name)).toEqual(['masca', 'pereche', 'pereche']);
    expect(room.items.every((it) => it.hung === true || !('hung' in it))).toBe(true);
  });
});

describe('panourile fara corp si capatul bratului, in camera', () => {
  const unit = (id: string, tip: string, ordine: number, over: AnyRec = {}, perete = 'A'): AnyRec => { const c = newCabinetFromType(tip, id, 'r') as AnyRec; return { ...c, nume: id, palId: catalog.pal[0].id, sursa: { pozitie: { perete, ordine } }, ...over, optiuni: { ...c.optiuni, ...over.optiuni } }; };
  const camere = [{ id: 'r', tip: 'bucatarie', nume: 'Bucătărie' }];

  it('umplerea si panoul de capat de sine statatoare isi tin locul din sir, in linia fronturilor, nu in corpurile vecine', () => {
    const { scene } = sceneOf({ camere, corpuri: [
      unit('b1', 'buc_baza', 0, { latime: 600 }), unit('umplere', 'panou_umplere', 1, { latime: 60, inaltime: 742 }), unit('b2', 'buc_baza', 2, { latime: 600 }), unit('capat', 'panou_capat', 3, { latime: 580, inaltime: 742 }),
    ] });
    const at = (id: string) => { const b = box(itemPanels(scene[0], id)); return [b.x0, b.x1, b.z0, b.z1]; };
    expect(at('umplere')).toEqual([600, 660, 542, 560]);
    expect(at('capat')).toEqual([1260, 1840, 542, 560]);
  });

  it('vecinul de pe peretele al doilea incepe chiar de la capatul bratului, cu sau fara panou la capat; nimic nu se suprapune in planificator', () => {
    for (const optiuni of [{}, { lateralaVazutaDr: true }, { umplereDr: 40 }]) for (const first of ['b1', 'colt']) {
      const draft = { camere, corpuri: [unit('colt', 'buc_colt', 1, { latime: 1000, latime2: 900, optiuni }), unit('b1', 'buc_baza', first === 'b1' ? 0 : 2), unit('b2', 'buc_baza', 0, {}, 'B')] };
      const { scene, input } = sceneOf(draft), room = scene[0], side = box(itemPanels(room, 'colt').filter((p) => p.role === 'SIDE'));
      expect([side.z1, box(itemPanels(room, 'b2').filter((p) => p.role === 'SIDE')).z0]).toEqual([900, 900]);
      expect([...planner3d.overlappingKeys(planner3d.plannerRoom(room, input.cabinets, draft))]).toEqual([]);
    }
  });

  it('coltul cu blat: blaturile se ating pe amandoi peretii; vecinul asezat inainte de 2026-12-28, la 896, nu apare suprapus in planificator', () => {
    const blat = { blatId: catalog.blaturi[0].id, latime: 600, optiuni: { subBlat: true } };
    const draft = { camere, corpuri: [unit('b1', 'buc_baza', 0, blat), unit('colt', 'buc_colt', 1, { ...blat, latime: 1000, latime2: 900 }), unit('b2', 'buc_baza', 0, blat, 'B')] };
    const { scene, input } = sceneOf(draft), room = scene[0];
    const tops = (id: string) => itemPanels(room, id).filter((p) => p.role === 'WORKTOP').map((p) => { const b = box([p]); return [b.x0, b.x1, b.z0, b.z1]; });
    expect(['b1', 'colt', 'b2'].map(tops)).toEqual([[[0, 600, 0, 580]], [[600, 1600, 0, 580], [1020, 1600, 580, 900]], [[1020, 1600, 900, 1500]]]);
    const pr = planner3d.plannerRoom(room, input.cabinets, draft), b2 = pr.items.find((i) => i.cabinetId === 'b2')!;
    const before = planner3d.withPlacements(pr, new Map([[b2.key, { ...b2.placement, z: b2.placement.z - 4 }]]));
    expect(before.items.find((i) => i.key === b2.key)!.box.minZ).toBe(896);
    expect([...planner3d.overlappingKeys(before)]).toEqual([]);
  });
});
