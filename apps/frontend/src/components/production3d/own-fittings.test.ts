import { production } from '@marketplace/pricing';
import { createTranslator } from 'next-intl';
import { Matrix4, Vector3, type BufferGeometry, type InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import { stepViews } from './assembly-view';
import { createBoardGeometry, M, segmentsFor, type BoardGeometry } from './board-geometry';
import { CabinetScene } from './cabinet-scene';
import { underBox } from './drawer-sides';
import { hardwareBasis, hardwareGeometry, pairedReach, shapesOf, underBasis } from './hardware-geometry';
import { GROUP_COLORS, GROUP_IDS, groupOfHardware, groupOfOp, legendFor } from './legend';
import { boresOf, highlighted, matesOf } from './mates';
import { ownSample, type OwnUnit } from './own-sample';
import { explodeOffset, explodeStep } from './pose';
import { sampleModel } from './sample-model';
import { buildViewerModel, type ViewerBoard, type ViewerModel } from './viewer-model';

/* docs/23 §11 — ce e nou in 3D la corpul facut dupa regulile firmei: locasul care iese prin capatul politei, carcasa Ø25, Rafix si
   glisiera ascunsa la locul lor, legenda, desfacerea. Locurile se compara cu gaurile din motor, nu cu codul care deseneaza. */
const UNITS: OwnUnit[] = ['base', 'seen', 'chest', 'wardrobe', 'column'];
const models = new Map<OwnUnit, ViewerModel>();
const viewer = (kind: OwnUnit): ViewerModel => { let v = models.get(kind); if (!v) { const { model } = ownSample(kind); v = buildViewerModel(model, model.cabinets[0].id)!; models.set(kind, v); } return v; };
const old = sampleModel(true), oldViewers = old.cabinets.map((c) => buildViewerModel(old, c.id)!);
const shapeOf = (b: ViewerBoard) => ({ frame: b.frame, length: b.part.length, width: b.part.width, thickness: b.part.thickness });
const holes = (b: ViewerBoard, purpose: production.HolePurpose): production.HoleOp[] => b.part.ops.filter((o): o is production.HoleOp => o.kind === 'HOLE' && o.purpose === purpose);

const point = (g: BufferGeometry, i: number) => new Vector3().fromBufferAttribute(g.getAttribute('position') as never, i);
/* volumul inchis de suprafata, mm³ */
function volume({ geometry }: BoardGeometry): number {
  let v = 0;
  for (let i = 0; i < geometry.getAttribute('position').count; i += 3) v += point(geometry, i).dot(point(geometry, i + 1).cross(point(geometry, i + 2)));
  return v / 6 / M ** 3;
}
/* aria segmentului de cerc care ramane in afara placii */
const outside = (r: number, away: number): number => r * r * Math.acos(away / r) - away * Math.sqrt(r * r - away * away);

describe('locasul care iese prin capatul placii', () => {
  const shelf = () => viewer('wardrobe').boards.find((b) => b.part.kind === 'FIXED_SHELF')!;
  it('polita fixa are sase, toate deschise in capete', () => {
    const cups = holes(shelf(), 'RAFIX_HOUSING');
    expect(cups).toHaveLength(6);
    for (const o of cups) expect([o.open, o.d, Math.min(o.p, shelf().part.length - o.p) < o.d / 2]).toEqual([true, 20, true]);
  });
  it('e sapat cu adevarat, nu desenat ca o pata: din placa lipseste exact partea lui dinauntru', () => {
    const { part } = shelf(), g = createBoardGeometry(part), full = part.length * part.width * part.thickness;
    const each = holes(shelf(), 'RAFIX_HOUSING').map((o) => { const r = o.d / 2, n = segmentsFor(o.d); return (0.5 * n * r * r * Math.sin((2 * Math.PI) / n) - outside(r, Math.min(o.p, part.length - o.p))) * o.depth; });
    const removed = full - volume(g), want = each.reduce((s, x) => s + x, 0);
    expect(want).toBeGreaterThan(20_000);
    expect(Math.abs(removed - want) / want).toBeLessThan(0.02);
  });
  it('nu iese din placa: cutia ramane cea a politei, iar muchia are fereastra lui, pana la adancimea lui', () => {
    const b = shelf(), g = createBoardGeometry(b.part), box = g.geometry.boundingBox!;
    expect(box.max.toArray().map((x) => x / M)).toEqual([b.part.length, b.part.width, b.part.thickness].map((x) => expect.closeTo(x, 2)));
    for (const x of box.min.toArray()) expect(x).toBeCloseTo(0, 6);
    /* niciun triunghi al muchiei nu acopera mijlocul ferestrei */
    const cup = holes(b, 'RAFIX_HOUSING').find((o) => o.p < b.part.length / 2)!, z = cup.face === 'A' ? b.part.thickness - cup.depth / 2 : cup.depth / 2, normal = g.geometry.getAttribute('normal');
    let seen = 0;
    for (let i = 0; i < normal.count; i += 3) {
      if (normal.getX(i) > -0.5 || [0, 1, 2].some((k) => point(g.geometry, i + k).x > 1e-6)) continue;
      seen += 1;
      const [a, c, d] = [0, 1, 2].map((k) => { const p = point(g.geometry, i + k); return [p.y / M - cup.q, p.z / M - z]; });
      const side = (p: number[], q: number[]) => p[0] * q[1] - p[1] * q[0], s = [side(a, c), side(c, d), side(d, a)];
      expect(s.every((x) => x > 1e-3) || s.every((x) => x < -1e-3)).toBe(false);
    }
    expect(seen).toBeGreaterThan(5);
  });
  it('la muchia lunga, in amandoua fetele si langa alta gaura merge la fel; cel care iese prin colt ramane pata', () => {
    const cup = (p: number, q: number, face: 'A' | 'B' = 'A'): production.MachiningOp => ({ kind: 'HOLE', face, p, q, d: 20, depth: 15, purpose: 'RAFIX_HOUSING', open: true });
    const make = (ops: production.MachiningOp[]) => createBoardGeometry({ length: 400, width: 300, thickness: 18, edges: { L1: '', L2: '', W1: '', W2: '' }, ops });
    const n = segmentsFor(20), one = (0.5 * n * 100 * Math.sin((2 * Math.PI) / n) - outside(10, 9.5)) * 15, full = 400 * 300 * 18;
    for (const ops of [[cup(9.5, 100)], [cup(390.5, 100)], [cup(200, 9.5)], [cup(200, 290.5)], [cup(9.5, 100, 'B')], [cup(200, 290.5, 'B')], [cup(9.5, 60), cup(9.5, 200), cup(390.5, 60), cup(200, 9.5)]]) {
      const removed = full - volume(make(ops));
      expect(Math.abs(removed - ops.length * one) / (ops.length * one), JSON.stringify(ops[0])).toBeLessThan(0.02);
    }
    expect(full - volume(make([cup(5, 5)]))).toBeLessThan(200);
  });
});

describe('feroneria sta in gaurile ei', () => {
  const basis = (m: Matrix4) => { const x = new Vector3(), y = new Vector3(), z = new Vector3(); m.extractBasis(x, y, z); return { x, y, z, at: new Vector3().setFromMatrixPosition(m).divideScalar(M) }; };
  it.each([['seen', 'SEEN_JOINT', 'SEEN_CUP', 'SEEN_SCREW'], ['chest', 'SEEN_JOINT', 'SEEN_CUP', 'SEEN_SCREW'], ['wardrobe', 'RAFIX', 'RAFIX_HOUSING', 'RAFIX_BOLT'], ['column', 'RAFIX', 'RAFIX_HOUSING', 'RAFIX_BOLT']] as const)('%s: %s', (kind, hardware, pocket, mate) => {
    const v = viewer(kind), bores = boresOf(v), own = v.hardware.filter((h) => h.item.kind === hardware);
    expect(own.length).toBe(bores.filter((b) => b.hole.purpose === pocket).length);
    expect(own.length).toBeGreaterThan(0);
    for (const h of own) {
      const { x, z, at } = basis(hardwareBasis(h, v.boards[h.board], bores)), cup = bores.find((b) => b.hole.purpose === pocket && new Vector3(...b.mouth).distanceTo(at) < 0.01)!;
      expect(cup, `${kind} ${h.index}`).toBeDefined();
      /* +Z intra in placa cu locasul, +X merge spre placa vecina */
      expect(z.dot(new Vector3(...cup.bottom).sub(new Vector3(...cup.mouth)).normalize())).toBeCloseTo(1, 6);
      const near = bores.filter((b) => b.hole.purpose === mate && b.board !== cup.board).sort((a, b) => new Vector3(...a.mouth).distanceTo(at) - new Vector3(...b.mouth).distanceTo(at))[0];
      const away = new Vector3(...near.mouth).sub(at);
      expect(x.dot(away)).toBeGreaterThan(5);
      /* surubul (boltul) desenat e pe axul gaurii din placa vecina, cel mult 1,5 mm alaturi */
      const along = hardware === 'SEEN_JOINT' ? 8.5 : 9.5, axis = at.clone().addScaledVector(hardware === 'SEEN_JOINT' ? x : z, along), dir = new Vector3(...near.bottom).sub(new Vector3(...near.mouth)).normalize();
      expect(axis.sub(new Vector3(...near.mouth)).cross(dir).length()).toBeLessThan(1.5);
    }
  });
  it('la firma cu alte distante, surubul si boltul desenate ajung tot in gaura lor', () => {
    const reach = (kind: OwnUnit, hardware: string) => { const v = viewer(kind), bores = boresOf(v); return [...new Set(v.hardware.filter((h) => h.item.kind === hardware).map((h) => pairedReach(h, bores)))]; };
    expect([reach('seen', 'SEEN_JOINT'), reach('wardrobe', 'RAFIX'), reach('base', 'CAM')]).toEqual([['8.5'], ['9.5'], []]);
    const box = (variant: string, kind: 'SEEN_JOINT' | 'RAFIX', size: number) => { const g = hardwareGeometry(kind, size, variant); g.computeBoundingBox(); return g.boundingBox!.max.x / M; };
    /* forma de pornire ramane cea dinainte; la alta distanta creste cu diferenta */
    expect(box('8.5', 'SEEN_JOINT', 25)).toBeCloseTo(box('', 'SEEN_JOINT', 25), 3);
    expect(box('9.5', 'RAFIX', 20)).toBeCloseTo(box('', 'RAFIX', 20), 3);
    expect(box('30', 'RAFIX', 20) - box('9.5', 'RAFIX', 20)).toBeCloseTo(20.5, 1);
    expect(box('15', 'SEEN_JOINT', 25)).toBeGreaterThan(box('8.5', 'SEEN_JOINT', 25));
  });
  it('gaura aleasa pe desen o aprinde si pe perechea ei din placa vecina', () => {
    for (const [kind, pocket, mate] of [['seen', 'SEEN_CUP', 'SEEN_SCREW'], ['wardrobe', 'RAFIX_HOUSING', 'RAFIX_BOLT']] as const) {
      const v = viewer(kind), bores = boresOf(v), cup = bores.find((b) => b.hole.purpose === pocket)!;
      const lit = highlighted(bores, { partId: cup.board.part.id, jointId: cup.hole.jointId });
      expect(lit.some((b) => b.hole.purpose === mate && b.board !== cup.board), kind).toBe(true);
    }
  });
  it('liniile dintre piesele departate leaga fiecare surub si fiecare bolt de locasul lui', () => {
    for (const [kind, mate, pocket] of [['seen', 'SEEN_SCREW', 'SEEN_CUP'], ['wardrobe', 'RAFIX_BOLT', 'RAFIX_HOUSING']] as const) {
      const v = viewer(kind), bores = boresOf(v), screws = bores.filter((b) => b.hole.purpose === mate), holds = (i: number, p: production.HolePurpose) => holes(v.boards[i], p).length > 0;
      const lines = matesOf(v, bores).filter((m) => (holds(m.a.board, pocket) && holds(m.b.board, mate)));
      expect([kind, lines.length >= screws.length]).toEqual([kind, true]);
    }
  });
});

describe('glisiera ascunsa', () => {
  const runners = (v: ViewerModel) => v.hardware.filter((h) => h.item.kind === 'RUNNER');
  it('are forma ei doar sub cutia din placa a firmei', () => {
    const own = runners(viewer('chest'));
    expect(own).toHaveLength(6);
    for (const h of own) expect(underBox(h, viewer('chest').boards)).toMatch(/^-?\d+(\.\d)?\|-?\d+(\.\d)?$/);
    expect(oldViewers.flatMap((v) => runners(v).map((h) => underBox(h, v.boards))).filter(Boolean)).toEqual([]);
    expect([shapesOf('RUNNER', true), shapesOf('RUNNER')]).toEqual([['UNDER_OUT', 'UNDER_IN'], ['RUNNER_OUT', 'RUNNER_MID', 'RUNNER_IN']]);
  });
  it('sta sub cutie, langa laterala: niciun colt al ei nu intra in vreo placa', () => {
    const v = viewer('chest');
    for (const h of runners(v)) for (const shape of shapesOf('RUNNER', true)) {
      const g = hardwareGeometry(shape, h.item.size, underBox(h, v.boards)!).clone().applyMatrix4(underBasis(h));
      for (let i = 0; i < g.getAttribute('position').count; i++) {
        const p = point(g, i).divideScalar(M).toArray(), into = v.boards.find((b) => p.every((x, k) => x > b.box.min[k] + 0.1 && x < b.box.max[k] - 0.1));
        expect(into && `${shape} ${into.part.id} ${p.map(Math.round).join()}`).toBeUndefined();
      }
    }
  });
  it('partea de sub fund pleaca odata cu sertarul, cealalta ramane pe laterala', () => {
    const v = viewer('chest'), scene = new CabinetScene(v), { batches } = scene as unknown as { batches: { shape: string; items: { hw: { motion: number } }[]; mesh: InstancedMesh }[] };
    const at = (shape: string, open: number): { z: number; motion: number }[] => {
      scene.setPose(0, v.motions.map(() => open));
      return batches.filter((b) => b.shape === shape).flatMap((b) => b.items.map((it, i) => { const m = new Matrix4(); b.mesh.getMatrixAt(i, m); return { z: new Vector3().setFromMatrixPosition(m).z / M, motion: it.hw.motion }; }));
    };
    const moved = (shape: string) => { const shut = at(shape, 0), wide = at(shape, 1); return shut.map((x, i) => Math.round(wide[i].z - x.z)); };
    expect(moved('UNDER_OUT')).toEqual([0, 0, 0, 0, 0, 0]);
    expect(moved('UNDER_IN')).toEqual(at('UNDER_IN', 0).map((x) => Math.round(v.motions[x.motion].travel[2])));
    expect(Math.min(...moved('UNDER_IN'))).toBeGreaterThan(200);
    scene.dispose();
  });
});

describe('legenda', () => {
  it('fiecare gaura si fiecare piesa noua are randul ei, cu nume in ambele limbi; semnul de pozitie nu e o piesa', () => {
    const at = (kind: OwnUnit) => new Map(legendFor(viewer(kind)).map((e) => [e.id, e]));
    expect([at('seen').get('SEEN_JOINT'), at('seen').get('MARK')]).toMatchObject([{ bores: 8, pieces: 4 }, { bores: 8, pieces: 0 }]);
    expect(at('wardrobe').get('RAFIX')).toMatchObject({ bores: 12, pieces: 6 });
    expect([...at('base').keys()].filter((id) => ['SEEN_JOINT', 'RAFIX', 'MARK', 'OTHER'].includes(id))).toEqual([]);
    for (const kind of UNITS) {
      const v = viewer(kind), entries = legendFor(v);
      expect(entries.reduce((n, e) => n + e.bores, 0), kind).toBe(v.boards.reduce((n, b) => n + b.part.ops.length, 0));
      for (const b of v.boards) for (const o of b.part.ops) expect(groupOfOp(o), `${kind} ${o.purpose}`).not.toBe('OTHER');
    }
    for (const [locale, messages] of [['ro', ro], ['en', en]] as const) {
      const t = createTranslator({ locale, messages, namespace: 'Production3d.legend', onError: (e) => { throw e; } }), names = GROUP_IDS.map((id) => t(`groups.${id}`));
      expect(new Set(names).size).toBe(GROUP_IDS.length);
      expect([t('own.CONFIRMAT'), t('own.RUNNER')]).toEqual(locale === 'ro' ? ['Euroșurub 7 × 50', 'Glisieră ascunsă'] : ['7 × 50 confirmat screw', 'Hidden runner']);
    }
  });
  it('culorile difera intre toate randurile', () => {
    expect(new Set(GROUP_IDS.map((id) => GROUP_COLORS[id])).size).toBe(GROUP_IDS.length);
    expect([groupOfHardware('SEEN_JOINT'), groupOfHardware('RAFIX')]).toEqual(['SEEN_JOINT', 'RAFIX']);
  });
});

describe('desfacerea si montajul', () => {
  const overlap = (a: { min: number[]; max: number[] }, b: { min: number[]; max: number[] }) => Math.max(0, Math.min(...[0, 1, 2].map((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]))));
  const shifted = (b: ViewerBoard, v: ViewerModel, t: number) => { const o = explodeOffset(explodeStep(b, v), t); return { min: b.box.min.map((x, i) => x + o[i]), max: b.box.max.map((x, i) => x + o[i]) }; };
  it('polita prinsa cu Rafix vine din fata si putin de sus, cum se lasa pe bolturi; cea de acum vine drept din fata', () => {
    const v = viewer('wardrobe'), shelf = v.boards.find((b) => b.part.kind === 'FIXED_SHELF')!, [x, y, z] = explodeStep(shelf, v).move;
    expect([x, y > 0, z > 0]).toEqual([0, true, true]);
    const before = oldViewers.flatMap((w) => w.boards.filter((b) => b.part.kind === 'FIXED_SHELF').map((b) => explodeStep(b, w).move));
    expect(before.length).toBeGreaterThan(0);
    for (const [bx, by] of before) expect([bx, by]).toEqual([0, 0]);
  });
  it('la corp, asamblat sau desfacut de tot, nicio placa nu intra in alta', () => {
    for (const kind of UNITS) {
      const v = viewer(kind);
      for (const t of [0, 1]) for (const a of v.boards) for (const b of v.boards) {
        if (b.index <= a.index) continue;
        expect(overlap(shifted(a, v, t), shifted(b, v, t)), `${kind} ${t} ${a.part.id} ${b.part.id}`).toBeLessThan(0.6);
      }
    }
  });
  it('coloana: politele fixe vin cu a doua laterala, iar bucatile de spate impreuna, la pasul lor', () => {
    const { model, rules, construction } = ownSample('column'), v = viewer('column'), views = stepViews(v, production.assemblySteps(model, v.cabinet.id, rules, construction));
    const kinds = (step: production.AssemblyStepKind) => { const view = views.find((x) => x.step.kind === step)!; return v.boards.filter((b) => view.stages[b.index] === 'COMING').map((b) => b.part.kind).sort(); };
    expect(kinds('CLOSE')).toEqual(['FIXED_SHELF', 'FIXED_SHELF', 'FIXED_SHELF', 'SIDE']);
    expect(kinds('BACK')).toEqual(['BACK_PANEL', 'BACK_PANEL']);
    expect(views.find((x) => x.step.kind === 'BACK')!.step.notes).toContain('BACK_NICHE');
  });
});
