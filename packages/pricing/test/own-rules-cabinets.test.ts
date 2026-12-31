/* Regulile de pornire ale firmei, de la reguli la gauri (docs/23 §11): patru corpuri socotite separat de cod se compara placa cu placa si
   gaura cu gaura cu ce iese din motor. Fara raspunsurile legate de o marca lipsesc doar gaurile acelei marci. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { holeInWorld } from '../src/production/geometry';
import { SUGGESTED_PRODUCTION_RULES } from '../src/production/rules';
import type { HoleOp, HolePurpose, ProductionPart, ProductionResult } from '../src/production/types';
import { constructionOfSections } from '../src/v2/construction';
import { ownCabinet } from '../src/v2/own-cabinet';
import { clona, corpDin } from './harness.mjs';
import { catalog, edges, ownProject } from './own-construction';

type AnyRec = Record<string, any>;
interface GoldenPart { code: string; qty: number; size: string; cut: string; bands: string | null }
interface Golden { name: string; type: string; sizes: AnyRec; parts: GoldenPart[]; holes: Record<string, [number, number, number | null][]> }
const { cabinets } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'own-rules-cabinets.json'), 'utf8')) as { cabinets: Golden[] };

const NAMES: Partial<Record<HolePurpose, string>> = {
  CONFIRMAT_FACE: 'EURO_FATA', CONFIRMAT_EDGE: 'EURO_CANT', SHELF_PIN: 'BUTON', HINGE_CUP: 'CUPA', HINGE_SCREW: 'DIBLU_CUPA', HINGE_PLATE: 'PLACUTA', RUNNER: 'GLISIERA',
  DOWEL_FACE: 'DIBLU_FATA', DOWEL_EDGE: 'DIBLU_CANT', CAM_BOLT_FACE: 'BOLT_FATA', CAM_BOLT_EDGE: 'BOLT_CANT', CAM: 'CASETA',
};
/* gaurile legate de o marca: apar doar dupa ce firma raspunde */
const BRAND = /^(DIBLU_CUPA|PICIOR|GLISIERA|CARLIG|DIBLU_FATA|DIBLU_CANT|BOLT_FATA|BOLT_CANT|CASETA)/;
const ANSWERS = { ...clona(SUGGESTED_PRODUCTION_RULES), runners: { ball: 'MATRIX_UM_A30', diameterMm: 3, depthMm: 2 } } as AnyRec;

const round = (x: number): number => Math.round(x * 10) / 10;
const label = (part: ProductionPart, op: HoleOp): string => {
  const name = op.purpose === 'RUNNER' && part.codeKey === 'BOX_BOTTOM' ? 'CARLIG' : NAMES[op.purpose] ?? (/^LEG/.test(op.purpose) ? 'PICIOR' : op.purpose);
  return `${name} Ø${op.d}×${op.through ? 'T' : op.depth}`;
};
/* toate gaurile corpului: x de la stanga, y de la fata de jos a fundului, f de la fata corpului (null la usi) */
function holesOf(result: ProductionResult): Map<string, string[]> {
  const c = result.model.cabinets[0], out = new Map<string, string[]>();
  for (const part of result.model.parts) for (const frame of part.frames) for (const op of part.ops) {
    if (op.kind !== 'HOLE') continue;
    const [x, y, z] = holeInWorld({ ...part, frame }, op).mouth;
    const at = [round(x + c.W / 2), round(y - c.plinth), part.kind === 'DOOR' ? null : round(c.D / 2 - z)];
    out.set(label(part, op), [...(out.get(label(part, op)) ?? []), JSON.stringify(at)]);
  }
  return new Map([...out].map(([k, v]) => [k, v.sort()]));
}
const wanted = (g: Golden): Map<string, string[]> => new Map(Object.entries(g.holes).map(([k, v]) => [k, v.map((at) => JSON.stringify(at.map((n) => (n === null ? null : round(n))))).sort()]));
const sorted = (m: Map<string, string[]>): [string, string[]][] => [...m].sort(([a], [b]) => (a < b ? -1 : 1));
/* in lista cantul din fata al fundului, traverselor si politelor se scrie pe a doua muchie lunga */
const listed = (p: ProductionPart): string => {
  const e = edges(p);
  return /^(BOTTOM|TOP|RAIL|SHELF|BOX_BOTTOM)/.test(p.codeKey ?? '') ? e[1] + e[0] + e.slice(2) : e;
};
/* corpul, asa cum il porneste aplicatia pentru firma asta, cu cotele din setul de control */
function cabinet(g: Golden): AnyRec {
  const k = constructionOfSections({ production: {} } as never);
  return { ...(ownCabinet(corpDin(tipuri, g.type, { latime: g.sizes.latime }, catalog) as never, g.type, k) as AnyRec), ...g.sizes };
}

describe.each(cabinets.map((g) => [g.name, g] as const))('%s', (_name, g) => {
  const answered = ownProject([cabinet(g)], ANSWERS), start = ownProject([cabinet(g)]);
  it('placile: cod, bucati, cota finita, cota de taiere si cant', () => {
    const mine = answered.model.parts.map((p) => ({ code: p.codeKey, qty: p.quantity, size: `${round(p.length)}×${round(p.width)}`, cut: `${round(p.cutLength)}×${round(p.cutWidth)}`, bands: p.kind === 'BACK_PANEL' ? null : listed(p) }));
    const order = (a: { code?: string; size: string }, b: { code?: string; size: string }) => `${a.code} ${a.size}`.localeCompare(`${b.code} ${b.size}`);
    const want = g.parts.map((p) => ({ ...p, bands: p.bands && !/^0+$/.test(p.bands) ? p.bands : p.code === 'BACK_THIN' ? null : p.bands }));
    expect([...mine].sort(order)).toEqual([...want].sort(order));
  });
  it('gaurile: toate, la aceleasi cote, cu acelasi burghiu si aceeasi adancime', () => {
    expect(sorted(holesOf(answered))).toEqual(sorted(wanted(g)));
  });
  it('fara raspunsurile de marca lipsesc doar gaurile lor (cutia de sertar se gaureste toata dupa raspuns)', () => {
    const inBox = (at: string) => { const x = JSON.parse(at)[0] as number; return x > 18 && x < g.sizes.latime - 18; };
    const rest = (m: Map<string, string[]>) => sorted(m).filter(([k]) => !BRAND.test(k)).map(([k, v]) => [k, /^EURO/.test(k) ? v.filter((at) => !inBox(at)) : v]);
    expect(rest(holesOf(start))).toEqual(rest(wanted(g)));
    expect([...holesOf(start)].filter(([k]) => /^EURO/.test(k)).flatMap(([, v]) => v.filter(inBox))).toEqual([]);
    expect([...holesOf(start).keys()].filter((k) => BRAND.test(k))).toEqual([]);
  });
});
