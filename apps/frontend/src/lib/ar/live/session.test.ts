import { WebGLRenderer } from 'three';
import { WebXRManager } from 'three/src/renderers/webxr/WebXRManager.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askForCamera, onPlainLayer } from './session';

/* Ce cerem telefonului si in ce strat deseneaza three. Sesiunea e inventata, dar alegerea stratului o face chiar WebXRManager din
   versiunea noastra de three: daca o versiune viitoare alege altfel, aici se vede. */

const made: string[] = [];
class PlainLayer { framebuffer = null; framebufferWidth = 1080; framebufferHeight = 2400; constructor() { made.push('XRWebGLLayer'); } getViewport() { return { x: 0, y: 0, width: 1080, height: 2400 }; } }
class NewLayers { constructor() { made.push('XRWebGLBinding'); } createProjectionLayer() { return { textureWidth: 1080, textureHeight: 2400, ignoreDepthValues: true }; } }
/* ca in Chrome: starea e o proprietate a prototipului, iar `layers` exista (gol) din versiunea 147 */
class Session extends EventTarget {
  protected own: Record<string, unknown> = { baseLayer: null, depthNear: 0.1, depthFar: 1000, layers: [] };
  get renderState() { return this.own; }
  updateRenderState(next: object) { this.own = { ...this.own, ...next }; }
  requestReferenceSpace = async () => ({});
  requestAnimationFrame = () => 1;
  cancelAnimationFrame = () => {};
}
class OldSession extends Session { protected override own: Record<string, unknown> = { baseLayer: null, depthNear: 0.1, depthFar: 1000 }; }
const manager = () => {
  const gl = { getContextAttributes: () => ({ alpha: true, antialias: true, depth: true, stencil: false, xrCompatible: false }), makeXRCompatible: async () => {} };
  const renderer = { getRenderTarget: () => null, getPixelRatio: () => 1, getSize: () => {}, setPixelRatio: () => {}, setSize: () => {}, outputColorSpace: 'srgb' };
  return new WebXRManager(renderer as unknown as WebGLRenderer, gl as unknown as WebGL2RenderingContext);
};
const as = (s: Session) => s as unknown as XRSession;

beforeEach(() => { made.length = 0; vi.stubGlobal('XRWebGLLayer', PlainLayer); vi.stubGlobal('XRWebGLBinding', NewLayers); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('stratul in care deseneaza three', () => {
  it('lasat singur, three alege straturile noi pe un Chrome de acum: de aceea exista ocolul', async () => {
    await manager().setSession(as(new Session()));
    expect(made).toEqual(['XRWebGLBinding']);
  });
  it('cu ocolul: stratul obisnuit, iar sesiunea ramane la fel dupa aceea', async () => {
    const session = new Session();
    await onPlainLayer(as(session), () => manager().setSession(as(session)));
    expect(made).toEqual(['XRWebGLLayer']);
    expect(Object.keys(session)).not.toContain('renderState');
    expect(session.renderState).toMatchObject({ baseLayer: expect.any(PlainLayer), layers: [] });
  });
  it('un browser fara straturile noi merge direct', async () => {
    const session = new OldSession(), own = vi.spyOn(Object, 'defineProperty');
    await onPlainLayer(as(session), () => manager().setSession(as(session)));
    expect(own.mock.calls.filter(([of]) => (of as unknown) === session)).toEqual([]);
    own.mockRestore();
    expect(made).toEqual(['XRWebGLLayer']);
  });
  it('sesiunea incheiata la jumatatea pregatirii: eroarea trece mai departe, ocolul nu ramane', async () => {
    const session = new Session();
    await expect(onPlainLayer(as(session), async () => { throw new Error('gata'); })).rejects.toThrow('gata');
    expect(Object.keys(session)).not.toContain('renderState');
  });
});

it('cerem podeaua si textele, lumina si prinderea daca se poate; niciodata imaginea camerei', async () => {
  const requestSession = vi.fn(async (_mode: XRSessionMode, _with?: XRSessionInit) => ({}) as XRSession), root = document.createElement('div');
  await askForCamera({ requestSession }, root);
  expect(requestSession.mock.calls).toEqual([['immersive-ar', { requiredFeatures: ['hit-test', 'dom-overlay'], optionalFeatures: ['light-estimation', 'anchors'], domOverlay: { root } }]]);
});
