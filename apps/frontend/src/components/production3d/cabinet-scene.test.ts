import { production } from '@marketplace/pricing';
import { Group, InstancedMesh, Matrix4, Mesh, Plane, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { stepViews } from './assembly-view';
import { M } from './board-geometry';
import { CabinetScene, type SceneLook } from './cabinet-scene';
import { frontJoints, jointStrips } from './joints';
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
  it('rostul dintre doua fronturi inchise are fundul inchis la culoare; dispare cand unul se deschide si nu apare in „Prelucrari”', () => {
    let seen = 0, corners = 0;
    for (const v of all) {
      const joints = frontJoints(v.boards), strips = jointStrips(v.boards, joints);
      for (const { boards: [a, b], at, size } of strips) {
        seen += 1;
        /* usa pliata a coltului: doua foi in unghi drept, iar fundul trece in spatele celei de-a doua */
        const own = v.boards[a].box, other = v.boards[b].box, n = size.indexOf(8), folded = v.boards[a].frame.n[1] !== v.boards[b].frame.n[1], across = [0, 1, 2].find((i) => i !== n && size[i] <= (folded ? 30 : 8.01))!;
        if (folded) corners += 1;
        /* exact in golul dintre ele, putin in spatele fetei: nu intra in nicio placa si nu iese in afara */
        expect(overlap({ min: at.map((x, i) => x - size[i] / 2), max: at.map((x, i) => x + size[i] / 2) }, { min: [...own.min], max: [...own.max] })).toBeLessThan(1e-6);
        expect(overlap({ min: at.map((x, i) => x - size[i] / 2), max: at.map((x, i) => x + size[i] / 2) }, { min: [...other.min], max: [...other.max] })).toBeLessThan(1e-6);
        expect(size[across]).toBeGreaterThan(0.2);
        expect(Math.min(Math.abs(at[n] + 6 - own.max[n]), Math.abs(at[n] - 6 - own.min[n]))).toBeLessThan(1);
      }
    }
    expect(seen).toBeGreaterThan(10);
    expect(corners).toBeGreaterThan(0);
    const v = byType('buc_baza'), s = new CabinetScene(v), strip = jointStrips(v.boards).length, mesh = s.root.children.find((c): c is InstancedMesh => c instanceof InstancedMesh && c.count === strip && !c.castShadow)!;
    const dark = () => { const m = new Matrix4(); return Array.from({ length: strip }, (_, i) => { mesh.getMatrixAt(i, m); return m.determinant() !== 0; }).filter(Boolean).length; };
    expect(strip).toBe(1);
    s.setLook(LOOK);
    expect([mesh.visible, dark()]).toEqual([true, 1]);
    s.setPose(0, v.motions.map((_, i) => (i === 0 ? 1 : 0)));
    expect(dark()).toBe(0);
    s.setPose(0.2, v.motions.map(() => 0));
    expect(dark()).toBe(0);
    s.setPose(0, v.motions.map(() => 0));
    s.setLook({ ...LOOK, mode: 'MACHINING' });
    expect([mesh.visible, dark()]).toEqual([false, 1]);
    s.dispose();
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

describe('production3d — montajul pas cu pas', { timeout: 60_000 }, () => {
  const viewsOf = (v: ViewerModel, m = model) => stepViews(v, production.assemblySteps(m, v.cabinet.id));
  const closed = (v: ViewerModel) => v.motions.map(() => 0);
  /* piesele de feronerie care se deseneaza acum (locul ascuns = matrice de zero) */
  const drawn = (s: CabinetScene) => s.root.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh).reduce((n, mesh) => {
    const at = new Matrix4();
    for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, at); if (Math.abs(at.determinant()) > 1e-9) n += 1; }
    return n;
  }, 0);
  const meshes = (root: Group) => { let n = 0; root.traverse((o) => { if (o instanceof Mesh) n += 1; }); return n; };

  it('la fiecare pas: ce s-a pus ramane, ce urmeaza nu se vede, iar la ultimul pas se vede tot', () => {
    for (const [list, m] of [[all, model], [drilled, full]] as const) for (const v of list) {
      const views = viewsOf(v, m);
      expect(views.length).toBeGreaterThan(0);
      let seen = new Set<number>();
      for (const { stages, shown, fresh, step } of views) {
        const placed = stages.flatMap((s, i) => (s === 'PLACED' ? [i] : [])), coming = stages.flatMap((s, i) => (s === 'COMING' ? [i] : []));
        expect(placed).toEqual([...seen].sort((a, b) => a - b));
        expect(coming.length).toBe(step.boards.length);
        seen = new Set([...placed, ...coming]);
        /* nicio piesa de feronerie nu sta in aer: placa ei e in scena */
        for (const i of shown) { const board = v.hardware[i].board; if (board >= 0) expect(stages[board]).not.toBe('HIDDEN'); }
        /* pasul care pune doar feronerie isi arata placile */
        if (step.kind === 'PREPARE') { expect(stages.some((s) => s === 'BENCH')).toBe(true); expect([...fresh].every((i) => shown.has(i) || v.hardware[i].board < 0)).toBe(true); }
      }
      const last = views[views.length - 1];
      expect(last.stages).not.toContain('HIDDEN');
      expect(last.stages).not.toContain('BENCH');
      expect(last.shown.size).toBe(v.hardware.length);
    }
  });

  it('placile vin din locul lor desfacut si ajung exact la loc; la iesire corpul e cum era, fara nimic in plus de desenat', () => {
    for (const v of all) {
      const s = new CabinetScene(v), views = viewsOf(v), start = v.boards.map((b) => s.matrixOf(b.index).clone()), before = [meshes(s.root), drawn(s)];
      s.setLook(LOOK);
      for (const view of views) {
        const coming = view.stages.flatMap((x, i) => (x === 'COMING' ? [i] : []));
        s.setSteps(view, 0);
        expect(s.bounds.min.y).toBeGreaterThan(-0.002);
        const from = coming.map((i) => new Vector3().setFromMatrixPosition(s.matrixOf(i)));
        s.setSteps(view, 1);
        /* corpul fara picioare sta pe jos: fata de locul final difera doar inaltimea, aceeasi la toate placile puse */
        const down = view.stages.flatMap((x, i) => (x === 'PLACED' || x === 'COMING' ? [new Vector3().setFromMatrixPosition(s.matrixOf(i)).sub(new Vector3().setFromMatrixPosition(start[i]))] : []));
        for (const d of down) { expect(Math.hypot(d.x, d.z)).toBeLessThan(1e-9); expect(d.y).toBeCloseTo(down[0].y, 9); expect(d.y).toBeLessThan(1e-9); }
        const moved = coming.filter((i, k) => from[k].distanceTo(new Vector3().setFromMatrixPosition(s.matrixOf(i))) > 0.05);
        if (coming.length && v.boards.length > 1 && !['DIVIDER', 'FURNITURE'].includes(v.boards[coming[0]].part.kind)) expect(moved.length, `${v.cabinet.type} ${view.step.kind}`).toBeGreaterThan(0);
        expect(s.visibleTargets.length).toBe(view.stages.filter((x) => x !== 'HIDDEN').length);
        expect(s.root.children.filter((c) => c instanceof Mesh && !(c instanceof InstancedMesh) && c.visible).length).toBe(s.visibleTargets.length);
      }
      s.setSteps(null, 1);
      v.boards.forEach((b, i) => expect(s.matrixOf(b.index).equals(start[i])).toBe(true));
      expect([meshes(s.root), drawn(s)]).toEqual(before);
      expect(s.visibleTargets.length).toBe(v.boards.length);
      s.dispose();
    }
  });

  it('usa care nu s-a pus inca nu se poate alege si nu ascunde ce e in spatele ei; feroneria vine odata cu pasul ei', () => {
    const v = byType('buc_baza'), s = new CabinetScene(v), views = viewsOf(v), at = (kind: string) => views.find((x) => x.step.kind === kind)!;
    s.setLook(LOOK);
    const ray = () => new Ray(new Vector3(0.12, 0.45, 3), new Vector3(0, 0, -1));
    s.setSteps(at('BACK'), 1);
    expect(pickBoard(ray(), s.visibleTargets)!.board.part.kind).toBe('BACK_PANEL');
    const back = drawn(s);
    s.setSteps(at('FEET'), 1);
    expect(drawn(s)).toBe(back + 4);
    /* cu picioarele puse, corpul s-a ridicat la inaltimea lui */
    expect(s.matrixOf(0).elements[13]).toBeCloseTo((v.boards[0].frame.origin[1]) * M, 6);
    s.setSteps(at('DOORS'), 1);
    expect(pickBoard(ray(), s.visibleTargets)!.board.part.kind).toBe('DOOR');
    /* piesele de luat, cu numarul de pe eticheta: doua usi la fel se scriu o data, cu numarul lor */
    expect([at('PREPARE').pieces, at('DOORS').pieces, at('DOORS').boards]).toEqual([['01', '02'], ['07\u00a0×\u00a02'], 2]);
    /* incadrarea cuprinde si placile departate de pe masa */
    const wide = (points: Vector3[]) => Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x));
    expect(wide(s.cornersOfSteps(views, closed(v)))).toBeGreaterThan(wide(s.cornersAt(0, closed(v))) + 0.1);
    s.dispose();
  });
});
