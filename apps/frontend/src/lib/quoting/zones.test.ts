import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES, priceCabinetV2, resolveConstruction } from '@marketplace/pricing';
import { cabinetZonesSchema } from '@marketplace/shared';
import { ownProduction } from './own-production-fixture';
import { addSeries, templateCabinetForSave } from './series-templates';
import { newCabinet, updateCabinet, type DraftCabinet } from './workspace-model';
import {
  ZONE_PRESETS,
  clampSel,
  disableZonesPatch,
  enableZonesPatch,
  moveCellSeparator,
  moveColumnSeparator,
  removeCell,
  resolveDraftZones,
  setCellContent,
  setCellHeight,
  setColumnWidth,
  splitCell,
  splitColumn,
  zonesAllowed,
  zoneFrontTypes,
  zonesFromCabinet,
  zonesSummary,
  zonesTotal,
  zonesWithinLimits,
  type CabinetZones,
} from './zones';

// OR-Z — editarile zonelor (functii pure folosite de editorul din panou)
const words: Record<string, string> = { hanging: 'haine', shoes: 'pantofi', shelves: 'polițe', flap: 'clapetă', door: 'ușă', open: 'gol' };
const t = (k: string, v?: Record<string, number>) => {
  const key = k.replace('summary.', '');
  if (key === 'drawers') return `${v?.n} sertare`;
  if (key === 'columns') return `${v?.n} coloane`;
  return words[key] ?? k;
};
const wardrobe = (): DraftCabinet => ({ ...newCabinet('dulap'), latime: 1800, inaltime: 2400, adancime: 600 });

describe('OR-Z: zonele corpului (editor)', () => {
  it('presetarile trec schema din shared (aceeasi ca la salvare)', () => {
    for (const p of ZONE_PRESETS) expect(cabinetZonesSchema.safeParse(p.zones).success, p.key).toBe(true);
  });

  it('zonele doar pe carcasa standard', () => {
    expect(zonesAllowed('dulap')).toBe(true);
    expect(zonesAllowed('buc_baza')).toBe(true);
    // un tip cu alta forma decat standard (panou / front / masa / colt) nu are zone
    expect(['buc_colt', 'buc_jolly', 'buc_hota', 'panou_capat', 'hol_cuier', 'bir_birou'].some((k) => zonesAllowed(k))).toBe(false);
  });

  it('rezumatul din lista: „3 coloane: haine · polițe · polițe + 4 sertare”', () => {
    const z = ZONE_PRESETS.find((p) => p.key === 'wardrobe3')!.zones;
    expect(zonesSummary(z, t)).toBe('3 coloane: haine · polițe · polițe + 4 sertare');
    expect(zonesSummary({ columns: [{ cells: [{ type: 'DRAWERS', count: 4 }] }] }, t)).toBe('4 sertare');
    expect(zonesSummary(null, t)).toBeNull();
  });

  it('pornirea zonelor dintr-un dulap cu bara: coloanele egale peste 900 mm, campurile vechi golite', () => {
    const c = { ...wardrobe(), usi: 2, bara: true, polite: 0, sertare: 0 };
    const z = zonesFromCabinet(c, 18);
    expect(z.columns).toHaveLength(2);
    expect(z.columns.every((col) => col.cells[0].type === 'DOOR' && col.cells[0].fill === 'HANGING' && col.cells[0].doorLeaves === 1)).toBe(true);
    const patch = enableZonesPatch(c, z);
    expect(patch).toMatchObject({ usi: 0, sertare: 0, polite: 0, bara: false, inaltimeUsi: 0, zones: z });
  });

  it('„Fără zone” scoate cheia din ciorna si pune bucatile implicite ale tipului', () => {
    const c = { ...wardrobe(), zones: ZONE_PRESETS[0].zones };
    const d = updateCabinet({ camere: [], corpuri: [c], extra: [], ajustari: {} } as never, c.id, disableZonesPatch(c));
    const out = d.corpuri[0] as DraftCabinet;
    expect('zones' in out).toBe(false);
    expect(out.usi).toBe(newCabinet('dulap').usi);
  });

  it('impartirea si stergerea: coloana noua copiaza continutul, ultima coloana / ultimul compartiment nu se blocheaza', () => {
    let z: CabinetZones = { columns: [{ widthMm: 600, cells: [{ type: 'DOOR', fill: 'HANGING' }] }, { cells: [{ type: 'OPEN' }] }] };
    z = splitColumn(z, 0);
    expect(z.columns).toHaveLength(3);
    expect(z.columns[0].widthMm).toBeUndefined();
    expect(z.columns[1].cells[0]).toEqual({ type: 'DOOR', fill: 'HANGING' });
    z = splitCell(z, 1, 0);
    expect(z.columns[1].cells.map((c) => c.type)).toEqual(['DOOR', 'OPEN']);
    const r = removeCell(z, 1, 1)!;
    expect(r.columns[1].cells).toHaveLength(1);
    // ultima coloana stearsa: penultima devine ultima, fara cota blocata
    const two = removeCell(setColumnWidth(setColumnWidth(r, 0, 500), 1, 500), 2, 0)!;
    expect(two.columns).toHaveLength(2);
    expect(two.columns[1].widthMm).toBeUndefined();
    // singurul compartiment al singurei coloane: null (= fara zone)
    expect(removeCell({ columns: [{ cells: [{ type: 'OPEN' }] }] }, 0, 0)).toBeNull();
    // toate celelalte blocate: ultima nu mai primeste latime (ia restul); cu una libera, da
    expect(setColumnWidth(two, 1, 400)).toBe(two);
    expect(setColumnWidth(setColumnWidth(two, 0, null), 1, 400).columns[1].widthMm).toBe(400);
  });

  it('continutul: sertarele pierd interiorul, deschisul pierde materialul, numarul ramane in plafon', () => {
    let z: CabinetZones = { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 4, doorLeaves: 2, frontMaterialId: 'm1' }] }] };
    z = setCellContent(z, 0, 0, { type: 'DRAWERS', count: 99 });
    expect(z.columns[0].cells[0]).toEqual({ type: 'DRAWERS', count: 10, frontMaterialId: 'm1' });
    z = setCellContent(z, 0, 0, { type: 'OPEN', count: undefined });
    expect(z.columns[0].cells[0]).toEqual({ type: 'OPEN' });
    z = setCellContent(z, 0, 0, { fill: 'SHELVES' });
    expect(z.columns[0].cells[0].count).toBe(3);
    // joinAbove nu are sens pe primul compartiment
    expect(setCellContent(z, 0, 0, { type: 'DOOR', joinAbove: true }).columns[0].cells[0].joinAbove).toBeUndefined();
  });

  it('separatoarele: mutarea pastreaza suma si minimul, cu aceeasi geometrie ca motorul', () => {
    const c = { ...wardrobe(), zones: { columns: [{ cells: [{ type: 'OPEN' as const }] }, { cells: [{ type: 'OPEN' as const }, { type: 'DRAWERS' as const, count: 2 }] }] } };
    const res = resolveDraftZones(c, 18)!;
    expect(res.ok).toBe(true);
    const total = res.columns[0].width + res.columns[1].width;
    const moved = moveColumnSeparator(c.zones, res, 0, 100);
    const r2 = resolveDraftZones({ ...c, zones: moved }, 18)!;
    expect(r2.columns[0].width).toBe(Math.round(res.columns[0].width + 100));
    expect(r2.columns[0].width + r2.columns[1].width).toBeCloseTo(total, 0);
    // nu trece de minim (150 mm)
    const far = resolveDraftZones({ ...c, zones: moveColumnSeparator(c.zones, res, 0, -5000) }, 18)!;
    expect(far.columns[0].width).toBe(150);
    const cells = moveCellSeparator(c.zones, res, 1, 0, -200);
    expect(cells.columns[1].cells[0].heightMm).toBe(Math.round(res.columns[1].cells[0].height - 200));
    expect(setCellHeight(cells, 1, 0, null).columns[1].cells[0].heightMm).toBeUndefined();
  });

  it('selectia ramane valida dupa o stergere', () => {
    expect(clampSel({ columns: [{ cells: [{ type: 'OPEN' }] }] }, { col: 3, cell: 5 })).toEqual({ col: 0, cell: 0 });
    expect(clampSel(null, { col: 1, cell: 1 })).toEqual({ col: 0, cell: 0 });
  });
});

describe('OR-Z: zonele in serii, sabloane si schimbarea tipului', () => {
  const zoned = (): DraftCabinet => ({ ...wardrobe(), usi: 0, polite: 0, zones: { columns: [{ widthMm: 700, cells: [{ type: 'DOOR', fill: 'HANGING', frontMaterialId: 'm1' }] }, { cells: [{ type: 'DRAWERS', count: 3 }] }] } });
  const empty = { camere: [], corpuri: [], extra: [], ajustari: {} } as never;

  it('seria din corpul deschis (acelasi tip): zonele fara latimile blocate, pe fiecare latime', () => {
    const { draft } = addSeries(empty, 'dulap', [1200, 1600], undefined, zoned());
    const cs = draft.corpuri as DraftCabinet[];
    expect(cs).toHaveLength(2);
    for (const c of cs) {
      expect(c.zones?.columns.map((col) => col.widthMm)).toEqual([undefined, undefined]);
      expect(c.zones?.columns[1].cells[0]).toEqual({ type: 'DRAWERS', count: 3 });
      expect(c.usi).toBe(0);
    }
    // alt tip: fara zone
    const other = addSeries(empty, 'buc_baza', [600], undefined, zoned()).draft.corpuri[0] as DraftCabinet;
    expect(other.zones).toBeUndefined();
  });

  it('sablonul pastreaza zonele valide, fara materialele fetelor; zonele stricate cad', () => {
    const saved = templateCabinetForSave(zoned() as unknown as Record<string, unknown>);
    expect((saved.zones as CabinetZones).columns[0].cells[0]).toEqual({ type: 'DOOR', fill: 'HANGING' });
    expect((saved.zones as CabinetZones).columns[0].widthMm).toBe(700);
    const broken = templateCabinetForSave({ ...zoned(), zones: { columns: [] } } as unknown as Record<string, unknown>);
    expect(broken.zones).toBeUndefined();
  });

  it('schimbarea pe un tip fara carcasa standard scoate zonele; „Ca la proiect” la front scoate materialele din zone', () => {
    const c = zoned();
    const base = { camere: [], corpuri: [c], extra: [], ajustari: {} } as never;
    expect((updateCabinet(base, c.id, { tip: 'buc_colt' }).corpuri[0] as DraftCabinet).zones).toBeUndefined();
    expect((updateCabinet(base, c.id, { tip: 'buc_baza' }).corpuri[0] as DraftCabinet).zones).toBeTruthy();
    const cleared = updateCabinet(base, c.id, { palFrontId: '' }).corpuri[0] as DraftCabinet;
    expect(cleared.zones?.columns[0].cells[0].frontMaterialId).toBeUndefined();
  });
});

describe('OR-Z dupa revizie: pornirea din corp, limita pe corp, „Fără zone”', () => {
  const pieces = (z: CabinetZones) => {
    let usi = 0, polite = 0, bare = 0, sertare = 0;
    for (const col of z.columns) for (const c of col.cells) {
      if (c.type === 'DOOR' && !c.joinAbove) usi += c.doorLeaves ?? 1;
      if (c.fill === 'SHELVES') polite += c.count ?? 0;
      if (c.fill === 'HANGING') bare += c.count ?? 1;
      if (c.type === 'DRAWERS') sertare += c.count ?? 1;
    }
    return { usi, polite, bare, sertare };
  };
  it('dulapul cu bara si polite le pastreaza pe amandoua (aceeasi usa peste ele)', () => {
    const c = { ...wardrobe(), latime: 1000, usi: 2, bara: true, polite: 1, sertare: 0 };
    // ca motorul de azi: 2 compartimente (964 mm > 900), pe fiecare polita si bara (engine.js: P x nc, bara x nc)
    expect(pieces(zonesFromCabinet(c, 18))).toEqual({ usi: 2, polite: 2, bare: 2, sertare: 0 });
  });
  it('usile doar jos (inaltimeUsi): usa jos, politele deasupra in deschis', () => {
    const c = { ...newCabinet('liv_biblioteca'), latime: 900, inaltime: 2000, usi: 2, polite: 4, inaltimeUsi: 800 };
    const z = zonesFromCabinet(c, 18);
    expect(z.columns[0].cells.map((x) => x.type)).toEqual(['OPEN', 'DOOR']);
    expect(z.columns[0].cells[1].heightMm).toBe(800 - 18);
    expect(pieces(z)).toMatchObject({ usi: 2, polite: 4 });
  });
  it('un numar de usi care nu se imparte la coloane nu se inmulteste (2400 mm, 2 usi → 2 usi)', () => {
    const c = { ...wardrobe(), latime: 2400, usi: 2, bara: true, polite: 0, sertare: 0 };
    expect(pieces(zonesFromCabinet(c, 18)).usi).toBe(2);
  });
  it('un corp lat cu multe polite ramane in limita de 50 (schema de salvare trece)', () => {
    const c = { ...wardrobe(), latime: 3600, usi: 4, polite: 12, bara: false, sertare: 0 };
    const z = zonesFromCabinet(c, 18);
    expect(zonesWithinLimits(z)).toBe(true);
    expect(cabinetZonesSchema.safeParse(z).success).toBe(true);
  });
  it('editarile nu trec de 50 pe corp: numarul scade cat sa incapa, impartirea se vede ca imposibila', () => {
    const z: CabinetZones = { columns: Array.from({ length: 3 }, () => ({ cells: [{ type: 'OPEN' as const, fill: 'SHELVES' as const, count: 15 }] })) };
    expect(zonesTotal(z)).toBe(45);
    const up = setCellContent(z, 0, 0, { count: 20 });
    expect(zonesTotal(up)).toBe(50);
    expect(up.columns[0].cells[0].count).toBe(20);
    expect(zonesTotal(setCellContent(up, 1, 0, { count: 20 }))).toBe(50);
    expect(zonesWithinLimits(splitColumn(up, 0))).toBe(false);
  });
  it('bara si raftul de pantofi nu coboara sub 1 (politele pot fi 0)', () => {
    const z: CabinetZones = { columns: [{ cells: [{ type: 'OPEN', fill: 'HANGING' }] }] };
    expect(setCellContent(z, 0, 0, { count: 0 }).columns[0].cells[0].count).toBe(1);
    expect(setCellContent(z, 0, 0, { fill: 'SHOE_RACK', count: 0 }).columns[0].cells[0].count).toBe(1);
    expect(setCellContent(z, 0, 0, { fill: 'SHELVES', count: 0 }).columns[0].cells[0].count).toBe(0);
  });
  it('fetele dupa deschidere: fara fronturi → doar deschis / sertare; glisante → fara clapeta', () => {
    expect(zoneFrontTypes(newCabinet('dre_modul_polite'))).toEqual(['OPEN', 'DRAWERS']);
    expect(zoneFrontTypes(newCabinet('dor_dulap_glisant'))).toEqual(['OPEN', 'DOOR', 'DRAWERS']);
    expect(zoneFrontTypes(wardrobe())).toContain('FLAP');
  });
  it('„Fără zone” reface nisa si usile suprapuse ale tipului; pornirea goleste fronturile pe bucati', () => {
    const base = newCabinet('buc_coloana');
    const on = updateCabinet({ camere: [], corpuri: [{ ...base, fronts: [{ kind: 'DOOR', materialId: 'm1' }] } as DraftCabinet], extra: [], ajustari: {} } as never, base.id, enableZonesPatch({ ...base, fronts: [{ kind: 'DOOR', materialId: 'm1' }] } as DraftCabinet, zonesFromCabinet(base, 18)));
    const zoned = on.corpuri[0] as DraftCabinet;
    expect(zoned.fronts).toBeUndefined();
    expect(zoned.optiuni).toMatchObject({ usiStivuite: false, nisa: 0 });
    const off = updateCabinet(on, base.id, disableZonesPatch(zoned)).corpuri[0] as DraftCabinet;
    expect(off.optiuni?.nisa).toBe(base.optiuni?.nisa);
    expect(off.optiuni?.usiStivuite).toBe(base.optiuni?.usiStivuite);
  });
  it('schimbarea tipului unui corp cu zone pastreaza campurile vechi golite', () => {
    const c = { ...newCabinet('dor_comoda'), usi: 0, polite: 0, bara: false, sertare: 0, zones: ZONE_PRESETS[0].zones } as DraftCabinet;
    const out = updateCabinet({ camere: [], corpuri: [c], extra: [], ajustari: {} } as never, c.id, { tip: 'dor_dulap' }).corpuri[0] as DraftCabinet;
    expect(out.zones).toBeDefined();
    expect(out).toMatchObject({ usi: 0, polite: 0, bara: false, sertare: 0 });
  });
  it('seria cu zone goleste nisa si usile suprapuse ale tipului', () => {
    const model = { ...newCabinet('buc_coloana'), zones: { columns: [{ cells: [{ type: 'OPEN' as const }] }] } } as DraftCabinet;
    const { draft } = addSeries({ camere: [], corpuri: [], extra: [], ajustari: {} } as never, 'buc_coloana', [600], undefined, model);
    const added = draft.corpuri.at(-1) as DraftCabinet;
    expect(added.zones).toBeDefined();
    expect(added.optiuni).toMatchObject({ usiStivuite: false, nisa: 0 });
  });
  it('modulul cu sertare si polite fara usi: politele raman deasupra, sertarele de 200 mm jos (ca motorul de azi)', () => {
    const c = newCabinet('dre_modul_sertare');
    const z = zonesFromCabinet(c, 18);
    expect(z.columns[0].cells.map((x) => x.type)).toEqual(['OPEN', 'DRAWERS']);
    expect(pieces(z)).toMatchObject({ polite: Number(c.polite), sertare: Number(c.sertare) });
    expect(z.columns[0].cells[1].heightMm).toBe(Number(c.sertare) * 200 - 18);
  });
  it('numarul de usi ramane: 3 usi la 900 mm, 3 usi + 2 sertare la 1600 mm', () => {
    const a = { ...wardrobe(), latime: 900, usi: 3, bara: false, polite: 2, sertare: 0 };
    expect(pieces(zonesFromCabinet(a, 18)).usi).toBe(3);
    const b = { ...newCabinet('liv_comoda_tv'), latime: 1600, usi: 3, sertare: 2 };
    expect(pieces(zonesFromCabinet(b, 18))).toMatchObject({ usi: 3, sertare: 2 });
  });
  it('un corp cu zone trecut pe un tip fara carcasa standard ia bucatile noului tip (nu 0)', () => {
    const c = { ...newCabinet('buc_baza'), usi: 0, polite: 0, sertare: 0, bara: false, zones: ZONE_PRESETS[0].zones } as DraftCabinet;
    const d = { camere: [], corpuri: [c], extra: [], ajustari: {} } as never;
    const fridge = updateCabinet(d, c.id, { tip: 'buc_front_frigider' }).corpuri[0] as DraftCabinet;
    expect(fridge.zones).toBeUndefined();
    expect(fridge.usi).toBe(newCabinet('buc_front_frigider').usi);
    const jolly = updateCabinet(d, c.id, { tip: 'buc_jolly' }).corpuri[0] as DraftCabinet;
    expect(jolly.polite).toBe(newCabinet('buc_jolly').polite);
  });
  it('tragerea unui separator nu blocheaza toate compartimentele', () => {
    const c = { ...wardrobe(), zones: { columns: [{ cells: [{ type: 'OPEN' as const }, { type: 'OPEN' as const, heightMm: 400 }, { type: 'OPEN' as const, heightMm: 500 }] }] } };
    const res = resolveDraftZones(c, 18)!;
    const moved = moveCellSeparator(c.zones, res, 0, 0, 100);
    expect(moved.columns[0].cells.every((x) => x.heightMm !== undefined)).toBe(false);
  });
  it('aceleasi piese ca motorul de azi cand usile nu se impart la compartimente (polite x compartimente, o bara pe compartiment)', () => {
    // 2400 mm: 3 compartimente azi; 2 usi → 2 coloane, dar 3 polite si 3 bare
    const a = { ...newCabinet('dor_dulap'), latime: 2400, usi: 2, polite: 1, bara: true, sertare: 0 };
    expect(pieces(zonesFromCabinet(a, 18))).toEqual({ usi: 2, polite: 3, bare: 3, sertare: 0 });
    // o usa pe 3 compartimente: o coloana cu 6 polite si 3 bare
    const b = { ...newCabinet('hol_dulap'), latime: 2400, usi: 1, polite: 2, bara: true };
    expect(pieces(zonesFromCabinet(b, 18))).toMatchObject({ usi: 1, polite: 6, bare: 3 });
    // modul cu sertare si polite, 1000 mm: 2 compartimente de polite raman (6 polite), sertarele 2 + 1
    const m = { ...newCabinet('dre_modul_sertare'), latime: 1000 };
    const z = zonesFromCabinet(m, 18);
    expect(z.columns).toHaveLength(2);
    expect(pieces(z)).toMatchObject({ polite: Number(m.polite) * 2, sertare: Number(m.sertare) });
  });
});

// pornirea „din corpul de azi” da aceleasi usi, sertare, polite si bare ca motorul de azi, pe toate tipurile cu carcasa
// standard (catalogul anonimizat al testelor de pret)
describe('OR-Z: pornirea zonelor = piesele de azi', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json'), 'utf8'));
  // abateri stiute (docs/19 „Probleme cunoscute dupa OR-Z” 8–9): coloanele cu nisa (zonele inlocuiesc nisa si polita ei);
  // comoda TV de 2400 mm, la care motorul de azi scoate usile (nu au loc sub sertarele pe toata latimea), iar zonele le pun
  const known = (tip: string, latime: number) => ['buc_coloana', 'buc_coloana_sertar', 'buc_coloana_frigider', 'buc_corp_cuptor'].includes(tip) || (tip === 'liv_comoda_tv' && latime === 2400);
  const shelves = (r: any) => r.panouri.filter((x: any) => x.role === 'SHELF' && !/Despărțitor/.test(x.nume)).reduce((n: number, x: any) => n + x.buc, 0);
  it('toate tipurile standard, la latimea implicita, 1000, 1600 si 2400 mm', () => {
    const diffs: string[] = [];
    for (const [tip, def] of Object.entries(CABINET_TYPES as Record<string, any>)) {
      if ((def.forma || 'standard') !== 'standard') continue;
      for (const latime of [def.dims.latime, 1000, 1600, 2400]) {
        if (known(tip, latime)) continue;
        const c = { ...newCabinet(tip), latime } as any;
        const azi: any = priceCabinetV2(c, catalog, { today: '2026-01-01' });
        const z = zonesFromCabinet(c, azi.grosime);
        const cu: any = priceCabinetV2({ ...c, ...enableZonesPatch(c, z) }, catalog, { today: '2026-01-01' });
        const a = [azi.usiReale, azi.sertareReale, shelves(azi), c.bara ? azi.compartimente : 0];
        const b = [cu.usiReale, cu.sertareReale, shelves(cu), cu.nrBare];
        if (a.join() !== b.join()) diffs.push(`${tip} ${latime}: azi ${a} / zone ${b}`);
      }
    }
    expect(diffs).toEqual([]);
  });
  it('cu campurile schimbate de om, zonele de pornire se rezolva mereu (altfel nimic din interior n-ar intra in pret)', () => {
    const bad: string[] = [];
    const variants: Record<string, (c: any) => any> = {
      sertare: (c) => ({ sertare: Number(c.sertare ?? 0) + 2 }),
      polite: (c) => ({ polite: Number(c.polite ?? 0) + 1 }),
      inaltimeUsi: (c) => (Number(c.usi ?? 0) > 0 ? { inaltimeUsi: Math.round(c.inaltime / 2), sertare: 1 } : {}),
      usi3: () => ({ usi: 3 }),
      bara: () => ({ bara: true }),
    };
    for (const [tip, def] of Object.entries(CABINET_TYPES as Record<string, any>)) {
      if ((def.forma || 'standard') !== 'standard') continue;
      for (const latime of [def.dims.latime, 1600]) {
        for (const [name, v] of Object.entries(variants)) {
          const base = { ...newCabinet(tip), latime } as any;
          const c = { ...base, ...v(base) };
          const z = zonesFromCabinet(c, 18);
          const r: any = priceCabinetV2({ ...c, ...enableZonesPatch(c, z) }, catalog, { today: '2026-01-01' });
          if (!r.zoneAplicate || !cabinetZonesSchema.safeParse(z).success) bad.push(`${tip} ${latime} ${name}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
  it('glisante: o coloana pe usa (3 usi la 1800 mm raman 3); usile doar jos cu sertare: usa doar pana la inaltimeUsi, bara pastrata', () => {
    const g = { ...newCabinet('dor_dulap_glisant'), latime: 1800, usi: 3 } as any;
    const rg: any = priceCabinetV2({ ...g, ...enableZonesPatch(g, zonesFromCabinet(g, 18)) }, catalog, { today: '2026-01-01' });
    expect(rg.usiReale).toBe(3);
    const d = { ...newCabinet('dor_dulap'), latime: 1000, usi: 2, sertare: 2, bara: true, inaltimeUsi: 1200 } as any;
    const z = zonesFromCabinet(d, 18);
    // sus deschis: politele peste bara; apoi usa pana la inaltimeUsi (fara sertare), sertarele jos
    expect(z.columns[0].cells.map((x) => x.type)).toEqual(['OPEN', 'OPEN', 'DOOR', 'DRAWERS']);
    expect(z.columns[0].cells[2].heightMm).toBe(1200 - 18 - (200 - 18) - 18);
    expect(z.columns.flatMap((col) => col.cells).filter((x) => x.fill === 'HANGING').length).toBe(2);
  });
  it('glisante: fara coloana in plus la 2 usi pe un corp ingust; inaltimeUsi ignorata (usile glisante pe toata inaltimea); usa jos nu se micsoreaza cand sus nu incape', () => {
    const narrow = { ...newCabinet('dor_dulap_glisant'), latime: 900 } as any;
    expect(zonesFromCabinet(narrow, 18).columns).toHaveLength(1);
    const lib = { ...newCabinet('liv_biblioteca'), optiuni: { ...newCabinet('liv_biblioteca').optiuni, deschidere: 'glisante' } } as any;
    expect(zonesFromCabinet(lib, 18).columns.every((col) => col.cells.every((x) => x.type === 'DOOR'))).toBe(true);
    const tall = { ...newCabinet('custom'), latime: 800, inaltime: 2200, usi: 2, polite: 3, bara: true, inaltimeUsi: 1800, sertare: 0 } as any;
    const z = zonesFromCabinet(tall, 18);
    expect(z.columns[0].cells.find((x) => x.type === 'DOOR')?.heightMm).toBe(1800 - 18);
    expect(resolveDraftZones({ ...tall, zones: z }, 18)?.ok).toBe(true);
  });
  it('la firma cu regulile ei, coloanele de pornire sunt compartimentele calculate de motor', () => {
    const own = resolveConstruction(), widths = [600, 900, 936, 950, 999, 1000, 1500, 1836, 1860, 1900, 1980, 1990, 2400];
    const rows = widths.map((latime) => ({ ...newCabinet('custom', 'x', own), latime, inaltime: 750, adancime: 560, usi: 0, polite: 1, sertare: 0, bara: false }));
    const { model } = ownProduction({}, {}, rows.map(({ id: _id, ...c }) => ({ ...c, optiuni: { subBlat: true } })));
    const engine = model.cabinets.map((c) => 1 + model.parts.filter((p) => p.cabinetId === c.id && p.kind === 'DIVIDER').reduce((n, p) => n + p.quantity, 0));
    expect(rows.map((c) => zonesFromCabinet(c, 18, own).columns.length)).toEqual(engine);
    // regula ei nu e cea de dinainte: intre 936 si 1000 mm nu mai vine perete despartitor
    expect(engine.slice(0, 6)).toEqual([1, 1, 1, 1, 1, 2]);
    expect(zonesFromCabinet(rows[3], 18).columns).toHaveLength(2);
  });
});
