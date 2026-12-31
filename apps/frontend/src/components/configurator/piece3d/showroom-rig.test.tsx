import { act, advance, createRoot, extend, type ReconcilerRoot } from '@react-three/fiber';
import { AmbientLight, Color, DirectionalLight, HemisphereLight, Scene, Vector4 } from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ShowroomContactShadow } from './showroom-contact-shadow';
import { RoomRig, type RoomRigProps } from './showroom-rig';

/* Lumina comuna a ecranelor 3D, cu un renderer de proba in locul placii video: cand se deseneaza umbrele si unde sta lampa. */

extend({ AmbientLight, DirectionalLight, HemisphereLight });

function fakeRenderer(scene: Scene) {
  const drawn = { shadow: 0, floor: 0 }, none = () => undefined;
  let target: unknown = null;
  return {
    drawn, domElement: document.createElement('canvas'), info: { render: { frame: 0 } }, autoClear: true,
    shadowMap: { enabled: false, autoUpdate: true, needsUpdate: false, type: 0 },
    /* ca in three: umbrele se deseneaza doar cand se cere, iar cererea se stinge dupa ce s-au desenat */
    render(what: unknown) {
      if (what === scene && target) { drawn.floor += 1; return; }
      if (what !== scene || !(this.shadowMap.autoUpdate || this.shadowMap.needsUpdate)) return;
      drawn.shadow += 1;
      this.shadowMap.needsUpdate = false;
    },
    getRenderTarget: () => target, setRenderTarget: (t: unknown) => { target = t; },
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, getViewport: () => new Vector4(), getScissor: () => new Vector4(), getScissorTest: () => false,
    getClearColor: () => new Color(), getClearAlpha: () => 0, setClearColor: none, setScissorTest: none, setViewport: none, setScissor: none, setPixelRatio: none, setSize: none,
  };
}

let scene: Scene, gl: ReturnType<typeof fakeRenderer>, root: ReconcilerRoot<HTMLCanvasElement>;
const room: RoomRigProps = { center: [1.5, 1], width: 3, depth: 2, height: 2.6, cacheKey: 'a', floorKey: 'a' };
const show = (props: Partial<RoomRigProps> = {}) => act(async () => { root.render(<RoomRig {...room} {...props} />); });
const frames = (n = 3) => act(async () => { for (let i = 0; i < n; i++) advance(i * 16); });
const lamp = () => scene.children.find((o): o is DirectionalLight => o instanceof DirectionalLight)!;
const place = () => { const l = lamp(), c = l.shadow.camera; return [...l.position.toArray(), ...l.target.position.toArray(), c.left, c.right, c.near, c.far]; };

beforeEach(async () => {
  scene = new Scene();
  gl = fakeRenderer(scene);
  root = createRoot(document.createElement('canvas'));
  await act(async () => { await root.configure({ gl: gl as never, scene, frameloop: 'never', dpr: 1, size: { width: 100, height: 100, top: 0, left: 0 } }); });
});
afterEach(() => act(async () => { root.unmount(); }));

describe('RoomRig', () => {
  it('umbrele se deseneaza o data, la schimbarea continutului si dupa ce browserul da inapoi placa video', async () => {
    await show();
    await frames();
    expect(gl.drawn).toEqual({ shadow: 1, floor: 1 });
    await frames();
    expect(gl.drawn).toEqual({ shadow: 1, floor: 1 });
    /* contextul se intoarce gol: harta umbrelor si umbra de pe podea nu mai au nimic in ele */
    await act(async () => { gl.domElement.dispatchEvent(new Event('webglcontextrestored')); });
    await frames();
    expect(gl.drawn).toEqual({ shadow: 2, floor: 2 });
    await show({ cacheKey: 'b', floorKey: 'b' });
    await frames();
    expect(gl.drawn).toEqual({ shadow: 3, floor: 3 });
  });

  it('la montaj piesele intra in cadru de la prima desenare: umbra de pe podea le urmareste; fara miscare, un singur desen', async () => {
    const drawnWith = async (animationKey?: string) => {
      gl.drawn.floor = 0;
      await act(async () => { root.render(<ShowroomContactShadow key={animationKey ?? ''} dirtyKey="a" scale={3} far={1} animationKey={animationKey} />); });
      await frames(4);
      return gl.drawn.floor;
    };
    expect(await drawnWith('pasul 5')).toBe(4);
    expect(await drawnWith()).toBe(1);
  });

  it('alta marime a hartii de umbre (Studio, „Rapidă”) inseamna alta lampa, dar in acelasi loc', async () => {
    await show({ shadowSize: 2048 });
    const first = lamp(), at = place();
    expect(first.position.length()).toBeGreaterThan(3);
    for (const props of [{ shadowSize: 1024 }, { shadowSize: 1024, shadows: false }, { shadowSize: 2048 }]) {
      const before = lamp();
      await show(props);
      expect(lamp()).not.toBe(before);
      expect(place()).toEqual(at);
    }
  });
});
