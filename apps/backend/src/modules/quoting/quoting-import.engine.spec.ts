import { CABINET_TYPES, priceCabinetV2 } from '@marketplace/pricing';
import { PIECE3D_KINDS, defaultPieceConfig, initialPieceConfig, planForRoom, quotingDraftSchema, type ImportFirmDefaults, type Kitchen3d, type PieceConfig3d } from '@marketplace/shared';
import { GOLDEN_TODAY, goldenCatalog } from '../../test/quoting-fixtures';
import { importedCabinetId, materializeCabinet } from './quoting-import.service';

// OR-5a — fiecare piesa pe care o poate face clientul in configurator, importata cu fiecare soclu de firma, trece prin
// motorul de pret: tipul exista, motorul nu arunca, zonele intra in pret (zoneAplicate) si nicio avertizare nu spune ca
// ceva din piesa a fost ignorat sau lasat in afara pretului. Catalogul anonimizat (D-OR-5), date inventate.
type AnyRec = Record<string, unknown>;
const catalog = goldenCatalog();
const BATCH = '00000000-0000-4000-8000-0000000000b1';
// avertizarile care ar insemna ca importul a construit un corp pe care motorul nu-l citeste intreg
const LOST = /ignorate|NU au fost incluse|NU a fost inclusă|nu încap|Dimensiuni invalide|nu se aplică doar|lipsește din catalog|nu există în catalog/;
// rolurile mobilierului (OR-P: picioare, lamele, oglinda) lipsesc din catalogul vechi al testelor; la firma ele sunt
// articolele catalogului ei, iar spatiul de lucru le arata „de completat” — nu tin de mapare
const FIRM_CATALOG_ROLE = /^Rolul „(FURNITURE_LEG|BED_SLATS|MIRROR_GLASS|MIRROR_MOUNT)" nu are articol ales/;
const lostOf = (av: string[]) => av.filter((a) => LOST.test(a) && !FIRM_CATALOG_ROLE.test(a));

const firm = (plinthHeightMm: number): ImportFirmDefaults => ({ plinthHeightMm, plinthHeightKitchenMm: 120, frontDefaultGroup: 'SHEET', carcassDefaultGroup: 'SHEET' });
const room = (kind: string, config: PieceConfig3d) => ({ id: 'r-proba', roomType: `PIECE_${kind}`, answers: { config3d: config, material: 'PAL' } });

function priceAll(plan: NonNullable<ReturnType<typeof planForRoom>>, plinthHeightMm: number) {
  const cabinets = plan.cabinets.map((spec) => materializeCabinet(spec, plan, 'cam', BATCH));
  return cabinets.map((c) => {
    expect([c.tip, c.tip in CABINET_TYPES]).toEqual([c.tip, true]);
    // materialele vin din proiect (ca in spatiul de lucru): aici primul PAL si primul blat din catalog
    const withMaterials = { ...c, palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id, ...(catalog.blaturi?.length ? { blatId: catalog.blaturi[0].id } : {}) };
    const r = priceCabinetV2(withMaterials as never, catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', rules: { plinthHeightMm } }) as unknown as AnyRec & { avertizari: string[]; zoneAplicate: boolean };
    return { c, r };
  });
}

describe('OR-5a: piesele importate prin motor', () => {
  for (const plinth of [0, 60, 100, 150]) {
    for (const kind of PIECE3D_KINDS) {
      for (const [label, make] of [['implicit', defaultPieceConfig], ['initial', initialPieceConfig]] as const) {
        it(`${kind} (${label}), soclul firmei ${plinth} mm`, () => {
          const plan = planForRoom(room(kind, make(kind)), firm(plinth))!;
          expect(plan.problem).toBeNull();
          for (const { c, r } of priceAll(plan, plinth)) {
            const lost = lostOf(r.avertizari);
            expect([c.id, lost]).toEqual([c.id, []]);
            if ((c as AnyRec).zones) expect([c.id, r.zoneAplicate]).toEqual([c.id, true]);
          }
        });
      }
    }
  }

  it('id-ul corpului: determinist, curatat, cel mult 64 de caractere', () => {
    expect(importedCabinetId('r-1', 'main')).toBe('imp-r-1-main');
    expect(importedCabinetId('r 1', 'u:k1')).toBe('imp-r_1-u:k1');
    expect(importedCabinetId('x'.repeat(80), 'main')).toHaveLength(64);
  });

  it('materializarea: implicitele tipului, optiunile importului peste ele, sursa cu lotul; ciorna trece schema', () => {
    const plan = planForRoom(room('WARDROBE', defaultPieceConfig('WARDROBE')), firm(100))!;
    const c = materializeCabinet(plan.cabinets[0], plan, 'cam', BATCH) as unknown as AnyRec & { optiuni: AnyRec; sursa: AnyRec };
    expect(c.sursa).toMatchObject({ cheie: 'room:r-proba', lot: BATCH, parte: plan.cabinets[0].parte });
    expect(c.optiuni.soclu).toBe(plan.cabinets[0].optiuni.soclu);
    expect(Object.keys(c)).not.toContain('semne');
    expect(Object.keys(c)).not.toContain('parte');
    const draft = { camere: [{ id: 'cam', tip: plan.roomKind }], corpuri: [c], extra: [], ajustari: {} };
    expect(quotingDraftSchema.safeParse(draft).success).toBe(true);
  });

  it('bucataria de proba (D-OR-33) trece prin motor fara nimic ignorat', () => {
    const kitchen: Kitchen3d = {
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
    const plan = planForRoom({ id: 'r-buc', roomType: 'KITCHEN', answers: { kitchen3d: kitchen } }, firm(100))!;
    expect(plan.origin).toBe('kitchen3d');
    for (const { c, r } of priceAll(plan, 100)) {
      expect([c.id, lostOf(r.avertizari)]).toEqual([c.id, []]);
    }
  });
});
