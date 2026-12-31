import { describe, expect, it } from 'vitest';
import { atOnce, inSlices } from './slices';
import { linearColor } from './usdz';
import { woodPixels, woodTones } from './wood-image';

/* Fibra calculata fara placa video. Ca e aceeasi cu cea din shader s-a verificat in browser; aici raman cifrele ei. */
const W = 256, H = 128, tones = atOnce(woodTones(W, H));
const mean = (list: ArrayLike<number>) => Array.from(list).reduce((a, b) => a + b, 0) / list.length;

describe('fibra lemnului pentru Quick Look', () => {
  it('tonul mediu e cel masurat pe imaginea de pe ecran, iar liniile se vad', () => {
    expect(Math.abs(mean(tones) / 255 - 0.434)).toBeLessThan(0.02);
    expect(Math.max(...tones) - Math.min(...tones)).toBeGreaterThan(80);
  });
  it('fibra merge in lungul imaginii: de-a curmezisul se schimba mult mai repede', () => {
    let along = 0, across = 0;
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { const k = y * W + x; along += Math.abs(tones[k + W] - tones[k]); across += Math.abs(tones[k + 1] - tones[k]); }
    expect(across / along).toBeGreaterThan(1.5);
  });
  it('se repeta fara cusatura: marginile se leaga ca doua coloane vecine', () => {
    const step = (a: number, b: number) => mean(Array.from({ length: H }, (_, y) => Math.abs(tones[y * W + a] - tones[y * W + b]))), row = (a: number, b: number) => mean(Array.from({ length: W }, (_, x) => Math.abs(tones[a * W + x] - tones[b * W + x])));
    const usual = mean(Array.from({ length: 20 }, (_, k) => step(k * 12, k * 12 + 1))), lines = mean(Array.from({ length: 20 }, (_, k) => row(k * 6, k * 6 + 1)));
    expect(step(W - 1, 0)).toBeLessThan(usual * 1.8);
    expect(row(H - 1, 0)).toBeLessThan(lines * 1.8);
  });
  it('culoarea medie ramane cea din catalog, la stejar, nuc si wenge', () => {
    for (const color of ['#b48a5a', '#6b4a33', '#3a2a22']) {
      const px = atOnce(woodPixels(tones, color)), hex = (i: number) => px[i].toString(16).padStart(2, '0'), sum = [0, 0, 0];
      for (let i = 0; i < px.length; i += 4) { const c = linearColor(`#${hex(i)}${hex(i + 1)}${hex(i + 2)}`); for (let k = 0; k < 3; k++) sum[k] += c[k]; expect(px[i + 3]).toBe(255); }
      linearColor(color).forEach((c, k) => expect(Math.abs(sum[k] / (W * H) / c - 1)).toBeLessThan(0.04));
    }
  });
  it('in felii iese acelasi lucru, iar pagina primeste pauze', async () => {
    let turns = 0;
    const beat = setInterval(() => turns++, 0), sliced = await inSlices(woodTones(W, H), undefined, 1);
    clearInterval(beat);
    expect(sliced).toEqual(tones);
    expect(turns).toBeGreaterThan(1);
  });
});
