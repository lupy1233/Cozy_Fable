import { describe, expect, it } from 'vitest';
import { defaultPieceConfig } from './questionnaire/piece3d';
import { readStudioDraftData, repairStudioDraftData, type StudioDraftData, type StudioOpening, type StudioPiece } from './studio.schemas';

const piece = (id: string, updatedAt = 0, name = id): StudioPiece => ({ id, name, kind: 'NIGHTSTAND', config: defaultPieceConfig('NIGHTSTAND'), updatedAt });
const outlet = (id: string, offset: number): StudioOpening => ({ id, wall: 'N', kind: 'OUTLET', offset });
const draft = (patch: Partial<StudioDraftData> = {}): StudioDraftData => ({
  version: 3,
  pieces: { p: piece('p') },
  scenes: [{ id: 'room', name: 'Dormitor', room: { widthM: 4, depthM: 4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' }, placements: [{ id: 'a', pieceId: 'p', x: 0, z: 0, rotation: 0 }], openings: [] }],
  activeSceneId: 'room',
  ...patch,
});
const strict = (data: unknown) => () => readStudioDraftData(data, true);

describe('repararea ciornelor de Studio', () => {
  it('61 de piese: raman cele asezate si cele mai noi, dispare doar cea in plus', () => {
    const pieces = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`p${i}`, piece(`p${i}`, i)]));
    const raw = draft({ pieces, scenes: [{ ...draft().scenes[0], placements: [{ id: 'a', pieceId: 'p0', x: 0, z: 0, rotation: 0 }] }] });
    const before = JSON.stringify(raw);
    expect(strict(raw)).toThrow();
    const result = repairStudioDraftData(raw)!;
    expect(Object.keys(result.data.pieces)).toHaveLength(60);
    expect(result.data.pieces.p0).toBeDefined();
    expect(result.data.pieces.p1).toBeUndefined();
    expect(result.data.scenes[0].placements).toHaveLength(1);
    expect(result.report).toEqual({ pieces: 1, placements: 0, openings: 0, scenes: 0, names: 0, sizes: 0, house: false });
    expect(JSON.stringify(raw)).toBe(before);
  });

  it('25 de goluri si un nume de 61 de litere se repara, restul ramane neatins', () => {
    const openings = Array.from({ length: 25 }, (_, i) => outlet(`o${i}`, -1.8 + i * 0.15));
    const long = 'ș'.repeat(61);
    const raw = draft({ scenes: [{ ...draft().scenes[0], name: long, openings }] });
    expect(strict(raw)).toThrow();
    const result = repairStudioDraftData(raw)!;
    expect(result.data.scenes[0].openings.map((o) => o.id)).toEqual(openings.slice(0, 24).map((o) => o.id));
    expect(result.data.scenes[0].name).toBe('ș'.repeat(60));
    expect(result.report).toMatchObject({ openings: 1, names: 1, placements: 0 });
    expect(strict(result.data)).not.toThrow();
  });

  it('nu taie un emoji in doua si pastreaza un nume pentru o camera fara nume', () => {
    const raw = draft({ scenes: [{ ...draft().scenes[0], name: 'a'.repeat(59) + '🛋️' }, { ...draft().scenes[0], id: 'b', name: '' }] });
    const names = repairStudioDraftData(raw)!.data.scenes.map((s) => s.name);
    expect(names[0]).toBe('a'.repeat(59));
    expect(names[1]).toBe('Camera 2');
  });

  it('usa care leaga doua camere ramane cand golurile depasesc limita', () => {
    const room = draft().scenes[0].room;
    const a = [...Array.from({ length: 24 }, (_, i) => outlet(`o${i}`, -1.8 + i * 0.15)), { id: 'link-a', wall: 'E', kind: 'DOOR', offset: 0 } as StudioOpening];
    const raw = draft({
      scenes: [
        { id: 'room', name: 'A', room, placements: [], openings: a },
        { id: 'other', name: 'B', room, placements: [], openings: [{ id: 'link-b', wall: 'W', kind: 'DOOR', offset: 0 }] },
      ],
      house: { version: 1, floors: [{ id: 'ground', name: '1' }], roomTransforms: { room: { floorId: 'ground', x: 0, z: 0, rotation: 0 }, other: { floorId: 'ground', x: 4.09, z: 0, rotation: 0 } }, connections: [{ id: 'c', sceneA: 'room', openingA: 'link-a', sceneB: 'other', openingB: 'link-b' }] },
    });
    const result = repairStudioDraftData(raw)!;
    expect(result.data.scenes[0].openings).toHaveLength(24);
    expect(result.data.scenes[0].openings.some((o) => o.id === 'link-a')).toBe(true);
    expect(result.data.house?.connections).toHaveLength(1);
    expect(result.report.house).toBe(false);
  });

  it('piese stricate, asezari agatate, camera activa lipsa si cote imposibile', () => {
    const raw = {
      ...draft(), activeSceneId: 'missing',
      pieces: { p: piece('p'), bad: { id: 'bad', name: 'x', kind: 'SPACESHIP', config: {}, updatedAt: 0 }, junk: null },
      scenes: [{ ...draft().scenes[0], room: { widthM: 99, depthM: 'x', wallHeightM: 1, wallColor: 4, floorColor: 'F'.repeat(40) },
        placements: [...draft().scenes[0].placements, { id: 'b', pieceId: 'bad', x: 0, z: 0, rotation: 0 }, { id: 'c', pieceId: 'p', x: 0, z: 0, rotation: 45 }],
        openings: [{ id: 'w', wall: 'N', kind: 'WINDOW', offset: 0, w: 9 }, { id: 'tall', wall: 'N', kind: 'DOOR', offset: 0, h: 2.4 }] }],
    };
    const result = repairStudioDraftData(raw)!;
    expect(result.data.activeSceneId).toBe('room');
    expect(result.data.scenes[0].room).toEqual({ widthM: 8, depthM: 3.4, wallHeightM: 2.2, wallColor: 'VAR', floorColor: 'F'.repeat(20) });
    expect(result.data.scenes[0].openings).toEqual([{ id: 'w', wall: 'N', kind: 'WINDOW', offset: 0, w: 2.4 }]);
    // cotele aduse in limite se spun si ele: camera si fereastra (golul scos se numara la goluri)
    expect(result.report).toMatchObject({ pieces: 2, placements: 2, openings: 1, sizes: 2 });
  });

  it('o ciorna reparata fara cote schimbate nu anunta cote', () => {
    const raw = { ...draft(), activeSceneId: 'missing' };
    expect(repairStudioDraftData(raw)!.report.sizes).toBe(0);
  });

  it.each([null, [], {}, { version: 4, pieces: {}, scenes: [] }, { version: 3, pieces: {}, scenes: [] }, { version: 3, pieces: [], scenes: [{}] }])('refuza ce nu e o ciorna cunoscuta (%#)', (raw) => {
    expect(repairStudioDraftData(raw)).toBeNull();
  });
});
