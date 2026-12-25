import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { defaultPieceConfig, type StudioPiece, type StudioRoom } from '@marketplace/shared';

// Magazinul Studioului e incarcat si de pagini fara Studio (camera 3D a cererii, deconectarea). Niciuna nu are voie sa strice ciorna de pe disc.

const KEY = 'mm_studio_v3';
const room: StudioRoom = { widthM: 5, depthM: 4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' };
const piece = (id: string): StudioPiece => ({ id, name: id, kind: 'NIGHTSTAND', config: defaultPieceConfig('NIGHTSTAND'), updatedAt: 0 });
const placed = [{ id: 'a', pieceId: 'p0', x: 0, z: 0, rotation: 0 }, { id: 'b', pieceId: 'p1', x: 1, z: 1, rotation: 90 }];
const draft = (pieces: number, name = 'Dormitor', extra: object = {}) => ({ version: 3, state: {
  pieces: Object.fromEntries(Array.from({ length: pieces }, (_, i) => [`p${i}`, piece(`p${i}`)])),
  scenes: [{ id: 'room', name, room, placements: placed, openings: [] }], activeSceneId: 'room', tutorialSeen: true, accountDraft: null, panelPos: null, ...extra,
} });
const save = (value: object) => localStorage.setItem(KEY, JSON.stringify(value));
const disk = () => JSON.parse(localStorage.getItem(KEY)!).state;
const settle = () => new Promise((r) => setTimeout(r, 20));
const load = async () => (await import('./studio-store')).useStudioStore;
const real = Object.getOwnPropertyDescriptor(window, 'localStorage');

beforeEach(() => { vi.resetModules(); localStorage.clear(); });
afterEach(() => { if (real) Object.defineProperty(window, 'localStorage', real); vi.restoreAllMocks(); });

describe('ciorna de pe disc, cand magazinul e doar incarcat', () => {
  it.each([['61 de piese', draft(61)], ['nume de 75 de litere', draft(2, 'x'.repeat(75))]])('o ciorna peste limite (%s) ramane intreaga si reparata', async (_, saved) => {
    save(saved);
    const store = await load();
    await settle();
    expect(store.getState().scenes[0].placements).toHaveLength(2);
    expect(disk().scenes[0].placements).toHaveLength(2);
    expect(Object.keys(disk().pieces).length).toBeGreaterThanOrEqual(2);
    expect(store.getState().recovery).not.toBeNull();
  });

  it('anuntul reparatiei asteapta pana il inchide omul, si pe alta pagina', async () => {
    save(draft(61));
    await load();
    await settle();
    vi.resetModules();
    const next = await load();
    await settle();
    expect(next.getState().recovery?.report).toMatchObject({ pieces: 1, house: false });
    next.getState().dismissRecovery();
    vi.resetModules();
    const last = await load();
    await settle();
    expect(last.getState().recovery).toBeNull();
    expect(last.getState().scenes[0].placements).toHaveLength(2);
  });

  it('un anunt stricat pe disc nu ajunge pe ecran', async () => {
    save(draft(2, 'Dormitor', { recovery: { report: { pieces: 'multe', scenes: -1, house: 'da' } } }));
    const store = await load();
    await settle();
    expect(store.getState().recovery).toEqual({ report: { pieces: 0, placements: 0, openings: 0, scenes: 0, sizes: 0, names: 0, house: false } });
    vi.resetModules();
    save(draft(2, 'Dormitor', { recovery: 'x' }));
    const other = await load();
    await settle();
    expect(other.getState().recovery).toBeNull();
  });

  it('o schimbare facuta inainte de sfarsitul citirii nu scrie camera goala peste desen', async () => {
    save(draft(2));
    const store = await load();
    store.setState({ tutorialSeen: false });
    expect(disk().scenes[0].placements).toHaveLength(2);
    await settle();
    expect(store.getState().scenes[0].placements).toHaveLength(2);
  });

  it('un plan de casa nereparabil dispare si din memorie', async () => {
    save(draft(61, 'Dormitor', { house: { version: 1, floors: 'niciunul', roomTransforms: 3, connections: null } }));
    const store = await load();
    await settle();
    expect(store.getState().house).toBeUndefined();
    expect(store.getState().scenes[0].placements).toHaveLength(2);
  });

  it('deconectarea dintr-o pagina fara Studio pastreaza desenul si anuntul', async () => {
    save(draft(61, 'Dormitor', { accountDraft: { id: 'ciorna-1', name: 'Casa' } }));
    const { clearUserLocalData } = await import('@/lib/session-cleanup');
    await clearUserLocalData(new QueryClient());
    await settle();
    expect(disk()).toMatchObject({ accountDraft: null, recovery: { report: { pieces: 1 } } });
    expect(disk().scenes[0].placements).toHaveLength(2);
  });
});

describe('browser fara date de site', () => {
  it('magazinul merge din memorie, iar deconectarea nu cade', async () => {
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = await load();
    expect(store.persist).toBeUndefined();
    store.getState().setRoom({ wallColor: 'CREM' });
    expect(store.getState().scenes[0].room.wallColor).toBe('CREM');
    const { clearUserLocalData } = await import('@/lib/session-cleanup');
    await expect(clearUserLocalData(new QueryClient())).resolves.toBeUndefined();
  });
});

describe('Studioul deschis in doua file', () => {
  const other = (value: object) => {
    const text = JSON.stringify(value);
    localStorage.setItem(KEY, text);
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: text, storageArea: localStorage }));
  };

  it('fila neatinsa preia desenul din cealalta, fara sa-l scrie inapoi', async () => {
    save(draft(2));
    const store = await load();
    await settle();
    store.getState().setRoom({ wallColor: 'CREM' });
    store.getState().setSelected('b');
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const newer = draft(3, 'Dormitor nou');
    newer.state.scenes[0].placements = [placed[0]];
    other(newer);
    write.mockClear();
    await settle();
    expect(store.getState().scenes[0].name).toBe('Dormitor nou');
    expect(Object.keys(store.getState().pieces)).toHaveLength(3);
    // piesa aleasa nu mai exista, iar „Inapoi” nu sterge ce s-a facut in cealalta fila
    expect(store.getState().selectedId).toBeNull();
    expect(store.getState().history).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });

  it('in mijlocul unui gest nu se schimba nimic sub deget', async () => {
    save(draft(2));
    const store = await load();
    const { holdStudioWrites } = await import('./studio-persistence');
    await settle();
    const release = holdStudioWrites();
    other(draft(2, 'Alt nume'));
    await settle();
    expect(store.getState().scenes[0].name).toBe('Dormitor');
    release();
  });
});
