/* Productie: exportul STEP. Fisierul se reciteste cu un cititor independent (nu foloseste nimic din generator), care dovedeste
   pentru fiecare solid: suprafata inchisa si orientata spre afara, un singur evantai in fiecare varf, muchiile asezate pe
   ambele suprafete vecine, volumul din integrala pe fete, iar punctele din jurul gaurilor plin / gol exact ca in lista de
   prelucrari a piesei. STEP_SAMPLE=<dosar> scrie pe disc fisierele de mai jos, pentru verificarea intr-un nucleu CAD. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleKitchenL } from '../src/index';
import { stepForCabinet, stepForPart, stepForProject, stepName, stepNotes, stepString, type StepOptions } from '../src/production/export/step';
import { programProblems } from '../src/production/export/cnc';
import { boxOf, holeInWorld } from '../src/production/geometry';
import { buildProduction } from '../src/production/model';
import { programsFor } from '../src/production/programs';
import type { GrooveOp, HoleOp, MachiningOp, ProductionModel, ProductionPart, Vec3 } from '../src/production/types';
import { AZI, clona } from './harness.mjs';
import { ANSWERS, ownBody, zones } from './own-bodies';
import { ownProject } from './own-construction';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));

/* ============================== cititorul independent ============================== */
type Arg = null | '*' | number | string | { ref: number } | { word: string } | { type: string; args: Arg[] } | Arg[];
interface Record1 { type: string; args: Arg[] }
interface StepFile { header: Record1[]; data: Map<number, Record1[]> }

function readStep(text: string): StepFile {
  expect(text, 'doar ASCII').toMatch(/^[\n\x20-\x7e]*$/);
  let i = 0;
  const fail = (what: string): never => { throw new Error(`${what} la ${i}: „${text.slice(Math.max(0, i - 40), i + 40)}”`); };
  const space = () => { while (text[i] === ' ' || text[i] === '\n') i += 1; };
  const eat = (s: string) => { space(); if (!text.startsWith(s, i)) fail(`lipseste ${s}`); i += s.length; };
  const word = (): string => { space(); const m = /[A-Z_][A-Z0-9_]*/y; m.lastIndex = i; const x = m.exec(text); if (!x) return fail('cuvant'); i += x[0].length; return x[0]; };
  const str = (): string => {
    let out = '';
    for (i += 1; ; i += 1) {
      if (i >= text.length) fail('sir neinchis');
      if (text[i] === "'") { if (text[i + 1] !== "'") { i += 1; return out; } i += 1; }
      out += text[i];
    }
  };
  const list = (): Arg[] => {
    eat('('); space();
    const out: Arg[] = [];
    if (text[i] === ')') { i += 1; return out; }
    for (;;) {
      out.push(value()); space();
      if (text[i] === ')') { i += 1; return out; }
      eat(',');
    }
  };
  function value(): Arg {
    space();
    const c = text[i];
    if (c === '$') { i += 1; return null; }
    if (c === '*') { i += 1; return '*'; }
    if (c === "'") return str();
    if (c === '(') return list();
    if (c === '#') { const m = /#(\d+)/y; m.lastIndex = i; const x = m.exec(text) ?? fail('referinta'); i += x[0].length; return { ref: Number(x[1]) }; }
    if (c === '.') { const m = /\.([A-Z_]+)\./y; m.lastIndex = i; const x = m.exec(text) ?? fail('enumerare'); i += x[0].length; return { word: x[1] }; }
    if (/[-\d]/.test(c)) {
      /* real = cu punct; fara exponent, fara -0, cel mult 3 zecimale, fara zerouri la coada */
      const m = /-?\d+(\.\d*)?/y; m.lastIndex = i; const x = m.exec(text) ?? fail('numar');
      if (!/^(0|-?[1-9]\d*|0\.|-?[1-9]\d*\.|-?(0|[1-9]\d*)\.\d{0,2}[1-9])$/.test(x[0])) fail(`forma numarului ${x[0]}`);
      i += x[0].length;
      return Number(x[0]);
    }
    const type = word();
    return { type, args: list() };
  }
  const records = (): Record1[] => { const type = word(); return [{ type, args: list() }]; };

  eat('ISO-10303-21;'); eat('HEADER;');
  const header: Record1[] = [];
  for (space(); !text.startsWith('ENDSEC;', i); space()) { header.push(...records()); eat(';'); }
  eat('ENDSEC;'); eat('DATA;');
  const data = new Map<number, Record1[]>();
  for (space(); text[i] === '#'; space()) {
    const { ref } = value() as { ref: number };
    eat('='); space();
    if (data.has(ref)) fail(`#${ref} de doua ori`);
    if (text[i] === '(') {
      const parts: Record1[] = [];
      for (i += 1, space(); text[i] !== ')'; space()) parts.push(...records());
      i += 1;
      expect(parts.map((p) => p.type), 'instanta complexa in ordine alfabetica').toEqual(parts.map((p) => p.type).sort());
      data.set(ref, parts);
    } else data.set(ref, records());
    eat(';');
  }
  eat('ENDSEC;'); eat('END-ISO-10303-21;'); space();
  if (i !== text.length) fail('text dupa sfarsit');
  /* orice referinta exista */
  const walk = (a: Arg): void => {
    if (Array.isArray(a)) a.forEach(walk);
    else if (a && typeof a === 'object') { if ('ref' in a) { if (!data.has(a.ref)) fail(`#${a.ref} lipseste`); } else if ('args' in a) a.args.forEach(walk); }
  };
  for (const parts of data.values()) for (const p of parts) p.args.forEach(walk);
  return { header, data };
}
const decode = (s: string): string => s.replace(/\\X2\\([0-9A-F]+)\\X0\\/g, (_, h: string) => (h.match(/.{4}/g) as string[]).map((x) => String.fromCharCode(parseInt(x, 16))).join(''))
  .replace(/\\X4\\([0-9A-F]{8})\\X0\\/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/\\\\/g, '\\');

/* `expect` la fiecare muchie ar tine zeci de secunde */
function must(ok: boolean, what: string): void { if (!ok) throw new Error(what); }
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossOf = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: Vec3): number => Math.sqrt(dot(a, a));
interface Placement { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }
const toWorld = (p: Placement, v: Vec3): Vec3 => add(add(add(p.o, p.x, v[0]), p.y, v[1]), p.z, v[2]);

interface CurveOf { kind: 'LINE' | 'CIRCLE' | 'SPLINE'; at: (t: number) => Vec3; place?: Placement; r?: number }
/* span = parametrul curbei la cele doua capete; la cerc, unghiul */
interface EdgeOf { id: number; from: number; to: number; a: Vec3; b: Vec3; curve: CurveOf; span: [number, number]; points: Vec3[] }
interface LoopOf { uses: { edge: EdgeOf; forward: boolean }[]; points: Vec3[] }
interface FaceOf { name: string; plane: boolean; place: Placement; r: number; normalSign: number; loops: LoopOf[]; flat?: Outline[] }
/* conturul in planul fetei; pe cilindru: unghiul desfasurat si inaltimea */
interface Outline { circle?: { c: Vec3; r: number }; xy: [number, number][] }
interface SolidOf { name: string; faces: FaceOf[]; edges: EdgeOf[] }

class Reader {
  constructor(readonly file: StepFile) {}
  all(type: string): { id: number; args: Arg[] }[] {
    return [...this.file.data].flatMap(([id, parts]) => parts.filter((p) => p.type === type).map((p) => ({ id, args: p.args })));
  }
  get(ref: Arg, type: string): Arg[] {
    const id = (ref as { ref: number }).ref, found = this.file.data.get(id)?.find((p) => p.type === type);
    if (!found) throw new Error(`#${id} nu e ${type}`);
    return found.args;
  }
  is(ref: Arg, type: string): boolean { return !!this.file.data.get((ref as { ref: number }).ref)?.some((p) => p.type === type); }
  point(ref: Arg): Vec3 { return this.get(ref, 'CARTESIAN_POINT')[1] as Vec3; }
  direction(ref: Arg): Vec3 { const d = this.get(ref, 'DIRECTION')[1] as Vec3; must(length(d) === 1, 'directie de lungime gresita'); return d; }
  placement(ref: Arg): Placement {
    const [, o, z, x] = this.get(ref, 'AXIS2_PLACEMENT_3D'), Z = this.direction(z), X = this.direction(x);
    must(dot(Z, X) === 0, 'axe care nu sunt perpendiculare');
    return { o: this.point(o), z: Z, x: X, y: crossOf(Z, X) };
  }
  curve(ref: Arg): CurveOf {
    if (this.is(ref, 'LINE')) {
      const [, p, v] = this.get(ref, 'LINE'), [, d, size] = this.get(v, 'VECTOR'), o = this.point(p), dir = this.direction(d);
      must(size === 1, 'vector de lungime gresita');
      return { kind: 'LINE', at: (t) => add(o, dir, t) };
    }
    if (this.is(ref, 'CIRCLE')) {
      const [, p, r] = this.get(ref, 'CIRCLE') as [Arg, Arg, number], place = this.placement(p);
      return { kind: 'CIRCLE', place, r, at: (t) => add(add(place.o, place.x, r * Math.cos(t)), place.y, r * Math.sin(t)) };
    }
    const [, degree, controls, , closed, , mult, knots] = this.get(ref, 'B_SPLINE_CURVE_WITH_KNOTS') as [Arg, number, Arg[], Arg, { word: string }, Arg, number[], number[]];
    const c = controls.map((x) => this.point(x)), u = knots.flatMap((k, i) => Array<number>(mult[i]).fill(k));
    must(u.length === c.length + degree + 1, 'numarul de noduri');
    must(closed.word === 'T' && mult[0] === degree + 1 && mult[mult.length - 1] === degree + 1, 'spline neprinsa la capete');
    return {
      kind: 'SPLINE',
      at: (t) => {                                                         // de Boor, t in [0, 1]
        const x = u[degree] + t * (u[c.length] - u[degree]);
        let k = degree;
        while (k < c.length - 1 && x >= u[k + 1]) k += 1;
        const d = Array.from({ length: degree + 1 }, (_, j) => c[j + k - degree]);
        for (let r = 1; r <= degree; r++) for (let j = degree; j >= r; j--) {
          const i = j + k - degree, a = (x - u[i]) / (u[i + degree - r + 1] - u[i]);
          d[j] = add([d[j - 1][0] * (1 - a), d[j - 1][1] * (1 - a), d[j - 1][2] * (1 - a)], d[j], a);
        }
        return d[degree];
      },
    };
  }
  solid(id: number): SolidOf {
    const [name, shell] = this.get({ ref: id }, 'MANIFOLD_SOLID_BREP') as [string, Arg];
    const edges = new Map<number, EdgeOf>();
    const edge = (ref: Arg): EdgeOf => {
      const key = (ref as { ref: number }).ref, known = edges.get(key);
      if (known) return known;
      const [, a, b, c, same] = this.get(ref, 'EDGE_CURVE') as [Arg, { ref: number }, { ref: number }, Arg, { word: string }];
      must(same.word === 'T', 'sensul muchiei');
      const p = this.point(this.get(a, 'VERTEX_POINT')[1]), q = this.point(this.get(b, 'VERTEX_POINT')[1]), curve = this.curve(c);
      let points: Vec3[], span: [number, number] = [0, 1];
      if (curve.kind === 'LINE') {
        /* sensul muchiei = sensul dreptei, capetele pe ea */
        const t0 = dot(add(p, curve.at(0), -1), add(curve.at(1), curve.at(0), -1)), t1 = dot(add(q, curve.at(0), -1), add(curve.at(1), curve.at(0), -1));
        must(t1 > t0 + 0.04, 'muchie prea scurta sau in sens opus dreptei');
        for (const [t, v] of [[t0, p], [t1, q]] as [number, Vec3][]) must(length(add(curve.at(t), v, -1)) < 1e-9, 'varful nu e pe dreapta');
        points = [p, q]; span = [t0, t1];
      } else if (curve.kind === 'CIRCLE' && a.ref !== b.ref) {
        /* arc: de la primul varf la al doilea, in sensul cercului */
        const { o, x, y } = curve.place as Placement, angle = (v: Vec3) => Math.atan2(dot(add(v, o, -1), y), dot(add(v, o, -1), x));
        span = [angle(p), angle(q)];
        if (span[1] <= span[0]) span[1] += 2 * Math.PI;
        for (const [t, v] of [[span[0], p], [span[1], q]] as [number, Vec3][]) must(length(add(curve.at(t), v, -1)) < 0.001, 'capatul arcului nu e pe cerc');
        points = [p, ...Array.from({ length: 95 }, (_, i) => curve.at(span[0] + ((span[1] - span[0]) * (i + 1)) / 96)), q];
      } else {
        must(a.ref === b.ref, 'curba inchisa: un singur varf');
        const n = curve.kind === 'CIRCLE' ? 96 : 128;
        const start = curve.kind === 'CIRCLE' ? Math.atan2(dot(add(p, (curve.place as Placement).o, -1), (curve.place as Placement).y), dot(add(p, (curve.place as Placement).o, -1), (curve.place as Placement).x)) : 0;
        points = Array.from({ length: n + 1 }, (_, i) => curve.at(curve.kind === 'CIRCLE' ? start + (2 * Math.PI * i) / n : i / n));
        if (curve.kind === 'CIRCLE') span = [0, 2 * Math.PI];
        must(length(add(points[0], p, -1)) < 1e-9 && length(add(points[n], p, -1)) < 1e-9, 'varful nu e pe curba');
      }
      const e: EdgeOf = { id: key, from: a.ref, to: b.ref, a: p, b: q, curve, span, points };
      edges.set(key, e);
      return e;
    };
    const faces = (this.get(shell, 'CLOSED_SHELL')[1] as Arg[]).map((f): FaceOf => {
      const [title, bounds, surface, same] = this.get(f, 'ADVANCED_FACE') as [string, Arg[], Arg, { word: string }];
      const plane = this.is(surface, 'PLANE'), args = this.get(surface, plane ? 'PLANE' : 'CYLINDRICAL_SURFACE');
      must(bounds.every((b, i) => this.is(b, 'FACE_OUTER_BOUND') === (i === 0)), 'un singur contur, primul');
      const loops = bounds.map((b, i): LoopOf => {
        const [, loop, along] = this.get(b, i === 0 ? 'FACE_OUTER_BOUND' : 'FACE_BOUND') as [Arg, Arg, { word: string }];
        must(along.word === 'T', 'sensul buclei');
        const uses = (this.get(loop, 'EDGE_LOOP')[1] as Arg[]).map((o) => {
          const [, , , e, forward] = this.get(o, 'ORIENTED_EDGE') as [Arg, Arg, Arg, Arg, { word: string }];
          return { edge: edge(e), forward: forward.word === 'T' };
        });
        return { uses, points: uses.flatMap((u) => (u.forward ? u.edge.points : [...u.edge.points].reverse()).slice(0, -1)) };
      });
      return { name: title, plane, place: this.placement(args[1]), r: plane ? 0 : (args[2] as number), normalSign: same.word === 'T' ? 1 : -1, loops };
    });
    return { name, faces, edges: [...edges.values()] };
  }
}

/* ---- topologia: inchis, orientat, varietate; intoarce genul (cate tuneluri are solidul) ---- */
function checkTopology(s: SolidOf): number {
  const uses = new Map<number, boolean[]>(), fans = new Map<number, Map<string, string>>(), vertices = new Set<number>();
  let rings = 0;
  s.faces.forEach((f) => {
    rings += f.loops.length - 1;
    for (const { uses: loop } of f.loops) loop.forEach((u, i) => {
      const next = loop[(i + 1) % loop.length], end = u.forward ? u.edge.to : u.edge.from;
      must((next.forward ? next.edge.from : next.edge.to) === end, `${s.name}: bucla intrerupta`);
      uses.set(u.edge.id, [...(uses.get(u.edge.id) ?? []), u.forward]);
      vertices.add(end);
      const fan = fans.get(end) ?? new Map<string, string>();
      fans.set(end, fan.set(`${u.edge.id}${u.forward}`, `${next.edge.id}${!next.forward}`));
    });
  });
  for (const [id, x] of uses) must(x.length === 2 && x[0] !== x[1], `${s.name}: muchia #${id} nu e folosita de doua ori, in sensuri opuse`);
  for (const [v, fan] of fans) {
    const start = [...fan.keys()][0];
    let n = 0, at = start;
    do { at = fan.get(at) as string; n += 1; } while (at !== start && at !== undefined && n <= fan.size);
    must(n === fan.size, `${s.name}: varful #${v} are mai multe evantaie`);
  }
  /* o singura bucata: toate fetele legate prin muchii */
  const owner = new Map<number, number[]>();
  s.faces.forEach((f, i) => f.loops.forEach((l) => l.uses.forEach((u) => owner.set(u.edge.id, [...(owner.get(u.edge.id) ?? []), i]))));
  const seen = new Set([0]), queue = [0];
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    for (const l of s.faces[i].loops) for (const u of l.uses) for (const j of owner.get(u.edge.id) as number[]) if (!seen.has(j)) { seen.add(j); queue.push(j); }
  }
  must(seen.size === s.faces.length, `${s.name}: mai multe bucati`);
  const chi = vertices.size - uses.size + s.faces.length - rings;
  must(chi % 2 === 0 && chi <= 2, `${s.name}: Euler ${chi}`);
  return 1 - chi / 2;
}

/* ---- geometria: muchiile pe suprafetele vecine, buclele cu fata in stanga lor ---- */
function checkGeometry(s: SolidOf): void {
  for (const f of s.faces) for (const { points } of f.loops) for (const p of points) {
    const d = add(p, f.place.o, -1);
    const off = f.plane ? Math.abs(dot(d, f.place.z)) : Math.abs(length(add(d, f.place.z, -dot(d, f.place.z))) - f.r);
    if (off > 0.0025) throw new Error(`${s.name}: muchia iese din suprafata cu ${off}`);
  }
}

/* ---- volumul, din integrala pe fete (cu semn: un solid intors pe dos iese negativ) ---- */
function volumeOf(s: SolidOf, steps = 256): number {
  let v = 0;
  for (const f of s.faces) {
    if (f.plane) {
      const n: Vec3 = [f.place.z[0] * f.normalSign, f.place.z[1] * f.normalSign, f.place.z[2] * f.normalSign];
      let area = 0;
      for (const { uses, points } of f.loops) {
        const { curve } = uses[0].edge;
        if (uses.length === 1 && curve.kind === 'CIRCLE') { area += Math.PI * (curve.r as number) ** 2 * dot((curve.place as Placement).z, n) * (uses[0].forward ? 1 : -1); continue; }
        points.forEach((p, i) => { area += dot(crossOf(p, points[(i + 1) % points.length]), n) / 2; });
        /* ce ramane intre coardele poligonului si arc */
        for (const { edge: { curve: c, span }, forward } of uses) {
          if (c.kind !== 'CIRCLE') continue;
          const step = (span[1] - span[0]) / 96;
          area += 96 * ((c.r as number) ** 2 / 2) * (step - Math.sin(step)) * dot((c.place as Placement).z, n) * (forward ? 1 : -1);
        }
      }
      must(area > 0, `${s.name}: o fata cu aria negativa`);
      v += (dot(f.place.o, n) * area) / 3;
    } else {
      const at = (x: Vec3) => { const d = add(x, f.place.o, -1); return [Math.atan2(dot(d, f.place.y), dot(d, f.place.x)), dot(d, f.place.z)]; };
      for (const { uses } of f.loops) for (const { edge, forward } of uses) {
        if (edge.curve.kind === 'LINE') continue;                              // cusatura: unghi constant
        /* pe cercul intreg erorile pasilor se anuleaza intre ele; pe arc nu */
        const n = edge.curve.kind !== 'CIRCLE' ? steps : edge.from === edge.to ? 96 : 4096, [from, to] = edge.span;
        let [t0, h0] = at(edge.curve.at(from)), sum = 0;
        for (let i = 1; i <= n; i++) {
          const [t1, h1] = at(edge.curve.at(from + ((to - from) * i) / n));
          let dt = t1 - t0;
          if (dt > Math.PI) dt -= 2 * Math.PI; else if (dt < -Math.PI) dt += 2 * Math.PI;
          const mid = t0 + dt / 2, radial = dot(f.place.o, f.place.x) * Math.cos(mid) + dot(f.place.o, f.place.y) * Math.sin(mid);
          sum += ((h0 + h1) / 2) * (radial + f.r) * f.r * dt;
          t0 = t1; h0 = h1;
        }
        v -= (forward ? sum : -sum) / 3;
      }
    }
  }
  return v;
}

/* ---- un punct e in material? Raza intr-o directie oarecare; numarul de treceri prin fete ---- */
function outlines(f: FaceOf): Outline[] {
  const { o, x, y, z } = f.place;
  return f.loops.map(({ uses, points }): Outline => {
    const { curve } = uses[0].edge;
    if (f.plane && uses.length === 1 && curve.kind === 'CIRCLE') return { circle: { c: (curve.place as Placement).o, r: curve.r as number }, xy: [] };
    let turn = 0, last = 0;
    return {
      xy: (f.plane ? points : [...points, points[0]]).map((v, i): [number, number] => {
        const w = add(v, o, -1);
        if (f.plane) return [dot(w, x), dot(w, y)];
        const raw = Math.atan2(dot(w, y), dot(w, x));
        if (i > 0) { if (raw - last > Math.PI) turn -= 2 * Math.PI; else if (raw - last < -Math.PI) turn += 2 * Math.PI; }
        last = raw;
        return [raw + turn, dot(w, z)];
      }),
    };
  });
}
function inOutline(loop: [number, number][], x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}
function inSolid(s: SolidOf, p: Vec3, d: Vec3): boolean {
  let hits = 0;
  for (const f of s.faces) {
    const loops = (f.flat ??= outlines(f)), o = add(p, f.place.o, -1), { x: ex, y: ey, z: ez } = f.place;
    if (f.plane) {
      const t = -dot(o, ez) / dot(d, ez);
      if (t <= 0) continue;
      const q = add(p, d, t), rel = add(q, f.place.o, -1), x = dot(rel, ex), y = dot(rel, ey);
      if (loops.filter((l) => (l.circle ? length(add(q, l.circle.c, -1)) < l.circle.r : inOutline(l.xy, x, y))).length % 2) hits += 1;
      continue;
    }
    const ox = dot(o, ex), oy = dot(o, ey), dx = dot(d, ex), dy = dot(d, ey);
    const a = dx * dx + dy * dy, b = ox * dx + oy * dy, c = ox * ox + oy * oy - f.r * f.r, root = b * b - a * c;
    if (root <= 0) continue;
    for (const t of [(-b - Math.sqrt(root)) / a, (-b + Math.sqrt(root)) / a]) {
      if (t <= 0) continue;
      const angle = Math.atan2(oy + t * dy, ox + t * dx), h = dot(o, ez) + t * dot(d, ez);
      if (loops.filter((l) => [-2, -1, 0, 1, 2].some((k) => inOutline(l.xy, angle + 2 * Math.PI * k, h))).length % 2) hits += 1;
    }
  }
  return hits % 2 === 1;
}

/* ============================== ce ar trebui sa fie: direct din contract ============================== */
type Drawn = MachiningOp & { index: number };
/* prelucrarile desenate, dupa notele exportului */
function drawnOps(part: ProductionPart, options: StepOptions = {}): Drawn[] {
  const notes = stepNotes(part, options);
  return part.ops.flatMap((o, index): Drawn[] => {
    if (o.kind === 'HOLE' ? options.holes === false : options.grooves === false) return [];
    const n = notes.find((x) => x.op === index);
    if (n?.action === 'SKIPPED') return [];
    return [{ ...o, ...(n ? { depth: n.depth as number, through: false } : {}), index } as Drawn];
  });
}
/* distanta cu semn pana la conturul unei prelucrari: negativ = in golul ei */
function outsideOp(part: ProductionPart, o: MachiningOp, [u, v, w]: Vec3): number {
  const L = part.length, W = part.width, T = part.thickness;
  if (o.kind === 'GROOVE') {
    const alongU = Math.abs(o.u1 - o.u0) > Math.abs(o.v1 - o.v0), h = o.width / 2;
    const du = Math.max(Math.min(o.u0, o.u1) - (alongU ? 0 : h) - u, u - Math.max(o.u0, o.u1) - (alongU ? 0 : h));
    const dv = Math.max(Math.min(o.v0, o.v1) - (alongU ? h : 0) - v, v - Math.max(o.v0, o.v1) - (alongU ? h : 0));
    return Math.max(du, dv, (o.face === 'A' ? T - w : w) - o.depth);
  }
  const onFace = { A: [u - o.p, v - o.q, T - w], B: [u - o.p, v - o.q, w], L1: [u - o.p, w - o.q, v], L2: [u - o.p, w - o.q, W - v], W1: [v - o.p, w - o.q, u], W2: [v - o.p, w - o.q, L - u] }[o.face];
  return Math.max(Math.hypot(onFace[0], onFace[1]) - o.d / 2, o.through ? -1e9 : onFace[2] - o.depth);
}
function outsideBoard(part: ProductionPart, [u, v, w]: Vec3): number {
  return Math.max(-u, u - part.length, -v, v - part.width, -w, w - part.thickness);
}
/* pozitiv = in material, negativ = in gol sau afara; marimea = distanta (acoperitoare) pana la suprafata */
const material = (part: ProductionPart, ops: MachiningOp[], p: Vec3): number => Math.min(-outsideBoard(part, p), ...ops.map((o) => outsideOp(part, o, p)));

/* mulberry32: aceleasi numere la fiecare rulare */
const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* raza care trece la cativa microni de o curba de intersectie nu se poate judeca pe poligon: un raspuns neasteptat se mai cere
   in doua directii; o greseala adevarata a solidului s-ar vedea din toate */
const RAYS: Vec3[] = [[0.61237243, 0.35355339, 0.70710678], [-0.48038446, 0.32025631, -0.81649658], [0.26726124, -0.80178373, 0.53452248]];
const isSolid = (s: SolidOf, p: Vec3, expected: boolean): boolean => (inSolid(s, p, RAYS[0]) === expected || RAYS.slice(1).every((d) => inSolid(s, p, d) === expected) ? expected : !expected);

/* puncte in jurul fiecarei prelucrari (gura, peretii, fundul) si peste toata placa */
function checkMembership(s: SolidOf, part: ProductionPart, ops: Drawn[], random: () => number, perOp = 40): void {
  const points: Vec3[] = [];
  const any = (size: number) => random() * (size + 2) - 1;
  for (let i = 0; i < perOp; i++) points.push([any(part.length), any(part.width), any(part.thickness)]);
  for (const o of ops) {
    for (let i = 0; i < perOp; i++) {
      if (o.kind === 'GROOVE') {
        const t = random() * 1.1 - 0.05, spread = (random() - 0.5) * (o.width + 4);
        const alongU = Math.abs(o.u1 - o.u0) > Math.abs(o.v1 - o.v0), deep = random() * (o.depth + 2) - 0.5;
        points.push([o.u0 + t * (o.u1 - o.u0) + (alongU ? 0 : spread), o.v0 + t * (o.v1 - o.v0) + (alongU ? spread : 0), o.face === 'A' ? part.thickness - deep : deep]);
        continue;
      }
      const angle = random() * 2 * Math.PI, r = (o.d / 2) * Math.sqrt(random()) * 1.3, a = r * Math.cos(angle), b = r * Math.sin(angle);
      const deep = random() * (o.through ? part.thickness + 1 : o.depth + 2) - 0.5;
      const at = { A: [o.p + a, o.q + b, part.thickness - deep], B: [o.p + a, o.q + b, deep], L1: [o.p + a, deep, o.q + b], L2: [o.p + a, part.width - deep, o.q + b], W1: [deep, o.p + a, o.q + b], W2: [part.length - deep, o.p + a, o.q + b] }[o.face];
      points.push(at as Vec3);
    }
  }
  for (const p of points) {
    const m = material(part, ops, p);
    if (Math.abs(m) < 0.06) continue;                                        // cotele sub 0,05 mm se aliniaza
    if (isSolid(s, p, m > 0) !== m > 0) throw new Error(`${s.name}: punctul (${p.map((x) => x.toFixed(2)).join(', ')}) ar trebui sa fie ${m > 0 ? 'plin' : 'gol'} (${m.toFixed(2)})`);
  }
}

/* tot ce trebuie sa tina pentru o piesa; intoarce si volumul, genul si cilindrii cititi din fisier */
function verifyPart(part: ProductionPart, options: StepOptions = {}, random = seeded(7), perOp = 40) {
  const reader = new Reader(readStep(stepForPart(part, options))), ids = reader.all('MANIFOLD_SOLID_BREP');
  expect(ids.length).toBe(1);
  const s = reader.solid(ids[0].id), genus = checkTopology(s), volume = volumeOf(s), ops = drawnOps(part, options);
  checkGeometry(s);
  expect(volume).toBeGreaterThan(0);
  checkMembership(s, part, ops, random, perOp);
  const bores = s.faces.filter((f) => !f.plane).map((f) => {
    const axis = f.place.z.findIndex((x) => x !== 0), along = f.loops[0].points.map((p) => p[axis]);
    return { name: f.name, axis, c: f.place.o.map((x, i) => (i === axis ? 0 : x)), r: f.r, lo: Math.min(...along), hi: Math.max(...along) };
  });
  return { reader, solid: s, genus, volume, bores, ops };
}

/* ============================== piese de proba ============================== */
const part = (over: Partial<ProductionPart> = {}): ProductionPart => ({
  id: 'C1-01', cabinetId: 'k1', cabinetNo: 'C1', reperId: 'R1', name: 'Laterală', kind: 'SIDE', mat: 'corp', materialId: 'm1', materialName: 'PAL alb', materialCode: '', materialKind: 'pal',
  thickness: 18, length: 742, width: 560, cutLength: 742, cutWidth: 560, grain: false, edges: { L1: '', L2: '', W1: '', W2: '' }, perCabinet: 1, quantity: 1, boardKeys: ['0:0'],
  frames: [{ origin: [0, 0, 0], u: '+X', v: '+Y', n: '+Z' }], ops: [], ...over,
});
const hole = (face: HoleOp['face'], p: number, q: number, d: number, depth: number, more: Partial<HoleOp> = {}): HoleOp => ({ kind: 'HOLE', face, p, q, d, depth, purpose: 'OTHER', ...more });
const through = (face: HoleOp['face'], p: number, q: number, d: number): HoleOp => hole(face, p, q, d, 18, { through: true });
const groove = (face: 'A' | 'B', u0: number, v0: number, u1: number, v1: number, width: number, depth: number): GrooveOp => ({ kind: 'GROOVE', face, u0, v0, u1, v1, width, depth, purpose: 'BACK' });
const small = (ops: MachiningOp[], over: Partial<ProductionPart> = {}): ProductionPart => part({ length: 100, width: 60, ops, ...over });
const disc = (d: number): number => (Math.PI * d * d) / 4;
/* locas deschis (Rafix la polita fixa): centrul pe placa, marginea peste capatul ei. Aria = discul fara segmentul din afara placii */
const pocket = (face: 'A' | 'B', p: number, q: number, d = 20, depth = 15): HoleOp => hole(face, p, q, d, depth, { purpose: 'RAFIX_HOUSING', open: true });
const pocketArea = (d: number, k: number): number => { const r = d / 2; return disc(d) - (r * r * Math.acos(k / r) - k * Math.sqrt(r * r - k * k)); };
/* canalul de raza r pana la peretele locasului de raza R, cu axele care se taie, la distanta x intre gura si axul locasului */
function channelTo(R: number, r: number, x: number, off = 0): number {
  const n = 4000;
  let v = 0;
  for (let i = 0; i < n; i++) { const t = -Math.PI / 2 + (Math.PI * (i + 0.5)) / n, y = r * Math.sin(t); v += 2 * (r * Math.cos(t)) ** 2 * (x - Math.sqrt(R * R - (y + off) ** 2)) * (Math.PI / n); }
  return v;
}

/* exemplul lucrat din docs/23 §4: corp de baza 600 x 742 x 560, excentrice + dibluri, canal pentru spate.
   Fundul: u = de la stanga la dreapta, v = din fata spre spate, fata A in sus. Laterala stanga: u in jos, v spre spate */
const exampleBottom = (): ProductionPart => part({
  id: 'C1-02', name: 'Fund (jos)', kind: 'BOTTOM', length: 564, width: 560, ops: [
    ...[37, 517].flatMap((q) => [34, 530].map((p) => hole('B', p, q, 15, 13.5, { purpose: 'CAM' }))),
    ...(['W1', 'W2'] as const).flatMap((f) => [37, 517].map((p) => hole(f, p, 9, 8, 34, { purpose: 'CAM_BOLT_EDGE' }))),
    ...(['W1', 'W2'] as const).flatMap((f) => [69, 485].map((p) => hole(f, p, 9, 8, 25, { purpose: 'DOWEL_EDGE' }))),
    ...[85, 149, 405, 469].flatMap((q) => [20.5, 84.5, 479.5, 543.5].map((p) => hole('B', p, q, 10, 12, { purpose: 'LEG' }))),
    groove('A', 0, 546, 564, 546, 4, 8),
  ],
});
const exampleSide = (): ProductionPart => part({
  ops: [
    ...[9, 733].flatMap((p) => [37, 517].map((q) => hole('A', p, q, 5, 13, { purpose: 'CAM_BOLT_FACE' }))),
    ...[9, 733].flatMap((p) => [69, 485].map((q) => hole('A', p, q, 8, 12, { purpose: 'DOWEL_FACE' }))),
    ...[297, 329, 361, 393, 425].flatMap((y) => [37, 485].map((q) => hole('A', 742 - y, q, 5, 12, { purpose: 'SHELF_PIN' }))),
    ...[86, 118, 624, 656].map((y) => hole('A', 742 - y, 37, 5, 13, { purpose: 'HINGE_PLATE' })),
    groove('A', 0, 546, 742, 546, 4, 8),
  ],
});
const exampleDoor = (): ProductionPart => part({
  id: 'C1-03', name: 'Ușă', kind: 'DOOR', mat: 'front', length: 738, width: 596, ops: [
    ...[100, 638].map((p) => hole('A', p, 22.5, 35, 13, { purpose: 'HINGE_CUP' })),
    ...[77.5, 122.5, 615.5, 660.5].map((p) => hole('A', p, 32, 2.5, 10, { purpose: 'HINGE_SCREW' })),
    ...[688, 528].map((p) => hole('A', p, 556, 5, 18, { purpose: 'HANDLE', through: true })),
  ],
});

/* piesele pe care le vede si nucleul CAD (STEP_SAMPLE) */
const SAMPLES: Record<string, { part: ProductionPart; volume: number; genus: number; notes: number }> = {
  neteda: { part: small([]), volume: 108000, genus: 0, notes: 0 },
  sase_fete: {
    part: small([hole('A', 20, 14, 10, 8), hole('B', 71, 42, 12, 5), hole('L1', 31, 7, 6, 21), hole('L2', 83, 10, 5, 13), hole('W1', 47, 8, 4, 17), hole('W2', 17, 11, 7, 19)]),
    volume: 108000 - disc(10) * 8 - disc(12) * 5 - disc(6) * 21 - disc(5) * 13 - disc(4) * 17 - disc(7) * 19, genus: 0, notes: 0,
  },
  sase_treceri: {
    part: small([through('A', 20, 14, 10), through('B', 80, 42, 12), hole('L1', 41, 5, 4, 60, { through: true }), hole('L2', 58, 12, 5, 99), hole('W1', 27, 9, 0.5, 100, { through: true })]),
    volume: 108000 - disc(10) * 18 - disc(12) * 18 - disc(4) * 60 - disc(5) * 60 - disc(0.5) * 100, genus: 5, notes: 0,
  },
  excentric: { part: small([hole('A', 20, 20, 15, 13.5), hole('W1', 20, 9, 8, 20)]), volume: 108000 - disc(15) * 13.5 - channelTo(7.5, 4, 20), genus: 1, notes: 0 },
  excentric_decalat: { part: small([hole('B', 66, 33, 15, 13.5), hole('W2', 31, 9, 8, 34)]), volume: 108000 - disc(15) * 13.5 - channelTo(7.5, 4, 34, 2), genus: 1, notes: 0 },
  excentric_trei: {
    part: small([hole('A', 50, 30, 20, 13.5), hole('W1', 30, 9, 8, 50), hole('W2', 30, 9, 8, 50), hole('L1', 50, 9, 8, 30)]),
    volume: 108000 - disc(20) * 13.5 - 2 * channelTo(10, 4, 50) - channelTo(10, 4, 30), genus: 3, notes: 0,
  },
  excentric_putin_adanc: { part: small([hole('A', 34, 30, 15, 12), hole('W1', 30, 9, 8, 34)]), volume: 108000 - disc(15) * 12 - disc(8) * 26.3, genus: 0, notes: 1 },
  trepte: {
    part: small([through('B', 25, 30, 7), hole('B', 25, 30, 10, 1.5), hole('A', 60, 30, 12, 10), hole('B', 60, 30, 8, 8), hole('A', 85, 30, 5, 12), hole('B', 85, 30, 5, 12)]),
    volume: 108000 - disc(7) * 16.5 - disc(10) * 1.5 - disc(12) * 10 - disc(8) * 8 - disc(5) * 18, genus: 3, notes: 0,
  },
  canal_plin: { part: small([groove('A', 0, 40, 100, 40, 4, 8)]), volume: 108000 - 100 * 4 * 8, genus: 0, notes: 0 },
  canal_oprit: { part: small([groove('B', 15, 30, 80, 30, 6, 7), groove('A', 90, 0, 90, 45, 5, 6)]), volume: 108000 - 65 * 6 * 7 - 45 * 5 * 6, genus: 0, notes: 0 },
  falt: { part: small([groove('A', 0, 55, 100, 55, 12, 9)]), volume: 108000 - 100 * 11 * 9, genus: 0, notes: 0 },
  canale_in_cruce: { part: small([groove('A', 0, 20, 100, 20, 4, 8), groove('A', 40, 0, 40, 60, 6, 5), groove('B', 0, 50, 100, 50, 8, 4)]), volume: 108000 - 100 * 4 * 8 - 60 * 6 * 5 + 4 * 6 * 5 - 100 * 8 * 4, genus: 0, notes: 0 },
  gauri_in_canal: {
    /* gaura din fundul canalului (adancimea se masoara de la fata), gaura care iese in canal, gaura din muchie care il trece */
    part: small([groove('A', 0, 30, 100, 30, 14, 8), hole('A', 25, 30, 6, 12), hole('B', 60, 30, 5, 12), hole('L1', 85, 13.5, 3, 45)]),
    volume: 108000 - 100 * 14 * 8 - disc(6) * 4 - disc(5) * 10 - disc(3) * (45 - 14), genus: 2, notes: 0,
  },
  locas_deschis: { part: small([pocket('B', 9.5, 30)]), volume: 108000 - pocketArea(20, 9.5) * 15, genus: 0, notes: 0 },
  locasuri_deschise: {
    /* doua pe acelasi capat, unul pe celalalt din fata opusa, langa un canal si o gaura de trecere */
    part: small([pocket('A', 9.5, 14), pocket('A', 6, 46, 16, 12), pocket('B', 90.5, 16), groove('A', 0, 30, 100, 30, 4, 8), through('A', 60, 50, 5)]),
    volume: 108000 - pocketArea(20, 9.5) * 30 - pocketArea(16, 6) * 12 - 100 * 4 * 8 - disc(5) * 18, genus: 1, notes: 0,
  },
  exemplu_laterala: { part: exampleSide(), volume: 742 * 560 * 18 - 4 * disc(5) * 13 - 4 * disc(8) * 12 - 10 * disc(5) * 12 - 4 * disc(5) * 13 - 742 * 4 * 8, genus: 0, notes: 0 },
  exemplu_fund: { part: exampleBottom(), volume: 564 * 560 * 18 - 4 * disc(15) * 13.5 - 4 * channelTo(7.5, 4, 34) - 4 * disc(8) * 25 - 16 * disc(10) * 12 - 564 * 4 * 8, genus: 4, notes: 0 },
  exemplu_usa: { part: exampleDoor(), volume: 738 * 596 * 18 - 2 * disc(35) * 13 - 4 * disc(2.5) * 10 - 2 * disc(5) * 18, genus: 2, notes: 0 },
};

const dump = (name: string, text: string): void => { if (process.env.STEP_SAMPLE) fs.writeFileSync(path.join(process.env.STEP_SAMPLE, name), text); };
const model = (rules?: Parameters<typeof buildProduction>[3]): ProductionModel => buildProduction(clona(sampleKitchenL()), clona(catalog), { azi: AZI }, rules);

/* ============================== testele ============================== */
describe('productie — STEP: fisierul', () => {
  it('placa neteda, scrisa de mana dupa ISO 10303-21 si schema AP214', () => {
    const got = stepForPart(small([], { name: 'Raft', materialName: '' }), { date: '2026-12-25T10:00:00', title: 'Proba' }).split('\n');
    const point = (x: number, y: number, z: number) => `CARTESIAN_POINT('',(${x}.,${y}.,${z}.))`;
    expect(got.slice(0, 24)).toEqual([
      'ISO-10303-21;', 'HEADER;', "FILE_DESCRIPTION(('Proba'),'2;1');", "FILE_NAME('Proba','2026-12-25T10:00:00',(''),(''),'production STEP export','','');",
      "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", 'ENDSEC;', 'DATA;',
      "#1=APPLICATION_CONTEXT('core data for automotive mechanical design processes');", "#2=APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#1);",
      "#3=PRODUCT_CONTEXT('',#1,'mechanical');", "#4=PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design');",
      '#5=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));', '#6=(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.));', '#7=(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT());',
      "#8=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(0.01),#5,'distance_accuracy_value','');",
      "#9=DIRECTION('',(1.,0.,0.));", "#10=DIRECTION('',(-1.,0.,0.));", "#11=DIRECTION('',(0.,1.,0.));", "#12=DIRECTION('',(0.,-1.,0.));", "#13=DIRECTION('',(0.,0.,1.));", "#14=DIRECTION('',(0.,0.,-1.));",
      "#15=VECTOR('',#9,1.);", "#16=VECTOR('',#11,1.);", "#17=VECTOR('',#13,1.);",
    ]);
    const body = got.slice(24, -3).map((l) => l.replace(/^#\d+=/, '').replace(/;$/, ''));
    expect(body.slice(0, 8)).toEqual([
      "PRODUCT('C1-01','C1-01 Raft','Raft, 100 x 60 x 18 mm',(#3))", "PRODUCT_DEFINITION_FORMATION('','',#18)", "PRODUCT_DEFINITION('design','',#19,#4)",
      "(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#8))GLOBAL_UNIT_ASSIGNED_CONTEXT((#5,#6,#7))REPRESENTATION_CONTEXT('C1-01','3D'))",
      "PRODUCT_DEFINITION_SHAPE('','',#20)", point(0, 0, 0), "AXIS2_PLACEMENT_3D('',#23,#13,#9)", point(100, 0, 0),
    ]);
    /* prima fata: X = 100 (muchia W2), vazuta din afara, in sens trigonometric: (0,0) → (60,0) → (60,18) → (0,18) in (Y, Z) */
    expect(body.slice(7, 23)).toEqual([
      point(100, 0, 0), "VERTEX_POINT('',#25)", point(100, 60, 0), "VERTEX_POINT('',#27)", "LINE('',#25,#16)", "EDGE_CURVE('',#26,#28,#29,.T.)",
      point(100, 60, 18), "VERTEX_POINT('',#31)", "LINE('',#27,#17)", "EDGE_CURVE('',#28,#32,#33,.T.)",
      point(100, 0, 18), "VERTEX_POINT('',#35)", "LINE('',#35,#16)", "EDGE_CURVE('',#36,#32,#37,.T.)", "LINE('',#25,#17)", "EDGE_CURVE('',#26,#36,#39,.T.)",
    ]);
    const count = (type: string) => body.filter((l) => l.startsWith(type + '(')).length;
    expect(['VERTEX_POINT', 'LINE', 'EDGE_CURVE', 'ORIENTED_EDGE', 'EDGE_LOOP', 'FACE_OUTER_BOUND', 'FACE_BOUND', 'PLANE', 'ADVANCED_FACE', 'CLOSED_SHELL', 'MANIFOLD_SOLID_BREP'].map(count)).toEqual([8, 12, 12, 24, 6, 6, 0, 6, 6, 1, 1]);
    expect(body.filter((l) => l.startsWith('ADVANCED_FACE')).map((l) => /'(\w+)'/.exec(l)?.[1])).toEqual(['W2', 'W1', 'L2', 'L1', 'A', 'B']);
    expect(got.slice(-3)).toEqual(['ENDSEC;', 'END-ISO-10303-21;', '']);
    /* legaturile de la sfarsit: solidul in reprezentare, reprezentarea pe produs, culoarea pe solid */
    const at = (type: string) => got.findIndex((l) => l.includes(`=${type}(`)) - 6;
    const brep = at('MANIFOLD_SOLID_BREP');
    expect(got[brep + 6]).toBe(`#${brep}=MANIFOLD_SOLID_BREP('C1-01',#${brep - 1});`);
    expect(got[brep + 7]).toBe(`#${brep + 1}=ADVANCED_BREP_SHAPE_REPRESENTATION('C1-01',(#24,#${brep}),#21);`);
    expect(got[brep + 8]).toBe(`#${brep + 2}=SHAPE_DEFINITION_REPRESENTATION(#22,#${brep + 1});`);
    expect(got.slice(brep + 9, brep + 19)).toEqual([
      `COLOUR_RGB('',0.902,0.875,0.816)`, `FILL_AREA_STYLE_COLOUR('',#${brep + 3})`, `FILL_AREA_STYLE('',(#${brep + 4}))`, `SURFACE_STYLE_FILL_AREA(#${brep + 5})`, `SURFACE_SIDE_STYLE('',(#${brep + 6}))`,
      `SURFACE_STYLE_USAGE(.BOTH.,#${brep + 7})`, `PRESENTATION_STYLE_ASSIGNMENT((#${brep + 8}))`, `STYLED_ITEM('',(#${brep + 9}),#${brep})`,
      `MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(#${brep + 10}),#21)`, "PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(#18))",
    ].map((l, i) => `#${brep + 3 + i}=${l};`));
  });

  it('gaura infundata: cercurile, cusatura si sensurile, scrise de mana', () => {
    const lines = new Map(stepForPart(small([hole('A', 20, 20, 10, 8, { purpose: 'CAM' })])).split('\n').map((l) => /^#(\d+)=(.*);$/.exec(l)).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1], m[2]]));
    /* inlocuieste referintele cu textul lor, ca exemplul sa se poata citi */
    const open = (ref: string): string => (lines.get(ref) as string).replace(/#(\d+)/g, (_, r: string) => open(r));
    const find = (start: string) => [...lines].filter(([, l]) => l.startsWith(start)).map(([id]) => id);
    const dir = { px: "DIRECTION('',(1.,0.,0.))", pz: "DIRECTION('',(0.,0.,1.))" };
    const at = (x: number, y: number, z: number) => `CARTESIAN_POINT('',(${x}.,${y}.,${z}.))`, v = (z: number) => `VERTEX_POINT('',${at(25, 20, z)})`;
    const circle = (z: number) => `EDGE_CURVE('',${v(z)},${v(z)},CIRCLE('',AXIS2_PLACEMENT_3D('',${at(20, 20, z)},${dir.pz},${dir.px}),5.),.T.)`;
    const seam = `EDGE_CURVE('',${v(10)},${v(18)},LINE('',${at(25, 20, 10)},VECTOR('',${dir.pz},1.)),.T.)`;
    const use = (e: string, forward: boolean) => `ORIENTED_EDGE('',*,*,${e},${forward ? '.T.' : '.F.'})`;
    const [cylinder] = find("ADVANCED_FACE('CAM D10x8'"), [bottom] = find("ADVANCED_FACE(''"), [top] = find("ADVANCED_FACE('A'");
    /* peretele: normala spre ax (.F.), sus cercul inainte, jos cercul invers, cusatura in jos si inapoi */
    expect(open(cylinder)).toBe(`ADVANCED_FACE('CAM D10x8',(FACE_OUTER_BOUND('',EDGE_LOOP('',(${[use(circle(18), true), use(seam, false), use(circle(10), false), use(seam, true)].join(',')})),.T.)),`
      + `CYLINDRICAL_SURFACE('',AXIS2_PLACEMENT_3D('',${at(20, 20, 10)},${dir.pz},${dir.px}),5.),.F.)`);
    /* fundul: normala spre gura */
    expect(open(bottom)).toBe(`ADVANCED_FACE('',(FACE_OUTER_BOUND('',EDGE_LOOP('',(${use(circle(10), true)})),.T.)),PLANE('',AXIS2_PLACEMENT_3D('',${at(20, 20, 10)},${dir.pz},${dir.px})),.T.)`);
    /* gura: gol in fata A, parcurs invers */
    expect(open(top)).toContain(`FACE_BOUND('',EDGE_LOOP('',(${use(circle(18), false)})),.T.)),PLANE(`);
  });

  it('acelasi fisier la fiecare rulare; data doar cand e data', () => {
    const p = exampleBottom();
    expect(stepForPart(p)).toBe(stepForPart(clona(p)));
    expect(stepForPart(p)).toContain("'1970-01-01T00:00:00'");
    expect(stepForPart(p, { date: '2026-12-25T10:00:00' })).toContain("'2026-12-25T10:00:00'");
  });

  it('nume cu diacritice, ghilimele, apostrof, liniute, bare', () => {
    expect(stepString('Laterală ș ț')).toBe('Lateral\\X2\\0103\\X0\\ \\X2\\0219\\X0\\ \\X2\\021B\\X0\\');
    expect(stepString("d'Artagnan \\ x")).toBe("d''Artagnan \\\\ x");
    expect(stepString('ăâ—😀\n')).toBe('\\X2\\010300E22014\\X0\\\\X4\\0001F600\\X0\\ ');
    expect(decode(stepString('Față/spate „șțşţ” — ÎÂ 😀'))).toBe('Față/spate „șțşţ” — ÎÂ 😀');
    expect(stepName('Ușă șțşţ ĂÂÎ')).toBe('Usa stst AAI');
    expect(stepName('Fund (jos) — piesa 1')).toBe('Fund (jos) - piesa 1');
    expect(stepName('Față/spate „cutie” 5×8 ’ł')).toBe("Fata-spate cutie 5x8 ''_");
    const name = 'Ușă „d’Artă” — ţ\\ş/x', reader = new Reader(readStep(stepForPart(part({ name }))));
    const [id, title, about] = reader.all('PRODUCT')[0].args as string[];
    expect([id, title, decode(about)]).toEqual(['C1-01', "C1-01 Usa d'Arta - t-s-x", `${name}, 742 x 560 x 18 mm, PAL alb`]);
  });

  it('titlul lung incape in antet (256 de caractere)', () => {
    const { header } = readStep(stepForPart(part(), { title: 'ș'.repeat(300) }));
    for (const h of header) for (const s of (h.args as Arg[]).flat(2)) if (typeof s === 'string') expect(s.length).toBeLessThanOrEqual(256);
  });
});

describe('productie — STEP: solidele', () => {
  for (const [name, x] of Object.entries(SAMPLES)) {
    it(`${name}: inchis, orientat, volum si puncte`, () => {
      const got = verifyPart(x.part, {}, seeded(11), 150);
      expect(stepNotes(x.part).length).toBe(x.notes);
      expect(got.genus).toBe(x.genus);
      expect(Math.abs(volumeOf(got.solid, 4096) - x.volume)).toBeLessThan(0.05 + x.volume * 1e-7);
      dump(`${name}.step`, stepForPart(x.part));
      dump(`${name}.json`, JSON.stringify(x));
    });
  }

  it('cititorul prinde un solid stricat (proba verificarilor)', () => {
    const good = stepForPart(small([hole('A', 20, 20, 10, 8)]));
    const solid = (text: string) => { const r = new Reader(readStep(text)); return r.solid(r.all('MANIFOLD_SOLID_BREP')[0].id); };
    expect(checkTopology(solid(good))).toBe(0);
    /* o muchie intoarsa, o fata lipsa, un cerc mutat */
    expect(() => checkTopology(solid(good.replace(/(ORIENTED_EDGE\('',\*,\*,#\d+,)\.T\./, '$1.F.')))).toThrow();
    const shell = /CLOSED_SHELL\('',\((#\d+),/.exec(good) as RegExpExecArray;
    expect(() => checkTopology(solid(good.replace(shell[0], "CLOSED_SHELL('',(")))).toThrow();
    expect(() => { const s = solid(good.replace("(20.,20.,10.)", '(20.,20.5,10.)')); checkGeometry(s); }).toThrow();
    /* toate sensurile intoarse: topologia ramane buna, volumul iese negativ */
    const flipped = solid(good.replace(/((?:ORIENTED_EDGE|ADVANCED_FACE)\(.*,)\.([TF])\.\);/g, (_, a: string, b: string) => `${a}.${b === 'T' ? 'F' : 'T'}.);`)
      .replace(/EDGE_LOOP\('',\((.*)\)\);/g, (_, l: string) => `EDGE_LOOP('',(${l.split(',').reverse().join(',')}));`));
    expect(checkTopology(flipped)).toBe(0);
    expect(volumeOf(flipped)).toBeCloseTo(-(108000 - disc(10) * 8), 3);
  });

  it('fiecare gaura din contract se regaseste in fisier: fata, pozitia, diametrul, adancimea', () => {
    for (const p of [SAMPLES.sase_fete.part, exampleSide(), exampleBottom(), exampleDoor()]) {
      const { bores } = verifyPart(p, { grooves: false });
      const holes = p.ops.filter((o): o is HoleOp => o.kind === 'HOLE'), size = [p.length, p.width, p.thickness];
      expect(bores.length).toBe(holes.length);
      for (const o of holes) {
        /* din comentariul contractului: A / B → p = u, q = v; L → p = u, q = w; W → p = v, q = w */
        const [axis, c] = o.face === 'A' || o.face === 'B' ? [2, [o.p, o.q, 0]] : o.face[0] === 'L' ? [1, [o.p, 0, o.q]] : [0, [0, o.p, o.q]];
        const fromLow = o.face === 'B' || o.face === 'L1' || o.face === 'W1', all = size[axis as number];
        const found = bores.filter((b) => b.axis === axis && b.r === o.d / 2 && b.c.every((x, i) => x === (c as number[])[i]) && (fromLow ? b.lo === 0 : b.hi === all));
        expect(found.length, `${p.id} ${JSON.stringify(o)}`).toBe(1);
        const deep = found[0].hi - found[0].lo;
        /* canalul boltului se vede pana in peretele locasului: 34 − √(7,5² − 4²) */
        const want = o.purpose === 'CAM_BOLT_EDGE' ? 34 - Math.sqrt(7.5 ** 2 - 4 ** 2) : o.through ? all : o.depth;
        expect(Math.abs(deep - want), `${p.id} ${JSON.stringify(o)}`).toBeLessThan(0.002);
        expect(found[0].name).toBe(`${o.purpose} D${o.d}${o.through ? ' THRU' : `x${o.depth}`}`);
      }
    }
  });

  it('piesa mai lata decat lunga, grosime cu zecimale, cote cu multe zecimale', () => {
    const p = part({ length: 320, width: 720, thickness: 2.5, ops: [through('A', 100 / 3, 200 / 3, 5), hole('B', 111.11111, 22.22222, 3.3333, 1.23456)] });
    const { volume, genus } = verifyPart(p);
    expect(genus).toBe(1);
    expect(Math.abs(volume - (320 * 720 * 2.5 - disc(5) * 2.5 - disc(3.3333) * 1.23456))).toBeLessThan(0.05);
  });

  it('optiunile holes / grooves', () => {
    const p = exampleBottom(), all = 564 * 560 * 18;
    expect(verifyPart(p, { holes: false, grooves: false }).volume).toBeCloseTo(all, 3);
    expect(verifyPart(p, { holes: false }).volume).toBeCloseTo(all - 564 * 4 * 8, 3);
    expect(verifyPart(p, { grooves: false }).solid.faces.length).toBe(6 + 4 * 2 + 4 + 4 * 2 + 16 * 2);
  });
});

describe('productie — STEP: gauri care se intalnesc', () => {
  const only = (ops: MachiningOp[], over: Partial<ProductionPart> = {}) => { const p = small(ops, over); return { p, notes: stepNotes(p), ...verifyPart(p, {}, seeded(3), 120) }; };

  it('canalul care nu intra curat in locas se opreste cu 0,2 mm inainte, si se spune', () => {
    const { notes, bores, reader } = only([hole('A', 34, 30, 15, 12), hole('W1', 30, 9, 8, 34, { purpose: 'CAM_BOLT_EDGE' })]);
    expect(notes).toEqual([{ partId: 'C1-01', op: 1, action: 'SHORTENED', reason: 'MEETS_HOLE', depth: 26.3, text: 'C1-01: gaura D8 de pe muchia W1 (30, 9) e desenată pe 26.3 mm, nu pe 34 mm (întâlnește altă gaură)' }]);
    expect(bores.find((b) => b.axis === 0)).toMatchObject({ lo: 0, hi: 26.3, r: 4, name: 'CAM_BOLT_EDGE D8x34' });
    /* in antet si in descrierea piesei */
    expect((reader.file.header[0].args[0] as string[]).map(decode)).toEqual(['C1-01 Laterală', 'Desen 3D simplificat aici; adâncimile de lucru sunt în programele de găurire:', notes[0].text]);
    expect(decode(reader.all('PRODUCT')[0].args[2] as string)).toBe('Laterală, 100 x 60 x 18 mm, PAL alb, prelucrări desenate simplificat: 1 (vezi antetul fișierului)');
  });
  it('locasul din fata intra in canalul mai lat decat el: se opreste canalul', () => {
    const { notes } = only([through('A', 30, 30, 5), hole('W1', 30, 9, 8, 50)]);
    expect(notes.map((n) => [n.op, n.action, n.depth])).toEqual([[1, 'SHORTENED', 27.3]]);
  });
  it('canalul care trece dincolo de locas se deseneaza pana in locas', () => {
    const { notes, genus } = only([hole('A', 34, 30, 15, 13.5), hole('W1', 30, 9, 8, 60)]);
    expect(notes.map((n) => [n.op, n.action, n.reason, n.depth])).toEqual([[1, 'SHORTENED', 'MEETS_HOLE', 34]]);
    expect(genus).toBe(1);
  });
  it('canalul care doar atinge peretele locasului (varful pe jumatate in el) se opreste inainte', () => {
    const { notes, genus } = only([hole('A', 34, 30, 15, 13.5), hole('W1', 30, 9, 8, 27)]);
    expect(notes.map((n) => [n.op, n.action, n.depth])).toEqual([[1, 'SHORTENED', 26.3]]);
    expect(genus).toBe(0);
  });
  it('gauri din doua muchii care se taie la colt: a doua se scurteaza', () => {
    const { notes } = only([hole('L1', 20, 9, 8, 30), hole('W1', 15, 9, 8, 40)]);
    expect(notes.map((n) => [n.op, n.action, n.depth])).toEqual([[0, 'SHORTENED', 10.8]]);
  });
  it('aceeasi gaura de doua ori, pe acelasi ax si pe aceeasi fata: o singura data', () => {
    const { notes, volume } = only([hole('A', 20, 20, 5, 12), hole('A', 20, 20, 5, 12), hole('A', 20.01, 20, 5, 12.02), hole('W1', 30, 9, 8, 20), hole('W1', 30, 9, 8, 20)]);
    expect(notes).toEqual([]);
    expect(Math.abs(volume - (108000 - disc(5) * 12 - disc(8) * 20))).toBeLessThan(0.5);
    /* si canalul unit cu locasul */
    const twice = only([hole('A', 34, 30, 15, 13.5), hole('W1', 30, 9, 8, 34), hole('W1', 30, 9, 8, 34)]);
    expect(twice.notes).toEqual([]);
    expect(twice.genus).toBe(1);
  });
  it('o gaura scurtata nu ascunde alta de pe acelasi ax, de la celalalt capat', () => {
    const { notes, volume } = only([hole('A', 50, 30, 15, 13.5), hole('W2', 30, 9, 10, 95), hole('W1', 30, 9, 5, 26)]);
    expect(notes.map((n) => [n.op, n.action, n.depth])).toEqual([[1, 'SHORTENED', 42.3]]);
    expect(Math.abs(volume - (108000 - disc(15) * 13.5 - disc(10) * 42.3 - disc(5) * 26))).toBeLessThan(0.1);
    /* la fel cand canalul lung se uneste cu locasul si continuarea lui nu se deseneaza */
    const joined = only([hole('A', 50, 30, 15, 13.5), hole('W2', 30, 12, 10, 95), hole('W1', 30, 12, 5, 26)]);
    expect(joined.notes.map((n) => [n.op, n.action, n.depth])).toEqual([[1, 'SHORTENED', 50]]);
    expect(Math.abs(volumeOf(joined.solid, 4096) - (108000 - disc(15) * 13.5 - channelTo(7.5, 5, 50) - disc(5) * 26))).toBeLessThan(0.1);
  });
  it('trei gauri pe acelasi ax: doua locasuri de pe fete opuse, legate de o trecere mai subtire', () => {
    const { notes, genus, volume } = only([hole('A', 40, 30, 12, 5), hole('B', 40, 30, 10, 4), through('A', 40, 30, 5)]);
    expect([notes, genus]).toEqual([[], 1]);
    expect(Math.abs(volume - (108000 - disc(12) * 5 - disc(10) * 4 - disc(5) * 9))).toBeLessThan(0.1);
  });
  it('canalul unit cu locasul, cand la celalalt capat e o gaura mai adanca pe acelasi ax', () => {
    const { notes, genus } = only([hole('W2', 30, 9, 8, 45), hole('W1', 30, 9, 8, 34), hole('A', 34, 30, 15, 13.5)]);
    expect([notes, genus]).toEqual([[], 1]);
  });
  it('gauri vecine care se suprapun pe aceeasi fata: ramane cea mare', () => {
    const { notes } = only([hole('A', 20, 20, 5, 12), hole('A', 23, 20, 8, 12)]);
    expect(notes.map((n) => [n.op, n.action, n.reason])).toEqual([[0, 'SKIPPED', 'MEETS_HOLE']]);
  });
  it('gauri de pe fete opuse, decalate, care s-ar atinge in placa', () => {
    const { notes } = only([hole('A', 20, 20, 8, 12), hole('B', 23, 20, 5, 12)]);
    expect(notes.map((n) => [n.op, n.action, n.depth])).toEqual([[1, 'SHORTENED', 5.8]]);
    expect(only([hole('A', 20, 20, 8, 12), through('B', 23, 20, 5)]).notes.map((n) => n.text)).toEqual(['C1-01: gaura D5 de pe fața B (23, 20) e desenată pe 5.8 mm, nu prin toată placa (întâlnește altă gaură)']);
  });
  it('gaura care atinge marginea placii nu se deseneaza', () => {
    const { notes } = only([hole('A', 4, 30, 8, 12), hole('L1', 50, 9, 18, 20), hole('A', 200, 30, 5, 5), hole('B', 50, 4.1, 8, 5)]);
    expect(notes.map((n) => [n.op, n.action, n.reason])).toEqual([[0, 'SKIPPED', 'TOUCHES_BORDER'], [1, 'SKIPPED', 'TOUCHES_BORDER'], [2, 'SKIPPED', 'TOUCHES_BORDER']]);
    expect(notes[1].text).toBe('C1-01: gaura D18 de pe muchia L1 (50, 9) nu e desenată (atinge marginea plăcii)');
  });
  it('infundata aproape cat placa: sub 0,05 mm de fund devine trecere, altfel fundul subtire ramane', () => {
    expect(only([hole('A', 20, 20, 5, 17.97)])).toMatchObject({ genus: 1, notes: [] });
    expect(only([hole('A', 20, 20, 5, 17.9)])).toMatchObject({ genus: 0, notes: [] });
  });
  it('cote lipsa sau gresite: gaura nu se deseneaza, placa cu dimensiuni gresite opreste exportul', () => {
    const { notes } = only([hole('A', NaN, 20, 5, 12), hole('A', 20, 20, 0, 12), hole('A', 20, 20, 5, -3), groove('A', 0, NaN, 10, 0, 4, 8)]);
    expect(notes.map((n) => n.reason).sort()).toEqual(['BAD_SIZE', 'BAD_SIZE', 'BAD_SIZE', 'BAD_SIZE']);
    expect(() => stepForPart(small([], { length: 0 }))).toThrow(/dimensiuni/);
    expect(() => stepForPart(small([], { thickness: NaN }))).toThrow(/dimensiuni/);
  });
});

describe('productie — STEP: locasul deschis (Rafix la polita fixa)', () => {
  const only = (ops: MachiningOp[], over: Partial<ProductionPart> = {}) => { const p = small(ops, over); return { p, notes: stepNotes(p), ...verifyPart(p, {}, seeded(9), 200) }; };
  const why = (notes: ReturnType<typeof stepNotes>) => notes.map((n) => [n.op, n.action, n.reason]);

  it('la oricare capat si pe oricare fata: solid inchis, cu volumul exact si deschizatura in capatul placii', () => {
    for (const face of ['A', 'B'] as const) for (const p of [9.5, 90.5]) {
      const { notes, volume, genus, solid, bores } = only([pocket(face, p, 30)]), name = `${face} ${p}`;
      expect([notes, genus], name).toEqual([[], 0]);
      expect(Math.abs(volume - (108000 - pocketArea(20, 9.5) * 15)), name).toBeLessThan(0.05);
      expect(bores, name).toEqual([{ name: 'RAFIX_HOUSING D20x15', axis: 2, c: [p, 30, 0], r: 10, lo: face === 'A' ? 3 : 0, hi: face === 'A' ? 18 : 15 }]);
      /* capatul are opt varfuri: cele patru ale placii si deschizatura de 6,24 × 15 mm */
      const end = solid.faces.find((f) => f.name === (p < 50 ? 'W1' : 'W2'))!, ys = end.loops[0].points.map((v) => v[1]).filter((y) => y > 0 && y < 60);
      expect([end.loops.length, end.loops[0].points.length], name).toEqual([1, 8]);
      expect(Math.max(...ys) - Math.min(...ys), name).toBeCloseTo(2 * Math.sqrt(100 - 9.5 ** 2), 2);
    }
  });
  it('centrul foarte aproape de capat sau marginea abia trecuta de el', () => {
    for (const p of [0.2, 5, 9.9]) expect(Math.abs(only([pocket('A', p, 30)]).volume - (108000 - pocketArea(20, p) * 15)), String(p)).toBeLessThan(0.05);
  });
  it('fara semnul `open`, sau altfel decat printr-un singur capat, gaura de la margine ramane nedesenata, cu motivul', () => {
    const { open: _open, ...closed } = pocket('A', 9.5, 30);
    expect(why(only([closed]).notes)).toEqual([[0, 'SKIPPED', 'TOUCHES_BORDER']]);
    /* la colt, cu centrul in afara placii, strapuns, din muchie */
    const wrong = [pocket('A', 9.5, 8), pocket('B', -1, 30), hole('A', 90.5, 30, 20, 18, { open: true, through: true }), hole('L1', 50, 9, 18, 10, { open: true })];
    for (const o of wrong) expect(why(only([o]).notes), JSON.stringify(o)).toEqual([[0, 'SKIPPED', 'TOUCHES_BORDER']]);
  });
  it('Ø20 cu centrul chiar la 10 mm de capat (raspuns permis): programul o are, STEP-ul spune de ce lipseste si unde o gasesti', () => {
    const r = ownProject([zones()], { ...ANSWERS, joinery: { ...ANSWERS.joinery, rafixDistanceMm: 10 } }, 'dormitor'), shelf = r.model.parts.find((p) => p.kind === 'FIXED_SHELF') as ProductionPart;
    const [program] = programsFor(shelf, r.rules.files), notes = stepNotes(shelf);
    expect([program.drills.filter((h) => h.purpose === 'RAFIX_HOUSING').length, programProblems(program)]).toEqual([4, []]);
    expect(why(notes)).toEqual(shelf.ops.flatMap((o, i) => (o.kind === 'HOLE' && o.open ? [[i, 'SKIPPED', 'OPEN_TANGENT']] : [])));
    expect(notes[0].text).toMatch(/ nu e desenată \(locașul abia atinge capătul plăcii, iar un solid nu poate arăta asta; gaura este în programul de găurire și în fișa piesei\)$/);
    for (const p of [9.96, 10, 10.04, 89.99]) expect(why(only([pocket('A', p, 30)]).notes), String(p)).toEqual([[0, 'SKIPPED', 'OPEN_TANGENT']]);
  });
  it('langa un canal sau alta gaura nu se strica solidul: ramane ce se poate desena curat, iar restul se spune', () => {
    /* locasul intr-un canal lat, canalul sub el, a doua gaura pe acelasi ax, canalul boltului care ar intra in el, doua locasuri care se ating */
    expect(why(only([groove('A', 0, 30, 100, 30, 24, 4), pocket('A', 9.5, 30)]).notes)).toEqual([[1, 'SKIPPED', 'MEETS_GROOVE']]);
    expect(why(only([groove('B', 0, 30, 100, 30, 4, 4), pocket('A', 9.5, 30)]).notes)).toEqual([[1, 'SHORTENED', 'MEETS_GROOVE']]);
    expect(why(only([pocket('A', 9.5, 30), through('A', 9.5, 30, 5)]).notes)).toEqual([[1, 'SKIPPED', 'MEETS_HOLE']]);
    expect(why(only([pocket('A', 9.5, 30), hole('W1', 30, 9, 5, 30)]).notes)).toEqual([[1, 'SKIPPED', 'MEETS_HOLE']]);
    expect(why(only([pocket('A', 9.5, 30), hole('L1', 9.5, 9, 5, 40)]).notes)).toEqual([[1, 'SHORTENED', 'MEETS_HOLE']]);
    expect(why(only([pocket('A', 9.5, 20), pocket('A', 9.5, 38)]).notes)).toEqual([[1, 'SKIPPED', 'MEETS_HOLE']]);
    /* acelasi locas de doua ori: o singura data */
    expect(only([pocket('A', 9.5, 30), pocket('A', 9.5, 30)]).notes).toEqual([]);
  });
  it('polita fixa adevarata: fiecare locas al ei e in solid, la locul lui; nimic nu e desenat simplificat', () => {
    const { model: m } = ownBody('zones'), shelves = m.parts.filter((p) => p.kind === 'FIXED_SHELF' && p.ops.some((o) => o.kind === 'HOLE' && o.open));
    expect(shelves.length).toBeGreaterThan(0);
    for (const p of shelves) {
      const { solid, bores, genus } = verifyPart(p, {}, seeded(4), 60), housings = p.ops.filter((o): o is HoleOp => o.kind === 'HOLE' && o.purpose === 'RAFIX_HOUSING');
      expect([stepNotes(p), genus], p.id).toEqual([[], 0]);
      expect(bores.filter((b) => b.name.startsWith('RAFIX_HOUSING')).map((b) => b.c.join()).sort(), p.id).toEqual(housings.map((o) => [o.p, o.q, 0].join()).sort());
      expect(solid.edges.filter((e) => e.curve.kind === 'CIRCLE' && e.from !== e.to).length, p.id).toBe(2 * housings.length);
      dump(`polita_rafix_${p.id}.step`, stepForPart(p));
      dump(`polita_rafix_${p.id}.json`, JSON.stringify({ part: p, volume: volumeOf(solid, 4096), genus, notes: 0 }));
    }
  });
  it('la intamplare, printre canale si alte gauri: niciun solid stricat, fiecare punct cum spune lista', () => {
    const random = seeded(20261230), pick = <T,>(xs: T[]): T => xs[Math.floor(random() * xs.length)];
    let opened = 0;
    for (let n = 0; n < 80; n++) {
      const length = 80 + Math.round(random() * 200), width = 60 + Math.round(random() * 200), thickness = pick([16, 18, 25]), ops: MachiningOp[] = [];
      if (random() < 0.4) ops.push(groove(pick(['A', 'B']), 0, Math.round(random() * width), length, Math.round(random() * width), pick([3, 4]), 8));
      for (const o of ops) if (o.kind === 'GROOVE') o.v1 = o.v0;
      for (let k = 1 + Math.floor(random() * 5); k > 0; k--) { const from = pick([9.5, 7, 9.5, 3]); ops.push(pocket(pick(['A', 'B']), pick([from, length - from]), Math.round(random() * width * 2) / 2, pick([20, 20, 15, 25]), thickness - 3)); }
      for (let k = Math.floor(random() * 6); k > 0; k--) ops.push(hole(pick(['A', 'B']), Math.round(random() * length), Math.round(random() * width), pick([5, 8, 10]), pick([5, 11])));
      for (let k = Math.floor(random() * 4); k > 0; k--) ops.push(hole(pick<HoleOp['face']>(['W1', 'W2']), Math.round(random() * width), thickness / 2, pick([5, 8]), 10 + Math.round(random() * 30)));
      const p = part({ id: `D-${n}`, length, width, thickness, ops }), notes = stepNotes(p);
      let got: ReturnType<typeof verifyPart>;
      try { got = verifyPart(p, {}, random, 25); } catch (e) { throw new Error(`${(e as Error).message}\n${JSON.stringify({ length, width, thickness, ops, notes })}`); }
      expect(notes.some((x) => x.reason === 'SOLID_CHECK'), `D-${n}`).toBe(false);
      opened += got.solid.edges.filter((e) => e.curve.kind === 'CIRCLE' && e.from !== e.to).length / 2;
    }
    expect(opened).toBeGreaterThan(100);
  }, 300_000);
});

describe('productie — STEP: canale', () => {
  const only = (ops: MachiningOp[], over: Partial<ProductionPart> = {}) => { const p = small(ops, over); return { p, notes: stepNotes(p), ...verifyPart(p, {}, seeded(5), 120) }; };
  it('oblic, in afara placii, care ar taia placa in doua: nu se deseneaza, si se spune', () => {
    const { notes, volume } = only([groove('A', 0, 0, 100, 60, 4, 8), groove('A', 0, 90, 100, 90, 4, 8), groove('A', 0, 30, 100, 30, 4, 18), groove('B', 20, 20, 20, 20, 4, 8)]);
    expect(notes.map((n) => [n.op, n.reason])).toEqual([[0, 'SLANTED_GROOVE'], [1, 'BAD_GROOVE'], [2, 'BAD_GROOVE'], [3, 'BAD_GROOVE']]);
    expect(notes[0].text).toBe('C1-01: canalul de pe fața A nu e desenat (canalul e oblic)');
    expect(volume).toBeCloseTo(108000, 3);
  });
  it('fanta de trecere, oprita in placa: tunel', () => {
    expect(only([groove('A', 20, 30, 70, 30, 6, 18)])).toMatchObject({ genus: 1, notes: [] });
  });
  it('capetele putin peste margine sau la sub 0,05 mm de ea se aseaza pe margine', () => {
    const a = only([groove('A', -3, 40, 104, 40, 4, 8)]), b = only([groove('A', 0.02, 40, 99.97, 40, 4, 8)]);
    for (const x of [a, b]) expect([x.volume.toFixed(3), x.genus]).toEqual([(108000 - 3200).toFixed(3), 0]);
  });
  it('gaura langa peretele canalului si sub canal: se scurteaza sau nu se deseneaza', () => {
    const { notes } = only([groove('A', 0, 40, 100, 40, 4, 8), hole('B', 34, 38, 15, 13.5), hole('A', 70, 41, 8, 12)]);
    expect(notes.map((n) => [n.op, n.action, n.reason, n.depth])).toEqual([[1, 'SHORTENED', 'MEETS_GROOVE', 9.8], [2, 'SKIPPED', 'MEETS_GROOVE', undefined]]);
  });
  it('canalul boltului trece printr-un canal adanc inainte sa ajunga in locas', () => {
    for (const face of ['W1', 'W2'] as const) {
      const at = (u: number) => (face === 'W1' ? u : 100 - u);
      const { notes, genus, solid } = only([groove('A', at(15), 0, at(15), 60, 6, 14), hole('A', at(40), 30, 15, 13.5), hole(face, 30, 9, 8, 40)]);
      expect([notes, genus]).toEqual([[], 2]);
      expect(Math.abs(volumeOf(solid, 4096) - (108000 - 60 * 6 * 14 - disc(15) * 13.5 - channelTo(7.5, 4, 40) + disc(8) * 6))).toBeLessThan(0.1);
    }
  });
  it('canalul boltului sub canalul de spate, unit cu locasul', () => {
    const { notes, genus } = only([groove('B', 0, 50, 100, 50, 4, 3), hole('A', 34, 30, 15, 13.5), hole('W1', 30, 9, 8, 34)]);
    expect([notes, genus]).toEqual([[], 1]);
  });
});

describe('productie — STEP: placi la intamplare', () => {
  const times = Number(process.env.STEP_FUZZ) || 120;
  it(`${times} de placi cu gauri si canale oriunde: niciun solid stricat, fiecare punct cum spune lista`, () => {
    const random = seeded(20261225), pick = <T,>(xs: T[]): T => xs[Math.floor(random() * xs.length)];
    let drawn = 0, shortened = 0, skipped = 0, joined = 0;
    for (let n = 0; n < times; n++) {
      const length = 60 + Math.round(random() * 200), width = 50 + Math.round(random() * 120), thickness = pick([10, 16, 18, 18, 25, 36]);
      const size = { A: [length, width, thickness], B: [length, width, thickness], L1: [length, thickness, width], L2: [length, thickness, width], W1: [width, thickness, length], W2: [width, thickness, length] };
      const ops: MachiningOp[] = [];
      for (let k = Math.floor(random() * 3); k > 0; k--) {
        const alongU = random() < 0.5, at = Math.round(random() * (alongU ? width : length)), all = alongU ? length : width;
        const a = random() < 0.6 ? 0 : Math.round(random() * all * 0.4), b = random() < 0.6 ? all : Math.round(all * (0.6 + random() * 0.4));
        ops.push(alongU ? groove(pick(['A', 'B']), a, at, b, at, pick([3, 4, 8, 12.5]), pick([4, 8, 9])) : groove(pick(['A', 'B']), at, a, at, b, pick([3, 4, 8]), pick([4, 8, 9])));
      }
      for (let k = Math.floor(random() * 14); k > 0; k--) {
        const face = pick<HoleOp['face']>(['A', 'A', 'B', 'B', 'L1', 'L2', 'W1', 'W2']), [p, q, deep] = size[face], edge = face !== 'A' && face !== 'B';
        ops.push(hole(face, Math.round(random() * p * 2) / 2, edge ? pick([thickness / 2, 9]) : Math.round(random() * q * 2) / 2, pick([2.5, 5, 5, 7, 8, 8, 10, 15, 35]), edge ? 5 + Math.round(random() * 40) : pick([5, 11, 12.5, 13, 13.5, deep]), random() < 0.15 ? { through: true } : {}));
      }
      /* si imbinari adevarate: locas + canal pe acelasi rand */
      if (thickness >= 16 && random() < 0.6) {
        const q = Math.round(20 + random() * (width - 40)), face = pick<'A' | 'B'>(['A', 'B']);
        ops.push(hole(face, 34, q, 15, thickness - 4.5), hole('W1', q + pick([0, 0, 1, -2.5]), thickness / 2, 8, 34));
      }
      const p = part({ id: `T-${n}`, length, width, thickness, ops });
      const notes = stepNotes(p);
      let got: ReturnType<typeof verifyPart>;
      try { got = verifyPart(p, {}, random, 25); } catch (e) { throw new Error(`${(e as Error).message}\n${JSON.stringify({ length, width, thickness, ops, notes })}`); }
      expect(notes.some((x) => x.reason === 'SOLID_CHECK'), `T-${n}`).toBe(false);
      if (process.env.STEP_SAMPLE && n < 60) { dump(`placa_${n}.step`, stepForPart(p)); dump(`placa_${n}.json`, JSON.stringify({ part: p, volume: volumeOf(got.solid, 4096), genus: got.genus, notes: notes.length })); }
      drawn += ops.length; shortened += notes.filter((x) => x.action === 'SHORTENED').length; skipped += notes.filter((x) => x.action === 'SKIPPED').length;
      joined += got.solid.edges.filter((e) => e.curve.kind === 'SPLINE').length;
    }
    /* amestecul chiar trece prin toate cazurile */
    expect(drawn).toBeGreaterThan(6 * times);
    for (const x of [shortened, skipped, joined]) expect(x).toBeGreaterThan(times / 4);
  }, 600_000);
});

describe('productie — STEP: corpul si proiectul', () => {
  interface Instance { product: string; name: string; at: Placement; children: Instance[]; solid: number | null }
  /* arborele de produse, citit din fisier: utilizarile, transformarile (originea componentei → locul din ansamblu), solidele */
  function tree(reader: Reader): Instance[] {
    const id = (a: Arg) => (a as { ref: number }).ref;
    const productOf = (definition: Arg) => reader.get(reader.get(reader.get(definition, 'PRODUCT_DEFINITION')[2], 'PRODUCT_DEFINITION_FORMATION')[2], 'PRODUCT');
    const shapeOf = new Map(reader.all('SHAPE_DEFINITION_REPRESENTATION').map(({ args }) => [id(reader.get(args[0], 'PRODUCT_DEFINITION_SHAPE')[2]), args[1]]));
    const uses = reader.all('CONTEXT_DEPENDENT_SHAPE_REPRESENTATION').map(({ args }) => {
      const [, , usage] = reader.get(args[1], 'PRODUCT_DEFINITION_SHAPE');
      const [, name, , parent, child] = reader.get(usage, 'NEXT_ASSEMBLY_USAGE_OCCURRENCE') as [string, string, string, Arg, Arg];
      const [, , from, to] = reader.get(args[0], 'REPRESENTATION_RELATIONSHIP');
      const [, , source, target] = reader.get(reader.get(args[0], 'REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION')[0], 'ITEM_DEFINED_TRANSFORMATION');
      /* rep_1 = componenta, rep_2 = ansamblul; cele doua sisteme de axe chiar sunt in ele */
      expect([id(from), id(to)]).toEqual([id(shapeOf.get(id(child)) as Arg), id(shapeOf.get(id(parent)) as Arg)]);
      const items = (r: Arg) => (reader.is(r, 'SHAPE_REPRESENTATION') ? reader.get(r, 'SHAPE_REPRESENTATION') : reader.get(r, 'ADVANCED_BREP_SHAPE_REPRESENTATION'))[1] as Arg[];
      expect(items(from).map(id)).toContain(id(source));
      expect(items(to).map(id)).toContain(id(target));
      expect(reader.placement(source)).toEqual({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
      return { name, parent: id(parent), child, at: reader.placement(target) };
    });
    expect(uses.length).toBe(reader.all('NEXT_ASSEMBLY_USAGE_OCCURRENCE').length);
    const build = (definition: Arg, name: string, at: Placement): Instance => {
      const shape = shapeOf.get(id(definition)) as Arg, solids = reader.is(shape, 'ADVANCED_BREP_SHAPE_REPRESENTATION') ? (reader.get(shape, 'ADVANCED_BREP_SHAPE_REPRESENTATION')[1] as Arg[]).filter((x) => reader.is(x, 'MANIFOLD_SOLID_BREP')) : [];
      return { product: productOf(definition)[0] as string, name, at, solid: solids.length ? id(solids[0]) : null, children: uses.filter((u) => u.parent === id(definition)).map((u) => build(u.child, u.name, u.at)) };
    };
    const used = new Set(uses.map((u) => id(u.child)));
    return reader.all('PRODUCT_DEFINITION').filter((d) => !used.has(d.id)).map((d) => build({ ref: d.id }, '', { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }));
  }
  const m = model();

  it('fiecare corp: piesele la locul lor, gaurile la locul lor in corp, niciuna oglindita', () => {
    let holes = 0;
    dump('model.json', JSON.stringify(m));
    for (const c of m.cabinets) {
      const text = stepForCabinet(m, c.id), reader = new Reader(readStep(text)), roots = tree(reader);
      dump(`${c.no}.step`, text);
      expect(roots.map((r) => r.product)).toEqual([c.no]);
      const parts = c.partIds.map((x) => m.parts.find((p) => p.id === x) as ProductionPart);
      expect(roots[0].children.length).toBe(parts.reduce((s, p) => s + p.perCabinet, 0));
      expect(reader.all('PRODUCT').length).toBe(parts.length + 1);
      for (const p of parts) {
        const instances = roots[0].children.filter((x) => x.product === p.id), solid = reader.solid(instances[0].solid as number);
        expect(instances.length).toBe(p.frames.length);
        checkTopology(solid); checkGeometry(solid);
        const cylinders = solid.faces.filter((f) => !f.plane);
        p.frames.forEach((frame, i) => {
          const { at } = instances[i], board = { frame, length: p.length, width: p.width, thickness: p.thickness };
          /* cutia placii in corp */
          const corners = solid.edges.filter((e) => e.curve.kind === 'LINE').flatMap((e) => [toWorld(at, e.a), toWorld(at, e.b)]), box = boxOf(board);
          for (const k of [0, 1, 2]) {
            expect(Math.min(...corners.map((x) => x[k])), `${p.id} min ${k}`).toBeCloseTo(box.min[k], 2);
            expect(Math.max(...corners.map((x) => x[k])), `${p.id} max ${k}`).toBeCloseTo(box.max[k], 2);
          }
          /* gura fiecarei gauri, in corp, ca in geometry.ts: un cerc cu centrul acolo, pe un cilindru indreptat ca burghiul */
          for (const o of p.ops) {
            if (o.kind !== 'HOLE') continue;
            const { mouth } = holeInWorld(board, o);
            const found = cylinders.filter((f) => f.r === o.d / 2 && f.loops[0].uses.some((u) => u.edge.curve.kind === 'CIRCLE' && length(add(toWorld(at, (u.edge.curve.place as Placement).o), mouth, -1)) < 0.002));
            expect(found.length, `${p.id} ${JSON.stringify(o)}`).toBe(1);
            holes += 1;
          }
        });
      }
    }
    expect(holes).toBeGreaterThan(200);
  });

  it('piesele reale: solide bune si puncte plin / gol ca in lista, si cu alte reguli de gaurire', () => {
    const variants: Parameters<typeof buildProduction>[3][] = [
      null,
      { joinery: { system: 'CONFIRMAT' }, hinges: { screwPattern: 'P48_6' }, handles: { holes: 'BAR' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' } },
      { joinery: { system: 'ECCENTRIC', dowels: 'ALL', camFace: 'INSIDE', camDistanceMm: 24, grid: 'SYMMETRIC' }, shelves: { holes: 'ROWS' }, runners: { ball: 'BALL_45', box: 'MATRIX_BOX_S35' }, handles: { holes: 'KNOB' } },
      { joinery: { system: 'ECCENTRIC', camDepthMm: 11 } },
    ];
    const checked = new Set<string>();                                       // aceeasi placa cu aceleasi gauri: o singura data
    for (const [i, rules] of variants.entries()) {
      const x = i ? model(rules) : m, random = seeded(i + 1);
      const notes = x.parts.flatMap((p) => stepNotes(p));
      for (const p of x.parts) {
        const key = JSON.stringify([p.length, p.width, p.thickness, p.ops.map((o) => ({ ...o, jointId: undefined }))]);
        if (!checked.has(key)) verifyPart(p, {}, random, 8);
        checked.add(key);
      }
      /* locasul de 11 mm e mai putin adanc decat canalul boltului: acolo desenul e simplificat, peste tot altundeva e intocmai */
      if (i < 3) expect(notes.map((n) => n.text)).toEqual([]);
      else {
        expect(notes.length).toBe(x.parts.flatMap((p) => p.ops).filter((o) => o.kind === 'HOLE' && o.purpose === 'CAM_BOLT_EDGE').length);
        expect(new Set(notes.map((n) => `${n.action} ${n.depth}`))).toEqual(new Set(['SHORTENED 26.3']));
      }
    }
  });

  it('fisierul unui corp sta sub 300 KB; fara cuvinte despre pret', () => {
    for (const c of m.cabinets) {
      const text = stepForCabinet(m, c.id);
      expect(text.length, c.no).toBeLessThan(300 * 1024);
      expect(text).not.toMatch(/pret|cost|price|marja|adaos/i);
    }
  });

  it('proiectul: corpurile la 400 mm unul de altul, in atatea exemplare cate se produc', () => {
    const p = clona(m) as ProductionModel;
    p.cabinets[1].quantity = 3;
    const text = stepForProject(p, { title: 'Bucătărie' }), roots = tree(new Reader(readStep(text)));
    dump('proiect.step', text);
    expect(roots.length).toBe(1);
    expect(roots[0].children.length).toBe(p.cabinets.length + 2);
    expect(roots[0].children.slice(0, 5).map((x) => x.product)).toEqual(['C1', 'C2', 'C2', 'C2', 'C3']);
    let end: number | null = null;
    for (const c of roots[0].children) {
      expect([c.at.x, c.at.z, c.at.o[1], c.at.o[2]]).toEqual([[1, 0, 0], [0, 0, 1], 0, 0]);
      const boxes = c.children.flatMap((x) => { const q = p.parts.find((y) => y.id === x.product) as ProductionPart; return q.frames.map((frame) => boxOf({ frame, length: q.length, width: q.width, thickness: q.thickness })); });
      const left = c.at.o[0] + Math.min(...boxes.map((b) => b.min[0])), right = c.at.o[0] + Math.max(...boxes.map((b) => b.max[0]));
      expect(left).toBeCloseTo(end === null ? 0 : end + 400, 2);
      end = right;
    }
  });

  it('corpul fara nicio placa la locul ei: fisier valid, dar fara solide; in proiect e sarit', () => {
    const bought = clona(m) as ProductionModel, c = bought.cabinets[1];
    for (const p of bought.parts) if (p.cabinetId === c.id) p.frames = [];
    for (const text of [stepForCabinet(bought, c.id), stepForCabinet(m, c.id, { includeKinds: [] })]) {
      const reader = new Reader(readStep(text));
      expect([reader.all('PRODUCT').map((x) => x.args[0]), reader.all('MANIFOLD_SOLID_BREP').length, reader.all('NEXT_ASSEMBLY_USAGE_OCCURRENCE').length]).toEqual([[c.no], 0, 0]);
    }
    expect(tree(new Reader(readStep(stepForProject(bought))))[0].children.map((x) => x.product)).toEqual(bought.cabinets.filter((x) => x !== c).map((x) => x.no));
  });

  it('includeKinds, piesele fara loc in corp, corpul necunoscut, cadrul oglindit', () => {
    const only = tree(new Reader(readStep(stepForCabinet(m, m.cabinets[0].id, { includeKinds: ['DOOR'] }))));
    expect(only[0].children.length).toBeGreaterThan(0);
    for (const x of only[0].children) expect(m.parts.find((p) => p.id === x.product)?.kind).toBe('DOOR');
    const loose = clona(m) as ProductionModel;
    loose.parts[0].frames = [];
    expect(stepForCabinet(loose, loose.cabinets[0].id)).not.toContain(`PRODUCT('${loose.parts[0].id}'`);
    /* si piesa fara loc in corp se exporta singura */
    expect(new Reader(readStep(stepForPart(loose.parts[0]))).all('MANIFOLD_SOLID_BREP').length).toBe(1);
    expect(() => stepForCabinet(m, 'nu-exista')).toThrow(/necunoscut/);
    const mirrored = clona(m) as ProductionModel, f = mirrored.parts[0].frames[0];
    f.n = ((f.n[0] === '+' ? '-' : '+') + f.n[1]) as typeof f.n;
    expect(() => stepForCabinet(mirrored, mirrored.cabinets[0].id)).toThrow(/oglindit/);
  });

  it('culorile: carcasa, front si spate diferite; dupa material, apoi dupa fel; o culoare gresita se ignora', () => {
    const colorsIn = (options?: StepOptions): Record<string, string> => {
      const reader = new Reader(readStep(stepForCabinet(m, m.cabinets[0].id, options))), out: Record<string, string> = {};
      const solids = new Map(reader.all('MANIFOLD_SOLID_BREP').map(({ id, args }) => [id, args[0] as string]));
      for (const { args } of reader.all('STYLED_ITEM')) {
        const [usage] = reader.get((args[1] as Arg[])[0], 'PRESENTATION_STYLE_ASSIGNMENT')[0] as Arg[];
        const [area] = reader.get(reader.get(usage, 'SURFACE_STYLE_USAGE')[1], 'SURFACE_SIDE_STYLE')[1] as Arg[];
        const [colour] = reader.get(reader.get(area, 'SURFACE_STYLE_FILL_AREA')[0], 'FILL_AREA_STYLE')[1] as Arg[];
        const rgb = reader.get(reader.get(colour, 'FILL_AREA_STYLE_COLOUR')[1], 'COLOUR_RGB').slice(1) as number[];
        out[solids.get((args[2] as { ref: number }).ref) as string] = `#${rgb.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
      }
      return out;
    };
    const parts = m.parts.filter((p) => p.cabinetNo === 'C1'), of = (c: Record<string, string>, mat: string) => [...new Set(parts.filter((p) => p.mat === mat).map((p) => c[p.id]))];
    const base = colorsIn();
    expect(Object.keys(base).length).toBe(parts.length);
    expect(new Set([...of(base, 'corp'), ...of(base, 'front'), ...of(base, 'pfl')]).size).toBe(3);
    const material = parts.find((p) => p.mat === 'pfl')?.materialId as string;
    const own = colorsIn({ colors: { [material]: '#123ABC', 'mat:pfl': '#ffffff', 'mat:front': '#0a0b0c', 'mat:corp': 'rosu' } });
    expect([of(own, 'pfl'), of(own, 'front'), of(own, 'corp')]).toEqual([['#123abc'], ['#0a0b0c'], of(base, 'corp')]);
  });
});
