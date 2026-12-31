import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, buildScene, production, sampleKitchenL, sceneInputFromPriced, scenePlacements, sceneView, type SceneRoom } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { boardBox, spreadRoom } from '@/components/production3d/room-boards';
import { fromProduction } from '@/components/production3d/room-production';
import { ownIndex } from './own-production-fixture';
import baseCatalog from '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import { pricingFromTotals, priceDraftLocal, type LocalEngine } from './price-local';
import { productionIndex, type ProductionIndex } from './production-model';
import { draftRooms, roomEntries, versionRooms, wallsBehindBacks } from './production-room';
import { cabinetName } from './scene-3d';

/* docs/23 — locurile din camera intreaga: aceleasi ca in oferta, din ciorna, dintr-o versiune si, fara costuri, din marimile productiei.
   Bucataria in L de proba, plus un dormitor inventat (dulapuri, doua noptiere la fel, birou, un corp cu zone). Catalogul e cel anonimizat (D-OR-5). */
const TODAY = '2026-07-22';
const eng: LocalEngine = { catalog: baseCatalog as never, resolved: undefined, warnings: [], today: TODAY, engineVersion: ENGINE_VERSION };
const unit = (id: string, tip: string, over: Record<string, unknown>) => ({ id, tip, cameraId: 'dormitor', cantitate: 1, usi: 0, sertare: 0, polite: 0, optiuni: {}, ...over });
const kitchen = sampleKitchenL();
const draft = {
  camere: [...kitchen.camere, { id: 'dormitor', nume: 'Dormitor', tip: 'dormitor' }],
  corpuri: [
    ...kitchen.corpuri,
    unit('d1', 'dor_dulap', { latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 4, sertare: 2, bara: true }),
    unit('d2', 'dor_comoda', { latime: 1000, inaltime: 800, adancime: 450, sertare: 6 }),
    unit('d3', 'dor_noptiera', { latime: 450, inaltime: 500, adancime: 400, sertare: 1, usi: 1, cantitate: 2 }),
    unit('d4', 'bir_birou', { latime: 1400, inaltime: 750, adancime: 600 }),
  ],
} as unknown as QuotingDraft;
const totals = priceDraftLocal(draft, eng), views = pricingFromTotals(totals, 'local', ENGINE_VERSION, 'k').cabinets;
const { model } = production.productionResult(draft as never, baseCatalog as never, { azi: TODAY });
const index: ProductionIndex = productionIndex({ model, plan: { version: 1, settings: production.DEFAULT_CUT_SETTINGS, materials: [] }, rules: production.DEFAULT_PRODUCTION_RULES, fingerprint: 'X', source: 'DRAFT', versionNo: null, rulesSource: 'DEFAULT', projectNumber: 'OF-1', projectTitle: 'Probă' });
const reference = (() => { const input = sceneInputFromPriced(draft, totals as never, cabinetName); return buildScene(input.rooms, input.cabinets); })();
const items = (r: SceneRoom) => r.items.map(({ cabinetId, copy, nr, name, wall, placement }) => ({ cabinetId, copy, nr, name, wall, placement }));
const places = (rooms: readonly SceneRoom[]) => rooms.map((r) => ({ id: r.id, name: r.name, walls: r.walls, items: items(r) }));
/* rezultatul primit de cine nu vede costurile: fara randurile corpurilor (salesOfferView) */
const REDUCED = { totals: {}, cabinets: [] };
/* inghetarea scrie locurile si peretii in datele versiunii (withFrozenPlacements, pe server) */
const frozen = (() => {
  const { cabinets, walls } = scenePlacements(reference), d = draft as unknown as { camere: Record<string, unknown>[]; corpuri: Record<string, unknown>[] };
  return { ...d, corpuri: d.corpuri.map((c) => ({ ...c, amplasare: cabinets.get(String(c.id)) })), camere: d.camere.map((c) => ({ ...c, pereti: walls.get(String(c.id)) })) };
})();

describe('camera intreaga: unde sta fiecare corp', () => {
  it('ciorna: exact locurile din oferta', () => {
    const rooms = draftRooms(index, draft as never, views);
    expect(places(rooms)).toEqual(places(reference));
    expect(rooms.map((r) => [r.panels, r.bounds])).toEqual(reference.map((r) => [r.panels, r.bounds]));
    expect(rooms.map((r) => r.items.length)).toEqual([kitchen.corpuri.length, 5]);
  });

  it('versiunea: aceleasi locuri, cu si fara asezarea scrisa la inghetare', () => {
    expect(places(versionRooms(index, draft, totals))).toEqual(places(reference));
    expect(versionRooms(index, frozen, totals).map((r) => r.items.map((i) => i.placement))).toEqual(reference.map((r) => r.items.map((i) => i.placement)));
  });

  it('fara desenul corpurilor (cine nu vede costurile), marimile din productie dau aceleasi locuri', () => {
    for (const rooms of [draftRooms(index, draft as never, []), versionRooms(index, draft, REDUCED)]) expect(places(rooms)).toEqual(places(reference));
    expect(versionRooms(index, frozen, REDUCED).map((r) => r.items.map((i) => i.placement))).toEqual(reference.map((r) => r.items.map((i) => i.placement)));
    /* si marginile camerei raman aproape aceleasi: din ele se incadreaza imaginea */
    versionRooms(index, draft, REDUCED).forEach((r, i) => {
      for (const side of ['min', 'max'] as const) r.bounds[side].forEach((v, k) => expect(Math.abs(v - reference[i].bounds[side][k]), `${r.name} ${side} ${k}`).toBeLessThan(60));
    });
    /* un singur corp fara desen nu le muta pe celelalte */
    expect(places(draftRooms(index, draft as never, views.map((v) => (v.cabinetId === 'k-a2' ? { ...v, layout: null } : v))))).toEqual(places(reference));
  });

  it('firma cu regulile ei, fara desenul corpurilor: corpul suspendat atarna la nivelul firmei, nu la cel obisnuit', () => {
    const hung = { tip: 'buc_suspendat', latime: 600, inaltime: 720, adancime: 320, usi: 1, polite: 2, sertare: 0, palId: 'alb', palFrontId: 'alb', optiuni: { soclu: 'fara' } };
    const own = ownIndex({}, {}, [hung]), room = { camere: [{ id: 'camera', tip: 'bucatarie', nume: 'Bucătărie' }], corpuri: [{ ...hung, id: 'corp-1', cameraId: 'camera', cantitate: 1 }] };
    expect(draftRooms(own, room, []).flatMap((r) => r.items.map((it) => it.placement.y))).toEqual([1558]);
    expect(draftRooms({ ...own, dto: { ...own.dto, construction: undefined } } as ProductionIndex, room, []).flatMap((r) => r.items.map((it) => it.placement.y))).toEqual([1450]);
  });

  it('„orientativ” e doar despre loc: coltul pus la capatul peretelui nu e, cel fara loc sigur e', () => {
    expect(reference[0].approximate).toBe(true);
    expect(draftRooms(index, draft as never, views).map((r) => [r.approximate, r.items.some((i) => i.approximate)])).toEqual([[false, false], [false, false]]);
    /* doua colturi la rand: al doilea nu are colt al lui pe perete */
    const twice = { ...(draft as unknown as Record<string, unknown>), corpuri: kitchen.corpuri.map((c) => (c.id === 'k-a1' ? { ...c, cantitate: 2 } : c)) };
    const [room] = draftRooms(index, twice, views.map((v) => (v.cabinetId === 'k-a1' ? { ...v, quantity: 2 } : v)));
    expect(room.approximate).toBe(true);
    expect(roomEntries(index, room).every((e) => e.flags.includes('APPROXIMATE'))).toBe(true);
  });

  it('lista paginii are corpurile in ordinea scenei 3D, cu aceleasi semne', () => {
    for (const room of [...reference, ...draftRooms(index, draft as never, views)]) {
      expect(roomEntries(index, room).map((e) => ({ id: e.cabinet.id, copy: e.copy, flags: e.flags }))).toEqual(fromProduction(model, room).cabinets.map((c) => ({ id: c.id, copy: c.copy, flags: c.flags })));
    }
    expect(roomEntries(index, reference[0]).filter((e) => e.flags.includes('CORNER_HAND')).length).toBe(1);
    expect(roomEntries(index, reference[1]).filter((e) => e.cabinet.id === 'd3').map((e) => e.copy)).toEqual([0, 1]);
  });

  it('lampa si umbra de sub mobila cuprind din prima camera desfacuta oricat (room-canvas.tsx), deci glisorul nu le face din nou', () => {
    for (const room of reference) {
      const [plan] = sceneView([room], {}).rooms, lit = spreadRoom(plan, 1).bounds;
      for (const t of [0, 0.3, 0.7, 1]) {
        const { min, max } = spreadRoom(plan, t).bounds;
        for (const k of [0, 2]) {
          expect(min[k], `${room.name} ${t}`).toBeGreaterThanOrEqual(lit.min[k] - 1e-6);
          expect(max[k], `${room.name} ${t}`).toBeLessThanOrEqual(lit.max[k] + 1e-6);
        }
      }
    }
  });

  it('peretii desenati trec in spatele spatelui de HDF, care altfel are fata chiar in planul lor', () => {
    for (const room of reference) {
      const [plan] = sceneView([room], {}).rooms, shell = wallsBehindBacks(plan);
      const line = (r: typeof plan, i: number) => { const w = r.walls[i]; return w.x0 === w.x1 ? ([0, w.x0] as const) : ([2, w.z0] as const); };
      const boards = fromProduction(model, room).boards.map(boardBox);
      plan.walls.forEach((_, i) => {
        const [axis, before] = line(plan, i), [same, now] = line(shell, i), faces = boards.map((b) => b.max[axis]);
        expect(same).toBe(axis);
        expect(faces.filter((f) => Math.abs(f - before) < 0.01).length, `${room.name} ${i}`).toBeGreaterThan(0);
        expect(Math.min(...faces.map((f) => Math.abs(f - now)))).toBeGreaterThan(1);
      });
      /* la colt peretii se intalnesc tot intr-un punct, iar podeaua se opreste tot in ei */
      const ends = (r: typeof plan) => new Set(r.walls.flatMap((w) => [`${w.x0}/${w.z0}`, `${w.x1}/${w.z1}`])).size;
      expect(ends(shell)).toBe(ends(plan));
      expect([shell.bounds.min[0], shell.bounds.min[2]]).toEqual([plan.bounds.min[0] - 4, plan.bounds.min[2] - 4]);
    }
  });

  it('corpurile scoase intre timp si camerele fara nimic de facut lipsesc, fara eroare', () => {
    const fewer = { ...(draft as unknown as Record<string, unknown>), corpuri: kitchen.corpuri.slice(2) };
    expect(draftRooms(index, fewer, views).map((r) => r.items.length)).toEqual([kitchen.corpuri.length - 2]);
    expect(draftRooms(index, {}, views)).toEqual([]);
    expect(versionRooms(index, null, null)).toEqual([]);
  });
});
