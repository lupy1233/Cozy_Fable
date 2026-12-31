import { buildInteriorDetails, buildPanels, buildStaticHandles, defaultPieceConfig, normalizePieceConfig, PIECE3D_KINDS, pieceConfig3dSchema, pieceElevation, type Piece3dKind, type PieceConfig3d, type StudioPlacement } from '@marketplace/shared';
import { Box3, BufferAttribute, BufferGeometry, Color, Group, Mesh, Raycaster, Triangle, Vector3, type Intersection } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { finishSpecForConfig } from '@/components/configurator/piece3d/finishes';
import { WOOD_TILE_M } from '@/components/configurator/piece3d/showroom-wood';
import { createPieceGeometry } from '@/components/studio/piece-mesh';
import { makeArFile, makeArModel } from './ar-file';
import { AR_LIMITS, type ArLook, type ArModel } from './ar-model';
import { arStudioOf, STUDIO_DETAILS, type StudioWhat } from './ar-studio';
import { standsOnFloor, type ArPiece, type StudioArScene } from './ar-what';
import { atOnce } from './slices';
import { inspectUsdz } from './usdz-inspect';

/* Mobila din Studio pentru telefon: ce vede omul in camera lui e ce vedea pe ecran. Adevarul e geometria Studioului (piece-mesh.tsx),
   pusa la locul ei cu three; amandoua se privesc cu aceleasi raze. */
type Over = Partial<PieceConfig3d>;
type Zones = PieceConfig3d['columns'][number]['zones'];
const col = (...zones: Zones) => ({ zones });
const DOOR: Zones[number] = { type: 'DOOR', fill: 'SHELVES', count: 2 }, HANGING: Zones[number] = { type: 'DOOR', fill: 'HANGING', count: 1 }, OPEN: Zones[number] = { type: 'OPEN', fill: 'SHELVES', count: 2 }, RAIL: Zones[number] = { type: 'OPEN', fill: 'HANGING', count: 1 }, DRAWERS: Zones[number] = { type: 'DRAWERS', count: 3 };
function pieceOf(kind: Piece3dKind, over: Over = {}): ArPiece {
  const config = normalizePieceConfig(kind, { ...defaultPieceConfig(kind), ...over });
  expect(pieceConfig3dSchema(kind).safeParse(config).success, `${kind} ${JSON.stringify(over)}`).toBe(true);
  return { kind, config };
}
type Put = readonly [piece: ArPiece, x?: number, z?: number, rotation?: StudioPlacement['rotation']];
const sceneOf = (...list: Put[]): StudioArScene => ({
  placements: list.map(([, x = 0, z = 0, rotation = 0], i) => ({ id: `loc-${i}`, pieceId: `piesa-${i}`, x, z, rotation })),
  pieces: Object.fromEntries(list.map(([piece], i) => [`piesa-${i}`, { ...piece, id: `piesa-${i}`, name: `Nume ${i}`, updatedAt: 0 }])),
});
/* tot ce schimba forma sau culoarea unei piese */
const ROUND = { finish: 'STEJAR', table: { type: 'DINING', shape: 'ROUND', seats: 'FOUR' } } satisfies Over;
const VARIANTS: readonly (readonly [string, Piece3dKind, Over])[] = [
  ...PIECE3D_KINDS.map((kind) => [`${kind}`, kind, { frontStyle: 'HANDLE' }] as const),
  ['pat cu sertare, lemn', 'BED', { finish: 'NUC', bed: { mattressSize: 'K_180', storage: 'DRAWERS', upholstered: false } }],
  ['pat tapitat', 'BED', { finish: 'STEJAR', bed: { mattressSize: 'Q_160', storage: 'NONE', upholstered: true } }],
  ['pat cu lada, tapitat', 'BED', { bed: { mattressSize: 'S_90', storage: 'LIFT_UP', upholstered: true } }],
  ['masa rotunda', 'TABLE', ROUND],
  ['masuta', 'TABLE', { finish: 'NUC', widthM: 0.9, depthM: 0.6, table: { type: 'COFFEE', shape: 'RECTANGULAR' } }],
  ['masa extensibila', 'TABLE', { finish: 'STEJAR', table: { type: 'DINING', shape: 'EXTENDABLE', seats: 'SIX' } }],
  ['banca tapitata', 'BENCH', { finish: 'STEJAR', bench: { style: 'SIMPLE', upholsteredSeat: true } }],
  ['banca pentru incaltaminte', 'BENCH', { finish: 'NUC', bench: { style: 'WITH_SHOE_SPACE', upholsteredSeat: false } }],
  ['canapea cu sezlong', 'SOFA', { widthM: 2.6, upholstery: { fabric: 'BOUCLE', color: '#d9cfbf', firmness: 'SOFT', base: 'WALNUT' }, sofa: { seats: 3, layout: 'CHAISE_LEFT', bodyDepthM: 0.95, arms: 'WIDE', cushions: 'SPLIT', chaiseDepthM: 1.6 } }],
  ['canapea, sezlong in dreapta', 'SOFA', { widthM: 2.6, upholstery: { fabric: 'VELVET', color: '#7d8a74', firmness: 'FIRM', base: 'BLACK' }, sofa: { seats: 2, layout: 'CHAISE_RIGHT', bodyDepthM: 0.9, arms: 'SLIM', cushions: 'BENCH', chaiseDepthM: 1.5 } }],
  ['taburet rotund', 'OTTOMAN', { widthM: 0.6, depthM: 0.6, ottoman: { shape: 'ROUND', storage: false } }],
  ['lavoar suspendat', 'BATHROOM_VANITY', { finish: 'STEJAR', widthM: 1.4, vanity: { mounting: 'WALL', basins: 'DOUBLE', storage: 'DRAWERS', handles: 'HANDLE', countertop: 'DARK' } }],
  ['lavoar cu usi', 'BATHROOM_VANITY', { finish: 'NUC', vanity: { mounting: 'FLOOR', basins: 'SINGLE', storage: 'DOORS', handles: 'PUSH', countertop: 'LIGHT' } }],
  ['cuier cu oglinda', 'ENTRYWAY', { finish: 'STEJAR', entryway: { hooks: 4, mirror: 'RIGHT', upperShelf: true, upholsteredSeat: true, shoeStorage: 'DOORS' } }],
  ['dulap cu usi glisante', 'WARDROBE', { finish: 'STEJAR', widthM: 2.4, doorMode: 'SLIDING', frontStyle: 'HANDLE', columns: [col(RAIL), col(OPEN), col(OPEN)] }],
  ['dulap cu usi si sertare', 'WARDROBE', { finish: 'NUC', widthM: 1.8, frontStyle: 'HANDLE', columns: [col(DOOR, DRAWERS), col(HANGING), col(OPEN, DOOR)] }],
  ['dulap deschis, cu bara si umerase', 'WARDROBE', { finish: 'STEJAR', widthM: 1.2, columns: [col(RAIL), col(OPEN)] }],
  ['comoda pe picioare', 'DRESSER', { finish: 'CUSTOM', customColor: '#a3b5c9', frontStyle: 'HANDLE', legs: true }],
];

/* camera asa cum o deseneaza Studioul: geometria piesei inchise (ClosedPiece), la inaltimea si la locul ei */
function drawn({ placements, pieces }: StudioArScene): Group {
  const all = new Group();
  for (const { pieceId, x, z, rotation } of placements) {
    const { kind, config } = pieces[pieceId], structure = buildPanels(config, kind), panels = [...structure, ...buildInteriorDetails(structure), ...buildStaticHandles(config, structure)];
    const mesh = new Mesh(createPieceGeometry(panels, finishSpecForConfig(config), true)!), spot = new Group();
    /* nu chiar mijlocul: acolo se intalnesc des doua triunghiuri */
    mesh.userData.parts = panels.map((p) => new Vector3(p.x + 0.0013, p.y + 0.0007, p.z + 0.0009));
    mesh.position.y = pieceElevation(config);
    spot.position.set(x, 0, z);
    spot.rotation.y = (rotation * Math.PI) / 180;
    all.add(spot.add(mesh));
  }
  all.updateMatrixWorld(true);
  return all;
}
/* ce primeste telefonul, intors la locul lui din camera */
function onPhone({ meshes, shift }: ArModel): Group {
  const all = new Group();
  for (const { points, normals, uvs, faces, look } of meshes) {
    const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(points), 3)).setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3)).setIndex(faces), mesh = new Mesh(g);
    if (uvs) g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    mesh.userData.look = look;
    all.add(mesh);
  }
  all.position.set(...shift);
  all.updateMatrixWorld(true);
  return all;
}
const make = (what: StudioWhat, step = 0): ArModel => { const m = atOnce(arStudioOf(what, STUDIO_DETAILS[step])); if (!m || m === 'HEAVY') throw new Error(String(m)); return m; };
const boxOf = (g: Group): Box3 => new Box3().setFromObject(g, true);
const off = (a: Box3, b: Box3): number => Math.max(...a.min.clone().sub(b.min).toArray().map(Math.abs), ...a.max.clone().sub(b.max).toArray().map(Math.abs));

/* locul din poza lemnului, ca in shaderul Studioului (woodX, woodY, woodZ din piece-mesh.tsx) */
function woodAt(hit: Intersection): [number, number] {
  const g = (hit.object as Mesh).geometry, { a, b, c } = hit.face!, corner = (name: string, i: number) => new Vector3().fromBufferAttribute(g.getAttribute(name), i), local = hit.object.worldToLocal(hit.point.clone());
  const w = Triangle.getBarycoord(local, corner('position', a), corner('position', b), corner('position', c), new Vector3())!, mix = (name: string) => corner(name, a).multiplyScalar(w.x).addScaledVector(corner(name, b), w.y).addScaledVector(corner(name, c), w.z);
  const sp = mix('surfacePosition'), n = mix('normal'), [x, y, z] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)], axis = g.getAttribute('surfaceData').getW(a);
  if (axis === 0) return x > 0.8 ? [sp.y, sp.z] : [y > z ? sp.z : sp.y, sp.x];
  if (axis === 1) return y > 0.8 ? [sp.x, sp.z] : [z > x ? sp.x : sp.z, sp.y];
  return z > 0.8 ? [sp.x, sp.y] : [y > x ? sp.x : sp.y, sp.z];
}
/* de unde se uita omul: din fata, din colturi, de sus, din spate si de jos */
const EYES = [[0, 0.15, 1], [-0.8, 0.45, 1], [0.9, 0.3, 0.8], [0.15, 1, 0.35], [-0.5, 0.3, -1], [0.4, 0.05, -1], [0.3, -0.45, 1]].map((v) => new Vector3(...v).normalize());
/* spre fiecare panou, de jur imprejur */
const AROUND = [[0.05, 0.15, 1], [-1, 0.3, 0.2], [1, 0.3, -0.25], [-0.2, 0.25, -1], [0.15, 1, 0.35]].map((v) => new Vector3(...v).normalize());
interface Seen { /** raze la intamplare: cate au atins ceva si ce nu se potriveste */ rays: number; wrong: string[]; /** la fel, pentru razele trimise spre mijlocul fiecarui panou, oricat de mic */ aimed: number; parts: string[]; /** cate au comparat fibra */ wood: number }
/** aceleasi raze spre amandoua: acelasi loc (sub 1,5 mm), aceeasi culoare, acelasi luciu, acelasi loc din poza lemnului */
function compare(screen: Group, phone: Group, perEye = 24, each = true): Seen {
  const box = boxOf(screen), size = box.getSize(new Vector3()), ray = new Raycaster(), seen: Seen = { rays: 0, wrong: [], aimed: 0, parts: [], wood: 0 };
  /* undefined = raza trece pe langa; '' = se potriveste */
  const look = (to: Vector3, eye: Vector3): string | undefined => {
    ray.set(to.clone().addScaledVector(eye, 9), eye.clone().negate());
    const [a, twin] = ray.intersectObject(screen, true), [b] = ray.intersectObject(phone, true);
    if (!a && !b) return undefined;
    const own = b?.object.userData.look as ArLook | undefined;
    /* linia inchisa dintre fronturi: pe ecran, raza intra in rost */
    if (own?.roughness === 1) return a && a.distance < b.distance - 0.001 ? 'linie in fata' : '';
    if (!a || !b || !own) return a ? 'lipseste' : 'in plus';
    const g = (a.object as Mesh).geometry, color = g.getAttribute('color'), data = g.getAttribute('surfaceData'), at = a.face!.a, rgb = new Color(own.color);
    /* pe o muchie, o raza piezisa cade cativa milimetri mai incolo, desi fata e la locul ei: se masoara si drept pe ea */
    const gap = b.point.clone().sub(a.point), place = gap.length() < 0.006 ? Math.min(...[a, b].map((h) => Math.abs(gap.dot(h.face!.normal.clone().transformDirection(h.object.matrixWorld))))) : gap.length(), paint = Math.abs(rgb.r - color.getX(at)) + Math.abs(rgb.g - color.getY(at)) + Math.abs(rgb.b - color.getZ(at));
    if (place > 0.0015 || paint > 1e-4 || Math.abs(own.roughness - data.getX(at)) > 1e-6 || Math.abs(own.metal - data.getY(at)) > 1e-6 || own.grain !== (data.getZ(at) === 1)) return `${own.color} la ${(place * 1000).toFixed(1)} mm`;
    /* pe muchia rotunjita, ecranul alege la fiecare punct, iar aici la fiecare triunghi; unde stau doua placi in acelasi plan, ecranul alege la intamplare */
    if (own.grain && Math.max(...a.face!.normal.toArray().map(Math.abs)) > 0.999 && !(twin && twin.distance - a.distance < 1e-5)) {
      const from = woodAt(a), d = [b.uv!.x - from[0] / WOOD_TILE_M[0], b.uv!.y - from[1] / WOOD_TILE_M[1]].map((v, k) => Math.abs(v - Math.round(v)) * WOOD_TILE_M[k]);
      if (Math.max(...d) > 0.001) return `lemn mutat cu ${d.map((v) => (v * 1000).toFixed(1))} mm`;
      seen.wood++;
    }
    return '';
  };
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const eye of EYES) for (let i = 0; i < perEye; i++) { const said = look(new Vector3(next(), next(), next()).multiply(size).add(box.min), eye); if (said !== undefined) { seen.rays++; if (said) seen.wrong.push(said); } }
  if (each) screen.traverse((mesh) => { for (const part of (mesh.userData.parts ?? []) as Vector3[]) for (const eye of AROUND) { const said = look(mesh.localToWorld(part.clone()), eye); if (said !== undefined) { seen.aimed++; if (said) seen.parts.push(said); } } });
  return seen;
}
const limits = { ...AR_LIMITS };
const allow = (over: Partial<Record<keyof typeof AR_LIMITS, number>>) => { Object.assign(AR_LIMITS as Record<string, number>, over); };
afterEach(() => allow(limits));
const paint = async () => new Uint8Array(1000).fill(7);

describe('mobila din Studio pentru telefon', () => {
  it.each(PIECE3D_KINDS)('%s: aceeasi cutie ca pe ecran (sub 1 mm), in toate cele patru pozitii, in metri, pe podea, cu mijlocul in origine', (kind) => {
    const piece = pieceOf(kind, { frontStyle: 'HANDLE' });
    for (const rotation of [0, 90, 180, 270] as const) {
      const studio = sceneOf([piece, 1.37, -0.62, rotation]), m = make({ studio }), box = boxOf(onPhone(m)), hung = pieceElevation(piece.config);
      /* semnul de pe podea al unei piese suspendate nu e al ei */
      if (hung) { expect(box.min.y).toBe(0); box.min.y = boxOf(onPhone({ ...m, meshes: m.meshes.map((x) => ({ ...x, points: x.points.filter((_, i) => x.points[Math.floor(i / 3) * 3 + 1] > 0.001), normals: [], uvs: null, faces: [] })) })).min.y; }
      expect(off(box, boxOf(drawn(studio))), `${rotation} grade`).toBeLessThan(0.001);
      const own = boxOf(onPhone({ ...m, shift: [0, 0, 0] }));
      expect([own.min.x + own.max.x, own.min.y, own.min.z + own.max.z].map((v) => Math.abs(v) < 2e-4)).toEqual([true, true, true]);
      expect(own.getSize(new Vector3()).toArray().every((v, k) => Math.abs(v - m.size[k]) < 1e-4)).toBe(true);
    }
  });

  it.each(VARIANTS)('%s: privita din sapte parti, e piesa de pe ecran — loc, culoare, luciu, fibra', (_name, kind, over) => {
    const piece = pieceOf(kind, over), turn = ([0, 90, 180, 270] as const)[PIECE3D_KINDS.indexOf(kind) % 4], studio = sceneOf([piece, -0.8, 0.45, turn]);
    const seen = compare(drawn(studio), onPhone(make({ studio })));
    expect(seen.rays).toBeGreaterThan(60);
    /* o raza care trece razant pe langa o muchie poate cadea altfel; o piesa mica lipsa ar strica mai mult de una din o suta */
    expect(seen.wrong.length / seen.rays, seen.wrong.slice(0, 6).join('; ')).toBeLessThan(0.02);
    expect(seen.aimed).toBeGreaterThan(8);
    expect(seen.parts.length / seen.aimed, seen.parts.slice(0, 6).join('; ')).toBeLessThan(0.01);
    if (finishSpecForConfig(piece.config).grain && !['SOFA', 'ARMCHAIR', 'OTTOMAN', 'BED'].includes(kind)) expect(seen.wood).toBeGreaterThan(20);
  });

  /* un dormitor si o bucatarie: piese intoarse in toate felurile, una pusa de doua ori, corpuri suspendate */
  const bed = pieceOf('BED', { finish: 'STEJAR', bed: { mattressSize: 'Q_160', storage: 'NONE', upholstered: true } }), night = pieceOf('NIGHTSTAND', { finish: 'STEJAR', frontStyle: 'HANDLE' }), dresser = pieceOf('DRESSER', { finish: 'NUC', frontStyle: 'HANDLE' });
  const wardrobe = pieceOf('WARDROBE', { finish: 'CUSTOM', customColor: '#e6ded0', frontStyle: 'HANDLE', widthM: 1.6, columns: [col(HANGING), col(DOOR)] }), upper = pieceOf('WALL_CABINET', { finish: 'STEJAR', widthM: 0.8 });
  const bedroom = sceneOf([bed, 0, -0.8], [night, -1.2, -1.7], [night, 1.2, -1.7], [wardrobe, -2.1, 0.7, 90], [dresser, 2.05, 0.7, 270], [upper, 0, -1.85], [upper, 0.6, 2, 180]);

  it('toata camera: fiecare piesa la locul ei, si cele suspendate la inaltimea lor; o singura plasa pe aspect, fara culori duble', () => {
    const m = make({ studio: bedroom }), screen = drawn(bedroom), phone = onPhone(m), seen = compare(screen, phone, 50, false);
    expect(off(boxOf(phone), boxOf(screen))).toBeLessThan(0.001);
    expect(seen.rays).toBeGreaterThan(150);
    expect(seen.wrong.length / seen.rays, seen.wrong.slice(0, 6).join('; ')).toBeLessThan(0.02);
    expect(new Set(m.meshes.map((x) => JSON.stringify(x.look))).size).toBe(m.meshes.length);
    expect(m.meshes.length).toBeLessThan(16);
    expect(m.triangles).toBe(m.meshes.reduce((n, x) => n + x.faces.length / 3, 0));
    /* varfurile comune se scriu o singura data */
    expect(m.meshes.reduce((n, x) => n + x.points.length / 3, 0)).toBeLessThan(m.triangles * 2);
    for (const { points, normals, uvs, faces, look } of m.meshes) {
      expect([normals.length, uvs?.length ?? 0, Math.max(...faces)]).toEqual([points.length, look.grain ? (points.length / 3) * 2 : 0, points.length / 3 - 1]);
      /* cifre scurte: a zecea parte de milimetru, poza lemnului fara repetari intregi; normale de lungime 1 */
      expect(points.every((v) => Math.abs(v * 1e4 - Math.round(v * 1e4)) < 1e-6)).toBe(true);
      expect((uvs ?? []).every((v) => Math.abs(v) < 5)).toBe(true);
      expect(normals.every((_, i) => i % 3 !== 0 || Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-3)).toBe(true);
    }
  });

  it('aceeasi piesa in mai multe marimi: fiecare cu marimile ei', () => {
    const shelf = (over: Over) => pieceOf('BOOKCASE', { finish: 'STEJAR', ...over }), sizes = sceneOf([shelf({ widthM: 1 })], [shelf({ widthM: 1.4 }), 2], [shelf({ widthM: 1, heightM: 1.6 }), 4], [shelf({ widthM: 1, depthM: 0.45 }), 6]);
    const screen = drawn(sizes), phone = onPhone(make({ studio: sizes })), seen = compare(screen, phone, 40, false);
    expect(off(boxOf(phone), boxOf(screen))).toBeLessThan(0.001);
    expect(seen.rays).toBeGreaterThan(100);
    expect(seen.wrong.length / seen.rays, seen.wrong.slice(0, 6).join('; ')).toBeLessThan(0.02);
  });

  it('niciun triunghi turtit sau intors pe dos: telefonul nu deseneaza spatele fetelor', () => {
    const all = sceneOf(...VARIANTS.map(([, kind, over], i): Put => [pieceOf(kind, over), (i % 6) * 2.5, Math.floor(i / 6) * 2.5, ([0, 90, 180, 270] as const)[i % 4]]));
    allow({ triangles: 1e6 });
    for (const step of STUDIO_DETAILS.keys()) {
      let bad = 0, count = 0;
      const [a, b, c, n, k] = Array.from({ length: 5 }, () => new Vector3());
      for (const { points, normals, faces } of make({ studio: all }, step).meshes) for (let i = 0; i < faces.length; i += 3) {
        a.fromArray(points, faces[i] * 3); b.fromArray(points, faces[i + 1] * 3).sub(a); c.fromArray(points, faces[i + 2] * 3).sub(a);
        n.set(0, 0, 0); for (let j = 0; j < 3; j++) n.add(k.fromArray(normals, faces[i + j] * 3));
        const out = b.cross(c);
        count++;
        if (out.length() < 1e-12 || out.dot(n) <= 0) bad++;
      }
      expect(count).toBeGreaterThan(10_000);
      expect(bad, `treapta ${step + 1}`).toBe(0);
    }
  });

  /* prima fata atinsa de o raza trasa din `from` spre `to` */
  const touch = (phone: Group, from: readonly number[], to: readonly number[]) => {
    const a = new Vector3(...from), [hit] = new Raycaster(a, new Vector3(...to).sub(a).normalize()).intersectObject(phone, true);
    return { at: hit.point, look: hit.object.userData.look as ArLook };
  };
  const quarter = (color: string) => { const c = new Color(color).multiplyScalar(0.25); return `#${c.getHexString()}`; };

  it('linia dintre fronturi: in rost, cu 2 mm in spatele fetei, in umbra culorii lor', () => {
    const piece = pieceOf('WARDROBE', { finish: 'STEJAR', widthM: 1, columns: [col(HANGING)] }), phone = onPhone(make({ piece })), front = finishSpecForConfig(piece.config).front;
    const [a, b] = buildPanels(piece.config, 'WARDROBE').filter((p) => p.role === 'DOOR_FRONT').sort((p, q) => p.x - q.x), face = a.z + a.d / 2, gap = [a.x + a.w / 2, b.x - b.w / 2];
    expect(gap[1] - gap[0] > 0.001 && gap[1] - gap[0] < 0.01).toBe(true);
    const line = touch(phone, [(gap[0] + gap[1]) / 2, a.y, 5], [(gap[0] + gap[1]) / 2, a.y, 0]);
    expect(line.look).toEqual({ color: quarter(front), roughness: 1, metal: 0, opacity: 1, grain: false });
    expect(line.at.z).toBeCloseTo(face - 0.002, 4);
    /* pe front, cat de aproape de rost, linia nu se vede */
    for (const x of [gap[0] - 0.02, gap[1] + 0.02]) { const door = touch(phone, [x, a.y, 5], [x, a.y, 0]); expect([door.look.color, door.at.z.toFixed(4)]).toEqual([front, face.toFixed(4)]); }
    /* si intre usa si corp */
    const edge = a.x - a.w / 2 - 0.0015;
    expect(touch(phone, [edge, a.y, 5], [edge, a.y, 0]).look.roughness).toBe(1);
  });

  it('usile glisante isi lasa linia pe cea din spate; sertarele patului, in lateral', () => {
    const slide = pieceOf('WARDROBE', { finish: 'STEJAR', widthM: 2, doorMode: 'SLIDING', columns: [col(OPEN), col(OPEN)] }), leaves = buildPanels(slide.config, 'WARDROBE').filter((p) => p.role === 'SLIDING_FRONT').sort((p, q) => q.z - p.z), [near, far] = [leaves[0], leaves.at(-1)!];
    expect(near.z - far.z).toBeGreaterThan(0.01);
    const way = Math.sign(far.x - near.x), x = near.x + way * (near.w / 2 + 0.0025), line = touch(onPhone(make({ piece: slide })), [x, 1, 5], [x, 1, 0]);
    expect(line.look.color).toBe(quarter(finishSpecForConfig(slide.config).front));
    expect(line.at.z).toBeCloseTo(far.z + far.d / 2 + 0.0004, 4);

    const bed = pieceOf('BED', { finish: 'NUC', bed: { mattressSize: 'Q_160', storage: 'DRAWERS', upholstered: false } }), phone = onPhone(make({ piece: bed }));
    for (const side of [-1, 1]) {
      const [a, b] = buildPanels(bed.config, 'BED').filter((p) => p.role === 'DRAWER_FRONT' && Math.sign(p.x) === side).sort((p, q) => p.z - q.z), z = (a.z + a.d / 2 + b.z - b.d / 2) / 2, { look, at } = touch(phone, [side * 5, a.y, z], [0, a.y, z]);
      expect(look.color).toBe(quarter(finishSpecForConfig(bed.config).front));
      expect(at.x).toBeCloseTo(side * (Math.abs(a.x) + a.w / 2 - 0.002), 3);
    }
  });

  it('doua placi nu stau in acelasi plan: spatele biroului nu clipeste cand omul ii da ocol', () => {
    const desk = pieceOf('DESK'), panels = buildPanels(desk.config, 'DESK'), [modesty, unit] = panels.filter((p) => p.role === 'BACK'), wall = panels.find((p) => p.role === 'DIVIDER')!, phone = onPhone(make({ piece: desk }));
    expect([modesty.w > unit.w, modesty.z]).toEqual([true, unit.z]);
    const y = Math.max(modesty.y - modesty.h / 2, unit.y - unit.h / 2) + 0.05;
    /* din spate, peste casetiera si peste muchia peretelui ei: intai ea, apoi panoul care trece pe acolo */
    for (const [x, own] of [[unit.x, unit], [wall.x, wall]] as const) {
      const [first, second] = new Raycaster(new Vector3(x, y, -5), new Vector3(0, 0, 1)).intersectObject(phone, true);
      expect(first.point.z).toBeCloseTo(own.z - own.d / 2, 4);
      expect(second.point.z).toBeCloseTo(modesty.z - modesty.d / 2, 4);
      expect(second.distance - first.distance).toBeGreaterThan(1e-4);
      expect(second.distance - first.distance).toBeLessThan(5e-4);
    }
  });

  it('ce e in spatele usilor inchise nu pleaca pe telefon: politele, barele, umerasele, cutiile sertarelor', () => {
    const weight = (...zones: Zones) => make({ piece: pieceOf('WARDROBE', { finish: 'STEJAR', widthM: 1, columns: [col(...zones)] }) }).triangles;
    expect(weight({ ...DOOR, count: 6 })).toBe(weight({ ...DOOR, count: 1 }));
    expect(weight(HANGING)).toBe(weight({ ...DOOR, count: 1 }));
    const slide = (count: number) => make({ piece: pieceOf('WARDROBE', { finish: 'STEJAR', widthM: 2, doorMode: 'SLIDING', columns: [col({ ...OPEN, count }), col({ ...OPEN, count })] }) }).triangles;
    expect(slide(6)).toBe(slide(1));
    expect(weight({ ...OPEN, count: 6 })).toBeGreaterThan(weight({ ...OPEN, count: 1 }));
    expect(weight(RAIL)).toBeGreaterThan(weight(HANGING));
    /* cutia unui sertar are cinci placi: din trei sertare raman trei fronturi si rosturile lor */
    expect(weight(DRAWERS)).toBeLessThan(weight({ type: 'DRAWERS', count: 1 }) + 2 * 60);
    /* patul: raman fronturile sertarelor, fara cutiile si sinele de sub saltea (singurul metal din el) */
    const bedOf = (storage: 'NONE' | 'DRAWERS') => make({ piece: pieceOf('BED', { bed: { mattressSize: 'Q_160', storage, upholstered: false } }) });
    expect(bedOf('DRAWERS').meshes.some((x) => x.look.metal > 0)).toBe(false);
    expect(bedOf('DRAWERS').triangles).toBeLessThan(bedOf('NONE').triangles + 300);
    /* corpul lavoarului e deschis in spate: sertarele i se vad */
    const vanity = (storage: 'DRAWERS' | 'DOORS') => make({ piece: pieceOf('BATHROOM_VANITY', { vanity: { mounting: 'FLOOR', basins: 'SINGLE', storage, handles: 'PUSH', countertop: 'LIGHT' } }) }).triangles;
    expect(vanity('DRAWERS')).toBeGreaterThan(vanity('DOORS') + 400);
  });

  it('o piesa singura: cu fata spre om, oricum ar fi intoarsa in camera; una suspendata nu se arata singura', async () => {
    const id = (i: number) => bedroom.placements[i].id, alone = make({ studio: bedroom, only: id(3) });
    expect(JSON.stringify(alone) === JSON.stringify(make({ piece: wardrobe }))).toBe(true);
    expect(off(boxOf(onPhone(alone)), boxOf(drawn(sceneOf([wardrobe]))))).toBeLessThan(0.001);
    expect(alone.size[0]).toBeCloseTo(1.6, 3);
    expect(buildPanels(wardrobe.config, 'WARDROBE').filter((p) => p.role === 'DOOR_FRONT').every((p) => p.z > 0)).toBe(true);
    /* [ce se cere, se arata?] */
    const asked: [StudioWhat, boolean][] = [
      [{ studio: bedroom }, true], [{ studio: bedroom, only: null }, true], [{ studio: bedroom, only: id(1) }, true], [{ piece: wardrobe }, true],
      [{ studio: bedroom, only: id(5) }, false], [{ piece: upper }, false], [{ studio: bedroom, only: 'alta' }, false], [{ studio: { ...bedroom, placements: [] } }, false], [{ studio: { ...bedroom, pieces: {} } }, false],
    ];
    for (const [what, shown] of asked) {
      expect(standsOnFloor(what)).toBe(shown);
      expect((await makeArModel(what, { paint })) !== null).toBe(shown);
    }
    /* piesa stearsa din camera, dar cu locul ramas: restul camerei se arata */
    const { 'piesa-0': gone, ...rest } = bedroom.pieces, less = make({ studio: { placements: bedroom.placements, pieces: rest } });
    expect(gone.kind).toBe('BED');
    expect(off(boxOf(onPhone(less)), boxOf(drawn({ placements: bedroom.placements.slice(1), pieces: rest })))).toBeLessThan(0.001);
  });

  it('o camera numai cu piese suspendate: raman la inaltimea lor, iar podeaua are un semn cat un bob', () => {
    const m = make({ studio: sceneOf([upper, 0.4, 0.3, 90], [upper, 0.4, 1.3, 90]) }), low = pieceElevation(upper.config), ys = m.meshes.flatMap((x) => x.points.filter((_, i) => i % 3 === 1));
    expect(low).toBeGreaterThan(1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.min(...ys.filter((y) => y > 0))).toBeCloseTo(low, 3);
    expect(m.size[1]).toBeCloseTo(low + upper.config.heightM, 3);
    expect([ys.filter((y) => y === 0).length, m.size[0] < 0.6, m.shift[1]]).toEqual([4, true, 0]);
  });
});

describe('mobila din Studio pentru telefon — cat duce un telefon', () => {
  const room = sceneOf([pieceOf('BED'), 0, 0], [pieceOf('WARDROBE', { finish: 'NUC', widthM: 2.4, columns: [col(DOOR), col(OPEN), col(HANGING)] }), 3, 0, 90], [pieceOf('NIGHTSTAND', { finish: 'STEJAR' }), -1.5, 0], [pieceOf('SOFA'), 0, 3, 180], [pieceOf('BOOKCASE', { finish: 'STEJAR' }), -3, 1, 270]);

  it('fiecare treapta e mai usoara decat cea dinainte, cu aceeasi marime a mobilei', () => {
    const steps = [...STUDIO_DETAILS.keys()].map((i) => make({ studio: room }, i)), box = boxOf(drawn(room));
    for (let i = 1; i < steps.length; i++) expect(steps[i].triangles).toBeLessThan(steps[i - 1].triangles);
    expect(steps[0].triangles).toBeGreaterThan(steps.at(-1)!.triangles * 1.5);
    for (const m of steps) expect(off(boxOf(onPhone(m)), box)).toBeLessThan(0.003);
  });

  it('treizeci de piese diferite incap cu desenul cel mai amanuntit', () => {
    const thirty = sceneOf(...Array.from({ length: 30 }, (_, i): Put => { const kind = PIECE3D_KINDS[i % PIECE3D_KINDS.length]; return [pieceOf(kind, { frontStyle: 'HANDLE', widthM: defaultPieceConfig(kind).widthM + Math.floor(i / 17) * 0.05 }), (i % 6) * 2, Math.floor(i / 6) * 2]; }));
    expect(make({ studio: thirty }).triangles).toBeLessThan(AR_LIMITS.triangles);
  });

  it('se ia prima treapta care incape; peste ultima, nimic (butonul dispare)', async () => {
    const steps = [...STUDIO_DETAILS.keys()].map((i) => make({ studio: room }, i).triangles), of = async (triangles: number) => { allow({ triangles }); return (await makeArModel({ studio: room }, { paint }))?.model.triangles; };
    expect(await of(steps[0])).toBe(steps[0]);
    expect(await of(steps[0] - 1)).toBe(steps[1]);
    expect(await of(steps[2] - 1)).toBe(steps[3]);
    expect(await of(steps[3] - 1)).toBe(undefined);
    expect(await makeArFile({ studio: room }, { paint })).toBeNull();
    expect(atOnce(arStudioOf({ studio: room }))).toBe('HEAVY');
    /* fisierul are si limita lui de octeti */
    allow(limits);
    const [full, light] = [await makeArFile({ studio: room }, { paint }), await (allow({ triangles: steps[1] }), makeArFile({ studio: room }, { paint }))];
    allow({ ...limits, bytes: full!.length - 1 });
    expect((await makeArFile({ studio: room }, { paint }))!.length).toBe(light!.length);
  });

  it('pozele lemnului sunt putine: le iau culorile cu cea mai mare suprafata, restul isi pastreaza culoarea', async () => {
    const wood = (m: ArModel) => m.meshes.filter((x) => x.uvs).map((x) => x.look.color).sort(), all = wood(make({ studio: room })), colors = (m: ArModel) => new Set(m.meshes.map((x) => x.look.color));
    expect(all.length).toBeGreaterThan(2);
    const asked: string[] = [], made = (await makeArModel({ studio: room }, { paint: async (c) => { asked.push(c); return new Uint8Array(9); } }))!;
    expect([[...made.pictures.keys()].sort(), asked.sort()]).toEqual([all, all]);
    allow({ pictures: 1 });
    const one = make({ studio: room });
    expect(wood(one)).toEqual([finishSpecForConfig(room.pieces['piesa-1'].config).body]);
    expect(colors(one)).toEqual(colors(made.model));
    expect(one.meshes.every((x) => x.look.grain === !!x.uvs)).toBe(true);
  });

  it('fisierul: arhiva buna, metri, marimea camerei; nu spune nume sau id-uri si are mereu aceiasi octeti', async () => {
    const file = (await makeArFile({ studio: room }, { paint }))!, facts = inspectUsdz(file), m = make({ studio: room });
    expect([facts.crcOk, facts.metersPerUnit, facts.upAxis, facts.entries[0].path.endsWith('.usda'), facts.entries.every((e) => e.start % 64 === 0)]).toEqual([true, 1, 'Y', true, true]);
    expect([facts.triangles, facts.meshes.length, facts.pictures.length]).toEqual([m.triangles, m.meshes.length, m.meshes.filter((x) => x.uvs).length]);
    facts.size.forEach((v, k) => expect(Math.abs(v - m.size[k])).toBeLessThan(1e-3));
    expect(facts.min[1]).toBeCloseTo(0, 4);
    for (const { id, name, kind } of Object.values(room.pieces)) for (const word of [id, name, kind]) expect(facts.text.includes(word)).toBe(false);
    expect(room.placements.some((p) => facts.text.includes(p.id))).toBe(false);
    expect(Buffer.compare(file, (await makeArFile({ studio: { ...room } }, { paint }))!)).toBe(0);
  });

  it('munca se poate opri si se face in pasi mici', async () => {
    const stop = new AbortController(), asked: string[] = [];
    stop.abort();
    await expect(makeArModel({ studio: room }, { signal: stop.signal, paint: async (c) => { asked.push(c); return paint(); } })).rejects.toThrow();
    expect(asked).toEqual([]);
    let steps = 0;
    for (const work = arStudioOf({ studio: room }); !work.next().done;) steps++;
    expect(steps).toBeGreaterThan(Object.values(room.pieces).reduce((n, p) => n + buildPanels(p.config, p.kind).length, 0) / 2);
  });
});
