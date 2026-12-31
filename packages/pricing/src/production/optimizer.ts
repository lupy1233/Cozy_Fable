/* Productie: planul de debitare (cate placi, cum se taie). Separat de nesting-ul din pret (cut-list.js), care ramane
   neschimbat: planul de aici nu schimba niciodata un pret.

   Taieturi complete (ghilotina) in cel mult 3 faze, ca pe formatizat sau pe fierastraul de placi: fasii → bucati → retaieri.
     1. prima solutie: placa se umple cu fasii, fiecare fasie e un rucsac de bucati, fiecare bucata un teanc de piese cu
        aceeasi latime; piesele ramase pe placi goale primesc valoare mai mare la incercarea urmatoare
     2. imbunatatirea: cele mai slabe placi + cateva la intamplare se desfac si se refac; castiga mai putine placi, apoi
        risipa stransa pe putine placi (adica un rest mare, de pastrat)
     3. ultima placa se reaseaza ca restul cel mai mare sa fie cat mai mare
   Determinist: aceeasi lista da acelasi plan pe orice calculator. Limita e un numar de pasi, nu timpul.

   Fibra: lungimea placii (X) = directia fibrei; o piesa cu fibra nu se roteste. Calculul se face in mm intregi. */
import type { CutMaterialPlan, CutOffcut, CutPlacement, CutPlan, CutSettings, CutSheet, CutStep, ProductionMaterial, ProductionPart } from './types';

export const DEFAULT_CUT_SETTINGS: CutSettings = { kerfMm: 4, marginMm: 10, minOffcutMm: 250 };

/* pasii de calcul pentru un material: sub 0,15 s la limita de sus */
const WORK_MAX = 1e8, WORK_BASE = 2e7, WORK_PER_PIECE = 5e5;
/* pasii pentru tot proiectul: la zeci de materiale fiecare cauta mai putin (un proiect obisnuit nu ajunge aici) */
const WORK_PROJECT = 6e8;
/* listele mici se incearca din trei porniri, cat timp planul are mai multe placi decat aria pieselor */
const SMALL_PIECES = 200, SMALL_SEEDS = [2, 3];
const budgetOf = (pieces: number): number => Math.min(WORK_MAX, WORK_BASE + WORK_PER_PIECE * pieces);
const MAX_STARTS = 40, MAX_ITEMS = 48, MAX_HEIGHTS = 40, STACK_NODES = 60, STACKS_PER_WIDTH = 6, MAX_ROWS = 14;
/* prima solutie se face mereu pana la capat; la sute de cote diferite se scurteaza cautarea, nu calitatea (piesele se completeaza usor) */
const MANY_TYPES = 250, HUGE_TYPES = 800, MAX_HEIGHTS_MANY = 14, MAX_HEIGHTS_HUGE = 7;
/* o retaiere in plus costa timp la fierastrau: cat o fasie mica de placa (1 = o placa intreaga) */
const RECUT_PENALTY = 0.001;
const EPS = 1e-9;

/* piese cu aceeasi cota si aceeasi regula de fibra; cotele sunt marite cu panza */
interface PieceType { l: number; w: number; grain: boolean; qty: number; items: { part: ProductionPart; left: number }[] }
/* piesa asezata intr-o directie: a = de-a lungul fasiei, b = de-a latul ei */
interface Entry { t: number; a: number; b: number; turned: boolean }
/* `per` = cat valoreaza pe mm de fasie */
interface Stack { a: number; value: number; per: number; penalty: number; copies: number; rows: { row: Entry; n: number }[] }
interface Strip { h: number; value: number; area: number; stacks: Stack[]; use: [number, number][] }
/* dir 0 = fasii pe lungimea placii, stivuite pe latime; dir 1 = fasii de-a curmezisul, stivuite pe lungime */
type Dir = 0 | 1;
interface Pattern { dir: Dir; strips: Strip[]; value: number; area: number; used: number; use: [number, number][] }

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/* valorile se rotunjesc: Math.pow poate diferi la ultima cifra intre doua motoare JS */
const worth = (share: number, power: number, weight: number): number => Math.max(1e-6, Math.round(Math.pow(share, power) * weight * 1e7) / 1e7);

/* memoria de lucru a unei cautari, aceeasi la toate fasiile ei */
interface Scratch {
  /* rucsacul (`fill`): cat ocupa si cat valoreaza fiecare bucata, cea mai buna valoare pe mm de la ea incolo; starile, nivel dupa nivel */
  size: Int32Array; gain: Float64Array; rest: Float64Array; at: Int32Array; sum: Float64Array; from: Int32Array;
  /* randurile unui teanc (`stack`): inaltimea, valoarea, valoarea pe mm si cate piese au ramas; apoi incercarea si cel mai bun raspuns */
  rowB: Int32Array; rowV: Float64Array; rowD: Float64Array; rowLeft: Int32Array; count: Int32Array; picked: Int32Array; roomAt: Int32Array; sumAt: Float64Array;
}
const scratchFor = (L: number, W: number): Scratch => {
  const n = Math.max(MAX_ITEMS, MAX_HEIGHTS) + 1, states = n * (Math.max(L, W) + 1), ints = (k: number) => new Int32Array(k), reals = (k: number) => new Float64Array(k), r = MAX_ROWS + 1;
  return {
    size: ints(n), gain: reals(n), rest: reals(n + 1), at: ints(states), sum: reals(states), from: ints(n + 1),
    rowB: ints(r), rowV: reals(r), rowD: reals(r), rowLeft: ints(r), count: ints(r), picked: ints(r), roomAt: ints(r), sumAt: reals(r),
  };
};

class Packer {
  work = 0;
  readonly along: [number, number];
  readonly across: [number, number];
  readonly area: Float64Array;
  readonly heights: [number[], number[]];
  private readonly entries: [Entry[], Entry[]] = [[], []];
  private readonly groups: [number[], number[]];     // unde incepe fiecare latime in `entries`, plus capatul
  private readonly heightAt: [number[], number[]];   // inaltimea fiecarei piese din `entries`, ca loc in `heights`
  /* piesele fiecarei latimi si latimile intre ele, de la cea mai valoroasa pe mm, pentru valorile din `rankedFor` */
  private readonly ranked: [Entry[], Entry[]];
  private readonly density: [Float64Array, Float64Array];
  private readonly widths: [number[], number[]];
  private readonly rankedFor: [Float64Array | null, Float64Array | null] = [null, null];
  private readonly bound: Float64Array;
  private readonly order: Int32Array;
  private readonly used: Int32Array;
  private readonly rows: Entry[] = [];
  private readonly many: boolean;

  constructor(readonly types: PieceType[], L: number, W: number, private readonly scratch: Scratch) {
    this.along = [L, W];
    this.across = [W, L];
    this.area = Float64Array.from(types, (t) => t.l * t.w);
    this.used = new Int32Array(types.length);
    this.many = types.length > MANY_TYPES;
    types.forEach((t, i) => {
      for (const dir of [0, 1] as const) {
        for (const turned of t.grain || t.l === t.w ? [false] : [false, true]) {
          const x = turned ? t.w : t.l, y = turned ? t.l : t.w;
          const a = dir ? y : x, b = dir ? x : y;
          if (a <= this.along[dir] && b <= this.across[dir]) this.entries[dir].push({ t: i, a, b, turned });
        }
      }
    });
    this.heights = this.entries.map((es) => [...new Set(es.map((e) => e.b))].sort((p, q) => q - p)) as [number[], number[]];
    for (const es of this.entries) es.sort((p, q) => p.a - q.a || q.b - p.b || p.t - q.t);
    this.groups = this.entries.map((es) => [...es.flatMap((e, i) => (i && es[i - 1].a === e.a ? [] : [i])), es.length]) as [number[], number[]];
    this.heightAt = this.entries.map((es, dir) => { const at = new Map(this.heights[dir].map((h, i) => [h, i])); return es.map((e) => at.get(e.b) as number); }) as [number[], number[]];
    this.ranked = [this.entries[0].slice(), this.entries[1].slice()];
    this.density = [new Float64Array(this.entries[0].length), new Float64Array(this.entries[1].length)];
    this.widths = [this.groups[0].slice(0, -1).map((_, g) => g), this.groups[1].slice(0, -1).map((_, g) => g)];
    this.bound = new Float64Array(Math.max(this.groups[0].length, this.groups[1].length));
    this.order = new Int32Array(this.bound.length);
  }

  /* valorile sunt aceleasi la toate fasiile unei incercari: ordinea dupa ele se face o singura data */
  private rank(dir: Dir, v: Float64Array): void {
    const es = this.ranked[dir], groups = this.groups[dir], density = this.density[dir], bound = this.bound;
    const before = (p: Entry, q: Entry): number => v[q.t] / q.b - v[p.t] / p.b || q.b - p.b || p.t - q.t || Number(p.turned) - Number(q.turned);
    for (let g = 0; g + 1 < groups.length; g++) {
      const from = groups[g], to = groups[g + 1];
      if (to - from > 1) { const own = es.slice(from, to).sort(before); for (let i = from; i < to; i++) es[i] = own[i - from]; }
      for (let i = from; i < to; i++) density[i] = v[es[i].t] / es[i].b;
      bound[g] = density[from] / es[from].a;
    }
    this.widths[dir].sort((p, q) => bound[q] - bound[p] || p - q);
    this.rankedFor[dir] = v;
  }

  /* starile unui rucsac de marime A cu primele n bucati din `size` / `gain`, dupa fiecare bucata (nivelul k = cu primele k). Se tin doar
     lungimile la care chiar se ajunge, fara cele care au alta mai scurta la fel de buna si fara cele care, umplute perfect cu ce mai
     urmeaza, tot nu ajung la `least` (o alegere stiuta). Alegerea buna iese aceeasi ca din tabelul cu fiecare mm si fiecare bucata: la
     egalitate, fara bucata din urma. `again` = o bucata se poate pune de oricate ori */
  private fill(n: number, A: number, least: number, again: boolean): void {
    const { size, gain, rest, at, sum, from } = this.scratch, sure = least - 1e-6;
    rest[n] = 0;
    for (let k = n - 1; k >= 0; k--) rest[k] = Math.max(rest[k + 1], gain[k] / size[k]);
    at[0] = 0; sum[0] = 0; from[0] = 0; from[1] = 1;
    for (let k = 0; k < n; k++) {
      const a = size[k], value = gain[k], density = rest[again ? k : k + 1], end = from[k + 1];
      let i = from[k], j = again ? end : i, z = end, top = -Infinity;
      for (;;) {
        const p = i < end ? at[i] : A + 1, q = j < (again ? z : end) ? at[j] + a : A + 1;
        if (p > A && q > A) break;
        const c = p <= q ? p : q, x = p <= q ? sum[i++] : sum[j++] + value;
        if (x <= top + EPS || x + (A - c) * density < sure) continue;
        if (z > end && at[z - 1] === c) z--;
        at[z] = c; sum[z++] = top = x;
      }
      from[k + 2] = z;
    }
  }

  /* cat valoreaza cel mult primele k bucati in lungimea c */
  private reach(k: number, c: number): number {
    const { at, sum, from } = this.scratch, start = from[k];
    let lo = start, hi = from[k + 1];
    while (lo < hi) { const m = (lo + hi) >> 1; if (at[m] <= c) lo = m + 1; else hi = m; }
    return lo > start ? sum[lo - 1] : -Infinity;
  }

  /* cel mai bun teanc din primele n randuri pregatite, in inaltimea h; cate bucati din fiecare rand ramane in `picked` (false = niciunul) */
  private stack(n: number, h: number): boolean {
    const { rowB, rowV, rowD, rowLeft, count, picked, roomAt, sumAt } = this.scratch;
    let nodes = 0, value = 0, found = false, i = 0;
    roomAt[0] = h; sumAt[0] = 0;
    for (;;) {
      const room = roomAt[i], sum = sumAt[i];
      if (sum > value + EPS) { value = sum; found = true; for (let k = 0; k < n; k++) picked[k] = count[k]; }
      if (i < n && ++nodes <= STACK_NODES && sum + room * rowD[i] > value + EPS) count[i] = Math.min(Math.floor(room / rowB[i]), rowLeft[i]);
      else {
        /* inapoi la ultimul rand care mai poate avea o bucata mai putin */
        i--;
        while (i >= 0 && !count[i]) i--;
        if (i < 0) break;
        count[i]--;
      }
      roomAt[i + 1] = roomAt[i] - count[i] * rowB[i]; sumAt[i + 1] = sumAt[i] + count[i] * rowV[i];
      i++;
    }
    this.work += nodes * 4;
    return found;
  }

  /* cea mai buna fasie de inaltime h din piesele ramase; v = cat valoreaza fiecare tip */
  strip(dir: Dir, h: number, rem: Int32Array, v: Float64Array, banned: ReadonlySet<Entry> | null = null): Strip | null {
    if (this.rankedFor[dir] !== v) this.rank(dir, v);
    const entries = this.ranked[dir], density = this.density[dir], groups = this.groups[dir], { bound, order, rows, scratch } = this, A = this.along[dir];
    const { rowB, rowV, rowD, rowLeft, picked, size, gain } = scratch, options: Stack[] = [];
    /* cat poate valora cel mult un teanc din fiecare latime, pe mm de fasie: latimile se incearca de la cea mai buna si se opreste
       cand rucsacul are deja destule bucati mai bune decat orice ar mai urma (acelasi rezultat, dar la mii de tipuri de multe ori mai repede) */
    let live = 0;
    for (const g of this.widths[dir]) {
      for (let i = groups[g]; i < groups[g + 1]; i++) {
        const e = entries[i];
        if (rem[e.t] <= 0 || e.b > h || banned?.has(e)) continue;
        const top = (bound[g] = (density[i] * h) / e.a);
        let z = live++;
        for (; z > 0 && (bound[order[z - 1]] < top || (bound[order[z - 1]] === top && order[z - 1] > g)); z--) order[z] = order[z - 1];
        order[z] = g;
        break;
      }
    }
    this.work += entries.length;
    /* `options` sta in ordinea rucsacului si nu trece de MAX_ITEMS bucati; `made` = cate s-au facut in total, `worst` = ultima care conteaza */
    let made = 0, worst = 0;
    for (let o = 0; o < live; o++) {
      const g = order[o], a = entries[groups[g]].a;
      if (made >= MAX_ITEMS && worst > bound[g] + EPS) break;
      let n = 0;
      for (let i = groups[g]; i < groups[g + 1] && n < MAX_ROWS; i++) {
        const e = entries[i];
        if (rem[e.t] <= 0 || e.b > h || banned?.has(e)) continue;
        rows[n] = e; rowB[n] = e.b; rowV[n] = v[e.t]; rowD[n] = density[i]; rowLeft[n++] = rem[e.t];
      }
      let room = Math.floor(A / a);
      for (let k = 0; k < STACKS_PER_WIDTH && room > 0 && this.stack(n, h); k++) {
        const list: Stack['rows'] = [];
        let value = 0, height = 0, pieces = 0, copies = room;
        for (let j = 0; j < n; j++) {
          const c = picked[j];
          if (!c) continue;
          list.push({ row: rows[j], n: c });
          value += c * rowV[j]; height += c * rowB[j]; pieces += c;
          copies = Math.min(copies, Math.floor(rowLeft[j] / c));
        }
        for (let j = 0; j < n; j++) rowLeft[j] -= picked[j] * copies;
        const penalty = RECUT_PENALTY * (pieces - 1 + (height < h ? 1 : 0)), worthIt = Math.max(1e-6, value - penalty), per = worthIt / a;
        let z = options.length;
        while (z > 0 && (options[z - 1].per < per || (options[z - 1].per === per && options[z - 1].a < a))) z--;
        options.splice(z, 0, { a, value: worthIt, per, penalty, copies, rows: list });
        /* copiile se impart in 1 + 2 + 4… */
        made += 32 - Math.clz32(copies);
        if (made <= MAX_ITEMS) worst = per;
        room -= copies;
      }
      if (made > MAX_ITEMS) {
        let z = 0;
        for (let left = MAX_ITEMS; left > 0; z++) { left -= 32 - Math.clz32(options[z].copies); worst = options[z].per; }
        options.length = z;
      }
    }
    if (!options.length) return null;
    /* rucsacul de-a lungul fasiei */
    const items: Stack[] = [], times: number[] = [];
    let greedy = 0, free = A;
    for (const o of options) {
      for (let k = 1, m = o.copies; m > 0 && items.length < MAX_ITEMS; k *= 2) {
        const c = Math.min(k, m), z = items.length;
        size[z] = o.a * c; gain[z] = o.value * c;
        if (size[z] <= free) { free -= size[z]; greedy += gain[z]; }
        items.push(o); times.push(c); m -= c;
      }
    }
    this.fill(items.length, A, greedy, false);
    /* pasii se numara ca la tabelul intreg: ei hotarasc cat se cauta, deci planul ramane acelasi */
    this.work += items.length * A;
    const stacks: Stack[] = [], types: number[] = [], used = this.used;
    for (let k = items.length - 1, c = A; k >= 0; k--) {
      if (!(this.reach(k, c - size[k]) + gain[k] > this.reach(k, c) + EPS)) continue;
      const s = items[k];
      c -= size[k];
      for (let z = 0; z < times[k]; z++) stacks.push(s);
      for (const { row: { t }, n } of s.rows) { if (!used[t]) types.push(t); used[t] += times[k] * n; }
    }
    if (!stacks.length) return null;
    const use = types.map((t): [number, number] => [t, used[t]]);
    for (const t of types) used[t] = 0;
    /* acelasi tip pus si drept, si rotit poate depasi cererea: se opreste orientarea mai putin folosita */
    for (const [t, n] of use) {
      if (n <= rem[t]) continue;
      const by = [0, 0];
      for (const s of stacks) for (const { row: r, n: m } of s.rows) if (r.t === t) by[Number(r.turned)] += m;
      const next = new Set(banned ?? []), drop = by[0] >= by[1];
      for (const e of entries) if (e.t === t && e.turned === drop) next.add(e);
      return this.strip(dir, h, rem, v, next);
    }
    let value = 0, area = 0, height = 0;
    for (const s of stacks) {
      let y = 0;
      for (const { row: r, n } of s.rows) { y += n * r.b; value += n * v[r.t]; area += n * this.area[r.t]; }
      height = Math.max(height, y);
      value -= s.penalty;
    }
    return { h: height, value, area, stacks, use };
  }

  /* inaltimile care mai au piese; la foarte multe tipuri: cele mai inalte + un esantion egal */
  private liveHeights(dir: Dir, rem: Int32Array): number[] {
    const hs = this.heights[dir], es = this.entries[dir], at = this.heightAt[dir], on = new Uint8Array(hs.length);
    for (let i = 0; i < es.length; i++) if (rem[es[i].t] > 0) on[at[i]] = 1;
    const all: number[] = [], most = this.types.length > HUGE_TYPES ? MAX_HEIGHTS_HUGE : this.many ? MAX_HEIGHTS_MANY : MAX_HEIGHTS;
    for (let i = 0; i < hs.length; i++) if (on[i]) all.push(i);
    if (all.length <= most) return all;
    const out = all.slice(0, most >> 1), head = out.length, rest = all.length - head, need = most - head;
    for (let k = 0; k < need; k++) out.push(all[head + Math.floor((k * rest) / need)]);
    return [...new Set(out)];
  }

  /* fasiile (oricate de fiecare) care umplu cel mai bine latimea C; la egalitate, cu optiuni cat mai din fata */
  private pile(options: Strip[], C: number): Strip[] {
    const { size, gain } = this.scratch, kinds: Strip[] = [], out: Strip[] = [];
    let n = 0;
    /* aceeasi fasie iese des la mai multe inaltimi cerute */
    for (const s of options) if (!n || size[n - 1] > s.h || gain[n - 1] < s.value) { size[n] = s.h; gain[n++] = s.value; kinds.push(s); }
    let greedy = 0;
    for (let free = C; ;) {
      let k = -1;
      for (let i = 0; i < n; i++) if (size[i] <= free && gain[i] > 0 && (k < 0 || gain[i] * size[k] > gain[k] * size[i])) k = i;
      if (k < 0) break;
      const c = Math.floor(free / size[k]);
      free -= c * size[k]; greedy += c * gain[k];
    }
    this.fill(n, C, greedy, true);
    for (let k = n, c = C; k > 0;) { if (this.reach(k, c) > this.reach(k - 1, c) + EPS) { out.push(kinds[k - 1]); c -= size[k - 1]; } else k--; }
    return out;
  }

  /* o placa plina cu fasii intr-o singura directie */
  private sheet(dir: Dir, demand: Int32Array, v: Float64Array, cache: (Strip | null | undefined)[]): Pattern | null {
    const rem = demand.slice(), C = this.across[dir], hs = this.heights[dir], strips: Strip[] = [];
    const fits = (s: Strip): boolean => { for (const u of s.use) if (rem[u[0]] < u[1]) return false; return true; };
    const dirty: number[] = [], live = this.liveHeights(dir, demand);
    let left = C, value = 0, area = 0;
    while (left > 0) {
      const options: Strip[] = [];
      for (const i of live) {
        if (hs[i] > left) continue;
        let s = cache[i];
        if (s === undefined || (s && !fits(s))) { s = cache[i] = this.strip(dir, hs[i], rem, v); if (strips.length && !this.many) dirty.push(i); }
        if (s && s.h <= left) options.push(s);
      }
      if (!options.length) break;
      /* rucsac nelimitat pe inaltimea fasiilor; alegerile se verifica apoi cu cererea */
      const chosen = this.pile(options, left);
      this.work += options.length * left;
      chosen.sort((p, q) => q.value / q.h - p.value / p.h || q.h - p.h);
      let any = false;
      for (const s of chosen) {
        if (!fits(s)) continue;
        for (const [t, n] of s.use) rem[t] -= n;
        strips.push(s); left -= s.h; value += s.value; area += s.area; any = true;
      }
      if (!any) break;
    }
    for (const i of dirty) cache[i] = undefined;
    if (!strips.length) return null;
    const use = new Map<number, number>();
    for (const s of strips) for (const [t, n] of s.use) use.set(t, (use.get(t) ?? 0) + n);
    return { dir, strips, value, area, used: C - left, use: [...use] };
  }

  /* toate piesele cerute → lista placilor (null = peste maxSheets) */
  solve(demand: Int32Array, v: Float64Array, maxSheets = Infinity): Pattern[] | null {
    const rem = Int32Array.from(demand), out: Pattern[] = [], cache: [(Strip | null | undefined)[], (Strip | null | undefined)[]] = [[], []];
    let left = rem.reduce((s, x) => s + x, 0);
    while (left > 0) {
      let best: Pattern | null = null;
      for (const dir of [0, 1] as const) { const s = this.sheet(dir, rem, v, cache[dir]); if (s && (!best || s.value > best.value + EPS)) best = s; }
      if (!best) return null;
      let copies = Infinity;
      for (const [t, n] of best.use) copies = Math.min(copies, Math.floor(rem[t] / n));
      for (const [t, n] of best.use) { rem[t] -= n * copies; left -= n * copies; }
      if (out.length + copies > maxSheets) return null;
      for (let k = 0; k < copies; k++) out.push(best);
    }
    return out;
  }
}

/* cel mai mare rest dreptunghiular de pe o placa (mm²): fasia libera sau capatul liber al unei fasii */
function largestOffcut(s: Pattern, p: Packer, kerf: number, min: number): number {
  const rect = (a: number, b: number): number => (Math.min(a, b) >= min ? a * b : 0);
  let best = rect(p.along[s.dir] - kerf, p.across[s.dir] - s.used - kerf);
  for (const st of s.strips) best = Math.max(best, rect(p.along[s.dir] - st.stacks.reduce((sum, g) => sum + g.a, 0) - kerf, st.h - kerf));
  return best;
}
const fill = (sheets: Pattern[], F: number): number => sheets.reduce((s, p) => s + (p.area / F) ** 2, 0);
/* mai putine placi, apoi risipa stransa pe putine placi */
const isBetter = (a: Pattern[], b: Pattern[], F: number): boolean => (a.length !== b.length ? a.length < b.length : fill(a, F) > fill(b, F) + EPS);

/* tipurile unei parti din problema au alti indici: planul se scrie inapoi pe indicii mari */
function reindex(sheets: Pattern[], map: number[]): void {
  const strips = new Set<Strip>(), stacks = new Set<Stack>();
  for (const s of new Set(sheets)) { s.use = s.use.map(([t, n]) => [map[t], n]); for (const st of s.strips) strips.add(st); }
  for (const st of strips) { st.use = st.use.map(([t, n]) => [map[t], n]); for (const g of st.stacks) stacks.add(g); }
  for (const g of stacks) g.rows = g.rows.map(({ row, n }) => ({ row: { ...row, t: map[row.t] }, n }));
}

function search(types: PieceType[], L: number, W: number, kerf: number, minOffcut: number, budget: number, seed = 1): Pattern[] {
  const scratch = scratchFor(L, W), all = new Packer(types, L, W, scratch), F = L * W, rng = mulberry32(seed);
  const demand = Int32Array.from(types, (t) => t.qty);
  const lowerBound = Math.ceil(types.reduce((s, t, i) => s + all.area[i] * t.qty, 0) / F - EPS);
  const factor = new Float64Array(types.length).fill(1);
  const values = (p: Packer, power: number, noise: number, weight?: Float64Array): Float64Array =>
    Float64Array.from(p.area, (a, i) => worth(a / F, power, (weight ? weight[i] : 1) * (noise ? 1 + noise * (rng() - 0.5) : 1)));
  let best: Pattern[] | null = null;

  /* 1. mai multe porniri; prima e cea simpla */
  for (let k = 0; k < MAX_STARTS && (k === 0 || all.work < budget * 0.3); k++) {
    const sheets = all.solve(demand, k ? values(all, 1 + 0.2 * rng(), 0.1 * rng(), factor) : values(all, 1.05, 0));
    if (!sheets) break;
    if (!best || isBetter(sheets, best, F)) best = sheets;
    /* piesele ajunse pe placi slab umplute devin mai valoroase */
    const sum = new Float64Array(types.length), n = new Float64Array(types.length);
    for (const s of sheets) for (const [t, u] of s.use) { sum[t] += (u * F) / s.area; n[t] += u; }
    for (let i = 0; i < factor.length; i++) factor[i] = 0.7 * factor[i] + 0.3 * Math.min(1.5, sum[i] / n[i]);
  }
  if (!best) throw new Error('debitare: nicio asezare gasita');

  /* 2. desface cele mai slabe placi si le reface */
  let current = best.slice(), stall = 0, spent = all.work;
  while (spent < budget && current.length > 1) {
    current.sort((p, q) => p.area - q.area);
    if (current.length <= lowerBound && stall > 400) break;
    const pickCount = Math.min(current.length, 2 + Math.floor(rng() * 4)), picked = new Set([0]);
    while (picked.size < pickCount) picked.add(rng() < 0.4 ? Math.min(current.length - 1, Math.floor(rng() * 4)) : Math.floor(rng() * current.length));
    const wanted = new Int32Array(types.length), old: Pattern[] = [], keep: Pattern[] = [];
    current.forEach((s, i) => { if (picked.has(i)) { old.push(s); for (const [t, n] of s.use) wanted[t] += n; } else keep.push(s); });
    const active: number[] = [];
    wanted.forEach((n, i) => { if (n) active.push(i); });
    const part = new Packer(active.map((i) => types[i]), L, W, scratch);
    const next = part.solve(Int32Array.from(active, (i) => wanted[i]), values(part, 0.95 + 0.35 * rng(), 0.5 * rng()), old.length);
    spent += part.work + 1000;
    stall++;
    if (next) {
      reindex(next, active);
      if (next.length < old.length || (next.length === old.length && fill(next, F) >= fill(old, F) - 0.002 * rng())) {
        current = keep.concat(next);
        if (isBetter(current, best, F)) { best = current.slice(); stall = 0; }
      }
    }
    if (stall > 1500) { current = best.slice(); stall = 401; }
  }

  /* 3. cea mai goala placa se reaseaza pentru un rest cat mai mare */
  best.sort((p, q) => q.area - p.area);
  let last = best[best.length - 1], lastOffcut = largestOffcut(last, all, kerf, minOffcut);
  const active = last.use.map(([t]) => t), wanted = Int32Array.from(last.use, ([, n]) => n), total = wanted.reduce((s, x) => s + x, 0);
  const part = new Packer(active.map((i) => types[i]), L, W, scratch), limit = Math.max(Math.min(1e7, budget), budget * 0.1);
  for (let q = 0; q < 200 && part.work < limit; q++) {
    for (const dir of [0, 1] as const) {
      const v = values(part, 1 + 0.3 * rng(), q ? 0.6 * rng() : 0), rem = Int32Array.from(wanted), strips: Strip[] = [];
      let left = part.across[dir], n = total;
      part.work += 100;
      while (n > 0) {
        let pick: Strip | null = null, top = 0;
        for (const h of part.heights[dir]) {
          if (h > left) continue;
          const s = part.strip(dir, h, rem, v);
          if (!s) continue;
          const dense = (s.area / s.h) * (1 + 0.15 * rng());
          if (dense > top) { top = dense; pick = s; }
        }
        if (!pick || pick.h > left) break;
        strips.push(pick); left -= pick.h;
        for (const [t, u] of pick.use) { rem[t] -= u; n -= u; }
      }
      if (n > 0) continue;
      const option: Pattern = { dir, strips, value: 0, area: last.area, used: part.across[dir] - left, use: active.map((_, i): [number, number] => [i, wanted[i]]) };
      const offcut = largestOffcut(option, part, kerf, minOffcut);
      if (offcut > lastOffcut) { reindex([option], active); last = option; lastOffcut = offcut; }
    }
  }
  best[best.length - 1] = last;
  return best;
}

/* ------------------------------ de la fasii la cotele de pe placa ------------------------------ */
interface PlacedRow { t: number; pos: number; size: number }
interface PlacedStack { pos: number; size: number; rows: PlacedRow[] }
interface PlacedStrip { pos: number; size: number; stacks: PlacedStack[] }
interface PlacedSheet { dir: Dir; strips: PlacedStrip[]; key: string }

/* `plan` = panza rotunjita in sus, cu care s-a calculat; cotele se scriu cu panza adevarata */
function place(s: Pattern, plan: number, kerf: number, margin: number): PlacedSheet {
  let q = margin;
  const strips = [...s.strips].sort((a, b) => b.h - a.h || b.value - a.value).map((st): PlacedStrip => {
    let p = margin, size = 0;
    const stacks = [...st.stacks].sort((a, b) => b.a - a.a || b.value - a.value).map((g): PlacedStack => {
      let r = q;
      const rows: PlacedRow[] = [];
      for (const { row, n } of g.rows) for (let k = 0; k < n; k++) { rows.push({ t: row.t, pos: r, size: row.b - plan }); r += row.b - plan + kerf; }
      size = Math.max(size, r - kerf - q);
      const pos = p;
      p += g.a - plan + kerf;
      return { pos, size: g.a - plan, rows };
    });
    const pos = q;
    q += size + kerf;
    return { pos, size, stacks };
  });
  return { dir: s.dir, strips, key: JSON.stringify([s.dir, strips]) };
}

const round = (x: number): number => Math.round(x * 100) / 100;

/* taieturile in ordinea in care se fac; `at` = muchia piesei pastrate, panza sta dincolo de ea (la dreptarea din fata: inainte) */
function cutsOf(s: PlacedSheet, L: number, W: number, margin: number): CutStep[] {
  const A = s.dir ? W : L, C = s.dir ? L : W, out: CutStep[] = [];
  const first = s.dir ? 'Y' : 'X', second = s.dir ? 'X' : 'Y';
  const push = (stage: number, axis: 'X' | 'Y', at: number, from: number, to: number) => out.push({ stage, axis, at: round(at), from: round(from), to: round(to) });
  /* dupa ultima piesa ramane doar marginea: taietura e dreptarea celeilalte laturi */
  const stageOf = (stage: number, isLast: boolean, rest: number) => (isLast && rest <= margin + 0.01 ? 0 : stage);
  if (margin > 0) push(0, first, margin, 0, A);
  s.strips.forEach((st, i) => {
    const end = st.pos + st.size;
    if (end < C - 0.01) push(stageOf(1, i === s.strips.length - 1, C - end), first, end, 0, A);
  });
  for (const st of s.strips) {
    const top = st.pos + st.size;
    if (margin > 0) push(0, second, margin, st.pos, top);
    st.stacks.forEach((g, j) => {
      const end = g.pos + g.size;
      if (end < A - 0.01) push(stageOf(2, j === st.stacks.length - 1, A - end), second, end, st.pos, top);
    });
    for (const g of st.stacks) for (const r of g.rows) { const end = r.pos + r.size; if (end < top - 0.01) push(3, first, end, g.pos, g.pos + g.size); }
  }
  return out;
}

function offcutsOf(s: PlacedSheet, L: number, W: number, settings: CutSettings): CutOffcut[] {
  const { kerfMm: kerf, marginMm: margin, minOffcutMm: min } = settings;
  const A = s.dir ? W : L, C = s.dir ? L : W, out: CutOffcut[] = [];
  const push = (p: number, q: number, along: number, across: number): void => {
    if (Math.min(along, across) < Math.max(1, min)) return;
    out.push(s.dir ? { x: round(q), y: round(p), l: round(across), w: round(along) } : { x: round(p), y: round(q), l: round(along), w: round(across) });
  };
  const lastStrip = s.strips[s.strips.length - 1], free = lastStrip.pos + lastStrip.size + kerf;
  push(margin, free, A - 2 * margin, C - margin - free);
  for (const st of s.strips) {
    const g = st.stacks[st.stacks.length - 1], end = g.pos + g.size + kerf;
    push(end, st.pos, A - margin - end, st.size);
    for (const k of st.stacks) { const r = k.rows[k.rows.length - 1], top = r.pos + r.size + kerf; push(k.pos, top, k.size, st.pos + st.size - top); }
  }
  return out.sort((a, b) => b.l * b.w - a.l * a.w || a.x - b.x || a.y - b.y);
}

/* placile la fel devin un singur desen „× n” doar daca au si aceleasi piese (aceleasi coduri) in aceleasi locuri */
function assign(sheets: PlacedSheet[], types: PieceType[], L: number, W: number, settings: CutSettings): CutSheet[] {
  const groups = new Map<string, { sheet: PlacedSheet; n: number }>();
  for (const s of sheets) { const g = groups.get(s.key); if (g) g.n += 1; else groups.set(s.key, { sheet: s, n: 1 }); }
  const out: CutSheet[] = [];
  for (const { sheet, n } of groups.values()) {
    const need = new Map<number, number>();
    for (const st of sheet.strips) for (const g of st.stacks) for (const r of g.rows) need.set(r.t, (need.get(r.t) ?? 0) + 1);
    const enough = (k: number): boolean => [...need].every(([t, c]) => types[t].items.reduce((s, i) => s + Math.floor(i.left / k), 0) >= c);
    for (let left = n; left > 0;) {
      let repeat = left;
      while (repeat > 1 && !enough(repeat)) repeat--;
      const queues = new Map<number, ProductionPart[]>();
      for (const [t, c] of need) {
        const list: ProductionPart[] = [];
        for (const item of types[t].items) while (list.length < c && item.left >= repeat) { item.left -= repeat; list.push(item.part); }
        if (list.length < c) throw new Error('debitare: piesele nu ajung');
        queues.set(t, list);
      }
      const pieces: CutPlacement[] = [];
      let area = 0;
      for (const st of sheet.strips) {
        for (const g of st.stacks) {
          for (const r of g.rows) {
            const part = (queues.get(r.t) as ProductionPart[]).shift() as ProductionPart;
            const [x, y, l, w] = sheet.dir ? [r.pos, g.pos, r.size, g.size] : [g.pos, r.pos, g.size, r.size];
            pieces.push({ partId: part.id, x: round(x), y: round(y), l, w, rotated: l !== whole(part.cutLength) });
            area += l * w;
          }
        }
      }
      out.push({ index: out.length + 1, length: L, width: W, repeat, pieces, offcuts: offcutsOf(sheet, L, W, settings), cuts: cutsOf(sheet, L, W, settings.marginMm), usage: area / (L * W) });
      left -= repeat;
    }
  }
  return out;
}

const whole = (x: number): number => Math.ceil(x - EPS);

/** planul unui material; `null` = materialul nu se debiteaza din placi (MDF vopsit, sticla) sau nu are piese;
 *  `share` = ce parte din pasii lui primeste (sub 1 doar la proiectele cu foarte multe materiale) */
export function optimizeMaterial(parts: ProductionPart[], material: ProductionMaterial, settings: CutSettings = DEFAULT_CUT_SETTINGS, share = 1): CutMaterialPlan | null {
  const own = parts.filter((p) => p.materialId === material.id && p.quantity > 0 && p.cutLength > 0 && p.cutWidth > 0);
  if (!material.sheet || !own.length) return null;
  const { length: L, width: W } = material.sheet, { kerfMm, marginMm, minOffcutMm } = settings;
  /* se calculeaza cu panza rotunjita in sus, in mm intregi: doua piese vecine au mereu loc de taietura */
  const kerf = whole(kerfMm), LI = Math.floor(L - 2 * marginMm + EPS) + kerf, WI = Math.floor(W - 2 * marginMm + EPS) + kerf;
  const types = new Map<string, PieceType>(), unplaced: CutMaterialPlan['unplaced'] = [];
  for (const p of own) {
    const l = whole(p.cutLength) + kerf, w = whole(p.cutWidth) + kerf;
    if (!((l <= LI && w <= WI) || (!p.grain && w <= LI && l <= WI))) { unplaced.push({ partId: p.id, count: p.quantity }); continue; }
    const [a, b] = p.grain ? [l, w] : [Math.max(l, w), Math.min(l, w)], key = `${p.grain ? 'g' : 'f'}${a}x${b}`;
    let t = types.get(key);
    if (!t) types.set(key, (t = { l: a, w: b, grain: p.grain, qty: 0, items: [] }));
    t.qty += p.quantity;
    t.items.push({ part: p, left: p.quantity });
  }
  const list = [...types.values()].sort((a, b) => b.l * b.w - a.l * a.w || b.l - a.l || Number(b.grain) - Number(a.grain));
  const pieceCount = list.reduce((s, t) => s + t.qty, 0);
  if (!list.length) return { materialId: material.id, sheets: [], sheetCount: 0, pieceCount: 0, usage: 0, cutLengthM: 0, unplaced };
  const budget = budgetOf(pieceCount) * share, least = Math.ceil(list.reduce((s, t) => s + t.l * t.w * t.qty, 0) / (LI * WI) - EPS);
  let patterns = search(list, LI, WI, kerf, minOffcutMm, budget);
  if (pieceCount <= SMALL_PIECES) {
    for (const seed of SMALL_SEEDS) {
      if (patterns.length <= least) break;
      const other = search(list, LI, WI, kerf, minOffcutMm, budget, seed);
      if (isBetter(other, patterns, LI * WI)) patterns = other;
    }
  }
  const sheets = assign(patterns.map((s) => place(s, kerf, kerfMm, marginMm)), list, L, W, settings);
  const sheetCount = sheets.reduce((s, x) => s + x.repeat, 0);
  return {
    materialId: material.id, sheets, sheetCount, pieceCount,
    usage: sheets.reduce((s, x) => s + x.usage * x.repeat, 0) / sheetCount,
    cutLengthM: round(sheets.reduce((s, x) => s + x.repeat * x.cuts.reduce((m, c) => m + (c.to - c.from), 0), 0) / 1000),
    unplaced,
  };
}

export function optimizeCutting(parts: ProductionPart[], materials: ProductionMaterial[], settings: CutSettings = DEFAULT_CUT_SETTINGS): CutPlan {
  const pieces = new Map<string, number>();
  for (const p of parts) if (p.materialId) pieces.set(p.materialId, (pieces.get(p.materialId) ?? 0) + p.quantity);
  const wish = materials.reduce((s, m) => { const n = m.sheet ? pieces.get(m.id) ?? 0 : 0; return n ? s + budgetOf(n) * (n <= SMALL_PIECES ? 1 + SMALL_SEEDS.length : 1) : s; }, 0);
  const share = Math.min(1, WORK_PROJECT / Math.max(1, wish));
  return { version: 1, settings, materials: materials.map((m) => optimizeMaterial(parts, m, settings, share)).filter((m): m is CutMaterialPlan => m !== null) };
}
