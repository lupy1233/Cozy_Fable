import { priceOfferV2, START_CONSTRUCTION, type ConstructionRules, type SceneRoom } from '@marketplace/pricing';
import {
  MAX_STUDIO_DRAFT_BYTES, defaultPieceConfig, initialPieceConfig, normalizePieceConfig, quotingDraftSchema, studioRoomPlan,
  type Piece3dKind, type PieceConfig3d, type QuotingDraft, type RequestStudioSceneData, type StudioDraftData, type StudioOpening, type StudioPlacement, type StudioRotation,
} from '@marketplace/shared';
import { Prisma } from '@prisma/client';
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
  const state = { projects: [] as AnyRec[], sources: [] as AnyRec[], receipts: [] as AnyRec[], rooms: [] as AnyRec[], scenes: [] as AnyRec[], numbers: 0, clock: 0 };
  const same = (row: AnyRec, where: AnyRec) => Object.entries(where).every(([k, v]) => (v === null ? row[k] == null : row[k] === v));
  const write = (row: AnyRec, data: AnyRec) => {
    for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment : v && typeof v === 'object' ? (v === Prisma.DbNull ? null : v instanceof Date ? v : clone(v)) : v;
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
    requestRoom: { findMany: async ({ where }: AnyRec) => clone(state.rooms.filter((r) => where.id.in.includes(r.id))) },
    requestStudioScene: { findMany: async () => clone(state.scenes) },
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
function harness(rooms: Room[], scenes: { name: string; data: RequestStudioSceneData }[], construction?: ConstructionRules) {
  const { db, state } = memoryDb();
  // aceleasi obiecte: ce schimba clientul in cerere se vede si prin fisa de lucru, si in tabelele cererii
  Object.assign(state, { rooms, scenes });
  const rules = { plinthHeightMm: 100, plinthHeightKitchenMm: 120, construction };
  const eng = { resolved: { rules, roleDefaults: {} }, items: [], catalog: goldenCatalog(), warnings: [] };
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
  const status = (rows: { key: string; status: string }[]) => Object.fromEntries(rows.map((r) => [r.key.slice(5), r.status]));
  // starea pieselor in lista din pasul 1 si in spatiul de lucru; `kept` = camerele care raman ale firmei
  const preview = async () => { const p = await service.preview(CTX, USER, SLOT); return { pieces: status(p.pieces), kept: p.roomChanged }; };
  const sources = async () => { const p = await service.requestSources(CTX, state.projects[0].id); return { pieces: status(p.sources), kept: p.roomChanged }; };
  return { service, state, rules, draft, edit, run, preview, sources, undo: (batch: string) => service.undo(CTX, state.projects[0].id, batch) };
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
    // camera a facut-o primul import, nu acesta: ramane, goala
    await h.undo(second.batchId!);
    expect([h.draft().corpuri, h.draft().camere]).toEqual([[], [{ id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor', ...PLAN }]]);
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

/* revizia din 25.12: dupa primul import, clientul mai poate edita cererea o data (si camera ei din Studio) */
describe('clientul schimba camera dupa import', () => {
  // camera de 6 m, usa pe alt perete; dulapul mutat spre dreapta, celelalte lipite de peretii lor
  const WIDE = { ...ROOM, widthM: 6 };
  const DOOR: StudioOpening[] = [{ id: 'usa', wall: 'W', kind: 'DOOR', offset: 0.9 }];
  const NEW_PLAN = studioRoomPlan(WIDE, DOOR);
  const NEW_PLACES = {
    'r-dulap/corp': [{ x: 4600, y: 0, z: 300, rot: 0 }],
    'r-birou/blat': [{ x: 5700, y: 0, z: 1900, rot: 270 }],
    'r-birou/casetiera1': [{ x: 5700, y: 20, z: 1428, rot: 270 }],
    'r-suspendat/corp': [{ x: 175, y: 1300, z: 2200, rot: 90 }],
  };
  const setup = (count = 3) => {
    const { rooms, scenes } = bedroom();
    const live = rooms.slice(0, count);
    const h = harness(live, scenes);
    const scene = scenes[0].data.scene;
    const clientEdits = (over: AnyRec = {}) => Object.assign(scene, { room: WIDE, openings: DOOR, placements: [at('a', 1.6, -1.4, 0), at('b', 2.7, 0.2, 270), at('c', -2.825, 0.5, 90)] }, over);
    const wider = () => { live[0].answers.config3d = config('WARDROBE', { widthM: 2.6, heightM: 2.4, depthM: 0.6 }); };
    return { h, live, rooms, clientEdits, wider };
  };
  const all = (status: string) => ({ 'r-dulap': status, 'r-birou': status, 'r-suspendat': status });
  const NO_WORD = { kept: undefined };

  it('firma nu a atins camera: actualizarea aduce peretii, golurile si locurile noi; anularea le readuce pe cele vechi', async () => {
    const { h, clientEdits, wider } = setup();
    await h.run();
    const first = h.draft();
    clientEdits();
    wider();
    expect(await h.preview()).toEqual({ pieces: all('CHANGED'), ...NO_WORD });
    expect(await h.sources()).toEqual({ pieces: all('CHANGED'), ...NO_WORD });
    const up = await h.run();
    expect(up).toMatchObject({ added: 0, updated: 3 });
    expect(up).not.toHaveProperty('roomChanged');
    expect(h.draft().camere).toEqual([{ id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor', ...NEW_PLAN }]);
    expect(places(h.draft())).toEqual(NEW_PLACES);
    // dulapul latit sta in camera (3,3 – 5,9 m), nu prin peretele din stanga
    expect((h.draft().corpuri as AnyRec[]).find((c) => c.id === 'imp-r-dulap-corp')!.latime).toBe(2600);
    expect(await h.sources()).toEqual({ pieces: all('ADDED'), ...NO_WORD });
    expect(await h.run()).toMatchObject({ added: 0, updated: 0, batchId: null });
    await h.undo(up.batchId!);
    expect(h.draft().camere).toEqual(first.camere);
    expect([...h.draft().corpuri].sort((a, b) => a.id.localeCompare(b.id))).toEqual([...first.corpuri].sort((a, b) => a.id.localeCompare(b.id)));
    // si se poate actualiza din nou
    expect(await h.run()).toMatchObject({ added: 0, updated: 3 });
    expect(places(h.draft())).toEqual(NEW_PLACES);
  });

  it('doar camera s-a schimbat: actualizarea se ofera si merge; piesa noua intra unde a desenat-o clientul', async () => {
    const { h, live, rooms, clientEdits } = setup(2);
    await h.run();
    clientEdits();
    expect((await h.preview()).pieces).toEqual({ 'r-dulap': 'CHANGED', 'r-birou': 'CHANGED' });
    live.push(rooms[2]);
    expect((await h.preview()).pieces).toEqual({ 'r-dulap': 'CHANGED', 'r-birou': 'CHANGED', 'r-suspendat': 'NEW' });
    expect(await h.run()).toMatchObject({ added: 1, updated: 2 });
    expect(roomOf(h.draft())).toEqual({ id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor', ...NEW_PLAN });
    expect(places(h.draft())).toEqual(NEW_PLACES);
  });

  it('doar o usa sau o culoare schimbata se aduce la fel; clientul care muta doar mobila isi vede piesele la locul nou', async () => {
    const { h, clientEdits } = setup();
    await h.run();
    const same = { room: { ...ROOM, wallColor: 'TERACOTA' }, openings: [], placements: bedroom().scenes[0].data.scene.placements };
    clientEdits(same);
    expect(await h.run()).toMatchObject({ updated: 3 });
    // camera nu mai are goluri: nici cele vechi nu raman
    expect(roomOf(h.draft())).toEqual({ id: 'cerere-sc1', tip: 'dormitor', nume: 'Dormitor', ...studioRoomPlan(same.room, []) });
    clientEdits({ ...same, placements: [at('a', 0.5, -1.4, 0), ...same.placements.slice(1)] });
    expect((await h.sources()).pieces).toEqual({ ...all('ADDED'), 'r-dulap': 'CHANGED' });
    expect(await h.run()).toMatchObject({ added: 0, updated: 1 });
    expect(places(h.draft())).toEqual({ ...CLIENT_PLACES, 'r-dulap/corp': [{ x: 2600, y: 0, z: 300, rot: 0 }] });
  });

  it('firma si-a pus un corp langa peretele nou: anularea readuce piesele clientului, dar nu peretii vechi peste corpul ei', async () => {
    const { h, clientEdits } = setup();
    await h.run();
    clientEdits();
    const up = await h.run();
    h.edit((d) => {
      const { sursa: _s, ...own } = clone(d.corpuri[0]) as AnyRec;
      void _s;
      d.corpuri.push({ ...own, id: 'al-firmei', amplasare: [{ x: 5650, y: 0, z: 3000, rot: 0 }] } as never);
    });
    await h.undo(up.batchId!);
    expect(roomOf(h.draft())).toMatchObject(NEW_PLAN);
    expect((h.draft().corpuri as AnyRec[]).find((c) => c.id === 'al-firmei')!.amplasare).toEqual([{ x: 5650, y: 0, z: 3000, rot: 0 }]);
    const { corpuri, ...rest } = h.draft();
    expect(places({ ...rest, corpuri: corpuri.filter((c) => c.id !== 'al-firmei') } as QuotingDraft)).toEqual(CLIENT_PLACES);
  });

  it('corpul firmei incape si intre peretii vechi, sau s-a schimbat doar culoarea: anularea readuce camera de dinainte', async () => {
    const old = bedroom().scenes[0].data.scene.placements;
    for (const [room, z] of [[{ ...ROOM, widthM: 3.4 }, 2600], [{ ...ROOM, wallColor: 'TERACOTA' }, 2600], [{ ...ROOM, wallColor: 'TERACOTA' }, 9000]] as const) {
      const { h, clientEdits } = setup();
      await h.run();
      h.edit((d) => { d.corpuri.push({ id: 'al-firmei', tip: 'corp_baza', cameraId: 'cerere-sc1', latime: 600, inaltime: 700, adancime: 500, amplasare: [{ x: 1500, y: 0, z, rot: 0 }] } as never); });
      const before = roomOf(h.draft());
      clientEdits({ room, openings: OPENINGS, placements: old });
      const up = await h.run();
      expect(roomOf(h.draft())).not.toEqual(before);
      await h.undo(up.batchId!);
      expect(roomOf(h.draft())).toEqual(before);
      expect(h.draft().corpuri.some((c) => c.id === 'al-firmei')).toBe(true);
    }
  });

  it('corpurile schimbate de firma raman cum le-a facut ea cand clientul schimba doar culoarea, sau doar muta piesa', async () => {
    const { h, clientEdits } = setup();
    await h.run();
    const cabinet = () => (h.draft().corpuri as AnyRec[]).find((c) => c.id === 'imp-r-dulap-corp')!;
    // firma: alte cote, alte optiuni si semnele „de verificat” scoase
    h.edit((d) => {
      const c = (d.corpuri as AnyRec[]).find((x) => x.id === 'imp-r-dulap-corp')!;
      Object.assign(c, { latime: 1985, inaltime: 2350, optiuni: { ...(c.optiuni as AnyRec), cornisa: true, lateralaVazutaSt: true, vazutaCa: 'laterala' } });
      const { semne: _s, ...sursa } = c.sursa as AnyRec;
      void _s;
      c.sursa = sursa;
    });
    const mine = cabinet();
    const { lot: first, ...from } = mine.sursa as AnyRec;
    const same = { room: { ...ROOM, wallColor: 'TERACOTA' }, openings: OPENINGS, placements: bedroom().scenes[0].data.scene.placements };
    clientEdits(same);
    const colour = await h.run();
    expect(colour).toMatchObject({ added: 0, updated: 3 });
    expect(roomOf(h.draft())).toMatchObject({ culori: studioRoomPlan(same.room, OPENINGS).culori });
    expect(cabinet()).toEqual({ ...mine, sursa: { ...from, lot: colour.batchId } });
    // clientul muta doar dulapul: vine locul, restul ramane al firmei
    clientEdits({ ...same, placements: [at('a', 0.5, -1.4, 0), ...same.placements.slice(1)] });
    const moved = await h.run();
    expect(moved).toMatchObject({ added: 0, updated: 1 });
    expect(cabinet()).toEqual({ ...mine, amplasare: [{ x: 2600, y: 0, z: 300, rot: 0 }], sursa: { ...from, lot: moved.batchId } });
    // anularea ultimului lot readuce doar locul
    await h.undo(moved.batchId!);
    expect(cabinet()).toEqual({ ...mine, sursa: { ...from, lot: colour.batchId } });
    expect(first).not.toBe(colour.batchId);
  });

  it('mai multe bucati: corpul pastreaza numarul firmei si locurile puse de ea', async () => {
    const { h, clientEdits } = setup(1);
    await h.run();
    const two = [{ x: 1000, y: 0, z: 300, rot: 0 }, { x: 3100, y: 0, z: 300, rot: 0 }];
    h.edit((d) => { Object.assign((d.corpuri as AnyRec[])[0], { cantitate: 2, amplasare: two }); });
    clientEdits({ room: { ...ROOM, wallColor: 'TERACOTA' }, openings: OPENINGS, placements: [at('a', 0.5, -1.4, 0)] });
    expect(await h.run()).toMatchObject({ added: 0, updated: 1 });
    expect((h.draft().corpuri as AnyRec[])[0]).toMatchObject({ cantitate: 2, amplasare: two });
  });

  it('piesa cu alta adancime pe care clientul nu a mutat-o ramane cu spatele pe linia ei; mutata apoi de client, il urmeaza', async () => {
    const { h, live, clientEdits } = setup(1);
    await h.run();
    live[0].answers.config3d = config('WARDROBE', { widthM: 2, heightM: 2.4, depthM: 0.7 });
    expect(await h.run()).toMatchObject({ updated: 1 });
    expect(places(h.draft())).toEqual({ 'r-dulap/corp': [{ x: 1000, y: 0, z: 350, rot: 0 }] });
    clientEdits({ room: ROOM, openings: OPENINGS, placements: [at('a', 0.5, -1.35, 0)] });
    expect((await h.sources()).pieces).toEqual({ 'r-dulap': 'CHANGED' });
    await h.run();
    expect(places(h.draft())).toEqual({ 'r-dulap/corp': [{ x: 2600, y: 0, z: 350, rot: 0 }] });
  });

  it('firma a mutat o piesa in planificator (peretii rescrisi rotunjit, perechile vecine): camera noua vine, piesa mutata ramane', async () => {
    const { h, clientEdits } = setup();
    await h.run();
    const moved = [{ x: 1400, y: 0, z: 300, rot: 0 as const }];
    h.edit((d) => {
      d.camere[0] = { ...d.camere[0], pereti: d.camere[0].pereti!.map((w) => ({ ...w, x1: w.x1 + 0.4 })), optiuni: { perechiVecine: 1 } };
      d.corpuri.find((c) => c.id === 'imp-r-dulap-corp')!.amplasare = moved;
    });
    clientEdits();
    expect(await h.run()).toMatchObject({ added: 0, updated: 3 });
    expect(roomOf(h.draft())).toMatchObject({ nume: 'Dormitor', ...NEW_PLAN });
    expect(places(h.draft())).toEqual({ ...NEW_PLACES, 'r-dulap/corp': moved });
  });

  it('firma a schimbat si ea camera: camera si locurile raman ale ei, iar raspunsurile ii spun', async () => {
    const { h, clientEdits, wider } = setup();
    await h.run();
    h.edit((d) => { d.camere[0] = { ...d.camere[0], nume: 'Dormitor mare', pereti: d.camere[0].pereti!.map((w) => ({ ...w, x0: w.x0 === 4200 ? 4500 : w.x0, x1: w.x1 === 4200 ? 4500 : w.x1 })) }; });
    expect((await h.preview()).kept).toBeUndefined(); // clientul nu a schimbat nimic inca
    const mine = roomOf(h.draft());
    clientEdits();
    wider();
    const kept = { kept: ['Dormitor mare'] };
    expect(await h.preview()).toEqual({ pieces: { ...all('ADDED'), 'r-dulap': 'CHANGED' }, ...kept });
    expect(await h.sources()).toEqual({ pieces: { ...all('ADDED'), 'r-dulap': 'CHANGED' }, ...kept });
    const up = await h.run();
    expect(up).toMatchObject({ added: 0, updated: 1, roomChanged: ['Dormitor mare'] });
    expect(roomOf(h.draft())).toEqual(mine);
    expect(places(h.draft())).toEqual(CLIENT_PLACES);
    // si dupa actualizare firma stie ca in cerere camera e alta
    expect(await h.sources()).toEqual({ pieces: all('ADDED'), ...kept });
  });

  it('piesa nebifata la actualizare si adusa mai tarziu nu pune pe seama clientului o camera schimbata doar de firma', async () => {
    const { h, live, clientEdits } = setup(2);
    await h.run();
    clientEdits();
    expect(await h.run(['r-dulap'])).toMatchObject({ updated: 1 });
    expect(roomOf(h.draft())).toMatchObject(NEW_PLAN);
    h.edit((d) => { d.camere[0] = { ...d.camere[0], pereti: d.camere[0].pereti!.map((w) => ({ ...w, heightMm: 2700 })) }; });
    expect(await h.preview()).toEqual({ pieces: { 'r-dulap': 'ADDED', 'r-birou': 'ADDED' }, ...NO_WORD });
    live[1].answers.config3d = config('DESK', { widthM: 1.2, depthM: 0.6 });
    expect(await h.run(['r-birou'])).toMatchObject({ updated: 1 });
    expect(await h.preview()).toEqual({ pieces: { 'r-dulap': 'ADDED', 'r-birou': 'ADDED' }, ...NO_WORD });
    expect(await h.sources()).toEqual({ pieces: { 'r-dulap': 'ADDED', 'r-birou': 'ADDED' }, ...NO_WORD });
  });

  it('importul de dinainte (fara camera tinuta minte) se poarta ca pana acum si nu banuieste nimic', async () => {
    const { h, clientEdits, wider } = setup();
    await h.run();
    for (const r of h.state.sources) r.previousState = null;
    clientEdits();
    wider();
    expect(await h.sources()).toEqual({ pieces: { ...all('ADDED'), 'r-dulap': 'CHANGED' }, ...NO_WORD });
    const up = await h.run();
    expect(up).toMatchObject({ added: 0, updated: 1 });
    expect(up).not.toHaveProperty('roomChanged');
    expect(roomOf(h.draft())).toMatchObject(PLAN);
  });
});

describe('anularea si camera adusa de import', () => {
  const undone = async (fn: (d: AnyRec) => void) => {
    const h = harness(bedroom().rooms, bedroom().scenes);
    const { batchId } = await h.run();
    h.edit(fn as never);
    const room = roomOf(h.draft());
    expect(await h.undo(batchId!)).toMatchObject({ removed: 4 });
    return { room, left: h.draft().camere, cabinets: h.draft().corpuri.length };
  };

  it('camera cu numele, optiunile, setarile sau peretii schimbati de firma ramane, goala', async () => {
    const edits: ((room: AnyRec) => AnyRec)[] = [
      (r) => ({ ...r, nume: 'Dormitor matrimonial' }),
      (r) => ({ ...r, optiuni: { cornisa: true } }),
      (r) => ({ ...r, zoneMaterials: { front: 'mat-1' } }),
      (r) => ({ ...r, pereti: r.pereti.map((w: AnyRec) => ({ ...w, heightMm: 2700 })) }),
      (r) => ({ ...r, culori: { ...r.culori, pereti: '#ffffff' } }),
    ];
    for (const edit of edits) {
      const { room, left, cabinets } = await undone((d) => { d.camere[0] = edit(d.camere[0]); });
      expect([left, cabinets]).toEqual([[room], 0]);
    }
  });

  it('camera neatinsa pleaca si dupa o mutare in planificator (perechile vecine le scrie programul, nu firma)', async () => {
    expect((await undone((d) => { d.camere[0] = { ...d.camere[0], optiuni: { perechiVecine: 1 } }; d.corpuri[0].amplasare[0].x += 200; })).left).toEqual([]);
  });

  it('camera care exista dinaintea lotului ramane, chiar goala; lotul vechi, fara insemnari, o scoate ca inainte', async () => {
    const h = harness(bedroom().rooms, bedroom().scenes);
    await h.run(['r-dulap']);
    h.edit((d) => { d.corpuri = []; });
    const { batchId } = await h.run(['r-birou']);
    const before = h.draft().camere;
    await h.undo(batchId!);
    expect([h.draft().camere, h.draft().corpuri]).toEqual([before, []]);

    const old = harness(bedroom().rooms, bedroom().scenes);
    const first = await old.run();
    for (const r of old.state.sources) r.previousState = null;
    await old.undo(first.batchId!);
    expect(old.draft().camere).toEqual([]);
  });
});

describe('o firma cu regulile ei de constructie (docs/23 §11)', () => {
  const own: ConstructionRules = { ...START_CONSTRUCTION, sizes: { ...START_CONSTRUCTION.sizes, baseH: 790, baseD: 515 }, drawers: { ...START_CONSTRUCTION.drawers, box: 'METAL' } };
  const unit = (id: string, kind: string, offsetMm: number, widthMm: number, more: AnyRec = {}) => ({ id, wall: 'A', level: 'BASE', kind, offsetMm, widthMm, ...more });
  // clientul a dat cotele si usile doar la al doilea corp
  const kitchen = (): Room => ({
    id: 'r-buc', roomType: 'KITCHEN',
    answers: { kitchen3d: { version: 1, walls: [{ id: 'A', lengthMm: 3000 }], units: [unit('a', 'DRAWERS', 0, 600), unit('b', 'DOORS', 600, 600, { heightMm: 800, depthMm: 600, doors: 2 }), unit('c', 'DISHWASHER', 1200, 450)] } },
  });
  const sizes = (cabinets: AnyRec[]) => cabinets.map((c) => [c.tip, c.latime, c.inaltime, c.adancime]);
  const usual = (h: ReturnType<typeof harness>) => (h.draft().corpuri as AnyRec[]).map((c) => [c.usi, c.optiuni.tipSertar]);

  it('pasul 1 arata cotele pe care le scrie pasul 2: ale firmei unde clientul nu le-a dat, ale lui in rest; fara regulile ei, cele de pana acum', async () => {
    const cases: [ConstructionRules | undefined, unknown[][], unknown[][]][] = [
      [own, [['buc_sertare', 600, 790, 515], ['buc_baza', 600, 800, 600], ['buc_front_masina_vase', 447, 787, 18]], [[0, 'tandembox'], [2, 'tandembox'], [1, 'bile']]],
      [undefined, [['buc_sertare', 600, 742, 560], ['buc_baza', 600, 800, 600], ['buc_front_masina_vase', 446, 738, 18]], [[0, 'tandembox'], [2, 'bile'], [1, 'bile']]],
    ];
    for (const [construction, expected, more] of cases) {
      const h = harness([kitchen()], [], construction);
      expect(sizes((await h.service.preview(CTX, USER, SLOT)).pieces[0].cabinets as AnyRec[])).toEqual(expected);
      await h.run();
      expect(sizes(h.draft().corpuri as AnyRec[])).toEqual(expected);
      expect(usual(h)).toEqual(more);
    }
  });

  it('o regula schimbata dupa import nu misca nimic in proiect; piesa schimbata apoi de client vine cu regula de acum', async () => {
    const room = kitchen();
    const h = harness([room], [], own);
    await h.run();
    const before = h.draft();
    h.rules.construction = { ...own, sizes: { ...own.sizes, baseH: 700 } };
    expect((await h.preview()).pieces).toEqual({ 'r-buc': 'ADDED' });
    expect(await h.run()).toMatchObject({ added: 0, updated: 0 });
    expect(h.draft()).toEqual(before);
    room.answers.kitchen3d.units[1].heightMm = 810;
    expect(await h.run()).toMatchObject({ added: 0, updated: 1 });
    expect(sizes(h.draft().corpuri as AnyRec[]).map(([, , height]) => height)).toEqual([700, 810, 697]);
  });

  it('camera din Studio: cotele desenate raman; laterala sertarului e cea a firmei', async () => {
    const pieces = { n: { id: 'n', name: 'Noptieră', kind: 'NIGHTSTAND', config: initialPieceConfig('NIGHTSTAND'), updatedAt: 1 } };
    const draft = { version: 3, pieces, scenes: [{ id: 's', name: 'Dormitor', room: ROOM, placements: [{ id: 'p', pieceId: 'n', x: 0, z: 0, rotation: 0 }], openings: [] }], activeSceneId: 's' };
    const made = [];
    for (const construction of [own, undefined]) {
      const h = harness([], [], construction);
      await h.service.createFromStudio(CTX, USER, draft);
      made.push({ sizes: sizes(h.draft().corpuri as AnyRec[]), usual: usual(h) });
    }
    expect(made[0].sizes).toEqual(made[1].sizes);
    expect(made.map((m) => m.usual)).toEqual([[[0, 'tandembox']], [[0, 'bile']]]);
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

  it('date prea mari sau cu mii de niveluri: refuzate inainte de orice, nimic scris', async () => {
    const x = h();
    const deep = JSON.parse('{"a":'.repeat(2_000) + '1' + '}'.repeat(2_000)) as unknown;
    for (const raw of [deep, { ...studio(), nota: deep }, { ...studio(), nota: 'x'.repeat(MAX_STUDIO_DRAFT_BYTES) }]) {
      await expect(x.service.createFromStudio(CTX, USER, raw)).rejects.toMatchObject({ response: { code: 'STUDIO_DRAFT_TOO_LARGE' }, status: 400 });
    }
    expect(x.state.projects).toEqual([]);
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
