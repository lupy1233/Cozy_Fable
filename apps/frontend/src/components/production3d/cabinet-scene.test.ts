import { production } from '@marketplace/pricing';
import { Matrix4, Plane, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { M } from './board-geometry';
import { CabinetScene, type SceneLook } from './cabinet-scene';
import { GROUP_COLORS, legendFor } from './legend';
import { boresOf, highlighted, matesOf } from './mates';
import { isOccluded, pickBoard } from './picking';
import { explodeOffset, explodeStep, motionMatrix } from './pose';
import { sampleModel } from './sample-model';
import { buildViewerModel, type ViewerBoard, type ViewerModel } from './viewer-model';

const model = sampleModel();
const byType = (type: string): ViewerModel => buildViewerModel(model, model.cabinets.find((c) => c.type === type)!.id)!;
const all = model.cabinets.map((c) => buildViewerModel(model, c.id)!);
/* aceleasi corpuri, cu toate gaurile pornite din regulile firmei */
const full = sampleModel(true), drilled = full.cabinets.map((c) => buildViewerModel(full, c.id)!);
const LOOK: SceneLook = { mode: 'MATERIAL', selectedPartId: null, hoveredPartId: null, isolate: false, hidden: new Set() };

const shifted = (b: ViewerBoard, v: ViewerModel, t: number) => {
  const o = explodeOffset(explodeStep(b, v), t);
  return { min: b.box.min.map((x, i) => x + o[i]), max: b.box.max.map((x, i) => x + o[i]) };
};
/* cat intra una in alta (mm); 0 = se ating sau sunt departe */
const overlap = (a: { min: number[]; max: number[] }, b: { min: number[]; max: number[] }) => Math.max(0, Math.min(...[0, 1, 2].map((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]))));

describe('production3d — desfacerea', () => {
  it('la 0 nimic nu se misca; directiile sunt cele de montaj', () => {
    const v = byType('buc_baza');
    const move = (kind: string, position?: string) => explodeStep(v.boards.find((b) => b.part.kind === kind && (!position || b.part.position === position))!, v).move;
    for (const b of v.boards) expect(explodeOffset(explodeStep(b, v), 0).map(Math.abs)).toEqual([0, 0, 0]);
    expect(move('SIDE', 'LEFT')[0]).toBeLessThan(-100);
    expect(move('SIDE', 'RIGHT')[0]).toBeGreaterThan(100);
    expect(move('TOP')[1]).toBeGreaterThan(50);
    expect(move('BOTTOM')[1]).toBeLessThan(-50);
    expect(move('BACK_PANEL')[2]).toBeLessThan(-50);
    expect(move('DOOR')[2]).toBeGreaterThan(v.cabinet.D);
    expect(move('SHELF')).toEqual([0, 0, v.cabinet.D / 2]);
  });

  it('sertarul iese intai intreg, apoi se desface', () => {
    const v = byType('buc_sertare'), own = v.boards.filter((b) => b.drawer === 0);
    expect(own.length).toBe(6);
    const half = own.map((b) => explodeOffset(explodeStep(b, v), 0.45));
    for (const o of half) expect(o).toEqual(half[0]);
    const full = own.map((b) => explodeOffset(explodeStep(b, v), 1));
    expect(new Set(full.map((o) => o.map(Math.round).join())).size).toBeGreaterThanOrEqual(5);
  });

  it('piesele desfacute nu intra una in alta mai mult decat la corpul montat, la niciun corp', () => {
    for (const v of all) {
      if (v.cabinet.support === 'CUT_ONLY') continue;
      for (const t of [0.35, 0.7, 1]) {
        const boxes = v.boards.map((b) => shifted(b, v, t));
        v.boards.forEach((a, i) => v.boards.forEach((b, j) => {
          if (j <= i) return;
          const before = overlap(a.box, b.box);
          if (before > 0.5) return; // se ating deja la montaj (coltul are polite orientative)
          if (overlap(boxes[i], boxes[j]) > 1) throw new Error(`${v.cabinet.no} ${v.cabinet.type} t=${t}: ${a.part.name} / ${b.part.name}: ${overlap(boxes[i], boxes[j])}`);
        }));
      }
    }
  });
});

describe('production3d — deschiderea', () => {
  it('usa se roteste in jurul balamalelor si iese in fata corpului', () => {
    const v = byType('buc_baza'), m = v.motions[0], door = v.boards[m.boards[0]];
    const hinge = new Vector3(m.pivot[0] * M, 0.3, m.pivot[2] * M), far = new Vector3((m.pivot[0] < 0 ? door.box.max[0] : door.box.min[0]) * M, 0.3, m.pivot[2] * M);
    const at = motionMatrix(m, 1);
    expect(hinge.clone().applyMatrix4(at).distanceTo(hinge)).toBeLessThan(1e-9);
    expect(far.clone().applyMatrix4(at).z).toBeGreaterThan(0.6);
    expect(motionMatrix(m, 0).equals(new Matrix4())).toBe(true);
  });
  it('„Deschide tot”: sertarele coloanei ies in trepte, din usile glisante doar una', () => {
    const shares = byType('buc_sertare').motions.map((m) => m.share).sort();
    expect(shares[0]).toBeGreaterThan(0.2);
    expect(shares[shares.length - 1]).toBe(1);
    expect(new Set(shares).size).toBe(4);
    expect(byType('dor_dulap_glisant').motions.map((m) => m.share)).toEqual([1, 0]);
  });
});

describe('production3d — imbinarile si legenda', () => {
  it('fiecare gaura din muchie (bolt, confirmat, diblu) are pereche in placa vecina', () => {
    for (const v of [...all, ...drilled]) {
      const bores = boresOf(v), edges = bores.filter((b) => ['CAM_BOLT_EDGE', 'CONFIRMAT_EDGE', 'DOWEL_EDGE'].includes(b.hole.purpose));
      const joints = matesOf(v, bores).filter((m) => edges.some((e) => e.board.index === m.b.board));
      expect(joints.length).toBeGreaterThanOrEqual(edges.length);
    }
  });
  it('evidentierea unei imbinari aduce si gaura din placa vecina, la toate exemplarele', () => {
    const v = byType('buc_suspendat'), bores = boresOf(v);
    const cam = bores.find((b) => b.hole.purpose === 'CAM')!;
    const seen = highlighted(bores, { partId: cam.board.part.id, jointId: cam.hole.jointId });
    expect(seen.map((b) => b.hole.purpose).sort()).toEqual(['CAM', 'CAM_BOLT_EDGE', 'CAM_BOLT_FACE']);
    const pins = highlighted(bores, { partId: v.parts.find((p) => p.kind === 'SIDE')!.id, purpose: 'SHELF_PIN' });
    expect(pins.length).toBeGreaterThan(3);
  });
  it('legenda numara gaurile si piesele, cu locurile orientative; culorile sunt toate diferite', () => {
    const v = byType('buc_baza'), entries = legendFor(v), get = (id: string) => entries.find((e) => e.id === id);
    const holes = v.boards.reduce((s, b) => s + b.part.ops.length, 0);
    expect(entries.reduce((s, e) => s + e.bores, 0)).toBe(holes);
    expect(get('CAM')).toMatchObject({ pieces: 8, indicative: 0, bores: 24 });
    expect(get('LEG')).toMatchObject({ bores: 0, pieces: 4, indicative: 4 });
    /* cu gaurile pornite, aceeasi feronerie nu mai e orientativa */
    const same = drilled.find((d) => d.cabinet.no === v.cabinet.no)!, on = legendFor(same);
    for (const id of ['LEG', 'HANDLE', 'DOWEL'] as const) expect(on.find((e) => e.id === id), id).toMatchObject({ indicative: 0 });
    expect(on.find((e) => e.id === 'LEG')!.bores).toBeGreaterThan(0);
    expect(new Set(Object.values(GROUP_COLORS)).size).toBe(Object.keys(GROUP_COLORS).length);
  });
});

describe('production3d — scena', { timeout: 60_000 }, () => {
  it('se construieste pentru toate corpurile, isi schimba infatisarea si se elibereaza', () => {
    for (const v of all) {
      const s = new CabinetScene(v);
      const size = s.bounds.getSize(new Vector3());
      expect(size.x / M).toBeGreaterThan(v.cabinet.W - 6);
      for (const mode of ['MATERIAL', 'MACHINING', 'PARTS'] as const) s.setLook({ ...LOOK, mode, selectedPartId: v.parts[0]?.id ?? null, isolate: mode === 'PARTS' });
      s.setSection(new Plane(new Vector3(-1, 0, 0), 0));
      s.setPose(1, v.motions.map(() => 1));
      /* corpul desfacut ramane pe podea */
      expect(s.bounds.min.y).toBeGreaterThan(-0.002);
      s.setHighlight({ partId: v.parts[0]?.id ?? '' });
      s.dispose();
    }
  });
  it('raza alege placa din fata; dupa deschiderea usii, ce e in spatele ei; sectiunea ascunde', () => {
    const v = byType('buc_baza'), s = new CabinetScene(v), [x, y] = [0.12, 0.5];
    const ray = () => new Ray(new Vector3(x, y, 3), new Vector3(0, 0, -1));
    expect(pickBoard(ray(), s.targets)!.board.part.kind).toBe('DOOR');
    s.setPose(0, v.motions.map(() => 1));
    expect(['BACK_PANEL', 'SHELF']).toContain(pickBoard(ray(), s.targets)!.board.part.kind);
    expect(pickBoard(ray(), s.targets, new Plane(new Vector3(-1, 0, 0), 0))).toBeNull();
    const back = v.boards.find((b) => b.part.kind === 'BACK_PANEL')!;
    s.setPose(0, v.motions.map(() => 0));
    expect(isOccluded(new Vector3(x, y, back.box.min[2] * M), new Vector3(x, y, 3), s.targets, back)).toBe(true);
    s.dispose();
  });
  it('feroneria are loc pe piesa ei: excentricul intra in fata placii, cupa in usa', () => {
    for (const v of [...all, ...drilled]) for (const h of v.hardware) {
      if (h.board < 0 || !['CAM', 'HINGE', 'SHELF_PIN', 'CAM_BOLT', 'DOWEL'].includes(h.item.kind)) continue;
      const b = v.boards[h.board], [u, w, t] = production.worldToLocal(b.frame, h.item.position);
      expect(u > 0 && u < b.part.length && w > 0 && w < b.part.width && t > -0.5 && t < b.part.thickness + 0.5).toBe(true);
    }
  });
});
