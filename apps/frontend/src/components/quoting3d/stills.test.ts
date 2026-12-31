import type { SceneView } from '@marketplace/pricing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginStill, currentStill, finishStill, forgetStills, holdStills, roomsWithFurniture, stillKey, stillOf, subscribeStills, wantStill } from './stills';

const view = (name = 'a'): SceneView => ({ rooms: [{ name, panels: [{}] }], materials: [] }) as unknown as SceneView;
const now = () => currentStill()?.key ?? null;

describe('randul imaginilor de oferta', () => {
  const revoke = vi.fn();
  beforeEach(() => { vi.stubGlobal('URL', Object.assign(URL, { revokeObjectURL: revoke })); });
  afterEach(() => { forgetStills(); revoke.mockClear(); });

  it('una cate una: intai cea mai grabita, apoi in ordinea cererii; cea inceputa se termina', () => {
    wantStill('c', view(), 0, 3);
    wantStill('b', view(), 0, 2);
    // nicio scena pornita inca: se poate razgandi
    expect(now()).toBe('b');
    beginStill('b');
    wantStill('a', view(), 0, 0);
    wantStill('b2', view(), 0, 2);
    expect(now()).toBe('b');
    const order: (string | null)[] = [];
    for (let i = 0; i < 4; i++) { order.push(now()); beginStill(now()!); finishStill(now()!, `blob:${now()}`); }
    expect(order).toEqual(['b', 'a', 'b2', 'c']);
    expect(now()).toBeNull();
    expect(stillOf('a')).toBe('blob:a');
  });

  it('aceeasi imagine, ceruta in doua locuri, se face o singura data si ramane facuta', () => {
    const first = wantStill('a', view(), 0, 3), second = wantStill('a', view(), 0, 0);
    first();
    first();
    expect(now()).toBe('a');
    finishStill('a', 'blob:a');
    second();
    wantStill('a', view(), 0, 0);
    expect(now()).toBeNull();
    expect(stillOf('a')).toBe('blob:a');
  });

  it('nimeni n-o mai vrea: iese din rand, iar o poza intarziata nu ramane in memorie de doua ori', () => {
    const drop = wantStill('a', view(), 0, 0);
    drop();
    expect(now()).toBeNull();
    finishStill('a', 'blob:late');
    finishStill('a', 'blob:again');
    expect(stillOf('a')).toBe('blob:late');
    expect(revoke).toHaveBeenCalledWith('blob:again');
  });

  it('ce nu a iesit nu se reia la nesfarsit, dar se incearca din nou la urmatoarea deschidere', () => {
    const drop = wantStill('a', view(), 0, 0);
    finishStill('a', null);
    expect(stillOf('a')).toBeNull();
    expect(now()).toBeNull();
    drop();
    expect(stillOf('a')).toBeUndefined();
    wantStill('a', view(), 0, 0);
    expect(now()).toBe('a');
  });

  it('cat e deschisa fereastra 3D nu se deseneaza nimic; apoi randul continua', () => {
    const seen = vi.fn(), stop = subscribeStills(seen);
    wantStill('a', view(), 0, 0);
    const release = holdStills();
    expect(now()).toBeNull();
    release();
    release();
    expect(now()).toBe('a');
    expect(seen).toHaveBeenCalled();
    stop();
  });

  it('pastreaza cel mult 40 de imagini; pleaca intai cele vechi, nu cele aratate acum', () => {
    wantStill('shown', view(), 0, 0);
    finishStill('shown', 'blob:shown');
    for (let i = 0; i < 45; i++) finishStill(`k${i}`, `blob:${i}`);
    expect(stillOf('shown')).toBe('blob:shown');
    expect(stillOf('k0')).toBeUndefined();
    expect(stillOf('k44')).toBe('blob:44');
    expect(revoke).toHaveBeenCalledWith('blob:0');
    expect(revoke).not.toHaveBeenCalledWith('blob:shown');
  });

  it('cheia e varianta si camera; camerele fara mobila nu se numara, iar vederea ramane acelasi obiect', () => {
    expect(stillKey('v-1', 2)).toBe('v-1:2');
    const v = { rooms: [{ name: 'goala', panels: [] }, { name: 'Bucătărie', panels: [{}] }], materials: [{ kind: 'PAL' }] } as unknown as SceneView;
    const own = roomsWithFurniture(v);
    expect(own.rooms.map((r) => r.name)).toEqual(['Bucătărie']);
    expect(own.view.materials).toBe(v.materials);
    expect(roomsWithFurniture(v).view).toBe(own.view);
  });
});
