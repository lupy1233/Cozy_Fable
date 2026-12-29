import { PerspectiveCamera, Plane, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { M } from './board-geometry';
import { CabinetScene } from './cabinet-scene';
import { FOV, framePreset, type ViewPreset } from './camera';
import { dimensionsOf } from './dimensions';
import { DoorMotion } from './door-motion';
import { labelsFor, placeLabels } from './labels';
import { sampleModel } from './sample-model';
import { partShades } from './shade';
import { buildViewerModel, type ViewerModel } from './viewer-model';

const model = sampleModel();
const all = model.cabinets.map((c) => buildViewerModel(model, c.id)!);
const byNo = (no: string): ViewerModel => all.find((v) => v.cabinet.no === no)!;

describe('production3d — incadrarea', { timeout: 60_000 }, () => {
  it('toate colturile incap in ecran si sunt centrate, din orice vedere, pe ecran lat si pe telefon', () => {
    for (const v of all) {
      const scene = new CabinetScene(v);
      for (const [explode, open] of [[0, 0], [1, 0], [0.4, 1]] as const) {
        const corners = scene.cornersAt(explode, v.motions.map(() => open));
        for (const aspect of [1.9, 0.72]) for (const preset of ['front', 'corner', 'back'] as ViewPreset[]) {
          const camera = new PerspectiveCamera(FOV, aspect, 0.01, 100), pose = framePreset(corners, preset, aspect);
          camera.position.copy(pose.position);
          camera.lookAt(pose.target);
          camera.updateMatrixWorld();
          const seen = corners.map((p) => p.clone().project(camera)), x = seen.map((p) => p.x), y = seen.map((p) => p.y);
          const label = `${v.cabinet.no} ${preset} ${aspect} ${explode}`, reach = Math.max(...x.map(Math.abs), ...y.map(Math.abs));
          expect(reach, label).toBeLessThan(0.9);
          expect(reach, label).toBeGreaterThan(0.75);
          expect(Math.abs(Math.max(...x) + Math.min(...x)), label).toBeLessThan(0.08);
          expect(Math.abs(Math.max(...y) + Math.min(...y)), label).toBeLessThan(0.08);
        }
      }
      scene.dispose();
    }
  });
});

describe('production3d — cotele', () => {
  it('corpul de 500: gabaritul cu picioare, latimea utila si golurile dintre placi', () => {
    const v = byNo('C12'), list = dimensionsOf(v), { W, H, D, plinth } = v.cabinet;
    expect(list.filter((d) => d.kind === 'OUTER').map((d) => d.value)).toEqual([W, H + plinth, D]);
    const inner = list.filter((d) => d.kind === 'INNER').map((d) => Math.round(d.value * 10) / 10);
    expect(inner.filter((x) => x === W - 36)).toHaveLength(1);
    /* golurile + politele = inaltimea dintre fund si capac */
    const heights = inner.filter((x) => x !== W - 36), shelves = v.boards.filter((b) => b.part.kind === 'SHELF').length;
    expect(heights).toHaveLength(shelves + 1);
    expect(heights.reduce((s, x) => s + x, 0) + shelves * 18).toBeCloseTo(H - 36, 1);
  });
  it('coltul: latimea fiecarui brat, inaltimea cu picioare si adancimea; nicio linie nu trece prin vreo placa', () => {
    const corners = all.filter((v) => v.cabinet.shape === 'colt');
    expect(corners.length).toBeGreaterThan(0);
    for (const v of corners) {
      const { W, H, D, plinth } = v.cabinet, list = dimensionsOf(v), arm = Math.max(...v.boards.filter((b) => b.part.kind === 'BOTTOM').map((b) => b.box.max[2])) + D / 2;
      expect(list.map((d) => Math.round(d.value))).toEqual([W, expect.any(Number), H + plinth, D]);
      expect(list[1].value).toBeGreaterThanOrEqual(arm);
      expect(list[1].value).toBeLessThan(arm + 40);
      for (const d of list) for (let s = 0; s <= 20; s++) {
        const p = d.from.map((x, i) => (x + (d.to[i] - x) * (s / 20)) / M);
        expect(v.boards.filter((b) => p.every((x, i) => x > b.box.min[i] + 0.5 && x < b.box.max[i] - 0.5)).map((b) => b.part.id)).toEqual([]);
      }
    }
  });
  it('la orice corp linia desenata are exact lungimea scrisa', () => {
    for (const v of all) {
      const list = dimensionsOf(v);
      expect(list.length, v.cabinet.no).toBeGreaterThanOrEqual(2);
      for (const d of list) {
        expect(d.value, v.cabinet.no).toBeGreaterThan(0);
        expect(new Vector3(...d.from).distanceTo(new Vector3(...d.to)) / M, `${v.cabinet.no} ${d.kind}`).toBeCloseTo(d.value, 3);
      }
    }
  });
});

describe('production3d — umbra din colturi', () => {
  it('polita e lipita pe laterale si la spate, libera in fata; dosul capacului nu are umbra', () => {
    const v = byNo('C12'), shades = partShades(v);
    const shelf = v.boards.find((b) => b.part.kind === 'SHELF')!, top = v.boards.find((b) => b.part.kind === 'TOP' || b.part.kind === 'RAIL')!;
    const s = shades.get(shelf.part.id)!;
    expect([...s.a].sort(), 'trei laturi acoperite').toEqual([0, 1, 1, 1]);
    expect(s.inside).toEqual([1, 1]);
    expect(shades.get(top.part.id)!.b).toEqual([0, 0, 0, 0]);
    expect(shades.get(top.part.id)!.inside).toEqual([1, 0]);
  });
  it('adancimea e 0 la spatele corpului si 1 in fata; usile nu au umbra lipita', () => {
    const v = byNo('C12'), shades = partShades(v), side = v.boards.find((b) => b.part.kind === 'SIDE')!, { deep } = shades.get(side.part.id)!;
    const ends = [[0, 0], [side.part.length, side.part.width]].map(([u, w]) => deep[0] * u + deep[1] * w + deep[2]).sort((a, b) => a - b);
    expect(ends[0]).toBeCloseTo(0, 1);
    expect(ends[1]).toBeCloseTo(1, 1);
    const door = v.boards.find((b) => b.part.kind === 'DOOR')!;
    expect(shades.get(door.part.id)).toMatchObject({ a: [0, 0, 0, 0], b: [0, 0, 0, 0], inside: [0, 0] });
  });
});

describe('production3d — etichetele', () => {
  const SIZE = { width: 1200, height: 760 }, mm = (v: number) => String(Math.round(v));
  const stage = (no: string, o: { numbers: boolean; dimensions: boolean }, open = 0) => {
    const v = byNo(no), scene = new CabinetScene(v);
    scene.setPose(0, v.motions.map(() => open));
    const camera = new PerspectiveCamera(FOV, SIZE.width / SIZE.height, 0.01, 100), pose = framePreset(scene.cornersAt(0, v.motions.map(() => open)), 'corner', camera.aspect);
    camera.position.copy(pose.position);
    camera.lookAt(pose.target);
    camera.updateMatrixWorld();
    const boxes = labelsFor(v, (i) => scene.matrixOf(i), { ...o, formatMm: mm }).map((label) => ({ label, w: 30, h: 18, spot: 0 }));
    return { v, scene, boxes, place: (plane: Plane | null = null) => placeLabels(boxes, camera, SIZE, scene.targets, plane) };
  };
  it('cadru dupa cadru, aceeasi camera da acelasi loc (cotele nu fug dupa primul cadru)', () => {
    const s = stage('C20', { numbers: true, dimensions: true }, 1), first = s.place();
    expect(first.filter((p) => p && p.kind === 'OUTER')).toHaveLength(3);
    for (let i = 0; i < 4; i++) expect(s.place()).toEqual(first);
    s.scene.dispose();
  });
  it('etichetele aprinse nu se acopera intre ele', () => {
    const s = stage('C15', { numbers: true, dimensions: true }), seen = s.place().filter((p) => p !== null);
    expect(seen.length).toBeGreaterThan(8);
    seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2).toBe(true)));
    s.scene.dispose();
  });
  it('corp inchis: numarul politei din spatele usii se ascunde; usa deschisa: apare; partea taiata nu are numere', () => {
    const number = (s: ReturnType<typeof stage>, kind: string, plane: Plane | null = null) => { const at = s.place(plane); return s.boxes.findIndex((b, i) => b.label.board?.part.kind === kind && at[i] !== null) >= 0; };
    const closed = stage('C12', { numbers: true, dimensions: false }), opened = stage('C12', { numbers: true, dimensions: false }, 1);
    expect([number(closed, 'SHELF'), number(closed, 'DOOR')]).toEqual([false, true]);
    expect(number(opened, 'SHELF')).toBe(true);
    /* se pastreaza doar spatele corpului: usa a disparut, deci si numarul ei */
    const plane = new Plane(new Vector3(0, 0, -1), 0);
    closed.scene.setSection(plane);
    expect([number(closed, 'DOOR', plane), number(closed, 'SHELF', plane)]).toEqual([false, true]);
    closed.scene.dispose();
    opened.scene.dispose();
  });
});

describe('production3d — vederea „Interior”', () => {
  it('in corpul de colt se priveste din partea deschisa, nu prin laterala bratului al doilea', () => {
    const v = all.find((x) => x.cabinet.shape === 'colt')!, s = new CabinetScene(v), points = s.cornersAt(0, v.motions.map(() => 1));
    const { position, target } = framePreset(points, 'inside', 1.4, -1), way = position.clone().sub(target);
    expect(Math.atan2(-way.x, way.z)).toBeGreaterThan(0.35);
    s.dispose();
  });
});

describe('production3d — miscarea usilor', () => {
  it('ajunge la capat si cand primul cadru vine dupa sfarsitul miscarii, apoi nu mai cere cadre', () => {
    const doors = new DoorMotion();
    doors.aim('a', [0, 0], 0, 600);
    expect([doors.next(16), doors.next(32)]).toEqual([[0, 0], null]);
    doors.aim('a', [1, 0.4], 1000, 600);
    expect(doors.next(5000)).toEqual([1, 0.4]);
    expect(doors.next(5016)).toBeNull();
  });
  it('merge lin si, intoarsa din drum, pleaca de unde a ajuns', () => {
    const doors = new DoorMotion();
    doors.aim('a', [0], 0, 600);
    doors.aim('a', [1], 1000, 600);
    const half = doors.next(1300)![0];
    expect(half).toBeCloseTo(0.5, 5);
    doors.aim('a', [0], 1300, 600);
    expect(doors.at(1300)[0]).toBeCloseTo(half, 5);
    expect(doors.next(1450)![0]).toBeLessThan(half);
    expect(doors.next(1600)).toEqual([0]);
  });
  it('alt corp sau scena refacuta: usile stau direct cum se cere', () => {
    const doors = new DoorMotion();
    doors.aim('a', [1, 1], 0, 600);
    expect(doors.at(0)).toEqual([1, 1]);
    doors.aim('b', [0], 100, 600);
    expect(doors.at(100)).toEqual([0]);
  });
});
