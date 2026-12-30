import { START_CONSTRUCTION, type ConstructionRules } from '@marketplace/pricing';
import { defaultPieceConfig, type ImportFirmDefaults } from '@marketplace/shared';
import { priceDraft } from '../../../test/engine-inline';
import { REFERENCE_TODAY, referenceEngine, referenceFirmDefaults } from './reference-catalog';
import { proposalDraft } from './request-estimate.service';
import { ESTIMATE_MAPPING_VERSION, kitchenProposalPlan, requestToDraft, splitWidth, tallHeightFromCeiling, volumeOf, type EstimateRoomInput } from './request-to-draft';

/* OR-8a (docs/20 §OR-8, livrabilul 1 si checklistul 8a) — propunerea de corpuri din raspunsuri si din config3d. */

const FIRM: ImportFirmDefaults = referenceFirmDefaults();
const kitchen = (id: string, answers: Record<string, unknown>, flowVersion = 5): EstimateRoomInput => ({
  id,
  roomType: 'KITCHEN',
  flowVersion,
  needsDesignHelp: false,
  answers: { layout: 'STRAIGHT', frontMaterialBase: 'PAL', openingSystemsBase: ['MANER'], countertop: 'PAL', ...answers },
});
const straight = (m: number, extra: Record<string, unknown> = {}) => kitchen('k1', { dimensions: { runA: m, ceilingHeight: 2.6 }, ...extra });
const cabinetsOf = (rooms: EstimateRoomInput[]) => requestToDraft(rooms, FIRM).plans.flatMap((p) => p.plan.cabinets);
const hoursOf = (rooms: EstimateRoomInput[]) => {
  const p = requestToDraft(rooms, FIRM);
  return Number(priceDraft(proposalDraft(p), referenceEngine(), REFERENCE_TODAY).ore);
};

describe('requestToDraft — bucataria din raspunsuri', () => {
  it('bucatarii drepte PAL de 3,0 / 3,9 / 12 m → corpuri, metri si ore strict crescatoare (azi 3,0 si 3,9 m au acelasi scor)', () => {
    const vols = [3.0, 3.9, 12].map((m) => volumeOf(requestToDraft([straight(m)], FIRM), 1, null));
    const hours = [3.0, 3.9, 12].map((m) => hoursOf([straight(m)]));
    const metres = vols.map((v) => v.linearM.lower + v.linearM.upper + v.linearM.tall);
    for (let i = 1; i < 3; i++) {
      expect(vols[i].cabinets).toBeGreaterThan(vols[i - 1].cabinets);
      expect(metres[i]).toBeGreaterThan(metres[i - 1]);
      expect(hours[i]).toBeGreaterThan(hours[i - 1]);
    }
    expect(vols[0].status).toBe('OK');
    // metrii de jos = latura data (sub toleranta compozitiei)
    expect(Math.abs(vols[0].linearM.lower - 3.0)).toBeLessThan(0.3);
  });

  it('„Fara corpuri suspendate” → fara rand de sus; cu suspendate → randul de sus exista', () => {
    const no = cabinetsOf([straight(3.6, { wallCabinets: 'NO_WALL_CABINETS' })]);
    const yes = cabinetsOf([straight(3.6, { wallCabinets: 'WALL_CABINETS' })]);
    expect(no.some((c) => c.tip.startsWith('buc_suspendat'))).toBe(false);
    expect(yes.some((c) => c.tip === 'buc_suspendat')).toBe(true);
    expect(requestToDraft([straight(3.6, { wallCabinets: 'NO_WALL_CABINETS' })], FIRM).flags).toContain('NO_WALL_CABINETS');
  });

  // OR-8b (docs/19 OR-8a punctul 1): randul de sus nu mai pierde zona coltului pe ambele laturi
  it('L / U cu suspendate → randul de sus ajunge in colt (se scade doar adancimea suspendatelor, o data pe colt)', () => {
    const l = kitchen('k', { layout: 'L_SHAPE', dimensions: { runA: 2.4, runB: 1.8, ceilingHeight: 2.6 }, wallCabinets: 'WALL_CABINETS' });
    const vl = volumeOf(requestToDraft([l], FIRM), 1, null);
    // 2,4 + 1,8 − 0,32 = 3,88 m (± toleranta modulelor); inainte: ~2,4 m
    expect(Math.abs(vl.linearM.upper - 3.88)).toBeLessThan(0.35);
    const u = kitchen('k', { layout: 'U_SHAPE', dimensions: { runA: 2.4, runB: 2.4, runC: 1.8, ceilingHeight: 2.6 }, wallCabinets: 'WALL_CABINETS' });
    const vu = volumeOf(requestToDraft([u], FIRM), 1, null);
    // 2,4 + 2,4 + 1,8 − 2 × 0,32 = 5,96 m
    expect(Math.abs(vu.linearM.upper - 5.96)).toBeLessThan(0.45);
    // coloana frigiderului langa colt: randul de sus nu trece peste ea (marginea nu se reda)
    const lf = kitchen('k', { layout: 'L_SHAPE', dimensions: { runA: 0.6, runB: 3.0, ceilingHeight: 2.6 }, wallCabinets: 'WALL_CABINETS', appliances: ['FRIDGE'], fridgeType: 'BUILT_IN' });
    const vf = volumeOf(requestToDraft([lf], FIRM), 1, null);
    expect(vf.linearM.tall).toBeGreaterThan(0);
    expect(vf.linearM.upper + vf.linearM.tall).toBeLessThanOrEqual(0.6 + 3.0 + 0.3);
  });

  it('L → un singur corp de colt; U → doua; coltul se scade o singura data din metri', () => {
    const l = kitchen('k', { layout: 'L_SHAPE', dimensions: { runA: 2.4, runB: 1.8, ceilingHeight: 2.6 }, wallCabinets: 'NO_WALL_CABINETS' });
    const u = kitchen('k', { layout: 'U_SHAPE', dimensions: { runA: 2.4, runB: 2.4, runC: 1.8, ceilingHeight: 2.6 } });
    expect(cabinetsOf([l]).filter((c) => c.tip === 'buc_colt')).toHaveLength(1);
    expect(cabinetsOf([u]).filter((c) => c.tip === 'buc_colt')).toHaveLength(2);
    const v = volumeOf(requestToDraft([l], FIRM), 1, null);
    // 2,4 + 1,8 − adancimea coltului (0,56) = 3,64 m (± toleranta modulelor)
    expect(Math.abs(v.linearM.lower - 3.64)).toBeLessThan(0.3);
    expect(v.flags).toContain('CORNER_DEDUCTED');
    // PARALLEL (v1): doua laturi, fara colt
    const p = kitchen('k', { layout: 'PARALLEL', dimensions: { runA: 2.4, runB: 2.4, ceilingHeight: 2.6 } }, 1);
    expect(cabinetsOf([p]).filter((c) => c.tip === 'buc_colt')).toHaveLength(0);
  });

  it('electrocasnicele → corpurile lor; frigiderul incorporabil → coloana din tavan; independent → fara coloana (semn)', () => {
    const k = (fridgeType: string) => straight(4.2, { appliances: ['OVEN', 'DISHWASHER', 'FRIDGE', 'HOOD'], fridgeType, dimensions: { runA: 4.2, ceilingHeight: 2.7 } });
    const built = cabinetsOf([k('BUILT_IN')]);
    const tips = built.map((c) => c.tip);
    expect(tips).toEqual(expect.arrayContaining(['buc_chiuveta', 'buc_corp_cuptor', 'buc_front_masina_vase', 'buc_coloana_frigider', 'buc_front_frigider', 'buc_hota']));
    expect(built.find((c) => c.tip === 'buc_coloana_frigider')!.inaltime).toBe(tallHeightFromCeiling(2700));
    const free = requestToDraft([k('FREESTANDING')], FIRM);
    expect(free.plans[0].plan.cabinets.some((c) => c.tip === 'buc_coloana_frigider')).toBe(false);
    expect(free.flags).toContain('APPLIANCE_SKIPPED');
    expect(tallHeightFromCeiling(2600)).toBe(2200);
    expect(tallHeightFromCeiling(3500)).toBe(2400);
    expect(tallHeightFromCeiling(2200)).toBe(2000);
  });

  it('insula → un rand de jos pe lungimea ei; corpurile poarta semnul „propunere”, nu „planul bucatariei”', () => {
    const k = straight(3, { hasIsland: true, dimensions: { runA: 3, ceilingHeight: 2.6, islandLength: 1.8, islandDepth: 0.9 } });
    const p = requestToDraft([k], FIRM);
    expect(p.flags).toContain('ISLAND');
    const island = p.plans[0].plan.cabinets.filter((c) => c.pozitie?.perete === 'I');
    expect(island.reduce((s, c) => s + c.latime, 0)).toBeGreaterThanOrEqual(1700);
    for (const c of p.plans[0].plan.cabinets) {
      expect(c.semne).toContain('proposal');
      expect(c.semne).not.toContain('kitchenPlan');
    }
  });

  it('o bucatarie cu plan 3D are intaietate (maparea OR-5a), fara propunere', () => {
    const kitchen3d = {
      version: 1,
      walls: [{ id: 'A', lengthMm: 2400 }],
      units: [{ id: 'u1', wall: 'A', level: 'BASE', kind: 'DOORS', offsetMm: 0, widthMm: 600 }],
    };
    const k = straight(3, { kitchen3d });
    const p = requestToDraft([k], FIRM);
    expect(p.plans[0].method).toBe('kitchen3d');
    expect(kitchenProposalPlan(k, FIRM)).toBeNull();
  });
});

describe('requestToDraft — camerele excluse si celelalte camere', () => {
  it('camera fara masuri → neacoperita, niciodata 3 m sau bucatarie', () => {
    const rooms: EstimateRoomInput[] = [
      { id: 'a', roomType: 'KITCHEN', flowVersion: 5, needsDesignHelp: true, answers: null },
      { id: 'b', roomType: 'BEDROOM', flowVersion: 4, needsDesignHelp: false, answers: null },
      { id: 'c', roomType: 'PIECES', flowVersion: 2, needsDesignHelp: false, answers: { note: 'x' } },
      { id: 'd', roomType: 'LIVING', flowVersion: 99, needsDesignHelp: false, answers: { dimensions: { tvUnitWidth: 2 } } },
      { id: 'e', roomType: 'LIVING', flowVersion: 5, needsDesignHelp: false, answers: { pieces: [] } },
      { id: 'f', roomType: 'KITCHEN', flowVersion: 5, needsDesignHelp: false, answers: { layout: 'STRAIGHT' } },
    ];
    const p = requestToDraft(rooms, FIRM);
    expect(p.plans).toHaveLength(0);
    expect(p.rooms.map((r) => [r.roomId, r.covered, r.reason])).toEqual([
      ['a', false, 'DESIGN_HELP'],
      ['b', false, 'NO_ANSWERS'],
      ['c', false, 'FREE_FORM'],
      ['d', false, 'UNKNOWN_FLOW'],
      ['e', false, 'NO_MEASURES'],
      ['f', false, 'NO_MEASURES'],
    ]);
    const v = volumeOf(p, 1, null);
    expect(v.status).toBe('FAILED');
    expect(v.cabinets).toBe(0);
    expect(v.linearM).toEqual({ lower: 0, upper: 0, tall: 0 });
  });

  it('latimile cerute → tipul lor, in module de cel mult 900 mm; cererea partiala → PARTIAL', () => {
    const bedroom: EstimateRoomInput = { id: 'bed', roomType: 'BEDROOM', flowVersion: 1, needsDesignHelp: false, answers: { dimensions: { spaceWidth: 2.5, ceilingHeight: 2.6 } } };
    const help: EstimateRoomInput = { id: 'h', roomType: 'OFFICE', flowVersion: 4, needsDesignHelp: true, answers: null };
    const p = requestToDraft([bedroom, help], FIRM);
    const cabs = p.plans[0].plan.cabinets;
    expect(cabs.map((c) => c.latime)).toEqual(splitWidth(2500));
    expect(cabs.every((c) => c.latime <= 900 && c.tip === 'dor_dulap')).toBe(true);
    expect(p.rooms[0]).toMatchObject({ covered: true, method: 'widths' });
    expect(p.rooms[0].flags).toEqual(expect.arrayContaining(['SPLIT_900', 'NEAR_TYPE']));
    expect(volumeOf(p, 1, null).status).toBe('PARTIAL');
  });

  it('estimarea firmei porneste de la cotele ei, doar unde clientul nu le-a dat (docs/23 §11); fara regulile ei nimic nu se schimba', () => {
    const own: ConstructionRules = { ...START_CONSTRUCTION, sizes: { ...START_CONSTRUCTION.sizes, wardrobeD: 610, dressingD: 480 }, fronts: { ...START_CONSTRUCTION.fronts, oneDoorUpToMm: 400 } };
    const bedroom: EstimateRoomInput = { id: 'bed', roomType: 'BEDROOM', flowVersion: 1, needsDesignHelp: false, answers: { dimensions: { spaceWidth: 1.7, ceilingHeight: 2.6 } } };
    const dressing: EstimateRoomInput = { id: 'dre', roomType: 'DRESSING', flowVersion: 5, needsDesignHelp: false, answers: { layout: 'LINEAR', dimensions: { runA: 2, wardrobeHeight: 2.3, ceilingHeight: 2.6 } } };
    const cabs = (room: EstimateRoomInput, k?: ConstructionRules | null) => requestToDraft([room], FIRM, k).plans[0].plan.cabinets;
    expect(cabs(bedroom, own).map((c) => [c.latime, c.adancime, c.usi])).toEqual([[850, 610, 3], [850, 610, 3]]);
    expect(cabs(bedroom).map((c) => [c.latime, c.adancime, c.usi])).toEqual([[850, 560, 2], [850, 560, 2]]);
    // inaltimea ceruta ramane
    expect(cabs(dressing, own).map((c) => [c.inaltime, c.adancime])).toEqual(cabs(dressing).map(() => [2300, 480]));
    for (const room of [bedroom, dressing]) expect(requestToDraft([room], FIRM, null)).toEqual(requestToDraft([room], FIRM));
  });

  it('splitWidth pastreaza suma exacta', () => {
    for (const w of [1, 899, 900, 901, 2500, 12_345]) {
      const parts = splitWidth(w);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(w);
      expect(Math.max(...parts)).toBeLessThanOrEqual(900);
    }
  });

  it('piesele 3D: maparea OR-5a (zone, piese fara corp), cu semnul produsului de completat', () => {
    const wardrobe: EstimateRoomInput = { id: 'w', roomType: 'PIECE_WARDROBE', flowVersion: 4, needsDesignHelp: false, answers: { config3d: defaultPieceConfig('WARDROBE'), material: 'PAL' } };
    const sofa: EstimateRoomInput = { id: 's', roomType: 'PIECE_SOFA', flowVersion: 3, needsDesignHelp: false, answers: { config3d: defaultPieceConfig('SOFA') } };
    const p = requestToDraft([wardrobe, sofa], FIRM);
    expect(p.plans.map((x) => x.method)).toEqual(['piece3d', 'piece3d']);
    expect(p.plans[0].plan.cabinets[0].zones).toBeTruthy();
    expect(p.flags).toContain('PRODUCT_TO_COMPLETE');
    // orele de referinta se calculeaza si pe corpuri cu zone si pe piesele OR-P
    expect(hoursOf([wardrobe])).toBeGreaterThan(0);
  });

  it('determinista si versionata: aceeasi intrare → aceeasi iesire', () => {
    const rooms = [straight(4.2, { appliances: ['OVEN'] }), { id: 'bed', roomType: 'BEDROOM', flowVersion: 1, needsDesignHelp: false, answers: { dimensions: { spaceWidth: 2.5, ceilingHeight: 2.6 } } }];
    const a = requestToDraft(rooms, FIRM);
    const b = requestToDraft(JSON.parse(JSON.stringify(rooms)), FIRM);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.mappingVersion).toBe(ESTIMATE_MAPPING_VERSION);
    expect(hoursOf(rooms)).toBe(hoursOf(rooms));
  });
});

describe('requestToDraft — reparatiile dupa revizie (OR-8a)', () => {
  const u = (b: number) => kitchen('k', { layout: 'U_SHAPE', wallCabinets: 'NO_WALL_CABINETS', dimensions: { runA: 3, runB: b, runC: 3, ceilingHeight: 2.6 } });
  it('U cu latura din mijloc scurta: bratele se impart pe B, suprapunerea se scade o data pe colt; sub 1,2 m un singur colt', () => {
    for (const b of [1.2, 1.5, 2.4]) {
      const p = requestToDraft([u(b)], FIRM);
      const corners = p.plans[0].plan.cabinets.filter((c) => c.tip === 'buc_colt');
      expect([b, corners.length]).toEqual([b, 2]);
      // bratele nu trec de latura B
      expect(corners.reduce((s, c) => s + (c.latime2 ?? 0), 0)).toBeLessThanOrEqual(b * 1000);
      const v = volumeOf(p, 1, null);
      expect([b, Math.abs(v.linearM.lower - (3 + b + 3 - 2 * 0.56)) < 0.35]).toEqual([b, true]);
    }
    const short = requestToDraft([u(1.0)], FIRM);
    expect(short.plans[0].plan.cabinets.filter((c) => c.tip === 'buc_colt')).toHaveLength(1);
    // un singur colt, dar inceputul lui C (sub bratul de pe B) ramane liber: suprapunerea B/C se scade si ea
    const lower = volumeOf(short, 1, null).linearM.lower;
    expect(lower).toBeGreaterThan(3 + 1.0 + 3 - 2 * 0.56 - 0.5);
    expect(lower).toBeLessThan(3 + 1.0 + 3 - 2 * 0.56 + 0.1);
  });

  it('„tavan lipsa” doar cand exista o coloana care il foloseste', () => {
    const noCeiling = (extra: Record<string, unknown>) => kitchen('k', { dimensions: { runA: 3.6 }, ...extra });
    expect(requestToDraft([noCeiling({})], FIRM).flags).not.toContain('DEFAULT_CEILING');
    const withTall = requestToDraft([noCeiling({ appliances: ['FRIDGE'], fridgeType: 'BUILT_IN' })], FIRM);
    expect(withTall.flags).toEqual(expect.arrayContaining(['DEFAULT_CEILING', 'TALL_FROM_CEILING']));
  });

  it('dulapul cu oglinda din baie se numara la metrii de sus, lavoarul la cei de jos', () => {
    const bath: EstimateRoomInput = { id: 'b', roomType: 'BATHROOM', flowVersion: 2, needsDesignHelp: false, answers: { piecesNeeded: ['VANITY_UNIT', 'MIRROR_CABINET'], dimensions: { vanityWidth: 0.8, mirrorWidth: 0.8, ceilingHeight: 2.6 } } };
    const v = volumeOf(requestToDraft([bath], FIRM), 1, null);
    expect(v.linearM).toMatchObject({ lower: 0.8, upper: 0.8 });
  });
});
