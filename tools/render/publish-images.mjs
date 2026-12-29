// Din imaginile mari (redarile Blender) in seturile servite de site: AVIF + WebP pe mai multe latimi.
//
//   node tools/render/publish-images.mjs <folder cu .png> [nume ...]
//
// Pentru fiecare <nume>.png scrie apps/frontend/public/renders/<nume>.<amprenta>.<latime>.{avif,webp} si randul lui din
// apps/frontend/src/components/media/renders.generated.ts (marimea, latimile, culoarea medie, miniatura neclara).
// Amprenta din nume tine de continut, deci o imagine schimbata are alta adresa (cat se tine in browser: next.config.mjs → headers).
// Latimile se pot da per imagine in <folder>/publish.json: { "nume": { "widths": [480, 800], "avif": 50, "webp": 76 } }.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FRONTEND = path.join(ROOT, 'apps/frontend');
const OUT = path.join(FRONTEND, 'public/renders');
const MANIFEST = path.join(FRONTEND, 'src/components/media/renders.generated.ts');
// sharp vine cu Next (nu e dependenta directa a proiectului)
const fromNext = createRequire(createRequire(path.join(FRONTEND, 'package.json')).resolve('next/package.json'));
const sharp = fromNext('sharp');

const DEFAULTS = { widths: [480, 800, 1200, 1600, 2000], avif: 52, webp: 78 };
// fundalul pe care sta o poza decupata (cu transparenta)
const CUTOUT_GROUND = '#f1eadf';
const [dir, ...only] = process.argv.slice(2);
if (!dir) {
  console.error('folosire: node tools/render/publish-images.mjs <folder cu .png> [nume ...]');
  process.exit(2);
}
const settingsFile = path.join(dir, 'publish.json');
const settings = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {};

function readManifest() {
  if (!fs.existsSync(MANIFEST)) return {};
  const match = fs.readFileSync(MANIFEST, 'utf8').match(/RENDERS = (\{[\s\S]*\}) as const/);
  return match ? JSON.parse(match[1]) : {};
}

fs.mkdirSync(OUT, { recursive: true });
// lista se citeste si se scrie de un singur proces odata (altfel un rand nou se pierde)
const LOCK = path.join(OUT, '.lock');
for (let i = 0; ; i++) {
  try {
    fs.mkdirSync(LOCK);
    break;
  } catch (e) {
    if (i > 600) throw e;
    await new Promise((r) => setTimeout(r, 500));
  }
}
process.on('exit', () => fs.rmSync(LOCK, { recursive: true, force: true }));
const manifest = readManifest();
const names = fs
  .readdirSync(dir)
  .filter((file) => file.endsWith('.png'))
  .map((file) => file.slice(0, -4))
  .filter((name) => !only.length || only.includes(name));

for (const name of names) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`nume nepotrivit pentru o adresa: ${name}`);
  const source = fs.readFileSync(path.join(dir, `${name}.png`));
  const options = { ...DEFAULTS, ...settings[name] };
  const { width, height, hasAlpha } = await sharp(source).metadata();
  const widths = options.widths.filter((w) => w <= width);
  if (!widths.length) widths.push(width);
  const hash = crypto.createHash('sha256').update(source).update(JSON.stringify({ ...options, widths })).digest('hex').slice(0, 8);
  for (const file of fs.readdirSync(OUT)) if (file.startsWith(`${name}.`)) fs.unlinkSync(path.join(OUT, file));
  let bytes = 0;
  await Promise.all(
    widths.map(async (w) => {
      const base = sharp(source).resize({ width: w, kernel: 'lanczos3' });
      const [avif, webp] = await Promise.all([
        base.clone().avif({ quality: options.avif, effort: 6 }).toBuffer(),
        base.clone().webp({ quality: options.webp, effort: 5 }).toBuffer(),
      ]);
      fs.writeFileSync(path.join(OUT, `${name}.${hash}.${w}.avif`), avif);
      fs.writeFileSync(path.join(OUT, `${name}.${hash}.${w}.webp`), webp);
      bytes = Math.max(bytes, avif.length);
    }),
  );
  const flat = hasAlpha ? sharp(source).flatten({ background: CUTOUT_GROUND }) : sharp(source);
  const blur = await flat.clone().resize({ width: 20 }).blur(0.6).webp({ quality: 45 }).toBuffer();
  const { dominant } = await flat.clone().resize({ width: 64 }).stats();
  const hex = `#${[dominant.r, dominant.g, dominant.b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  // stats() citeste fisierul de la sursa, nu fundalul pus dedesubt: la o poza decupata tonul e chiar fundalul
  manifest[name] = { width, height, hash, widths, tone: hasAlpha ? CUTOUT_GROUND : hex, ...(hasAlpha ? {} : { blur: `data:image/webp;base64,${blur.toString('base64')}` }) };
  console.log(`${name}: ${width}×${height}, ${widths.join('/')} px, cel mai mare AVIF ${Math.round(bytes / 1024)} kB`);
}

const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(
  MANIFEST,
  `// Scris de tools/render/publish-images.mjs — nu se editeaza de mana.\n/* eslint-disable */\nexport const RENDERS = ${JSON.stringify(sorted, null, 2)} as const;\n`,
);
