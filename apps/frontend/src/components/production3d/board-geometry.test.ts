import { production } from '@marketplace/pricing';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createBoardGeometry, M, segmentsFor, ZONE, type BoardGeometry } from './board-geometry';
import { frameMatrix } from './pose';
import { sampleModel } from './sample-model';
import { buildViewerModel, type ViewerBoard } from './viewer-model';

/* Dovada ceruta: cutia geometriei = cutia placii in corp si gura fiecarei gauri e unde spune motorul (holeInWorld).
   Pozitiile se citesc inapoi din varfuri, dupa matricea placii; nu se compara codul cu el insusi. */

/* regulile implicite si cele cu toate gaurile pornite */
const viewers = [sampleModel(), sampleModel(true)].flatMap((model) => model.cabinets.map((c) => buildViewerModel(model, c.id)!));
const boards: ViewerBoard[] = viewers.flatMap((v) => v.boards);
const cache = new Map<ViewerBoard['part'], BoardGeometry>();
const geometryOf = (b: ViewerBoard): BoardGeometry => {
  let g = cache.get(b.part);
  if (!g) { g = createBoardGeometry(b.part); cache.set(b.part, g); }
  return g;
};
const mm = (v: Vector3) => [v.x / M, v.y / M, v.z / M];
const point = (g: BoardGeometry, i: number) => new Vector3().fromBufferAttribute(g.geometry.getAttribute('position') as never, i);

/** volumul inchis de suprafata (mm³), prin teorema divergentei: o fata lipsa sau intoarsa il strica */
function volume(g: BoardGeometry): number {
  let v = 0;
  const n = g.geometry.getAttribute('position').count;
  for (let i = 0; i < n; i += 3) v += point(g, i).dot(point(g, i + 1).cross(point(g, i + 2)));
  return v / 6 / M ** 3;
}

describe('production3d — geometria placilor', { timeout: 60_000 }, () => {
  it('proiectul de proba are toate felurile de gauri folosite aici', () => {
    const purposes = new Set(boards.flatMap((b) => b.part.ops.map((o) => o.purpose)));
    for (const p of ['CAM', 'CAM_BOLT_EDGE', 'CAM_BOLT_FACE', 'CONFIRMAT_FACE', 'CONFIRMAT_EDGE', 'DOWEL_FACE', 'DOWEL_EDGE', 'SHELF_PIN', 'HINGE_CUP', 'HINGE_SCREW', 'HINGE_PLATE', 'RUNNER', 'HANDLE', 'RAIL', 'LEG']) expect(purposes).toContain(p);
    expect(boards.length).toBeGreaterThan(80);
  });

  it('cadrul e o rotatie curata (determinant +1) la toate placile', () => {
    for (const b of boards) expect(frameMatrix(b.frame).determinant()).toBeCloseTo(1, 9);
  });

  it('cutia geometriei, dusa in corp, e cutia placii', () => {
    for (const b of boards) {
      const box = geometryOf(b).geometry.boundingBox!.clone().applyMatrix4(frameMatrix(b.frame));
      const want = production.boxOf({ frame: b.frame, length: b.part.length, width: b.part.width, thickness: b.part.thickness });
      mm(box.min).forEach((x, i) => expect(x).toBeCloseTo(want.min[i], 2));
      mm(box.max).forEach((x, i) => expect(x).toBeCloseTo(want.max[i], 2));
    }
  });

  it('gura fiecarei gauri e unde spune motorul, iar gaura merge in directia si la adancimea lui', () => {
    let checked = 0;
    for (const b of boards) {
      const g = geometryOf(b), place = frameMatrix(b.frame), info = g.geometry.getAttribute('aFace');
      for (const range of g.ranges) {
        const op = b.part.ops[range.op];
        if (op.kind !== 'HOLE') continue;
        const want = production.holeInWorld({ frame: b.frame, length: b.part.length, width: b.part.width, thickness: b.part.thickness }, op);
        const ring: Vector3[] = [];
        let deepest = 0;
        for (let i = range.start; i < range.start + range.count; i++) {
          const p = point(g, i).applyMatrix4(place);
          if (info.getX(i) < 1e-3) ring.push(p);
          const along = mm(p).reduce((s, x, k) => s + (x - want.mouth[k]) * production.axisVector(want.dir)[k], 0);
          deepest = Math.max(deepest, along);
        }
        expect(ring.length).toBeGreaterThan(20);
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const p of ring) mm(p).forEach((x, k) => { lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); });
        /* mijlocul cercului gurii = punctul motorului; toate varfurile sunt pe raza gaurii, in planul fetei */
        expect(Math.max(...lo.map((x, k) => Math.abs((x + hi[k]) / 2 - want.mouth[k])))).toBeLessThan(op.d * 0.02 + 0.01);
        const off = Math.max(...ring.map((p) => Math.abs(Math.hypot(...mm(p).map((x, k) => x - want.mouth[k])) - op.d / 2)));
        expect(off, `${b.part.id} ${op.purpose}`).toBeLessThan(0.01);
        /* canalul boltului se opreste in peretele locasului; restul merg pana la fund */
        if (op.purpose === 'CAM_BOLT_EDGE') expect(deepest).toBeGreaterThan(op.depth - 7.6);
        else expect(deepest).toBeCloseTo(op.through ? b.part.thickness : op.depth, 2);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it('suprafata e inchisa: volumul ramas = placa minus gaurile', () => {
    for (const v of viewers) for (const b of v.boards) {
      if (b.instance > 0) continue;
      const { length: L, width: W, thickness: T, ops } = b.part;
      let removed = 0;
      for (const o of ops) {
        if (o.kind !== 'HOLE') continue;
        const n = segmentsFor(o.d), r = o.d / 2;
        /* aria poligonului inscris; canalul se opreste la peretele locasului (in medie la 7,22 mm de axul lui) */
        const area = 0.5 * n * r * r * Math.sin((2 * Math.PI) / n);
        removed += area * (o.purpose === 'CAM_BOLT_EDGE' ? o.depth - 7.22 : o.through ? T : o.depth);
      }
      const got = volume(geometryOf(b));
      expect(Math.abs(got - (L * W * T - removed))).toBeLessThan(Math.max(20, removed * 0.005));
    }
  });

  it('canalul boltului nu trece prin locasul excentricului', () => {
    const b = boards.find((x) => x.part.ops.some((o) => o.purpose === 'CAM'))!;
    const g = geometryOf(b), at = g.geometry.getAttribute('position');
    const holes = b.part.ops.map((o, i) => ({ o, i })).filter((x): x is { o: production.HoleOp; i: number } => x.o.kind === 'HOLE');
    const cam = holes.find((x) => x.o.purpose === 'CAM')!, bolt = holes.find((x) => x.o.purpose === 'CAM_BOLT_EDGE' && x.o.jointId === cam.o.jointId)!;
    const range = g.ranges.find((r) => r.op === bolt.i)!;
    for (let i = range.start; i < range.start + range.count; i++) expect(Math.hypot(at.getX(i) / M - cam.o.p, at.getY(i) / M - cam.o.q)).toBeGreaterThan(cam.o.d / 2 - 0.01);
    /* iar peretele locasului are gura canalului: niciun triunghi al lui nu acopera axul canalului */
    const wall = g.ranges.find((r) => r.op === cam.i)!, normal = g.geometry.getAttribute('normal');
    const axis = bolt.o.q;
    for (let i = wall.start; i < wall.start + wall.count; i += 3) {
      if (Math.abs(normal.getZ(i)) > 0.5) continue;
      const w = [0, 1, 2].map((k) => at.getZ(i + k) / M), lat = [0, 1, 2].map((k) => (bolt.o.face.startsWith('W') ? at.getY(i + k) : at.getX(i + k)) / M - bolt.o.p);
      const toward = [0, 1, 2].every((k) => { const c = bolt.o.face; return c === 'W1' ? at.getX(i + k) / M < cam.o.p : c === 'W2' ? at.getX(i + k) / M > cam.o.p : c === 'L1' ? at.getY(i + k) / M < cam.o.q : at.getY(i + k) / M > cam.o.q; });
      if (!toward) continue;
      expect(Math.min(...w) < axis - 0.5 && Math.max(...w) > axis + 0.5 && Math.min(...lat) < -0.5 && Math.max(...lat) > 0.5).toBe(false);
    }
  });

  it('canal frezat: recesiune adevarata, deschisa in muchia in care iese', () => {
    const ops: production.MachiningOp[] = [{ kind: 'GROOVE', face: 'A', u0: 0, v0: 540, u1: 700, v1: 540, width: 4, depth: 8, purpose: 'BACK' }];
    const g = createBoardGeometry({ length: 700, width: 560, thickness: 18, edges: { L1: '0.4', L2: '', W1: '', W2: '' }, ops });
    expect(volume(g)).toBeCloseTo(700 * 560 * 18 - 700 * 4 * 8, -1);
    const box = g.geometry.boundingBox!;
    expect(mm(box.max)).toEqual([700, 560, 18].map((x) => expect.closeTo(x, 3)));
  });

  it('gaurile care nu se pot decupa curat raman pete, fara sa strice fata', () => {
    const hole = (p: number, q: number): production.MachiningOp => ({ kind: 'HOLE', face: 'A', p, q, d: 35, depth: 12, purpose: 'HINGE_CUP' });
    const g = createBoardGeometry({ length: 300, width: 200, thickness: 18, edges: { L1: '', L2: '', W1: '', W2: '' }, ops: [hole(100, 100), hole(110, 100), hole(5, 5)] });
    const info = g.geometry.getAttribute('aInfo');
    expect(g.ranges).toHaveLength(3);
    expect(info.getX(g.ranges[1].start)).toBe(ZONE.BORE);
    expect(g.ranges[1].count).toBeLessThan(g.ranges[0].count);
    const box = g.geometry.boundingBox!;
    expect(box.max.x / M).toBeCloseTo(300, 3);
  });

  it('cantul gros e marcat pe fata, muchia fara cant ramane bruta, MDF-ul vopsit nu', () => {
    const base = { length: 400, width: 300, thickness: 18, edges: { L1: '2', L2: '', W1: '0.4', W2: '' } as production.EdgeBands, ops: [] };
    const zones = (g: BoardGeometry) => { const i = g.geometry.getAttribute('aInfo'); return Array.from({ length: i.count }, (_, k) => [i.getX(k), i.getY(k)]); };
    const pal = zones(createBoardGeometry(base));
    expect(pal.filter(([z]) => z === ZONE.FACE).every(([, mask]) => mask === 4)).toBe(true);
    expect(pal.filter(([z]) => z === ZONE.RAW)).toHaveLength(12);
    expect(zones(createBoardGeometry({ ...base, materialKind: 'mdf' })).some(([z]) => z === ZONE.RAW)).toBe(false);
  });
});
