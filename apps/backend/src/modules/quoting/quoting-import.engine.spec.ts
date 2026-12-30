import { buildEngineCatalog, CABINET_TYPES, catalogRowsFromLegacy, draftEdit, priceCabinetV2, production, ratesFromLegacySettings, type EngineCatalog } from '@marketplace/pricing';
import { productionForDraft } from '@marketplace/pricing/dist/compute/draft-compute';
import { PIECE3D_KINDS, defaultPieceConfig, initialPieceConfig, planForRoom, quotingDraftSchema, type ImportFirmDefaults, type Kitchen3d, type PieceConfig3d } from '@marketplace/shared';
import { GOLDEN_TODAY, goldenCatalog } from '../../test/quoting-fixtures';
import { importedCabinetId, materializeCabinet, QuotingImportService } from './quoting-import.service';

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

  const KITCHEN: Kitchen3d = {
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
  const kitchenPlan = (kitchen: Kitchen3d, defaults: ImportFirmDefaults) => planForRoom({ id: 'r-buc', roomType: 'KITCHEN', answers: { kitchen3d: kitchen } }, defaults)!;

  it('bucataria de proba (D-OR-33) trece prin motor fara nimic ignorat', () => {
    const plan = kitchenPlan(KITCHEN, firm(100));
    expect(plan.origin).toBe('kitchen3d');
    for (const { c, r } of priceAll(plan, 100)) {
      expect([c.id, lostOf(r.avertizari)]).toEqual([c.id, []]);
    }
  });

  describe('o firma cu regulile ei de constructie (docs/23 §11)', () => {
    let id = 0;
    const engineOf = (construction?: AnyRec): EngineCatalog => {
      const rows = catalogRowsFromLegacy(catalog as never, { newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}` });
      const own = construction ? { sections: { ...rows.sections, production: { construction } }, withConstruction: true } : {};
      return buildEngineCatalog({ supplierItems: [], ...rows, ...own, rates: ratesFromLegacySettings(catalog.setari), recipeSet: 'v2' } as never);
    };
    const defaultsOf = (eng: EngineCatalog) => QuotingImportService.prototype.firmDefaults.call(null, eng);
    // toate felurile de corpuri, cu latimea tipului lor si nicio alta cota
    const EVERY: Kitchen3d = {
      ...KITCHEN,
      walls: [{ id: 'A', lengthMm: 20_000 }, { id: 'B', lengthMm: 2400 }],
      units: ([
        ['BASE', 'DOORS', 600], ['BASE', 'SINK', 800], ['BASE', 'DRAWERS', 600], ['BASE', 'OVEN', 600], ['BASE', 'DISHWASHER', 600], ['BASE', 'CORNER', 900],
        ['WALL', 'DOORS', 600], ['WALL', 'FLAP', 800], ['WALL', 'HOOD', 600], ['TALL', 'PANTRY', 600], ['TALL', 'OVEN', 600], ['TALL', 'FRIDGE', 600],
      ] as const).map(([level, kind, widthMm], i) => ({ id: `e${i}`, wall: 'A', level, kind, widthMm, offsetMm: kind === 'CORNER' ? 0 : 900 * (i + 1), ...(kind === 'CORNER' ? { corner: { otherWall: 'B', armMm: 900 } } : {}) })),
    };
    const fields = (c: AnyRec) => [c.tip, c.latime, c.inaltime, c.adancime, c.usi, (c.optiuni as AnyRec).tipSertar];

    it('corpul adus din cerere fara cote e chiar corpul nou al firmei din spatiul de lucru; fara regulile ei, cel de pana acum', () => {
      for (const construction of [{}, { sizes: { baseH: 790, baseD: 515, wallH: 700, wallD: 340, tallD: 590 }, fronts: { gapMm: 3.5, oneDoorUpToMm: 450 }, drawers: { box: 'METAL' } }]) {
        const eng = engineOf(construction);
        const own = eng.resolved.rules.construction!;
        const plan = kitchenPlan(EVERY, defaultsOf(eng));
        expect(plan.cabinets).toHaveLength(EVERY.units.length + 1); // coloana frigiderului aduce si fronturile lui
        for (const spec of plan.cabinets) expect(fields(materializeCabinet(spec, plan, 'cam', BATCH, undefined, own))).toEqual(fields(draftEdit.newCabinet(spec.tip, '', own)));
      }
      const eng = engineOf();
      expect(defaultsOf(eng)).not.toHaveProperty('kitchen');
      const plan = kitchenPlan(EVERY, defaultsOf(eng));
      expect(plan).toEqual(kitchenPlan(EVERY, { ...defaultsOf(eng), kitchen: undefined }));
      for (const spec of plan.cabinets) {
        const { latime, inaltime, adancime } = draftEdit.newCabinet(spec.tip, '');
        expect([spec.tip, spec.latime, spec.inaltime, spec.adancime]).toEqual([spec.tip, latime, inaltime, adancime]);
        expect(materializeCabinet(spec, plan, 'cam', BATCH, undefined, null)).toEqual(materializeCabinet(spec, plan, 'cam', BATCH));
      }
    });

    it('coloanele din cerere ajung la nivelul corpurilor suspendate, iar cuptorul are nisa firmei; fara regulile ei, 2140 si 600', () => {
      const talls = (eng: EngineCatalog) => kitchenPlan({
        ...KITCHEN, walls: [{ id: 'A', lengthMm: 6000 }],
        units: (['OVEN', 'FRIDGE', 'PANTRY', 'FILLER'] as const).map((kind, i) => ({ id: `t${i}`, wall: 'A', level: 'TALL', kind, offsetMm: 600 * i, widthMm: kind === 'FILLER' ? 50 : 600 })),
      }, defaultsOf(eng)).cabinets.filter((c) => c.tip !== 'buc_front_frigider').map((c) => [c.tip, c.inaltime, c.optiuni.nisa]);
      const expected = (height: number, oven: number, /* coloana de depozitare: fara nisa la firma cu regulile ei */ pantry?: number) => [['buc_coloana', height, oven], ['buc_coloana_frigider', height, 1780], ['buc_coloana', height, pantry], ['panou_umplere', height, undefined]];
      expect(talls(engineOf())).toEqual(expected(2140, 600));
      expect(talls(engineOf({}))).toEqual(expected(2158, 590, 0));
      expect(talls(engineOf({ sizes: { baseH: 720, wallH: 900 } }))).toEqual(expected(720 + 38 + 650 + 900, 590, 0));
    });

    it('corpurile late din cerere au in motor o placa langa fiecare usa, la orice latime', () => {
      const eng = engineOf({});
      const own = eng.resolved.rules.construction!;
      const widths = Array.from({ length: 14 }, (_, i) => 1450 + 100 * i); // pana la 2750
      const units = [
        // etalon: cu patru usi, ca inainte, un corp de 2200 ramane cu doua usi fara placa
        { level: 'BASE' as const, kind: 'DOORS' as const, widthMm: 2200, doors: 4 },
        ...widths.flatMap((widthMm) => [
          { level: 'BASE' as const, kind: 'DOORS' as const, widthMm }, { level: 'WALL' as const, kind: 'DOORS' as const, widthMm }, { level: 'BASE' as const, kind: 'SINK' as const, widthMm },
        ]),
      ];
      // fiecare corp singur in planul lui, ca sa nu conteze lungimea peretilor
      const plans = units.map((u, i) => kitchenPlan({ ...KITCHEN, walls: [{ id: 'A', lengthMm: 6000 }], units: [{ id: `w${i}`, wall: 'A', offsetMm: 0, ...u }] }, defaultsOf(eng)));
      const corpuri = plans.map((plan) => ({ ...materializeCabinet(plan.cabinets[0], plan, 'cam', BATCH, undefined, own), palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id }));
      const draft = { camere: [{ id: 'cam', tip: 'bucatarie' }], corpuri, extra: [], ajustari: {} };
      const { model } = productionForDraft(draft as never, eng as never, GOLDEN_TODAY, production.resolveProductionRules({}, { construction: own }));
      const bare = (id: string) => model.issues.filter((i) => i.code === 'HINGE_NO_PANEL' && i.cabinetId === id).length;
      expect([corpuri[0].usi, bare(corpuri[0].id)]).toEqual([4, 2]);
      units.forEach(({ level, kind, widthMm }, i) => {
        const { usi, id } = corpuri[i];
        if (!i) return;
        expect([level, kind, widthMm, bare(id)]).toEqual([level, kind, widthMm, 0]);
        // sub chiuveta nu se pune perete despartitor: doua usi, fiecare pe laterala ei
        if (kind === 'SINK') expect([widthMm, usi]).toEqual([widthMm, 2]);
        else expect([widthMm, widthMm / Number(usi) <= own.fronts.oneDoorUpToMm]).toEqual([widthMm, true]);
      });
    });

    it('bucataria si dulapul clientului trec prin motorul firmei fara nimic ignorat; picioarele cerute de client raman', () => {
      const eng = engineOf({ drawers: { box: 'METAL' } });
      const own = eng.resolved.rules.construction!;
      const legs = { ...defaultPieceConfig('DRESSER'), legs: true };
      const plans = [kitchenPlan(KITCHEN, defaultsOf(eng)), planForRoom(room('WARDROBE', defaultPieceConfig('WARDROBE')), defaultsOf(eng))!, planForRoom(room('DRESSER', legs), defaultsOf(eng))!];
      for (const plan of plans) for (const spec of plan.cabinets) {
        const c = materializeCabinet(spec, plan, 'cam', BATCH, undefined, own) as unknown as AnyRec;
        const r = priceCabinetV2({ ...c, palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id } as never, eng.catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', resolved: eng.resolved } as never) as unknown as AnyRec & { avertizari: string[]; zoneAplicate: boolean };
        expect([c.id, c.tip, lostOf(r.avertizari)]).toEqual([c.id, c.tip, []]);
        if (c.zones) expect([c.id, r.zoneAplicate]).toEqual([c.id, true]);
      }
      const [, , dresser] = plans;
      expect((materializeCabinet(dresser.cabinets[0], dresser, 'cam', BATCH, undefined, own) as unknown as { optiuni: AnyRec }).optiuni).toMatchObject({ soclu: 'picioare', tipSertar: 'tandembox' });
    });
  });
});
