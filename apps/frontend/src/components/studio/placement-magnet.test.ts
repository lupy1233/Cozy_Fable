import { describe, expect, it } from 'vitest';
import { studioFootprint, studioPlacementReason, type StudioOpening, type StudioRoom, type StudioRotation, type StudioWall } from '@marketplace/shared';
import { BACK_TO_WALL, besideSpot, findWallSpot, magnetTarget, resolveDrag, wallBehind, type MagnetInput } from './placement-magnet';

const room: StudioRoom = { widthM: 5, depthM: 4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' };
const wardrobe = { widthM: 1.6, depthM: 0.6, heightM: 2.2 };
const cabinet = { widthM: 1.2, depthM: 0.35, heightM: 0.6, mountingHeightM: 1.4 };
const input = (patch: Partial<MagnetInput>): MagnetInput => ({
  room, kind: 'WARDROBE', config: wardrobe, pointer: { x: 0, z: 0 }, grab: { x: 0, z: 0 }, rotation: 0, wall: null, obstacles: [], openings: [], enabled: true, ...patch,
});
const solid = (config: typeof wardrobe, x: number, z: number, rotation: StudioRotation = 0) => studioFootprint(config, { x, z, rotation });

describe('locul copiei: langa original, pe acelasi perete', () => {
  const chest = { widthM: 1.2, depthM: 0.45, heightM: 0.8 };
  const door = (wall: StudioWall, offset: number): StudioOpening => ({ id: 'usa', kind: 'DOOR', wall, offset });
  const at = (from: { x: number; z: number; rotation: StudioRotation }, openings: StudioOpening[] = [], others: ReturnType<typeof solid>[] = []) =>
    besideSpot({ room, openings }, chest, from, [solid(chest, from.x, from.z, from.rotation), ...others]);

  it.each([
    ['N', { x: 0, z: -1.775, rotation: 0 }, { x: 1.2, z: -1.775 }],
    ['S', { x: 0, z: 1.775, rotation: 180 }, { x: -1.2, z: 1.775 }],
    ['W', { x: -2.275, z: 0, rotation: 90 }, { x: -2.275, z: -1.2 }],
    ['E', { x: 2.275, z: 0, rotation: 270 }, { x: 2.275, z: 1.2 }],
  ] as [StudioWall, { x: number; z: number; rotation: StudioRotation }, { x: number; z: number }][])('la peretele %s, in dreapta celui care ii priveste fata, intoarsa la fel', (_wall, from, expected) => {
    const spot = at(from)!;
    expect(spot.rotation).toBe(from.rotation);
    expect(spot.x).toBeCloseTo(expected.x, 9);
    expect(spot.z).toBeCloseTo(expected.z, 9);
  });

  it('daca la dreapta e ocupat, se termina camera sau e o usa, trece la stanga; daca nu incape nicaieri, null', () => {
    const from = { x: 0, z: -1.775, rotation: 0 } as const, left = { x: -1.2, z: -1.775, rotation: 0 };
    expect(at(from, [], [solid(chest, 1.5, -1.775)])).toMatchObject(left);
    expect(at({ ...from, x: 1.9 })).toMatchObject({ z: -1.775, rotation: 0 });
    expect(at({ ...from, x: 1.9 })!.x).toBeCloseTo(0.7, 9);
    expect(at(from, [door('N', 1.4)])).toMatchObject(left);
    expect(at(from, [door('N', 1.4), { ...door('N', -1.4), id: 'alta' }])).toBeNull();
    expect(at(from, [], [solid(chest, 1.5, -1.775), solid(chest, -1.5, -1.775)])).toBeNull();
  });
});

describe('magnetul la perete', () => {
  it.each([
    ['N', { x: 0.7, z: -1.55 }, { x: 0.7, z: -1.7, rotation: 0 }],
    ['W', { x: -2.05, z: 0.4 }, { x: -2.2, z: 0.4, rotation: 90 }],
    ['S', { x: -0.7, z: 1.6 }, { x: -0.7, z: 1.7, rotation: 180 }],
    ['E', { x: 2.1, z: -0.4 }, { x: 2.2, z: -0.4, rotation: 270 }],
  ] as [StudioWall, { x: number; z: number }, { x: number; z: number; rotation: number }][])('langa peretele %s piesa se intoarce cu spatele la el', (wall, pointer, expected) => {
    const t = magnetTarget(input({ pointer }));
    expect(t).toMatchObject({ rotation: expected.rotation, wall });
    expect(t.x).toBeCloseTo(expected.x, 9);
    expect(t.z).toBeCloseTo(expected.z, 9);
    expect(wallBehind(room, wardrobe, t)).toBe(wall);
  });

  it('in mijlocul camerei pastreaza rotatia si locul de sub deget (la 1 cm)', () => {
    expect(magnetTarget(input({ pointer: { x: 0.713, z: 0.386 }, rotation: 90 }))).toMatchObject({ x: 0.71, z: 0.39, rotation: 90, wall: null, guides: [] });
  });

  it('oprit (Alt), nu roteste si nu lipeste nimic', () => {
    expect(magnetTarget(input({ pointer: { x: 0.7, z: -1.6 }, rotation: 90, enabled: false }))).toMatchObject({ x: 0.7, z: -1.6, rotation: 90, wall: null });
  });

  it('punctul apucat ramane sub deget si dupa intoarcere', () => {
    // apucat de capatul din dreapta al fetei; la peretele E fata ajunge la 60 cm de perete
    const t = magnetTarget(input({ pointer: { x: 1.9, z: 0.5 }, grab: { x: 0.7, z: 0.3 } }));
    expect(t).toMatchObject({ rotation: 270, wall: 'E' });
    expect(t.x).toBeCloseTo(2.2, 9);
    expect(t.z).toBeCloseTo(-0.2, 9);
  });

  it('peretele curent tine piesa in colt; cedeaza cand o tragi clar de-a lungul altuia', () => {
    const corner = magnetTarget(input({ pointer: { x: 2.3, z: -1.65 }, wall: 'N' }));
    expect(corner).toMatchObject({ wall: 'N', rotation: 0 });
    expect(corner.x).toBeCloseTo(1.7, 9);
    expect(magnetTarget(input({ pointer: { x: 2.25, z: -1.2 }, wall: 'N' }))).toMatchObject({ wall: 'E', rotation: 270 });
  });

  it('apucata de capat, nu sare pe alt perete dupa cativa pixeli', () => {
    // dulapul de 2,4 m la peretele W, prins de capatul dinspre peretele S
    const long = { widthM: 2.4, depthM: 0.6, heightM: 2.4 };
    const from = { x: -2.2, z: 0.6, rotation: 90 as StudioRotation };
    const step = resolveDrag({ ...input({ config: long, pointer: { x: -2.28, z: 1.55 }, grab: { x: -1, z: 0 }, rotation: 90, wall: 'W' }), from });
    expect(step).toMatchObject({ rotation: 90, wall: 'W', reason: null });
    expect(step.z).toBeCloseTo(0.55, 9);
  });

  it('cu cursorul peste perete, piesa urmeaza degetul de-a lungul peretelui', () => {
    const t = magnetTarget(input({ pointer: { x: -1.3, z: -2.6 }, wall: 'N', grab: { x: 0.2, z: 0.3 }, alongWall: (wall, fromWall) => { expect([wall, fromWall]).toEqual(['N', 0.6]); return 0.9; } }));
    expect(t).toMatchObject({ wall: 'N', rotation: 0 });
    expect(t.x).toBeCloseTo(0.7, 9);
  });

  it('piesa prinsa pe perete nu pluteste: alege mereu peretele cel mai apropiat', () => {
    const t = magnetTarget(input({ kind: 'WALL_CABINET', config: cabinet, pointer: { x: -0.4, z: -0.5 } }));
    expect(t).toMatchObject({ wall: 'N', rotation: 0 });
    expect(t.z).toBeCloseTo(-1.825, 9);
  });

  it('masa si fotoliul nu se intorc singure', () => {
    for (const kind of ['TABLE', 'ARMCHAIR', 'OTTOMAN'] as const)
      expect(magnetTarget(input({ kind, pointer: { x: 0, z: -1.6 }, rotation: 90 }))).toMatchObject({ rotation: 90, wall: null });
  });
});

describe('magnetul la vecini', () => {
  it('lipeste muchia de vecin la cel mult 6 cm si arata linia', () => {
    const neighbour = solid(wardrobe, -1.7, -1.7);
    const t = magnetTarget(input({ pointer: { x: -0.05, z: -1.7 }, wall: 'N', obstacles: [neighbour] }));
    expect(t.x).toBeCloseTo(-0.1, 9);
    expect(t.guides).toHaveLength(1);
    expect(t.guides[0].from.x).toBeCloseTo(-0.9, 9);
    expect(magnetTarget(input({ pointer: { x: 0.02, z: -1.7 }, wall: 'N', obstacles: [neighbour] })).x).toBeCloseTo(0, 9); // axa peretelui
    expect(magnetTarget(input({ pointer: { x: 0.2, z: -1.7 }, wall: 'N', obstacles: [neighbour] })).x).toBeCloseTo(0.2, 9);
  });

  it('aliniaza corpul suspendat cu piesa de dedesubt si piesa cu fereastra', () => {
    const below = solid({ widthM: 1.2, depthM: 0.45, heightM: 0.9 }, 1, -1.775);
    expect(magnetTarget(input({ kind: 'WALL_CABINET', config: cabinet, pointer: { x: 1.04, z: -1.8 }, wall: 'N', obstacles: [below] })).x).toBeCloseTo(1, 9);
    const window: StudioOpening = { id: 'w', wall: 'N', kind: 'WINDOW', offset: 0.5 };
    expect(magnetTarget(input({ pointer: { x: 0.46, z: -1.7 }, wall: 'N', openings: [window] })).x).toBeCloseTo(0.5, 9);
  });
});

describe('coliziunile au ultimul cuvant', () => {
  const free = (step: { x: number; z: number; rotation: StudioRotation }, obstacles: ReturnType<typeof solid>[]) =>
    expect(studioPlacementReason(room, wardrobe, step, obstacles)).toBeNull();

  it('nu trece prin alta piesa si nu ramane suprapusa', () => {
    const blocker = solid(wardrobe, 0, -1.7);
    const step = resolveDrag({ ...input({ pointer: { x: 1.9, z: -1.7 }, wall: 'N', obstacles: [blocker] }), from: { x: -1.6, z: -1.7, rotation: 0 } });
    expect(step.reason).toBe('FURNITURE');
    expect(step.x).toBeCloseTo(-1.6, 9);
    free(step, [blocker]);
  });

  it('la perete ocupat aluneca langa vecin; fara loc, ramane cu rotatia veche', () => {
    const blocker = solid(wardrobe, 2.2, -0.6, 270);
    const beside = resolveDrag({ ...input({ pointer: { x: 2.15, z: 0.7 }, obstacles: [blocker] }), from: { x: 1, z: 1, rotation: 0 } });
    expect(beside).toMatchObject({ rotation: 270, wall: 'E', reason: null });
    expect(beside.z).toBeCloseTo(1, 9);
    free(beside, [blocker]);
    const full = [solid(wardrobe, 2.2, -1.2, 270), solid(wardrobe, 2.2, 0.4, 270)];
    const stays = resolveDrag({ ...input({ pointer: { x: 2.15, z: 0.2 }, obstacles: full }), from: { x: 0.4, z: 0.2, rotation: 0 } });
    expect(stays.rotation).toBe(0);
    free(stays, full);
  });

  it('orice traseu ramane valid, pas cu pas', () => {
    const obstacles = [solid(wardrobe, -1.7, -1.7), solid({ widthM: 1.4, depthM: 0.8, heightM: 0.75 }, 0.6, 0.3), solid(wardrobe, 2.2, 0.6, 270)];
    let from = { x: -0.6, z: 1.2, rotation: 0 as StudioRotation };
    let wall: StudioWall | null = null;
    for (let i = 0; i < 400; i++) {
      const pointer = { x: 3 * Math.sin(i / 17), z: 2.4 * Math.cos(i / 29) };
      const step = resolveDrag({ ...input({ pointer, wall, obstacles, rotation: from.rotation, grab: { x: 0.5, z: 0.1 } }), from });
      free(step, obstacles);
      from = { x: step.x, z: step.z, rotation: step.rotation };
      wall = step.wall;
    }
  });
});

describe('locul unei piese noi', () => {
  it('sta cu spatele la peretele din spate, centrata', () => {
    expect(findWallSpot({ room, kind: 'WARDROBE', config: wardrobe, obstacles: [], openings: [] })).toEqual({ x: 0, z: -1.7, rotation: 0 });
  });
  it('ocoleste usa si fereastra, iar corpul suspendat se poate aseza peste o piesa joasa', () => {
    const door: StudioOpening = { id: 'd', wall: 'N', kind: 'DOOR', offset: 0 };
    const spot = findWallSpot({ room, kind: 'WARDROBE', config: wardrobe, obstacles: [], openings: [door] })!;
    expect(spot.rotation).toBe(0);
    expect(Math.abs(spot.x)).toBeGreaterThan(1.25);
    const window: StudioOpening = { id: 'w', wall: 'N', kind: 'WINDOW', offset: 0 };
    const beside = findWallSpot({ room, kind: 'WARDROBE', config: wardrobe, obstacles: [], openings: [window] })!;
    expect(beside.rotation === 0 ? Math.abs(beside.x) >= 1.4 : true).toBe(true);
    const low = solid({ widthM: 1.2, depthM: 0.45, heightM: 0.9 }, 0, -1.775);
    const above = findWallSpot({ room, kind: 'WALL_CABINET', config: cabinet, obstacles: [low], openings: [] })!;
    expect(above.x).toBe(0);
    expect(above.z).toBeCloseTo(-1.825, 9);
  });
  it('peretele plin trimite piesa la urmatorul; camera plina intoarce null', () => {
    const full = [solid({ widthM: 5, depthM: 0.6, heightM: 2.2 }, 0, -1.7)];
    expect(findWallSpot({ room, kind: 'WARDROBE', config: wardrobe, obstacles: full, openings: [] })?.rotation).toBe(90);
    expect(findWallSpot({ room, kind: 'WARDROBE', config: wardrobe, obstacles: [{ x: 0, z: 0, hx: 2.5, hz: 2 }], openings: [] })).toBeNull();
    expect(findWallSpot({ room, kind: 'TABLE', config: wardrobe, obstacles: [], openings: [] })).toBeNull();
  });
  it('fiecare perete foloseste rotatia lui', () => {
    expect(BACK_TO_WALL).toEqual({ N: 0, W: 90, S: 180, E: 270 });
  });
});
