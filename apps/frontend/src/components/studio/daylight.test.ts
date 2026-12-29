import { AmbientLight, DirectionalLight, Group, HemisphereLight } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DAYLIGHT, DAYTIMES, lampFrom, nextDaytime, NOON_SUN } from './daylight';

vi.mock('@react-three/fiber', () => ({ useThree: () => undefined, useFrame: () => undefined }));
const { paintLights } = await import('./room-light');

const rig = () => {
  const root = new Group(), lamp = new DirectionalLight('#fffbf5', 1.75), fill = new DirectionalLight('#fafaff', 0.95), ambient = new AmbientLight('#fffdf9', 0.5), sky = new HemisphereLight('#bdb9b2', '#f5eee4', 1);
  lamp.castShadow = true;
  root.add(ambient, sky, lamp, fill);
  return { root, lamp, fill, ambient, sky, now: () => [ambient, sky, lamp, fill].map((l) => [l.intensity, l.color.getHexString()]).concat([[0, sky.groundColor.getHexString()]]) };
};

describe('ora din Studio', () => {
  it('butonul trece prin toate cele trei ore si se intoarce la zi', () => {
    const seen = [nextDaytime('day')];
    seen.push(nextDaytime(seen[0]), nextDaytime(nextDaytime(seen[0])));
    expect(seen).toEqual(['evening', 'morning', 'day']);
    expect([...seen].sort()).toEqual([...DAYTIMES].sort());
  });

  it('scrisul de sub poza se citeste la orice ora', () => {
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const time of DAYTIMES) for (const ink of DAYLIGHT[time].ink) {
      const [a, b] = [light(ink), light(DAYLIGHT[time].backdrop)].sort((x, y) => y - x);
      expect((a + 0.05) / (b + 0.05), `${time} ${ink}`).toBeGreaterThan(6);
    }
  });

  it('ziua e lumina comuna, neatinsa', () => {
    expect(DAYLIGHT.day).toMatchObject({ sun: NOON_SUN, exposure: 1, reflections: 1, tones: null, patch: { tint: '#ffeccd', strength: 1 } });
    const { root, now } = rig(), before = now();
    paintLights(root, 'day');
    expect(now()).toEqual(before);
  });

  it('seara si dimineata schimba lampile, iar ziua le aduce exact inapoi', () => {
    const { root, now, lamp } = rig(), before = now();
    paintLights(root, 'evening');
    expect(now()).not.toEqual(before);
    expect(lamp.color.getHexString()).toBe(DAYLIGHT.evening.tones!.lamp.color.slice(1));
    paintLights(root, 'morning');
    paintLights(root, 'morning');
    expect(lamp.intensity).toBeCloseTo(1.75 * DAYLIGHT.morning.tones!.lamp.strength, 9);
    paintLights(root, 'day');
    expect(now()).toEqual(before);
  });

  it('daca RoomRig da alta tarie unei lampi (camera a primit o fereastra), ziua ramane la valoarea lui noua', () => {
    const { root, fill } = rig();
    paintLights(root, 'morning');
    fill.intensity = 0.35;
    paintLights(root, 'morning');
    expect(fill.intensity).toBeCloseTo(0.35 * DAYLIGHT.morning.tones!.fill.strength, 9);
    paintLights(root, 'day');
    expect(fill.intensity).toBe(0.35);
  });

  it('dimineata soarele e mai jos decat la pranz, din aceeasi parte; seara lumineaza lampa de sus', () => {
    const sun = { x: 1, z: 0 }, none = [0.9, 0.95, 0.75] as const;
    const [mx, my] = lampFrom('morning', sun, none), [dx, dy] = lampFrom('day', sun, none), [, ey] = lampFrom('evening', sun, none);
    expect([mx, dx]).toEqual([-1, -1]);
    expect(my).toBeLessThan(dy);
    expect(ey).toBeGreaterThan(dy);
    // fara ferestre lumina ramane unde o pune Studioul
    expect(lampFrom('morning', null, none)).toBe(none);
  });
});
