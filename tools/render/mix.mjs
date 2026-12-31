// Schita care devine bucatarie: un singur fisier, desenul in stanga, imaginea finita in dreapta.
//
//   node tools/render/mix.mjs <schita.png> <finita.png> <iesire.png> [de la %] [pana la %] [unghi]
//
// Trecerea are geometria unui linear-gradient din CSS (implicit 34% → 56% la 100 de grade). Hartia se pierde pe portiunea aceasta, iar liniile
// de creion mai raman putin peste imagine, ca desenul sa duca ochiul spre mobila reala. Cele doua imagini trebuie sa vina de la aceeasi camera.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../apps/frontend');
const sharp = createRequire(createRequire(path.join(FRONTEND, 'package.json')).resolve('next/package.json'))('sharp');
const [drawing, finished, out, from = '34', to = '56', angle = '100', ground = '#faf5eb'] = process.argv.slice(2);
if (!out) { console.error('folosire: mix.mjs <schita.png> <finita.png> <iesire.png> [de la %] [pana la %] [unghi]'); process.exit(2); }
const read = async (file) => sharp(file).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
const [a, b] = await Promise.all([read(drawing), read(finished)]);
const { width: W, height: H } = b.info;
if (a.info.width !== W || a.info.height !== H) throw new Error('schita si imaginea finita nu au aceeasi marime');
const paper = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
const rad = (Number(angle) * Math.PI) / 180, dx = Math.sin(rad), dy = -Math.cos(rad), length = Math.abs(W * dx) + Math.abs(H * dy);
const step = (low, high, x) => { const t = Math.min(1, Math.max(0, (x - low) / (high - low))); return t * t * (3 - 2 * t); };
const [f, t] = [Number(from) / 100, Number(to) / 100], data = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const at = ((x + 0.5 - W / 2) * dx + (y + 0.5 - H / 2) * dy) / length + 0.5;
  const sheet = 1 - step(f, t, at), lines = 1 - step(f + (t - f) * 0.35, t + (t - f) * 0.55, at), i = (y * W + x) * 3;
  for (let k = 0; k < 3; k++) {
    const base = b.data[i + k] * (1 - sheet) + paper[k] * sheet, stroke = Math.min(1.02, a.data[i + k] / paper[k]);
    data[i + k] = Math.max(0, Math.min(255, Math.round(base * (1 - lines + lines * stroke))));
  }
}
await sharp(data, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 9 }).toFile(out);
console.log(`${path.basename(out)}: ${W}×${H}`);
