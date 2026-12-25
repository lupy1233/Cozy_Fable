import { describe, expect, it } from 'vitest';
import { defaultPieceConfig, type Piece3dKind, type PieceConfig3d, type StudioOpening, type StudioPiece, type StudioPlacement, type StudioRoom } from '@marketplace/shared';
import { roomChecks } from './room-checks';

const room: StudioRoom = { widthM: 4, depthM: 4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' };
const piece = (id: string, kind: Piece3dKind, patch: Partial<PieceConfig3d> = {}): StudioPiece => ({ id, name: id, kind, config: { ...defaultPieceConfig(kind), ...patch }, updatedAt: 0 });
const pieces: Record<string, StudioPiece> = Object.fromEntries([
  piece('dresser', 'DRESSER', { widthM: 1.2, heightM: 0.9, depthM: 0.45 }),
  piece('wardrobe', 'WARDROBE', { widthM: 1.8, heightM: 2.2, depthM: 0.6 }),
  piece('cabinet', 'WALL_CABINET', { widthM: 1.2, heightM: 0.6, depthM: 0.35 }),
  piece('table', 'TABLE', { widthM: 1.4, heightM: 0.75, depthM: 0.8 }),
].map((p) => [p.id, p]));
const put = (pieceId: string, x: number, z: number, rotation: StudioPlacement['rotation'] = 0): StudioPlacement => ({ id: `${pieceId}@${x}:${z}`, pieceId, x, z, rotation });
const check = (placements: StudioPlacement[], openings: StudioOpening[] = [], r = room) => roomChecks({ room: r, placements, openings }, pieces);
const kinds = (list: ReturnType<typeof check>) => list.map((c) => c.kind);

describe('verificarile camerei', () => {
  it('o camera asezata normal nu primeste nicio observatie', () => {
    const door: StudioOpening = { id: 'd', wall: 'S', kind: 'DOOR', offset: 1.2 };
    const window: StudioOpening = { id: 'w', wall: 'N', kind: 'WINDOW', offset: 1.2 };
    expect(check([put('wardrobe', -1.7, -0.9, 90), put('dresser', 1.775, 0, 270), put('table', 0.2, 0.2)], [door, window])).toEqual([]);
    expect(check([])).toEqual([]);
  });

  it('usa blocata, dar nu si corpul de deasupra usii', () => {
    const door: StudioOpening = { id: 'd', wall: 'N', kind: 'DOOR', offset: 0, h: 2.05 };
    const hits = check([put('dresser', 0.5, -1.775)], [door]);
    expect(kinds(hits)).toContain('DOOR_BLOCKED');
    expect(hits[0].placementId).toBe('dresser@0.5:-1.775');
    pieces.high = piece('high', 'WALL_CABINET', { widthM: 1.2, heightM: 0.4, depthM: 0.35, mountingHeightM: 2.1 });
    expect(kinds(check([put('high', 0, -1.825)], [door]))).toEqual([]);
  });

  it('fereastra acoperita de un dulap; comoda de sub pervaz e in regula', () => {
    const window: StudioOpening = { id: 'w', wall: 'N', kind: 'WINDOW', offset: 0, sill: 0.9, h: 1.2 };
    expect(kinds(check([put('wardrobe', 0.2, -1.7)], [window]))).toEqual(['WINDOW_COVERED']);
    expect(check([put('dresser', 0, -1.775)], [window])).toEqual([]);
  });

  it('priza ascunsa de o piesa lipita de perete', () => {
    const outlet: StudioOpening = { id: 'o', wall: 'E', kind: 'OUTLET', offset: 0.3 };
    expect(kinds(check([put('dresser', 1.775, 0, 270)], [outlet]))).toEqual(['OUTLET_COVERED']);
    expect(check([put('dresser', 1.4, 0, 270)], [outlet]).filter((c) => c.kind === 'OUTLET_COVERED')).toEqual([]);
  });

  it('usa sau sertarul care se loveste spune de ce anume', () => {
    // dulapul priveste spre comoda aflata la 25 cm in fata lui
    const hits = check([put('wardrobe', 0, -1.7), put('table', 0, -0.75)]);
    const blocked = hits.find((c) => c.kind === 'LEAF_BLOCKED' || c.kind === 'DRAWER_BLOCKED');
    expect(blocked).toMatchObject({ placementId: 'wardrobe@0:-1.7', otherId: 'table@0:-0.75' });
    // intors cu fata la perete, la 5 cm
    const wall = check([put('dresser', 0, -1.7, 180)]).find((c) => c.kind === 'DRAWER_BLOCKED');
    expect(wall).toBeDefined();
    expect(wall!.otherId).toBeUndefined();
  });

  it('trecerea sub 60 cm e masurata in centimetri, cea de 70 cm nu apare', () => {
    // un rand de dulapuri imparte camera in doua, cu o trecere langa perete; in ambele jumatati e o piesa
    const split = (gap: number) => {
      pieces.wall = piece('wall', 'BOOKCASE', { widthM: 4 - gap, heightM: 2, depthM: 0.35 });
      return check([put('wall', -gap / 2, 0), put('dresser', 0, -1.775), put('dresser', 0, 1.775, 180)]).filter((c) => c.kind === 'NARROW_PASSAGE');
    };
    const narrow = split(0.45);
    expect(narrow).toHaveLength(1);
    expect(narrow[0].cm).toBe(45);
    expect(narrow[0].at.x).toBeCloseTo(2 - 0.225, 1);
    expect(split(0.7)).toEqual([]);
  });

  it('ramane rapida si intr-o camera plina', () => {
    const many = Array.from({ length: 40 }, (_, i) => put('table', -3.2 + (i % 8) * 0.9, -3.4 + Math.floor(i / 8) * 1.5));
    const start = performance.now();
    check(many, [], { ...room, widthM: 8, depthM: 8 });
    expect(performance.now() - start).toBeLessThan(400);
  });
});
