import { normalizePieceConfig, studioSceneFootprints, type Piece3dKind, type PieceConfig3d, type StudioDraftData, type StudioOpening, type StudioPlacement, type StudioRoom, type StudioScene } from '@marketplace/shared';
import { stableKey } from '@/stores/snapshot3d';
import { clampToRoom } from '@/stores/studio-store';

/* Camera model: ce vede cineva la prima vizita in Studio, in locul unei camere goale. Livingul din imaginile de pe prima pagina,
   facut din piesele obisnuite ale Studioului. Se pune doar cand omul nu are nimic al lui (`canStartFurnished`); din prima schimbare
   e camera lui, ca oricare alta. */

export const SAMPLE_ROOM_ID = 'camera-model';

const cream = { fabric: 'BOUCLE', color: '#d9cdb9', firmness: 'MEDIUM', base: 'WALNUT' } as const;
const books = {
  widthM: 0.8, heightM: 2.1, depthM: 0.35, finish: 'NUC', frontStyle: 'HANDLE',
  columns: [{ zones: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DOOR', fill: 'SHELVES', count: 1, heightM: 0.7 }] }],
} as const;

// ordinea = ordinea din biblioteca („Piesele mele”)
const PIECES: readonly { id: string; kind: Piece3dKind; config: object }[] = [
  { id: 'model-canapea', kind: 'SOFA', config: { widthM: 2.1, heightM: 0.82, depthM: 0.95, columns: [], finish: 'NUC', upholstery: cream, sofa: { seats: 3, layout: 'STRAIGHT', bodyDepthM: 0.95, arms: 'SLIM', cushions: 'SPLIT', chaiseDepthM: 1.6 } } },
  { id: 'model-fotoliu', kind: 'ARMCHAIR', config: { widthM: 0.8, heightM: 0.82, depthM: 0.82, columns: [], finish: 'NUC', upholstery: { ...cream, fabric: 'WOVEN', color: '#9c6a45' }, armchair: { arms: 'SLIM' } } },
  { id: 'model-taburet', kind: 'OTTOMAN', config: { widthM: 0.55, heightM: 0.42, depthM: 0.55, columns: [], finish: 'NUC', upholstery: { ...cream, color: '#e6dac8' }, ottoman: { shape: 'ROUND', storage: false } } },
  { id: 'model-masuta', kind: 'TABLE', config: { widthM: 0.8, heightM: 0.45, depthM: 0.8, columns: [], finish: 'NUC', table: { type: 'COFFEE', shape: 'ROUND' } } },
  { id: 'model-masuta-mica', kind: 'TABLE', config: { widthM: 0.5, heightM: 0.52, depthM: 0.5, columns: [], finish: 'NUC', table: { type: 'COFFEE', shape: 'ROUND' } } },
  { id: 'model-tv', kind: 'TV_UNIT', config: { widthM: 2.04, heightM: 0.46, depthM: 0.4, finish: 'ALB', frontStyle: 'PUSH', columns: [{ zones: [{ type: 'DRAWERS', count: 1 }] }, { zones: [{ type: 'DRAWERS', count: 1 }] }] } },
  { id: 'model-biblioteca', kind: 'BOOKCASE', config: books },
  // leaga cele doua biblioteci deasupra televizorului: mobila facuta pe masura peretelui, nu piese puse una langa alta
  { id: 'model-polite', kind: 'WALL_CABINET', config: { widthM: 2.04, heightM: 0.35, depthM: 0.35, mountingHeightM: 1.75, finish: 'NUC', columns: [1, 2, 3].map(() => ({ zones: [{ type: 'OPEN' }] })) } },
];

const ROOM: StudioRoom = { widthM: 4.2, depthM: 3.8, wallHeightM: 2.6, wallColor: 'SALVIE', floorColor: 'STEJAR:SPIC' };

const at = (id: string, pieceId: string, x: number, z: number, rotation: StudioPlacement['rotation']): StudioPlacement => ({ id, pieceId, x, z, rotation });
const PLACEMENTS: readonly StudioPlacement[] = [
  at('loc-biblioteca-1', 'model-biblioteca', -1.42, -1.71, 0),
  at('loc-tv', 'model-tv', 0, -1.68, 0),
  at('loc-polite', 'model-polite', 0, -1.71, 0),
  at('loc-biblioteca-2', 'model-biblioteca', 1.42, -1.71, 0),
  at('loc-canapea', 'model-canapea', -1.6, 0.6, 90),
  at('loc-masuta', 'model-masuta', 0.05, 0.45, 0),
  at('loc-masuta-mica', 'model-masuta-mica', -0.18, 1.12, 0),
  at('loc-taburet', 'model-taburet', 0.62, 1.45, 0),
  at('loc-fotoliu', 'model-fotoliu', 1.45, 0.65, 270),
];
const OPENINGS: readonly StudioOpening[] = [
  { id: 'gol-fereastra', wall: 'W', kind: 'WINDOW_WIDE', offset: 0.45, w: 2.2, h: 1.45, sill: 0.95 },
  { id: 'gol-usa', wall: 'E', kind: 'DOOR', offset: -0.95 },
];

/** Camera model, cu numele in limba paginii. `now` = ora de pe piese (ordinea din biblioteca vine din ea). */
export function sampleRoom(roomName: string, pieceName: (kind: Piece3dKind) => string, now = Date.now()): StudioDraftData {
  // a doua piesa de acelasi fel: „Masa 2”
  const nameOf = (kind: Piece3dKind, i: number) => { const nr = PIECES.slice(0, i + 1).filter((p) => p.kind === kind).length; return nr > 1 ? `${pieceName(kind)} ${nr}` : pieceName(kind); };
  return {
    version: 3,
    pieces: Object.fromEntries(PIECES.map(({ id, kind, config }, i) => [id, { id, kind, name: nameOf(kind, i), config: normalizePieceConfig(kind, config as PieceConfig3d), updatedAt: now - i }])),
    scenes: [{ id: SAMPLE_ROOM_ID, name: roomName, room: { ...ROOM }, placements: PLACEMENTS.map((p) => ({ ...p })), openings: OPENINGS.map((o) => ({ ...o })) }],
    activeSceneId: SAMPLE_ROOM_ID,
  };
}

type Drawing = Pick<StudioDraftData, 'pieces' | 'scenes'>;
// tot ce se poate schimba, fara nume si ore: numele se traduc cu pagina
const shapeOf = ({ pieces, scenes }: Drawing): string => stableKey([
  scenes.map(({ id, room, placements, openings }) => [id, room, placements, openings]),
  Object.values(pieces).map(({ id, kind, config }) => [id, kind, config]).sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
]);

/** Camera model, neatinsa? (limba numelor nu conteaza) */
export const isSampleRoom = (drawing: Drawing): boolean => drawing.scenes.length === 1 && drawing.scenes[0].id === SAMPLE_ROOM_ID && shapeOf(drawing) === shapeOf(sampleRoom('', () => ''));

const mm = (metres: number) => Math.round(metres * 1000);
// ce piese stau in camera, cum sunt facute si unde, la milimetru; id-ul asezarii nu conteaza, ca o copie a camerei are tot mobila model
const furnitureOf = (placements: readonly StudioPlacement[], pieces: Drawing['pieces']): string =>
  stableKey(placements.map(({ pieceId, x, z, rotation }) => stableKey([pieceId, pieces[pieceId]?.kind, pieces[pieceId]?.config, mm(x), mm(z), rotation])).sort());

/** Mobila din camera e chiar cea model, toata si la locul ei? Peretii, podeaua, marimea camerei, usile si ferestrele nu conteaza:
    cine le-a schimbat nu a cerut inca nicio mobila.
    Un perete adus mai aproape impinge mobila spre mijloc, iar departat la loc nu o aduce inapoi (stores/studio-store.ts): fiecare piesa
    ramane unde a lasat-o cea mai mica marime a camerei. Marimea aceea nu e scrisa nicaieri, dar se vede: pana acolo ajunge acum mobila. */
export function hasSampleFurniture({ placements, room }: Pick<StudioScene, 'placements' | 'room'>, pieces: Drawing['pieces']): boolean {
  const model = sampleRoom('', () => ''), sample = model.scenes[0].placements;
  const boxes = studioSceneFootprints(placements, pieces);
  const smallest = { ...room, widthM: 2 * Math.max(0, ...boxes.map((b) => Math.abs(b.x) + b.hx)), depthM: 2 * Math.max(0, ...boxes.map((b) => Math.abs(b.z) + b.hz)) };
  const pushed = sample.map((p) => ({ ...p, ...clampToRoom(smallest, model.pieces[p.pieceId].config, p.rotation, p.x, p.z) }));
  if (furnitureOf(placements, pieces) !== furnitureOf(pushed, model.pieces)) return false;
  // doua piese sau mai multe, oprite la aceeasi linie, le-a impins un perete; una singura o putea muta si omul, deci se crede peretele
  // doar cat e si acum mai aproape decat in camera model
  const moved = (axis: 'x' | 'z') => pushed.filter((p, i) => mm(p[axis]) !== mm(sample[i][axis])).length;
  return (moved('x') !== 1 || room.widthM < ROOM.widthM) && (moved('z') !== 1 || room.depthM < ROOM.depthM);
}

/** Ar pleca in cerere mobila model? Pleaca toate camerele casei sau, fara casa, camera deschisa (stores/studio-transfer.ts). */
export const sendsSampleFurniture = ({ house, scenes, activeSceneId, pieces }: StudioDraftData): boolean =>
  scenes.some((scene) => (!!house || scene.id === activeSceneId) && hasSampleFurniture(scene, pieces));

export interface StudioStartState extends Drawing {
  tutorialSeen: boolean; persistenceError: boolean; recovery: unknown; accountDraft: unknown; house?: unknown;
  history: readonly unknown[]; future: readonly unknown[];
}
/** numele camerei cu care porneste Studioul, in fiecare limba (`sceneDefaultName`) */
export const FIRST_NAMES: readonly string[] = ['Camera 1', 'Room 1'];

/** Prima vizita: nimic desenat, nimic salvat, nimic reparat si invitatia inca necitita. Orice altceva se deschide exact cum a ramas.
    `first` = camera cu care porneste Studioul: goala, dar cu alta marime, alta culoare sau alt nume, e deja a omului. */
export function canStartFurnished(s: StudioStartState, first: StudioRoom): boolean {
  if (s.tutorialSeen || s.persistenceError || s.recovery || s.accountDraft || s.house || s.history.length || s.future.length || s.scenes.length !== 1) return false;
  const [scene] = s.scenes;
  const untouched = !scene.placements.length && !scene.openings.length && !Object.keys(s.pieces).length && FIRST_NAMES.includes(scene.name) && stableKey(scene.room) === stableKey(first);
  return untouched || isSampleRoom(s);
}
