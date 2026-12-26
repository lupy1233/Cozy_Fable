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

  // doua piese fata in fata, la distanta data, in mijlocul unei camere largi
  const facing = (a: Piece3dKind, b: Piece3dKind, gap: number) => {
    const da = defaultPieceConfig(a).depthM, db = defaultPieceConfig(b).depthM;
    pieces.front = piece('front', a);
    pieces.across = piece('across', b);
    return check([put('front', 0, -2.5 + da / 2), put('across', 0, -2.5 + da + gap + db / 2, 180)], [{ id: 'd', wall: 'E', kind: 'DOOR', offset: 1.4 }], { ...room, widthM: 5, depthM: 5 });
  };

  it('intre canapea si masuta sau taburet e loc de picioare, nu trecere', () => {
    for (const low of ['TABLE', 'OTTOMAN'] as const) for (const gap of [0.3, 0.4, 0.45, 0.5, 0.55]) expect(facing('SOFA', low, gap)).toEqual([]);
    expect(facing('BED', 'BENCH', 0.4)).toEqual([]);
  });

  it.each([['WARDROBE', 'BED'], ['DRESSER', 'TABLE'], ['BOOKCASE', 'SOFA'], ['TV_UNIT', 'TABLE'], ['DESK', 'BED']] as const)(
    '%s in fata %s: o observatie la orice distanta sub 60 cm, cu masura ei, si niciuna peste', (a, b) => {
      for (const gap of [0.3, 0.4, 0.45, 0.5, 0.55, 0.59]) {
        const hits = facing(a, b, gap);
        const narrow = hits.filter((c) => c.kind === 'NARROW_PASSAGE');
        // unde sertarul sau usa oricum se loveste de piesa aceea, nu se mai spune inca o data
        if (hits.some((c) => c.kind !== 'NARROW_PASSAGE')) expect(narrow).toEqual([]);
        else expect(narrow.map((c) => c.cm)).toEqual([Math.round(gap * 100)]);
      }
      for (const gap of [0.65, 0.8]) expect(facing(a, b, gap)).toEqual([]);
    });

  // un pat de-a curmezisul unui dormitor ingust, intre usa si dulap; `gap` = cat ramane la picioarele lui
  const narrowBedroom = (gap: number) => {
    pieces.bed = piece('bed', 'BED', { widthM: 1.8, heightM: 1, depthM: 2.2 });
    const r = { ...room, widthM: 4.4, depthM: 2.2 + gap };
    return check([put('bed', -0.2, -r.depthM / 2 + 1.1), put('wardrobe', 1.9, 0, 270)], [{ id: 'd', wall: 'W', kind: 'DOOR', offset: 0 }], r);
  };

  it('un drum inchis de tot se spune, nu trece drept „totul e in regula”', () => {
    for (const gap of [0.02, 0.05, 0.1, 0.12]) {
      const hits = narrowBedroom(gap);
      expect(hits.map((c) => [c.kind, c.placementId])).toEqual([['UNREACHABLE', 'wardrobe@1.9:0']]);
    }
    // de la 20 cm in sus se spune cat a ramas, oriunde ar cadea fata de grila
    for (const cm of [20, 21, 22, 23, 24, 25, 30, 45, 55]) expect(narrowBedroom(cm / 100).map((c) => [c.kind, c.cm])).toEqual([['NARROW_PASSAGE', cm]]);
    expect(narrowBedroom(0.65)).toEqual([]);
  });

  it('o camera taiata in doua: jumatatea fara usa se spune o data, iar o usa ramasa singura, si ea', () => {
    pieces.wall = piece('wall', 'BOOKCASE', { widthM: 2, heightM: 2, depthM: 0.35 });
    const row = [put('wall', -1, 0), put('wall', 1, 0)];
    const south: StudioOpening = { id: 'd', wall: 'S', kind: 'DOOR', offset: 0 }, north: StudioOpening = { id: 'n', wall: 'N', kind: 'DOOR', offset: 1 };
    const pair = check([...row, put('dresser', -1.3, -1.775), put('dresser', 0, -1.775)], [south]);
    expect(pair.map((c) => [c.kind, c.placementId])).toEqual([['UNREACHABLE', 'dresser@-1.3:-1.775']]);
    const alone = check(row, [south, north]);
    expect(kinds(alone)).toEqual(['UNREACHABLE']);
    expect(alone[0].placementId).toBeUndefined();
    // un raft fara usi, acoperit cu totul de alt corp
    pieces.shelf = piece('shelf', 'BOOKCASE', { widthM: 1, heightM: 2, depthM: 0.35 });
    expect(kinds(check([put('shelf', 0, -1.825), put('table', 0, -1.24)], [south]))).toEqual(['UNREACHABLE']);
  });

  it('un colt pe unde nu are nimeni de ce sa treaca nu e o trecere ingusta', () => {
    pieces.desk = piece('desk', 'DESK', { widthM: 1.4, heightM: 0.75, depthM: 0.6 });
    // 50 cm intre latura biroului si perete; de la usa la birou se merge pe unde sunt 60
    expect(check([put('desk', 0, -1.03)], [{ id: 'd', wall: 'E', kind: 'DOOR', offset: -0.24 }], { ...room, widthM: 2.4, depthM: 2.66 })).toEqual([]);
  });

  it('acelasi loc stramt se spune o singura data si cand in fata e peretele', () => {
    const facingWall = (gap: number, door: StudioOpening) => kinds(check([put('wardrobe', 0, 2 - gap - 0.3)], [door]));
    const here: StudioOpening = { id: 'd', wall: 'S', kind: 'DOOR', offset: 0.6 }, away: StudioOpening = { ...here, wall: 'N', offset: 1 };
    for (const gap of [0.45, 0.55]) expect(facingWall(gap, here)).toEqual(['DOOR_BLOCKED']);
    expect(facingWall(0.3, here)).not.toContain('NARROW_PASSAGE');
    expect(facingWall(0.2, away)).not.toContain('NARROW_PASSAGE');
    expect(facingWall(0.45, away)).toEqual(['NARROW_PASSAGE']);
  });

  it('un lavoar suspendat are nevoie de loc in fata, ca unul pe podea', () => {
    pieces.vanity = piece('vanity', 'BATHROOM_VANITY', { widthM: 0.8, heightM: 0.5, depthM: 0.5, mountingHeightM: 0.3 });
    pieces.low = piece('low', 'BOOKCASE', { widthM: 0.8, heightM: 1, depthM: 0.3 });
    const hits = check([put('vanity', 0, -1.75), put('low', 0, -0.95)]);
    expect(hits.filter((c) => c.kind === 'NARROW_PASSAGE').map((c) => c.cm)).toEqual([40]);
  });

  it('ramane rapida si intr-o camera plina', () => {
    const many = Array.from({ length: 40 }, (_, i) => put('table', -3.2 + (i % 8) * 0.9, -3.4 + Math.floor(i / 8) * 1.5));
    const start = performance.now();
    check(many, [], { ...room, widthM: 8, depthM: 8 });
    expect(performance.now() - start).toBeLessThan(400);
  });
});
