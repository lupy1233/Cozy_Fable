/* Productie: desenul unei placi din planul de debitare (SVG), pentru ecran si pentru tipar. Cotele sunt in mm; placa sta cu
   lungimea (fibra) pe orizontala, originea planului e jos in stanga. Textul se micsoreaza sau se intoarce ca sa incapa. */
import type { CutMaterialPlan, CutSheet, ProductionModel } from '../types';
import { DRAWING_TEXTS, drawingNumber, type DrawingLocale } from './drawing-texts';

export interface CutDrawingOptions {
  widthPx?: number;               // latimea la care se vede desenul: din ea iese marimea textului
  theme?: 'screen' | 'print';
  highlightPartId?: string | null;
  showCuts?: boolean;             // liniile de taiere numerotate, in ordinea in care se fac
  locale?: DrawingLocale;         // implicit romana
  partNames?: (partId: string, name: string) => string;   // numele piesei in limba paginii
}

interface Look { sheet: string; line: string; piece: string; pieceLine: string; text: string; soft: string; offcut: string; mark: string; markText: string; cut: string }
/* pe ecran: culorile temei (merg si pe fond inchis); pe hartie: alb, negru si gri */
const LOOKS: Record<'screen' | 'print', Look> = {
  screen: {
    sheet: 'hsl(var(--surface-3))', line: 'hsl(var(--foreground) / 0.55)', piece: 'hsl(var(--card))', pieceLine: 'hsl(var(--foreground) / 0.45)',
    text: 'hsl(var(--foreground))', soft: 'hsl(var(--muted-foreground))', offcut: 'hsl(var(--background))', mark: 'hsl(var(--primary))', markText: 'hsl(var(--primary-foreground))', cut: 'hsl(var(--primary))',
  },
  print: { sheet: '#d9d6d0', line: '#222222', piece: '#ffffff', pieceLine: '#222222', text: '#000000', soft: '#444444', offcut: '#f4f2ee', mark: '#1f1f1f', markText: '#ffffff', cut: '#b3261e' },
};

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const n = (x: number): string => String(Math.round(x * 10) / 10);
/* latimea aproximativa a unui text, in aceeasi unitate ca marimea literei; cat ocupa el de fapt, literele fiind mai late ori mai inguste */
const textWidth = (s: string, size: number): number => s.length * size * 0.58;
const inkWidth = (s: string, size: number): number => [...s].reduce((sum, ch) => sum + (ch === ' ' ? 0.28 : /[-.,]/.test(ch) ? 0.34 : /[A-Z×]/.test(ch) ? 0.7 : 0.56), 0) * size;

/** fiecare piesa e un <g data-part="C1-05">, ca pagina sa stie pe ce s-a apasat */
export function cutSheetSvg(model: ProductionModel, plan: CutMaterialPlan, sheet: CutSheet, options: CutDrawingOptions = {}): string {
  const { widthPx = 900, theme = 'screen', highlightPartId = null, showCuts = false, locale = 'ro' } = options, c = LOOKS[theme], t = DRAWING_TEXTS[locale];
  const mm = (x: number): string => drawingNumber(String(Math.round(x * 10) / 10).replace('.', ','), locale);
  const L = sheet.length, W = sheet.width, parts = new Map(model.parts.map((p) => [p.id, p]));
  const material = model.materials.find((m) => m.id === plan.materialId);
  /* un pixel de pe ecran, in mm de placa; literele de 11 px */
  const px = (L * 1.06) / Math.max(200, widthPx), size = 11 * px, small = 9 * px, pad = 20 * px;
  const flip = (y: number, h = 0): number => W - y - h;
  const out: string[] = [];
  const box = (x: number, y: number, l: number, w: number, fill: string, stroke: string, thick: number, dash = ''): string =>
    `<rect x="${n(x)}" y="${n(flip(y, w))}" width="${n(l)}" height="${n(w)}" fill="${fill}" stroke="${stroke}" stroke-width="${n(thick * px)}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
  const label = (x: number, y: number, text: string, fontSize: number, fill: string, turned = false, bold = false): string =>
    `<text x="${n(x)}" y="${n(y)}" font-size="${n(fontSize)}" fill="${fill}" text-anchor="middle" dominant-baseline="central"${bold ? ' font-weight="600"' : ''}${turned ? ` transform="rotate(-90 ${n(x)} ${n(y)})"` : ''}>${esc(text)}</text>`;
  /* unde sta scris ceva, rand cu rand: numerele taieturilor ocolesc codurile si cotele */
  const words: { x: number; y: number; w: number; h: number }[] = [];
  /* una sau doua randuri in mijlocul unui dreptunghi: drept, intors, mai mic; daca nu incape, nimic (ramane <title>) */
  const inside = (x: number, y: number, l: number, w: number, lines: string[], fill: string, sub: string): string => {
    for (const k of [1, 0.8, 0.62]) {
      for (const count of lines.length > 1 ? [lines.length, 1] : [1]) {
        const use = lines.slice(0, count), f = size * k, long = Math.max(...use.map((t) => textWidth(t, f))) + f * 0.6, tall = f * (1.25 * count + 0.3);
        const cx = x + l / 2, cy = flip(y, w) + w / 2, step = f * 1.2;
        const straight = long <= l && tall <= w;
        if (straight || (long <= w && tall <= l)) use.forEach((t, i) => {
          const g = i ? f * 0.88 : f, at = (i - (count - 1) / 2) * step, half = inkWidth(t, g) / 2;
          words.push(straight ? { x: cx, y: cy + at, w: half, h: g * 0.38 } : { x: cx + at, y: cy, w: g * 0.38, h: half });
        });
        if (straight) return use.map((t, i) => label(cx, cy + (i - (count - 1) / 2) * step, t, i ? f * 0.88 : f, i ? sub : fill, false, i === 0)).join('');
        if (long <= w && tall <= l) return use.map((t, i) => label(cx + (i - (count - 1) / 2) * step, cy, t, i ? f * 0.88 : f, i ? sub : fill, true, i === 0)).join('');
      }
    }
    return '';
  };

  out.push(box(0, 0, L, W, c.sheet, c.line, 1.4));
  for (const o of sheet.offcuts) {
    out.push(`<g data-offcut="1"><title>${esc(t.offcutTitle(`${mm(o.l)} × ${mm(o.w)}`))}</title>${box(o.x, o.y, o.l, o.w, c.offcut, c.pieceLine, 0.8, `${n(5 * px)} ${n(4 * px)}`)}${inside(o.x, o.y, o.l, o.w, [t.offcut(`${mm(o.l)} × ${mm(o.w)}`)], c.soft, c.soft)}</g>`);
  }
  for (const p of sheet.pieces) {
    const part = parts.get(p.partId), on = p.partId === highlightPartId, cut = `${mm(p.l)} × ${mm(p.w)}`;
    const name = part ? options.partNames?.(part.id, part.name) ?? part.name : '';
    const title = `${p.partId} ${name} · ${cut} mm${p.rotated ? ` · ${t.turned}` : ''}`;
    out.push(`<g data-part="${esc(p.partId)}"><title>${esc(title)}</title>${box(p.x, p.y, p.l, p.w, on ? c.mark : c.piece, on ? c.markText : c.pieceLine, on ? 2 : 1)}${inside(p.x, p.y, p.l, p.w, [p.partId, cut], on ? c.markText : c.text, on ? c.markText : c.soft)}</g>`);
  }
  if (showCuts) {
    let k = 0;
    const lines: string[] = [], marks: string[] = [], placed: { x: number; y: number; r: number }[] = [];
    /* numarul sta la inceputul taieturii lui; cand acolo e deja altul sau un cod de piesa, aluneca de-a lungul ei pana la primul loc
       curat. Pe fasiile inguste nu e niciunul: atunci, dupa ce si-au gasit locul celelalte, sta alaturi, legat de taietura lui cu o
       linie subtire, ori e scris mai mic */
    type Spot = { at: [number, number]; r: number; from?: [number, number] };
    const spot = (first: (r: number) => [number, number], step: [number, number], room: (r: number) => number, full: number, long: number): { own?: Spot; other: () => Spot } => {
      const along = (r: number): [number, number][] => Array.from({ length: Math.max(1, Math.floor(Math.max(0, room(r)) / (r / 2)) + 1) }, (_, i) => [first(r)[0] + step[0] * i * (r / 2), first(r)[1] + step[1] * i * (r / 2)]);
      const gap = ([x, y]: [number, number], r: number): number => Math.min(...placed.map((p) => Math.hypot(p.x - x, p.y - y) - p.r - r));
      const covers = ([x, y]: [number, number], r: number): boolean => words.some((t) => Math.hypot(Math.max(0, Math.abs(t.x - x) - t.w), Math.max(0, Math.abs(t.y - y) - t.h)) < r);
      const clean = (at: [number, number], r: number): boolean => gap(at, r) >= 0.1 * r && !covers(at, r);
      const onCut = (r: number): Spot | undefined => { const at = along(r).find((p) => clean(p, r)); return at && { at, r }; };
      const beside = (r: number, near: number, far: number): Spot | undefined => {
        const all = along(r), ends = [all[0], all[Math.floor(all.length / 2)], all[all.length - 1]];
        for (let d = near; d <= far; d += 0.25) for (const from of ends) for (let turn = 0; turn < 24; turn += 1) {
          const at: [number, number] = [from[0] + Math.cos((turn * Math.PI) / 12) * d * r, from[1] + Math.sin((turn * Math.PI) / 12) * d * r];
          if (at[0] >= r && at[0] <= L - r && at[1] >= r && at[1] <= W - r && clean(at, r)) return { at, r, from };
        }
        return undefined;
      };
      /* cercul intreg nu iese din fasia lui: pe una mai ingusta ar lua locul numarului vecin */
      const less = full * 0.68, own = onCut(long >= 2 * full ? full : less);
      const crowded = (): Spot => { const all = along(less); return { at: all.find((at) => gap(at, less) >= 0) ?? all.reduce((best, at) => (gap(at, less) > gap(best, less) ? at : best)), r: less }; };
      return { own, other: () => beside(full, 1.25, 2.5) ?? onCut(less) ?? beside(less, 1.25, 24) ?? crowded() };
    };
    const put = (number: number, full: number, { at, r, from }: Spot): void => {
      placed.push({ x: at[0], y: at[1], r });
      if (from) lines.push(`<path data-to="${number}" d="M${n(from[0])} ${n(from[1])}L${n(at[0])} ${n(at[1])}" stroke="${c.cut}" stroke-width="${n(0.7 * px)}"/><path d="M${n(from[0])} ${n(from[1])}h0" stroke="${c.cut}" stroke-width="${n(3.4 * px)}" stroke-linecap="round"/>`);
      marks[number - 1] = `<circle cx="${n(at[0])}" cy="${n(at[1])}" r="${n(r)}" fill="${c.cut}"/>${label(at[0], at[1], String(number), small * (r / full), c.markText, false, true)}`;
    };
    const later: (() => void)[] = [];
    for (const cut of sheet.cuts) {
      const thick = cut.stage === 0 ? 0.8 : cut.stage === 1 ? 2 : cut.stage === 2 ? 1.4 : 1;
      const [x1, y1, x2, y2] = cut.axis === 'X' ? [cut.from, flip(cut.at), cut.to, flip(cut.at)] : [cut.at, flip(cut.from), cut.at, flip(cut.to)];
      lines.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${c.cut}" stroke-width="${n(thick * px)}"${cut.stage === 0 ? ` stroke-dasharray="${n(3 * px)} ${n(3 * px)}"` : ''}/>`);
      /* dreptarea marginii nu primeste numar: se face la fiecare fasie */
      if (cut.stage === 0) continue;
      k += 1;
      const number = k, r = (k > 99 ? 10 : 8) * px, long = cut.to - cut.from;
      const place = cut.axis === 'X' ? spot((ring) => [cut.from + (cut.stage === 1 ? -ring * 0.2 : ring * 1.1), y1], [1, 0], (ring) => long - ring * 1.1, r, long)
        : spot((ring) => [cut.at, y1 - ring * 1.1], [0, -1], (ring) => long - ring * 2.1, r, long);
      if (place.own) put(number, r, place.own);
      else later.push(() => put(number, r, place.other()));
    }
    for (const rest of later) rest();
    out.push(`<g data-cuts="1" pointer-events="none">${lines.join('')}${marks.join('')}</g>`);
  }
  /* sageata fibrei e desenata: fontul documentelor nu are semnul „→” */
  const under = `${mm(L)} mm${material?.grain ? ` · ${t.sheetGrain}` : ''}`, ay = W + pad * 0.62, ax = L / 2 + textWidth(under, size) / 2 + 5 * px;
  out.push(label(L / 2, ay, under, size, c.soft), label(-pad * 0.62, W / 2, `${mm(W)} mm`, size, c.soft, true));
  if (material?.grain) out.push(`<path d="M${n(ax)} ${n(ay)}h${n(22 * px)}m${n(-6 * px)} ${n(-4 * px)}l${n(6 * px)} ${n(4 * px)}l${n(-6 * px)} ${n(4 * px)}" fill="none" stroke="${c.soft}" stroke-width="${n(1.2 * px)}"/>`);
  const vb = [-pad * 1.2, -pad * 0.5, L + pad * 1.7, W + pad * 1.7].map(n).join(' ');
  const aria = t.sheetTitle(sheet.index, material?.name ?? '', sheet.pieces.length, Math.round(sheet.usage * 100));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="${esc(aria)}" font-family="inherit" preserveAspectRatio="xMidYMid meet">${out.join('')}</svg>`;
}
