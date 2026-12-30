import { describe, expect, it } from 'vitest';
import { PIECE3D_KINDS, defaultPieceConfig, initialPieceConfig, type PieceConfig3d } from './questionnaire/piece3d/config';
import {
  IMPORT_FLAG_CODES,
  cabinetsForKitchen,
  importFingerprint,
  kitchen3dSchema,
  planForRoom,
  roomKindForPieces,
  sourceFingerprint,
  stableStringify,
  zonesFromPieceConfig,
  type ImportFirmDefaults,
  type Kitchen3d,
} from './quoting-import';
import { cabinetZonesSchema, quotingDraftSchema } from './quoting.schemas';

// Teste de aur OR-5a: maparea piesa 3D → corpurile ciornei (date inventate, fara cereri reale)
const FIRM: ImportFirmDefaults = { plinthHeightMm: 100, plinthHeightKitchenMm: 120, frontDefaultGroup: 'SHEET', carcassDefaultGroup: 'SHEET' };
const room = (id: string, kind: string, config: PieceConfig3d, answers: Record<string, unknown> = {}) => ({ id, roomType: `PIECE_${kind}`, answers: { config3d: config, material: 'PAL', ...answers } });

// dulapul din definitia sprintului: trei coloane diferite (bara + 2 sertare, polite, sertare)
export const MIXED_WARDROBE: PieceConfig3d = {
  widthM: 2.4, heightM: 2.4, depthM: 0.6, finish: 'STEJAR', frontStyle: 'HANDLE',
  columns: [
    { zones: [{ type: 'OPEN', fill: 'HANGING' }, { type: 'DRAWERS', count: 2, heightM: 0.4 }] },
    { zones: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] },
    { widthM: 0.6, zones: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 4, heightM: 0.7 }] },
  ],
};

function draftWith(plan: NonNullable<ReturnType<typeof planForRoom>>) {
  return {
    camere: [{ id: 'cam', tip: plan.roomKind }],
    corpuri: plan.cabinets.map((c, i) => {
      const { parte, semne, pozitie, culoare, offsets, ...rest } = c;
      void offsets; // locul in camera, doar pentru asezare (ca in materializeCabinet)
      return { ...rest, id: `c${i}`, cameraId: 'cam', sursa: { cheie: plan.key, lot: 'lot1', parte, semne, ...(pozitie ? { pozitie } : {}), ...(culoare ? { culoare } : {}) } };
    }),
    extra: [],
    ajustari: {},
  };
}

describe('planForRoom — toate tipurile configuratorului', () => {
  for (const kind of PIECE3D_KINDS) {
    for (const [label, make] of [['implicit', defaultPieceConfig], ['initial', initialPieceConfig]] as const) {
      it(`${kind} (${label}): corpuri valide, determinist, ciorna trece schema`, () => {
        const r = room('r-1', kind, make(kind));
        const a = planForRoom(r, FIRM);
        const b = planForRoom(JSON.parse(JSON.stringify(r)), FIRM);
        expect(a).not.toBeNull();
        expect(a).toEqual(b);
        expect(a!.problem).toBeNull();
        expect(a!.cabinets.length).toBeGreaterThan(0);
        for (const c of a!.cabinets) {
          expect(c.latime).toBeGreaterThan(0);
          expect(c.inaltime).toBeGreaterThan(0);
          expect(c.adancime).toBeGreaterThan(0);
          for (const s of c.semne) expect(IMPORT_FLAG_CODES).toContain(s);
          if (c.zones) {
            expect(cabinetZonesSchema.safeParse(c.zones).success).toBe(true);
            // corpul cu zone are bucatile scrise explicit pe 0 (motorul nu le mai adauga „ignorate”)
            expect([c.usi, c.sertare, c.polite, c.bara]).toEqual([0, 0, 0, false]);
          }
        }
        expect(quotingDraftSchema.safeParse(draftWith(a!)).success).toBe(true);
      });
    }
  }

  it('aurul pe tipuri (tip, mm, zone, semne) — instantaneul', () => {
    const golden = Object.fromEntries(PIECE3D_KINDS.map((k) => [k, planForRoom(room('r-1', k, initialPieceConfig(k)), FIRM)!.cabinets]));
    expect(golden).toMatchSnapshot();
  });
});

describe('dulapul cu coloane diferite (D-OR-31: un singur corp cu zone)', () => {
  const plan = planForRoom(room('dulap-1', 'WARDROBE', MIXED_WARDROBE), FIRM)!;
  const [c] = plan.cabinets;
  it('un singur corp dor_dulap cu cele 3 coloane, unu la unu', () => {
    expect(plan.cabinets).toHaveLength(1);
    expect(c.tip).toBe('dor_dulap');
    expect([c.latime, c.inaltime, c.adancime]).toEqual([2400, 2300, 600]); // 2400 - soclul firmei (100)
    expect(c.zones!.columns).toEqual([
      { cells: [{ type: 'OPEN', fill: 'HANGING', count: 1 }, { type: 'DRAWERS', count: 2, heightMm: 400 }] },
      { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 5, doorLeaves: 2 }] },
      { widthMm: 600, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 4, heightMm: 700 }] },
    ]);
    expect(c.optiuni).toEqual({ deschidere: 'balamale', soclu: 'plinta' });
    expect(c.semne).toEqual(['handle', 'plinth', 'decor']);
    expect(c.culoare).toBe('STEJAR');
  });
  it('soclul firmei egal cu al clientului (6 cm) → fara semn, carcasa = 2400 - 60', () => {
    const p = planForRoom(room('dulap-1', 'WARDROBE', MIXED_WARDROBE), { ...FIRM, plinthHeightMm: 60 })!;
    expect(p.cabinets[0].inaltime).toBe(2340);
    expect(p.cabinets[0].semne).not.toContain('plinth');
  });
  it('usile glisante → dor_dulap_glisant, compartimentele devin deschise', () => {
    const p = planForRoom(room('d', 'WARDROBE', { ...MIXED_WARDROBE, doorMode: 'SLIDING' }), FIRM)!;
    expect(p.cabinets[0].tip).toBe('dor_dulap_glisant');
    expect(p.cabinets[0].zones!.columns.flatMap((col) => col.cells.map((x) => x.type))).not.toContain('DOOR');
    expect(p.cabinets[0].optiuni.deschidere).toBeUndefined();
  });
  it('dulapul implicit din configurator: bara + 2 sertare pe fiecare coloana', () => {
    const p = planForRoom(room('d', 'WARDROBE', defaultPieceConfig('WARDROBE')), FIRM)!;
    for (const col of p.cabinets[0].zones!.columns) expect(col.cells).toEqual([{ type: 'OPEN', fill: 'HANGING', count: 1 }, { type: 'DRAWERS', count: 2 }]);
  });
});

describe('patul, masa, banca, produsele (D-OR-32)', () => {
  it('patul → mob_pat cu gabaritul cadrului si depozitarea clientului', () => {
    const cfg = defaultPieceConfig('BED');
    cfg.bed = { mattressSize: 'Q_160', storage: 'LIFT_UP', upholstered: true };
    const [c] = planForRoom(room('pat', 'BED', cfg), FIRM)!.cabinets;
    expect(c.tip).toBe('mob_pat');
    expect([c.latime, c.adancime]).toEqual([1820, 2200]);
    expect(c.piesa).toEqual({ depozitare: 'LIFT_UP', tablie: true, baza: 'LAMELE', tapitat: true });
  });
  it('masa → mob_masa cu forma si inaltimea tipului', () => {
    const cfg = defaultPieceConfig('TABLE');
    cfg.table = { type: 'DINING', shape: 'EXTENDABLE' };
    const [c] = planForRoom(room('masa', 'TABLE', cfg), FIRM)!.cabinets;
    expect(c.tip).toBe('mob_masa');
    expect(c.inaltime).toBe(750);
    expect(c.piesa).toEqual({ forma: 'EXTENDABLE', rama: true, picioare: 4 });
  });
  it('canapeaua → produs de ales din catalogul firmei', () => {
    const [c] = planForRoom(room('can', 'SOFA', defaultPieceConfig('SOFA')), FIRM)!.cabinets;
    expect(c.tip).toBe('prod_canapea');
    expect(c.produsId).toBeNull();
    expect(c.semne).toEqual(['product']);
  });
  it('lavoarul dublu pe perete → masca suspendata + 2 lavoare de ales', () => {
    const cfg = defaultPieceConfig('BATHROOM_VANITY');
    cfg.vanity = { ...cfg.vanity!, basins: 'DOUBLE', storage: 'DOORS' };
    const cs = planForRoom(room('lav', 'BATHROOM_VANITY', cfg), FIRM)!.cabinets;
    expect(cs.map((c) => [c.tip, c.cantitate, c.usi])).toEqual([['bai_masca_suspendata', 1, 4], ['prod_lavoar', 2, 0]]);
  });
  it('noptierele: „două” → cantitate 2', () => {
    expect(planForRoom(room('n', 'NIGHTSTAND', defaultPieceConfig('NIGHTSTAND'), { count: 'TWO' }), FIRM)!.cabinets[0].cantitate).toBe(2);
    expect(planForRoom(room('n', 'NIGHTSTAND', defaultPieceConfig('NIGHTSTAND'), { count: 'ONE' }), FIRM)!.cabinets[0].cantitate).toBe(1);
  });
});

describe('materialul: categoria clientului, implicitul firmei', () => {
  const plan = (material: unknown, frontDefaultGroup: string | null) =>
    planForRoom(room('d', 'WARDROBE', MIXED_WARDROBE, { material }), { ...FIRM, frontDefaultGroup })!.cabinets[0].semne;
  it('PAL cu implicit PAL → decor de verificat', () => expect(plan('PAL', 'SHEET')).toContain('decor'));
  it('MDF vopsit fara implicit MDF → alege', () => expect(plan('MDF_VOPSIT', 'SHEET')).toContain('front'));
  it('lemn masiv → alege', () => expect(plan('LEMN_MASIV', 'SHEET')).toContain('front'));
  it('recomandarea firmei → de verificat', () => expect(plan('FIRM_DECIDES', 'SHEET')).toContain('firmMaterial'));
  it('pistoanele cerute → semn', () =>
    expect(planForRoom(room('d', 'WARDROBE', MIXED_WARDROBE, { liftUpDoors: true }), FIRM)!.cabinets[0].semne).toContain('pistons'));
});

describe('zonele: blocajele care nu mai incap', () => {
  it('toate compartimentele si coloanele blocate → cel mai inalt compartiment si ultima coloana raman libere', () => {
    const cfg: PieceConfig3d = { widthM: 1.2, heightM: 2.2, depthM: 0.6, finish: 'ALB', columns: [
      { widthM: 0.5, zones: [{ type: 'OPEN', fill: 'SHELVES', count: 2, heightM: 1.2 }, { type: 'DRAWERS', count: 2, heightM: 0.8 }] },
      { widthM: 0.6, zones: [{ type: 'OPEN', heightM: 2 }] },
    ] };
    const z = zonesFromPieceConfig('WARDROBE', cfg);
    expect(z.columns[0].cells[0].heightMm).toBeUndefined();
    expect(z.columns[0].cells[1].heightMm).toBe(800);
    expect(z.columns[0].widthMm).toBe(500);
    expect(z.columns[1].widthMm).toBeUndefined();
    expect(z.columns[1].cells[0].heightMm).toBeUndefined();
  });
  it('peste 50 de bucati pe corp → piesa „nu se poate adauga automat”', () => {
    const cfg: PieceConfig3d = { widthM: 6, heightM: 2.8, depthM: 0.6, finish: 'ALB', columns: Array.from({ length: 8 }, () => ({ zones: [{ type: 'OPEN' as const, fill: 'SHELVES' as const, count: 8 }] })) };
    expect(planForRoom(room('d', 'WARDROBE', cfg), FIRM)!.problem).toBe('TOO_COMPLEX');
  });
});

describe('amprenta sursei', () => {
  it('nu depinde de ordinea cheilor si ignora raspunsurile fara efect', () => {
    const a = { id: 'r', roomType: 'PIECE_WARDROBE', answers: { config3d: MIXED_WARDROBE, material: 'PAL', budget: 1 } };
    const b = { id: 'r', roomType: 'PIECE_WARDROBE', answers: { material: 'PAL', config3d: JSON.parse(stableStringify(MIXED_WARDROBE)), notes: 'x' } };
    expect(sourceFingerprint(a)).toBe(sourceFingerprint(b));
    expect(sourceFingerprint(a)).toMatch(/^[0-9a-f]{16}$/);
  });
  it('se schimba cand clientul schimba piesa', () => {
    const a = { id: 'r', roomType: 'PIECE_WARDROBE', answers: { config3d: MIXED_WARDROBE } };
    const b = { id: 'r', roomType: 'PIECE_WARDROBE', answers: { config3d: { ...MIXED_WARDROBE, widthM: 2.5 } } };
    expect(sourceFingerprint(a)).not.toBe(sourceFingerprint(b));
    expect(importFingerprint({ a: 1 })).toBe(importFingerprint({ a: 1 }));
  });
  it('revizie: la bucatarie prinde materialul fronturilor (jos, sus, „separat”)', () => {
    const k = (a: Record<string, unknown>) => sourceFingerprint({ id: 'b', roomType: 'KITCHEN', answers: { kitchen3d: SAMPLE_KITCHEN, ...a } });
    const base = k({ frontMaterialBase: 'PAL' });
    expect(k({ frontMaterialBase: 'MDF_VOPSIT' })).not.toBe(base);
    expect(k({ frontMaterialBase: 'PAL', frontMaterialWall: 'MDF_VOPSIT' })).not.toBe(base);
    expect(k({ frontMaterialBase: 'PAL', separateFrontMaterials: true })).not.toBe(base);
  });
});

describe('camerele fara sursa', () => {
  it('fara config3d (ajutor la proiectare) → null; dormitorul obisnuit → null', () => {
    expect(planForRoom({ id: 'x', roomType: 'PIECE_WARDROBE', answers: { material: 'PAL' } }, FIRM)).toBeNull();
    expect(planForRoom({ id: 'x', roomType: 'BEDROOM', answers: {} }, FIRM)).toBeNull();
    expect(planForRoom({ id: 'x', roomType: 'KITCHEN', answers: { layout: 'L' } }, FIRM)).toBeNull();
  });
  it('tipul camerei de ofertare: cel mai frecvent, cu ordine fixa la egalitate', () => {
    expect(roomKindForPieces(['living', 'dormitor', 'dormitor'])).toBe('dormitor');
    expect(roomKindForPieces(['living', 'dormitor'])).toBe('dormitor');
    expect(roomKindForPieces([])).toBe('living');
  });
});

// D-OR-33: bucataria de proba (in L): perete A cu colt, chiuveta, masina de vase, cuptor, frigider; perete B cu sertare
export const SAMPLE_KITCHEN: Kitchen3d = {
  version: 1,
  frontStyle: 'HANDLE',
  walls: [{ id: 'A', lengthMm: 3600 }, { id: 'B', lengthMm: 2400 }],
  units: [
    { id: 'k1', wall: 'A', level: 'BASE', kind: 'CORNER', offsetMm: 0, widthMm: 900, corner: { otherWall: 'B', armMm: 900 } },
    { id: 'k2', wall: 'A', level: 'BASE', kind: 'SINK', offsetMm: 900, widthMm: 800 },
    { id: 'k3', wall: 'A', level: 'BASE', kind: 'DISHWASHER', offsetMm: 1700, widthMm: 600 },
    { id: 'k4', wall: 'A', level: 'BASE', kind: 'OVEN', offsetMm: 2300, widthMm: 600 },
    { id: 'k5', wall: 'A', level: 'TALL', kind: 'FRIDGE', offsetMm: 2900, widthMm: 600 },
    { id: 'k6', wall: 'A', level: 'WALL', kind: 'DOORS', offsetMm: 900, widthMm: 800, mountingHeightMm: 1450 },
    { id: 'k7', wall: 'A', level: 'WALL', kind: 'HOOD', offsetMm: 2300, widthMm: 600, mountingHeightMm: 1810 },
    { id: 'k8', wall: 'B', level: 'BASE', kind: 'DRAWERS', offsetMm: 900, widthMm: 600, drawers: 4 },
    { id: 'k9', wall: 'B', level: 'BASE', kind: 'DOORS', offsetMm: 1500, widthMm: 900 },
  ],
};

describe('bucataria 3D (D-OR-33)', () => {
  it('schema accepta bucataria de proba', () => expect(kitchen3dSchema.safeParse(SAMPLE_KITCHEN).success).toBe(true));
  it('schema refuza: corp peste perete, fel nepermis pe nivel, colt fara perete vecin, id dublat', () => {
    const bad = (patch: Partial<Kitchen3d['units'][number]>, i = 1) => {
      const k = structuredClone(SAMPLE_KITCHEN);
      k.units[i] = { ...k.units[i], ...patch } as Kitchen3d['units'][number];
      return kitchen3dSchema.safeParse(k).success;
    };
    expect(bad({ offsetMm: 3200 })).toBe(false);
    expect(bad({ level: 'WALL', kind: 'SINK' })).toBe(false);
    expect(bad({ corner: undefined }, 0)).toBe(false);
    expect(bad({ id: 'k1' })).toBe(false);
    expect(bad({ wall: 'C' })).toBe(false);
  });
  it('revizie: coltul sta la capatul peretelui, iar bratul incape pe peretele vecin', () => {
    const corner = (patch: Partial<Kitchen3d['units'][number]>) => {
      const k = structuredClone(SAMPLE_KITCHEN);
      k.units = [{ ...k.units[0], ...patch } as Kitchen3d['units'][number]];
      return kitchen3dSchema.safeParse(k).success;
    };
    expect(corner({})).toBe(true);
    expect(corner({ offsetMm: 2700 })).toBe(true); // capatul din dreapta al peretelui A (3600)
    expect(corner({ offsetMm: 1500 })).toBe(false);
    expect(corner({ corner: { otherWall: 'B', armMm: 5000 } })).toBe(false);
  });
  it('revizie: fronturile de sus au materialul lor doar cu „separat”', () => {
    const wallFlags = (answers: Record<string, unknown>) => cabinetsForKitchen(SAMPLE_KITCHEN, answers, FIRM).find((c) => c.parte === 'u:k6')!.semne;
    const baseFlags = (answers: Record<string, unknown>) => cabinetsForKitchen(SAMPLE_KITCHEN, answers, FIRM).find((c) => c.parte === 'u:k2')!.semne;
    expect(wallFlags({ frontMaterialBase: 'PAL', frontMaterialWall: 'MDF_VOPSIT' })).toContain('decor');
    const sep = { frontMaterialBase: 'PAL', frontMaterialWall: 'MDF_VOPSIT', separateFrontMaterials: true };
    expect(wallFlags(sep)).toContain('front');
    expect(wallFlags(sep)).not.toContain('decor');
    expect(baseFlags(sep)).toContain('decor');
  });
  it('corpurile: tipurile buc_*, pozitia pe perete, electrocasnicele de verificat', () => {
    const cs = cabinetsForKitchen(SAMPLE_KITCHEN, { frontMaterialBase: 'PAL' }, FIRM);
    expect(cs.map((c) => `${c.parte}=${c.tip}`)).toEqual([
      'u:k1=buc_colt', 'u:k2=buc_chiuveta', 'u:k6=buc_suspendat', 'u:k3=buc_front_masina_vase', 'u:k4=buc_corp_cuptor',
      'u:k7=buc_hota', 'u:k5=buc_coloana_frigider', 'u:k5:front=buc_front_frigider', 'u:k8=buc_sertare', 'u:k9=buc_baza',
    ]);
    const colt = cs[0];
    expect(colt.latime2).toBe(900);
    expect(colt.pozitie).toEqual({ perete: 'A', ordine: 0, cotaMm: 0 });
    expect(cs.find((c) => c.parte === 'u:k6')!.pozitie).toEqual({ perete: 'A', ordine: 0, cotaMm: 900, inaltimeMontajMm: 1450 });
    expect(cs.find((c) => c.parte === 'u:k4')!.semne).toEqual(['kitchenPlan', 'decor', 'handle', 'appliance']);
    expect(cs.find((c) => c.parte === 'u:k8')!.sertare).toBe(4);
    expect(cs.find((c) => c.parte === 'u:k9')!.usi).toBe(2);
  });
  it('cotele si usile nespuse de client: ale platformei sau, la o firma cu regulile ei (docs/23 §11), ale ei; ce a cerut clientul ramane', () => {
    const firm: ImportFirmDefaults = {
      ...FIRM,
      kitchen: {
        baseHeightMm: 750, baseDepthMm: 530, wallHeightMm: 700, wallDepthMm: 330, tallHeightMm: 2200, tallDepthMm: 570, frontGapMm: 3, ovenNicheMm: 585,
        doorsFor: (type, widthMm) => (type === 'buc_chiuveta' ? 2 : Math.ceil(widthMm / 450)),
      },
    };
    type Unit = Kitchen3d['units'][number];
    const cabinets = (level: Unit['level'], kind: Unit['kind'], widthMm: number, f: ImportFirmDefaults, more: Partial<Unit> = {}) =>
      cabinetsForKitchen({ version: 1, walls: [{ id: 'A', lengthMm: 6000 }], units: [{ id: 'u', wall: 'A', level, kind, offsetMm: 0, widthMm, ...more }] }, {}, f);
    const sizes = (...of: Parameters<typeof cabinets>) => cabinets(...of).map((c) => [c.latime, c.inaltime, c.adancime, c.usi]);
    const corner = { corner: { otherWall: 'B', armMm: 900 } };
    const table: [Unit['level'], Unit['kind'], number, Partial<Unit>, number[][], number[][]][] = [
      ['BASE', 'DOORS', 450, {}, [[450, 742, 560, 1]], [[450, 750, 530, 1]]],
      ['BASE', 'DOORS', 600, {}, [[600, 742, 560, 1]], [[600, 750, 530, 2]]],
      ['BASE', 'DOORS', 1400, {}, [[1400, 742, 560, 2]], [[1400, 750, 530, 4]]],
      ['BASE', 'SINK', 800, {}, [[800, 742, 560, 2]], [[800, 750, 530, 2]]],
      ['BASE', 'SINK', 1400, {}, [[1400, 742, 560, 2]], [[1400, 750, 530, 2]]],
      ['BASE', 'DRAWERS', 600, {}, [[600, 742, 560, 0]], [[600, 750, 530, 0]]],
      ['BASE', 'OPEN', 300, {}, [[300, 742, 560, 0]], [[300, 750, 530, 0]]],
      ['BASE', 'OVEN', 600, {}, [[600, 742, 560, 0]], [[600, 750, 530, 0]]],
      ['BASE', 'CORNER', 900, corner, [[900, 742, 560, 2]], [[900, 750, 530, 2]]],
      // fronturile de electrocasnice: latimea si, la firma cu regulile ei, inaltimea nisei fara rostul dintre fronturi, pe linia usilor de langa
      ['BASE', 'DISHWASHER', 450, {}, [[446, 738, 18, 1]], [[447, 747, 18, 1]]],
      ['WALL', 'DOORS', 800, {}, [[800, 720, 320, 2]], [[800, 700, 330, 2]]],
      ['WALL', 'OPEN', 300, {}, [[300, 720, 320, 0]], [[300, 700, 330, 0]]],
      ['WALL', 'FLAP', 600, {}, [[600, 360, 320, 1]], [[600, 360, 330, 1]]],
      ['WALL', 'HOOD', 600, {}, [[600, 360, 320, 1]], [[600, 360, 330, 1]]],
      ['TALL', 'PANTRY', 600, {}, [[600, 2140, 560, 2]], [[600, 2200, 570, 2]]],
      ['TALL', 'OVEN', 600, {}, [[600, 2140, 560, 2]], [[600, 2200, 570, 2]]],
      ['TALL', 'FRIDGE', 600, {}, [[600, 2140, 560, 1], [596, 1780, 18, 2]], [[600, 2200, 570, 1], [597, 1777, 18, 2]]],
      // umplerea e inalta cat corpurile de langa ea
      ['BASE', 'FILLER', 50, {}, [[50, 742, 18, 0]], [[50, 750, 18, 0]]],
      ['WALL', 'FILLER', 50, {}, [[50, 720, 18, 0]], [[50, 700, 18, 0]]],
      ['TALL', 'FILLER', 50, {}, [[50, 2140, 18, 0]], [[50, 2200, 18, 0]]],
    ];
    const niches = (f: ImportFirmDefaults) => (['OVEN', 'FRIDGE'] as const).map((kind) => cabinets('TALL', kind, 600, f)[0].optiuni.nisa);
    expect([niches(FIRM), niches(firm)]).toEqual([[600, 1780], [585, 1780]]);
    for (const [level, kind, width, more, platform, own] of table) {
      expect([level, kind, width, sizes(level, kind, width, FIRM, more), sizes(level, kind, width, firm, more)]).toEqual([level, kind, width, platform, own]);
      const asked = { ...more, heightMm: 801, depthMm: 402, doors: 3 };
      // un front nu are adancimea corpului, iar cel al frigiderului nici inaltimea coloanei
      const [main] = sizes(level, kind, width, firm, asked);
      expect([level, kind, main[1], main[2]]).toEqual([level, kind, 801, kind === 'DISHWASHER' ? 18 : 402]);
      if (kind === 'DOORS' || kind === 'SINK' || kind === 'PANTRY') expect([level, kind, main[3]]).toEqual([level, kind, 3]);
    }
  });
  it('planForRoom pe camera KITCHEN cu kitchen3d → sursa „kitchen3d”, determinista, ciorna valida', () => {
    const r = { id: 'buc-1', roomType: 'KITCHEN', answers: { kitchen3d: SAMPLE_KITCHEN, frontMaterialBase: 'PAL' } };
    const p = planForRoom(r, FIRM)!;
    expect(p.origin).toBe('kitchen3d');
    expect(p.roomKind).toBe('bucatarie');
    expect(p.cabinets).toHaveLength(10);
    expect(planForRoom(JSON.parse(JSON.stringify(r)), FIRM)).toEqual(p);
    expect(quotingDraftSchema.safeParse(draftWith(p)).success).toBe(true);
  });
  it('kitchen3d invalid → problema INVALID, fara corpuri', () => {
    const p = planForRoom({ id: 'b', roomType: 'KITCHEN', answers: { kitchen3d: { version: 2 } } }, FIRM)!;
    expect(p.problem).toBe('INVALID');
    expect(p.cabinets).toEqual([]);
  });
});
