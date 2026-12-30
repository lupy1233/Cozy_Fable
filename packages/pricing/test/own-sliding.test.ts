/* Dulapul cu usi glisante la firma cu regulile ei (docs/23 §11): placile din spatele sinelor sunt taiate din prima cu locul lor scazut,
   deci nicio placa gaurita azi nu mai asteapta o alta cota. Si balamalele: cota de la capete a firmei, cat timp incap. */
import { describe, expect, it } from 'vitest';
import { layoutFromResult, priceCabinetV2 } from '../src/index';
import { cabinetExtras, type EngineResult } from '../src/production/engine-result';
import { boxOf } from '../src/production/geometry';
import { hingePositions } from '../src/production/hardware';
import type { ProductionResult } from '../src/production/types';
import { constructionOfSections } from '../src/v2/construction';
import { AZI, clona } from './harness.mjs';
import { ANSWERS } from './own-bodies';
import { catalog, ownProject, ownResolved } from './own-construction';
import { corp, project } from './production-fixtures';

type AnyRec = Record<string, any>;
const slider = (over: AnyRec = {}): AnyRec => corp('dor_dulap_glisant', { latime: 1200, inaltime: 2320, adancime: 650, usi: 2, polite: 4, bara: true, ...over });
const widths = (r: ProductionResult) => Object.fromEntries((['DIVIDER', 'FIXED_SHELF', 'SHELF', 'SIDE', 'BOTTOM'] as const).map((k) => [k, [...new Set(r.model.parts.filter((p) => p.kind === k).map((p) => p.width))]]));
const TRACKS = ['SLIDING_DIVIDER_DEPTH', 'SLIDING_SHELF_DEPTH'];

describe('placile din spatele usilor glisante', () => {
  it.each([['fara niciun raspuns', {}], ['cu raspunsuri', ANSWERS]] as const)('%s: despartitorul si politele lasa locul sinelor, deci nimic nu mai asteapta o regula schimbata', (_, section) => {
    const r = ownProject([slider()], section, 'dormitor'), w = widths(r);
    expect([w.DIVIDER, w.SIDE, w.BOTTOM]).toEqual([[565], [650], [650]]);
    for (const k of ['FIXED_SHELF', 'SHELF'] as const) for (const x of w[k]) expect([k, x <= 565]).toEqual([k, true]);
    expect(r.model.issues.filter((i) => TRACKS.includes(i.code))).toEqual([]);
    /* de cele doua cote ale sistemului tin si gaurile, deci se cer deodata */
    expect(r.model.issues.filter((i) => i.code === 'SLIDING_DOOR_SIZE').map((i) => i.message)[0]).toContain('Luați din fișa sistemului cât se scade din înălțime și cât ocupă șinele din adâncime și scrieți-le în Reguli, fila Producție');
  });
  it('clientul vede usile unde se fac: in corp, pe sinele lor, iar despartitorul in spatele lor', () => {
    const cabinet = slider({ latime: 1800 }), between = (from: number, to: number, D: number) => [from + D / 2, to + D / 2].map((x) => Math.round(x));
    const drawn = (section: AnyRec | null, role: string) => {
      const r = priceCabinetV2(cabinet as never, clona(catalog) as never, { today: AZI, ...(section ? { resolved: ownResolved(section) } : {}), roomType: 'dormitor' } as never) as unknown as EngineResult;
      return layoutFromResult(r as never, cabinetExtras(cabinet)).panels.filter((p) => p.role === role).map((p) => between(p.z - p.d / 2, p.z + p.d / 2, 650));
    };
    const made = (kind: string) => { const m = ownProject([cabinet], ANSWERS, 'dormitor').model; return m.parts.filter((p) => p.kind === kind).flatMap((p) => p.frames.map((frame) => { const b = boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness }); return between(b.min[2], b.max[2], 650); })); };
    expect([made('SLIDING_DOOR'), made('DIVIDER')]).toEqual([[[620, 638], [579, 597]], [[0, 565]]]);
    for (const [role, kind] of [['DOOR', 'SLIDING_DOOR'], ['DIVIDER', 'DIVIDER']] as const) drawn(ANSWERS, role).forEach((at, i) => at.forEach((x, k) => expect(Math.abs(x - made(kind)[i][k]), `${role} ${i}`).toBeLessThanOrEqual(1)));
    /* fara regulile firmei desenul ramane cel de pana acum */
    expect(drawn(null, 'DOOR')).toEqual([[650, 668], [668, 686]]);
  });
  it('cele doua fronturi ale frigiderului se vad cu rostul firmei intre ele, cum se fac', () => {
    const cabinet = corp('buc_front_frigider', { latime: 597, inaltime: 1777, usi: 2 }), heights = (section: AnyRec | null) => {
      const r = priceCabinetV2(cabinet as never, clona(catalog) as never, { today: AZI, ...(section ? { resolved: ownResolved(section) } : {}), roomType: 'bucatarie' } as never) as unknown as EngineResult;
      return layoutFromResult(r as never, cabinetExtras(cabinet)).panels.filter((p) => p.role === 'APPLIANCE_FRONT').map((p) => [p.y - p.h / 2, p.y + p.h / 2]);
    };
    const m = ownProject([cabinet], ANSWERS).model, made = m.parts.filter((p) => p.kind === 'APPLIANCE_FRONT').flatMap((p) => p.frames.map((frame) => { const b = boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness }); return [b.min[1], b.max[1]]; }));
    expect([heights(ANSWERS), heights(ANSWERS)[1][0] - heights(ANSWERS)[0][1]]).toEqual([made, 3]);
    /* fara regulile firmei desenul ramane cel de pana acum */
    expect(heights(null)[1][0]).toBe(heights(null)[0][1]);
  });
  it('la fel si dulapul cerut de client, pe zone: usile in corp, despartitorul si politele in spatele lor, la aceleasi cote ca la firma', () => {
    const zoned = (doors: number): AnyRec => corp('dor_dulap_glisant', { latime: doors * 900, inaltime: 2320, adancime: 650, usi: 0, polite: 0, sertare: 0, zones: { columns: Array.from({ length: doors }, () => ({ width: null, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }] })) } });
    for (const doors of [2, 3]) {
      const cabinet = zoned(doors), m = ownProject([cabinet], ANSWERS, 'dormitor').model, W = doors * 900;
      const r = (section: AnyRec | null) => priceCabinetV2(cabinet as never, clona(catalog) as never, { today: AZI, ...(section ? { resolved: ownResolved(section) } : {}), roomType: 'dormitor' } as never) as unknown as EngineResult;
      /* [din stanga, pana in dreapta, din spate, pana in fata], cum se deseneaza la client si cum se fac */
      const drawn = (role: string, section: AnyRec | null = ANSWERS) => layoutFromResult(r(section) as never, cabinetExtras(cabinet)).panels.filter((p) => p.role === role).map((p) => [p.x - p.w / 2 + W / 2, p.x + p.w / 2 + W / 2, p.z - p.d / 2 + 325, p.z + p.d / 2 + 325]).sort((a, b) => a[0] - b[0]);
      const made = (...kinds: string[]) => m.parts.filter((p) => kinds.includes(p.kind)).flatMap((p) => p.frames.map((frame) => { const b = boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness }); return [b.min[0] + W / 2, b.max[0] + W / 2, b.min[2] + 325, b.max[2] + 325]; })).sort((a, b) => a[0] - b[0]);
      for (const [role, kinds] of [['DOOR', ['SLIDING_DOOR']], ['DIVIDER', ['DIVIDER']]] as const) {
        const seen = drawn(role), real = made(...kinds);
        expect([doors, role, seen.length]).toEqual([doors, role, real.length]);
        seen.forEach((at, i) => at.forEach((x, k) => expect(Math.abs(x - real[i][k]), `${doors} ${role} ${i} ${k}`).toBeLessThanOrEqual(1)));
      }
      for (const at of drawn('SHELF')) expect(at[3]).toBeLessThanOrEqual(565);
      /* fara regulile firmei: in fata corpului, ca pana acum */
      expect(Math.min(...drawn('DOOR', null).map((x) => x[2]))).toBe(650);
    }
  });
  it('locul sinelor vine din regula firmei; o reducere mai mare scrisa in „Avansat” ramane', () => {
    const cut = (production: AnyRec, advanced: AnyRec = {}) => constructionOfSections({ production, advanced })!.carcass.slidingCutMm;
    expect([cut({}), cut({ sliding: { trackDepthMm: 100 } }), cut({ sliding: { trackDepthMm: 60.5 } }), cut({ sliding: { trackDepthMm: 9999 } })]).toEqual([85, 102, 63, 152]);
    expect(widths(ownProject([slider()], { ...ANSWERS, sliding: { trackDepthMm: 100 } }, 'dormitor')).DIVIDER).toEqual([548]);
  });
  it('gaurile din laterale, fund si capac pleaca de la aceleasi placi ca despartitorul: nicio gaura fara pereche', () => {
    const r = ownProject([slider({ latime: 1800 })], ANSWERS, 'dormitor');
    expect(r.model.issues.filter((i) => ['JOINT_BROKEN', 'CONNECTORS_DIFFER', 'SHELF_UNSUPPORTED', 'HOLE_OUTSIDE', 'HOLES_COLLIDE'].includes(i.code))).toEqual([]);
  });
  it('fara regulile firmei raman 50 mm, ca in pretul de azi, si avertizarea de pana acum', () => {
    const r = project([slider()]);
    expect([widths(r).DIVIDER, r.model.issues.some((i) => i.code === 'SLIDING_DIVIDER_DEPTH')]).toEqual([[600], true]);
  });
});

describe('balamalele de la capetele usii', () => {
  it('stau la cota firmei cat timp raman 100 mm intre ele; altfel se apropie de capete', () => {
    expect([hingePositions(375, 2, 100, true), hingePositions(300, 2, 100, true), hingePositions(299, 2, 100, true)]).toEqual([[100, 275], [100, 200], [74.75, 224.25]]);
    expect(hingePositions(375, 2, 100)).toEqual([93.75, 281.25]);
    expect(hingePositions(2300, 3, 100, true)).toEqual(hingePositions(2300, 3, 100));
  });
  it('usa de deasupra frigiderului: locasurile la 100 de capete', () => {
    const r = ownProject([corp('buc_coloana_frigider', { latime: 600, inaltime: 2158, adancime: 560 })], ANSWERS), door = r.model.parts.find((p) => p.kind === 'DOOR')!;
    const cups = door.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'HINGE_CUP' ? [o.p] : [])).sort((a, b) => a - b);
    expect([door.length, cups]).toEqual([375, [100, 275]]);
  });
});
