import type { QuotingSendImageKind, QuotingSendImageOption } from '@marketplace/shared';
import { elevationSvg, elevations, type DetailSource, type Elevation } from './quoting-send.model';

/* OR-6 (D-OR-9: „Intai imagini, apoi 3D”) — sursele imaginilor trimise cu oferta.
   Trimiterea nu stie ce e o imagine: cere surselor lista (id, eticheta, previzualizare) si, pentru cele bifate, fisierul.
   Acum exista o singura sursa, desenele 2D din spatiul de lucru (vederea frontala pe camere / pereti, cu cote), randate pe
   server din rezultatul inghetat. OR-7a (sprintul 11) adauga cadrele 3D ca o sursa noua in SEND_IMAGE_SOURCES (alt `kind`
   in QUOTING_SEND_IMAGE_KINDS), fara cod nou in QuotingSendService. Imaginile sunt generate de server (SAFE), niciodata
   incarcate de client. */

export interface SendImageRenderer {
  /** SVG → PNG (Chrome-ul comun al documentelor) */
  png(svg: string, widthPx: number, heightPx: number): Promise<Buffer>;
}

export interface SendImageFile {
  bytes: Buffer;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  filename: string;
}

export interface SendImageSource {
  kind: QuotingSendImageKind;
  list(src: DetailSource): QuotingSendImageOption[];
  /** null = id-ul nu mai exista in versiune */
  render(src: DetailSource, id: string, renderer: SendImageRenderer): Promise<SendImageFile | null>;
}

const FRONT_2D_WIDTH = 1600;
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'desen';

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const LEGEND_FONT = 18;
const LEGEND_LINE = 24;

/** Legenda pe randuri, cat incape in latime (~0,55 × font pe caracter), rupta intre piese. */
export function legendLines(parts: string[], width: number): string[] {
  const max = Math.max(20, Math.floor((width - 48) / (LEGEND_FONT * 0.55)));
  const lines: string[] = [];
  let cur = '';
  for (const p of parts) {
    const next = cur ? `${cur} · ${p}` : p;
    if (cur && next.length > max) {
      lines.push(cur);
      cur = p;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  // o singura piesa cu nume foarte lung: se taie pe cuvinte
  return lines.flatMap((l) => (l.length <= max ? [l] : l.match(new RegExp(`.{1,${max}}(\\s|$)|.{${max}}`, 'g'))?.map((x) => x.trim()) ?? [l]));
}

// legenda intra in imagine (sub desen), ca imaginea sa se inteleaga si fara PDF; pe mai multe randuri la camerele mari
function withLegend(e: Elevation, width: number): { svg: string; height: number } {
  const inner = elevationSvg(e, width);
  const h = Number(/height="(\d+)"/.exec(inner)?.[1] ?? 600);
  const lines = legendLines(e.items.map((it) => `${it.nr}. ${it.name}`), width);
  const top = 56;
  const bottom = 24 + lines.length * LEGEND_LINE;
  const legend = lines.map((l, i) => `<tspan x="24" dy="${i === 0 ? 0 : LEGEND_LINE}">${esc(l)}</tspan>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h + top + bottom}" font-family="Arial, sans-serif"><rect width="100%" height="100%" fill="#ffffff"/><text x="24" y="38" font-size="26" fill="#6d451f">${esc(e.title)}</text><g transform="translate(0 ${top})">${inner}</g><text x="24" y="${h + top + 32}" font-size="${LEGEND_FONT}" fill="#374151">${legend}</text></svg>`;
  return { svg, height: h + top + bottom };
}

export const front2dSource: SendImageSource = {
  kind: 'front_2d',
  list(src) {
    return elevations(src).map((e) => ({ id: `front_2d:${e.key}`, kind: 'front_2d' as const, label: e.title, previewSvg: withLegend(e, 800).svg }));
  },
  async render(src, id, renderer) {
    const e = elevations(src).find((x) => `front_2d:${x.key}` === id);
    if (!e) return null;
    const { svg, height } = withLegend(e, FRONT_2D_WIDTH);
    return { bytes: await renderer.png(svg, FRONT_2D_WIDTH, height), mimeType: 'image/png', filename: `desen-${slug(e.title)}.png` };
  },
};

/** Ordinea surselor = ordinea pe ecran. OR-7a adauga aici sursa cadrelor 3D. */
export const SEND_IMAGE_SOURCES: readonly SendImageSource[] = [front2dSource];

export const sourceOf = (id: string): SendImageSource | undefined => SEND_IMAGE_SOURCES.find((s) => id.startsWith(`${s.kind}:`));
