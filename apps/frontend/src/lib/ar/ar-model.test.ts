import { CABINET_TYPES } from '@marketplace/pricing';
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { boardBox, joinBoxes, type RoomLook, type RoomModel, type Vec3 } from '@/components/production3d/room-boards';
import { fromOffer, settleRoom } from '@/components/production3d/room-offer';
import { fromProduction } from '@/components/production3d/room-production';
import { RoomScene } from '@/components/production3d/room-scene';
import { SAMPLE_VISUALS, sampleModel, sampleScene, sampleUnits } from '@/components/production3d/sample-model';
import { AR_DETAILS, AR_LIMITS, arModel, cabinetRoom, type ArMesh, type ArModel } from './ar-model';
import { standsOnFloor } from './ar-what';

/* Mobila pentru Quick Look: aceeasi ca in imaginea 3D din pagina, in metri, pe podea. Proiectul de proba al vizualizatorului. */
const model = sampleModel(), { rooms, view } = sampleScene(), [kitchen, bedroom] = rooms.map((r) => fromProduction(model, r, SAMPLE_VISUALS));
const M = 0.001;

/* cutia adevarata, din scena desenata pe ecran (three), nu din cifrele pe care le verificam */
function drawn(room: RoomModel): Box3 {
  const scene = new RoomScene(room), box = new Box3().setFromObject(scene.root, true);
  scene.dispose();
  return box;
}
const inRoom = (m: ArModel): Box3 => {
  const box = new Box3(), p = new Vector3(), shift = new Vector3(...m.shift);
  for (const { points } of m.meshes) for (let i = 0; i < points.length; i += 3) box.expandByPoint(p.fromArray(points, i).add(shift));
  return box;
};
const off = (a: Box3, b: Box3): number => Math.max(...a.min.clone().sub(b.min).toArray().map(Math.abs), ...a.max.clone().sub(b.max).toArray().map(Math.abs));
/* triunghiurile intoarse pe dos: RealityKit nu deseneaza spatele fetelor, deci unul singur ar fi o gaura */
function wrong({ points, normals, faces }: ArMesh): number {
  const [a, b, c, n, m] = Array.from({ length: 5 }, () => new Vector3());
  let bad = 0;
  for (let i = 0; i < faces.length; i += 3) {
    a.fromArray(points, faces[i] * 3); b.fromArray(points, faces[i + 1] * 3); c.fromArray(points, faces[i + 2] * 3);
    n.set(0, 0, 0);
    for (let k = 0; k < 3; k++) n.add(m.fromArray(normals, faces[i + k] * 3));
    const out = b.sub(a).cross(c.sub(a));
    if (out.length() < 1e-12 || out.dot(n) <= 0) bad++;
  }
  return bad;
}
/* un corp de jos obisnuit, cu doua usi si cu vecini de amandoua partile */
const sink = kitchen.cabinets.findIndex((c, i) => model.cabinets.find((x) => x.id === c.id)!.shape === 'standard' && c.box.min[1] < 200 && kitchen.boards.some((b) => b.cabinet === i && b.gap.some(Boolean)) && kitchen.boards.some((b) => b.cabinet === i && b.seam.some(Boolean)));

describe('mobila pentru telefon — din productie', () => {
  it('toata camera: aceeasi cutie ca in imaginea 3D (sub 1 mm), in metri, pe podea, cu mijlocul in origine', () => {
    for (const room of [kitchen, bedroom]) {
      const m = arModel(room)!, made = inRoom(m);
      expect(off(made, drawn(room))).toBeLessThan(0.001);
      expect(m.size.map((x, i) => Math.abs(x - made.getSize(new Vector3()).toArray()[i]) < 1e-9)).toEqual([true, true, true]);
      const own = made.translate(new Vector3(...m.shift).negate());
      expect(own.min.y).toBeCloseTo(0, 9);
      expect(own.min.x + own.max.x).toBeCloseTo(0, 9);
      expect(own.min.z + own.max.z).toBeCloseTo(0, 9);
    }
    /* metri, nu milimetri: o bucatarie are cativa metri si inaltimea unui om cu mana ridicata */
    const [w, h, d] = arModel(kitchen)!.size;
    expect(w > 2 && w < 8 && d > 1.5 && d < 8 && h > 2 && h < 2.7).toBe(true);
  });

  it('o singura plasa pe aspect, fiecare placa o data; nimic intors pe dos, nici la coltul oglindit', () => {
    expect(kitchen.cabinets.some((c) => c.placement?.mirror)).toBe(true);
    const m = arModel(kitchen)!, looks = new Set([...kitchen.boards, ...kitchen.context].map((b) => b.look));
    expect(m.meshes.length).toBe(looks.size + 3); // alama, piciorul negru si umbra rosturilor
    expect(new Set(m.meshes.map((x) => JSON.stringify(x.look))).size).toBe(m.meshes.length);
    const plain = [...kitchen.boards, ...kitchen.context].filter((b) => kitchen.looks[b.look].plain).length, round = kitchen.boards.length + kitchen.context.length - plain;
    const decors = m.meshes.slice(0, looks.size).reduce((n, x) => n + x.faces.length / 3, 0);
    expect(decors).toBe(round * 44 + plain * 12);
    for (const x of m.meshes) { expect(wrong(x)).toBe(0); expect(Math.max(...x.faces)).toBe(x.points.length / 3 - 1); expect(x.normals.length).toBe(x.points.length); }
    expect(m.triangles).toBeLessThan(AR_LIMITS.triangles / 2);
  });

  it('fibra: doar pe decorurile cu fibra, la marimea adevarata si in lungul fiecarei placi', () => {
    const m = arModel(kitchen)!;
    for (const x of m.meshes) { expect(!!x.uvs).toBe(x.look.grain); if (x.uvs) expect(x.uvs.length / 2).toBe(x.points.length / 3); }
    expect(m.meshes.filter((x) => x.look.grain).length).toBeGreaterThan(0);
    /* un singur front: 1 m in lungul lui = 1 / 2,56 din imagine, de-a curmezisul 1 / 0,64 */
    const i = kitchen.boards.findIndex((b) => b.front && kitchen.looks[b.look].grain), b = kitchen.boards[i], only: RoomModel = { ...kitchen, boards: [{ ...b, gap: [0, 0, 0, 0], seam: [0, 0, 0, 0] }], context: [], fittings: [] };
    const { points, normals, uvs, look } = arModel(only)!.meshes[0], n = b.n[1] === 'X' ? 0 : b.n[1] === 'Y' ? 1 : 2, u = b.u[1] === 'X' ? 0 : b.u[1] === 'Y' ? 1 : 2, v = 3 - n - u;
    expect(look.grain).toBe(true);
    const face = Array.from({ length: points.length / 3 }, (_, k) => k).filter((k) => normals[k * 3 + n] > 0.5);
    const [p, q] = [face[0], face[3]];
    expect(Math.abs((uvs![q * 2 + 1] - uvs![p * 2 + 1]) * 2.56)).toBeCloseTo(Math.abs(points[q * 3 + u] - points[p * 3 + u]), 6);
    expect(Math.abs((uvs![q * 2] - uvs![p * 2]) * 0.64)).toBeCloseTo(Math.abs(points[q * 3 + v] - points[p * 3 + v]), 6);
  });

  it('un corp de jos din vederea Corp: cu picioarele lui, deci nu pluteste, si cu marimea din fisa', () => {
    const c = model.cabinets.find((x) => x.id === kitchen.cabinets[sink].id)!, room = cabinetRoom(model, c.id, SAMPLE_VISUALS), m = arModel(room)!;
    expect(off(inRoom(m), drawn(room))).toBeLessThan(0.001);
    expect(m.shift[1]).toBeCloseTo(0, 6);
    expect(m.size[0]).toBeCloseTo(c.W * M, 3);
    expect(m.size[1]).toBeCloseTo((c.H + c.plinth) * M, 3);
    expect(m.size[2]).toBeGreaterThan(c.D * M);
    expect(m.meshes.some((x) => x.look.metal > 0.5)).toBe(true);
  });

  it('un corp ales in camera vine cu blatul lui, fara vecini: raman doar rosturile dintre fronturile lui', () => {
    /* catalogul de proba nu are blaturi: unul peste chiuveta, unul peste vecinul ei */
    const top = (i: number) => { const { min, max } = kitchen.cabinets[i].box; return { ...kitchen.boards[0], cabinet: i, front: null, lift: 260, size: [max[0] - min[0], 600, 28] as Vec3, at: [(min[0] + max[0]) / 2, max[1] + 14, (min[2] + max[2]) / 2] as Vec3, u: '+X', v: '-Z', n: '+Y' } as const; };
    const room: RoomModel = { ...kitchen, context: [top(sink), top(sink + 1)] };
    const own = { ...room, boards: room.boards.filter((b) => b.cabinet === sink), context: [top(sink)], fittings: room.fittings.filter((f) => f.cabinet === sink).map((f) => ({ ...f, board: null })) };
    const m = arModel(room, { cabinet: sink })!, dark = (x: ArModel) => x.meshes.find((k) => k.look.roughness === 1)!.faces.length / 6;
    expect(off(inRoom(m), drawn(own))).toBeLessThan(0.001);
    expect(m.size[1]).toBeCloseTo((kitchen.cabinets[sink].box.max[1] + 28) * M, 6);
    expect(dark(m)).toBe(own.boards.flatMap((b) => b.gap).filter(Boolean).length);
    expect(dark(arModel(kitchen)!)).toBe(kitchen.boards.flatMap((b) => b.gap.map((g, e) => Math.max(g, b.seam[e]))).filter(Boolean).length);
  });

  it('sticla se vede prin ea, metalul luceste, iar niciuna nu primeste fibra', () => {
    const one = kitchen.boards.find((b) => b.front)!, of = (look: Partial<RoomLook>) => arModel({ ...kitchen, looks: { x: { color: '#8a8f92', roughness: 0.5, grain: true, glass: false, metal: false, ...look } }, boards: [{ ...one, look: 'x' }], context: [], fittings: [] })!.meshes[0];
    expect([of({}).look.opacity, of({}).look.grain, !!of({}).uvs]).toEqual([1, true, true]);
    const glass = of({ glass: true }), metal = of({ metal: true, grain: false });
    expect(glass.look.opacity).toBeLessThan(0.5);
    expect(glass.look.roughness).toBeLessThan(0.1);
    expect([glass.look.grain, glass.uvs]).toEqual([false, null]);
    expect(metal.look.metal).toBeGreaterThan(0.5);
  });

  it('linia dintre usi: in spatele fetei, niciodata in afara ei; la usile lipite urca in santul dintre muchii', () => {
    const one = kitchen.boards.find((b) => b.front && b.gap.some(Boolean))!, side = one.gap.findIndex(Boolean);
    const depth = (gap: number) => {
      const m = arModel({ ...kitchen, boards: [{ ...one, gap: one.gap.map((_, e) => (e === side ? gap : 0)) as typeof one.gap, seam: [0, 0, 0, 0] }], context: [], fittings: [] })!, axis = one.front![1] === 'X' ? 0 : one.front![1] === 'Y' ? 1 : 2, way = one.front![0] === '-' ? -1 : 1;
      const far = (x: ArMesh) => Math.max(...x.points.filter((_, i) => i % 3 === axis).map((p) => p * way));
      return far(m.meshes[0]) - far(m.meshes[1]);
    };
    expect(depth(3)).toBeCloseTo(0.0015, 6);
    /* sub raza muchiei (1,2 mm), altfel usa ar acoperi linia */
    expect(depth(0.2)).toBeGreaterThan(0.0002);
    expect(depth(0.2)).toBeLessThan(0.0008);
  });

  it('singur se arata doar ce sta pe podea si are corp', () => {
    const answers = kitchen.cabinets.map((c, i) => {
      const made = model.cabinets.find((x) => x.id === c.id)!, corp = standsOnFloor({ model, cabinetId: c.id });
      expect(corp).toBe(!made.suspended && made.shape !== 'front');
      expect(standsOnFloor({ room: kitchen, cabinet: i })).toBe(corp);
      return corp;
    });
    expect(new Set(answers)).toEqual(new Set([true, false]));
    expect(standsOnFloor({ room: kitchen })).toBe(true);
    expect(standsOnFloor({ room: { ...kitchen, boards: [] } })).toBe(false);
    expect(standsOnFloor({ model, cabinetId: 'altul' })).toBe(false);
  });

  it('masa, taburetul si oglinda: in camera sunt intregi, deci se arata; din productie singure ar fi un blat pe podea', () => {
    const { model: own, rooms: [room] } = sampleUnits([{ id: 'masa', tip: 'mob_masa', latime: 1400, inaltime: 750, adancime: 800 }, { id: 'taburet', tip: 'mob_taburet' }, { id: 'oglinda', tip: 'mob_oglinda' }]), whole = fromProduction(own, room, SAMPLE_VISUALS);
    whole.cabinets.forEach((c, cabinet) => {
      expect([standsOnFloor({ model: own, cabinetId: c.id }), standsOnFloor({ room: whole, cabinet })], c.id).toEqual([false, true]);
      expect(arModel(whole, { cabinet })!.shift[1], c.id).toBeCloseTo(0, 3);
    });
    expect(arModel(whole, { cabinet: 0 })!.size.map((x) => Math.round(x * 1000))).toEqual([1400, 750, 800]);
  });

  it('orice tip de corp care se arata singur chiar ajunge la podea, cu inaltimea lui din oferta', () => {
    const types = Object.entries(CABINET_TYPES as Record<string, { forma: string }>).filter(([, t]) => t.forma !== 'produs').map(([tip]) => ({ id: tip, tip })), { model: all } = sampleUnits(types);
    const shown = all.cabinets.filter((c) => standsOnFloor({ model: all, cabinetId: c.id }));
    expect(shown.length).toBeGreaterThan(25);
    for (const c of shown) expect(Math.abs(arModel(cabinetRoom(all, c.id))!.shift[1]), c.id).toBeLessThan(0.003);
  });

  it('o camera in care totul atarna ramane la inaltimea ei, ca in Studio, cu un semn de 2 mm pe podea; cu un singur corp pe podea, ca pana acum', () => {
    const hung = new Set(kitchen.cabinets.flatMap((c, i) => (model.cabinets.find((x) => x.id === c.id)!.suspended ? [i] : []))), mine = <T extends { cabinet: number }>(list: readonly T[]) => list.filter((x) => hung.has(x.cabinet));
    const room: RoomModel = { ...kitchen, boards: mine(kitchen.boards), context: mine(kitchen.context), fittings: mine(kitchen.fittings) }, low = Math.min(...room.boards.map((b) => boardBox(b).min[1]));
    expect([hung.size > 1, low > 1000]).toEqual([true, true]);
    const heights = (m: ArModel) => m.meshes.flatMap((x) => x.points.filter((_, i) => i % 3 === 1));
    for (const detail of AR_DETAILS) {
      const m = arModel(room, { detail })!, ys = heights(m);
      expect([ys.filter((y) => y === 0).length, m.shift[1]]).toEqual([4, 0]);
      expect(Math.min(...ys.filter((y) => y > 0))).toBeCloseTo(low * M, 2);
      expect(m.size[1]).toBeCloseTo(Math.max(...ys), 6);
      expect(m.meshes.reduce((n, x) => n + wrong(x), 0)).toBe(0);
      /* bucataria intreaga sta pe podea cu ale ei, si la nivelul fara manere si picioare: niciun semn */
      expect(heights(arModel(kitchen, { detail })!).filter((y) => Math.abs(y) < 1e-9).length).toBeGreaterThan(4);
    }
  });
});

describe('mobila pentru telefon — din oferta clientului', () => {
  /* clientul primeste doar placi si culori: acelasi constructor le ia, fara manere, picioare sau nume. Butonul lui nu exista inca */
  const look = (m: { color: string; grain: boolean }): RoomLook => ({ color: m.color, roughness: 0.5, grain: m.grain, glass: false, metal: false });
  it('acelasi constructor, din placile ofertei', () => {
    const room = fromOffer(settleRoom(view.rooms[0], view.materials), view.materials, look), m = arModel(room)!;
    const boxes = joinBoxes([...room.boards, ...room.context].map(boardBox)), size = boxes.max.map((x, i) => (x - boxes.min[i]) * M) as Vec3;
    m.size.forEach((x, i) => expect(Math.abs(x - size[i])).toBeLessThan(0.001));
    expect(off(inRoom(m), drawn(room))).toBeLessThan(0.001);
    expect(m.meshes.every((x) => x.look.metal === 0 && wrong(x) === 0)).toBe(true);
    expect(m.meshes.length).toBe(new Set([...room.boards, ...room.context].map((b) => b.look)).size + 1);
  });
});

describe('mobila pentru telefon — cat duce un telefon', () => {
  const many = (times: number): RoomModel => ({
    ...kitchen,
    cabinets: Array.from({ length: times }, () => kitchen.cabinets).flat(),
    boards: Array.from({ length: times }, (_, k) => kitchen.boards.map((b) => ({ ...b, cabinet: b.cabinet + k * kitchen.cabinets.length, at: [b.at[0], b.at[1], b.at[2] + k * 900] as Vec3 }))).flat(),
    context: [], fittings: Array.from({ length: times }, (_, k) => kitchen.fittings.map((f) => ({ ...f, cabinet: f.cabinet + k * kitchen.cabinets.length, at: [f.at[0], f.at[1], f.at[2] + k * 900] as Vec3 }))).flat(),
  });
  it('fiecare treapta e mai usoara decat cea dinainte, cu aceeasi marime a corpurilor', () => {
    const steps = AR_DETAILS.map((detail) => arModel(kitchen, { detail })!);
    for (let i = 1; i < steps.length; i++) expect(steps[i].triangles).toBeLessThan(steps[i - 1].triangles);
    /* fara manere ramane cutia placilor */
    steps.slice(0, 3).forEach((m) => m.size.forEach((x, i) => expect(Math.abs(x - steps[0].size[i])).toBeLessThan(0.012)));
    const twenty = many(20), fit = AR_DETAILS.map((detail) => arModel(twenty, { detail })!.triangles);
    expect(fit[0]).toBeGreaterThan(AR_LIMITS.triangles);
    expect(fit.some((n) => n <= AR_LIMITS.triangles)).toBe(true);
  });

  it('cel mult patru imagini de lemn: raman cele cu suprafata mare, restul au culoarea lor plina', () => {
    const looks = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`w${i}`, { color: `#a0705${i}`, roughness: 0.5, grain: true, glass: false, metal: false }]));
    const boards = Array.from({ length: 6 }, (_, i) => ({ ...kitchen.boards[0], look: `w${i}`, size: [1000, 100 + i * 100, 18] as Vec3 })), m = arModel({ ...kitchen, looks, boards, context: [], fittings: [] })!;
    expect(m.meshes.map((x) => [x.look.color, x.look.grain])).toEqual(Array.from({ length: 6 }, (_, i) => [`#a0705${i}`, i > 1]));
  });

  it('un numar gresit nu ajunge in fisier: mai bine fara buton', () => {
    expect(arModel({ ...kitchen, boards: [{ ...kitchen.boards[0], at: [NaN, 0, 0] }], context: [], fittings: [] })).toBeNull();
    expect(arModel({ ...kitchen, boards: [] })).toBeNull();
  });
});
