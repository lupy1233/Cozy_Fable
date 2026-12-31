import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial } from 'three';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { describe, expect, it, vi } from 'vitest';
import { fromProduction } from '@/components/production3d/room-production';
import { SAMPLE_VISUALS, sampleModel, sampleScene } from '@/components/production3d/sample-model';
import { makeArFile } from './ar-file';
import { AR_LIMITS, arModel } from './ar-model';
import { atOnce } from './slices';
import { entriesOf, linearColor, usdzOf, zipAligned } from './usdz';
import { inspectUsdz } from './usdz-inspect';

/* jsdom: TextEncoder intoarce un Uint8Array strain de cel global, iar arhivatorul lui three l-ar lua drept dosar */
vi.hoisted(() => {
  const { encode } = TextEncoder.prototype;
  TextEncoder.prototype.encode = function (text?: string) { return new Uint8Array(encode.call(this, text)); };
});

/* Fisierul pentru Quick Look, citit inapoi din octeti si comparat cu ce scrie USDZExporter din three pentru aceeasi mobila. */
const model = sampleModel(), { rooms } = sampleScene(), kitchen = fromProduction(model, rooms[0], SAMPLE_VISUALS), furniture = arModel(kitchen)!;
/* pozele adevarate le vopseste browserul; arhiva nu se uita in ele */
const picture = (color: string) => new Uint8Array(1234 + color.charCodeAt(3)).fill(7);
const pictures = new Map(furniture.meshes.filter((m) => m.uvs).map((m) => [m.look.color, picture(m.look.color)]));
const file = atOnce(usdzOf(furniture, pictures)), facts = inspectUsdz(file);

describe('fisierul .usdz', () => {
  it('arhiva: fara compresie, descrierea prima, fiecare fisier la un multiplu de 64 de octeti, sume de control bune', () => {
    expect(facts.entries.map((e) => e.path)).toEqual(['model.usda', ...[...pictures].map((_, i) => `textures/wood_${i + 1}.jpg`)]);
    for (const e of facts.entries) expect(e.start % 64).toBe(0);
    expect(facts.crcOk).toBe(true);
    /* si un cititor strain o desface la fel */
    const other = unzipSync(file);
    expect(Object.keys(other)).toEqual(facts.entries.map((e) => e.path));
    expect(new TextDecoder().decode(other['model.usda'])).toBe(facts.text);
    expect([...pictures.values()].map((p) => p.length)).toEqual(facts.entries.slice(1).map((e) => e.bytes));
  });

  it('alinierea tine la orice nume si orice marime; un fisier stricat e refuzat', () => {
    for (let n = 1; n <= 70; n++) {
      const packed = atOnce(zipAligned([{ path: `${'a'.repeat(n)}.usda`, data: new Uint8Array(n * 3) }, { path: 'b.jpg', data: new Uint8Array(5) }]));
      expect(entriesOf(packed).map((e) => e.start % 64)).toEqual([0, 0]);
      expect(Object.keys(unzipSync(packed)).length).toBe(2);
    }
    expect(() => entriesOf(atOnce(zipAligned([{ path: 'b.jpg', data: new Uint8Array(5) }])))).toThrow(/primul fisier/);
    expect(() => entriesOf(new Uint8Array(40))).toThrow(/cuprins/);
    const moved = new Uint8Array(file.length + 1);
    moved.set(file, 1);
    expect(() => entriesOf(moved)).toThrow();
  });

  it('metri, Y in sus, asezat pe podea; marimea e a mobilei din pagina, sub 1 mm', () => {
    expect([facts.metersPerUnit, facts.upAxis, facts.defaultPrim]).toEqual([1, 'Y', 'Furniture']);
    expect(facts.text).toMatch(/apiSchemas = \["Preliminary_AnchoringAPI"\][\s\S]*anchoring:type = "plane"[\s\S]*alignment = "horizontal"/);
    expect(facts.text).toContain('int preferredIblVersion = 2');
    facts.size.forEach((x, i) => expect(Math.abs(x - furniture.size[i])).toBeLessThan(0.001));
    expect(facts.min[1]).toBe(0);
    expect(facts.text).not.toMatch(/NaN|Infinity|undefined|e-\d/);
    /* fara ea, iPhone-urile noi rotunjesc cutiile ca pe niste perne */
    expect(facts.text.match(/subdivisionScheme = "none"/g)?.length).toBe(facts.meshes.length);
  });

  it('o plasa si un material pe aspect; lemnul are poza si coordonate, restul culoarea din catalog', () => {
    expect(facts.meshes.length).toBe(furniture.meshes.length);
    expect(new Set(facts.meshes.map((m) => m.look)).size).toBe(facts.meshes.length);
    expect(facts.triangles).toBe(furniture.triangles);
    facts.meshes.forEach((m, i) => {
      const { look, points } = furniture.meshes[i], own = facts.looks[m.look.split('/').at(-1)!];
      expect(m.points.length).toBe(points.length / 3);
      expect(!!m.uvs).toBe(look.grain);
      expect(own.picture).toBe(look.grain ? `textures/wood_${[...pictures.keys()].indexOf(look.color) + 1}.jpg` : null);
      if (own.color) own.color.forEach((c, k) => expect(c).toBeCloseTo(linearColor(look.color)[k], 4));
      expect([own.roughness, own.metallic, own.opacity]).toEqual([look.roughness, look.metal, look.opacity]);
    });
    expect(linearColor('#ffffff')).toEqual([1, 1, 1]);
    expect(linearColor('#804020').every((x, i) => Math.abs(x - new Color('#804020').toArray()[i]) < 1e-6)).toBe(true);
  });

  it('aceeasi mobila da mereu aceiasi octeti', () => {
    expect(atOnce(usdzOf(arModel(kitchen)!, pictures))).toEqual(file);
  });

  it('fisierul se poate trimite mai departe: nu spune nimic despre firma, proiect, corpuri sau catalog', () => {
    const secrets = [...model.cabinets.flatMap((c) => [c.id, c.name, c.roomName, `"${c.no}"`]), ...model.parts.flatMap((p) => [p.id, p.name, p.materialName, p.materialCode]), ...model.materials.flatMap((m) => [m.id, m.name, m.supplier]), ...rooms.flatMap((r) => [r.id, r.name])].filter((s) => s.length > 2);
    expect(secrets.length).toBeGreaterThan(50);
    const text = facts.text.replace(/\[[^\]]{200,}\]/g, '[]');
    expect(secrets.filter((s) => text.includes(s))).toEqual([]);
    expect(text.length).toBeLessThan(12_000);
  });

  it('la fel ca USDZExporter din three: aceleasi plase, aceeasi cutie, aceleasi materiale', async () => {
    const group = new Group();
    for (const { points, normals, faces, look } of furniture.meshes) {
      const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(points), 3)).setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3)).setIndex(faces);
      group.add(new Mesh(g, new MeshStandardMaterial({ color: look.color, roughness: look.roughness, metalness: look.metal, opacity: look.opacity, transparent: look.opacity < 1 })));
    }
    group.updateMatrixWorld(true);
    const theirs = inspectUsdz(await new USDZExporter().parseAsync(group)), ours = inspectUsdz(atOnce(usdzOf(furniture, new Map())));
    expect(theirs.meshes.length).toBe(ours.meshes.length);
    expect([theirs.metersPerUnit, theirs.upAxis, theirs.triangles]).toEqual([ours.metersPerUnit, ours.upAxis, ours.triangles]);
    ours.meshes.forEach((m, i) => {
      const t = theirs.meshes[i], [a, b] = [ours.looks[m.look.split('/').at(-1)!], theirs.looks[t.look.split('/').at(-1)!]];
      expect(t.faces).toEqual(m.faces);
      m.points.forEach((p, k) => p.forEach((x, j) => { if (Math.abs(x - t.points[k][j]) > 6e-5) throw new Error(`punct ${i}/${k}`); }));
      a.color!.forEach((x, k) => expect(x).toBeCloseTo(b.color![k], 4));
      expect([a.roughness, a.metallic, a.opacity]).toEqual([b.roughness, b.metallic, b.opacity]);
    });
    /* si mult mai scurt decat al lor */
    expect(ours.entries[0].bytes).toBeLessThan(theirs.entries.reduce((n, e) => n + e.bytes, 0) * 0.7);
  });
});

describe('cat de mare e fisierul', () => {
  const paint = async (color: string) => picture(color);
  const row = (times: number) => ({ ...kitchen, context: [], boards: Array.from({ length: times }, (_, k) => kitchen.boards.map((b) => ({ ...b, cabinet: 0, at: [b.at[0], b.at[1], b.at[2] + k * 700] as [number, number, number] }))).flat(), fittings: [] });
  it('bucataria intreaga incape de multe ori in limita; un corp e si mai mic', async () => {
    const whole = (await makeArFile({ room: kitchen }, { paint }))!, one = (await makeArFile({ model, cabinetId: kitchen.cabinets.find((c) => c.box.min[1] < 200)!.id, visuals: SAMPLE_VISUALS }, { paint }))!;
    expect(whole.length).toBeLessThan(AR_LIMITS.bytes / 5);
    expect(one.length).toBeLessThan(whole.length / 3);
  });
  it('camera foarte mare iese mai simpla, iar una imposibila deloc (butonul nu apare)', async () => {
    /* de 13 ori bucataria: in octeti ar incapea, in triunghiuri nu; de 20 de ori nu mai incape nici in octeti */
    const full = arModel(row(13))!;
    expect(full.triangles).toBeGreaterThan(AR_LIMITS.triangles);
    expect(atOnce(usdzOf(full, new Map())).length).toBeLessThan(AR_LIMITS.bytes);
    for (const times of [13, 20]) {
      const big = (await makeArFile({ room: row(times) }, { paint }))!;
      expect(big.length).toBeLessThanOrEqual(AR_LIMITS.bytes);
      expect(inspectUsdz(big).triangles).toBeLessThanOrEqual(AR_LIMITS.triangles);
    }
    expect(await makeArFile({ room: row(56) }, { paint })).toBeNull();
  }, 30_000);
  it('un calcul oprit nu mai lucreaza', async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(makeArFile({ room: kitchen }, { paint, signal: stop.signal })).rejects.toThrow();
  });
});
