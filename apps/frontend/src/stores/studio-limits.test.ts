import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STUDIO_MAX_OPENINGS_PER_SCENE, STUDIO_MAX_PIECES, STUDIO_MAX_SCENES, defaultPieceConfig, readStudioDraftData,
  type StudioOpening, type StudioPiece, type StudioRoom,
} from '@marketplace/shared';
import { holdStudioWrites, holdStudioWritesUntilPointerUp, STUDIO_COPY_KEY, studioVersionedStorage } from './studio-persistence';
import { FIRST_ROOM_NAME, useStudioStore } from './studio-store';

const room: StudioRoom = { widthM: 5, depthM: 4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' };
const piece = (id: string): StudioPiece => ({ id, name: id, kind: 'NIGHTSTAND', config: defaultPieceConfig('NIGHTSTAND'), updatedAt: 0 });
const state = () => useStudioStore.getState();
const scene = () => state().scenes[0];
const stored = () => JSON.parse(localStorage.getItem('mm_studio_v3')!).state;
const readable = () => expect(() => readStudioDraftData(state().snapshot(), true)).not.toThrow();
beforeEach(() => {
  localStorage.clear();
  useStudioStore.setState({ pieces: { p: piece('p') }, scenes: [{ id: 'room', name: 'Dormitor', room, placements: [], openings: [] }], activeSceneId: 'room', history: [], future: [], gestureHistoryPending: false, selectedId: null, selectedOpeningId: null, collisionReason: null, house: undefined, recovery: null });
});

describe('limitele Studioului se spun, nu strica ciorna', () => {
  it('piesa 61 e refuzata cu motiv, iar o piesa existenta se poate salva in continuare', () => {
    useStudioStore.setState({ pieces: Object.fromEntries(Array.from({ length: STUDIO_MAX_PIECES }, (_, i) => [`p${i}`, piece(`p${i}`)])) });
    expect(state().savePiece({ name: 'Noua', kind: 'NIGHTSTAND', config: defaultPieceConfig('NIGHTSTAND') })).toBeNull();
    expect(state().collisionReason).toBe('PIECE_LIMIT');
    expect(Object.keys(state().pieces)).toHaveLength(STUDIO_MAX_PIECES);
    expect(state().savePiece({ id: 'p3', name: 'Redenumita', kind: 'NIGHTSTAND', config: defaultPieceConfig('NIGHTSTAND') })).toMatchObject({ id: 'p3', name: 'Redenumita' });
    expect(state().pieces.p3.name).toBe('Redenumita');
    readable();
  });

  it('golul 25 e refuzat pe ambele cai', () => {
    const openings: StudioOpening[] = Array.from({ length: STUDIO_MAX_OPENINGS_PER_SCENE }, (_, i) => ({ id: `o${i}`, wall: 'N', kind: 'OUTLET', offset: -2.2 + i * 0.12 }));
    useStudioStore.setState({ scenes: [{ ...scene(), openings }] });
    expect(state().addOpening('OUTLET')).toBe(false);
    expect(state().collisionReason).toBe('OPENING_LIMIT');
    state().clearCollision();
    expect(state().addOpeningAt('OUTLET', 'S', 0)).toBe(false);
    expect(state().collisionReason).toBe('OPENING_LIMIT');
    expect(scene().openings).toHaveLength(STUDIO_MAX_OPENINGS_PER_SCENE);
    readable();
  });

  it('camera 13 e refuzata cu motiv', () => {
    for (let i = 1; i < STUDIO_MAX_SCENES; i++) state().addScene(`Camera ${i + 1}`);
    expect(state().scenes).toHaveLength(STUDIO_MAX_SCENES);
    state().addScene('In plus');
    expect(state().collisionReason).toBe('SCENE_LIMIT');
    state().clearCollision();
    state().duplicateScene('room', 'In plus');
    expect(state().collisionReason).toBe('SCENE_LIMIT');
    expect(state().scenes).toHaveLength(STUDIO_MAX_SCENES);
  });

  it('numele se scurteaza la 60 de caractere oriunde se scrie un nume', () => {
    const long = 'Dormitor '.repeat(12);
    state().renameScene('room', long);
    state().duplicateScene('room', `${long} (copie)`);
    state().addScene(long);
    state().savePiece({ id: 'p', name: long, kind: 'NIGHTSTAND', config: defaultPieceConfig('NIGHTSTAND') });
    for (const name of [...state().scenes.map((s) => s.name), state().pieces.p.name]) expect(name.length).toBeLessThanOrEqual(60);
    readable();
  });

  it('prima camera primeste numele in limba paginii doar cat e neatinsa', () => {
    useStudioStore.setState({ pieces: {}, scenes: [{ ...scene(), name: FIRST_ROOM_NAME }] });
    state().nameFirstRoom('Room 1');
    expect(scene().name).toBe('Room 1');
    expect(state().history).toHaveLength(0);
    state().nameFirstRoom('Altceva');
    expect(scene().name).toBe('Room 1');
    useStudioStore.setState({ pieces: { p: piece('p') }, scenes: [{ ...scene(), name: FIRST_ROOM_NAME }] });
    state().nameFirstRoom('Room 1');
    expect(scene().name).toBe(FIRST_ROOM_NAME);
  });
});

describe('asezarea si sfarsitul unei trageri', () => {
  it('o piesa noua sta cu spatele la perete', () => {
    expect(state().placePiece('p')).toBe(true);
    const p = scene().placements[0];
    expect(p.rotation).toBe(0);
    expect(p.z - state().pieces.p.config.depthM / 2).toBeCloseTo(-room.depthM / 2, 9);
  });

  it('commitPlacement scrie o singura data in istoric, cu tot cu rotatie, si refuza suprapunerea', () => {
    state().placePieceAt('p', 0, 0);
    state().placePieceAt('p', 1.5, 0, 90);
    const [a, b] = scene().placements;
    expect(b.rotation).toBe(90);
    const steps = state().history.length;
    expect(state().commitPlacement(a.id, { x: -1, z: 1, rotation: 270 })).toBe(true);
    expect(scene().placements[0]).toMatchObject({ x: -1, z: 1, rotation: 270 });
    expect(state().history).toHaveLength(steps + 1);
    expect(state().commitPlacement(a.id, { x: b.x, z: b.z, rotation: 0 })).toBe(false);
    expect(state().collisionReason).toBe('FURNITURE');
    expect(state().commitPlacement(a.id, { x: -1, z: 1, rotation: 270 })).toBe(false);
    state().undo();
    expect(scene().placements[0]).toMatchObject({ x: 0, z: 0, rotation: 0 });
  });

  it('peretele mai jos decat mobila e refuzat; peste ea se accepta', () => {
    useStudioStore.setState({ pieces: { p: { id: 'p', name: 'Dulap', kind: 'WARDROBE', config: { ...defaultPieceConfig('WARDROBE'), heightM: 2.4 }, updatedAt: 0 } } });
    state().placePiece('p');
    expect(state().setRoom({ wallHeightM: 2.3 })).toBe(false);
    expect(state().collisionReason).toBe('ROOM_BOUNDS');
    expect(state().setRoom({ wallHeightM: 2.45 })).toBe(true);
    expect(scene().room.wallHeightM).toBe(2.45);
  });
});

describe('scrierile pe disc', () => {
  it('in timpul unui gest nu se scrie nimic, la sfarsit o singura data', () => {
    state().placePieceAt('p', 0, 0);
    const id = scene().placements[0].id;
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const release = holdStudioWrites();
    state().recordHistory();
    for (let i = 1; i <= 30; i++) state().movePlacement(id, i * 0.02, 0);
    expect(set).not.toHaveBeenCalled();
    release();
    release();
    expect(set).toHaveBeenCalledTimes(1);
    expect(stored().scenes[0].placements[0].x).toBeCloseTo(0.6, 9);
  });

  it('selectia si mesajele nu scriu; o schimbare in afara gestului se scrie pe loc', () => {
    state().placePieceAt('p', 0, 0);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    state().setSelected(null);
    state().clearCollision();
    expect(set).not.toHaveBeenCalled();
    state().setRoom({ wallColor: 'CREM' });
    expect(set).toHaveBeenCalledTimes(1);
    expect(stored().scenes[0].room.wallColor).toBe('CREM');
  });

  it.each(['pointerup', 'pointercancel', 'blur'])('gestul terminat prin %s scrie ultima stare', async (type) => {
    holdStudioWritesUntilPointerUp();
    state().setRoom({ wallColor: 'SALVIE' });
    expect(localStorage.getItem('mm_studio_v3') ?? '').not.toContain('SALVIE');
    window.dispatchEvent(new Event(type));
    await Promise.resolve();
    expect(stored().scenes[0].room.wallColor).toBe('SALVIE');
  });

  it('fila ascunsa in mijlocul gestului nu pierde nimic', () => {
    const release = holdStudioWrites();
    state().setRoom({ wallColor: 'GRI' });
    window.dispatchEvent(new Event('pagehide'));
    expect(stored().scenes[0].room.wallColor).toBe('GRI');
    release();
  });
});

describe('ciorna blocata se deschide reparata, cu originalul pastrat', () => {
  afterEach(() => { localStorage.clear(); });
  const broken = () => ({ version: 3, state: { pieces: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`p${i}`, piece(`p${i}`)])), scenes: [{ id: 'room', name: 'x'.repeat(75), room, placements: [], openings: [] }], activeSceneId: 'room', tutorialSeen: true } });

  it('61 de piese + nume lung: magazinul porneste, spune ce lipseste si poate scrie din nou', async () => {
    const raw = JSON.stringify(broken());
    localStorage.setItem('mm_studio_v3', raw);
    await useStudioStore.persist.rehydrate();
    await Promise.resolve();
    expect(state().persistenceError).toBe(false);
    expect(Object.keys(state().pieces)).toHaveLength(60);
    expect(state().recovery?.report).toMatchObject({ pieces: 1, names: 1, scenes: 0 });
    expect(localStorage.getItem(STUDIO_COPY_KEY)).toBe(raw);
    state().setRoom({ wallColor: 'CREM' });
    expect(stored().scenes[0].room.wallColor).toBe('CREM');
    expect(localStorage.getItem(STUDIO_COPY_KEY)).toBe(raw);
    state().dismissRecovery();
    expect(state().recovery).toBeNull();
  });

  it('copia nu tine legatura cu ciorna din cont', async () => {
    const saved = broken();
    localStorage.setItem('mm_studio_v3', JSON.stringify({ ...saved, state: { ...saved.state, accountDraft: { id: 'ciorna-1', name: 'Casa' } } }));
    await useStudioStore.persist.rehydrate();
    expect(JSON.parse(localStorage.getItem(STUDIO_COPY_KEY)!)).toEqual(saved);
  });

  it('daca nici copia nu se poate scrie, nu se suprascrie nimic', async () => {
    const values = new Map([['mm_studio_v3', JSON.stringify(broken())]]);
    const error = vi.fn(), recovered = vi.fn();
    const storage = studioVersionedStorage({
      getItem: (k) => values.get(k) ?? null,
      setItem: () => { throw new DOMException('Full', 'QuotaExceededError'); },
      removeItem: (k) => { values.delete(k); },
    }, error, recovered);
    await expect(storage.getItem('mm_studio_v3')).rejects.toThrow('preserved');
    storage.setItem('mm_studio_v3', 'replacement');
    storage.removeItem('mm_studio_v3');
    expect(values.get('mm_studio_v3')).toBe(JSON.stringify(broken()));
    expect(error).toHaveBeenCalledTimes(1);
    expect(recovered).not.toHaveBeenCalled();
  });

  it('peretii taiati devin implicit si pentru ciornele vechi; alegerea facuta ramane', async () => {
    const load = async (extra: object) => {
      const values = new Map([['mm_studio_v3', JSON.stringify({ version: 3, state: { pieces: {}, scenes: [{ id: 'room', name: 'x', room, placements: [], openings: [] }], activeSceneId: 'room', ...extra } })]]);
      const storage = studioVersionedStorage({ getItem: (k) => values.get(k) ?? null, setItem: vi.fn(), removeItem: vi.fn() }, vi.fn());
      return JSON.parse((await storage.getItem('mm_studio_v3'))!).state;
    };
    expect(await load({ cutawayWalls: false })).toMatchObject({ cutawayWalls: true, wallsChosen: false, magnet: true, quality: 'auto' });
    expect(await load({ cutawayWalls: false, wallsChosen: true, magnet: false, quality: 'fast' })).toMatchObject({ cutawayWalls: false, wallsChosen: true, magnet: false, quality: 'fast' });
    state().setCutawayWalls(false);
    expect(stored()).toMatchObject({ cutawayWalls: false, wallsChosen: true });
  });
});
