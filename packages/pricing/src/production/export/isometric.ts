/* Productie: vederile unui corp, pentru pagina de montaj — izometric (cu piesele departate, la cerere) si din fata.

   Placile sunt cutii cu axe drepte, iar privitorul e la (1, 1, 1): dreapta, sus, fata. De aceea ce ascunde o placa dintr-o
   muchie e un singur interval, calculat exact, fara esantionare. Umplerile se pun de la spate la fata; doua placi care nu se
   intersecteaza au mereu o ordine, iar daca trei se acopera in cerc, una se taie dupa planul alteia. */
import { axisIndex, axisVector, boxOf, type Box3 } from '../geometry';
import type { AssemblyStep } from '../steps';
import type { HardwareItem, ProductionCabinet, ProductionModel, ProductionPart, Vec3 } from '../types';
import { drawingPalette, FRONT_KINDS, lineAt, mm, px, spreadLabels, SVG_FONT, svgText, textAt, textWidth, wrapText, type DrawingPalette, type DrawingTheme } from './drawing';
import { DRAWING_TEXTS, isOwn, type DrawingLocale } from './drawing-texts';

type Axis = 0 | 1 | 2;
const AXES: Axis[] = [0, 1, 2];
const TOUCH = 0.3;               // mm: placile se ating, nu se intersecteaza
const COS30 = 0.8660254037844386;
type Point = [number, number];
/* X spre dreapta-jos, Z spre stanga-jos, Y in sus (y-ul ecranului creste in jos) */
export const project = (p: Vec3): Point => [(p[0] - p[2]) * COS30, (p[0] + p[2]) / 2 - p[1]];
/* privit din stanga: toate socotelile se fac pe corpul oglindit, cu privitorul tot la (1, 1, 1), iar imaginea se intoarce la loc */
const projectBack = (p: Vec3): Point => { const [x, y] = project(p); return [-x, y]; };
const flipped = (p: Vec3): Vec3 => [-p[0], p[1], p[2]];
const flippedBox = (b: Box3): Box3 => ({ min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] });
const flippedItem = (h: HardwareItem): HardwareItem => ({ ...h, position: flipped(h.position), dir: h.dir === '+X' ? '-X' : h.dir === '-X' ? '+X' : h.dir });

const gap = (a: Box3, b: Box3, i: Axis): number => b.min[i] - a.max[i];      // pozitiv: b e dupa a pe axa i
/* se suprapun pe ecran? conturul e un hexagon cu laturile paralele cu axele proiectate */
function overlapOnScreen(a: Box3, b: Box3): boolean {
  return AXES.every((i) => { const j = ((i + 1) % 3) as Axis; return a.min[i] - a.max[j] < b.max[i] - b.min[j] - TOUCH && b.min[i] - b.max[j] < a.max[i] - a.min[j] - TOUCH; });
}
/* a se deseneaza inaintea lui b */
export function isBehind(a: Box3, b: Box3): boolean {
  if (!overlapOnScreen(a, b)) return false;
  /* pe axa pe care sunt despartite; daca se intersecteaza putin (locuri orientative), pe axa cu patrunderea cea mai mica */
  const ab = Math.max(...AXES.map((i) => gap(a, b, i))), ba = Math.max(...AXES.map((i) => gap(b, a, i)));
  if (Math.abs(ab - ba) > 1e-6) return ab > ba;
  const depth = (x: Box3) => x.min[0] + x.max[0] + x.min[1] + x.max[1] + x.min[2] + x.max[2];
  return depth(a) < depth(b);
}

export interface Painted { box: Box3; of: number }
/* ordinea de umplere, de la spate la fata */
export function paintOrder(boxes: Box3[]): Painted[] {
  let left: Painted[] = boxes.map((box, of) => ({ box, of }));
  const out: Painted[] = [];
  let cuts = 0;
  while (left.length) {
    let next = left.findIndex((a) => !left.some((b) => b !== a && isBehind(b.box, a.box)));
    if (next < 0 && cuts < 400) {
      /* se acopera in cerc: una se imparte dupa planul alteia */
      const split = (): Painted[] | null => {
        for (const a of left) for (const b of left) {
          if (a === b || !isBehind(b.box, a.box)) continue;
          for (const i of AXES) for (const at of [b.box.min[i], b.box.max[i]]) {
            if (at <= a.box.min[i] + TOUCH || at >= a.box.max[i] - TOUCH) continue;
            const low: Box3 = { min: a.box.min, max: [...a.box.max] }, high: Box3 = { min: [...a.box.min], max: a.box.max };
            low.max[i] = at; high.min[i] = at;
            return left.flatMap((x) => (x === a ? [{ box: low, of: a.of }, { box: high, of: a.of }] : [x]));
          }
        }
        return null;
      };
      const parts = split();
      if (parts) { left = parts; cuts += 1; continue; }
    }
    if (next < 0) next = 0;
    out.push(left[next]);
    left.splice(next, 1);
  }
  return out;
}

const THIN = 0.05;
type Interval = [number, number];
/* ce ascunde cutia din muchia care pleaca din `start` pe axa data: raza spre privitor trece prin interiorul ei */
function hiddenInterval(start: Vec3, axis: Axis, box: Box3): Interval | null {
  const j = ((axis + 1) % 3) as Axis, k = ((axis + 2) % 3) as Axis;
  const lo = Math.max(box.min[j] - start[j], box.min[k] - start[k], 0) + THIN, hi = Math.min(box.max[j] - start[j], box.max[k] - start[k]) - THIN;
  if (lo >= hi) return null;
  const from = box.min[axis] - start[axis] - hi, to = box.max[axis] - start[axis] - lo;
  return from < to ? [from, to] : null;
}
/* punctul se vede daca raza spre privitor nu intra in nicio placa */
export function isVisible(p: Vec3, boxes: Box3[]): boolean {
  const [x, y, z] = p;
  for (const { min, max } of boxes) if (Math.max(0, min[0] - x, min[1] - y, min[2] - z) + THIN < Math.min(max[0] - x, max[1] - y, max[2] - z) - THIN) return false;
  return true;
}
export interface VisibleEdge { axis: Axis; from: Vec3; to: Vec3; of: number }
/* partile vizibile ale tuturor muchiilor, exact */
export function visibleEdges(boxes: Box3[]): VisibleEdge[] {
  const out: VisibleEdge[] = [];
  boxes.forEach((b, of) => {
    for (const axis of AXES) for (const cj of [0, 1]) for (const ck of [0, 1]) {
      const j = ((axis + 1) % 3) as Axis, k = ((axis + 2) % 3) as Axis;
      const start: Vec3 = [...b.min];
      start[j] = cj ? b.max[j] : b.min[j]; start[k] = ck ? b.max[k] : b.min[k];
      const length = b.max[axis] - b.min[axis];
      const hidden = boxes.map((x) => hiddenInterval(start, axis, x)).filter((x): x is Interval => x !== null).sort((x, y) => x[0] - y[0]);
      let at = 0;
      const add = (from: number, to: number) => {
        if (to - from < 4 * THIN) return;
        const p: Vec3 = [...start], q: Vec3 = [...start];
        p[axis] += from; q[axis] += to;
        out.push({ axis, from: p, to: q, of });
      };
      for (const [from, to] of hidden) { if (from >= length || to <= 0) continue; add(at, Math.min(from, length)); at = Math.max(at, to); }
      add(at, length);
    }
  });
  return out;
}

/* departarea pieselor pentru vederea desfacuta: pe fiecare axa, placile care stau una in fata celeilalte se indeparteaza cu acelasi
   pas, de la mijloc in afara. Ordinea pe axa nu se schimba, deci nicio placa nu trece prin alta */
export function explodeOffsets(boxes: Box3[], amount: number): Vec3[] {
  const out = boxes.map((): Vec3 => [0, 0, 0]), e = Math.min(1, Math.max(0, amount));
  if (!e || boxes.length < 2) return out;
  const span = AXES.map((i) => Math.max(...boxes.map((b) => b.max[i])) - Math.min(...boxes.map((b) => b.min[i])));
  for (const i of AXES) {
    const order = boxes.map((_, n) => n).sort((a, b) => boxes[a].min[i] - boxes[b].min[i] || a - b);
    const facing = (a: Box3, b: Box3) => AXES.every((k) => k === i || (gap(a, b, k) < -1 && gap(b, a, k) < -1));
    /* cate placi sunt inainte / dupa fiecare, pe cel mai lung sir */
    const count = (list: number[], after: boolean): number[] => {
      const n = boxes.map(() => 0);
      list.forEach((b, at) => { for (const a of list.slice(0, at)) if ((after ? gap(boxes[b], boxes[a], i) : gap(boxes[a], boxes[b], i)) >= -TOUCH) n[b] = Math.max(n[b], n[a] + (facing(boxes[a], boxes[b]) ? 1 : 0)); });
      return n;
    };
    const before = count(order, false), after = count([...order].reverse(), true), chain = Math.max(...boxes.map((_, n) => before[n] + after[n]));
    if (!chain) continue;
    const step = Math.min(0.3 * Math.max(...span), (0.9 * span[i]) / chain) * e;
    boxes.forEach((_, n) => { out[n][i] = (step * (before[n] - after[n])) / 2; });
  }
  return out;
}

/* ------------------------------ piesele unui corp ------------------------------ */
export interface Solid { part: ProductionPart; frame: number; box: Box3 }
const cabinetOf = (model: ProductionModel, id: string): ProductionCabinet => {
  const c = model.cabinets.find((x) => x.id === id) ?? model.cabinets.find((x) => x.no === id);
  if (!c) throw new Error(`vedere: corpul ${id} nu exista`);
  return c;
};
export function cabinetSolids(model: ProductionModel, cabinetId: string, hideFronts = false): Solid[] {
  const c = cabinetOf(model, cabinetId);
  return model.parts.filter((p) => p.cabinetId === c.id && !(hideFronts && FRONT_KINDS.includes(p.kind)))
    .flatMap((part) => part.frames.map((f, frame) => ({ part, frame, box: boxOf({ frame: f, length: part.length, width: part.width, thickness: part.thickness }) })));
}
/* corpul de colt are bratul in dreapta, deci din dreapta nu i s-ar vedea nici politele, nici usile, nici manerul. Fara regulile firmei
   desenul ramane cel de pana acum */
const fromLeft = (cabinet: ProductionCabinet, solids: Solid[]): boolean => cabinet.shape === 'colt' && solids.some((s) => isOwn(s.part));
const move = (b: Box3, d: Vec3): Box3 => ({ min: [b.min[0] + d[0], b.min[1] + d[1], b.min[2] + d[2]], max: [b.max[0] + d[0], b.max[1] + d[1], b.max[2] + d[2]] });
/* numarul din balon = ultimele cifre din codul piesei („C1-05” → 05) */
export function partNumber(id: string): string {
  const digit = (i: number) => id[i] >= '0' && id[i] <= '9';
  let to = id.length;
  while (to > 0 && !digit(to - 1)) to -= 1;
  let from = to;
  while (from > 0 && digit(from - 1)) from -= 1;
  return to ? id.slice(from, to) : id;
}

/* fata de sus deschisa, cea din fata mijlocie, cea din dreapta mai inchisa; pe ecran fondul paginii plus o nuanta */
function shades(c: DrawingPalette, theme: DrawingTheme): { base: string; top: string; front: string; right: string } {
  if (theme === 'print') return { base: '#fff', top: '#fff', front: '#f1f1f1', right: '#dcdcdc' };
  const tint = (a: number) => `hsl(var(--walnut, 23 45% 36%) / ${a})`;
  return { base: c.inverse, top: tint(0.05), front: tint(0.13), right: tint(0.26) };
}

export interface IsometricOptions {
  explode?: number;            // 0…1: cat de departate sunt piesele
  widthPx?: number;            // implicit 640
  hideFronts?: boolean;
  labels?: boolean;            // baloanele cu numere, implicit da
  theme?: DrawingTheme;
  maxHeightPx?: number;        // inaltimea cea mai mare a corpului pe desen (implicit cat latimea)
  locale?: DrawingLocale;      // implicit romana
  cabinetName?: string;        // numele tradus al corpului si al pieselor, pentru interfata
  partNames?: (id: string, name: string) => string;
}
const PAD = 8, BALLOON = 10;

/* locul de pe piesa de unde pleaca linia balonului: punctul vizibil cel mai departe de margini si de placile care o acopera */
function anchorOf(solids: { box: Box3; at: number }[], all: Box3[], scale: number): { p: Vec3; room: number } | null {
  let best: { p: Vec3; room: number } | null = null;
  for (const { box } of solids) for (const axis of AXES) {
    const j = ((axis + 1) % 3) as Axis, k = ((axis + 2) % 3) as Axis, N = 9;
    const at = (a: number, b: number): Vec3 => { const p: Vec3 = [...box.max]; p[j] = box.min[j] + ((a + 0.5) / N) * (box.max[j] - box.min[j]); p[k] = box.min[k] + ((b + 0.5) / N) * (box.max[k] - box.min[k]); return p; };
    /* doar placile care pot sta in fata macar a unui punct de pe fata asta */
    const low: Vec3 = [...box.min], high = box.max;
    low[axis] = high[axis];
    const near = all.filter(({ min, max }) => AXES.every((i) => max[i] > low[i] && AXES.every((n) => min[i] - max[n] < high[i] - low[n])));
    const grid: { p: Vec3; s: Point; seen: boolean }[] = [];
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { const p = at(a, b); grid.push({ p, s: project(p), seen: isVisible(p, near) }); }
    const covered = grid.filter((g) => !g.seen);
    if (covered.length === grid.length) continue;
    for (const g of grid) {
      if (!g.seen) continue;
      const rim = Math.min(g.p[j] - box.min[j], box.max[j] - g.p[j], g.p[k] - box.min[k], box.max[k] - g.p[k]) * COS30;
      if (best && rim * scale <= best.room + 0.01) continue;
      let clear = rim;
      for (const o of covered) clear = Math.min(clear, Math.hypot(o.s[0] - g.s[0], o.s[1] - g.s[1]) / 2);
      const room = clear * scale;
      if (!best || room > best.room + 0.01) best = { p: g.p, room };
    }
  }
  return best && best.room >= 0.6 ? best : null;
}
const crosses = (a: Point, b: Point, c: Point, d: Point): boolean => {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};

export function cabinetIsometricSvg(model: ProductionModel, cabinetId: string, options: IsometricOptions = {}): string {
  const theme = options.theme ?? 'screen', c = drawingPalette(theme), shade = shades(c, theme), labels = options.labels ?? true;
  const cabinet = cabinetOf(model, cabinetId), solids = cabinetSolids(model, cabinetId, options.hideFronts), left3 = fromLeft(cabinet, solids), eye = left3 ? projectBack : project;
  const W = Math.max(240, Math.round(options.widthPx ?? 640)), offsets = explodeOffsets(solids.map((s) => s.box), options.explode ?? 0);
  const boxes = solids.map((s, i) => move(s.box, offsets[i])).map((b) => (left3 ? flippedBox(b) : b));
  const words = DRAWING_TEXTS[options.locale ?? 'ro'], title = words.isoTitle(cabinet.no, options.cabinetName ?? cabinet.name, !!options.explode);
  const open = (h: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" role="img" aria-label="${svgText(title)}" font-family="${SVG_FONT}" data-cabinet="${svgText(cabinet.no)}">`;
  if (!boxes.length) return `${open(40)}${textAt(W / 2, 20, words.noParts, 11, { fill: c.muted, anchor: 'middle' })}</svg>`;

  const corners = boxes.flatMap((b) => [0, 1, 2, 3, 4, 5, 6, 7].map((n) => eye([n & 1 ? b.max[0] : b.min[0], n & 2 ? b.max[1] : b.min[1], n & 4 ? b.max[2] : b.min[2]])));
  const x0 = Math.min(...corners.map((p) => p[0])), x1 = Math.max(...corners.map((p) => p[0])), y0 = Math.min(...corners.map((p) => p[1])), y1 = Math.max(...corners.map((p) => p[1]));
  const margin = labels ? 58 : PAD, scale = Math.min((W - 2 * margin) / Math.max(1, x1 - x0), (options.maxHeightPx ?? W) / Math.max(1, y1 - y0));

  /* un balon de piesa; cele acoperite de tot se insira dedesubt */
  const groups = new Map<string, { part: ProductionPart; list: { box: Box3; at: number }[] }>();
  solids.forEach((s, i) => { const g = groups.get(s.part.id); if (g) g.list.push({ box: boxes[i], at: i }); else groups.set(s.part.id, { part: s.part, list: [{ box: boxes[i], at: i }] }); });
  const found = labels ? [...groups.values()].map((g) => ({ ...g, anchor: anchorOf(g.list, boxes, scale) })) : [];
  const unseen = found.filter((g) => !g.anchor), step = 2 * BALLOON + 5;
  const middle = ((x0 + x1) / 2), seen = found.flatMap((g) => (g.anchor ? [{ part: g.part, count: g.part.frames.length, s: eye(g.anchor.p) }] : []));
  const sides = [seen.filter((g) => g.s[0] < middle), seen.filter((g) => g.s[0] >= middle)];
  for (const [from, to] of [[0, 1], [1, 0]]) {
    /* o parte prea plina trece din baloane dincolo: intai cele mai apropiate de mijloc */
    while (sides[from].length > sides[to].length + 3) {
      sides[from].sort((a, b) => Math.abs(a.s[0] - middle) - Math.abs(b.s[0] - middle));
      sides[to].push(sides[from].shift() as (typeof seen)[number]);
    }
  }
  const drawn = (y1 - y0) * scale, tall = Math.max(drawn, (Math.max(sides[0].length, sides[1].length) - 1) * step + 2 * BALLOON);
  const top = PAD + (tall - drawn) / 2, left = W / 2 - middle * scale;
  const at = (p: Point): Point => [left + p[0] * scale, top + (p[1] - y0) * scale];
  const at3 = (p: Vec3): string => { const [x, y] = at(eye(p)); return `${px(x)} ${px(y)}`; };

  const out: string[] = [];
  for (const { box: { min: a, max: b }, of } of paintOrder(boxes)) {
    const topFace = `M${at3([a[0], b[1], a[2]])}L${at3([b[0], b[1], a[2]])}L${at3([b[0], b[1], b[2]])}L${at3([a[0], b[1], b[2]])}Z`;
    const rightFace = `M${at3([b[0], b[1], b[2]])}L${at3([b[0], b[1], a[2]])}L${at3([b[0], a[1], a[2]])}L${at3([b[0], a[1], b[2]])}Z`;
    const frontFace = `M${at3([a[0], b[1], b[2]])}L${at3([b[0], b[1], b[2]])}L${at3([b[0], a[1], b[2]])}L${at3([a[0], a[1], b[2]])}Z`;
    const base = shade.base === shade.top ? '' : `<path d="${topFace}${rightFace}${frontFace}" fill="${shade.base}"/>`;
    out.push(`<g data-part="${svgText(solids[of].part.id)}">${base}<path d="${topFace}" fill="${shade.top}"/><path d="${rightFace}" fill="${shade.right}"/><path d="${frontFace}" fill="${shade.front}"/></g>`);
  }
  /* muchiile vizibile; cele suprapuse pe ecran se trag o singura data */
  const rows = new Map<string, { axis: Axis; across: number; list: Interval[] }>();
  const unit: Point[] = AXES.map((i) => { const p: Vec3 = [0, 0, 0]; p[i] = 1; return eye(p); });
  for (const e of visibleEdges(boxes)) {
    const u = unit[e.axis], p = eye(e.from), q = eye(e.to), along = (r: Point) => r[0] * u[0] + r[1] * u[1], across = p[0] * -u[1] + p[1] * u[0];
    const key = `${e.axis}:${Math.round(across * 10)}`, row = rows.get(key) ?? { axis: e.axis, across, list: [] };
    row.list.push([along(p), along(q)]);
    rows.set(key, row);
  }
  let lines = '';
  for (const { axis, across, list } of rows.values()) {
    const u = unit[axis], point = (t: number): Point => at([t * u[0] - across * u[1], t * u[1] + across * u[0]]);
    const merged: Interval[] = [];
    for (const [from, to] of list.sort((a, b) => a[0] - b[0])) { const last = merged[merged.length - 1]; if (last && from <= last[1] + 0.2) last[1] = Math.max(last[1], to); else merged.push([from, to]); }
    for (const [from, to] of merged) { const p = point(from), q = point(to); lines += `M${px(p[0])} ${px(p[1])}L${px(q[0])} ${px(q[1])}`; }
  }
  out.push(`<path data-edges="1" d="${lines}" fill="none" stroke="${c.ink}" stroke-width="0.9" stroke-linecap="round"/>`);

  sides.forEach((side, right) => {
    side.sort((a, b) => a.s[1] - b.s[1] || a.s[0] - b.s[0]);
    const x = right ? W - PAD - BALLOON - 16 : PAD + BALLOON + 16, ends = spreadLabels(side.map((g) => at(g.s)[1]), step, PAD + BALLOON, PAD + tall - BALLOON) ?? side.map((_, i) => PAD + BALLOON + i * step);
    const slot = side.map((_, i) => i);
    /* doua linii care se incruciseaza isi schimba baloanele intre ele (suma lungimilor scade, deci se termina) */
    for (let again = true, n = 0; again && n < 200; n++) {
      again = false;
      for (let i = 0; i < side.length; i++) for (let j = i + 1; j < side.length; j++) {
        if (crosses(at(side[i].s), [x, ends[slot[i]]], at(side[j].s), [x, ends[slot[j]]])) { [slot[i], slot[j]] = [slot[j], slot[i]]; again = true; }
      }
    }
    side.forEach((g, i) => {
      const [ax, ay] = at(g.s), y = ends[slot[i]], n = Math.hypot(x - ax, y - ay) || 1, id = partNumber(g.part.id);
      out.push(`<g data-balloon="${svgText(g.part.id)}"><title>${svgText(`${g.part.id} ${options.partNames?.(g.part.id, g.part.name) ?? g.part.name}`)}</title>${lineAt(ax, ay, x - ((x - ax) / n) * BALLOON, y - ((y - ay) / n) * BALLOON, c.ink, 0.7)}<circle cx="${px(ax)}" cy="${px(ay)}" r="1.9" fill="${c.ink}"/>`
        + `<circle cx="${px(x)}" cy="${px(y)}" r="${BALLOON}" fill="${c.inverse}" stroke="${c.ink}" stroke-width="1.1"/>${textAt(x, y, id, id.length > 2 ? 8 : 10, { fill: c.ink, anchor: 'middle', bold: true })}`
        + `${g.count > 1 ? textAt(right ? x + BALLOON + 2 : x - BALLOON - 2, y, `×${g.count}`, 8.5, { fill: c.muted, anchor: right ? 'start' : 'end' }) : ''}</g>`);
    });
  });
  let bottom = PAD + tall + PAD;
  if (unseen.length) {
    for (const row of wrapText(words.notSeen(unseen.map((g) => partNumber(g.part.id)).join(', ')), 10, W - 2 * PAD)) { out.push(textAt(PAD, bottom + 6, row, 10, { fill: c.muted })); bottom += 14; }
    bottom += 2;
  }
  return `${open(Math.ceil(bottom))}${out.join('')}</svg>`;
}

/* ------------------------------ montajul pas cu pas ------------------------------ */
/* ce s-a pus deja e deschis, cu linie subtire; ce vine acum e mai inchis si cu linie groasa, deci se vede si alb-negru */
const STEP_LOOK = { old: { top: '#fff', front: '#f4f2ee', right: '#e4e0d9', line: '#9a948b', width: 0.6 }, now: { top: '#fbe3d6', front: '#f2bd9f', right: '#e39c76', line: '#8f3a12', width: 1.1 } } as const;

/** cate un desen mic pentru fiecare pas, toate la aceeasi scara: corpul creste pe loc. `pictures[i]` tine de `steps[i]` */
export function assemblyStepSvgs(model: ProductionModel, cabinetId: string, steps: readonly AssemblyStep[], options: { widthPx?: number; heightPx?: number } = {}): string[] {
  const cabinet = cabinetOf(model, cabinetId), solids = cabinetSolids(model, cabinetId), left3 = fromLeft(cabinet, solids), eye = left3 ? projectBack : project;
  const boxes = solids.map((s) => (left3 ? flippedBox(s.box) : s.box)), hardware = left3 ? cabinet.hardware.map(flippedItem) : cabinet.hardware;
  if (!boxes.length) return steps.map(() => '');
  const W = options.widthPx ?? 230, H = options.heightPx ?? 170;
  const at = new Map(solids.map((s, i) => [`${s.part.id}|${s.frame}`, i])), byKey = new Map(solids.map((s, i) => [s.part.boardKeys[s.frame], i]));
  const legs = hardware.flatMap((h, i) => (h.kind === 'LEG' ? [{ i, from: h.position, to: [h.position[0], h.position[1] - (h.size ?? 0), h.position[2]] as Vec3 }] : []));
  const corners = [...boxes.flatMap((b) => [0, 1, 2, 3, 4, 5, 6, 7].map((n) => eye([n & 1 ? b.max[0] : b.min[0], n & 2 ? b.max[1] : b.min[1], n & 4 ? b.max[2] : b.min[2]]))), ...legs.map((l) => eye(l.to))];
  const x0 = Math.min(...corners.map((p) => p[0])), x1 = Math.max(...corners.map((p) => p[0])), y0 = Math.min(...corners.map((p) => p[1])), y1 = Math.max(...corners.map((p) => p[1]));
  const scale = Math.min((W - 2 * PAD) / Math.max(1, x1 - x0), (H - 2 * PAD) / Math.max(1, y1 - y0)), left = W / 2 - ((x0 + x1) / 2) * scale, top = H / 2 - ((y0 + y1) / 2) * scale;
  const xy = (p: Vec3): string => { const [x, y] = eye(p); return `${px(Math.round((left + x * scale) * 10) / 10)} ${px(Math.round((top + y * scale) * 10) / 10)}`; };
  /* bara de haine intra in ordinea de umplere ca o placa subtire: altfel s-ar vedea prin laterala din dreapta */
  const rails = hardware.flatMap((h, i): { i: number; box: Box3 }[] => {
    if (h.kind !== 'RAIL') return [];
    const [x, y, z] = h.position, half = (h.size ?? 0) / 2;
    return [{ i, box: { min: [x - half, y - 12, z - 12], max: [x + half, y + 12, z + 12] } }];
  });
  /* ordinea de umplere a corpului intreg e buna si pentru o parte din el, iar conturul unei placi e acelasi la toti pasii */
  const order = paintOrder([...boxes, ...rails.map((r) => r.box)]).map(({ box: { min: a, max: b }, of }) => ({
    of,
    top: `M${xy([a[0], b[1], a[2]])}L${xy([b[0], b[1], a[2]])}L${xy([b[0], b[1], b[2]])}L${xy([a[0], b[1], b[2]])}Z`,
    right: `M${xy([b[0], b[1], b[2]])}L${xy([b[0], b[1], a[2]])}L${xy([b[0], a[1], a[2]])}L${xy([b[0], a[1], b[2]])}Z`,
    front: `M${xy([a[0], b[1], b[2]])}L${xy([b[0], b[1], b[2]])}L${xy([b[0], a[1], b[2]])}L${xy([a[0], a[1], b[2]])}Z`,
  }));
  const placed = new Set<number>(), done = new Set<number>();
  return steps.map((step) => {
    const fresh = new Set(step.hardwareItems), now = new Set(step.boards.map((b) => at.get(`${b.partId}|${b.frame}`)).filter((i): i is number => i !== undefined));
    const carrier = (h: HardwareItem): number | undefined => (h.boardKey === undefined ? undefined : byKey.get(h.boardKey));
    /* pasul care pune doar feronerie in placi nemontate inca le arata pe acelea */
    if (!now.size) for (const i of fresh) { const c = carrier(hardware[i]); if (c !== undefined && !placed.has(c)) now.add(c); }
    for (const i of fresh) done.add(i);
    const seen = (i: number) => placed.has(i) || now.has(i), all = boxes.filter((_, i) => seen(i)), { old, now: hot } = STEP_LOOK;
    const line = (a: Vec3, b: Vec3, stroke: string, width: number) => `<path d="M${xy(a)}L${xy(b)}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
    let out = legs.filter((l) => done.has(l.i)).map((l) => line(l.from, l.to, fresh.has(l.i) ? hot.line : old.line, 3)).join('');
    for (const o of order) {
      const rail = rails[o.of - boxes.length];
      if (rail ? !done.has(rail.i) : !seen(o.of)) continue;
      const c = (rail ? fresh.has(rail.i) : now.has(o.of)) ? hot : old;
      out += `<g stroke="${c.line}" stroke-width="${c.width}" stroke-linejoin="round"><path d="${o.front}" fill="${c.front}"/><path d="${o.right}" fill="${c.right}"/><path d="${o.top}" fill="${c.top}"/></g>`;
    }
    /* feroneria pasului: bare pentru manere si glisiere, puncte pentru restul; doar ce se vede din partea asta */
    for (const i of fresh) {
      const h = hardware[i], d = axisVector(h.dir), p: Vec3 = [h.position[0] - d[0], h.position[1] - d[1], h.position[2] - d[2]];
      if (h.kind === 'LEG' || h.kind === 'DOWEL' || h.kind === 'RAIL') continue;
      const long = h.kind === 'RUNNER' ? 2 : h.kind === 'HANDLE' ? axisIndex(h.dir) : null;
      if (!isVisible(h.kind === 'HANDLE' ? [h.position[0], h.position[1], h.position[2] + 1] : p, all)) continue;
      if (long === null) { const [x, y] = xy(p).split(' '); out += `<circle cx="${x}" cy="${y}" r="1.7" fill="${hot.line}"/>`; continue; }
      const a: Vec3 = [...h.position], b: Vec3 = [...h.position], half = (h.size ?? 30) / 2;
      a[long] -= half; b[long] += half;
      out += line(a, b, hot.line, 2.4);
    }
    for (const i of now) placed.add(i);
    /* placile aratate doar pentru feronerie nu sunt inca puse */
    if (!step.boards.length) for (const i of now) placed.delete(i);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" fill="none" data-step="${step.kind}">${out}</svg>`;
  });
}

/* ------------------------------ vederea din fata ------------------------------ */
export interface FrontViewOptions { widthPx?: number; maxHeightPx?: number; labels?: boolean; theme?: DrawingTheme; locale?: DrawingLocale; cabinetName?: string }

export function cabinetFrontSvg(model: ProductionModel, cabinetId: string, options: FrontViewOptions = {}): string {
  const theme = options.theme ?? 'screen', c = drawingPalette(theme), shade = shades(c, theme), labels = options.labels ?? true;
  const cabinet = cabinetOf(model, cabinetId), solids = cabinetSolids(model, cabinetId);
  const W = Math.max(200, Math.round(options.widthPx ?? 420)), half = cabinet.W / 2, plinth = Math.max(0, cabinet.plinth), roof = plinth + cabinet.H;
  const x0 = Math.min(-half, ...solids.map((s) => s.box.min[0])), x1 = Math.max(half, ...solids.map((s) => s.box.max[0])), y1 = Math.max(roof, ...solids.map((s) => s.box.max[1]));
  const LEFT = plinth ? 40 : 14, RIGHT = 40, TOP = 12, scale = Math.min((W - LEFT - RIGHT) / Math.max(1, x1 - x0), (options.maxHeightPx ?? 520) / Math.max(1, y1));
  const left = LEFT + Math.max(0, W - LEFT - RIGHT - (x1 - x0) * scale) / 2, X = (x: number) => left + (x - x0) * scale, Y = (y: number) => TOP + (y1 - y) * scale;
  const out: string[] = [], rect = (a: number, b: number, d: number, e: number, fill: string, stroke = '', width = 0) =>
    `<rect x="${px(X(a))}" y="${px(Y(e))}" width="${px((d - a) * scale)}" height="${px((e - b) * scale)}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${width}"` : ''}/>`;

  /* placile de la spate la fata: ce e mai in fata acopera */
  for (const { part, box: { min: a, max: b } } of [...solids].sort((m, n) => m.box.max[2] - n.box.max[2])) {
    const front = FRONT_KINDS.includes(part.kind), tint = front ? shade.front : part.mat === 'pfl' ? shade.top : shade.right;
    out.push(`<g data-part="${svgText(part.id)}" data-kind="${part.kind}">${theme === 'print' ? '' : rect(a[0], a[1], b[0], b[1], shade.base)}${rect(a[0], a[1], b[0], b[1], tint, c.ink, front ? 1.2 : 0.8)}</g>`);
  }
  /* varful triunghiului e la balamale; usa glisanta are o sageata dubla */
  for (const d of cabinet.doors) {
    const a = X(d.x0 - half), b = X(d.x1 - half), t = Y(plinth + d.y1), u = Y(plinth + d.y0), mx = (a + b) / 2, my = (t + u) / 2;
    if (d.hinge === null) {
      const w = Math.min(26, (b - a) * 0.3), y = t + (u - t) * 0.2;
      out.push(`<path data-door="${d.index}" data-hinge="SLIDING" d="M${px(mx - w)} ${px(y)}H${px(mx + w)}M${px(mx - w + 5)} ${px(y - 3)}L${px(mx - w)} ${px(y)}L${px(mx - w + 5)} ${px(y + 3)}M${px(mx + w - 5)} ${px(y - 3)}L${px(mx + w)} ${px(y)}L${px(mx + w - 5)} ${px(y + 3)}" fill="none" stroke="${c.ink}" stroke-width="1"/>`);
      continue;
    }
    const points: Point[] = d.hinge === 'LEFT' ? [[b, t], [a, my], [b, u]] : d.hinge === 'RIGHT' ? [[a, t], [b, my], [a, u]] : [[a, u], [mx, t], [b, u]];
    out.push(`<path data-door="${d.index}" data-hinge="${d.hinge}" d="M${points.map(([x, y]) => `${px(x)} ${px(y)}`).join('L')}" fill="none" stroke="${c.muted}" stroke-width="0.9" stroke-dasharray="6 3"/>`);
  }
  /* la corpul facut dupa regulile firmei manerele se deseneaza la locul lor din model, cel scris la feronerie; altfel, un semn sus pe sertar */
  const own = solids.some((s) => isOwn(s.part)), grips = !own ? [] : cabinet.hardware.filter((h) => h.kind === 'HANDLE').map((h) => {
    const half = Math.max(30, h.size ?? 0) / 2, upright = axisIndex(h.dir) === 1, [x, y] = h.position;
    return { x1: X(upright ? x : x - half), y1: Y(upright ? y + half : y), x2: X(upright ? x : x + half), y2: Y(upright ? y - half : y) };
  });
  for (const g of grips) out.push(`<line data-handle="" x1="${px(g.x1)}" y1="${px(g.y1)}" x2="${px(g.x2)}" y2="${px(g.y2)}" stroke="${c.ink}" stroke-width="2.2" stroke-linecap="round"/>`);
  for (const { part, box: { min: a, max: b } } of solids) {
    if (!FRONT_KINDS.includes(part.kind)) continue;
    const l = X(a[0]), r = X(b[0]), t = Y(b[1]), h = (b[1] - a[1]) * scale, drawer = part.kind === 'DRAWER_FRONT' || part.kind === 'PULLOUT_FRONT';
    if (drawer && !own) out.push(`<line data-drawer="${svgText(part.id)}" x1="${px(l + (r - l) * 0.35)}" y1="${px(t + h * 0.2)}" x2="${px(l + (r - l) * 0.65)}" y2="${px(t + h * 0.2)}" stroke="${c.ink}" stroke-width="2.2" stroke-linecap="round"/>`);
    const id = partNumber(part.id);
    const wide = textWidth(id, 10), x = drawer ? l + (r - l) * 0.86 : (l + r) / 2;
    /* pe un sertar ingust numarul ar sta peste maner: coboara sub el */
    const over = grips.some((g) => g.x1 - 3 < x + wide / 2 && g.x2 + 3 > x - wide / 2 && g.y1 - 6 < t + h / 2 && g.y2 + 6 > t + h / 2), y = over ? t + h * 0.78 : t + h / 2;
    if (labels && r - l > wide + 6 && h > (over ? 34 : 12)) out.push(textAt(x, y, id, 10, { fill: c.ink, anchor: 'middle', bold: true }));
  }

  /* cotele: latimea jos, carcasa si soclul in dreapta, inaltimea de la podea in stanga */
  const floor = Y(0), tick = (x: number, y: number) => `M${px(x - 3)} ${px(y + 3)}L${px(x + 3)} ${px(y - 3)}`;
  const across = floor + 16, side = X(x1) + 14, whole = X(x0) - 14;
  let ticks = tick(X(-half), across) + tick(X(half), across) + tick(side, Y(roof)) + tick(side, Y(plinth));
  out.push(lineAt(X(-half), across, X(half), across, c.ink, 0.8), textAt(X(0), across + 10, mm(cabinet.W), 11, { fill: c.ink, anchor: 'middle', bold: true }));
  out.push(lineAt(side, Y(roof), side, plinth ? floor : Y(plinth), c.ink, 0.8), textAt(side + 9, (Y(roof) + Y(plinth)) / 2, mm(cabinet.H), 11, { fill: c.ink, anchor: 'middle', bold: true, turn: true }));
  if (plinth) {
    ticks += tick(side, floor) + tick(whole, Y(roof)) + tick(whole, floor);
    out.push(textAt(side + 9, (Y(plinth) + floor) / 2, mm(plinth), 9, { fill: c.ink, anchor: 'middle', turn: true }));
    out.push(lineAt(whole, Y(roof), whole, floor, c.ink, 0.8), textAt(whole - 9, (Y(roof) + floor) / 2, mm(roof), 11, { fill: c.ink, anchor: 'middle', turn: true }), lineAt(X(x0) - 4, floor, X(x1) + 4, floor, c.ink, 1.4));
  }
  out.push(`<path d="${ticks}" stroke="${c.ink}" stroke-width="1.1"/>`);
  const H = Math.ceil(across + 20), title = DRAWING_TEXTS[options.locale ?? 'ro'].frontTitle(cabinet.no, options.cabinetName ?? cabinet.name, `${mm(cabinet.W)} × ${mm(cabinet.H)}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${svgText(title)}" font-family="${SVG_FONT}" data-cabinet="${svgText(cabinet.no)}">${out.join('')}</svg>`;
}
