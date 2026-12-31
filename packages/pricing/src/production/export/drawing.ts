/* Productie: desenul unei piese, pentru ecran si pentru tipar. Placa e desenata exact cum sta pe masa utilajului (CncProgram):
   vazuta de sus, originea jos in stanga, X spre dreapta, Y in sus. Aici nu se oglindeste nimic: doar scara, iar Y-ul se intoarce
   pentru ecran prin scadere (niciodata cu scale(1, -1)). Cuvintele FATA / SUS… vin din locul piesei in corp (faceSides).

   Functii pure: aceleasi date dau acelasi text. Numele sunt scrise de oameni, deci orice text trece prin svgText. */
import { clean } from '../geometry';
import { faceSides, programPartEdges, programsFor, type CncProgram, type ProgramOptions, type SideDrill, type TableEdge, type VerticalDrill, type WorldSide } from '../programs';
import type { ConstructionRules } from '../../v2/construction';
import { bandSize, DRAWING_TEXTS, drawingNumber, isOwn, purposeWord, type DrawingLocale, type DrawingTexts } from './drawing-texts';
import { HOLE_PURPOSES, type BoardKind, type EdgeBand, type HolePurpose, type ProductionModel, type ProductionPart } from '../types';

/* ------------------------------ comune desenelor ------------------------------ */
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/* text sigur in SVG (continut si atribute): ce nu e voie in XML dispare, semnele speciale devin entitati */
export function svgText(text: string): string {
  let out = '';
  for (const c of String(text ?? '')) {
    const code = c.codePointAt(0) as number;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) out += ' ';
    else if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) continue;      // intorc ordinea literelor
    else if ((code >= 0xd800 && code <= 0xdfff) || (code & 0xfffe) === 0xfffe) out += '\ufffd';
    else out += ENTITIES[c] ?? c;
  }
  return out;
}
/* coordonata in SVG */
export const px = (x: number): string => {
  if (!Number.isFinite(x)) throw new Error('desen: coordonata nevalida');
  return String(clean(x, 2));
};
/* cota scrisa pentru oameni: virgula la zecimale */
export const mm = (x: number): string => px(x).replace('.', ',');

export type DrawingTheme = 'screen' | 'print';
export interface DrawingPalette { ink: string; muted: string; line: string; accent: string; board: string; soft: string; inverse: string }
/* pe ecran culorile aplicatiei (triplete HSL in variabile, cu rezerva), la tipar doar negru si gri */
export function drawingPalette(theme: DrawingTheme): DrawingPalette {
  if (theme === 'print') return { ink: '#000', muted: '#444', line: '#aaa', accent: '#000', board: '#f6f6f6', soft: '#d4d4d4', inverse: '#fff' };
  return {
    ink: 'hsl(var(--foreground, 30 13% 9%))', muted: 'hsl(var(--muted-foreground, 35 9% 39%))', line: 'hsl(var(--muted-foreground, 35 9% 39%) / 0.45)',
    accent: 'hsl(var(--walnut, 23 45% 36%))', board: 'hsl(var(--walnut, 23 45% 36%) / 0.07)', soft: 'hsl(var(--walnut, 23 45% 36%) / 0.28)',
    inverse: 'hsl(var(--background, 0 0% 100%))',
  };
}
export const SVG_FONT = 'Inter, Arial, Helvetica, sans-serif';

/* latimea unui text, acoperitor: fontul adevarat nu se stie aici */
const charWidth = (c: string): number => (c >= '0' && c <= '9' ? 0.62 : " .,;:'!|()[]/-·ilIjtfr".includes(c) ? 0.36 : 'mwMW@%—'.includes(c) ? 0.92 : c === c.toLowerCase() ? 0.58 : 0.74);
/* literele obisnuite (cu diacritice), socotite o singura data */
const CHAR_WIDTHS = Float64Array.from({ length: 0x250 }, (_, i) => charWidth(String.fromCharCode(i)));
/* adauga la `sum` latimile literelor din text, una cate una */
function addWidths(sum: number, text: string): number {
  let w = sum;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x250) { w += CHAR_WIDTHS[code]; continue; }
    const c = String.fromCodePoint(text.codePointAt(i) as number);
    w += charWidth(c);
    i += c.length - 1;
  }
  return w;
}
export const textWidth = (text: string, size: number): number => addWidths(0, text) * size;
export function fitText(text: string, size: number, max: number): string {
  if (textWidth(text, size) <= max) return text;
  const chars = [...text];
  while (chars.length && textWidth(`${chars.join('')}…`, size) > max) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}
/* `tail` ramane pe acelasi rand cu ultimul cuvant; un cuvant mai lung decat randul se rupe la capatul randului */
export function wrapText(text: string, size: number, max: number, tail = ''): string[] {
  const rows: string[] = [], words = text.split(' ');
  words[words.length - 1] += tail;
  let row = '', wide = 0;                    // `wide` = latimea randului, inainte de marimea literei
  for (const word of words) {
    const longer = row ? addWidths(wide, ` ${word}`) : 0;
    if (row && longer * size <= max) { row = `${row} ${word}`; wide = longer; } else { if (row) rows.push(row); row = word; wide = addWidths(0, word); }
    while (wide * size > max) {
      const chars = [...row];
      let n = 1;
      while (n < chars.length && textWidth(chars.slice(0, n + 1).join(''), size) <= max) n += 1;
      if (n < 2) break;
      rows.push(chars.slice(0, n).join(''));
      row = chars.slice(n).join('');
      wide = addWidths(0, row);
    }
  }
  return row ? [...rows, row] : rows;
}

export interface TextOptions { fill: string; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; turn?: boolean }
/* y = mijlocul randului (fara dominant-baseline, pe care nu toate programele il stiu) */
export function textAt(x: number, y: number, text: string, size: number, o: TextOptions): string {
  const base = o.turn ? `x="${px(x + size * 0.35)}" y="${px(y)}" transform="rotate(-90 ${px(x + size * 0.35)} ${px(y)})"` : `x="${px(x)}" y="${px(y + size * 0.35)}"`;
  return `<text ${base} font-size="${px(size)}"${o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''}${o.bold ? ' font-weight="700"' : ''} fill="${o.fill}">${svgText(text)}</text>`;
}
export const lineAt = (x1: number, y1: number, x2: number, y2: number, stroke: string, width: number, dash = ''): string =>
  `<line x1="${px(x1)}" y1="${px(y1)}" x2="${px(x2)}" y2="${px(y2)}" stroke="${stroke}" stroke-width="${px(width)}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;

/* asaza etichetele de pe o linie: in ordinea lor, la cel putin `gap` una de alta, cat mai aproape de locul dorit (abaterea
   patratica minima), intre min si max. null = nu incap */
export function spreadLabels(wanted: number[], gap: number, min: number, max: number): number[] | null {
  const n = wanted.length;
  if (!n) return [];
  const top = max - (n - 1) * gap;
  if (top < min - 1e-9) return null;
  const order = wanted.map((_, i) => i).sort((a, b) => wanted[a] - wanted[b] || a - b);
  const blocks: { sum: number; n: number }[] = [];
  order.forEach((k, i) => {
    let b = { sum: wanted[k] - i * gap, n: 1 };
    for (let last = blocks[blocks.length - 1]; last && last.sum / last.n > b.sum / b.n; last = blocks[blocks.length - 1]) { blocks.pop(); b = { sum: last.sum + b.sum, n: last.n + b.n }; }
    blocks.push(b);
  });
  const out = new Array<number>(n);
  let i = 0;
  for (const b of blocks) {
    const at = Math.min(Math.max(b.sum / b.n, min), Math.max(top, min));
    for (let k = 0; k < b.n; k++, i++) out[order[i]] = at + i * gap;
  }
  return out;
}

/* ------------------------------ tabelul gaurilor ------------------------------ */
/* de unde se da gaura, PE DESEN (nu in corp): de sus, sau dintr-o muchie a desenului */
export type HoleTableFace = 'SUS' | 'STANGA' | 'DREAPTA' | 'MUCHIE_JOS' | 'MUCHIE_SUS';
export interface HoleRow {
  mark: string;                // A, B, C… acelasi semn pe desen si in tabel
  purpose: HolePurpose;
  d: number;
  depth: number;
  through: boolean;
  face: HoleTableFace;
  /* data de dedesubt: masina care face ambele fete dintr-o trecere; X si Y raman cele ale desenului */
  below?: true;
  points: { x: number; y: number; z?: number }[];   // z = doar la gaurile din muchii, de la fata de jos a placii
}
const HOLE_FACES: HoleTableFace[] = ['SUS', 'STANGA', 'DREAPTA', 'MUCHIE_JOS', 'MUCHIE_SUS'];
const FACE_OF_EDGE: Record<TableEdge, HoleTableFace> = { LEFT: 'STANGA', RIGHT: 'DREAPTA', BOTTOM: 'MUCHIE_JOS', TOP: 'MUCHIE_SUS' };
const faceOf = (h: VerticalDrill | SideDrill): HoleTableFace => ('edge' in h ? FACE_OF_EDGE[h.edge] : 'SUS');
const isBelow = (h: VerticalDrill | SideDrill): boolean => 'below' in h && !!h.below;
const holeKey = (h: VerticalDrill | SideDrill): string => [faceOf(h), h.purpose, h.d, h.depth, 'through' in h && h.through, isBelow(h)].join('|');
const markAt = (i: number): string => (i < 26 ? '' : markAt(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/* gaurile la fel (acelasi rost, diametru, adancime si aceeasi parte) intr-un singur rand */
export function holeTable(program: CncProgram): HoleRow[] {
  const rows = new Map<string, HoleRow>();
  for (const h of [...program.drills, ...program.sideDrills]) {
    const key = holeKey(h);
    let row = rows.get(key);
    if (!row) { row = { mark: '', purpose: h.purpose, d: h.d, depth: h.depth, through: 'through' in h && h.through, face: faceOf(h), ...(isBelow(h) ? { below: true as const } : {}), points: [] }; rows.set(key, row); }
    row.points.push('edge' in h ? { x: h.x, y: h.y, z: h.z } : { x: h.x, y: h.y });
  }
  const list = [...rows.values()].sort((a, b) => HOLE_FACES.indexOf(a.face) - HOLE_FACES.indexOf(b.face) || Number(!!a.below) - Number(!!b.below)
    || HOLE_PURPOSES.indexOf(a.purpose) - HOLE_PURPOSES.indexOf(b.purpose) || a.d - b.d || a.depth - b.depth || Number(a.through) - Number(b.through));
  return list.map((r, i) => ({ ...r, mark: markAt(i), points: r.points.sort((a, b) => a.x - b.x || a.y - b.y || (a.z ?? 0) - (b.z ?? 0)) }));
}

export const HOLE_PURPOSE_LABELS: Record<HolePurpose, string> = DRAWING_TEXTS.ro.purposes;
export const HOLE_FACE_LABELS: Record<HoleTableFace, string> = DRAWING_TEXTS.ro.faces;

/* coordonatele unui rand, adunate dupa cota comuna: „Y 37: X 64, 96, 480” */
export function holeCoordinates(row: HoleRow, locale: DrawingLocale = 'ro'): string[] {
  const n = (x: number) => drawingNumber(mm(x), locale);
  const group = (common: (p: HoleRow['points'][number]) => number, own: (p: HoleRow['points'][number]) => number): [number, number[]][] => {
    const m = new Map<number, number[]>();
    for (const p of row.points) { const k = common(p), g = m.get(k); if (g) g.push(own(p)); else m.set(k, [own(p)]); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, v.sort((a, b) => a - b)]);
  };
  const write = (groups: [number, number[]][], a: string, b: string) => groups.map(([k, v]) => `${a} ${n(k)}: ${b} ${v.map(n).join(', ')}`);
  if (row.face !== 'SUS') {
    const along = row.face === 'STANGA' || row.face === 'DREAPTA';
    return group((p) => p.z ?? 0, (p) => (along ? p.y : p.x)).map(([z, v]) => DRAWING_TEXTS[locale].fromBelow(along ? 'Y' : 'X', v.map(n).join(', '), n(z)));
  }
  const byY = group((p) => p.y, (p) => p.x), byX = group((p) => p.x, (p) => p.y);
  return byX.length < byY.length ? write(byX, 'X', 'Y') : write(byY, 'Y', 'X');
}

/* ------------------------------ cum sta piesa ------------------------------ */
const TABLE_EDGES: TableEdge[] = ['LEFT', 'RIGHT', 'BOTTOM', 'TOP'];
/* cuvantul fiecarei laturi a desenului, doar daca toate exemplarele piesei stau la fel in corp */
export function edgeWords(part: Pick<ProductionPart, 'frames'>, program: Pick<CncProgram, 'edges'>, locale: DrawingLocale = 'ro'): Partial<Record<TableEdge, string>> {
  const sides = part.frames.map(faceSides), out: Partial<Record<TableEdge, string>> = {};
  for (const e of TABLE_EDGES) {
    const id = program.edges[e], first = sides[0]?.[id];
    if (first && sides.every((s) => s[id] === first)) out[e] = DRAWING_TEXTS[locale].sides[first];
  }
  return out;
}

export const FRONT_KINDS: BoardKind[] = ['DOOR', 'SLIDING_DOOR', 'FLAP', 'DRAWER_FRONT', 'PULLOUT_FRONT', 'APPLIANCE_FRONT'];
/* piese fara „interior” si „exterior”: se spune incotro priveste fata cand piesa e montata */
const TWO_SIDED: BoardKind[] = ['SHELF', 'FIXED_SHELF', 'DIVIDER', 'TABLE_TOP', 'FURNITURE'];
/* care fata a piesei e in sus pe masa */
export function faceUpLabel(part: Pick<ProductionPart, 'kind' | 'frames'>, faceUp: 'A' | 'B', locale: DrawingLocale = 'ro'): string {
  const t = DRAWING_TEXTS[locale];
  if (FRONT_KINDS.includes(part.kind)) return faceUp === 'A' ? t.frontBack : t.frontFace;
  if (TWO_SIDED.includes(part.kind)) {
    const sides = part.frames.map((f) => faceSides(f)[faceUp]);
    if (sides.length && sides.every((s) => s === sides[0])) return t.between[sides[0]];
  }
  return faceUp === 'A' ? t.inside : t.outside;
}

/* perechea in oglinda din acelasi corp: latura cealalta, usa cu balamalele pe partea cealalta. Se gauresc diferit */
export function mirrorPairOf(model: Pick<ProductionModel, 'parts'>, part: ProductionPart): ProductionPart | null {
  const swap = (x?: string) => (x === 'LEFT' ? 'RIGHT' : x === 'RIGHT' ? 'LEFT' : null);
  const position = swap(part.position), hinge = swap(part.hinge);
  if (!position && !hinge) return null;
  return model.parts.find((p) => p.id !== part.id && p.cabinetId === part.cabinetId && p.kind === part.kind && p.materialId === part.materialId
    && p.length === part.length && p.width === part.width && p.thickness === part.thickness && (hinge ? p.hinge === hinge : p.position === position)) ?? null;
}
function handNote(part: ProductionPart, t: DrawingTexts, pairId?: string): string {
  const side = part.hinge ?? part.position;
  const what = part.hinge === 'LEFT' ? t.hand.HINGES_LEFT : part.hinge === 'RIGHT' ? t.hand.HINGES_RIGHT : part.hinge === 'TOP' ? t.hand.HINGES_TOP : side === 'LEFT' ? t.hand.PIECE_LEFT : side === 'RIGHT' ? t.hand.PIECE_RIGHT : '';
  if (pairId) return t.pair(what, pairId);
  return what && !FRONT_KINDS.includes(part.kind) ? t.notTheOther(what) : what && `${what}.`;
}

/* ------------------------------ semnele gaurilor ------------------------------ */
interface Glyph { shape: 'circle' | 'square' | 'diamond' | 'up' | 'down'; solid?: boolean; inner?: 'plus' | 'x' | 'dot' | 'ring' | 'slash'; min: number }
/* fiecare rost are alta forma, nu doar alta culoare; min = raza cea mai mica, ca semnul sa se vada si pe o latura de 2 m */
const GLYPHS: Record<HolePurpose, Glyph> = {
  CAM: { shape: 'circle', inner: 'plus', min: 4.6 }, CAM_BOLT_FACE: { shape: 'circle', inner: 'dot', min: 3.8 }, CAM_BOLT_EDGE: { shape: 'circle', inner: 'dot', min: 3.8 },
  CONFIRMAT_FACE: { shape: 'circle', inner: 'x', min: 4.2 }, CONFIRMAT_EDGE: { shape: 'circle', inner: 'x', min: 4.2 },
  DOWEL_FACE: { shape: 'circle', solid: true, min: 3.4 }, DOWEL_EDGE: { shape: 'circle', solid: true, min: 3.4 },
  SHELF_PIN: { shape: 'circle', min: 2.8 }, HINGE_CUP: { shape: 'circle', inner: 'ring', min: 6 }, HINGE_SCREW: { shape: 'up', solid: true, min: 3.2 }, HINGE_PLATE: { shape: 'square', min: 3.2 },
  RUNNER: { shape: 'square', solid: true, min: 3 }, HANDLE: { shape: 'diamond', min: 4.2 }, RAIL: { shape: 'up', min: 4 }, LEG: { shape: 'diamond', solid: true, min: 3.8 },
  LIFT: { shape: 'down', min: 4 }, HANGER: { shape: 'down', solid: true, min: 3.6 }, OTHER: { shape: 'circle', inner: 'slash', min: 3.8 },
  SEEN_CUP: { shape: 'square', inner: 'plus', min: 4.6 }, SEEN_SCREW: { shape: 'square', inner: 'slash', min: 3.8 }, RAFIX_HOUSING: { shape: 'square', inner: 'x', min: 4.6 }, RAFIX_BOLT: { shape: 'square', inner: 'dot', min: 3.8 },
  MARK: { shape: 'down', inner: 'dot', min: 3.4 },
};
const POLYGONS: Record<'square' | 'diamond' | 'up' | 'down', [number, number][]> = {
  square: [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]], diamond: [[0, -1.2], [1.2, 0], [0, 1.2], [-1.2, 0]],
  up: [[0, -1.15], [1.1, 0.85], [-1.1, 0.85]], down: [[0, 1.15], [1.1, -0.85], [-1.1, -0.85]],
};
function glyphSvg(purpose: HolePurpose, x: number, y: number, realR: number, through: boolean, color: string, soft: string, below = false): string {
  const g = GLYPHS[purpose], r = g.shape === 'circle' ? Math.max(realR, g.min) : g.min;
  const stroke = `stroke="${color}" stroke-width="1.1"`;
  let s = `<circle cx="${px(x)}" cy="${px(y)}" r="${px(realR)}" fill="none" stroke="${color}" stroke-width="0.6"/>`;     // marimea adevarata
  if (g.shape === 'circle') s += `<circle cx="${px(x)}" cy="${px(y)}" r="${px(r)}" fill="${g.solid ? color : g.inner === 'plus' ? soft : 'none'}" ${stroke}/>`;
  else s += `<path d="M${POLYGONS[g.shape].map(([a, b]) => `${px(x + a * r)} ${px(y + b * r)}`).join('L')}Z" fill="${g.solid ? color : 'none'}" ${stroke}/>`;
  const ray = (a: number, b: number) => `M${px(x - a * r)} ${px(y - b * r)}L${px(x + a * r)} ${px(y + b * r)}`;
  if (g.inner === 'plus') s += `<path d="${ray(0.62, 0)}${ray(0, 0.62)}" ${stroke}/>`;
  if (g.inner === 'x') s += `<path d="${ray(0.68, 0.68)}${ray(0.68, -0.68)}" ${stroke}/>`;
  if (g.inner === 'slash') s += `<path d="${ray(0.68, -0.68)}" ${stroke}/>`;
  if (g.inner === 'dot') s += `<circle cx="${px(x)}" cy="${px(y)}" r="${px(r * 0.42)}" fill="${color}"/>`;
  if (g.inner === 'ring') s += `<circle cx="${px(x)}" cy="${px(y)}" r="${px(r * 0.72)}" fill="none" stroke="${color}" stroke-width="0.7"/><path d="${ray(1.25, 0)}${ray(0, 1.25)}" stroke="${color}" stroke-width="0.7"/>`;
  if (through || below) s += `<circle cx="${px(x)}" cy="${px(y)}" r="${px(r * (g.shape === 'circle' ? 1 : 1.2) + 2.4)}" fill="none" stroke="${color}" stroke-width="0.8"${below ? ' stroke-dasharray="2 1.6"' : ''}/>`;
  return s;
}
/* gaura din muchie: canalul vazut prin placa (contur intrerupt), de la muchie in jos pe adancime. ax = linia de centru */
function channelSvg(purpose: HolePurpose, x0: number, y0: number, x1: number, y1: number, width: number, color: string, soft: string): string {
  const h = Math.max(width, 3.2) / 2, flat = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
  const left = Math.min(x0, x1) - (flat ? 0 : h), top = Math.min(y0, y1) - (flat ? h : 0), w = flat ? Math.abs(x1 - x0) : 2 * h, t = flat ? 2 * h : Math.abs(y1 - y0);
  const dowel = purpose === 'DOWEL_EDGE', screw = purpose === 'CONFIRMAT_EDGE';
  let s = `<rect x="${px(left)}" y="${px(top)}" width="${px(w)}" height="${px(t)}" fill="${dowel ? soft : 'none'}" stroke="${color}" stroke-width="0.9"${dowel ? '' : ' stroke-dasharray="3 1.6"'}/>`;
  if (screw) {
    const n = Math.max(2, Math.round((flat ? w : t) / 4)), points: string[] = [];
    for (let i = 0; i <= n; i++) { const k = i / n, side = i % 2 ? h : -h; points.push(flat ? `${px(left + w * k)} ${px(y0 + side)}` : `${px(x0 + side)} ${px(top + t * k)}`); }
    s += `<path d="M${points.join('L')}" fill="none" stroke="${color}" stroke-width="0.7"/>`;
  } else if (!dowel) s += lineAt(x0, y0, x1, y1, color, 0.7);
  return s;
}
/** semnul unui rand din tabelul gaurilor, singur: pe fisele tiparite tabelul e scris sub desen, cu aceleasi semne ca pe placa */
export function holeSymbolSvg(row: Pick<HoleRow, 'face' | 'purpose' | 'through' | 'below'> | 'GROOVE', theme: DrawingTheme = 'screen'): string {
  const c = drawingPalette(theme), W = 26, H = 20, y = H / 2;
  const sign = row === 'GROOVE' ? `<rect x="4" y="${y - 3}" width="18" height="6" fill="${c.soft}" stroke="${c.ink}" stroke-width="0.8"/>`
    : row.face === 'SUS' ? glyphSvg(row.purpose, W / 2, y, GLYPHS[row.purpose].min, row.through, c.ink, c.soft, row.below) : channelSvg(row.purpose, 4, y, W - 4, y, 6, c.ink, c.soft);
  return `<svg class="sign" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${sign}</svg>`;
}

/* ------------------------------ desenul ------------------------------ */
export interface DrawingOptions {
  widthPx?: number;            // latimea desenului (implicit 900); literele au marime fixa, deci pentru A4 se cere 700
  theme?: DrawingTheme;
  showHoleTable?: boolean;     // implicit da
  /* fiecare rand al tabelului isi gaseste litera pe desen, si pe o placa mica: la gaurile din muchie sta afara, in dreptul lor, acolo
     unde intra burghiul. Implicit nu: litera care nu are loc langa gaura ei lipseste, iar randul se recunoaste dupa semn */
  everyMark?: boolean;
  highlight?: { jointId?: string; purpose?: HolePurpose };
  idPrefix?: string;           // cu el desenul are titlu cu id propriu (mai multe desene in aceeasi pagina)
  /* inaltimea cea mai mare a placii pe desen, px (implicit 560) */
  maxBoardPx?: number;
  /* piesa pereche, in oglinda (mirrorPairOf) */
  pairId?: string;
  locale?: DrawingLocale;      // implicit romana
  partName?: string;           // numele piesei in limba paginii
  /* regulile de constructie ale firmei: de aici vine grosimea adevarata a cantului (ProductionResult.construction) */
  construction?: ConstructionRules | null;
  /* cum sta placa la masina firmei; conteaza doar la piesa fara program, ca desenul ei sa stea ca eticheta */
  files?: Pick<ProgramOptions, 'onePass' | 'minLengthMm'>;
}
interface Box { x: number; y: number; w: number; h: number }
const hits = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const PAD = 12;

/* fara program (piesa fara gauri): aceeasi asezare ca la programsFor. Daca piesa are totusi gauri, se deseneaza partea 1 a ei */
function programOf(part: ProductionPart, program: CncProgram | null, files: DrawingOptions['files']): CncProgram {
  if (program) return program;
  const lying: ProgramOptions = { onePass: files?.onePass, minLengthMm: files?.minLengthMm }, own = programsFor(part, lying);
  if (own.length) return own[0];
  const [blank] = programsFor({ ...part, ops: [{ kind: 'HOLE', face: 'A', p: 0, q: 0, d: 1, depth: 1, purpose: 'OTHER' }] }, lying);
  return { ...blank, drills: [], sideDrills: [], grooves: [] };
}

interface Ordinate { value: number; text: string; reach: number }     // reach = pana unde merge linia ajutatoare (mm)
function ordinates(points: { at: number; reach: number }[], write: (x: number) => string): Ordinate[] {
  const m = new Map<string, Ordinate>();
  for (const { at, reach } of [{ at: 0, reach: 0 }, ...points]) {
    const text = write(at), o = m.get(text);
    if (o) o.reach = Math.max(o.reach, reach); else m.set(text, { value: at, text, reach });
  }
  return [...m.values()].sort((a, b) => a.value - b.value);
}
interface PlacedOrdinates { items: Ordinate[]; at: number[]; size: number; skipped: number }
function placeOrdinates(items: Ordinate[], toPx: (v: number) => number, min: number, max: number): PlacedOrdinates {
  for (const size of [10, 9, 8]) {
    const at = spreadLabels(items.map((o) => toPx(o.value)), size + 2, min, max);
    if (at) return { items, at, size, skipped: 0 };
  }
  /* nici cu litere mici nu incap: raman la pas egal, prima si ultima mereu; toate cotele sunt in tabel */
  const room = Math.max(2, Math.floor((max - min) / 10) + 1), kept = Array.from({ length: room }, (_, k) => items[Math.round((k * (items.length - 1)) / (room - 1))]);
  return { items: kept, at: spreadLabels(kept.map((o) => toPx(o.value)), 10, min, Math.max(max, min + 10 * (room - 1))) as number[], size: 8, skipped: items.length - room };
}

export function partDrawingSvg(part: ProductionPart, program: CncProgram | null, options: DrawingOptions = {}): string {
  const locale = options.locale ?? 'ro', t = DRAWING_TEXTS[locale], name = options.partName ?? part.name;
  const n = (x: number) => drawingNumber(mm(x), locale);
  const own = isOwn(part), purposeOf = (r: Pick<HoleRow, 'purpose' | 'd'>) => purposeWord(r.purpose, r.d, own, locale);
  const bandWord = (b: Exclude<EdgeBand, ''>): string => { const size = bandSize(b, own, options.construction); return size === null ? t.bandKind[b] : t.band(n(size)); };
  const c = drawingPalette(options.theme ?? 'screen');
  const W = Math.max(360, Math.round(options.widthPx ?? 900));
  const p = programOf(part, program, options.files), lx = Math.max(1, p.lx), ly = Math.max(1, p.ly);
  const rows = holeTable(p), markOf = new Map<string, HoleRow>();
  for (const h of [...p.drills, ...p.sideDrills]) {
    const key = holeKey(h);
    if (!markOf.has(key)) markOf.set(key, rows.find((r) => r.purpose === h.purpose && r.d === h.d && r.depth === h.depth && r.face === faceOf(h) && r.through === ('through' in h && h.through) && !!r.below === isBelow(h)) as HoleRow);
  }
  const words = edgeWords(part, p, locale), bands = programPartEdges(p, part.edges), out: string[] = [];

  /* ---- antetul: piesa, cotele, fata de sus, atentionarile ---- */
  const up = t.up(faceUpLabel(part, p.faceUp, locale)), upText = `${up[0].toUpperCase()}${up.slice(1)}`;
  /* codul piesei si, cand firma isi numeste programele, numele celui de pe masa */
  const codes = part.program ? `${part.id} · ${p.name}` : part.id;
  const upWidth = textWidth(upText, 12) + 14, heading = `${codes} · ${name}`, room = W - 2 * PAD - upWidth - 12;
  /* pe un desen ingust, un nume lung isi pastreaza randul, iar unul si mai lung trece pe al doilea: la capat scrie prin ce difera doua
     piese. Caseta cu fata de sus coboara sub el */
  const below = W < 640 && textWidth(heading, 16) > room, upX = below ? PAD : W - PAD - upWidth;
  let y = PAD + 9;
  const headRows = below ? wrapText(heading, 16, W - 2 * PAD) : [fitText(heading, 16, room)];
  headRows.forEach((row, i) => out.push(textAt(PAD, y + i * 19, row, 16, { fill: c.ink, bold: true })));
  if (below) y += (headRows.length - 1) * 19 + 23;
  out.push(`<rect x="${px(upX)}" y="${px(y - 10)}" width="${px(upWidth)}" height="20" rx="3" fill="none" stroke="${c.ink}" stroke-width="1"/>`, textAt(upX + upWidth / 2, y, upText, 12, { fill: c.ink, anchor: 'middle', bold: true }));
  y += 19;
  const finished = t.finished(`${n(part.length)} × ${n(part.width)} × ${n(part.thickness)}`);
  const cut = part.cutLength !== part.length || part.cutWidth !== part.width ? t.toCut(`${n(part.cutLength)} × ${n(part.cutWidth)}`) : '';
  /* numarul de bucati nu se rupe de cuvantul dinainte: fisele tiparite il cauta in text cand unesc desenele la fel */
  const facts = [finished, cut, part.materialName].filter(Boolean).join(' · ');
  for (const row of wrapText(facts, 11, W - 2 * PAD, ` · ${t.pieces(part.quantity)}`)) { out.push(textAt(PAD, y, row, 11, { fill: c.muted })); y += 15; }
  const notes: string[] = [];
  const over = t.over[p.flip === 'LONG' ? 'LONG' : 'SHORT'];
  if (p.sides === 2 && p.side === 1) notes.push(t.sideOne(over));
  if (p.side === 2) notes.push(t.sideTwo(over));
  if (p.drills.some((h) => h.below) || p.grooves.some((g) => g.below)) notes.push(t.onePass);
  const finishedX = p.rotated ? part.width : part.length, finishedY = p.rotated ? part.length : part.width;
  if (p.lx !== finishedX || p.ly !== finishedY) notes.push(t.beforeBanding(`${n(p.lx)} × ${n(p.ly)}`));
  const hand = handNote(part, t, options.pairId);
  if (hand) notes.push(hand);
  if (part.frames.length > 1 && TABLE_EDGES.some((e) => !words[e])) notes.push(t.manyPlaces(part.frames.length));
  if (!rows.length && !p.grooves.length) notes.push(t.noHoles);
  for (const note of notes) for (const row of wrapText(note, 11, W - 2 * PAD)) { out.push(textAt(PAD, y, row, 11, { fill: c.ink, bold: true })); y += 15; }

  /* ---- cotele de la origine ---- */
  const flat = (e: TableEdge) => e === 'TOP' || e === 'BOTTOM', inner = (v: number, whole: number) => v > 0.05 && v < whole - 0.05;
  const xs = ordinates([
    ...p.drills.map((h) => ({ at: h.x, reach: h.y })), ...p.sideDrills.filter((h) => flat(h.edge)).map((h) => ({ at: h.x, reach: h.edge === 'TOP' ? ly - h.depth : 0 })),
    ...p.grooves.flatMap((g) => (g.x0 === g.x1 ? [{ at: g.x0, reach: Math.min(g.y0, g.y1) }] : [g.x0, g.x1].filter((v) => inner(v, lx)).map((v) => ({ at: v, reach: g.y0 })))),
  ], n);
  const ys = ordinates([
    ...p.drills.map((h) => ({ at: h.y, reach: h.x })), ...p.sideDrills.filter((h) => !flat(h.edge)).map((h) => ({ at: h.y, reach: h.edge === 'RIGHT' ? lx - h.depth : 0 })),
    ...p.grooves.flatMap((g) => (g.y0 === g.y1 && g.x0 !== g.x1 ? [{ at: g.y0, reach: Math.min(g.x0, g.x1) }] : [g.y0, g.y1].filter((v) => inner(v, ly)).map((v) => ({ at: v, reach: g.x0 })))),
  ], n);
  const wide = (list: Ordinate[]) => Math.max(...list.map((o) => textWidth(o.text, 10)));

  /* ---- scara si locul placii ---- */
  const LEAD = 24, left = PAD + 18 + wide(ys) + 4 + LEAD, right = PAD + 18 + 28;
  const scale = Math.min((W - left - right) / lx, (options.maxBoardPx ?? 560) / ly, 2.2);
  const bw = lx * scale, bh = ly * scale, spill = Math.max(0, (ys.length - 1) * 10 - bh) / 2;
  const bx = left + Math.max(0, (W - left - right - bw) / 2), by = y + 4 + Math.max(48, spill + 8);
  const X = (v: number) => bx + v * scale, Y = (v: number) => by + (ly - v) * scale;
  const xo = placeOrdinates(xs, X, PAD + 6, W - PAD - 6), yo = placeOrdinates(ys, Y, by - spill, by + bh + spill);
  const drift = Math.max(...xo.items.map((o, i) => Math.abs(xo.at[i] - X(o.value))));
  const lead = LEAD + Math.min(30, drift * 0.4);

  out.push(`<rect data-board="1" x="${px(bx)}" y="${px(by)}" width="${px(bw)}" height="${px(bh)}" fill="${c.board}" stroke="${c.ink}" stroke-width="1.3"/>`);
  /* liniile ajutatoare si cotele */
  xo.items.forEach((o, i) => {
    const x = X(o.value), at = xo.at[i], y0 = by + bh + 8;
    if (o.reach > 0) out.push(lineAt(x, by + bh, x, Y(o.reach), c.line, 0.5));
    out.push(`<g data-ordinate="X"><path d="M${px(x)} ${px(y0)}V${px(y0 + 4)}L${px(at)} ${px(y0 + lead - 12)}V${px(y0 + lead - 8)}" fill="none" stroke="${c.muted}" stroke-width="0.6"/>${textAt(at, y0 + lead - 5, o.text, xo.size, { fill: c.ink, anchor: 'end', turn: true })}</g>`);
  });
  yo.items.forEach((o, i) => {
    const at = yo.at[i], v = Y(o.value), x0 = bx - 8;
    if (o.reach > 0) out.push(lineAt(bx, v, X(o.reach), v, c.line, 0.5));
    out.push(`<g data-ordinate="Y"><path d="M${px(x0)} ${px(v)}H${px(x0 - 3)}L${px(x0 - LEAD + 11)} ${px(at)}H${px(x0 - LEAD + 8)}" fill="none" stroke="${c.muted}" stroke-width="0.6"/>${textAt(x0 - LEAD + 5, at, o.text, yo.size, { fill: c.ink, anchor: 'end' })}</g>`);
  });

  /* cantul: linie subtire (0,4) sau groasa (2), in afara conturului */
  const bandLine = (e: TableEdge, b: EdgeBand): string => {
    if (!b) return '';
    const w = b === '2' ? 4 : 1.4, d = b === '2' ? 4.2 : 3.2;
    const [x1, y1, x2, y2] = e === 'LEFT' ? [bx - d, by, bx - d, by + bh] : e === 'RIGHT' ? [bx + bw + d, by, bx + bw + d, by + bh] : e === 'TOP' ? [bx, by - d, bx + bw, by - d] : [bx, by + bh + d, bx + bw, by + bh + d];
    return `<line data-band="${b}" data-edge="${e}" x1="${px(x1)}" y1="${px(y1)}" x2="${px(x2)}" y2="${px(y2)}" stroke="${c.accent}" stroke-width="${w}"/>`;
  };
  for (const e of TABLE_EDGES) out.push(bandLine(e, bands[e]));

  /* cotele intregi: sus lungimea pe masa, in dreapta latimea pe masa */
  const tick = (x: number, yy: number) => `M${px(x - 3)} ${px(yy + 3)}L${px(x + 3)} ${px(yy - 3)}`, dy = by - 15, dx = bx + bw + 17;
  out.push(lineAt(bx, dy, bx + bw, dy, c.ink, 0.8), lineAt(dx, by, dx, by + bh, c.ink, 0.8), `<path d="${tick(bx, dy)}${tick(bx + bw, dy)}${tick(dx, by)}${tick(dx, by + bh)}" stroke="${c.ink}" stroke-width="1.1"/>`);
  out.push(textAt(bx + bw / 2, dy - 8, n(p.lx), 12, { fill: c.ink, anchor: 'middle', bold: true }), textAt(dx + 9, by + bh / 2, n(p.ly), 12, { fill: c.ink, anchor: 'middle', bold: true, turn: true }));

  /* cum stau laturile in corp; muchia din FATA e cea mai usor de incurcat, deci are fond plin */
  const wordAt = (e: TableEdge, x: number, yy: number, turn: boolean): void => {
    const word = words[e] ?? '', edge = bands[e], band = edge ? bandWord(edge) : '';
    if (!word && !band) return;
    const w1 = word ? textWidth(word, 11) : 0, w2 = band ? textWidth(band, 10) : 0, start = x - (w1 + w2 + (word && band ? 12 : 0)) / 2, front = word === t.sides.FRONT;
    let s = front ? `<rect x="${px(start - 5)}" y="${px(yy - 8)}" width="${px(w1 + 10)}" height="16" rx="2" fill="${c.ink}"/>` : '';
    if (word) s += textAt(start + w1 / 2, yy, word, 11, { fill: front ? c.inverse : c.ink, anchor: 'middle', bold: true });
    if (band) s += textAt(start + (word ? w1 + 12 : 0), yy, band, 10, { fill: c.muted });
    out.push(`<g data-word="${e}"${turn ? ` transform="rotate(-90 ${px(x)} ${px(yy)})"` : ''}>${s}</g>`);
  };
  const underX = by + bh + 8 + lead - 5 + wide(xs) + 12;
  wordAt('TOP', bx + bw / 2, by - 40, false);
  wordAt('BOTTOM', bx + bw / 2, underX, false);
  wordAt('LEFT', bx - 8 - LEAD + 5 - wide(ys) - 13, by + bh / 2, true);
  wordAt('RIGHT', bx + bw + 44, by + bh / 2, true);

  /* originea si axele */
  const target = (x: number, yy: number) => `<circle cx="${px(x)}" cy="${px(yy)}" r="5" fill="${c.inverse}" stroke="${c.ink}" stroke-width="1"/><path d="M${px(x)} ${px(yy)}V${px(yy - 5)}A5 5 0 0 1 ${px(x + 5)} ${px(yy)}ZM${px(x)} ${px(yy)}V${px(yy + 5)}A5 5 0 0 1 ${px(x - 5)} ${px(yy)}Z" fill="${c.ink}"/>`;
  const arrow = (x1: number, y1: number, x2: number, y2: number, both = false): string => {
    const n = Math.hypot(x2 - x1, y2 - y1) || 1, u = (x2 - x1) / n, v = (y2 - y1) / n;
    const head = (x: number, yy: number, k: number) => `M${px(x - k * u * 6 - v * 3)} ${px(yy - k * v * 6 + u * 3)}L${px(x)} ${px(yy)}L${px(x - k * u * 6 + v * 3)} ${px(yy - k * v * 6 - u * 3)}`;
    return `<path d="M${px(x1)} ${px(y1)}L${px(x2)} ${px(y2)}${head(x2, y2, 1)}${both ? head(x1, y1, -1) : ''}" fill="none" stroke="${c.ink}" stroke-width="1.2"/>`;
  };
  out.push(arrow(bx + bw + 7, by + bh + 14, bx + bw + 25, by + bh + 14), textAt(bx + bw + 29, by + bh + 14, 'X', 11, { fill: c.ink, bold: true }));
  out.push(arrow(bx - 14, by - 7, bx - 14, by - 25), textAt(bx - 14, by - 32, 'Y', 11, { fill: c.ink, anchor: 'middle', bold: true }));

  /* ---- canale, gauri din muchii, gauri de sus ---- */
  const picked = options.highlight, chosen = !!picked && (picked.jointId !== undefined || picked.purpose !== undefined);
  const isPicked = (h: { purpose: HolePurpose; jointId?: string }) => chosen && (picked?.jointId === undefined || h.jointId === picked.jointId) && (picked?.purpose === undefined || h.purpose === picked.purpose);
  for (const g of p.grooves) {
    const h = g.width / 2, across = g.x0 === g.x1;
    const x0 = Math.min(g.x0, g.x1) - (across ? h : 0), x1 = Math.max(g.x0, g.x1) + (across ? h : 0), y0 = Math.min(g.y0, g.y1) - (across ? 0 : h), y1 = Math.max(g.y0, g.y1) + (across ? 0 : h);
    out.push(`<g data-groove="${g.purpose}"${chosen ? ' opacity="0.3"' : ''}><rect x="${px(X(x0))}" y="${px(Y(y1))}" width="${px((x1 - x0) * scale)}" height="${px((y1 - y0) * scale)}" fill="${c.soft}" stroke="${c.ink}" stroke-width="0.8"/></g>`);
  }
  const busy: Box[] = [];
  const holeGroup = (h: VerticalDrill | SideDrill, body: string, x: number, yy: number, r: number): string => {
    const row = markOf.get(holeKey(h)) as HoleRow, on = isPicked(h);
    const tip = `${row.mark}: ${purposeOf(h)}, Ø${n(h.d)}${row.through ? ` ${t.through}` : ` × ${n(h.depth)}`}${row.below ? `, ${t.below}` : ''}, ${row.face === 'STANGA' || row.face === 'DREAPTA' ? '' : `X ${n(h.x)} `}${row.face === 'MUCHIE_JOS' || row.face === 'MUCHIE_SUS' ? '' : `Y ${n(h.y)}`}`.trim();
    return `<g data-hole="${row.mark}" data-purpose="${h.purpose}"${h.jointId ? ` data-joint="${svgText(h.jointId)}"` : ''}${chosen && !on ? ' opacity="0.3"' : ''}><title>${svgText(tip)}</title>${on ? `<circle cx="${px(x)}" cy="${px(yy)}" r="${px(r + 4)}" fill="none" stroke="${c.accent}" stroke-width="2.4"/>` : ''}${body}</g>`;
  };
  /* locurile incercate pentru litera, de la cel mai bun: in jurul gaurii, sau langa canalul din muchie; apoi inca o data, mai departe */
  type Spots = (w: number, h: number, far: boolean) => [number, number][];
  const around = (x: number, yy: number, r: number): Spots => (w, h, far) => (far ? [12] : [0, 6]).flatMap((k): [number, number][] => {
    const d = r + k, e = d * 0.7;
    return [[x + d + 2, yy - h / 2], [x + e + 2, yy - e - h], [x + e + 2, yy + e], [x - d - 2 - w, yy - h / 2], [x - e - 2 - w, yy - e - h], [x - e - 2 - w, yy + e], [x - w / 2, yy - d - h - 1], [x - w / 2, yy + d + 1]];
  });
  const beside = (x0: number, y0: number, x1: number, y1: number, half: number): Spots => (w, h, far) => (far ? [13] : [1.5, 7]).flatMap((k) => [0.5, 0.25, 0.8].flatMap((m): [number, number][] => {
    const x = x0 + (x1 - x0) * m, yy = y0 + (y1 - y0) * m, d = half + k;
    /* pe o placa mare canalul e mai scurt decat litera: litera ramane in placa */
    const cx = Math.min(Math.max(x - w / 2, bx + 1), bx + bw - 1 - w), cy = Math.min(Math.max(yy - h / 2, by + 1), by + bh - 1 - h);
    return Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? [[cx, yy - d - h], [cx, yy + d]] : [[x + d, cy], [x - d - w, cy]];
  }));
  /* doar cu everyMark: intre placa si cotele ei, unde muchia nu are cant desenat */
  type Extra = (w: number, h: number) => [number, number][];
  const outside = (e: TableEdge, x: number, yy: number): Extra => (w, h) => (bands[e] ? [] : [0, -1.4, 1.4, -2.8, 2.8].map((s): [number, number] =>
    (e === 'LEFT' ? [bx - 1.3 - w, yy - h / 2 + s] : e === 'RIGHT' ? [bx + bw + 1.5, yy - h / 2 + s] : [x - w / 2 + s, e === 'TOP' ? by - 1.5 - h : by + bh + 1])));
  /* pentru litera care tot nu are loc: lipita de canal, la muchia in care intra gaura sau la mijlocul lui; apoi la capatul dinauntru
     si tot mai departe */
  const beyond = (x0: number, y0: number, x1: number, y1: number, half: number): Extra => (w, h) => {
    const flat = Math.abs(x1 - x0) >= Math.abs(y1 - y0), side = half + 1.2;
    const close = flat ? [x1 > x0 ? x0 + 1 : x0 - 1 - w, (x0 + x1 - w) / 2].flatMap((x): [number, number][] => [[x, y0 - side - h], [x, y0 + side]])
      : [y1 > y0 ? y0 + 1 : y0 - 1 - h, (y0 + y1 - h) / 2].flatMap((yy): [number, number][] => [[x0 + side, yy], [x0 - side - w, yy]]);
    return [...close, ...[2.5, 7, 12, 18, 25].flatMap((k) => [0, -5, 5, -10, 10].map((s): [number, number] => (flat ? [x1 > x0 ? x1 + k : x1 - k - w, y1 - h / 2 + s] : [x1 - w / 2 + s, y1 > y0 ? y1 + k : y1 - k - h])))];
  };
  const further = (x: number, yy: number, r: number): Extra => (w, h) => [18, 26, 36].flatMap((k) => [0, 1, 2, 3, 4, 5, 6, 7].map((i): [number, number] => [x + (r + k) * Math.cos((i * Math.PI) / 4) - w / 2, yy + (r + k) * Math.sin((i * Math.PI) / 4) - h / 2]));
  const tags: { mark: string; spots: Spots; outside?: Extra; extra: Extra; faded: boolean }[] = [];
  for (const h of p.sideDrills) {
    const [ex, ey] = h.edge === 'LEFT' ? [h.depth, h.y] : h.edge === 'RIGHT' ? [lx - h.depth, h.y] : h.edge === 'BOTTOM' ? [h.x, h.depth] : [h.x, ly - h.depth];
    const [mx, my] = h.edge === 'LEFT' ? [0, h.y] : h.edge === 'RIGHT' ? [lx, h.y] : h.edge === 'BOTTOM' ? [h.x, 0] : [h.x, ly];
    const half = Math.max(h.d * scale, 3.2) / 2, on = isPicked(h), color = on ? c.accent : c.ink, ring = on ? 10 : 0;
    const x0 = X(mx), y0 = Y(my), x1 = X(ex), y1 = Y(ey);
    out.push(holeGroup(h, channelSvg(h.purpose, x0, y0, x1, y1, h.d * scale, color, c.soft), (x0 + x1) / 2, (y0 + y1) / 2, 4));
    busy.push({ x: Math.min(x0, x1) - half, y: Math.min(y0, y1) - half, w: Math.abs(x1 - x0) + 2 * half, h: Math.abs(y1 - y0) + 2 * half }, { x: (x0 + x1) / 2 - ring, y: (y0 + y1) / 2 - ring, w: 2 * ring, h: 2 * ring });
    tags.push({ mark: (markOf.get(holeKey(h)) as HoleRow).mark, spots: beside(x0, y0, x1, y1, half), outside: outside(h.edge, x0, y0), extra: beyond(x0, y0, x1, y1, half), faded: chosen && !on });
  }
  for (const h of p.drills) {
    const x = X(h.x), yy = Y(h.y), real = (h.d / 2) * scale, on = isPicked(h), r = Math.max(real, GLYPHS[h.purpose].min) * (GLYPHS[h.purpose].inner === 'ring' ? 1.25 : 1) + (h.through || h.below ? 2.4 : 0);
    const own = r + (on ? 5 : 0);
    out.push(holeGroup(h, glyphSvg(h.purpose, x, yy, real, h.through, on ? c.accent : c.ink, c.soft, h.below), x, yy, r));
    busy.push({ x: x - own - 1, y: yy - own - 1, w: 2 * own + 2, h: 2 * own + 2 });
    tags.push({ mark: (markOf.get(holeKey(h)) as HoleRow).mark, spots: around(x, yy, own), extra: further(x, yy, own), faded: chosen && !on });
  }
  /* litera din tabel langa gaura, unde are loc: intai cate una de fiecare fel (la oricare din gaurile lui; pe o placa mica, plina
     de gauri, si ceva mai departe), apoi restul */
  const area: Box = { x: bx + 1, y: by + 1, w: bw - 2, h: bh - 2 }, corner: Box = { x: bx - 4.8, y: by + bh - 4.8, w: 9.6, h: 9.6 }, signs = busy.length, done = new Set<(typeof tags)[number]>();
  const place = (t: (typeof tags)[number], where: 'NEAR' | 'FAR' | 'OUTSIDE' | 'ANYWHERE'): boolean => {
    /* litera adevarata e mai mica decat casuta ei: in locurile stramte se masoara la fix */
    const tight = where === 'OUTSIDE' || where === 'ANYWHERE', w = textWidth(t.mark, 9) * (tight ? 0.9 : 1), h = tight ? 6.8 : 9;
    /* afara sunt doar celelalte litere si semnul originii */
    const free = (b: Box): boolean => (where === 'OUTSIDE' ? !hits(corner, b) && !busy.slice(signs).some((o) => hits(o, b))
      : b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h && !busy.some((o) => hits(o, b)));
    const spot = (where === 'OUTSIDE' ? t.outside?.(w, h) ?? [] : where === 'ANYWHERE' ? t.extra(w, h) : t.spots(w, h, where === 'FAR')).map(([x, yy]): Box => ({ x, y: yy, w, h })).find(free);
    if (!spot) return false;
    busy.push(spot);
    done.add(t);
    out.push(`<g data-tag="${t.mark}"${t.faded ? ' opacity="0.3"' : ''}>${textAt(spot.x + w / 2, spot.y + h / 2, t.mark, 9, { fill: c.accent, anchor: 'middle', bold: true })}</g>`);
    return true;
  };
  if (options.everyMark) for (const t of tags) place(t, 'OUTSIDE');
  const missing = [...new Set(tags.map((t) => t.mark))].filter((mark) => {
    const own = tags.filter((t) => t.mark === mark);
    return !own.some((t) => done.has(t)) && !own.some((t) => place(t, 'NEAR')) && !own.some((t) => place(t, 'FAR'));
  });
  /* abia dupa ce fiecare gaura care avea loc si-a primit litera langa ea: altfel litera boltului din muchie ar sta langa excentric */
  if (options.everyMark) for (const mark of missing) tags.filter((t) => t.mark === mark).some((t) => place(t, 'ANYWHERE'));
  for (const t of tags) if (!done.has(t)) place(t, 'NEAR');
  out.push(target(bx, by + bh));

  /* sageata fibrei (pe lungimea piesei), intr-un loc liber al placii */
  if (part.grain) {
    const most = Math.min(46, (p.rotated ? bh : bw) * 0.3), steps = [0.5, 0.38, 0.62, 0.26, 0.74, 0.16, 0.84];
    /* pe un panou plin de gauri, o sageata mai scurta */
    const spot = [most, most / 2].flatMap((along) => steps.flatMap((b) => steps.map((a): [number, number, number] => [bx + bw * a, by + bh * b, along]))).find(([x, yy, along]) => {
      const b: Box = p.rotated ? { x: x - 16, y: yy - along, w: 23, h: 2 * along } : { x: x - along, y: yy - 16, w: 2 * along, h: 23 };
      return b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h && !busy.some((o) => hits(o, b));
    });
    if (spot) {
      const [x, yy, along] = spot;
      out.push(`<g data-grain="${p.rotated ? 'Y' : 'X'}">${p.rotated ? arrow(x, yy + along, x, yy - along, true) : arrow(x - along, yy, x + along, yy, true)}${p.rotated ? textAt(x - 9, yy, t.grain, 10, { fill: c.ink, anchor: 'middle', turn: true }) : textAt(x, yy - 9, t.grain, 10, { fill: c.ink, anchor: 'middle' })}</g>`);
    }
  }

  /* ---- legenda ---- */
  let bottom = Math.max(underX + 18, by + bh + spill + 14);
  const legend: { icon: (x: number, yy: number) => string; text: string }[] = [{ icon: (x, yy) => target(x + 9, yy), text: t.origin }];
  const used = new Set(Object.values(bands));
  if (used.has('0.4')) legend.push({ icon: (x, yy) => lineAt(x, yy, x + 18, yy, c.accent, 1.4), text: bandWord('0.4') });
  if (used.has('2')) legend.push({ icon: (x, yy) => lineAt(x, yy, x + 18, yy, c.accent, 4), text: bandWord('2') });
  if (part.grain) legend.push({ icon: (x, yy) => arrow(x, yy, x + 18, yy, true), text: t.grainAlong(n(p.rotated ? p.ly : p.lx)) });
  if (p.sideDrills.length) legend.push({ icon: (x, yy) => `<rect x="${px(x)}" y="${px(yy - 3)}" width="18" height="6" fill="none" stroke="${c.ink}" stroke-width="0.9" stroke-dasharray="3 1.6"/>`, text: t.edgeHole });
  if (p.drills.some((h) => h.through)) legend.push({ icon: (x, yy) => `<circle cx="${px(x + 9)}" cy="${px(yy)}" r="3.4" fill="none" stroke="${c.ink}" stroke-width="1.1"/><circle cx="${px(x + 9)}" cy="${px(yy)}" r="6" fill="none" stroke="${c.ink}" stroke-width="0.8"/>`, text: t.doubleCircle });
  if (p.drills.some((h) => h.below)) legend.push({ icon: (x, yy) => `<circle cx="${px(x + 9)}" cy="${px(yy)}" r="6" fill="none" stroke="${c.ink}" stroke-width="0.8" stroke-dasharray="2 1.6"/>`, text: t.dashedCircle });
  if (Object.keys(words).length) legend.push({ icon: (x, yy) => textAt(x, yy, t.sides.TOP, 9, { fill: c.ink, bold: true }), text: t.wordsMean });
  let lxAt = PAD;
  for (const item of legend) {
    const w = 24 + textWidth(item.text, 10) + 16;
    if (lxAt > PAD && lxAt + w > W - PAD) { lxAt = PAD; bottom += 16; }
    out.push(item.icon(lxAt, bottom), textAt(lxAt + 24, bottom, item.text, 10, { fill: c.muted }));
    lxAt += w;
  }
  if (xo.skipped + yo.skipped) { bottom += 16; out.push(textAt(PAD, bottom, t.notAllFit, 10, { fill: c.ink, bold: true })); }
  bottom += 14;

  /* ---- tabelul gaurilor ---- */
  if ((options.showHoleTable ?? true) && (rows.length || p.grooves.length)) {
    const total = p.drills.length + p.sideDrills.length, side = W >= 640, textX = PAD + 40, coordX = side ? PAD + Math.round((W - 2 * PAD) * 0.47) : textX;
    out.push(lineAt(PAD, bottom, W - PAD, bottom, c.ink, 0.8));
    bottom += 12;
    out.push(textAt(PAD, bottom, [total ? t.holes(total) : '', p.grooves.length ? t.grooveCount(p.grooves.length) : ''].filter(Boolean).join(' · '), 11, { fill: c.ink, bold: true }));
    if (side) out.push(textAt(coordX, bottom, t.inMm, 10, { fill: c.muted }));
    bottom += 10;
    const entry = (mark: string, icon: string, title: string, coordinates: string[]): void => {
      out.push(lineAt(PAD, bottom, W - PAD, bottom, c.line, 0.6));
      const head = wrapText(title, 10.5, (side ? coordX - 10 : W - PAD) - textX), own = coordinates.flatMap((t) => wrapText(t, 10.5, W - PAD - coordX));
      const y0 = bottom + 10;
      out.push(textAt(PAD, y0, mark, 11, { fill: c.accent, bold: true }), icon);
      head.forEach((t, i) => out.push(textAt(textX, y0 + i * 14, t, 10.5, { fill: c.ink })));
      own.forEach((t, i) => out.push(textAt(coordX, y0 + (side ? i : i + head.length) * 14, t, 10.5, { fill: c.ink })));
      bottom += (side ? Math.max(head.length, own.length) : head.length + own.length) * 14 + 6;
    };
    for (const r of rows) {
      const size = `Ø${n(r.d)}${r.through ? `, ${t.through}` : ` ${t.deep(n(r.depth))}`}`, yy = bottom + 10;
      const icon = r.face === 'SUS' ? glyphSvg(r.purpose, PAD + 26, yy, GLYPHS[r.purpose].min, r.through, c.ink, c.soft, r.below) : channelSvg(r.purpose, PAD + 17, yy, PAD + 35, yy, 6, c.ink, c.soft);
      entry(r.mark, icon, `${purposeOf(r)}: ${size}, ${r.below ? t.below : t.faces[r.face]}, ${t.pieces(r.points.length)}`, holeCoordinates(r, locale));
    }
    for (const g of p.grooves) {
      entry('', `<rect x="${px(PAD + 17)}" y="${px(bottom + 7)}" width="18" height="6" fill="${c.soft}" stroke="${c.ink}" stroke-width="0.8"/>`,
        `${t.grooves[g.purpose]}: ${t.groove(n(g.width), n(g.depth), g.below)}`, [t.axisFrom(n(g.x0), n(g.y0), n(g.x1), n(g.y1))]);
    }
  }

  const H = Math.ceil(bottom + 4), title = t.title(part.program ? `${part.id}, ${p.name}` : part.id, name, finished, up, p.sides === 2 ? p.side : null);
  const id = options.idPrefix ? svgText(options.idPrefix.replace(/[^A-Za-z0-9_-]/g, '-')) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" ${id ? `id="${id}" aria-labelledby="${id}-title"` : `aria-label="${svgText(title)}"`} font-family="${SVG_FONT}" data-part="${svgText(part.id)}" data-side="${p.side}">${id ? `<title id="${id}-title">${svgText(title)}</title>` : ''}${out.filter(Boolean).join('')}</svg>`;
}
