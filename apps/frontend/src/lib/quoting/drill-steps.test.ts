import { production } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import { drillSteps, drillStepsOf, holeLines, holeRuns, lyingOf, spreadOut } from './drill-steps';
import { sampleProduction } from './production-fixture';
import { productionIndex } from './production-model';

// docs/23: pasii de gaurire nu au voie sa piarda sau sa inventeze o gaura fata de programul piesei (acelasi din fisiere)
const index = () => productionIndex(sampleProduction());
const NO_EDGES: production.EdgeBands = { L1: '', L2: '', W1: '', W2: '' };
/** o placa oarecare, cu gauri pe ambele fete, in muchii, de trecere, si cu un canal */
const busy = (over: Partial<production.ProductionPart> = {}): production.ProductionPart => ({
  ...sampleProduction().model.parts[0], id: 'C9-01', length: 700, width: 500, cutLength: 700, cutWidth: 500, edges: { ...NO_EDGES, L1: '2' },
  ops: [
    { kind: 'HOLE', face: 'A', p: 100, q: 37, d: 5, depth: 13, purpose: 'SHELF_PIN' },
    { kind: 'HOLE', face: 'A', p: 132, q: 37, d: 5, depth: 13, purpose: 'SHELF_PIN' },
    { kind: 'HOLE', face: 'A', p: 50, q: 200, d: 15, depth: 13.5, purpose: 'CAM' },
    { kind: 'HOLE', face: 'B', p: 300, q: 60, d: 35, depth: 12, purpose: 'HINGE_CUP' },
    { kind: 'HOLE', face: 'A', p: 400, q: 250, d: 8, depth: 18, purpose: 'OTHER', through: true },
    { kind: 'HOLE', face: 'W1', p: 200, q: 9, d: 8, depth: 34, purpose: 'CAM_BOLT_EDGE' },
    { kind: 'HOLE', face: 'L2', p: 350, q: 9, d: 8, depth: 20, purpose: 'DOWEL_EDGE' },
    { kind: 'GROOVE', face: 'A', u0: 0, v0: 480, u1: 700, v1: 480, width: 3, depth: 8, purpose: 'BACK' },
  ] as production.MachiningOp[],
  ...over,
});

describe('pasii de gaurire', () => {
  it.each(['FINISHED', 'CUT'] as const)('fiecare gaura si fiecare canal apar o singura data, cu cotele din program (%s)', (programSize) => {
    for (const flipAxis of ['SHORT', 'LONG'] as const) {
      const programs = production.programsFor(busy(), { programSize, flipAxis });
      const steps = drillSteps(programs);
      for (const p of programs) {
        const own = steps.filter((s) => s.side === p.side);
        const drilled = own.flatMap((s) => (s.kind === 'HOLES' ? s.row.points.map((q) => [s.row.face, s.row.d, s.row.depth, q.x, q.y].join('|')) : []));
        const FACE = { LEFT: 'STANGA', RIGHT: 'DREAPTA', BOTTOM: 'MUCHIE_JOS', TOP: 'MUCHIE_SUS' };
        const wanted = [...p.drills.map((h) => ['SUS', h.d, h.depth, h.x, h.y].join('|')), ...p.sideDrills.map((h) => [FACE[h.edge], h.d, h.depth, h.x, h.y].join('|'))];
        expect(drilled.sort()).toEqual(wanted.sort());
        expect(own.flatMap((s) => (s.kind === 'GROOVE' ? [s.groove] : []))).toEqual(p.grooves);
      }
    }
  });

  it('placa se pune o data pe fata; a doua oara se intoarce, cum spune regula firmei', () => {
    for (const flipAxis of ['SHORT', 'LONG'] as const) {
      const places = drillSteps(production.programsFor(busy(), { flipAxis })).filter((s) => s.kind === 'PLACE');
      expect(places.map((s) => [s.side, s.turn])).toEqual([[1, null], [2, flipAxis]]);
    }
    const one = drillSteps(production.programsFor(busy({ ops: busy().ops.filter((o) => o.face !== 'B') })));
    expect(one.filter((s) => s.kind === 'PLACE')).toHaveLength(1);
    // asezarea vine inaintea gaurilor fetei ei
    expect(one[0].kind).toBe('PLACE');
  });

  it('o piesa cu erori nu primeste niciun pas; una fara gauri, la fel', () => {
    const i = index();
    expect(i.programsOf('C2-02').length).toBeGreaterThan(0);
    expect(drillStepsOf(i, 'C2-02')).toEqual([]);
    expect(drillStepsOf(i, 'C3-01')).toEqual([]);
    expect(drillStepsOf(i, 'C1-03')).toEqual([]);
    expect(drillStepsOf(i, 'C1-01').map((s) => `${s.side}${s.kind}`)).toEqual(['1PLACE', '1HOLES', '1HOLES', '2PLACE', '2HOLES']);
  });
});

describe('cotele unei grupe', () => {
  const at = (points: { x: number; y: number; z?: number }[], face: production.HoleRow['face'] = 'SUS') => holeLines({ face, points });
  it('se aduna dupa cota comuna, pe cat mai putine randuri, in ordine crescatoare; randurile la fel devin unul', () => {
    expect(at([{ x: 733, y: 37 }, { x: 9, y: 37 }, { x: 9, y: 517 }, { x: 733, y: 517 }])).toEqual([{ axis: 'Y', at: [37, 517], along: 'X', values: [9, 733] }]);
    expect(at([{ x: 9, y: 37 }, { x: 733, y: 37 }, { x: 50, y: 60 }])).toEqual([
      { axis: 'Y', at: [37], along: 'X', values: [9, 733] },
      { axis: 'Y', at: [60], along: 'X', values: [50] },
    ]);
    expect(at([{ x: 40, y: 64 }, { x: 40, y: 32 }, { x: 40, y: 96 }])).toEqual([{ axis: 'X', at: [40], along: 'Y', values: [32, 64, 96] }]);
  });
  it('in muchie cota comuna e inaltimea, iar cealalta merge pe lungul muchiei', () => {
    expect(at([{ x: 0, y: 200, z: 9 }, { x: 0, y: 40, z: 9 }], 'STANGA')).toEqual([{ axis: 'Z', at: [9], along: 'Y', values: [40, 200] }]);
    expect(at([{ x: 350, y: 500, z: 9 }], 'MUCHIE_SUS')).toEqual([{ axis: 'Z', at: [9], along: 'X', values: [350] }]);
  });
  it('nicio gaura nu se pierde prin adunare', () => {
    const parts = [...index().dto.model.parts, busy()];
    for (const p of parts) for (const g of production.programsFor(p)) for (const row of production.holeTable(g)) {
      const back = holeLines(row).flatMap((l) => l.at.flatMap((c) => l.values.map((v) => (l.axis === 'X' ? [c, v] : [v, c]).join('|'))));
      const own = row.points.map((q) => (row.face === 'SUS' ? [q.x, q.y] : [row.face === 'STANGA' || row.face === 'DREAPTA' ? q.y : q.x, q.z]).join('|'));
      expect(back.sort()).toEqual(own.sort());
    }
  });
  it('gaurile la distante egale se spun ca un sir; perechile si cotele oarecare raman scrise una cate una', () => {
    expect(holeRuns([190.5, 222.5, 254.5, 286.5, 318.5, 424.5, 456.5, 488.5, 520.5, 552.5])).toEqual([
      { from: 190.5, to: 318.5, n: 5, step: 32 },
      { from: 424.5, to: 552.5, n: 5, step: 32 },
    ]);
    expect(holeRuns([86, 118, 624, 656])).toEqual([86, 118, 624, 656].map((v) => ({ from: v, to: v, n: 1, step: null })));
    expect(holeRuns([9, 371, 733])).toHaveLength(3);
    expect(holeRuns([5])).toEqual([{ from: 5, to: 5, n: 1, step: null }]);
    expect(holeRuns([])).toEqual([]);
    // sirul nu inghite gaura de dupa el
    expect(holeRuns([32, 64, 96, 128, 200]).map((r) => r.n)).toEqual([4, 1]);
  });
});

describe('cum sta placa pe masa', () => {
  it('spune fata de sus si muchiile, in limba paginii; o piesa care se monteaza diferit ramane cu latura in mm', () => {
    const part = busy();
    const [first] = production.programsFor(part);
    const ro = lyingOf(part, first, 'ro');
    expect(ro.up).toBe(production.faceUpLabel(part, first.faceUp, 'ro'));
    expect([ro.towards, ro.left]).toEqual([production.edgeWords(part, first, 'ro').BOTTOM, production.edgeWords(part, first, 'ro').LEFT]);
    expect(ro.towards).toBeTruthy();
    expect(lyingOf(part, first, 'en').towards).not.toBe(ro.towards);
    const turned = { ...part.frames[0], u: '-Y' as const, v: '-Z' as const };
    expect(lyingOf({ ...part, frames: [part.frames[0], turned] }, first, 'ro')).toMatchObject({ towards: null, left: null, side: 700 });
  });
});

describe('etichetele de pe margine', () => {
  it('raman in ordine, la distanta ceruta si in margini; daca nu incap, se spune', () => {
    const wanted = [10, 12, 14, 200, 204, 390];
    const got = spreadOut(wanted, 24, 0, 400)!;
    expect(got).toHaveLength(6);
    got.forEach((v, i) => {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(400);
      if (i) expect(v - got[i - 1]).toBeGreaterThanOrEqual(24 - 1e-6);
    });
    expect(spreadOut([100, 300], 24, 0, 400)).toEqual([100, 300]);
    expect(spreadOut([], 24, 0, 10)).toEqual([]);
    expect(spreadOut([1, 2, 3], 24, 0, 40)).toBeNull();
  });
});
