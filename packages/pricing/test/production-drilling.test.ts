/* Productie: gaurirea. Toate corpurile din setul de aur trec prin verificarea independenta (validate.ts): nicio gaura iesita din
   placa, nicio coliziune, toate imbinarile se intalnesc; apoi cotele corpului de baza 600 fata de exemplul din docs/23 §4. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import { buildCabinet, hingeRule } from '../src/production/model';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { resolveProductionRules, type ProductionRulesInput } from '../src/production/rules';
import { AZI, aplicaVarianta, clona, corpDin } from './harness.mjs';

const FIX = path.join(__dirname, 'fixtures');
const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const catalog = citeste('catalog.snapshot.json');
type AnyRec = Record<string, any>;
const f = citeste('corpuri-extins.json');
const cataloage = Object.fromEntries(Object.entries(f.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)]));
const engine = f.cazuri.map((c: AnyRec) => {
  const cat = cataloage[c.varianta];
  const input = corpDin(tipuri, c.tip, clona(c.supra), cat) as AnyRec;
  return { id: c.id as string, input, r: v2.calculeazaCorp(clona(input), clona(cat), { azi: AZI }) as unknown as EngineResult, hinges: hingeRule(cat, {}) };
});

function run(rules: ProductionRulesInput) {
  const resolved = resolveProductionRules(rules);
  const by = new Map<string, string[]>();
  for (const e of engine) {
    const built = buildCabinet(e.r, cabinetExtras(e.input), resolved, 3, { hingesFor: e.hinges });
    for (const i of built.issues) by.set(`${i.severity} ${i.code}`, [...(by.get(`${i.severity} ${i.code}`) ?? []), `${e.id}: ${i.message}`]);
  }
  return by;
}
const debug = (label: string, by: Map<string, string[]>) => {
  if (!process.env.PROD_DEBUG) return;
  fs.appendFileSync(process.env.PROD_DEBUG, `--- ${label}\n${[...by].sort().map(([k, l]) => `${l.length} ${k} | ${l.length < 60 || /DIFFER|NO_ROOM/.test(k) ? l.map((x) => x.replace(/:.*?(\d+)? conectori.*?(\d+)? .*$/, ' $1')).join(' ; ') : l[0]}`).join('\n')}\n`);
};

describe('productie — gaurirea tuturor corpurilor', () => {
  const variants: [string, ProductionRulesInput][] = [
    ['implicit', {}],
    ['confirmat', { joinery: { system: 'CONFIRMAT' } }],
    ['simetric, dibluri peste tot', { joinery: { grid: 'SYMMETRIC', frontMm: 50, dowels: 'ALL' } }],
    ['toate gaurile pornite', {
      joinery: { boxJoint: 'CONFIRMAT', camFace: 'INSIDE' }, shelves: { holes: 'ROWS' }, hinges: { screwPattern: 'P48_6' }, runners: { ball: 'BALL_45', box: 'MATRIX_BOX_S35' },
      handles: { holes: 'BAR' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' },
    }],
    ['randul din spate si picioarele la cotele firmei', {
      joinery: { system: 'CONFIRMAT', confirmatEndMm: 30 }, shelves: { holes: 'ROWS', rearMm: 60 }, legs: { holes: 'AXILO_PRESS', frontMm: 60, rearMm: 60, sideMm: 50 },
    }],
  ];
  /* singura eroare admisa cu regulile implicite: usa glisanta dintre fund si capac, cat timp firma n-a scris cat iau sinele din
     inaltime. Cu cota scrisa nu mai ramane niciuna, la niciun corp si la nicio varianta */
  const SLIDING_ONLY = 'ERROR SLIDING_DOOR_SIZE';
  for (const [label, rules] of variants) {
    it(label, () => {
      const by = run(rules), glisante = new Set(engine.filter((e: AnyRec) => e.input.optiuni?.deschidere === 'glisante' || e.input.tip === 'dor_dulap_glisant').map((e: AnyRec) => e.id));
      debug(label, by);
      expect([...by.keys()].filter((k) => k.startsWith('ERROR') && k !== SLIDING_ONLY)).toEqual([]);
      for (const text of by.get(SLIDING_ONLY) ?? []) expect(glisante.has(text.split(': ')[0]), text).toBe(true);
      expect([...run({ ...rules, sliding: { heightDeductionMm: 45 } }).keys()].filter((k) => k.startsWith('ERROR'))).toEqual([]);
    });
  }
});

/* corpul de baza 600 × 742 × 560 cu doua usi si o polita, fata de exemplul lucrat de mana in docs/23 (din fisele producatorilor) */
describe('productie — corpul de baza 600, cotele din fise', () => {
  const input = { id: 'x', tip: 'buc_baza', nume: 'Baza', latime: 600, inaltime: 742, adancime: 560, usi: 2, polite: 1, sertare: 0, cantitate: 1, optiuni: { soclu: 'picioare', subBlat: false }, palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id } as AnyRec;
  const r = v2.calculeazaCorp(clona(input), clona(catalog), { azi: AZI }) as unknown as EngineResult;
  const build = (rules: ProductionRulesInput = {}) => buildCabinet(r, cabinetExtras(input), resolveProductionRules(rules), 3, { hingesFor: hingeRule(catalog, {}) });
  const holes = (b: ReturnType<typeof build>, kind: string, position: string | undefined, purpose: string) => {
    const board = b.assembly.boards.find((x) => x.kind === kind && x.position === position)!;
    return board.ops.filter((o) => o.kind === 'HOLE' && o.purpose === purpose).map((o) => (o.kind === 'HOLE' ? [o.face, o.p, o.q, o.d, o.depth] : [])).sort((x, y) => (x[1] as number) - (y[1] as number) || (x[2] as number) - (y[2] as number));
  };
  it('imbinarile cu excentric', () => {
    const b = build();
    /* latura stanga: u de sus in jos, v din fata; bolturile la 9 mm de capete, la 37 si 517 mm de fata */
    expect(holes(b, 'SIDE', 'LEFT', 'CAM_BOLT_FACE')).toEqual([['A', 9, 37, 5, 13], ['A', 9, 517, 5, 13], ['A', 733, 37, 5, 13], ['A', 733, 517, 5, 13]]);
    /* latura dreapta: u de jos in sus — in oglinda, cu aceleasi cote */
    expect(holes(b, 'SIDE', 'RIGHT', 'CAM_BOLT_FACE')).toEqual([['A', 9, 37, 5, 13], ['A', 9, 517, 5, 13], ['A', 733, 37, 5, 13], ['A', 733, 517, 5, 13]]);
    /* fundul: excentricele dedesubt (fata B), la 34 mm de capete, 13,5 adancime; canalele Ø8 × 34 la mijlocul grosimii */
    expect(holes(b, 'BOTTOM', undefined, 'CAM')).toEqual([['B', 34, 37, 15, 13.5], ['B', 34, 517, 15, 13.5], ['B', 530, 37, 15, 13.5], ['B', 530, 517, 15, 13.5]]);
    expect(holes(b, 'BOTTOM', undefined, 'CAM_BOLT_EDGE')).toEqual([['W1', 37, 9, 8, 34], ['W2', 37, 9, 8, 34], ['W1', 517, 9, 8, 34], ['W2', 517, 9, 8, 34]]);
    /* capacul se vede de sus (corp jos, fara blat): excentricele pe fata de jos */
    expect(holes(b, 'TOP', undefined, 'CAM').map((h) => h[0])).toEqual(['A', 'A', 'A', 'A']);
  });
  it('balamalele: locasul la 22,5 mm de muchia usii, placuta la 37 mm de fata, la aceeasi inaltime', () => {
    const b = build();
    const door = b.assembly.boards.find((x) => x.kind === 'DOOR' && x.hinge === 'LEFT')!;
    expect([door.length, door.width]).toEqual([738, 296]);
    expect(door.ops.filter((o) => o.kind === 'HOLE').map((o) => (o.kind === 'HOLE' ? [o.face, o.p, o.q, o.d, o.depth] : []))).toEqual([['A', 100, 22.5, 35, 13], ['A', 638, 22.5, 35, 13]]);
    /* pe latura stanga u = 742 − inaltime: 86, 118, 624, 656 mm de jos */
    expect(holes(b, 'SIDE', 'LEFT', 'HINGE_PLATE')).toEqual([['A', 86, 37, 5, 13], ['A', 118, 37, 5, 13], ['A', 624, 37, 5, 13], ['A', 656, 37, 5, 13]]);
  });
  it('suportii politei: 5 pozitii la 32 mm, sub polita retrasa cu 30 mm', () => {
    const b = build();
    const shelf = b.assembly.boards.find((x) => x.kind === 'SHELF')!;
    const under = Math.min(shelf.frame.origin[1], shelf.frame.origin[1] - 18) - b.assembly.plinth;
    const pins = holes(b, 'SIDE', 'RIGHT', 'SHELF_PIN');
    expect(pins).toHaveLength(10);
    expect([...new Set(pins.map((p) => p[2]))]).toEqual([69, 517]);
    expect([...new Set(pins.map((p) => p[1]))]).toEqual([-64, -32, 0, 32, 64].map((d) => under - 2.5 + d));
  });
  it('confirmatul: Ø7 prin latura, Ø5 in capatul fundului', () => {
    const b = build({ joinery: { system: 'CONFIRMAT' } });
    expect(holes(b, 'SIDE', 'LEFT', 'CONFIRMAT_FACE')).toEqual([['B', 9, 50, 7, 18], ['B', 9, 510, 7, 18], ['B', 733, 50, 7, 18], ['B', 733, 510, 7, 18]]);
    expect(holes(b, 'BOTTOM', undefined, 'CONFIRMAT_EDGE')).toEqual([['W1', 50, 9, 5, 38], ['W2', 50, 9, 5, 38], ['W1', 510, 9, 5, 38], ['W2', 510, 9, 5, 38]]);
  });
  it('atatia conectori cati sunt in oferta', () => {
    for (const rules of [{}, { joinery: { system: 'CONFIRMAT' as const } }]) expect(build(rules).issues.filter((i) => i.code === 'CONNECTORS_DIFFER')).toEqual([]);
  });
});
