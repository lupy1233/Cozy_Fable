import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, buildEngineCatalog, buildScene, catalogRowsFromLegacy, newCabinetFromType, newFirmSections, sampleKitchenL, sceneInputFromPriced, sceneView, sceneVisuals } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import baseCatalog from '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import { pricingFromTotals, priceDraftLocal, type LocalEngine } from './price-local';
import { cabinetName, workspaceScene, workspaceSceneInput } from './scene-3d';
import type { QuotingCatalogItem } from './types';

/* OR-7a: 3D-ul din spatiul de lucru = aceeasi scena ca cea trimisa clientului (aceeasi asezare, aceleasi piese, aceleasi
   culori din catalog), construita din vederile pe corp ale listei (ambele cai de calcul, D-OR-26). Catalogul anonimizat (D-OR-5). */
const TODAY = '2026-07-22';
const eng: LocalEngine = { catalog: baseCatalog as never, resolved: undefined, warnings: [], today: TODAY, engineVersion: ENGINE_VERSION };
const item = (id: string, over: Partial<QuotingCatalogItem>): QuotingCatalogItem => ({
  id, rowId: id, source: 'test', group: 'SHEET', roleCode: 'PAL', name: 'Material de probă', nameEn: null, supplierName: null, supplierCode: null,
  unit: 'm2', thicknessMm: 18, colorHex: null, gloss: null, grain: null, priceStatus: 'OK', stale: false, active: true, ...over,
});

describe('OR-7a — scena 3D din spatiul de lucru', () => {
  const draft = sampleKitchenL() as unknown as QuotingDraft;
  const totals = priceDraftLocal(draft, eng);
  const views = pricingFromTotals(totals, 'local', ENGINE_VERSION, 'k').cabinets;
  const usedIds = [...new Set(views.flatMap((v) => v.layout?.panels.map((p) => p.materialId) ?? []).filter((x): x is string => !!x))];
  const catalog = usedIds.map((id, i) => item(id, { colorHex: i === 0 ? '#123456' : null, gloss: i === 0 ? 'GLOSS' : null, grain: i === 0 ? 'LENGTH' : null }));

  it('aceeasi vedere ca scena de pe server (asezare, piese, materiale)', () => {
    const fromViews = workspaceScene(draft, views, catalog);
    const input = sceneInputFromPriced(draft, totals as never, cabinetName);
    const visuals = sceneVisuals(catalog.map((c) => ({ id: c.id, group: c.group, colorHex: c.colorHex, gloss: c.gloss, grain: c.grain })));
    const reference = sceneView(buildScene(input.rooms, input.cabinets), visuals);
    expect(fromViews).toEqual(reference);
    expect(fromViews.rooms).toHaveLength(1);
    expect(fromViews.rooms[0].walls.map((w) => w.x1 - w.x0 !== 0 || w.z1 - w.z0 !== 0)).toEqual([true, true]);
    expect(fromViews.rooms[0].panels.length).toBeGreaterThan(50);
  });

  it('baia si dormitorul, ca pe server: masca si oglinda suspendate stau pe perete si cand lista le are la „jos”; marimile vin cu ele', () => {
    const unit = (tip: string, over: Record<string, unknown> = {}) => ({ ...newCabinetFromType(tip, tip, 'baie'), nume: tip, ...over });
    const bath = { camere: [{ id: 'baie', nume: 'Baie', tip: 'baie' }], corpuri: [
      unit('bai_masca_suspendata'), unit('bai_oglinda'), unit('bai_masca'), unit('bai_coloana'), unit('mob_pat'), unit('panou_capat'),
      { ...unit('bai_masca_suspendata', { sursa: { pozitie: { perete: 'B', ordine: 0, inaltimeMontajMm: 200 } } }), id: 'la 200' },
    ] } as unknown as QuotingDraft;
    const priced = priceDraftLocal(bath, eng), list = pricingFromTotals(priced, 'local', ENGINE_VERSION, 'k').cabinets, input = sceneInputFromPriced(bath, priced as never, cabinetName);
    expect(list.filter((v) => v.cabinetId === 'bai_masca_suspendata' || v.cabinetId === 'bai_oglinda').map((v) => v.zone)).toEqual(['base', 'base']);
    const scene = workspaceScene(bath, list, []);
    expect(scene).toEqual(sceneView(buildScene(input.rooms, input.cabinets), {}));
    expect(scene.rooms[0].items.filter((it) => it.hung).length).toBe(3);
    /* usile dulapului cu oglinda se vad ca oglinda, nu ca vitrina */
    const mirrored = new Set(scene.rooms[0].panels.filter((p) => scene.materials[p.m].mirrorGlass).map((p) => scene.rooms[0].items[p.i].name));
    expect([...mirrored]).toEqual(['bai_oglinda']);
  });

  it('firma cu regulile ei: corpul suspendat fara inaltime scrisa atarna la nivelul ei, ca pe server; cel cu inaltime scrisa ramane acolo', () => {
    const rows = catalogRowsFromLegacy(baseCatalog as never, { newId: (id) => id });
    const own = buildEngineCatalog({ supplierItems: [], selections: rows.selections, companyItems: rows.companyItems, roleDefaults: rows.roleDefaults, sections: newFirmSections(), rates: { eurRate: 5, eurRateUpdatedAt: null }, recipeSet: 'v2', withConstruction: true });
    const hung = (id: string, over: object = {}) => ({ ...newCabinetFromType('buc_suspendat', id, 'c'), ...over });
    const room = { camere: [{ id: 'c', nume: 'Bucătărie', tip: 'bucatarie' }], corpuri: [hung('a'), hung('b', { sursa: { pozitie: { perete: 'A', ordine: 1, inaltimeMontajMm: 1400 } } })] } as unknown as QuotingDraft;
    const priced = priceDraftLocal(room, { ...eng, catalog: own.catalog, resolved: own.resolved }), mine = workspaceSceneInput(room, pricingFromTotals(priced, 'local', ENGINE_VERSION, 'k').cabinets), server = sceneInputFromPriced(room, priced as never, cabinetName);
    expect(mine.cabinets.map((c) => c.mountMm)).toEqual([1558, 1558]);
    const heights = (input: typeof mine) => buildScene(input.rooms, input.cabinets).flatMap((r) => r.items.map((it) => [it.cabinetId, it.placement.y]));
    expect(heights(mine)).toEqual(heights(server));
    expect(Object.fromEntries(heights(mine))).toEqual({ a: 1558, b: 1400 });
  });

  it('culoarea, luciul si fibra din catalog; restul primeste culoarea neutra a categoriei', () => {
    const v = workspaceScene(draft, views, catalog);
    const fromCatalog = v.materials.filter((m) => m.fromCatalog);
    expect(fromCatalog).toContainEqual(expect.objectContaining({ color: '#123456', gloss: 'GLOSS', grain: true }));
    expect(v.materials.some((m) => !m.fromCatalog)).toBe(true);
  });

  it('fara id-uri de material, preturi sau surse in vedere', () => {
    const json = JSON.stringify(workspaceScene(draft, views, catalog));
    for (const id of usedIds) expect(json).not.toContain(id);
    expect(json).not.toMatch(/"(pret|cost|sale|sursa|materialId|cheie)"/);
  });

  it('corpurile fara desen sau scoase din ciorna nu apar; numele = cel scris, altfel tipul', () => {
    const fewer = views.slice(1);
    const v = workspaceScene(draft, fewer.map((x, i) => (i === 0 ? { ...x, layout: null } : x)), catalog);
    expect(v.rooms[0].items.length).toBe(views.length - 2);
    expect(cabinetName({ nume: '  Corp de probă ', tip: 'buc_baza' })).toBe('Corp de probă');
    expect(cabinetName({ nume: '', tip: 'buc_baza' })).toBe('Corp bază cu uși');
    expect(cabinetName({})).toBe('Corp');
  });

  it('revizie: camera fara nume se numeste „Cameră”, ca pe server (cadrul trimis), nu „Alte corpuri”', () => {
    const unnamed = { ...draft, camere: (draft.camere as unknown as Record<string, unknown>[]).map((c) => ({ ...c, nume: '  ' })) } as unknown as QuotingDraft;
    expect(workspaceScene(unnamed, views, catalog).rooms[0].name).toBe('Cameră');
  });
});
