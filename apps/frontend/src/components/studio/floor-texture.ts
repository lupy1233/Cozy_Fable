import { CanvasTexture, Color, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import type { FloorPattern } from './palette';

// Modelul podelei, desenat local pe un canvas (fara imagini descarcate). O dala se repeta la TILE_M metri,
// deci marimea scandurilor nu depinde de marimea camerei.

export const FLOOR_TILE_M = 2.4;
const PX = 1024;

// numere pseudo-aleatoare fixe: aceeasi podea la fiecare deschidere
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const shade = (base: Color, light: number, warm = 0) => {
  const c = base.clone().multiplyScalar(light);
  c.r *= 1 + warm;
  c.b *= 1 - warm;
  return `#${c.getHexString()}`;
};

function grain(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, vertical: boolean, random: () => number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const across = vertical ? w : h, along = vertical ? h : w;
  for (let i = 0; i < across / 5; i++) {
    const at = random() * across, bend = (random() - 0.5) * 7;
    ctx.strokeStyle = random() > 0.45 ? `rgba(60,36,14,${0.05 + random() * 0.1})` : `rgba(255,240,214,${0.04 + random() * 0.07})`;
    ctx.lineWidth = 0.6 + random() * 1.5;
    ctx.beginPath();
    if (vertical) { ctx.moveTo(x + at, y); ctx.bezierCurveTo(x + at + bend, y + along * 0.33, x + at - bend, y + along * 0.66, x + at, y + along); }
    else { ctx.moveTo(x, y + at); ctx.bezierCurveTo(x + along * 0.33, y + at + bend, x + along * 0.66, y + at - bend, x + along, y + at); }
    ctx.stroke();
  }
  ctx.restore();
}

function draw(ctx: CanvasRenderingContext2D, base: Color, pattern: Exclude<FloorPattern, 'NETED'>) {
  const random = seeded(pattern.length * 7919 + 17);
  if (pattern === 'PARCHET') {
    // 12 randuri de 20 cm, scanduri de 1,2 m decalate
    const rows = 12, row = PX / rows, length = PX / 2;
    for (let r = 0; r < rows; r++) {
      const shift = ((r * 5) % 12) * (length / 12) * 2;
      for (let k = 0; k < 2; k++) {
        const x = (k * length + shift) % PX, tone = 0.9 + random() * 0.2, warm = (random() - 0.5) * 0.05, seed = Math.floor(random() * 1e6);
        for (const at of [x, x - PX]) {
          ctx.fillStyle = shade(base, tone, warm);
          ctx.fillRect(at, r * row, length, row);
          grain(ctx, at, r * row, length, row, false, seeded(seed));
          ctx.fillStyle = 'rgba(48,29,12,0.34)';
          ctx.fillRect(at, r * row, 1.6, row);
        }
      }
      ctx.fillStyle = 'rgba(48,29,12,0.3)';
      ctx.fillRect(0, r * row, PX, 1.6);
    }
    return;
  }
  if (pattern === 'SPIC') {
    // spic: lamele de 10 x 40 cm, in unghi drept; se repeta la 8 latimi de lama
    const cell = PX / 24;
    for (let gx = -4; gx < 28; gx++) for (let gy = -4; gy < 28; gy++) {
      const k = (((gx - gy) % 8) + 8) % 8;
      if (k !== 0 && k !== 4) continue;
      const vertical = k === 4;
      const w = vertical ? cell : cell * 4, h = vertical ? cell * 4 : cell;
      const own = seeded((((gx % 24) + 24) % 24) * 131 + (((gy % 24) + 24) % 24) * 977 + 5);
      own();
      ctx.fillStyle = shade(base, 0.88 + own() * 0.24, (own() - 0.5) * 0.05);
      const y = vertical ? gy * cell - cell * 3 : gy * cell;
      ctx.fillRect(gx * cell, y, w, h);
      grain(ctx, gx * cell, y, w, h, vertical, own);
      ctx.strokeStyle = 'rgba(48,29,12,0.32)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(gx * cell, y, w, h);
    }
    return;
  }
  // gresie 60 x 60 cm cu rost
  const n = 4, size = PX / n, joint = 3.4;
  ctx.fillStyle = shade(base, 0.72);
  ctx.fillRect(0, 0, PX, PX);
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    ctx.fillStyle = shade(base, 0.965 + random() * 0.075);
    ctx.fillRect(x * size + joint / 2, y * size + joint / 2, size - joint, size - joint);
    for (let i = 0; i < 9; i++) {
      const cx = x * size + random() * size, cy = y * size + random() * size, r = 20 + random() * 60;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      const tone = random() > 0.5 ? '255,255,255' : '70,60,48';
      g.addColorStop(0, `rgba(${tone},0.05)`);
      g.addColorStop(1, `rgba(${tone},0)`);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x * size + joint / 2, y * size + joint / 2, size - joint, size - joint);
      ctx.clip();
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.restore();
    }
  }
}

const cache = new Map<string, Texture>();

// Textura e a paginii, nu a unui canvas WebGL: se deseneaza o data pentru fiecare culoare + model.
export function floorTexture(color: string, pattern: FloorPattern): Texture | null {
  if (pattern === 'NETED' || typeof document === 'undefined') return null;
  const key = `${color}:${pattern}`;
  const known = cache.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PX;
  // pixelii raman in memoria obisnuita: tinuti pe placa video, s-ar pierde cu ea si podeaua s-ar intoarce neagra
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  draw(ctx, new Color(color), pattern);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  cache.set(key, texture);
  return texture;
}
