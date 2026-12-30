import { buildEngineCatalog, CABINET_TYPES, catalogRowsFromLegacy, draftEdit, ratesFromLegacySettings, type EngineCatalog } from '@marketplace/pricing';
import { AI_RESPONSE_MAX_CHARS, aiSketchResponseSchema, quotingDraftSchema, readMaterialNote, type AiSketchResponse, type QuotingDraft } from '@marketplace/shared';
import { GOLDEN_TODAY, goldenCatalog } from '../../test/quoting-fixtures';
import { AI_KITCHEN_FIXTURE, aiCabinet, aiMaterial } from '../../test/quoting-ai-fixtures';
import { aiUserText } from './ai/quoting-ai.prompt';
import { aiCabinetTypeIds, aiMaterialMenu, mapAiResponse, ownStartSizes } from './quoting-ai.mapping';
import { priceDraft } from '../../test/engine-inline';

/* OR-5 — testul de aur al problemei PO: „fronturi PAL sus, MDF jos” scris in mentiuni ajunge pe corpuri fara corecturi de
   mana. Raspunsul AI e o inregistrare inventata (fara apel la Claude); catalogul e cel anonimizat (D-OR-5). */
type AnyRec = Record<string, unknown>;
const READ = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const BATCH = '00000000-0000-4000-8000-0000000000b1';

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
function engine(construction?: AnyRec): EngineCatalog {
  const cat = goldenCatalog();
  const rows = catalogRowsFromLegacy(cat as never, { newId });
  const own = construction ? { sections: { ...rows.sections, production: { construction } }, withConstruction: true } : {};
  return buildEngineCatalog({ supplierItems: [], ...rows, ...own, rates: ratesFromLegacySettings(cat.setari), recipeSet: 'v2' } as never);
}
const eng = engine();
const groupOf = (id: unknown) => eng.items.find((it) => it.engineId === id)?.row.group;

function draftOf(resp: AiSketchResponse, note: string): QuotingDraft {
  const rooms = mapAiResponse(aiSketchResponseSchema.parse(resp), readMaterialNote(note), eng, READ, BATCH);
  return quotingDraftSchema.parse({ camere: rooms.map((r) => r.room), corpuri: rooms.flatMap((r) => r.cabinets), extra: [], ajustari: {} });
}
/** grupa catalogului pe fiecare front al fiecarui corp (din rezultatul motorului: frontPeMaterial) */
function frontGroups(draft: QuotingDraft): Record<string, string[]> {
  const out = priceDraft(draft, eng, GOLDEN_TODAY) as AnyRec & { rezultate: { corp: AnyRec; r: AnyRec & { frontPeMaterial: Record<string, AnyRec> } }[]; avertizari: string[] };
  expect(out.rezultate).toHaveLength(draft.corpuri.length);
  const res: Record<string, string[]> = {};
  draft.corpuri.forEach((c, i) => {
    res[c.id] = [...new Set(Object.keys(out.rezultate[i].r.frontPeMaterial).map((id) => groupOf(id) ?? `?${id}`))].sort();
  });
  return res;
}

describe('OR-5: maparea raspunsului AI', () => {
  it('catalogul de test are PAL si MDF (altfel testul de aur n-ar spune nimic)', () => {
    const menu = aiMaterialMenu(eng);
    expect(menu.some((m) => m.group === 'SHEET')).toBe(true);
    expect(menu.some((m) => m.group === 'MDF_FINISHED')).toBe(true);
  });

  it('AUR: „fronturi PAL sus, MDF jos” — modelul a citit corect → suspendatele PAL, bazele MDF', () => {
    const g = frontGroups(draftOf(AI_KITCHEN_FIXTURE, 'Fronturi PAL sus, MDF jos.'));
    expect(g).toMatchObject({
      'ai-0a1b2c3d4e5f-0-0-0': ['MDF_FINISHED'], // baza cu usi
      'ai-0a1b2c3d4e5f-0-0-1': ['MDF_FINISHED'], // baza cu sertare
      'ai-0a1b2c3d4e5f-0-0-2': ['SHEET'], // suspendat
      'ai-0a1b2c3d4e5f-0-0-3': ['SHEET'], // suspendat
    });
  });

  it('AUR: modelul a ratat mentiunea (zone goale sau inversate) → mentiunea firmei repara singura', () => {
    const wrong = structuredClone(AI_KITCHEN_FIXTURE);
    wrong.camere[0].frontJos = aiMaterial('PAL', 'PRESUPUNERE');
    wrong.camere[0].frontSus = aiMaterial('MDF', 'PRESUPUNERE');
    // si o suprascriere pe corp care contrazice mentiunea: nu trece
    wrong.camere[0].pereti[0].corpuri[2].materialFront = aiMaterial('MDF', 'SCHITA');
    const g = frontGroups(draftOf(wrong, 'fronturi PAL sus și MDF jos'));
    expect(g['ai-0a1b2c3d4e5f-0-0-0']).toEqual(['MDF_FINISHED']);
    expect(g['ai-0a1b2c3d4e5f-0-0-1']).toEqual(['MDF_FINISHED']);
    expect(g['ai-0a1b2c3d4e5f-0-0-2']).toEqual(['SHEET']);
    expect(g['ai-0a1b2c3d4e5f-0-0-3']).toEqual(['SHEET']);
  });

  it('fara mentiune si fara materiale de la model: nimic pe camera (implicitele firmei), fara semn de material', () => {
    const blank = structuredClone(AI_KITCHEN_FIXTURE);
    for (const k of ['materialCorp', 'frontJos', 'frontSus', 'frontColoane', 'blat'] as const) blank.camere[0][k] = aiMaterial('', '');
    const rooms = mapAiResponse(aiSketchResponseSchema.parse(blank), {}, eng, READ, BATCH);
    expect((rooms[0].room as AnyRec).zoneMaterials).toBeUndefined();
    for (const c of rooms[0].cabinets) expect((c.sursa as AnyRec).semne).toEqual(['ai']);
  });

  it('CAPCANA motorului: un corp cu carcasa proprie isi pastreaza frontul zonei (palFrontId scris explicit)', () => {
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere[0].materialCorp = aiMaterial('PAL', 'SCHITA');
    r.camere[0].pereti[0].corpuri[0].materialCorp = aiMaterial('MDF', 'SCHITA');
    const draft = draftOf(r, 'Fronturi PAL sus, MDF jos.');
    const c0 = draft.corpuri[0] as AnyRec;
    expect(groupOf(c0.palId)).toBe('MDF_FINISHED');
    expect(groupOf(c0.palFrontId)).toBe('MDF_FINISHED');
    const g = frontGroups(draft);
    expect(g['ai-0a1b2c3d4e5f-0-0-0']).toEqual(['MDF_FINISHED']);
    // si invers: carcasa PAL pe o baza cu fronturi MDF nu le face PAL
    const r2 = structuredClone(AI_KITCHEN_FIXTURE);
    r2.camere[0].materialCorp = aiMaterial('MDF', 'SCHITA');
    r2.camere[0].pereti[0].corpuri[0].materialCorp = aiMaterial('PAL', 'SCHITA');
    const d2 = draftOf(r2, 'Fronturi PAL sus, MDF jos.');
    expect(frontGroups(d2)['ai-0a1b2c3d4e5f-0-0-0']).toEqual(['MDF_FINISHED']);
  });

  it('coloanele: frontul coloanelor din mentiuni pe toate usile coloanei (nu frontul de jos)', () => {
    // grupe diferite: daca o usa a coloanei ar lua frontul de jos (MDF), ar aparea si MDF_FINISHED
    const g = frontGroups(draftOf(AI_KITCHEN_FIXTURE, 'MDF sus, MDF jos, coloanele PAL'));
    expect(g['ai-0a1b2c3d4e5f-0-1-0']).toEqual(['SHEET']);
    expect(g['ai-0a1b2c3d4e5f-0-0-0']).toEqual(['MDF_FINISHED']);
  });

  it('un front anume (usa a doua) cu alt material intra in fronts[] pe indice', () => {
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere[0].pereti[0].corpuri[0].fronturi = [{ fel: 'DOOR', index: 1, material: aiMaterial('PAL', 'SCHITA') }];
    const draft = draftOf(r, '');
    expect((draft.corpuri[0] as AnyRec).fronts).toEqual([{ kind: 'DOOR' }, { kind: 'DOOR', materialId: expect.any(String) }]);
    expect(frontGroups(draft)['ai-0a1b2c3d4e5f-0-0-0']).toEqual(['MDF_FINISHED', 'SHEET']);
  });

  describe('cotele pe care schita nu le spune (docs/23 §11)', () => {
    const firm = engine({ sizes: { baseH: 790, wardrobeD: 610 }, drawers: { box: 'METAL' } });
    const { baseD } = firm.resolved.rules.construction!.sizes;
    const size = (c: AnyRec) => [c.latime, c.inaltime, c.adancime];
    const read = (e: EngineCatalog, over: Partial<ReturnType<typeof aiCabinet>> & { tip: string }) => {
      const r = structuredClone(AI_KITCHEN_FIXTURE);
      r.camere[0].pereti[0].corpuri = [aiCabinet(over)];
      const room = mapAiResponse(aiSketchResponseSchema.parse(r), {}, e, READ, BATCH)[0];
      // lista aratata firmei spune aceleasi cote ca ciorna
      expect(size(room.dto.cabinets[0] as unknown as AnyRec)).toEqual(size(room.cabinets[0]));
      return room.cabinets[0] as AnyRec;
    };

    it('sunt cele cu care porneste firma un corp nou, la fiecare tip; fara regulile ei, ale tipului', () => {
      const own = firm.resolved.rules.construction!;
      expect(own.sizes).toMatchObject({ baseH: 790, wardrobeD: 610 });
      for (const tip of aiCabinetTypeIds()) {
        expect([tip, size(read(firm, { tip }))]).toEqual([tip, size(draftEdit.newCabinet(tip, '', own))]);
        const { dims } = (CABINET_TYPES as unknown as Record<string, { dims: AnyRec }>)[tip];
        expect([tip, size(read(eng, { tip }))]).toEqual([tip, size(dims)]);
      }
    });

    it('cota si usile citite din schita raman', () => {
      const c = read(firm, { tip: 'buc_baza', latimeMm: 1200, inaltimeMm: 742, usi: 3 });
      expect([...size(c), c.usi, (c.optiuni as AnyRec).tipSertar]).toEqual([1200, 742, baseD, 3, 'bile']);
    });

    it('modelul primeste cotele si sertarele firmei, ca sa nu le scrie el pe cele din lista tipurilor; altfel textul ramane cel de pana acum', () => {
      const text = (e: EngineCatalog) => aiUserText({ eng: e, note: '', hints: {}, imageCount: 1 });
      expect(ownStartSizes(eng)).toEqual([]);
      const lines = ownStartSizes(firm);
      expect(lines).toEqual(expect.arrayContaining([`buc_baza: 600×790×${baseD}`, 'dor_dulap: 1000×2200×610']));
      expect(lines.filter((l) => l.startsWith('mob_pat:'))).toEqual([]);
      const added = text(firm).split('\n').filter((l) => !text(eng).split('\n').includes(l));
      expect(added).toEqual([expect.stringMatching(/^COTELE CU CARE PORNESTE FIRMA/), ...lines.map((l) => `  ${l}`), expect.stringContaining('tipSertar = "tandembox"')]);
      const other = text(engine({ fronts: { oneDoorUpToMm: 650 } }));
      for (const said of ['o usa pana la latimea de 650 mm', 'tipSertar = "bile"', 'soclu = "plinta"']) expect([said, other.includes(said)]).toEqual([said, true]);
    });
  });

  it('corp cu zone (OR-Z): usile, sertarele si politele trec in zone; motorul le pune in pret', () => {
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere.push({
      ...structuredClone(AI_KITCHEN_FIXTURE.camere[0]),
      tip: 'dormitor',
      nume: 'Dormitor',
      pereti: [{
        eticheta: 'perete', lungimeMm: 2400, legatDreapta: -1,
        corpuri: [aiCabinet({
          tip: 'dor_dulap', latimeMm: 1600, inaltimeMm: 2400, adancimeMm: 600, usi: 3, sertare: 2,
          zone: [
            { latimeMm: 800, compartimente: [{ fel: 'DOOR', umplere: 'HANGING', numar: 1, inaltimeMm: 0, foi: 2, material: aiMaterial('', '') }] },
            { latimeMm: 0, compartimente: [
              { fel: 'OPEN', umplere: 'SHELVES', numar: 4, inaltimeMm: 0, foi: 0, material: aiMaterial('', '') },
              { fel: 'DRAWERS', umplere: '', numar: 3, inaltimeMm: 600, foi: 0, material: aiMaterial('', '') },
            ] },
          ],
        })],
      }],
    });
    const draft = draftOf(r, '');
    const c = draft.corpuri.find((x) => x.tip === 'dor_dulap') as AnyRec;
    expect(c).toMatchObject({ usi: 0, sertare: 0, polite: 0 });
    expect((c.zones as AnyRec & { columns: unknown[] }).columns).toHaveLength(2);
    const out = priceDraft(draft, eng, GOLDEN_TODAY) as AnyRec & { rezultate: { r: AnyRec & { zoneAplicate?: boolean } }[] };
    const idx = draft.corpuri.indexOf(c as never);
    expect(out.rezultate[idx].r.zoneAplicate).toBe(true);
  });

  it('piesa fara corp (OR-P) si produsul cumparat: piesa validata, produsul cu semnul „alege”', () => {
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere[0].pereti[0].corpuri.push(
      aiCabinet({ tip: 'mob_masa', latimeMm: 1600, inaltimeMm: 750, adancimeMm: 900, piesa: { depozitare: '', baza: '', forma: 'EXTENDABLE', stil: '', tablie: false, tapitat: false, rama: false, picioare: 4 } }),
      aiCabinet({ tip: 'prod_canapea', produs: 'canapea extensibila' }),
    );
    const draft = draftOf(r, '');
    const masa = draft.corpuri.find((x) => x.tip === 'mob_masa') as AnyRec;
    expect(masa.piesa).toEqual({ forma: 'EXTENDABLE', picioare: 4 });
    const can = draft.corpuri.find((x) => x.tip === 'prod_canapea') as AnyRec;
    expect(can.produsId).toBeNull();
    expect((can.sursa as AnyRec).semne).toContain('product');
  });

  it('revizia: compartimentul / frontul cu aceeasi categorie ca zona nu inlocuieste decorul ales pe zona', () => {
    const mdfs = eng.items.filter((it) => it.row.group === 'MDF_FINISHED' && it.active && it.row.isActive);
    expect(mdfs.length).toBeGreaterThan(1);
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    const chosen = mdfs[mdfs.length - 1];
    r.camere[0].frontJos = { categorie: 'MDF', materialId: chosen.engineId, decor: '', sursa: 'SCHITA' };
    const base = r.camere[0].pereti[0].corpuri[0];
    base.fronturi = [{ fel: 'DOOR', index: 1, material: aiMaterial('MDF', 'SCHITA') }];
    r.camere[0].pereti[0].corpuri.push(aiCabinet({
      tip: 'buc_baza', latimeMm: 800, inaltimeMm: 720, adancimeMm: 560,
      zone: [{ latimeMm: 0, compartimente: [{ fel: 'DOOR', umplere: 'SHELVES', numar: 1, inaltimeMm: 0, foi: 2, material: aiMaterial('MDF', 'SCHITA') }] }],
    }));
    const rooms = mapAiResponse(aiSketchResponseSchema.parse(r), {}, eng, READ, BATCH);
    expect(((rooms[0].room as AnyRec).zoneMaterials as AnyRec).frontLower).toBe(chosen.engineId);
    const [first] = rooms[0].cabinets;
    const zoned = rooms[0].cabinets.find((c) => (c as AnyRec).zones) as AnyRec & { zones: { columns: { cells: AnyRec[] }[] } };
    expect((first as AnyRec).fronts).toBeUndefined();
    expect(zoned.zones.columns[0].cells[0].frontMaterialId).toBeUndefined();
    // un PAL pe compartiment (alta categorie) se scrie in continuare
    const r2 = structuredClone(r);
    r2.camere[0].pereti[0].corpuri.at(-1)!.zone[0].compartimente[0].material = aiMaterial('PAL', 'SCHITA');
    const z2 = mapAiResponse(aiSketchResponseSchema.parse(r2), {}, eng, READ, BATCH)[0].cabinets.find((c) => (c as AnyRec).zones) as AnyRec & { zones: { columns: { cells: AnyRec[] }[] } };
    expect(groupOf(z2.zones.columns[0].cells[0].frontMaterialId)).toBe('SHEET');
  });

  it('un tip necunoscut devine „custom”; materialId inventat nu se scrie; categoria fara articol → semnul „front”', () => {
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere[0].pereti[0].corpuri[0].tip = 'tip_inventat';
    r.camere[0].frontJos = { categorie: 'MDF', materialId: 'id-inventat', decor: '', sursa: 'SCHITA' };
    r.camere[0].frontColoane = aiMaterial('LEMN_MASIV', 'MENTIUNE');
    const rooms = mapAiResponse(r, {}, eng, READ, BATCH);
    expect(rooms[0].cabinets[0].tip).toBe('custom');
    const zm = (rooms[0].room as AnyRec).zoneMaterials as AnyRec;
    expect(zm.frontLower).not.toBe('id-inventat');
    expect(groupOf(zm.frontLower)).toBe('MDF_FINISHED');
    expect(zm.frontTall).toBeUndefined();
    expect(rooms[0].dto.materials.frontTall).toMatchObject({ id: null, flag: 'front' });
    const col = rooms[0].cabinets.find((c) => c.tip === 'buc_coloana')!;
    expect((col.sursa as AnyRec).semne).toContain('front');
  });

  it('cheile si id-urile sunt deterministe (al doilea „Adauga” recunoaste corpurile)', () => {
    const a = mapAiResponse(AI_KITCHEN_FIXTURE, {}, eng, READ, BATCH);
    const b = mapAiResponse(AI_KITCHEN_FIXTURE, {}, eng, READ, BATCH);
    expect(a.map((r) => r.cabinets.map((c) => c.id))).toEqual(b.map((r) => r.cabinets.map((c) => c.id)));
    expect((a[0].cabinets[0].sursa as AnyRec).cheie).toBe('ai:0a1b2c3d4e5f:0-0-0');
  });

  it('observatia si increderea AI raman pe corp (sursa.nota / incredere) si trec validarea ciornei', () => {
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere[0].pereti[0].corpuri[1].observatii = '  Sertarele par push-to-open.  ';
    r.camere[0].pereti[0].corpuri[1].incredere = 'mica';
    const d = draftOf(r, '');
    expect(d.corpuri[1].sursa).toMatchObject({ nota: 'Sertarele par push-to-open.', incredere: 'mica' });
    expect((d.corpuri[0].sursa as AnyRec).nota).toBeUndefined();
  });

  it('textele modelului intra in proiect mascate (numele corpului / camerei, observatia)', () => {
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere[0].nume = 'Bucatarie, sunati la 0722 123 456';
    r.camere[0].pereti[0].corpuri[0].nume = 'Baza proba@example.test';
    r.camere[0].pereti[0].corpuri[0].observatii = 'clientul: 0722123456';
    const d = draftOf(r, '');
    const text = JSON.stringify(d);
    for (const leak of ['0722', '123 456', 'proba@example.test']) expect([leak, text.includes(leak)]).toEqual([leak, false]);
  });

  it('un raspuns prea mare ca sa revina la „Adauga” (peste 1 MB) e refuzat de schema (citirea se restituie)', () => {
    const cell = { fel: 'OPEN' as const, umplere: 'SHELVES' as const, numar: 4, inaltimeMm: 0, foi: 0, material: aiMaterial('MDF_VOPSIT', 'PRESUPUNERE') };
    const corp = aiCabinet({ tip: 'dor_dulap', latimeMm: 3000, inaltimeMm: 2400, adancimeMm: 600, observatii: 'x'.repeat(500), zone: Array.from({ length: 10 }, () => ({ latimeMm: 0, compartimente: Array.from({ length: 10 }, () => cell) })) });
    const r = structuredClone(AI_KITCHEN_FIXTURE);
    r.camere = [{ ...r.camere[0], pereti: Array.from({ length: 5 }, () => ({ eticheta: 'P', lungimeMm: 3000, legatDreapta: -1, corpuri: Array.from({ length: 40 }, () => corp) })) }];
    expect(JSON.stringify(r).length).toBeGreaterThan(AI_RESPONSE_MAX_CHARS);
    const res = aiSketchResponseSchema.safeParse(r);
    expect(res.success).toBe(false);
    // acelasi raspuns cu 20 de corpuri trece
    r.camere[0].pereti = r.camere[0].pereti.slice(0, 1).map((w) => ({ ...w, corpuri: w.corpuri.slice(0, 20) }));
    expect(aiSketchResponseSchema.safeParse(r).success).toBe(true);
  });

  it('tipurile trimise modelului sunt toate in motor, fara cele ascunse', () => {
    const ids = aiCabinetTypeIds();
    expect(ids).toContain('buc_baza');
    expect(ids).toContain('mob_pat');
    expect(ids).not.toContain('corp_baza');
  });
});
