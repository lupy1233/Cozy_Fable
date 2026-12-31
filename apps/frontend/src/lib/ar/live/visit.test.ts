import { PerspectiveCamera } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArMade } from '../ar-file';
import { Visit, type VisitParts, type VisitStage } from './visit';
import type { StageView } from './stage';

/* O vizita in camera, cap-coada, cu un telefon inventat: el da cadrele, unde e telefonul si ce suprafete vede. Desenul (stage.ts)
   e inlocuit cu unul care tine minte ce i s-a cerut; imaginea adevarata se verifica in browser. */

const WIDE = 393, TALL = 852;
type V3 = [number, number, number];
class Phone extends EventTarget {
  domOverlayState: object | null = { type: 'screen' };
  /* ca in browser: o proprietate a prototipului */
  get renderState() { return { baseLayer: {}, layers: [], depthNear: 0.1, depthFar: 100 }; }
  over = false;
  end = vi.fn(async () => { if (this.over) throw new DOMException('gata', 'InvalidStateError'); this.over = true; this.dispatchEvent(new Event('end')); });
  requestReferenceSpace = vi.fn(async () => 'viewer');
  requestHitTestSource = vi.fn(async () => 'hits');
}
class Anchor { anchorSpace = this; delete = vi.fn(); constructor(public x: number, public z: number, public yaw = 0) {} }
const rotated = (x: number, y: number, z: number, yaw = 0) => [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, x, y, z, 1];

const anchors: Anchor[] = [];
let time = 0, anchorsWork = true;
function frameOf({ at = [0, 1.5, 0], look = [0, 0, -2], floor = 0, lost = false }: { at?: V3; look?: V3; floor?: number | null; lost?: boolean }) {
  const eye = new PerspectiveCamera(65, WIDE / TALL, 0.1, 20);
  eye.position.set(...at);
  eye.lookAt(...look);
  eye.updateMatrixWorld();
  const matrix = eye.matrixWorld.elements.slice(), view = { transform: { matrix }, projectionMatrix: eye.projectionMatrix.elements.slice(), requestViewportScale: vi.fn(), recommendedViewportScale: 0.3 };
  return {
    view,
    getViewerPose: () => (lost ? null : { transform: { position: { x: at[0], y: at[1], z: at[2] }, matrix }, views: [view] }),
    getHitTestResults: () => (floor === null ? [] : [{ getPose: () => ({ transform: { matrix: rotated(0, floor, -2) } }) }]),
    createAnchor: (t: { position: { x: number; z: number } }) => { if (!anchorsWork) return Promise.reject(new DOMException('no', 'NotSupportedError')); const a = new Anchor(t.position.x, t.position.z); anchors.push(a); return Promise.resolve(a); },
    getPose: (a: Anchor) => ({ transform: { matrix: rotated(a.x, 0, a.z, a.yaw) } }),
  };
}

const made = { model: { meshes: [], size: [2, 2.2, 0.6], shift: [0, 0, 0], triangles: 0 }, pictures: new Map() } as unknown as ArMade;
const gate = <T,>() => { let open!: (x: T) => void, fail!: (e: unknown) => void; const wait = new Promise<T>((a, b) => { open = a; fail = b; }); return { wait, open, fail }; };
const settle = () => new Promise((go) => { setTimeout(go, 0); });

function visit(parts: Partial<VisitParts> = {}, phone = new Phone()) {
  const calls: string[] = [], views: (StageView | null)[] = [];
  let run = (_t: number, _f: XRFrame) => {}, lostCard = () => {};
  const stage: VisitStage = {
    enter: vi.fn(async () => { calls.push('enter'); }), space: () => 'local' as unknown as XRReferenceSpace, loop: (f) => { run = f; },
    dress: vi.fn(async () => { calls.push('dress'); return { width: 2, depth: 0.6 }; }), light: () => 1,
    draw: (v) => { views.push(v && { ...v, at: { ...v.at } }); }, dispose: vi.fn(() => { calls.push('dispose'); }),
  };
  const root = document.createElement('div'), requestSession = vi.fn(async () => phone as unknown as XRSession);
  root.getBoundingClientRect = () => ({ left: 0, top: 0, width: WIDE, height: TALL }) as DOMRect;
  phone.addEventListener('end', () => calls.push('end'));
  const live = new Visit({ xr: { requestSession }, root, stage: async (lost) => { lostCard = lost; return stage; }, made: async () => made, ...parts });
  /** `n` cadre la 30 pe secunda */
  const frames = async (n: number, what: Parameters<typeof frameOf>[0] = {}) => { let frame = frameOf(what); for (let i = 0; i < n; i++) { frame = frameOf(what); run(time += 33, frame as unknown as XRFrame); await Promise.resolve(); } return frame; };
  const finger = (what: 'down' | 'move' | 'up', id: number, x: number, y: number) => live.touch(what, { pointerId: id, clientX: x, clientY: y });
  const tap = () => { finger('down', 1, 200, 400); finger('up', 1, 200, 400); };
  return { live, phone, stage, root, requestSession, calls, views, frames, finger, tap, last: () => views.at(-1)!, breakCard: () => lostCard(), ready: async () => { await settle(); await frames(8); } };
}
/** pana la mobila asezata */
async function placed(parts: Partial<VisitParts> = {}) { const v = visit(parts); await v.ready(); await v.frames(30); v.tap(); await v.frames(60); return v; }

beforeEach(() => { time = 1000; anchors.length = 0; anchorsWork = true; vi.stubGlobal('XRRay', class {}); vi.stubGlobal('XRRigidTransform', class { constructor(public position: unknown) {} }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('de la apasare la asezare', () => {
  it('camera se cere chiar in apasare, inainte de orice asteptare', () => {
    const { requestSession, live, root } = visit();
    expect(requestSession).toHaveBeenCalledTimes(1);
    expect(requestSession).toHaveBeenCalledWith('immersive-ar', expect.objectContaining({ domOverlay: { root } }));
    expect(live.state.phase).toBe('opening');
  });
  it('cauta podeaua, arata locul, iar atingerea aseaza mobila cu fata spre om', async () => {
    const v = visit(), phases: string[] = [];
    v.live.watch(() => { if (phases.at(-1) !== v.live.state.phase) phases.push(v.live.state.phase); });
    await settle();
    await v.frames(5, { floor: null });
    expect(v.live.state).toMatchObject({ phase: 'finding', ready: true });
    expect(v.last()).toBeNull();
    await v.frames(40);
    expect(v.live.state.phase).toBe('aiming');
    expect(v.last()).toMatchObject({ placing: 'first', lift: 1 });
    v.tap();
    await v.frames(60);
    const { at, floor, lift, placing } = v.last()!;
    expect({ placing, phase: v.live.state.phase }).toEqual({ placing: null, phase: 'placed' });
    expect(floor).toBeCloseTo(0, 3);
    expect(lift).toBeLessThan(0.01);
    expect([at.x, at.yaw].map((n) => Math.abs(n) < 1e-3)).toEqual([true, true]);
    expect(at.z).toBeLessThan(-1.2);
    expect(at.z).toBeGreaterThan(-2.2);
    expect(phases).toEqual(['finding', 'aiming', 'placed']);
  });
  it('privita chiar la picioare, mobila tot nu se aseaza peste om; dintr-o parte, fata tot spre el', async () => {
    const v = visit();
    await v.ready();
    await v.frames(60, { look: [0, 0, -0.05] });
    expect(v.last()!.at.z).toBeCloseTo(-0.9, 2);
    await v.frames(80, { at: [2, 1.5, 0], look: [4, 0, 0] });
    expect(v.last()!.at.yaw).toBeCloseTo(-Math.PI / 2, 2);
  });
  it('pana e gata mobila se vede cercul, iar atingerea nu aseaza nimic', async () => {
    const wait = gate<ArMade | null>(), v = visit({ made: () => wait.wait });
    await settle();
    await v.frames(10);
    expect(v.live.state).toMatchObject({ phase: 'aiming', ready: false });
    v.tap();
    expect(v.live.state.phase).toBe('aiming');
    wait.open(made);
    await settle();
    v.tap();
    expect(v.live.state.phase).toBe('placed');
  });
  it('apasat lung, ca un om care apasa rar: mobila tot se aseaza', async () => {
    const v = visit();
    await v.ready();
    v.finger('down', 1, 200, 400);
    await v.frames(90);
    expect(v.live.state.phase).toBe('aiming');
    v.finger('up', 1, 203, 402);
    expect(v.live.state.phase).toBe('placed');
  });
  it('podeaua care nu se lasa gasita: un sfat dupa 10 secunde', async () => {
    const v = visit();
    await settle();
    await v.frames(200, { floor: null });
    expect(v.live.state.slow).toBe(false);
    await v.frames(150, { floor: null });
    expect(v.live.state.slow).toBe(true);
    await v.frames(8);
    expect(v.live.state).toMatchObject({ phase: 'aiming', slow: false });
  });
  it('cu miscare redusa, mobila e pe loc din primul cadru', async () => {
    const v = visit({ still: true });
    await v.ready();
    v.tap();
    await v.frames(1);
    expect(v.last()!.lift).toBe(0);
  });
  it('telefonul poate cere un desen mai mic, dar nu sub jumatate', async () => {
    const v = visit();
    await v.ready();
    expect((await v.frames(1)).view.requestViewportScale).toHaveBeenCalledWith(0.5);
  });
});

describe('miscarea', () => {
  it('trasa cu un deget: merge odata cu punctul de sub deget, fara salt la inceput', async () => {
    const v = await placed(), before = v.last()!.at;
    v.finger('down', 1, 100, 500);
    v.finger('move', 1, 120, 500);
    await v.frames(1);
    expect(v.last()!.at.x).toBeCloseTo(before.x, 6);
    v.finger('move', 1, 220, 500);
    await v.frames(40);
    const { at } = v.last()!;
    /* 100 px la 393 de latime, sub 65 de grade pe inaltime, la distanta punctului atins */
    expect(at.x - before.x).toBeGreaterThan(0.2);
    expect(at.x - before.x).toBeLessThan(0.8);
    expect(at.z).toBeCloseTo(before.z, 3);
    expect(at.yaw).toBeCloseTo(before.yaw, 6);
    v.finger('up', 1, 220, 500);
    await v.frames(20);
    expect(v.last()!.at.x).toBeCloseTo(at.x, 3);
    expect(v.live.state.phase).toBe('placed');
  });
  it('trasa spre om se opreste in fata lui', async () => {
    const v = await placed();
    v.finger('down', 1, 200, 300);
    v.finger('move', 1, 200, 320);
    v.finger('move', 1, 200, 850);
    await v.frames(60);
    expect(v.last()!.at.z).toBeCloseTo(-0.9, 2);
  });
  it('„Roteste”: 15 grade in sensul acelor; doua degete: cat s-au rotit ele', async () => {
    const v = await placed(), yaw = v.last()!.at.yaw;
    v.live.turn();
    v.live.turn();
    await v.frames(60);
    expect(((v.last()!.at.yaw - yaw) * 180) / Math.PI).toBeCloseTo(-30, 1);
    v.finger('down', 1, 100, 400);
    v.finger('down', 2, 200, 400);
    v.finger('move', 2, 199, 410);
    v.finger('move', 2, 100, 500);
    await v.frames(60);
    expect(((v.last()!.at.yaw - yaw) * 180) / Math.PI).toBeLessThan(-100);
  });
  it('„Muta”: urmeaza telefonul, ridicata putin, si ramane intoarsa cum a lasat-o omul; atingerea o lasa jos', async () => {
    const v = await placed();
    v.live.turn();
    await v.frames(40);
    const { yaw } = v.last()!.at;
    v.live.carry();
    await v.frames(60, { look: [2, 0, -2] });
    expect(v.live.state.phase).toBe('carrying');
    expect(v.last()!.placing).toBe('again');
    expect(v.last()!.lift).toBeGreaterThan(0.95);
    expect(v.last()!.at.x).toBeGreaterThan(0.8);
    expect(v.last()!.at.yaw).toBeCloseTo(yaw, 4);
    v.tap();
    await v.frames(40);
    expect(v.live.state.phase).toBe('placed');
    expect(v.last()!.lift).toBeLessThan(0.02);
  });
  it('sfaturile: cum se misca, o data, pana la prima miscare; la incercarea de marire, ca marimea e cea reala', async () => {
    const v = await placed();
    expect(v.live.state.tip).toBe('move');
    v.finger('down', 1, 100, 500);
    v.finger('move', 1, 160, 500);
    v.finger('up', 1, 160, 500);
    expect(v.live.state.tip).toBeNull();
    v.finger('down', 1, 100, 400);
    v.finger('down', 2, 200, 400);
    v.finger('move', 2, 300, 400);
    expect(v.live.state.tip).toBe('size');
    await v.frames(320);
    expect(v.live.state.tip).toBeNull();
    v.finger('up', 1, 0, 0);
    v.finger('up', 2, 0, 0);
    v.live.carry();
    v.tap();
    expect(v.live.state.tip).toBeNull();
  });
});

describe('prinderea de camera adevarata', () => {
  it('o singura data dupa ce omul s-a linistit; mobila urmeaza corectiile telefonului', async () => {
    const v = await placed();
    expect(anchors.length).toBe(1);
    const before = v.last()!.at;
    anchors[0].x += 0.1;
    anchors[0].yaw += 0.05;
    await v.frames(90);
    expect(v.last()!.at.x - before.x).toBeCloseTo(0.1, 3);
    expect(v.last()!.at.yaw - before.yaw).toBeCloseTo(0.05, 3);
    expect(anchors.length).toBe(1);
  });
  it('orice miscare o desprinde, iar la capatul ei se prinde din nou', async () => {
    const v = await placed();
    v.live.turn();
    expect(anchors[0].delete).toHaveBeenCalledTimes(1);
    await v.frames(5);
    v.live.turn();
    await v.frames(40);
    expect(anchors.length).toBe(2);
  });
  it('un telefon care nu poate: mobila ramane pe loc, fara alte incercari', async () => {
    anchorsWork = false;
    const v = await placed(), { at } = v.last()!;
    v.live.turn();
    await v.frames(60);
    expect(v.last()!.at.x).toBeCloseTo(at.x, 6);
    expect(anchors).toEqual([]);
  });
});

describe('telefonul nu mai stie unde este', () => {
  it('o clipa nu conteaza; mai mult se spune, mobila dispare din imagine si revine singura', async () => {
    const v = await placed(), { at } = v.last()!;
    await v.frames(10, { lost: true });
    expect(v.live.state.lost).toBe(false);
    expect(v.last()).toBeNull();
    await v.frames(20, { lost: true });
    expect(v.live.state.lost).toBe(true);
    await v.frames(3);
    expect(v.live.state.lost).toBe(false);
    expect(v.last()!.at.x).toBeCloseTo(at.x, 6);
  });
  it('la inceput, cat inca nu stie, ramane indemnul de a misca telefonul', async () => {
    const v = visit();
    await settle();
    await v.frames(60, { lost: true });
    expect(v.live.state).toMatchObject({ phase: 'finding', lost: false });
  });
});

describe('sfarsitul', () => {
  it('„Gata”: sesiunea se inchide intai, desenul se elibereaza dupa ea, o data', async () => {
    const v = await placed();
    v.live.close();
    v.live.close();
    await expect(v.live.ended).resolves.toEqual({ why: 'closed' });
    expect(v.calls).toEqual(['enter', 'dress', 'end', 'dispose']);
    const n = v.views.length;
    await v.frames(3);
    expect(v.views.length).toBe(n);
  });
  it('gestul de intors al telefonului (sesiunea se termina singura)', async () => {
    const v = await placed();
    await v.phone.end();
    await expect(v.live.ended).resolves.toEqual({ why: 'closed' });
    expect(v.stage.dispose).toHaveBeenCalledTimes(1);
  });
  it('omul trece la alta aplicatie, iar browserul nu inchide singur: o facem noi cand nu mai vin cadre; dupa aceea pagina nu mai asculta nimic', async () => {
    const v = await placed(), seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    await v.frames(1); // ultimul cadru, dupa ceasul testului
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1400);
    expect(v.phone.end).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(v.phone.end).toHaveBeenCalledTimes(1);
    expect(v.calls.slice(-2)).toEqual(['end', 'dispose']);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    seen.mockRestore();
    expect(v.phone.end).toHaveBeenCalledTimes(1);
  });
  it('un telefon care spune „pagina ascunsa” cu camera deschisa peste ea: vizita merge mai departe', async () => {
    const v = await placed(), seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    document.dispatchEvent(new Event('visibilitychange'));
    for (let i = 0; i < 40; i++) { await vi.advanceTimersByTimeAsync(100); await v.frames(1); }
    vi.useRealTimers();
    seen.mockRestore();
    expect(v.phone.end).not.toHaveBeenCalled();
  });
  it('camera refuzata: se spune de ce, iar desenul pregatit intre timp nu ramane in memorie', async () => {
    const no = new DOMException('no', 'NotAllowedError'), v = visit({ xr: { requestSession: async () => { throw no; } } });
    await expect(v.live.ended).resolves.toEqual({ why: 'refused', error: no });
    await settle();
    expect(v.stage.dispose).toHaveBeenCalledTimes(1);
    expect(v.live.state.phase).toBe('opening');
  });
  it('placa video se opreste cat telefonul inca intreaba: camera deschisa dupa aceea se inchide la loc', async () => {
    const answer = gate<XRSession>(), v = visit({ xr: { requestSession: () => answer.wait } });
    await settle();
    v.breakCard();
    await expect(v.live.ended).resolves.toMatchObject({ why: 'failed' });
    answer.open(v.phone as unknown as XRSession);
    await settle();
    expect(v.phone.over).toBe(true);
    expect(v.calls).toEqual(['end', 'dispose']);
    expect(v.live.state.phase).toBe('opening');
  });
  it('fara texte peste camera nu are rost: se inchide; un browser care nu spune nimic despre ele merge', async () => {
    const phone = new Phone();
    phone.domOverlayState = null;
    const v = visit({}, phone);
    await expect(v.live.ended).resolves.toMatchObject({ why: 'failed' });
    expect(phone.over).toBe(true);
    const quiet = new Phone();
    Reflect.deleteProperty(quiet, 'domOverlayState');
    const w = visit({}, quiet);
    await w.ready();
    expect(w.live.state.phase).toBe('aiming');
  });
  it('inchisa inainte sa ajunga mobila: nu se mai pregateste nimic', async () => {
    const wait = gate<ArMade | null>(), v = visit({ made: () => wait.wait });
    await settle();
    await v.phone.end();
    await expect(v.live.ended).resolves.toEqual({ why: 'closed' });
    wait.open(made);
    await settle();
    expect(v.stage.dress).not.toHaveBeenCalled();
    expect(v.stage.dispose).toHaveBeenCalledTimes(1);
  });
  it('inchisa inainte sa ajunga desenul: cel intarziat se elibereaza pe loc', async () => {
    const wait = gate<void>(), late = visit(), v = visit({ stage: async () => { await wait.wait; return late.stage; } });
    await settle();
    await v.phone.end();
    await v.live.ended;
    wait.open();
    await settle();
    expect(late.stage.enter).toHaveBeenCalledTimes(1); // doar cel al vizitei lui
    expect(late.stage.dispose).toHaveBeenCalledTimes(1);
  });
  it('inchisa in timp ce three isi pregateste sesiunea: e o inchidere, nu o eroare', async () => {
    const v = visit();
    v.stage.enter = async () => { await v.phone.end(); throw new TypeError('session is null'); };
    await expect(v.live.ended).resolves.toEqual({ why: 'closed' });
  });
  it('mobila care nu iese, placa video oprita sau un cadru stricat: o singura eroare, sesiunea inchisa intai', async () => {
    const none = visit({ made: async () => null });
    await expect(none.live.ended).resolves.toMatchObject({ why: 'failed', error: new Error('model') });
    expect(none.calls).toEqual(['enter', 'end', 'dispose']);
    const card = await placed();
    card.breakCard();
    await expect(card.live.ended).resolves.toMatchObject({ why: 'failed', error: new Error('webgl') });
    const bad = await placed();
    bad.stage.draw = () => { throw new Error('cadru'); };
    await bad.frames(3);
    await expect(bad.live.ended).resolves.toMatchObject({ why: 'failed', error: new Error('cadru') });
    expect(bad.phone.end).toHaveBeenCalledTimes(1);
  });
  it('orice ar pati la eliberare, vizita se termina: pagina isi primeste ecranul inapoi', async () => {
    const v = await placed(), stuck = new Error('dispose');
    vi.mocked(v.stage.dispose).mockImplementation(() => { throw stuck; });
    v.live.close();
    await expect(v.live.ended).resolves.toEqual({ why: 'closed', error: stuck });
    /* un browser care nu raspunde ca a inchis camera */
    const w = await placed();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    w.phone.end.mockImplementation(() => new Promise<void>(() => {}));
    w.breakCard();
    let how: unknown = null;
    void w.live.ended.then((x) => { how = x; });
    await vi.advanceTimersByTimeAsync(1900);
    expect(how).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(how).toMatchObject({ why: 'failed' });
    expect(w.stage.dispose).toHaveBeenCalledTimes(1);
  });
  it('cat three isi pregateste sesiunea nu vede straturile noi; cu ?ar=2 le vede', async () => {
    const seen: unknown[] = [], look = (v: ReturnType<typeof visit>) => { v.stage.enter = async (s) => { seen.push((s.renderState as { layers?: unknown }).layers); }; };
    const plain = visit(), fresh = visit({ newLayers: true });
    look(plain);
    look(fresh);
    await settle();
    expect(seen).toEqual([undefined, []]);
  });
});
