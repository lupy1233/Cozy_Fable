import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ease, facing, FloorFinder, floorSpot, gapOf, headingOf, keepAhead, screenRay, STEP, turnBetween, yawOf } from './place';

/* Socotelile asezarii, verificate cu cele din three (alta sursa decat formulele noastre). */
const phone = (at: [number, number, number], look: [number, number, number]) => {
  const c = new PerspectiveCamera(65, 393 / 852, 0.1, 20);
  c.position.set(...at);
  c.lookAt(...look);
  c.updateMatrixWorld();
  return c;
};
const person = { x: 0, y: 1.5, z: 0 };

describe('raza si podeaua', () => {
  it('raza prin orice punct al ecranului e cea din three', () => {
    const c = phone([0.4, 1.5, 1.2], [-0.6, 0.1, -1]);
    for (const [x, y] of [[0, 0], [-0.8, 0.5], [0.9, -0.9], [0.3, 1]]) {
      const { from, to } = screenRay(c.matrixWorld.elements, c.projectionMatrix.elements, x, y), far = new Vector3(x, y, 0.5).unproject(c).sub(c.position).normalize();
      expect([from.x, from.y, from.z]).toEqual([0.4, 1.5, 1.2]);
      for (const k of ['x', 'y', 'z'] as const) expect(to[k]).toBeCloseTo(far[k], 9);
      expect(Math.hypot(to.x, to.y, to.z)).toBeCloseTo(1, 12);
    }
  });
  it('atinge podeaua acolo unde o vede omul', () => {
    const c = phone([0, 1.5, 0], [0.5, 0, -2]), spot = floorSpot(screenRay(c.matrixWorld.elements, c.projectionMatrix.elements, 0, 0), 0);
    expect(spot.x).toBeCloseTo(0.5, 6);
    expect(spot.z).toBeCloseTo(-2, 6);
  });
  it('spre orizont, spre tavan sau foarte departe se opreste la 8 m, fara salturi', () => {
    for (const to of [{ x: 0, y: 0, z: -1 }, { x: 0, y: 0.6, z: -0.8 }, { x: 0, y: -0.01, z: -0.99995 }]) expect(floorSpot({ from: person, to }, 0)).toEqual({ x: 0, z: -8 });
    const near = floorSpot({ from: person, to: { x: 0, y: -1, z: 0 } }, 0);
    expect(Math.hypot(near.x, near.z)).toBeLessThan(1e-6);
  });
});

describe('fata spre om', () => {
  it('unghiul e cel cu care three intoarce +Z spre om', () => {
    for (const to of [[0, 0, -2], [1.4, 0, -0.3], [-1, 0, 2]] as [number, number, number][]) {
      const yaw = facing(headingOf(phone([0, 1.5, 0], to).matrixWorld.elements)), turn = new Matrix4().makeRotationY(yaw), front = new Vector3(0, 0, 1).applyMatrix4(turn);
      expect(front.distanceTo(new Vector3(-to[0], 0, -to[2]).normalize())).toBeLessThan(1e-9);
      expect(yawOf(turn.elements)).toBeCloseTo(yaw, 9);
    }
  });
  it('incotro priveste omul, si cu telefonul culcat deasupra podelei sau ridicat spre tavan', () => {
    for (const pitch of [-89.9, -60, -20, 0, 40, 80]) {
      const c = new PerspectiveCamera();
      c.rotation.order = 'YXZ';
      c.rotation.set((pitch * Math.PI) / 180, -0.7, 0);
      c.updateMatrixWorld();
      const { x, z } = headingOf(c.matrixWorld.elements);
      expect(x, `${pitch}`).toBeCloseTo(Math.sin(0.7), 6);
      expect(z, `${pitch}`).toBeCloseTo(-Math.cos(0.7), 6);
    }
  });
  it('drumul cel mai scurt intre doua directii, si peste jumatatea cercului', () => {
    expect(turnBetween(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 9);
    expect(turnBetween(0.3, 0.1)).toBeCloseTo(-0.2, 9);
    expect((STEP * 180) / Math.PI).toBeCloseTo(15, 9);
  });
});

describe('mobila nu se aseaza peste om', () => {
  const foot = { width: 3.6, depth: 0.6 }, ahead = { x: 0, z: -1 };
  it('cu fata spre om raman 60 cm pana la ea, oricat de aproape priveste', () => {
    expect(keepAhead({ x: 0, z: -0.2, yaw: 0 }, foot, person, ahead).z).toBeCloseTo(-0.9, 9);
    const far = { x: 0, z: -2, yaw: 0 };
    expect(keepAhead(far, foot, person, ahead)).toBe(far);
    expect(gapOf(far, foot, person, ahead)).toBeCloseTo(1.7, 9);
  });
  it('intoarsa cu latul spre om, tine seama de lat', () => {
    expect(keepAhead({ x: 0, z: -1, yaw: Math.PI / 2 }, foot, person, ahead).z).toBeCloseTo(-2.4, 9);
  });
  it('trecuta in spatele omului: revine in fata lui, incotro priveste', () => {
    const at = keepAhead({ x: -1.2, z: 1.6, yaw: facing({ x: 0.6, z: -0.8 }) }, foot, person, { x: 0.6, z: -0.8 });
    expect(at.x).toBeCloseTo(0.54, 9);
    expect(at.z).toBeCloseTo(-0.72, 9);
  });
  it('omul care s-a apropiat singur de ea o poate muta fara sa ii fuga din fata', () => {
    const close = { x: 0, z: -0.5, yaw: 0 }, gap = gapOf(close, foot, person, ahead);
    expect(gap).toBeCloseTo(0.2, 9);
    expect(keepAhead({ ...close, x: 0.3 }, foot, person, ahead, gap)).toEqual({ x: 0.3, z: -0.5, yaw: 0 });
  });
});

describe('podeaua', () => {
  const look = (finder: FloorFinder, y: number, times: number, from = 1.5) => { for (let i = 0; i < times; i++) finder.see(y + (i % 2 ? 0.006 : -0.006), from); };
  it('se crede dupa cateva vederi, apoi se tot indreapta', () => {
    const f = new FloorFinder();
    look(f, 0, 3);
    expect(f.floor).toBeNull();
    look(f, 0, 3);
    expect(f.floor).toBeCloseTo(0, 2);
    look(f, 0.03, 200);
    expect(f.floor).toBeCloseTo(0.03, 2);
  });
  it('masa vazuta prima nu ramane podea; vazuta dupa, nu conteaza', () => {
    const f = new FloorFinder();
    look(f, 0.74, 60);
    expect(f.floor).toBeCloseTo(0.74, 2);
    look(f, 0, 12);
    expect(f.floor).toBeCloseTo(0, 2);
    look(f, 0.74, 400);
    expect(f.floor).toBeCloseTo(0, 2);
  });
  it('o inaltime gresita, vazuta de cateva ori, nu coboara podeaua adevarata', () => {
    const f = new FloorFinder();
    look(f, 0, 120);
    look(f, -0.5, 6);
    expect(f.floor).toBeCloseTo(0, 2);
  });
  it('nu cauta nici langa telefon, nici sub etaj', () => {
    const f = new FloorFinder();
    look(f, 1.3, 50);
    look(f, -1.4, 50);
    look(f, 2.5, 50);
    look(f, Number.NaN, 5);
    expect(f.floor).toBeNull();
  });
  it('dupa asezare ramane podeaua ei, dar se masoara mai bine; la mutare se alege din nou', () => {
    const f = new FloorFinder();
    look(f, 0.4, 20);
    f.hold(true);
    look(f, 0, 100);
    look(f, 0.42, 200);
    expect(f.floor).toBeCloseTo(0.42, 2);
    f.hold(false);
    expect(f.floor).toBeCloseTo(0, 2);
  });
  it('o plimbare lunga printre multe suprafete nu il incurca si nu creste lista', () => {
    const f = new FloorFinder();
    look(f, 0, 40);
    for (let i = 0; i < 300; i++) f.see(0.1 + ((i * 7) % 100) / 100, 1.5);
    expect(f.floor).toBeCloseTo(0, 1);
    expect((f as unknown as { levels: unknown[] }).levels.length).toBeLessThanOrEqual(12);
  });
});

it('miscarea e la fel de lina la 30 si la 60 de cadre pe secunda', () => {
  const left = (dt: number, n: number) => { let x = 1; for (let i = 0; i < n; i++) x -= x * ease(dt, 80); return x; };
  expect(left(1000 / 30, 6)).toBeCloseTo(left(1000 / 60, 12), 9);
});
