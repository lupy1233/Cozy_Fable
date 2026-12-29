import { linearColor } from './usdz';

/* Fibra lemnului pentru Quick Look: aceeasi imagine ca pe ecran (BAKE_FRAGMENT din showroom-wood.ts), calculata aici fara placa
   video, fiindca pagina are voie un singur context WebGL si acela e al corpului 3D. 0,64 m de-a curmezisul × 2,56 m in lungul
   fibrei, se repeta fara cusatura. Functiile sunt cele din shader, cu numere pe 32 de biti ca acolo: inelele si arcadele cad in
   aceleasi locuri, deci usa din telefon seamana cu usa din pagina. In lungul fibrei nu e nimic mai scurt de 25 mm, asa ca
   jumatate din randuri ajung. */

export const WOOD_PICTURE = { width: 1024, height: 512 } as const;

const f32 = Math.fround, K1 = f32(0.1031), K2 = f32(0.103), K3 = f32(33.33);
const fract = (x: number): number => x - Math.floor(x);
function hash(x: number, y: number): number {
  let a = f32(fract(f32(x * K1))), b = f32(fract(f32(y * K2)));
  const d = f32(f32(a * f32(b + K3)) + f32(b * f32(a + K3)));
  a = f32(a + d); b = f32(b + d);
  return fract(f32(f32(f32(f32(a + b) * a) * 7) + b));
}
const mod = (x: number, n: number): number => ((x % n) + n) % n;
const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const smooth = (lo: number, hi: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/* un strat de zgomot cu fx × fy celule pe imagine; `line` strange, pe rand, suma straturilor din aceeasi marime */
class Noise {
  private readonly table: Float32Array;
  private readonly from: Uint16Array;
  private readonly to: Uint16Array;
  private readonly t: Float32Array;
  private readonly row: Float32Array;
  constructor(private readonly fx: number, private readonly fy: number, width: number, private readonly weight = 1, private readonly turn = 0, private readonly push = 0) {
    this.table = new Float32Array(fx * fy);
    for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) this.table[j * fx + i] = hash(i, j);
    this.from = new Uint16Array(width); this.to = new Uint16Array(width); this.t = new Float32Array(width); this.row = new Float32Array(fx);
    for (let x = 0; x < width; x++) {
      const p = ((x + 0.5) / width + turn) * fx + push, i = Math.floor(p);
      this.from[x] = mod(i, fx); this.to[x] = mod(i + 1, fx); this.t[x] = ease(p - i);
    }
  }
  add(line: Float32Array, v: number): void {
    const { fx, fy, table, from, to, t, row, weight } = this, p = (v + this.turn) * fy + this.push, j = Math.floor(p), k = ease(p - j), a = mod(j, fy) * fx, b = mod(j + 1, fy) * fx;
    for (let i = 0; i < fx; i++) row[i] = (table[a + i] + (table[b + i] - table[a + i]) * k) * weight;
    for (let x = 0; x < line.length; x++) { const from0 = row[from[x]]; line[x] += from0 + (row[to[x]] - from0) * t[x]; }
  }
}
const octaves = (fx: number, fy: number, width: number, turn = 0): Noise[] => [0, 1, 2, 3].map((k) => new Noise(fx << k, fy << k, width, 0.5 ** (k + 1) / 0.9375, turn));

/** tonul lemnului, 0…255 pe pixel, randul de sus primul; o singura data pe pagina, oricate decoruri sunt */
export function* woodTones(width: number = WOOD_PICTURE.width, height: number = WOOD_PICTURE.height): Generator<void, Uint8Array> {
  const slowN = octaves(3, 1, width), flowN = octaves(3, 2, width, 0.37), bendN = [new Noise(30, 6, width)];
  yield;
  const fibreN = octaves(120, 5, width, 0.11), fineN = [new Noise(512, 20, width)];
  yield;
  const dashN = [new Noise(400, 56, width, 0.6), new Noise(512, 100, width, 0.4, 0, 0.5)];
  yield;
  const lines = [slowN, flowN, bendN, fibreN, fineN, dashN].map((layers) => ({ layers, line: new Float32Array(width) })), [slow, flow, bend, fibre, fine, dash] = lines.map((l) => l.line);
  /* fiecare inel are taria lui */
  const strengths = new Map<number, number>(), strength = (ring: number): number => {
    let s = strengths.get(ring);
    if (s === undefined) { const p = f32(ring * f32(0.61)), i = Math.floor(p), k = ease(p - i), a = hash(mod(i, 4096), 1); s = 0.25 + 0.75 * (a + (hash(mod(i + 1, 4096), 1) - a) * k); strengths.set(ring, s); }
    return s;
  };
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const v = 1 - (y + 0.5) / height;
    for (const { layers, line } of lines) { line.fill(0); for (const n of layers) n.add(line, v); }
    for (let x = 0; x < width; x++) {
      const ring = ((x + 0.5) / width) * 46 + (flow[x] - 0.5) * 17 + (slow[x] - 0.5) * 9 + (bend[x] - 0.5) * 0.7, whole = Math.floor(ring), s = ring - whole;
      const late = smooth(0.2, 0.9, s) * (1 - smooth(0.93, 1, s)), pore = smooth(0.68, 0.82, dash[x]) * (0.4 + 0.6 * (1 - smooth(0, 0.45, s)));
      const tone = 0.5 + (slow[x] - 0.5) * 0.3 + (0.33 - late) * 0.22 * strength(whole) + (fibre[x] - 0.5) * 0.4 + (fine[x] - 0.5) * 0.12 - (pore - 0.07) * 0.28;
      out[y * width + x] = Math.max(0, Math.min(255, Math.round(tone * 255)));
    }
    if ((y & 7) === 7) yield;
  }
  return out;
}

const encode = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
/** decorul cu fibra, ca `srWoodColor`: liniile inchise sunt si putin mai calde; media ramane culoarea din catalog */
export function* woodPixels(tones: Uint8Array, color: string): Generator<void, Uint8ClampedArray<ArrayBuffer>> {
  let mean = 0;
  for (let i = 0; i < tones.length; i++) { mean += tones[i]; if ((i & 0xffff) === 0xffff) yield; }
  mean /= tones.length * 255;
  const base = linearColor(color).map((c) => Math.max(c, 0.001)), ramp = new Uint8Array(256 * 3);
  for (let k = 0; k < 256; k++) { const t = k / 255 - mean; for (let i = 0; i < 3; i++) ramp[k * 3 + i] = Math.round(Math.max(0, Math.min(1, encode(Math.min(1, base[i] ** (1 - 0.32 * t) * (1 + 0.72 * t))))) * 255); }
  const out = new Uint8ClampedArray(tones.length * 4);
  for (let i = 0; i < tones.length; i++) { const k = tones[i] * 3, o = i * 4; out[o] = ramp[k]; out[o + 1] = ramp[k + 1]; out[o + 2] = ramp[k + 2]; out[o + 3] = 255; if ((i & 0x3fff) === 0x3fff) yield; }
  return out;
}
