import type { ArLook, ArMesh, ArModel } from './ar-model';

/* „Vezi in camera ta” — fisierul .usdz pe care il deschide Quick Look: un text USD (descrierea mobilei) si pozele lemnului, puse
   intr-o arhiva zip fara compresie, cu fiecare fisier la un multiplu de 64 de octeti (openusd.org/release/spec_usdz.html).

   Scris aici, nu cu USDZExporter din three: lemnul merge ca JPEG (de cateva ori mai mic decat PNG), nu folosim transformari sau
   inmultiri de textura (RealityKit le stie doar partial), lumina noua e ceruta anume, iar aceeasi mobila da mereu aceiasi
   octeti, deci fisierul se poate verifica in teste. Constructiile USD sunt aceleasi ca in fisierele lui three. */

/* ------------------------------ textul USD ------------------------------ */
const ROOT = 'Furniture', LOOKS = `/${ROOT}/Looks`;
export const pictureName = (index: number): string => `textures/wood_${index + 1}.jpg`;

/* hex sRGB → componente liniare, cum le cere UsdPreviewSurface */
export function linearColor(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [16, 8, 0].map((shift) => { const c = ((n >> shift) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
}
/* locurile la a zecea parte de milimetru; fara „-0” */
const at4 = (x: number): number => Math.round(x * 1e4) / 1e4 + 0;
const at3 = (x: number): number => Math.round(x * 1e3) / 1e3 + 0;

/* cate valori se scriu intr-o felie de munca */
const CHUNK = 6_000;
function* listOf(values: readonly number[], width: 1 | 2 | 3, round: (x: number) => number): Generator<void, string> {
  const parts: string[] = [];
  let row: string[] = [];
  for (let i = 0; i < values.length; i += width) {
    row.push(width === 1 ? String(values[i]) : width === 2 ? `(${round(values[i])}, ${round(values[i + 1])})` : `(${round(values[i])}, ${round(values[i + 1])}, ${round(values[i + 2])})`);
    if (row.length * width >= CHUNK) { parts.push(row.join(', ')); row = []; yield; }
  }
  if (row.length) parts.push(row.join(', '));
  return parts.join(', ');
}
function extentOf({ points }: ArMesh): string {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) { const k = i % 3; min[k] = Math.min(min[k], points[i]); max[k] = Math.max(max[k], points[i]); }
  return `[(${min.map(at4).join(', ')}), (${max.map(at4).join(', ')})]`;
}

function* meshText(mesh: ArMesh, index: number): Generator<void, string> {
  const normals = yield* listOf(mesh.normals, 3, at3), points = yield* listOf(mesh.points, 3, at4), faces = yield* listOf(mesh.faces, 1, at3), uvs = mesh.uvs && (yield* listOf(mesh.uvs, 2, at4));
  return `
    def Mesh "Part_${index + 1}" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        uniform bool doubleSided = 0
        float3[] extent = ${extentOf(mesh)}
        int[] faceVertexCounts = [${new Array<number>(mesh.faces.length / 3).fill(3).join(', ')}]
        int[] faceVertexIndices = [${faces}]
        rel material:binding = <${LOOKS}/Look_${index + 1}>
        normal3f[] normals = [${normals}] (
            interpolation = "vertex"
        )
        point3f[] points = [${points}]${uvs ? `
        texCoord2f[] primvars:st = [${uvs}] (
            interpolation = "vertex"
        )` : ''}
        uniform token subdivisionScheme = "none"
    }
`;
}

function lookText(look: ArLook, index: number, picture: string | undefined): string {
  const own = `${LOOKS}/Look_${index + 1}`, color = linearColor(look.color).map((x) => Math.round(x * 1e5) / 1e5).join(', ');
  return `
        def Material "Look_${index + 1}"
        {
            token outputs:surface.connect = <${own}/Surface.outputs:surface>

            def Shader "Surface"
            {
                uniform token info:id = "UsdPreviewSurface"
                ${picture ? `color3f inputs:diffuseColor.connect = <${own}/Grain.outputs:rgb>` : `color3f inputs:diffuseColor = (${color})`}
                float inputs:metallic = ${look.metal}
                float inputs:opacity = ${look.opacity}
                float inputs:roughness = ${look.roughness}
                int inputs:useSpecularWorkflow = 0
                token outputs:surface
            }${picture ? `

            def Shader "Grain"
            {
                uniform token info:id = "UsdUVTexture"
                asset inputs:file = @./${picture}@
                token inputs:sourceColorSpace = "sRGB"
                float2 inputs:st.connect = <${own}/Place.outputs:result>
                token inputs:wrapS = "repeat"
                token inputs:wrapT = "repeat"
                float3 outputs:rgb
            }

            def Shader "Place"
            {
                uniform token info:id = "UsdPrimvarReader_float2"
                string inputs:varname = "st"
                float2 outputs:result
            }` : ''}
        }
`;
}

/** textul USD al mobilei; `pictures[i]` = poza aspectului `i` (cele fara poza au culoarea plina). Fara niciun nume din proiect */
export function* usdaOf(model: ArModel, pictures: readonly (string | undefined)[] = []): Generator<void, string> {
  const parts: string[] = [];
  for (const [i, mesh] of model.meshes.entries()) { parts.push(yield* meshText(mesh, i)); yield; }
  /* preferredIblVersion 2 = lumina noua din iOS 16; altfel telefonul o alege dupa data fisierului din arhiva */
  return `#usda 1.0
(
    customLayerData = {
        dictionary Apple = {
            int preferredIblVersion = 2
        }
    }
    defaultPrim = "${ROOT}"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "${ROOT}" (
    prepend apiSchemas = ["Preliminary_AnchoringAPI"]
)
{
    uniform token preliminary:anchoring:type = "plane"
    uniform token preliminary:planeAnchoring:alignment = "horizontal"
${parts.join('')}
    def Scope "Looks"
    {${model.meshes.map((m, i) => lookText(m.look, i, pictures[i])).join('')}    }
}
`;
}

/* ------------------------------ arhiva ------------------------------ */
export interface PackedFile { path: string; data: Uint8Array }
const LOCAL = 30, CENTRAL = 46, END = 22, ALIGN = 64;
/* o data fixa: aceeasi mobila da aceiasi octeti. 1 ianuarie 2026, ora 0 */
const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

let table: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (table) return table;
  const made = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; made[n] = c >>> 0; }
  return (table = made);
}
function* crcOf(data: Uint8Array): Generator<void, number> {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) { c = t[(c ^ data[i]) & 255] ^ (c >>> 8); if ((i & 0x3ffff) === 0x3ffff) yield; }
  return (c ^ 0xffffffff) >>> 0;
}

/** zip fara compresie; continutul fiecarui fisier incepe la un multiplu de 64 (diferenta sta in campul „extra” al antetului) */
export function* zipAligned(files: readonly PackedFile[]): Generator<void, Uint8Array> {
  const text = new TextEncoder(), entries: { name: Uint8Array; data: Uint8Array; crc: number; offset: number; pad: number }[] = [];
  let offset = 0;
  for (const { path, data } of files) {
    const name = text.encode(path), start = offset + LOCAL + name.length;
    /* campul are el insusi 4 octeti de antet */
    let pad = (ALIGN - (start % ALIGN)) % ALIGN;
    if (pad > 0 && pad < 4) pad += ALIGN;
    entries.push({ name, data, crc: yield* crcOf(data), offset, pad });
    offset = start + pad + data.length;
  }
  const directory = entries.reduce((n, e) => n + CENTRAL + e.name.length, 0), out = new Uint8Array(offset + directory + END), view = new DataView(out.buffer);
  let at = 0;
  const u16 = (v: number) => { view.setUint16(at, v, true); at += 2; }, u32 = (v: number) => { view.setUint32(at, v, true); at += 4; }, raw = (b: Uint8Array) => { out.set(b, at); at += b.length; };
  for (const e of entries) {
    u32(0x04034b50); u16(20); u16(0); u16(0); u16(0); u16(DATE); u32(e.crc); u32(e.data.length); u32(e.data.length); u16(e.name.length); u16(e.pad);
    raw(e.name);
    if (e.pad) { u16(0x1986); u16(e.pad - 4); at += e.pad - 4; }
    raw(e.data);
  }
  for (const e of entries) {
    u32(0x02014b50); u16(20); u16(20); u16(0); u16(0); u16(0); u16(DATE); u32(e.crc); u32(e.data.length); u32(e.data.length); u16(e.name.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(e.offset);
    raw(e.name);
  }
  u32(0x06054b50); u16(0); u16(0); u16(entries.length); u16(entries.length); u32(directory); u32(offset); u16(0);
  return out;
}

/* textul se trece in octeti pe bucati, ca o camera plina sa nu tina pagina pe loc (cifre si cuvinte ASCII: aceiasi octeti) */
function* bytesOf(text: string): Generator<void, Uint8Array> {
  const encoder = new TextEncoder(), parts: Uint8Array[] = [];
  yield;
  for (let i = 0; i < text.length; i += 0x40000) { parts.push(encoder.encode(text.slice(i, i + 0x40000))); yield; }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  yield;
  return out;
}

/** fisierul intreg. `pictures` = pozele JPEG ale lemnului, dupa culoarea decorului; textul USD e mereu primul in arhiva */
export function* usdzOf(model: ArModel, pictures: ReadonlyMap<string, Uint8Array>): Generator<void, Uint8Array> {
  const colors = [...pictures.keys()], names = model.meshes.map((m) => (m.uvs && pictures.has(m.look.color) ? pictureName(colors.indexOf(m.look.color)) : undefined));
  const text = yield* usdaOf(model, names), used = new Set(names);
  return yield* zipAligned([{ path: 'model.usda', data: yield* bytesOf(text) }, ...colors.map((c, i) => ({ path: pictureName(i), data: pictures.get(c)! })).filter((f) => used.has(f.path))]);
}

export interface PackedEntry { path: string; /** unde incepe continutul, de la inceputul arhivei */ start: number; bytes: number; crc: number }
/** cuprinsul arhivei, citit din octeti; arunca daca ceva nu respecta regulile unui .usdz (ultima verificare inainte de buton) */
export function entriesOf(file: Uint8Array): PackedEntry[] {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength), bad = (why: string): never => { throw new Error(`usdz: ${why}`); }, end = file.length - END, text = new TextDecoder();
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) bad('fara cuprins');
  const out: PackedEntry[] = [];
  for (let i = 0, at = view.getUint32(end + 16, true); i < view.getUint16(end + 10, true); i++) {
    if (view.getUint32(at, true) !== 0x02014b50) bad('cuprins stricat');
    const size = view.getUint32(at + 24, true), names = view.getUint16(at + 28, true), offset = view.getUint32(at + 42, true), path = text.decode(file.subarray(at + CENTRAL, at + CENTRAL + names));
    if (view.getUint16(at + 10, true) !== 0 || view.getUint32(at + 20, true) !== size) bad(`${path} e comprimat`);
    if (view.getUint32(offset, true) !== 0x04034b50) bad(`${path} nu e la locul lui`);
    const start = offset + LOCAL + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    if (start % ALIGN !== 0) bad(`${path} nu incepe la un multiplu de ${ALIGN}`);
    out.push({ path, start, bytes: size, crc: view.getUint32(at + 16, true) });
    at += CENTRAL + names + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  if (!out[0]?.path.endsWith('.usda')) bad('primul fisier nu e descrierea');
  return out;
}
