import { priceOfferV2, type SceneRoom } from '@marketplace/pricing';
import {
  defaultPieceConfig, initialPieceConfig, normalizePieceConfig, quotingDraftSchema, studioRoomPlan,
  type Piece3dKind, type PieceConfig3d, type QuotingDraft, type RequestStudioSceneData, type StudioDraftData, type StudioOpening, type StudioPlacement, type StudioRotation,
} from '@marketplace/shared';
import { withIdempotentOperation } from '../../common/idempotency/idempotent-operation';
import { GOLDEN_TODAY, goldenCatalog } from '../../test/quoting-fixtures';
import { QuotingImportService, productionOnUpdate } from './quoting-import.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { sceneOf } from './scene/quoting-scene.model';

// Camera din Studio 3D in proiect: importul din cerere (camera noua, a doua oara, camera asezata de firma, actualizarea, anularea,
// cererile vechi fara scena) si proiectul nou din Studio. Serviciile adevarate peste o baza tinuta in memorie (doar tabelele
// atinse); aceleasi scenarii pe PostgreSQL sunt in quoting-import.integration.spec.ts. Date inventate.
type AnyRec = Record<string, any>;
const COMPANY = 'co-1', USER = 'u-1', SLOT = 'slot-1', REQUEST = 'req-1';
const CTX = { companyId: COMPANY, memberRole: 'OWNER' } as never;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function memoryDb() {
  const state = { projects: [] as AnyRec[], sources: [] as AnyRec[], receipts: [] as AnyRec[], numbers: 0, clock: 0 };
  const same = (row: AnyRec, where: AnyRec) => Object.entries(where).every(([k, v]) => (v === null ? row[k] == null : row[k] === v));
  const write = (row: AnyRec, data: AnyRec) => {
    for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment : v && typeof v === 'object' ? (k === 'previousState' && !('batchId' in v) ? null : v instanceof Date ? v : clone(v)) : v;
    if (!('updatedAt' in data)) row.updatedAt = new Date(++state.clock * 1000);
  };
  const db: AnyRec = {
    claimSlot: { findFirst: async () => ({ id: SLOT, status: 'ACTIVE', requestId: REQUEST }) },
    requestVersion: { aggregate: async () => ({ _max: { version: 1 } }) },
    quotingProject: {
      findFirst: async ({ where }: AnyRec) => clone(state.projects.find((p) => same(p, where)) ?? null),
      findUniqueOrThrow: async ({ where }: AnyRec) => clone(state.projects.find((p) => same(p, where))!),
      create: async ({ data }: AnyRec) => { const row = { id: `p-${state.projects.length + 1}`, deletedAt: null, draftRevision: 1, ...clone(data) }; state.projects.push(row); return clone(row); },
      update: async ({ where, data }: AnyRec) => { const row = state.projects.find((p) => same(p, where))!; write(row, data); return clone(row); },
    },
    quotingImportSource: {
      findMany: async ({ where }: AnyRec) => state.sources.filter((r) => same(r, where)).map((r) => ({ ...clone(r), updatedAt: r.updatedAt })),
      upsert: async ({ where, create, update }: AnyRec) => {
        const row = state.sources.find((r) => same(r, where.projectId_sourceKey));
        if (row) write(row, update); else state.sources.push({ id: `s-${state.sources.length + 1}`, previousState: null, updatedAt: new Date(++state.clock * 1000), ...clone(create) });
      },
      update: async ({ where, data }: AnyRec) => write(state.sources.find((r) => same(r, where))!, data),
    },
    idempotencyKey: { update: async ({ data }: AnyRec) => { state.receipts.push(clone(data)); } },
    $queryRaw: async (sql: readonly string[], ...values: unknown[]) => {
      const text = sql.join('?');
      if (text.includes('claim_slots')) return [{ status: 'ACTIVE' }];
      if (text.includes('quoting_number_counters')) return [{ last_value: ++state.numbers }];
      if (text.includes('idempotency_keys')) return [{ response_status: 0 }];
      if (text.includes('quoting_projects')) return state.projects.filter((p) => p.id === values[0]).map((p) => ({ id: p.id }));
      throw new Error(text);
    },
    // ce nu se comite nu ramane: o eroare in tranzactie reface starea
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const before = { projects: clone(state.projects), sources: state.sources.map((r) => ({ ...clone(r), updatedAt: r.updatedAt })) };
      try { return await fn(db); } catch (e) { state.projects = before.projects; state.sources = before.sources; throw e; }
    },
  };
  return { db, state };
}

type Room = { id: string; roomType: string; answers: AnyRec };
function harness(rooms: Room[], scenes: { name: string; data: RequestStudioSceneData }[]) {
  const { db, state } = memoryDb();
  const eng = { resolved: { rules: { plinthHeightMm: 100, plinthHeightKitchenMm: 120 }, roleDefaults: {} }, items: [], catalog: goldenCatalog(), warnings: [] };
  const resolver = { resolve: async () => eng, rulesRow: async () => null };
  const projects = new QuotingProjectsService(db as never, resolver as never, {} as never);
  const quotes = { getClaimContext: async () => clone({ visibility: 'FULL', requestId: REQUEST, requestTitle: 'Cerere de probă', detail: { rooms, studioScenes: scenes.map((s, i) => ({ id: `rs-${i}`, ...s })) } }) };
  const service = new QuotingImportService(db as never, resolver as never, projects, quotes as never, { price: async () => ({ rezultate: [] }) } as never);
  const draft = () => quotingDraftSchema.parse(state.projects[0].draft);
  const edit = (fn: (d: QuotingDraft & { camere: AnyRec[]; corpuri: AnyRec[] }) => void) => { const d = draft() as never; fn(d); state.projects[0].draft = clone(d); };
  const run = async (keys?: string[]) => {
    const items = service.plansOf((await quotes.getClaimContext()) as never, { plinthHeightMm: 100, plinthHeightKitchenMm: 120, frontDefaultGroup: null, carcassDefaultGroup: null });
    return service.import(CTX, USER, SLOT, {
      keys: (keys ?? rooms.map((r) => r.id)).map((id) => `room:${id}`),
      fingerprints: Object.fromEntries(items.map((it) => [it.plan.key, it.plan.fingerprint])),
    });
  };
  return { service, state, draft, edit, run, undo: (batch: string) => service.undo(CTX, state.projects[0].id, batch) };
}

/* camera de proba: 4,2 × 3,4 m; dulapul pe peretele din spate, biroul pe dreapta, corpul suspendat pe stanga */
const ROOM = { widthM: 4.2, depthM: 3.4, wallHeightM: 2.6, wallColor: 'SALVIE', floorColor: 'NUC' };
const config = (kind: Piece3dKind, over: Partial<PieceConfig3d> = {}) => normalizePieceConfig(kind, { ...defaultPieceConfig(kind), ...over });
const WARDROBE = config('WARDROBE', { widthM: 2, heightM: 2.4, depthM: 0.6 });
const DESK = config('DESK', { widthM: 1.4, depthM: 0.6 });
const HANGING = config('WALL_CABINET', { widthM: 1.2, depthM: 0.35, mountingHeightM: 1.3 });
const OPENINGS: StudioOpening[] = [{ id: 'usa', wall: 'S', kind: 'DOOR', offset: 0.5 }, { id: 'geam', wall: 'E', kind: 'WINDOW', offset: 0 }, { id: 'priza', wall: 'N', kind: 'OUTLET', offset: 1 }];
const at = (id: string, x: number, z: number, rotation: StudioRotation): StudioPlacement => ({ id, pieceId: `k-${id}`, x, z, rotation });
const room = (id: string, kind: Piece3dKind, config3d: PieceConfig3d): Room => ({ id, roomType: `PIECE_${kind}`, answers: { config3d, material: 'PAL' } });
function bedroom() {
  const pieces = { 'k-a': ['WARDROBE', WARDROBE], 'k-b': ['DESK', DESK], 'k-c': ['WALL_CABINET', HANGING] } as const;
  const data: RequestStudioSceneData = {
    scene: { id: 'sc1', name: 'Dormitor', room: ROOM, placements: [at('a', -1.1, -1.4, 0), at('b', 1.8, 0.2, 270), at('c', -1.925, 0.5, 90)], openings: OPENINGS },
    pieces: Object.fromEntries(Object.entries(pieces).map(([id, [kind, c]]) => [id, { id, name: id, kind, config: c, updatedAt: 1 }])) as never,
    requestEntryIds: { a: 'r-dulap', b: 'r-birou', c: 'r-suspendat' }, requestEntryIdKind: 'PERSISTED',
  };
  const rooms = [room('r-dulap', 'WARDROBE', WARDROBE), room('r-birou', 'DESK', DESK), room('r-suspendat', 'WALL_CABINET', HANGING)];
  return { rooms, scenes: [{ name: 'Dormitor', data }] };
}
const PLAN = studioRoomPlan(ROOM, OPENINGS);
const places = (d: QuotingDraft) => Object.fromEntries((d.corpuri as AnyRec[]).map((c) => [`${c.sursa.cheie.slice(5)}/${c.sursa.parte}`, c.amplasare]));
const CLIENT_PLACES = {
  'r-dulap/corp': [{ x: 1000, y: 0, z: 300, rot: 0 }],
  'r-birou/blat': [{ x: 3900, y: 0, z: 1900, rot: 270 }],
  // casetiera din stanga piesei (−472 pe latimea ei) ajunge spre fundul camerei la rotatia 270
  'r-birou/casetiera1': [{ x: 3900, y: 20, z: 1428, rot: 270 }],
  'r-suspendat/corp': [{ x: 175, y: 1300, z: 2200, rot: 90 }],
};
const roomOf = (d: QuotingDraft) => d.camere[0] as AnyRec;

describe('importul din cerere aduce camera clientului', () => {
  it('peretii, golurile si culorile pe camera, locul fiecarui corp; scena ofertei arata aceeasi camera', async () => {
    const h = harness(bedroom().rooms, bedroom().scenes);
    const out = await h.run();
    expect(out).toMatchObject({ added: 3, updated: 0, cabinets: 4 });
    const d = h.draft();
    expect(d.camere).toEqual([{ id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor', ...PLAN }]);
    expect(places(d)).toEqual(CLIENT_PLACES);
    for (const c of d.corpuri as AnyRec[]) expect(['offsets', 'parte', 'semne', 'pozitie', 'culoare'].filter((k) => k in c)).toEqual([]);

    const catalog = goldenCatalog();
    const scene: SceneRoom[] = sceneOf(d, priceOfferV2({ ...d, corpuri: d.corpuri.map((c) => ({ ...c, palId: catalog.pal[0].id })) } as never, catalog as never, { today: GOLDEN_TODAY }));
    expect(scene).toHaveLength(1);
    expect(scene[0].walls.map((w) => w.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(scene[0].openings?.map((o) => [o.wall, o.kind, o.offset])).toEqual([['C', 'DOOR', 1150], ['B', 'WINDOW', 1100], ['A', 'OUTLET', 3025]]);
    expect(scene[0].colors).toEqual({ wall: '#b3c0af', floor: '#8a6544' });
    expect(scene[0].bounds).toEqual({ min: [0, 0, 0], max: [4200, 2600, 3400] });
  });

  it('a doua oara nu scrie nimic; anularea scoate corpurile si camera', async () => {
    const h = harness(bedroom().rooms, bedroom().scenes);
    const first = await h.run();
    const before = clone(h.state.projects[0]);
    expect(await h.run()).toMatchObject({ added: 0, updated: 0, cabinets: 0, batchId: null });
    expect(clone(h.state.projects[0])).toEqual(before);
    expect(await h.undo(first.batchId!)).toMatchObject({ removed: 4, restored: 0 });
    expect([h.draft().camere, h.draft().corpuri]).toEqual([[], []]);
    // si se poate importa din nou, la fel
    await h.run();
    expect(places(h.draft())).toEqual(CLIENT_PLACES);
    expect(roomOf(h.draft())).toMatchObject(PLAN);
  });

  it('pe rand: a doua piesa intra la locul ei din aceeasi camera; ce a mutat firma ramane mutat', async () => {
    const h = harness(bedroom().rooms, bedroom().scenes);
    const first = await h.run(['r-dulap']);
    expect(roomOf(h.draft())).toMatchObject(PLAN);
    const moved = [{ x: 1500, y: 0, z: 300, rot: 0 as const }];
    h.edit((d) => { d.corpuri[0].amplasare = moved; });
    const second = await h.run();
    expect(second).toMatchObject({ added: 2 });
    expect(places(h.draft())).toEqual({ ...CLIENT_PLACES, 'r-dulap/corp': moved });
    // anularea primului import lasa camera: in ea stau piesele celui de-al doilea
    await h.undo(first.batchId!);
    expect(places(h.draft())).toEqual({ ...CLIENT_PLACES, 'r-dulap/corp': undefined });
    expect(roomOf(h.draft())).toMatchObject(PLAN);
    await h.undo(second.batchId!);
    expect(h.draft().camere).toEqual([]);
  });

  it('camera asezata de firma (alti pereti) nu se rescrie: nici peretii, nici locurile; piesa noua intra fara loc', async () => {
    const h = harness(bedroom().rooms, bedroom().scenes);
    await h.run(['r-dulap']);
    const own = [{ id: '~', x0: 0, z0: 0, x1: 5000, z1: 0, heightMm: 2600 }];
    h.edit((d) => { const { goluri: _g, culori: _c, ...r } = d.camere[0]; void [_g, _c]; d.camere[0] = { ...r, pereti: own } as never; d.corpuri[0].amplasare = [{ x: 4000, y: 0, z: 300, rot: 0 }]; });
    const before = h.draft();
    await h.run();
    const after = h.draft();
    expect(after.camere).toEqual(before.camere);
    expect(after.corpuri[0]).toEqual(before.corpuri[0]);
    expect(after.corpuri.slice(1).map((c) => 'amplasare' in c)).toEqual([false, false, false]);
  });

  it('proiectul importat inainte (camera fara pereti): o piesa in plus intra ca inainte; toate piesele rescrise aduc camera, iar anularea o scoate', async () => {
    const { rooms, scenes } = bedroom();
    const h = harness(rooms, scenes);
    await h.run(['r-dulap']);
    const strip = () => h.edit((d) => { d.camere[0] = { id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor' }; for (const c of d.corpuri) delete c.amplasare; });
    strip();
    await h.run(['r-dulap', 'r-birou']);
    expect(h.draft().camere).toEqual([{ id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor' }]);
    expect(h.draft().corpuri.map((c) => 'amplasare' in c)).toEqual([false, false, false]);
    // clientul schimba amandoua piesele: nimic din camera nu ramane in afara importului
    const old = clone(h.draft());
    rooms[0].answers.config3d = config('WARDROBE', { widthM: 1.8, heightM: 2.4, depthM: 0.6 });
    rooms[1].answers.config3d = config('DESK', { widthM: 1.2, depthM: 0.6 });
    const up = await h.run(['r-dulap', 'r-birou']);
    expect(up).toMatchObject({ added: 0, updated: 2 });
    expect(roomOf(h.draft())).toMatchObject(PLAN);
    expect(places(h.draft())['r-dulap/corp']).toEqual(CLIENT_PLACES['r-dulap/corp']);
    await h.undo(up.batchId!);
    expect(h.draft().camere).toEqual(old.camere);
    expect([...h.draft().corpuri].sort((a, b) => a.id.localeCompare(b.id))).toEqual([...old.corpuri].sort((a, b) => a.id.localeCompare(b.id)));
  });

  it('„Actualizează din cerere”: piesa ramane unde a pus-o firma, cu spatele pe aceeasi linie, iar partile ei urmeaza piesa noua', async () => {
    const { rooms, scenes } = bedroom();
    const h = harness(rooms, scenes);
    await h.run();
    // firma a mutat biroul pe peretele din spate si corpul suspendat mai incolo pe peretele lui
    h.edit((d) => {
      const by = Object.fromEntries(d.corpuri.map((c) => [c.id, c]));
      by['imp-r-birou-blat'].amplasare = [{ x: 3000, y: 0, z: 300, rot: 0 }];
      by['imp-r-birou-casetiera1'].amplasare = [{ x: 2528, y: 20, z: 300, rot: 0 }];
      by['imp-r-suspendat-corp'].amplasare = [{ x: 175, y: 1300, z: 1000, rot: 90 }];
    });
    rooms[1].answers.config3d = config('DESK', { widthM: 1.6, depthM: 0.7 });
    rooms[2].answers.config3d = config('WALL_CABINET', { widthM: 1.2, depthM: 0.45, mountingHeightM: 1.5 });
    expect(await h.run()).toMatchObject({ added: 0, updated: 2 });
    expect(places(h.draft())).toEqual({
      'r-dulap/corp': CLIENT_PLACES['r-dulap/corp'],
      'r-birou/blat': [{ x: 3000, y: 0, z: 350, rot: 0 }],
      'r-birou/casetiera1': [{ x: 3000 - (800 - 18 - 210), y: 20, z: 350, rot: 0 }],
      'r-suspendat/corp': [{ x: 225, y: 1500, z: 1000, rot: 90 }],
    });
    expect(roomOf(h.draft())).toMatchObject(PLAN);
  });

  it('corpul firmei, ramas singur dupa anulare: camera ramane cu peretii ei (si cu cei redesenati de firma)', async () => {
    const h = harness(bedroom().rooms, bedroom().scenes);
    const { batchId } = await h.run();
    h.edit((d) => { d.corpuri.push({ id: 'al-firmei', tip: 'corp_baza', cameraId: 'cerere-sc1', latime: 600, inaltime: 700, adancime: 500 } as never); });
    const walls = roomOf(h.draft()).pereti.map((w: AnyRec) => ({ ...w, heightMm: 2700 }));
    h.edit((d) => { d.camere[0] = { ...d.camere[0], pereti: walls } as never; });
    await h.undo(batchId!);
    expect(h.draft().camere).toEqual([{ id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor', ...PLAN, pereti: walls }]);
    expect(h.draft().corpuri.map((c) => c.id)).toEqual(['al-firmei']);
  });

  it('piesa mutata de firma in camera ei ramane acolo dupa actualizare, fara cotele din camera clientului; camera clientului nu se intoarce goala', async () => {
    const { rooms, scenes } = bedroom();
    const h = harness(rooms.slice(0, 1), scenes);
    await h.run();
    h.edit((d) => {
      d.camere = [{ id: 'a-firmei', tip: 'dormitor', nume: 'A noastră' }];
      for (const c of d.corpuri) { c.cameraId = 'a-firmei'; delete c.amplasare; }
    });
    rooms[0].answers.config3d = config('WARDROBE', { widthM: 1.8, heightM: 2.4, depthM: 0.6 });
    expect(await h.run()).toMatchObject({ added: 0, updated: 1 });
    expect(h.draft().camere).toEqual([{ id: 'a-firmei', tip: 'dormitor', nume: 'A noastră' }]);
    expect((h.draft().corpuri as AnyRec[]).map((c) => [c.cameraId, c.latime, 'amplasare' in c])).toEqual([['a-firmei', 1800, false]]);
  });

  it('anularea nu sterge peretii redesenati de firma dupa import si nici camera in care firma mai are un corp', async () => {
    const own = [{ id: '~', x0: 0, z0: 0, x1: 5000, z1: 0, heightMm: 2600 }];
    const old = { id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor' };
    const updated = async () => {
      const { rooms, scenes } = bedroom();
      const h = harness(rooms.slice(0, 1), scenes);
      await h.run();
      h.edit((d) => { d.camere[0] = { ...old }; for (const c of d.corpuri) delete c.amplasare; });
      rooms[0].answers.config3d = config('WARDROBE', { widthM: 1.8, heightM: 2.4, depthM: 0.6 });
      const { batchId } = await h.run();
      expect(roomOf(h.draft())).toMatchObject(PLAN);
      return { h, undo: () => h.undo(batchId!) };
    };
    // peretii schimbati dupa import raman ai firmei
    const redrawn = await updated();
    redrawn.h.edit((d) => { d.camere[0] = { ...d.camere[0], pereti: own } as never; });
    await redrawn.undo();
    expect(roomOf(redrawn.h.draft()).pereti).toEqual(own);
    // un corp al firmei in aceeasi camera tine peretii, chiar fara loc
    const shared = await updated();
    shared.h.edit((d) => { d.corpuri.push({ id: 'al-firmei', tip: 'corp_baza', cameraId: 'cerere-sc1', latime: 600, inaltime: 700, adancime: 500 } as never); });
    await shared.undo();
    expect(roomOf(shared.h.draft())).toMatchObject(PLAN);
    // altfel camera revine cum era inainte de actualizare
    const plain = await updated();
    expect(await plain.undo()).toMatchObject({ removed: 1, restored: 1 });
    expect(plain.h.draft().camere).toEqual([old]);
  });

  it('„Actualizează din cerere” pastreaza alegerile de gaurire: balamalele doar la aceleasi usi, sertarele mereu', async () => {
    const { rooms, scenes } = bedroom();
    const h = harness(rooms.slice(0, 1), scenes);
    await h.run();
    const production = { hinges: ['RIGHT' as const], drawersAt: 'BOTTOM' as const };
    h.edit((d) => { d.corpuri[0].production = production; });
    // alta inaltime, aceleasi usi: totul ramane
    rooms[0].answers.config3d = { ...WARDROBE, heightM: 2.3 };
    await h.run();
    expect(h.draft().corpuri[0]).toMatchObject({ inaltime: 2200, production });
    // pe reguli: alt numar de usi sau alt compartiment cu usa → alegerea balamalelor nu mai are la ce sa se refere
    const doors = (...columns: [string, number?][][]) => ({ usi: 0, zones: { columns: columns.map((cells) => ({ cells: cells.map(([type, doorLeaves]) => ({ type, doorLeaves })) })) } });
    expect(productionOnUpdate({ usi: 2, production }, { usi: 2 })).toEqual({ production });
    expect(productionOnUpdate({ usi: 2, production }, { usi: 3 })).toEqual({ production: { drawersAt: 'BOTTOM' } });
    expect(productionOnUpdate({ ...doors([['DOOR', 2], ['OPEN']]), production }, doors([['DOOR', 2], ['DRAWERS']]))).toEqual({ production });
    expect(productionOnUpdate({ ...doors([['DOOR', 2], ['OPEN']]), production: { hinges: ['LEFT'] } }, doors([['OPEN'], ['DOOR', 2]]))).toEqual({});
    expect([productionOnUpdate({ usi: 1 }, { usi: 1 }), productionOnUpdate({ usi: 1, production: null }, { usi: 1 })]).toEqual([{}, {}]);
  });

  it('cererea veche fara scena si scena cu legaturi fara asezare: piesele intra fara loc, ca inainte', async () => {
    const { rooms, scenes } = bedroom();
    const old = harness(rooms, []);
    await old.run();
    expect(old.draft().camere).toEqual([{ id: 'cerere-piese', tip: 'dormitor', nume: 'Piese din cerere' }]);
    expect(old.draft().corpuri.some((c) => 'amplasare' in c)).toBe(false);
    const bare = harness(rooms, [{ ...scenes[0], data: { ...scenes[0].data, scene: { ...scenes[0].data.scene, placements: [] } } }]);
    await bare.run();
    expect(roomOf(bare.draft())).toMatchObject(PLAN);
    expect(bare.draft().corpuri.some((c) => 'amplasare' in c)).toBe(false);
  });
});

describe('POST /quoting/projects/from-studio', () => {
  const studio = (): StudioDraftData => ({
    version: 3,
    pieces: {
      d: { id: 'd', name: 'Dulap', kind: 'WARDROBE', config: WARDROBE, updatedAt: 1 },
      n: { id: 'n', name: 'Noptieră', kind: 'NIGHTSTAND', config: initialPieceConfig('NIGHTSTAND'), updatedAt: 1 },
    },
    scenes: [
      { id: 's1', name: 'Dormitor mare', room: ROOM, placements: [{ id: 'p1', pieceId: 'd', x: -1.1, z: -1.4, rotation: 0 }, { id: 'p2', pieceId: 'n', x: 0.5, z: -1.5, rotation: 0 }, { id: 'p3', pieceId: 'n', x: 1.5, z: -1.5, rotation: 0 }], openings: OPENINGS },
      { id: 's2', name: 'Hol', room: { ...ROOM, widthM: 3 }, placements: [{ id: 'p1', pieceId: 'd', x: 0, z: 1.4, rotation: 180 }], openings: [] },
      { id: 's3', name: 'Goală', room: ROOM, placements: [], openings: [] },
    ],
    activeSceneId: 's1',
  });
  const h = () => harness([], []);

  it('camerele cu mobila devin un proiect nou, cu aceeasi mapare ca importul; fara sursa din cerere; raspunsul scurt e si chitanta idempotenta', async () => {
    const x = h();
    const out = await withIdempotentOperation({ receiptId: 'rc', responseStatus: 201, transactional: true }, () => x.service.createFromStudio(CTX, USER, studio()));
    expect(out).toEqual({ id: 'p-1', number: expect.stringMatching(/^[A-Z]*-?\d{4}-0001$/), title: 'Dormitor mare, Hol', rooms: 2, cabinets: 4, skipped: 0 });
    expect(x.state.receipts.map((r) => r.responseBody)).toEqual([out]);
    const p = x.state.projects[0];
    expect(p).toMatchObject({ companyId: COMPANY, createdByUserId: USER, recipeSet: 'v2', title: 'Dormitor mare, Hol' });
    expect([p.requestId, p.claimSlotId]).toEqual([undefined, undefined]);
    const d = x.draft();
    expect(d.camere).toEqual([{ id: 'studio-1', tip: 'dormitor', nume: 'Dormitor mare', ...PLAN }, { id: 'studio-2', tip: 'dormitor', nume: 'Hol', ...studioRoomPlan({ ...ROOM, widthM: 3 }) }]);
    expect((d.corpuri as AnyRec[]).map((c) => [c.id, c.cameraId, c.cantitate, 'sursa' in c, c.amplasare])).toEqual([
      ['st1-1-corp', 'studio-1', 1, false, [{ x: 1000, y: 0, z: 300, rot: 0 }]],
      ['st1-2-corp', 'studio-1', 1, false, [{ x: 2600, y: 0, z: 200, rot: 0 }]],
      ['st1-3-corp', 'studio-1', 1, false, [{ x: 3600, y: 0, z: 200, rot: 0 }]],
      ['st2-1-corp', 'studio-2', 1, false, [{ x: 1500, y: 0, z: 3100, rot: 180 }]],
    ]);
  });

  it('datele de contact din numele camerei nu ajung in titlu si pe documente (D-OR-37)', async () => {
    const x = h();
    const draft = studio();
    draft.scenes = [{ ...draft.scenes[0], name: 'Dormitor 0722 123 456 😀' }];
    await x.service.createFromStudio(CTX, USER, draft);
    const [p] = x.state.projects;
    expect(p.title).not.toMatch(/0722|123 456/);
    expect(p.title).toMatch(/^Dormitor .*😀$/);
    expect(x.draft().camere[0]).toMatchObject({ nume: p.title });
  });

  it('un caracter pe care baza nu il poate tine (NUL, jumatate de emoji) iese din nume; textul care doar seamana ramane', async () => {
    const x = h();
    const draft = studio();
    draft.scenes = [{ ...draft.scenes[0], name: 'Dor\u0000mitor \ud83d mare \\ud83d \\\\u0000' }];
    draft.pieces.d = { ...draft.pieces.d, name: 'Dulap\udc00' };
    await x.service.createFromStudio(CTX, USER, draft);
    expect(x.state.projects[0].title).toBe('Dormitor  mare \\ud83d \\\\u0000');
    expect(JSON.stringify(x.state.projects[0])).not.toMatch(/(?<!\\)(\\\\)*\\u(0000|d[89a-f])/i);
  });

  it('piesa lasata departe de camera intra fara loc, nu la zeci de metri', async () => {
    const x = h();
    const draft = studio();
    draft.scenes = [{ ...draft.scenes[0], placements: [{ id: 'p1', pieceId: 'd', x: -1.1, z: -1.4, rotation: 0 }, { id: 'p2', pieceId: 'n', x: 15, z: 0, rotation: 0 }] }];
    expect(await x.service.createFromStudio(CTX, USER, draft)).toMatchObject({ cabinets: 2, skipped: 0 });
    expect(x.draft().corpuri.map((c) => 'amplasare' in c)).toEqual([true, false]);
  });

  it('date gresite, prea mari sau fara mobila: 400 cu codul potrivit, fara proiect', async () => {
    const x = h();
    const code = async (raw: unknown) => { try { await x.service.createFromStudio(CTX, USER, raw); return 'ok'; } catch (e) { return ((e as { getResponse(): AnyRec }).getResponse()).code; } };
    expect(await code(undefined)).toBe('STUDIO_DRAFT_INVALID');
    expect(await code({ ...studio(), extra: 1 })).toBe('STUDIO_DRAFT_INVALID');
    expect(await code({ ...studio(), scenes: [{ ...studio().scenes[0], placements: [{ id: 'p', pieceId: 'lipsa', x: 0, z: 0, rotation: 0 }] }] })).toBe('STUDIO_DRAFT_INVALID');
    expect(await code({ ...studio(), umplutura: 'x'.repeat(300_001) })).toBe('STUDIO_DRAFT_TOO_LARGE');
    expect(await code({ ...studio(), scenes: [studio().scenes[2]], activeSceneId: 's3' })).toBe('VALIDATION_ERROR');
    expect(x.state.projects).toEqual([]);
  });
});
