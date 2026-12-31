import { entriesOf, type PackedEntry } from './usdz';

/* Citeste un .usdz inapoi, din octeti, si spune ce e in el: pentru teste si pentru dovada fisierului facut in browser. Merge si
   pe fisierele lui USDZExporter (three), care pun fiecare plasa in alt text. Aplicatia nu il foloseste. */

type Vec3 = [number, number, number];
export interface UsdzMesh { name: string; triangles: number; points: Vec3[]; normals: Vec3[]; uvs: [number, number][] | null; faces: number[]; min: Vec3; max: Vec3; look: string }
export interface UsdzLook { color: Vec3 | null; picture: string | null; roughness: number; metallic: number; opacity: number }
export interface UsdzFacts { entries: PackedEntry[]; crcOk: boolean; text: string; metersPerUnit: number; upAxis: string; defaultPrim: string; meshes: UsdzMesh[]; looks: Record<string, UsdzLook>; pictures: string[]; min: Vec3; max: Vec3; size: Vec3; triangles: number }

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
  return (c ^ 0xffffffff) >>> 0;
}
const numbers = (text: string | undefined): number[] => (text?.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) ?? []).map(Number);
const rows = <T extends number[]>(list: number[], width: number): T[] => Array.from({ length: list.length / width }, (_, i) => list.slice(i * width, (i + 1) * width) as T);
const field = (text: string, name: string): string | undefined => new RegExp(`${name} = \\[([^\\]]*)\\]`).exec(text)?.[1];
const box = (points: readonly Vec3[]): { min: Vec3; max: Vec3 } => {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
  return { min, max };
};
/* bucata de la `at` pana la acolada care o inchide */
function block(text: string, at: number): string {
  let depth = 0;
  for (let i = at; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) return text.slice(at, i + 1); }
  return text.slice(at);
}

export function inspectUsdz(file: Uint8Array): UsdzFacts {
  const entries = entriesOf(file), content = (e: PackedEntry) => file.subarray(e.start, e.start + e.bytes), texts = new Map(entries.filter((e) => e.path.endsWith('.usda')).map((e) => [e.path, new TextDecoder().decode(content(e))]));
  const text = texts.get(entries[0].path)!, meshes: UsdzMesh[] = [];
  const read = (source: string, look: string) => {
    for (const m of source.matchAll(/def Mesh "([^"]+)"/g)) {
      const own = block(source, m.index), points = rows<Vec3>(numbers(field(own, 'point3f\\[\\] points')), 3), uvs = field(own, 'texCoord2f\\[\\] primvars:st');
      meshes.push({
        name: m[1], points, normals: rows<Vec3>(numbers(field(own, 'normal3f\\[\\] normals')), 3), uvs: uvs === undefined ? null : rows<[number, number]>(numbers(uvs), 2), faces: numbers(field(own, 'faceVertexIndices')),
        triangles: numbers(field(own, 'faceVertexCounts')).length, ...box(points), look: /material:binding = <([^>]+)>/.exec(own)?.[1] ?? look,
      });
    }
  };
  read(text, '');
  /* three: plasa sta in alt fisier, iar legatura cu materialul in primul */
  for (const m of text.matchAll(/references = @\.\/([^@]+)@[\s\S]*?material:binding = <([^>]+)>/g)) read(texts.get(m[1]) ?? '', m[2]);

  const looks: Record<string, UsdzLook> = {};
  for (const m of text.matchAll(/def Material "([^"]+)"/g)) {
    const own = block(text, m.index), one = (name: string) => Number(new RegExp(`inputs:${name} = ([-\\d.e]+)`).exec(own)?.[1] ?? NaN), color = /inputs:diffuseColor = \(([^)]*)\)/.exec(own)?.[1];
    looks[m[1]] = { color: color === undefined ? null : (numbers(color) as Vec3), picture: /inputs:file = @(?:\.\/)?([^@]+)@/.exec(own)?.[1] ?? null, roughness: one('roughness'), metallic: one('metallic'), opacity: one('opacity') };
  }
  const { min, max } = box(meshes.flatMap((m) => [m.min, m.max]));
  return {
    entries, crcOk: entries.every((e) => crc32(content(e)) === e.crc), text, meshes, looks, pictures: entries.slice(1).map((e) => e.path).filter((p) => /\.(jpe?g|png)$/.test(p)), min, max,
    metersPerUnit: Number(/metersPerUnit = ([\d.]+)/.exec(text)?.[1]), upAxis: /upAxis = "(\w)"/.exec(text)?.[1] ?? '', defaultPrim: /defaultPrim = "(\w+)"/.exec(text)?.[1] ?? '',
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], triangles: meshes.reduce((n, m) => n + m.triangles, 0),
  };
}
