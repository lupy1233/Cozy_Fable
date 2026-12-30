import { production } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import type { QuestionSample } from '../rules/how-we-work/_components/registry';
import { sampleModel, type SampleExtra } from '../rules/how-we-work/_components/sample-cabinet';
import {
  bandedEdges, deepest, DOOR_AIR, EURO_MM, euroDepth, fixedOrder, hingePositions, jointPositions, legCount, PROBE, RUNNER_MM, runnerHoles, runnerLength, type EdgeKey,
} from './how-we-work-drawings-geometry';

// Formulele pe care ecranul le are in copie, puse langa ce face motorul adevarat pe corpurile de proba: daca motorul se schimba,
// desenul cade aici, nu ii arata firmei altceva decat se gaureste.
type AnyRec = Record<string, unknown>;
const rule = (path: string, value: unknown, base: AnyRec = {}): AnyRec => production.applyAnswers(base, { production: path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as AnyRec });
const build = (kind: QuestionSample, rules: AnyRec, extra?: SampleExtra) => { const m = sampleModel(kind, rules, {}, extra); if (!m) throw new Error(`fara corp: ${kind} ${JSON.stringify(rules)}`); return m; };
type Model = ReturnType<typeof build>;
const part = (m: Model, kind: production.BoardKind) => { const p = m.parts.find((x) => x.kind === kind); if (!p) throw new Error(`fara ${kind}`); return p; };
const holesOf = (m: Model, purpose: production.HolePurpose) => m.parts.flatMap((p) => p.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === purpose ? [o] : [])));
const distinct = (list: number[]) => [...new Set(list.map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b);
const near = (list: readonly number[]) => list.map((x) => expect.closeTo(x, 1));
const limitsOf = (path: string) => production.questionOf(path)!.fields.find((f) => f.path === path)!.limits!;

describe('copiile din ecran ale formulelor motorului', () => {
  /* ultimul rand: corp atat de putin adanc incat ramane un singur surub, la mijloc */
  it.each([[530, 50, 450], [530, 30, 200], [530, 120, 150], [560, 37, 600], [300, 150, 450]])('prinderile pe %i adancime: primul la %i, cel mult %i intre ele', (depth, endMm, maxStepMm) => {
    for (const [path, v] of [['construction.joints.endMm', endMm], ['construction.joints.maxStepMm', maxStepMm]] as const) expect(v).toBe(Math.min(Math.max(v, limitsOf(path)[0]), limitsOf(path)[1]));
    const m = build('base', { construction: { joints: { endMm, maxStepMm } } }, { cabinet: { adancime: depth } }), bottom = part(m, 'BOTTOM');
    const seen = distinct(bottom.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'CONFIRMAT_FACE' && o.p < PROBE.W / 2 ? [o.q] : [])));
    expect(seen).toEqual(near(jointPositions(depth, endMm, maxStepMm)));
  });

  it.each([['hinge', 'base', 'hinges.screwDepthMm', 'HINGE_SCREW', { hinges: { screwPattern: 'P45_95' } }], ['leg', 'base', 'legs.depthMm', 'LEG', { legs: { holes: 'AXILO_PRESS' } }],
    ['runner', 'drawers', 'runners.depthMm', 'RUNNER', { runners: { ball: 'MATRIX_UM_A30' } }], ['boxCam', 'drawers', 'joinery.boxCamDepthMm', 'CAM', { joinery: { boxJoint: 'MINIFIX' } }],
    ['cup', 'chest', 'joinery.seenDepthMm', 'SEEN_CUP', { joinery: { seen: 'CUP25' } }], ['rafix', 'oven', 'joinery.rafixDepthMm', 'RAFIX_HOUSING', { joinery: { fixedShelf: 'RAFIX20' } }],
  ] as const)('cat de adanc se gaureste cel mult (%s)', (hole, kind, path, purpose, base) => {
    for (const asked of limitsOf(path)) {
      /* in laterala de 18; carligul glisierei, din spatele cutiei, are adancimea lui */
      const made = distinct(holesOf(build(kind, rule(path, asked, base)), purpose).filter((o) => o.face === 'A' || o.face === 'B').map((o) => o.depth));
      expect(made, `${path} = ${asked}`).toEqual([Math.min(asked, deepest(hole))]);
    }
  });

  it('gaura eurosurubului din cant trece de varful surubului', () => {
    for (const asked of limitsOf('joinery.confirmatEdgeDepthMm')) expect(distinct(holesOf(build('base', rule('joinery.confirmatEdgeDepthMm', asked)), 'CONFIRMAT_EDGE').map((o) => o.depth))).toEqual([euroDepth(asked)]);
    expect(build('base', {}).cabinets[0]!.hardware.find((h) => h.kind === 'CONFIRMAT')?.size).toBe(EURO_MM);
  });

  it('usa sta la 3 mm de corp', () => {
    const m = build('base', {}), door = part(m, 'DOOR'), cabinet = m.cabinets[0]!;
    /* cadrul usii porneste de pe fata ei din afara */
    expect(door.frames[0]!.origin[2] - cabinet.D / 2 - door.thickness).toBe(DOOR_AIR);
  });

  it('picioarele: patru pana la latimea firmei, sase peste ea', () => {
    for (const upTo of [900, 1000, 1200]) for (const width of [900, 901, 1000, 1200, 1201]) {
      const m = build('base', { construction: { legs: { fourUpToMm: upTo }, carcass: { middleFromMm: 2000 } } }, { cabinet: { latime: width, usi: 2 } });
      expect(m.cabinets[0]!.hardware.filter((h) => h.kind === 'LEG').length, `${width} la ${upTo}`).toBe(legCount(upTo, width));
    }
  });

  it('balamalele pe inaltimea usii', () => {
    for (const hinges of [2, 3, 4, 5]) for (const endMm of [60, 100, 160]) {
      const door = part(build('sink', { construction: { hinges: { byHeight: [{ maxHeightMm: null, hinges }] } }, hinges: { endMm } }), 'DOOR');
      const cups = distinct(door.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'HINGE_CUP' ? [o.p] : [])));
      expect(cups, `${hinges} la ${endMm}`).toEqual(near(hingePositions(door.length, hinges, endMm)));
    }
  });

  it('glisiera cea mai lunga care incape', () => {
    const start = production.startValue('construction.drawers.lengthsMm') as number[];
    for (const lengthsMm of [start, [300, 400], [600, 550, 450]]) for (const clearanceMm of [...limitsOf('construction.drawers.clearanceMm'), 18, 60]) {
      const size = build('drawers', { construction: { drawers: { box: 'HIDDEN', lengthsMm, clearanceMm } } }).cabinets[0]!.hardware.find((h) => h.kind === 'RUNNER')?.size;
      expect(size, `${lengthsMm.join()} la ${clearanceMm}`).toBe(runnerLength(lengthsMm, 530, clearanceMm));
    }
  });

  it('gaurile glisierei de 500, la fiecare model oferit pentru cutia firmei', () => {
    const wood = production.questionOf('runners.ball')!.fields.find((f) => f.path === 'runners.ball')!, metal = production.questionOf('runners.box')!.fields.find((f) => f.path === 'runners.box')!;
    const cases = (['HIDDEN', 'BALL'] as const).flatMap((box) => production.choicesNow(wood, () => box).map((model) => ({ box, path: 'runners.ball', model }))).concat(metal.choices!.map((model) => ({ box: 'METAL' as never, path: 'runners.box', model })));
    for (const { box, path, model } of cases) {
      const rules = rule(path, model, { construction: { drawers: { box } } });
      /* corpul in care incape chiar glisiera de 500 */
      const m = [530, 560, 580, 600].map((adancime) => build('drawers', rules, { cabinet: { adancime } })).find((x) => x.cabinets[0]!.hardware.some((h) => h.kind === 'RUNNER' && h.size === RUNNER_MM));
      if (!m) throw new Error(`nicio glisiera de ${RUNNER_MM} la ${box}`);
      const made = distinct(m.parts.filter((p) => p.kind === 'SIDE').flatMap((p) => p.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'RUNNER' ? [o.q] : []))));
      expect(made, `${box} ${model}`).toEqual(runnerHoles(model, box) ?? []);
    }
    expect(cases.length).toBeGreaterThan(8);
  });

  it('politele fixe: intai cele de langa aparat, apoi cele din mijlocul celui mai inalt gol', () => {
    const shelves = (kind: QuestionSample, path: string, n: number) => {
      const m = build(kind, rule(path, n)), { H, plinth } = m.cabinets[0]!;
      return m.parts.filter((p) => p.kind === 'SHELF' || p.kind === 'FIXED_SHELF').flatMap((p) => p.frames.map((f) => ({ fixed: p.kind === 'FIXED_SHELF', from: (H + plinth - f.origin[1]) / H }))).sort((a, b) => a.from - b.from);
    };
    for (const [kind, path] of [['tall', 'construction.shelves.fixedTall'], ['oven', 'construction.shelves.fixedColumn']] as const) {
      const places = shelves(kind, path, 0).map((x) => x.from), held = shelves(kind, path, 0).filter((x) => x.fixed).map((x) => x.from);
      expect(held.length).toBe(kind === 'oven' ? 2 : 0);
      const order = fixedOrder(held, places.filter((f) => !held.includes(f)));
      for (let n = 0; n <= places.length; n++) expect(distinct(shelves(kind, path, n).filter((x) => x.fixed).map((x) => x.from)), `${kind} ${n}`).toEqual(distinct(order.slice(0, Math.max(n, held.length))));
    }
  });

  it('muchiile cu cant ale fiecarui fel de piesa', () => {
    const at: Record<EdgeKey, production.EdgeId> = { l1: 'L1', l2: 'L2', w1: 'W1', w2: 'W2' };
    const cases: [string, QuestionSample, production.BoardKind, AnyRec?][] = [
      ['side', 'base', 'SIDE'], ['bottom', 'base', 'BOTTOM'], ['bottom', 'base', 'BOTTOM', { construction: { carcass: { bottom: 'BETWEEN_SIDES' } } }], ['rail', 'base', 'RAIL'], ['top', 'tall', 'TOP'],
      ['topOver', 'chest', 'TOP'], ['shelf', 'base', 'SHELF'], ['divider', 'wide', 'DIVIDER'], ['plinth', 'base', 'PLINTH'], ['panel', 'seen', 'END_PANEL'], ['filler', 'seen', 'FILLER'],
      ['drawerBox', 'drawers', 'BOX_SIDE'], ['drawerBox', 'drawers', 'BOX_FRONT'],
    ];
    const missing = production.questionById('bands.where')!.paths.filter((p) => !cases.some(([k]) => p === `construction.bands.${k}`));
    expect(missing).toEqual([]);
    for (const [key, kind, board, base] of cases) {
      const path = `construction.bands.${key}` as production.RuleKey, choices = production.questionOf(path)!.fields.find((f) => f.path === path)!.choices!;
      for (const place of choices) {
        const p = part(build(kind, rule(path, place, base)), board), drawn = bandedEdges(place, !!base, key === 'plinth');
        for (const [edge, id] of Object.entries(at) as [EdgeKey, production.EdgeId][]) expect(!!p.edges[id], `${board} ${place} ${id}`).toBe(drawn[edge]);
      }
    }
  });
});
