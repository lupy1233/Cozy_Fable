/* Limitele masinilor firmei (docs/23 §11): o piesa in afara lor primeste avertizare, nu eroare, si exact piesele avertizate raman fara
   fisier de gaurire. Fara regulile masinii (corpul dinainte, versiunea inghetata) nu se spune nimic. */
import { describe, expect, it } from 'vitest';
import { machineStops } from '../src/production/export/cnc';
import { MACHINE_LIMIT_KEYS, START_MACHINE_RULES } from '../src/production/export-rules';
import { programsFor } from '../src/production/programs';
import { resolveProductionRules, SUGGESTED_PRODUCTION_RULES } from '../src/production/rules';
import type { ProductionIssue, ProductionResult } from '../src/production/types';
import { resolveConstruction } from '../src/v2/construction';
import { ownProject } from './own-construction';
import { project } from './production-fixtures';

type AnyRec = Record<string, any>;
const LIMITS = ['PART_BAND_SMALL', 'PART_DRILL_SMALL', 'PART_DRILL_BIG', 'DRILL_BIT_MISSING', 'EDGE_BIT_MISSING', 'EDGE_HOLE_DEEP'];
const limits = (r: ProductionResult): ProductionIssue[] => r.model.issues.filter((i) => LIMITS.includes(i.code));
const base: AnyRec = { tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, sertare: 0, optiuni: { subBlat: true, soclu: 'plinta' } };
const drawers: AnyRec = { ...base, tip: 'buc_sertare', usi: 0, polite: 0, sertare: 3, optiuni: { ...base.optiuni, tipSertar: 'bile' } };
const wardrobe: AnyRec = { tip: 'dor_dulap', latime: 1800, inaltime: 2200, adancime: 560, usi: 4, polite: 2, sertare: 0, optiuni: { spateVazut: true, soclu: 'plinta' } };
const wall: AnyRec = { tip: 'buc_suspendat', latime: 800, inaltime: 720, adancime: 320, usi: 2, polite: 2, sertare: 0, optiuni: {} };
const answers = (over: AnyRec = {}): AnyRec => ({ ...SUGGESTED_PRODUCTION_RULES, ...over });
/* firma a confirmat limitele propuse: abia atunci opresc un fisier */
const MACHINE = { ...START_MACHINE_RULES };

describe('limitele masinilor', () => {
  it('corpurile obisnuite ale firmei incap', () => { expect(limits(ownProject([base, drawers, wall], answers()))).toEqual([]); });

  it('spatele din PAL de 1797 latime nu incape in masina de gaurit', () => {
    const found = limits(ownProject([wardrobe], answers({ machine: MACHINE })));
    expect(found.map((i) => [i.severity, i.code, i.params])).toEqual([['WARN', 'PART_DRILL_BIG', { board: 'Spate PAL (văzut)', size: '2197 × 1797 × 18', limit: '2800 × 1200 × 40' }]]);
    expect(found[0].partId).toBeDefined();
    expect(found[0].message).toBe('Piesa „Spate PAL (văzut)” are 2197 × 1797 × 18 mm și nu încape în mașina de găurit (cel mult 2800 × 1200 × 40 mm): se găurește de mână sau împărțiți corpul.');
  });

  it('corpul de 150: traversele de 114 sunt prea scurte pentru masina de gaurit', () => {
    const r = ownProject([{ ...base, latime: 150, polite: 0 }], answers({ machine: MACHINE })), found = limits(r);
    expect(found.map((i) => [i.code, i.params])).toEqual(['Traversă sus față', 'Traversă sus spate'].map((board) => ['PART_DRILL_SMALL', { board, size: '114 × 80', limit: '150 × 60' }]));
    expect(found[0].message).toBe('Piesa „Traversă sus față” are 114 × 80 mm, iar mașina de găurit ia de la 150 × 60 mm: piesa se găurește de mână.');
  });

  it('masca de perete ingusta nu trece prin masina de cant', () => {
    const found = limits(ownProject([{ ...base, optiuni: { ...base.optiuni, umplereSt: 30 } }], answers({ machine: MACHINE })));
    expect(found.map((i) => [i.code, i.params!.size, i.params!.limit])).toEqual([['PART_BAND_SMALL', '750 × 50', '100 × 60']]);
    expect(found[0].message).toContain('are 750 × 50 mm, iar mașina de cant ia de la 100 × 60 mm: cantuiți o bucată mai mare, apoi tăiați-o la cotă.');
  });

  it('burghiele care lipsesc si adancimea in cant', () => {
    const found = limits(ownProject([base], answers({ machine: { drills: [5, 8, 10], edgeDrills: [5, 8], edgeDepthMm: 20 } })));
    const of = (code: string) => found.filter((i) => i.code === code).map((i) => i.params);
    expect(of('DRILL_BIT_MISSING')).toEqual([{ board: 'Ușă', d: '35' }]);
    expect([...new Set(of('EDGE_BIT_MISSING').map((p) => p!.d))]).toEqual(['4.5']);
    expect([...new Set(of('EDGE_HOLE_DEEP').map((p) => `${p!.depth} / ${p!.limit}`))]).toEqual(['33 / 20']);
    expect(found.find((i) => i.code === 'EDGE_BIT_MISSING')?.message).toContain('Ø4,5 mm');
    expect(found.every((i) => i.severity === 'WARN')).toBe(true);
  });

  /* pagina si fisierele spun acelasi lucru: piesa avertizata nu are fisier, celelalte il au */
  const PAIRS: Record<string, string> = { PART_SMALL: 'PART_DRILL_SMALL', PART_BIG: 'PART_DRILL_BIG', PART_THICK: 'PART_DRILL_BIG', DRILL_MISSING: 'DRILL_BIT_MISSING', EDGE_DRILL_MISSING: 'EDGE_BIT_MISSING', EDGE_TOO_DEEP: 'EDGE_HOLE_DEEP' };
  it.each(['FINISHED', 'CUT'])('exact piesele oprite la fisiere sunt avertizate (gaurire pe cota %s)', (programSize) => {
    const tight = { drills: [3, 5, 8, 15, 35], edgeDrills: [5, 8], edgeDepthMm: 30, minLengthMm: 200, minWidthMm: 100, maxLengthMm: 1999, maxWidthMm: 530, maxThicknessMm: 40 };
    let stopped = 0;
    for (const machine of [undefined, tight, { ...tight, maxThicknessMm: 17 }, { drills: tight.drills, maxWidthMm: 530 }]) {
      const r = ownProject([base, drawers, wardrobe, wall], answers({ files: { programSize }, ...(machine ? { machine } : {}) }));
      for (const p of r.model.parts) {
        const files = new Set(programsFor(p, r.rules.files).flatMap((x) => machineStops(x, r.rules.machine)).map((s) => PAIRS[s.code] ?? s.code));
        const page = new Set(r.model.issues.filter((i) => i.partId === p.id && LIMITS.includes(i.code) && i.code !== 'PART_BAND_SMALL' && i.params?.reason !== 'ASSUMED').map((i) => i.code));
        expect([...page].sort(), `${p.id} ${p.name}`).toEqual([...files].sort());
        stopped += files.size;
        // cat timp firma nu a spus nimic despre masina ei, nicio limita pusa de noi nu ii ia fisierul
        if (!machine) expect([...files], p.id).toEqual([]);
      }
    }
    expect(stopped).toBeGreaterThan(40);
  });

  /* FIRMS-1: balamaua 48/6 cu surubul de 2,5 lua fisierul fiecarei usi, desi firma nu spusese ce burghie are */
  it('limitele puse de noi dau doar de stire: fisierul ramane, iar raspunsul firmei il opreste', () => {
    const P48 = { hinges: { screwPattern: 'P48_6' }, joinery: { confirmatFaceDiameterMm: 7, confirmatEdgeDepthMm: 38 } }, narrow = { ...base, latime: 150, polite: 0, optiuni: { ...base.optiuni, umplereSt: 30 } };
    const files = (r: ReturnType<typeof ownProject>) => r.model.parts.filter((p) => p.ops.length).map((p) => programsFor(p, r.rules.files).every((x) => !machineStops(x, r.rules.machine).length));
    const [free, said] = [ownProject([base, narrow], answers(P48)), ownProject([base, narrow], answers({ ...P48, machine: MACHINE }))];
    expect(files(free).every(Boolean)).toBe(true);
    expect(files(said).filter((ok) => !ok).length).toBeGreaterThan(4);
    const of = (r: ReturnType<typeof ownProject>) => limits(r).map((i) => `${i.code} ${i.severity} ${i.params?.reason ?? ''}`.trim());
    const [soft, hard] = [new Set(of(free)), new Set(of(said))];
    expect([...soft].sort()).toEqual(['DRILL_BIT_MISSING INFO ASSUMED', 'EDGE_HOLE_DEEP INFO ASSUMED', 'PART_BAND_SMALL WARN ASSUMED', 'PART_DRILL_SMALL INFO ASSUMED']);
    expect([...hard].sort()).toEqual(['DRILL_BIT_MISSING WARN', 'EDGE_HOLE_DEEP WARN', 'PART_BAND_SMALL WARN', 'PART_DRILL_SMALL WARN']);
    const say = (code: string) => limits(free).find((i) => i.code === code)!.message;
    expect(say('DRILL_BIT_MISSING')).toMatch(/^Fața piesei „.+” cere burghiu de Ø(?:2,5|7) mm, care nu e în lista pusă de noi: programul ei se dă; verificați dacă mașina dumneavoastră îl are\.$/);
    expect(say('PART_DRILL_SMALL')).toBe('Piesa „Traversă sus față” are 114 × 80 mm, sub limita pusă de noi pentru mașina de găurit (150 × 60 mm): programul ei se dă; verificați dacă mașina dumneavoastră o ia.');
    expect(say('PART_BAND_SMALL')).toContain('dacă a dumneavoastră nu o ia, cantuiți o bucată mai mare, apoi tăiați-o la cotă.');
  });
  it('un raspuns singur opreste doar pentru limita lui; versiunea inghetata tine minte ce nu spusese firma', () => {
    const part = answers({ machine: { maxWidthMm: 500 } }), r = ownProject([base], part), rules = resolveProductionRules(part as never, { construction: resolveConstruction({}) });
    expect(rules.machine!.assumed).toEqual(MACHINE_LIMIT_KEYS.filter((k) => k !== 'maxWidthMm'));
    expect([...new Set(limits(r).map((i) => [i.code, i.params?.reason ?? ''].join(' ').trim()))]).toEqual(['PART_DRILL_BIG']);
    const frozen = resolveProductionRules({ ...rules, frozen: true } as never, { construction: resolveConstruction({}), frozen: true });
    expect(frozen.machine).toEqual(rules.machine);
    /* o limita aparuta dupa inghetare lipseste din fotografie: nici pe ea nu a spus-o firma, deci nu opreste programele ofertei vechi */
    const { cutLengthMm: _later, ...older } = START_MACHINE_RULES;
    const old = resolveProductionRules({ ...rules, machine: { ...older, assumed: ['drills'] }, frozen: true } as never, { construction: resolveConstruction({}), frozen: true });
    expect(old.machine!.assumed).toEqual(['drills', 'cutLengthMm']);
    expect(resolveProductionRules({ machine: { ...START_MACHINE_RULES } } as never, { construction: resolveConstruction({}) }).machine).toEqual(START_MACHINE_RULES);
  });

  it('fara regulile masinii nu se spune nimic: corpul dinainte si versiunea inghetata inaintea lor', () => {
    const narrow = { drills: [3], edgeDrills: [3], edgeDepthMm: 10, minLengthMm: 500, minWidthMm: 500, bandLengthMm: 500, bandWidthMm: 500 };
    expect(limits(ownProject([base], answers({ machine: narrow }))).length).toBeGreaterThan(0);
    expect(limits(ownProject([base, drawers, wardrobe], { ...answers(), frozen: true }))).toEqual([]);
    expect(limits(project([base, drawers, wardrobe], { machine: narrow } as never))).toEqual([]);
  });
});
