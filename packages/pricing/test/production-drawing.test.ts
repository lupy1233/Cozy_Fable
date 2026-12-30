/* Productie: desenul piesei si vederile corpului. SVG-ul se reciteste cu un cititor XML propriu; fiecare gaura desenata se duce
   inapoi in milimetri si se compara cu programul, iar cuvintele de pe margini se verifica in spatiu: dreapta × sus = fata de sus.
   La vederi, muchiile ascunse si ordinea de umplere se compara cu raze trase spre privitor. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleKitchenL } from '../src/index';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import {
  edgeWords, faceUpLabel, holeCoordinates, holeTable, mirrorPairOf, partDrawingSvg, spreadLabels, svgText, textWidth, wrapText, type DrawingOptions,
} from '../src/production/export/drawing';
import {
  cabinetFrontSvg, cabinetIsometricSvg, cabinetSolids, explodeOffsets, isBehind, isVisible, paintOrder, partNumber, project, visibleEdges, type IsometricOptions,
} from '../src/production/export/isometric';
import { frameFromBox, pointOnFace, type Box3 } from '../src/production/geometry';
import { buildProduction } from '../src/production/model';
import { programsFor, type CncProgram, type TableEdge } from '../src/production/programs';
import type { AxisDir, FaceId, HoleOp, HolePurpose, ProductionModel, ProductionPart, Vec3 } from '../src/production/types';
import { AZI, clona, corpDin } from './harness.mjs';

type AnyRec = Record<string, any>;
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
/* bucataria in L si un dormitor: usi batante si glisante, sertare, noptiera, birou, corp cu zone */
function sample(): ProductionModel {
  const offer = clona(sampleKitchenL()) as AnyRec;
  offer.camere.push({ id: 'dormitor', nume: 'Dormitor', tip: 'dormitor' });
  const add = (id: string, tip: string, over: AnyRec) => offer.corpuri.push({ ...(corpDin(tipuri, tip, over, catalog) as AnyRec), id, cameraId: 'dormitor' });
  add('d1', 'dor_dulap', { latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 4, sertare: 2, bara: true });
  add('d2', 'dor_dulap_glisant', { latime: 1800, inaltime: 2300, adancime: 650, usi: 2, polite: 3, bara: true });
  add('d3', 'dor_comoda', { latime: 1000, inaltime: 800, adancime: 450, sertare: 6 });
  add('d4', 'dor_noptiera', { latime: 450, inaltime: 500, adancime: 400, sertare: 1, usi: 1, cantitate: 2 });
  add('d5', 'bir_birou', { latime: 1400, inaltime: 750, adancime: 600 });
  add('d6', 'corp_baza', { latime: 1200, inaltime: 2000, adancime: 400, usi: 0, sertare: 0, polite: 0, zones: { columns: [
    { width: null, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 2, height: 400 }] },
    { width: null, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DOOR', fill: 'SHELVES', count: 1 }] },
  ] } });
  return buildProduction(offer, clona(catalog), { azi: AZI });
}
const MODEL = sample();

/* ------------------------------ cititor XML strict ------------------------------ */
interface Node { tag: string; attrs: Record<string, string>; kids: Node[]; text: string }
function parseXml(source: string): Node {
  expect(source).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/);
  const must = (ok: boolean, why: string) => { if (!ok) throw new Error(`XML gresit: ${why}`); };
  const decode = (s: string) => {
    if (!s.includes('&')) { must(!s.includes('<'), 'semnul < in text'); return s; }
    must(!/&(?!(amp|lt|gt|quot|#39);)/.test(s) && !s.includes('<'), `entitate: ${s.slice(0, 60)}`);
    return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  };
  const root: Node = { tag: '', attrs: {}, kids: [], text: '' }, stack = [root];
  const tag = /<(\/?)([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z][A-Za-z0-9:-]*="[^"<]*")*)\s*(\/?)>/y;
  let at = 0;
  while (at < source.length) {
    const top = stack[stack.length - 1];
    if (source[at] !== '<') { const next = source.indexOf('<', at), end = next < 0 ? source.length : next; top.text += decode(source.slice(at, end)); at = end; continue; }
    tag.lastIndex = at;
    const m = tag.exec(source);
    if (!m) throw new Error(`XML gresit la ${at}: ${source.slice(at, at + 80)}`);
    at += m[0].length;
    if (m[1]) { must(m[2] === top.tag, `</${m[2]}> inchide <${top.tag}>`); stack.pop(); continue; }
    const node: Node = { tag: m[2], attrs: {}, kids: [], text: '' };
    for (const a of m[3].matchAll(/([A-Za-z][A-Za-z0-9:-]*)="([^"]*)"/g)) { must(!(a[1] in node.attrs), `atribut dublat ${a[1]}`); node.attrs[a[1]] = decode(a[2]); }
    top.kids.push(node);
    if (!m[4]) stack.push(node);
  }
  expect(stack.length).toBe(1);
  expect(root.kids.length).toBe(1);
  return root.kids[0];
}
const all = (n: Node, test: (x: Node) => boolean): Node[] => [...(test(n) ? [n] : []), ...n.kids.flatMap((k) => all(k, test))];
const byTag = (n: Node, tag: string) => all(n, (x) => x.tag === tag);
const num = (n: Node, key: string): number => { const v = Number(n.attrs[key]); if (!(key in n.attrs) || !Number.isFinite(v)) throw new Error(`${n.tag} ${key}=${n.attrs[key]}`); return v; };
const fullText = (n: Node): string => n.text + n.kids.map(fullText).join('');

/* cutiile textelor, cu o latime sub cea adevarata: doua cutii care se ating = text peste text */
interface Rect { x: number; y: number; w: number; h: number; text: string }
function textBoxes(root: Node): Rect[] {
  const out: Rect[] = [];
  const walk = (n: Node, turned: { x: number; y: number } | null) => {
    const m = /^rotate\(-90 (-?[\d.]+) (-?[\d.]+)\)$/.exec(n.attrs.transform ?? ''), own = m ? { x: Number(m[1]), y: Number(m[2]) } : null;
    if (n.attrs.transform && !m) throw new Error(`transformare neasteptata: ${n.attrs.transform}`);
    const turn = own ?? turned;
    if (n.tag === 'text') {
      const size = num(n, 'font-size'), w = [...n.text].length * size * 0.5, h = size * 0.72, x = num(n, 'x') - (n.attrs['text-anchor'] === 'middle' ? w / 2 : n.attrs['text-anchor'] === 'end' ? w : 0), y = num(n, 'y') - h;
      /* rotire cu -90° in jurul (cx, cy): (x, y) → (cx + (y - cy), cy - (x - cx)) */
      out.push(turn ? { x: turn.x + (y - turn.y), y: turn.y - (x + w - turn.x), w: h, h: w, text: n.text } : { x, y, w, h, text: n.text });
    }
    n.kids.forEach((k) => walk(k, turn));
  };
  walk(root, null);
  return out;
}
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function noTextOverText(root: Node, label: string): void {
  const boxes = textBoxes(root), W = num(root, 'width'), H = num(root, 'height');
  expect(root.attrs.viewBox).toBe(`0 0 ${root.attrs.width} ${root.attrs.height}`);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    if (a.x < 0 || a.y < 0 || a.x + a.w > W || a.y + a.h > H) throw new Error(`${label}: „${a.text}” iese din desen`);
    for (let j = i + 1; j < boxes.length; j++) if (overlap(a, boxes[j])) throw new Error(`${label}: „${a.text}” peste „${boxes[j].text}”`);
  }
}

/* desenul, dus inapoi in milimetri */
interface Read { root: Node; scale: number; board: { x: number; y: number; w: number; h: number }; drills: { x: number; y: number; d: number; purpose: string }[]; sides: { edge: TableEdge; along: number; depth: number; purpose: string }[] }
function readDrawing(svg: string, program: CncProgram): Read {
  const root = parseXml(svg), [frame] = all(root, (n) => n.attrs['data-board'] === '1');
  const board = { x: num(frame, 'x'), y: num(frame, 'y'), w: num(frame, 'width'), h: num(frame, 'height') }, scale = board.w / program.lx;
  expect(Math.abs(board.h - program.ly * scale), 'aceeasi scara pe X si pe Y').toBeLessThan(0.02);
  const X = (v: number) => (v - board.x) / scale, Y = (v: number) => (board.y + board.h - v) / scale;
  const drills: Read['drills'] = [], sides: Read['sides'] = [];
  for (const g of all(root, (n) => 'data-hole' in n.attrs)) {
    const shape = g.kids.filter((k) => k.tag !== 'title')[0], body = shape.attrs.r && g.kids.some((k) => k.attrs['stroke-width'] === '2.4') ? g.kids.filter((k) => k.tag !== 'title')[1] : shape;
    if (body.tag === 'circle') { drills.push({ x: X(num(body, 'cx')), y: Y(num(body, 'cy')), d: (2 * num(body, 'r')) / scale, purpose: g.attrs['data-purpose'] }); continue; }
    const x0 = num(body, 'x'), y0 = num(body, 'y'), w = num(body, 'width'), h = num(body, 'height'), near = (a: number, b: number) => Math.abs(a - b) < 0.02;
    const edge: TableEdge = near(x0, board.x) && w !== board.w ? 'LEFT' : near(x0 + w, board.x + board.w) ? 'RIGHT' : near(y0 + h, board.y + board.h) ? 'BOTTOM' : 'TOP';
    const flat = edge === 'LEFT' || edge === 'RIGHT';
    if (edge === 'TOP') expect(near(y0, board.y)).toBe(true);
    sides.push({ edge, along: flat ? Y(y0 + h / 2) : X(x0 + w / 2), depth: (flat ? w : h) / scale, purpose: g.attrs['data-purpose'] });
  }
  return { root, scale, board, drills, sides };
}
/* fiecare gaura din program e pe desen, la locul ei, o singura data */
function sameHoles(read: Read, program: CncProgram, label: string): void {
  const tolerance = 0.02 / read.scale;
  const take = <T,>(list: T[], test: (x: T) => boolean, what: string) => { const i = list.findIndex(test); if (i < 0) throw new Error(`${label}: lipseste ${what}`); list.splice(i, 1); };
  const drills = [...read.drills], sides = [...read.sides], near = (a: number, b: number, k = 1) => Math.abs(a - b) <= k * tolerance;
  for (const h of program.drills) take(drills, (x) => near(x.x, h.x) && near(x.y, h.y) && near(x.d, h.d, 2) && x.purpose === h.purpose, `gaura ${JSON.stringify(h)}`);
  for (const h of program.sideDrills) take(sides, (x) => x.edge === h.edge && near(x.along, h.edge === 'LEFT' || h.edge === 'RIGHT' ? h.y : h.x, 2) && near(x.depth, h.depth, 2) && x.purpose === h.purpose, `gaura din muchie ${JSON.stringify(h)}`);
  expect([drills.length, sides.length], `${label}: gauri in plus`).toEqual([0, 0]);
}

/* ------------------------------ corpul din cercetare: baza 600 × 742 × 560, PAL 18 ------------------------------ */
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 => ({ min: [x0, y0, z0], max: [x1, y1, z1] });
function panel(id: string, b: Box3, u: AxisDir, v: AxisDir, over: Partial<ProductionPart>): ProductionPart {
  const frame = frameFromBox(b, u, v), size = (a: AxisDir) => { const i = 'XYZ'.indexOf(a[1]); return b.max[i] - b.min[i]; };
  return {
    id, cabinetId: 'c', cabinetNo: 'C1', reperId: null, name: 'Laterală', kind: 'SIDE', mat: 'corp', materialId: 'm', materialName: 'PAL alb 18 mm', materialCode: '', materialKind: 'pal',
    thickness: size(frame.n), length: size(u), width: size(v), cutLength: size(u), cutWidth: size(v), grain: false, edges: { L1: '0.4', L2: '', W1: '', W2: '' },
    perCabinet: 1, quantity: 1, boardKeys: ['0:0'], frames: [frame], ops: [], ...over,
  };
}
/* gaura data printr-un punct din corp: cotele de pe fata le face pointOnFace */
const hole = (p: ProductionPart, face: FaceId, at: Vec3, d: number, depth: number, purpose: HolePurpose, over: Partial<HoleOp> = {}): HoleOp => ({ kind: 'HOLE', face, ...pointOnFace(p.frames[0], face, at), d, depth, purpose, ...over });
/* fata corpului e la z = 280, podeaua la y = 0; x (din cercetare) = adancimea de la fata, y = inaltimea */
function side(which: 'LEFT' | 'RIGHT'): ProductionPart {
  const left = which === 'LEFT', p = panel(left ? 'C1-01' : 'C1-02', left ? box(-300, 0, -280, -282, 742, 280) : box(282, 0, -280, 300, 742, 280), left ? '-Y' : '+Y', '-Z', { position: which });
  const x = left ? -282 : 282, at = (front: number, height: number): Vec3 => [x, height, 280 - front];
  p.ops = [
    ...[[37, 9], [517, 9], [37, 733], [517, 733]].map(([f, h]) => hole(p, 'A', at(f, h), 5, 13, 'CAM_BOLT_FACE')),
    ...[[37, 297], [485, 297], [37, 329], [485, 329]].map(([f, h]) => hole(p, 'A', at(f, h), 5, 12, 'SHELF_PIN')),
    ...[[37, 86], [37, 118], [37, 624], [37, 656]].map(([f, h]) => hole(p, 'A', at(f, h), 5, 13, 'HINGE_PLATE')),
  ];
  return p;
}
const wordsOf = (svg: string): Record<string, string> => Object.fromEntries(all(parseXml(svg), (n) => 'data-word' in n.attrs).map((n) => [n.attrs['data-word'], n.kids.filter((k) => k.tag === 'text')[0].text]));
const FRONT_OF: Record<string, Vec3> = { FAȚĂ: [0, 0, 1], SPATE: [0, 0, -1], SUS: [0, 1, 0], JOS: [0, -1, 0], STÂNGA: [-1, 0, 0], DREAPTA: [1, 0, 0] };
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]].map((x) => x + 0) as Vec3;

describe('productie — asezarea etichetelor', () => {
  it('exemple calculate de mana', () => {
    expect(spreadLabels([], 10, 0, 100)).toEqual([]);
    expect(spreadLabels([5, 30, 70], 10, 0, 100)).toEqual([5, 30, 70]);
    expect(spreadLabels([0, 1, 2], 10, -50, 50)).toEqual([-9, 1, 11]);          // se departeaza in jurul mijlocului lor
    expect(spreadLabels([0, 1, 2], 10, 0, 100)).toEqual([0, 10, 20]);           // marginea din stanga
    expect(spreadLabels([98, 99], 10, 0, 100)).toEqual([90, 100]);              // marginea din dreapta
    expect(spreadLabels([2, 0, 1], 10, -50, 50)).toEqual([11, -9, 1]);          // ordinea din lista ramane a apelantului
    expect(spreadLabels([20, 21, 60], 10, 0, 100)).toEqual([15.5, 25.5, 60]);
    expect(spreadLabels([1, 2, 3], 10, 0, 19)).toBeNull();
    expect(spreadLabels([1, 2, 3], 10, 0, 20)).toEqual([0, 10, 20]);
  });
  it('mereu in ordine, la distanta, in margini, si nicio mutare mica nu le aduce mai aproape de locul lor', () => {
    let seed = 7;
    const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let n = 0; n < 200; n++) {
      const wanted = Array.from({ length: 2 + Math.floor(random() * 14) }, () => random() * 200).sort((a, b) => a - b), gap = 4 + random() * 8;
      const at = spreadLabels(wanted, gap, 0, 200) as number[];
      const fits = (p: number[]) => p.every((x, i) => x >= -1e-6 && x <= 200 + 1e-6 && (i === 0 || x - p[i - 1] >= gap - 1e-6)), cost = (p: number[]) => p.reduce((s, x, i) => s + (x - wanted[i]) ** 2, 0);
      expect(fits(at)).toBe(true);
      for (let k = 0; k < 60; k++) { const from = Math.floor(random() * at.length), to = from + Math.floor(random() * (at.length - from)), d = (random() - 0.5) * 2, moved = at.map((x, i) => (i >= from && i <= to ? x + d : x)); if (fits(moved)) expect(cost(moved)).toBeGreaterThanOrEqual(cost(at) - 1e-6); }
    }
  });
});

describe('productie — desenul piesei', () => {
  it('latura stanga si cea dreapta: aceleasi inaltimi in corp, oglindite pe masa, cu FATA mereu jos pe desen', () => {
    const left = side('LEFT'), right = side('RIGHT'), [pl] = programsFor(left), [pr] = programsFor(right);
    /* scris de mana. Fata interioara in sus, muchia din fata spre operator: latura stanga are SUS in stanga, cea dreapta JOS */
    expect(wordsOf(partDrawingSvg(left, pl))).toEqual({ LEFT: 'SUS', RIGHT: 'JOS', BOTTOM: 'FAȚĂ', TOP: 'SPATE' });
    expect(wordsOf(partDrawingSvg(right, pr))).toEqual({ LEFT: 'JOS', RIGHT: 'SUS', BOTTOM: 'FAȚĂ', TOP: 'SPATE' });
    const spots = (p: CncProgram, purpose: HolePurpose) => readDrawing(partDrawingSvg(p === pl ? left : right, p), p).drills.filter((h) => h.purpose === purpose).map((h) => [Math.round(h.x), Math.round(h.y)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    /* placutele balamalelor sunt la 37 de muchia din fata; pe latura stanga X se masoara de sus: 742 - 656 = 86 */
    expect(spots(pl, 'HINGE_PLATE')).toEqual([[86, 37], [118, 37], [624, 37], [656, 37]]);
    expect(spots(pr, 'HINGE_PLATE')).toEqual([[86, 37], [118, 37], [624, 37], [656, 37]]);
    expect(spots(pl, 'SHELF_PIN')).toEqual([[413, 37], [413, 485], [445, 37], [445, 485]]);        // 742 - 329, 742 - 297
    expect(spots(pr, 'SHELF_PIN')).toEqual([[297, 37], [297, 485], [329, 37], [329, 485]]);
  });

  it('fiecare gaura din proiectul de proba, dusa inapoi in milimetri, e cea din program (o latime mica, una mare)', () => {
    let holes = 0, drawings = 0;
    for (const part of MODEL.parts) {
      const programs = programsFor(part);
      expect(programs.reduce((s, p) => s + p.drills.length + p.sideDrills.length, 0), part.id).toBe(part.ops.filter((o) => o.kind === 'HOLE').length);
      for (const p of programs) for (const o of [{ widthPx: 360, maxBoardPx: 300, theme: 'print' }, { widthPx: 1100 }] as DrawingOptions[]) {
        const read = readDrawing(partDrawingSvg(part, p, o), p);
        sameHoles(read, p, `${part.id} ${p.side}`);
        holes += read.drills.length + read.sides.length; drawings += 1;
      }
    }
    expect(drawings).toBeGreaterThan(150);
    expect(holes).toBeGreaterThan(2000);
  });

  it('cuvintele de pe margini: dreapta × sus = normala fetei de sus, la toate piesele; fata de sus e numita la fel', () => {
    let checked = 0;
    for (const part of MODEL.parts) for (const p of programsFor(part)) {
      const words = wordsOf(partDrawingSvg(part, p)), own = edgeWords(part, p);
      for (const e of ['LEFT', 'RIGHT', 'BOTTOM', 'TOP'] as TableEdge[]) if (own[e]) expect(words[e], part.id).toBe(own[e]);
      if (part.frames.length !== 1) continue;
      expect(Object.keys(own).length).toBe(4);
      const n = cross3(FRONT_OF[own.RIGHT as string], FRONT_OF[own.TOP as string]), i = 'XYZ'.indexOf(part.frames[0].n[1]), want: Vec3 = [0, 0, 0];
      want[i] = (part.frames[0].n[0] === '+' ? 1 : -1) * (p.faceUp === 'A' ? 1 : -1);
      expect(n, `${part.id} ${p.side}`).toEqual(want);
      expect(cross3(FRONT_OF[own.LEFT as string], FRONT_OF[own.BOTTOM as string])).toEqual(want);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(60);
  });

  it('piesa care intra in mai multe locuri, intoarsa: doar cuvintele care sunt la fel peste tot', () => {
    const p = side('LEFT'), turned = { ...p, frames: [p.frames[0], side('RIGHT').frames[0]] }, svg = partDrawingSvg(turned, programsFor(turned)[0]);
    expect(edgeWords(turned, programsFor(turned)[0])).toEqual({ BOTTOM: 'FAȚĂ', TOP: 'SPATE' });
    expect(svg).toContain('Aceeași piesă se montează în 2 locuri, întoarsă diferit');
    const loose = partDrawingSvg({ ...p, frames: [] }, programsFor(p)[0]);
    expect(all(parseXml(loose), (n) => 'data-word' in n.attrs).flatMap((n) => n.kids.map((k) => k.text))).toEqual(['cant 0,4 mm']);
  });

  it('cantul: linie subtire sau groasa, in afara placii, la muchia ei', () => {
    const p = panel('C1-06', box(-298, 2, 280, 298, 740, 298), '+Y', '+X', { name: 'Ușă', kind: 'DOOR', hinge: 'LEFT', edges: { L1: '2', L2: '0.4', W1: '', W2: '2' } });
    p.ops = [hole(p, 'A', [-275.5, 102, 280], 35, 13, 'HINGE_CUP')];
    const [program] = programsFor(p), { root, board } = readDrawing(partDrawingSvg(p, program), program);
    /* spatele usii in sus: X = de jos in sus, Y = de la balamale; L1 (balamale) e jos pe desen, W2 (sus) in dreapta */
    expect(wordsOf(partDrawingSvg(p, program))).toEqual({ LEFT: 'JOS', RIGHT: 'SUS', BOTTOM: 'STÂNGA', TOP: 'DREAPTA' });
    const bands = all(root, (n) => 'data-band' in n.attrs).map((n) => [n.attrs['data-edge'], n.attrs['data-band'], num(n, 'stroke-width'), num(n, 'x1'), num(n, 'y1')] as const);
    expect(bands.map((b) => [b[0], b[1]])).toEqual([['RIGHT', '2'], ['BOTTOM', '2'], ['TOP', '0.4']]);
    expect(bands[0][3]).toBeGreaterThan(board.x + board.w); expect(bands[1][4]).toBeGreaterThan(board.y + board.h); expect(bands[2][4]).toBeLessThan(board.y);
    expect(bands[0][2]).toBeGreaterThan(2 * bands[2][2]);
    const text = fullText(root);
    for (const t of ['cant 2 mm', 'cant 0,4 mm', 'Spatele frontului în sus', 'Balamale pe STÂNGA.', 'Cotă finită 738 × 596 × 18 mm']) expect(text).toContain(t);
  });

  it('cotele de la origine: fiecare X si Y o data, linia pleaca de la gaura, nimic nu se suprapune (panou cu 40 de gauri)', () => {
    const p = side('LEFT');
    /* aglomerari anume: 34 / 37 / 41, 9 / 9,5, randuri la 5 si la 32 mm */
    const us = [9, 9.5, 34, 37, 41, 64, 69, 74, 79, 200, 232, 264, 296, 328, 700, 705, 708, 711, 733, 733.5], vs = [37, 40, 45.5, 50, 480, 483, 485, 523, 9, 9.25];
    p.ops = Array.from({ length: 40 }, (_, i): HoleOp => ({ kind: 'HOLE', face: 'A', p: us[i % us.length], q: vs[(i * 3 + Math.floor(i / us.length)) % vs.length], d: 5, depth: 12, purpose: i % 2 ? 'SHELF_PIN' : 'RUNNER' }));
    const [program] = programsFor(p);
    for (const widthPx of [360, 420, 718, 900]) {
      const { root, board, scale } = readDrawing(partDrawingSvg(p, program, { widthPx }), program);
      noTextOverText(root, `40 de gauri, ${widthPx}`);
      for (const [axis, values] of [['X', us], ['Y', vs]] as const) {
        const labels = all(root, (n) => n.attrs['data-ordinate'] === axis).map((g) => ({ text: g.kids[1].text, d: (g.kids[0].attrs.d.match(/-?[\d.]+/g) as string[]).map(Number) }));
        expect(labels.map((l) => l.text).sort()).toEqual(['0', ...values.map((v) => String(v).replace('.', ','))].sort());
        for (const l of labels) {
          const v = Number(l.text.replace(',', '.')), want = axis === 'X' ? board.x + v * scale : board.y + board.h - v * scale;
          expect(Math.abs(l.d[axis === 'X' ? 0 : 1] - want), `${axis} ${l.text}`).toBeLessThan(0.02);
        }
      }
    }
  });

  it('toate desenele proiectului: niciun text peste alt text si nimic in afara foii', () => {
    for (const part of MODEL.parts) {
      const programs = programsFor(part);
      /* 360 si 718 = marimile din fisele tiparite (documents.ts) */
      for (const p of programs.length ? programs : [null]) for (const [widthPx, maxBoardPx] of [[360, 300], [480, 560], [718, 420], [900, 560]]) {
        noTextOverText(parseXml(partDrawingSvg(part, p, { widthPx, maxBoardPx, pairId: mirrorPairOf(MODEL, part)?.id })), `${part.id} ${p?.side ?? '-'} ${widthPx}`);
      }
    }
  });

  it('fiecare litera din tabel e si pe desen, langa o gaura de felul ei, fara sa acopere o gaura', () => {
    for (const part of MODEL.parts) for (const p of programsFor(part)) for (const [widthPx, maxBoardPx] of [[360, 300], [480, 560], [718, 420], [900, 560]]) {
      const root = parseXml(partDrawingSvg(part, p, { widthPx, maxBoardPx })), tags = all(root, (n) => 'data-tag' in n.attrs), marks = new Set(holeTable(p).map((r) => r.mark));
      const circles = all(root, (n) => 'data-hole' in n.attrs).flatMap((g) => g.kids.filter((k) => k.tag === 'circle'));
      expect([...new Set(tags.map((t) => t.attrs['data-tag']))].sort(), `${part.id} ${widthPx}`).toEqual([...marks].sort());
      const shapes = all(root, (n) => 'data-hole' in n.attrs).map((g) => { const s = g.kids.filter((k) => k.tag !== 'title')[0], round = s.tag === 'circle'; return { mark: g.attrs['data-hole'], x: round ? num(s, 'cx') : num(s, 'x'), y: round ? num(s, 'cy') : num(s, 'y'), w: round ? 0 : num(s, 'width'), h: round ? 0 : num(s, 'height'), r: round ? num(s, 'r') : 0 }; });
      for (const t of tags) {
        expect(marks.has(t.attrs['data-tag'])).toBe(true);
        const [b] = textBoxes(t);
        const away = Math.min(...shapes.filter((s) => s.mark === t.attrs['data-tag']).map((s) => Math.hypot(Math.max(b.x - s.x - s.w, 0, s.x - b.x - b.w), Math.max(b.y - s.y - s.h, 0, s.y - b.y - b.h)) - s.r));
        if (away > 20) throw new Error(`${part.id}: litera ${t.attrs['data-tag']} e departe de gaurile ei (${away} px)`);
        for (const k of circles) { const reach = num(k, 'r'), dx = Math.max(b.x - num(k, 'cx'), 0, num(k, 'cx') - b.x - b.w), dy = Math.max(b.y - num(k, 'cy'), 0, num(k, 'cy') - b.y - b.h); if (Math.hypot(dx, dy) <= reach) throw new Error(`${part.id}: litera ${t.attrs['data-tag']} peste o gaura`); }
      }
    }
  });

  it('piesa mai lata decat lunga sta cu latimea pe X, iar fibra e aratata pe lungime', () => {
    const p = panel('C1-07', box(-298, 2, 280, 298, 184, 298), '+Y', '+X', { name: 'Front sertar', kind: 'DRAWER_FRONT', grain: true });
    p.ops = [hole(p, 'A', [-64, 93, 280], 5, 18, 'HANDLE', { through: true }), hole(p, 'A', [64, 93, 280], 5, 18, 'HANDLE', { through: true }), hole(p, 'A', [-250, 20, 280], 5, 12, 'RUNNER')];
    const [program] = programsFor(p);
    expect([program.lx, program.ly, program.rotated]).toEqual([596, 182, true]);
    const read = readDrawing(partDrawingSvg(p, program), program);
    sameHoles(read, program, 'front');
    /* X = latimea, de la stanga la dreapta; Y = in jos pe front. Spatele in sus: dreapta × jos = spre perete */
    expect(wordsOf(partDrawingSvg(p, program))).toEqual({ LEFT: 'STÂNGA', RIGHT: 'DREAPTA', BOTTOM: 'SUS', TOP: 'JOS' });
    expect(all(read.root, (n) => 'data-grain' in n.attrs).map((n) => n.attrs['data-grain'])).toEqual(['Y']);
    expect(fullText(read.root)).toContain('fibra: pe latura de 182 mm, nu se rotește');
    const straight = { ...side('LEFT'), grain: true };
    expect(all(parseXml(partDrawingSvg(straight, programsFor(straight)[0])), (n) => 'data-grain' in n.attrs).map((n) => n.attrs['data-grain'])).toEqual(['X']);
    expect(partDrawingSvg(side('LEFT'), programsFor(side('LEFT'))[0])).not.toMatch(/fibra|data-grain/);
  });

  it('numele intreg al piesei se vede si pe desenul ingust: unul prea lung trece pe randul urmator, fara „…”', () => {
    const p = { ...side('LEFT'), name: 'Despărțitor orizontal' }, [program] = programsFor(p);
    for (const widthPx of [360, 900]) expect(byTag(parseXml(partDrawingSvg(p, program, { widthPx })), 'text')[0].text).toBe('C1-01 · Despărțitor orizontal');
    /* prin ce difera doua piese se scrie la capatul numelui: acolo nu are voie sa lipseasca nimic */
    const name = 'Laterală sertar tandembox, partea din stânga (sertarul 3)', svg = parseXml(partDrawingSvg({ ...p, name }, program, { widthPx: 360 }));
    const long = byTag(svg, 'text'), rows = long.slice(0, long.findIndex((x) => x.text === 'Fața interioară în sus'));
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.map((x) => x.text).join(' ')).toBe(`C1-01 · ${name}`);
    /* randurile nu se ating intre ele, iar caseta cu fata de sus vine sub ultimul */
    const ys = [...rows, long[rows.length]].map((x) => Number(x.attrs.y));
    for (let i = 1; i < ys.length; i += 1) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(18);
    for (const x of rows) expect(textWidth(x.text, 16)).toBeLessThanOrEqual(360 - 2 * 12);
  });

  it('numarul de bucati sta intreg pe un rand, la orice material; un nume fara spatii ramane in desen', () => {
    const p = side('LEFT'), [program] = programsFor(p);
    for (const materialName of ['PAL Alb 18', 'MDF vopsit alb mat 19 mm', 'PAL Stejar Sonoma Deschis 3025 MR 18 mm', 'PAL_FARA_SPATII_'.repeat(9)]) for (const quantity of [1, 12, 124]) for (const widthPx of [360, 480, 718, 900]) {
      const svg = partDrawingSvg({ ...p, materialName, quantity }, program, { widthPx, theme: 'print' }), root = parseXml(svg);
      expect(svg, `${materialName} ${widthPx}`).toMatch(new RegExp(` · ${quantity} buc\\.</text>`));
      noTextOverText(root, `${materialName} ${widthPx}`);
    }
  });

  it('gauri pe ambele fete: doua desene, cele de trecere si din muchii doar pe primul, cu cuvintele intoarse', () => {
    const p = side('LEFT');
    p.ops.push({ kind: 'HOLE', face: 'B', p: 100, q: 60, d: 5, depth: 12, purpose: 'OTHER' }, { kind: 'HOLE', face: 'B', p: 300, q: 200, d: 7, depth: 18, through: true, purpose: 'CONFIRMAT_FACE' }, { kind: 'HOLE', face: 'W1', p: 37, q: 9, d: 8, depth: 34, purpose: 'DOWEL_EDGE' });
    for (const flipAxis of ['SHORT', 'LONG'] as const) {
      const [one, two] = programsFor(p, { flipAxis }), first = partDrawingSvg(p, one), second = partDrawingSvg(p, two);
      sameHoles(readDrawing(first, one), one, 'partea 1'); sameHoles(readDrawing(second, two), two, 'partea 2');
      expect([one.drills.length, one.sideDrills.length, two.drills.length, two.sideDrills.length]).toEqual([13, 1, 1, 0]);
      expect(fullText(parseXml(first))).toContain('Partea 1 din 2. Se găurește pe ambele fețe');
      expect(fullText(parseXml(second))).toContain(`Partea 2 din 2. Placa este întoarsă peste latura ${flipAxis === 'SHORT' ? 'scurtă (stânga ajunge în dreapta)' : 'lungă (marginea de jos ajunge sus)'}`);
      expect([fullText(parseXml(first)).includes('Fața interioară în sus'), fullText(parseXml(second)).includes('Fața exterioară în sus')]).toEqual([true, true]);
      expect(wordsOf(second)).toEqual(flipAxis === 'SHORT' ? { LEFT: 'JOS', RIGHT: 'SUS', BOTTOM: 'FAȚĂ', TOP: 'SPATE' } : { LEFT: 'SUS', RIGHT: 'JOS', BOTTOM: 'SPATE', TOP: 'FAȚĂ' });
      expect([first.match(/cerc dublu/g)?.length, second.match(/cerc dublu/g)?.length ?? 0]).toEqual([1, 0]);
    }
  });

  it('gaurirea inainte de cant: desenul are marimea placii taiate si o spune', () => {
    const p = { ...side('LEFT'), edges: { L1: '2', L2: '', W1: '2', W2: '' }, cutLength: 740, cutWidth: 558 } as ProductionPart, [cut] = programsFor(p, { programSize: 'CUT' }), [whole] = programsFor(p);
    const read = readDrawing(partDrawingSvg(p, cut), cut);
    sameHoles(read, cut, 'taiat');
    expect(Math.min(...read.drills.map((h) => h.y))).toBeCloseTo(35, 1);        // 37 - 2 mm de cant
    expect(fullText(read.root)).toContain('Se găurește înainte de cant: cotele de pe desen sunt ale plăcii tăiate, 740 × 558 mm.');
    expect(fullText(read.root)).toContain('De tăiat 740 × 558 mm');
    expect(partDrawingSvg(p, whole)).not.toContain('înainte de cant');
  });

  it('fara gauri: placa se deseneaza la fel; program lipsa la o piesa gaurita = partea 1 a ei, nu o placa goala', () => {
    const plain = panel('C1-08', box(-281, 300, -240, 281, 318, 280), '-X', '-Z', { name: 'Poliță', kind: 'SHELF' }), root = parseXml(partDrawingSvg(plain, null));
    expect(fullText(root)).toContain('Fără găuri.');
    expect(fullText(root)).toContain('Fața de dedesubt în sus');
    expect(all(root, (n) => 'data-hole' in n.attrs)).toEqual([]);
    const p = side('LEFT');
    expect(partDrawingSvg(p, null)).toBe(partDrawingSvg(p, programsFor(p)[0]));
  });

  it('canalele se vad la locul lor, cu cota axului', () => {
    const p = side('LEFT');
    p.ops = [{ kind: 'GROOVE', face: 'A', u0: 0, v0: 546, u1: 742, v1: 546, width: 4, depth: 8, purpose: 'BACK' }];
    const [program] = programsFor(p), svg = partDrawingSvg(p, program), { root, board, scale } = readDrawing(svg, program), [g] = all(root, (n) => 'data-groove' in n.attrs), r = g.kids[0];
    expect([num(r, 'x'), num(r, 'width')]).toEqual([board.x, board.w]);
    expect((board.y + board.h - num(r, 'y') - num(r, 'height') / 2) / scale).toBeCloseTo(546, 1);
    expect(num(r, 'height') / scale).toBeCloseTo(4, 1);
    expect(all(root, (n) => n.attrs['data-ordinate'] === 'Y').map((n) => n.kids[1].text)).toEqual(['0', '546']);
    expect(fullText(root)).toContain('Canale: 1');
    expect(fullText(root)).toContain('Canal pentru spate: 4 mm lățime × 8 mm adâncime, de sus');
  });

  it('numele scrise de oameni nu pot strica desenul', () => {
    const evil = `<script>"&'</text></svg><img src=x onerror=alert(1)> \u0000\u0007\ud800 \u202e]]> ${'ș'.repeat(80)}`;
    const p = { ...side('LEFT'), id: 'C1-01"><script>', name: evil, materialName: evil };
    p.ops = p.ops.map((o, i) => (i ? o : { ...o, jointId: `"><script>${evil}` })) as HoleOp[];
    for (const o of [{}, { idPrefix: '"><script> x', pairId: evil, highlight: { jointId: `"><script>${evil}` } }] as DrawingOptions[]) {
      const svg = partDrawingSvg(p, programsFor(p)[0], o), root = parseXml(svg);
      expect(new Set(all(root, () => true).map((n) => n.tag))).toEqual(new Set(['svg', 'text', 'rect', 'line', 'path', 'circle', 'g', 'title']));
      expect(svg).not.toContain('<script');
      expect(all(root, (n) => Object.keys(n.attrs).some((k) => /^on/i.test(k)))).toEqual([]);
      expect(fullText(root)).toContain('<script>"&\'</text>');
      if (o.idPrefix) { expect(root.attrs.id).toMatch(/^[A-Za-z0-9_-]+$/); expect(byTag(root, 'title')[0].attrs.id).toBe(root.attrs['aria-labelledby']); }
    }
    expect(svgText('a<b>"c\'&\ud800\u0001\uffff\u202ez🪚')).toBe('a&lt;b&gt;&quot;c&#39;&amp;\ufffd \ufffdz🪚');
  });

  it('culori: la tipar doar negru si gri; pe ecran doar variabilele aplicatiei, cu rezerva', () => {
    const p = side('LEFT'), [program] = programsFor(p), solid = cabinetSolids(MODEL, 'C10');
    expect(solid.length).toBeGreaterThan(10);
    for (const make of [(theme: 'screen' | 'print') => partDrawingSvg(p, program, { theme, highlight: { purpose: 'SHELF_PIN' } }), (theme: 'screen' | 'print') => cabinetIsometricSvg(MODEL, 'C10', { theme, explode: 0.5 }), (theme: 'screen' | 'print') => cabinetFrontSvg(MODEL, 'C11', { theme })]) {
      const colours = (svg: string) => new Set(all(parseXml(svg), () => true).flatMap((n) => [n.attrs.fill, n.attrs.stroke]).filter((x) => x && x !== 'none'));
      for (const x of colours(make('print'))) expect(x).toMatch(/^#(([0-9a-f])\2\2|([0-9a-f]{2})\3\3)$/);
      for (const x of colours(make('screen'))) expect(x).toMatch(/^hsl\(var\(--(foreground|muted-foreground|walnut|background), [\d.]+ [\d.]+% [\d.]+%\)( \/ [\d.]+)?\)$/);
    }
  });

  it('evidentierea: gaurile alese au inel, celelalte palesc; numerele din SVG sunt curate', () => {
    const p = side('LEFT'), [program] = programsFor(p), root = parseXml(partDrawingSvg(p, program, { highlight: { purpose: 'HINGE_PLATE' } })), holes = all(root, (n) => 'data-hole' in n.attrs);
    expect(holes.filter((n) => n.attrs.opacity === undefined).map((n) => n.attrs['data-purpose'])).toEqual(Array(4).fill('HINGE_PLATE'));
    expect(holes.filter((n) => n.attrs.opacity !== undefined).length).toBe(8);
    sameHoles(readDrawing(partDrawingSvg(p, program, { highlight: { purpose: 'HINGE_PLATE' } }), program), program, 'evidentiat');
    expect(all(parseXml(partDrawingSvg(p, program, { highlight: {} })), (n) => 'opacity' in n.attrs)).toEqual([]);
    for (const svg of [partDrawingSvg(p, program), cabinetIsometricSvg(MODEL, 'C15', { explode: 1 }), cabinetFrontSvg(MODEL, 'C20')]) {
      expect(svg).not.toMatch(/NaN|Infinity|undefined|null|-0[ "LHVMZ]|\de[+-]\d/);
      expect(svg).not.toMatch(/["LHVM ]-?\d+\.\d{3,}/);
    }
    expect(partDrawingSvg(p, program)).toBe(partDrawingSvg(clona(p) as ProductionPart, clona(program) as CncProgram));
  });

  it('perechea in oglinda: aceeasi piesa pe partea cealalta a aceluiasi corp', () => {
    const sides = MODEL.parts.filter((p) => p.kind === 'SIDE' && p.position === 'LEFT' && MODEL.parts.some((x) => x.cabinetId === p.cabinetId && x.position === 'RIGHT' && x.kind === 'SIDE'));
    expect(sides.length).toBeGreaterThan(8);
    for (const p of sides) { const twin = mirrorPairOf(MODEL, p) as ProductionPart; expect([twin.position, twin.length, twin.width, twin.cabinetId]).toEqual(['RIGHT', p.length, p.width, p.cabinetId]); expect(mirrorPairOf(MODEL, twin)?.id).toBe(p.id); }
    const shelf = MODEL.parts.find((p) => p.kind === 'SHELF') as ProductionPart;
    expect(mirrorPairOf(MODEL, shelf)).toBeNull();
    expect(partDrawingSvg(sides[0], programsFor(sides[0])[0], { pairId: 'C1-02' })).toContain('Piesă de STÂNGA. Perechea în oglindă este C1-02: nu le schimbați între ele.');
    expect(faceUpLabel({ kind: 'DIVIDER', frames: side('LEFT').frames }, 'A')).toBe('fața din dreapta');
  });
});

describe('productie — tabelul gaurilor', () => {
  const program: CncProgram = {
    partId: 'C1-03', name: 'C1-03', side: 1, sides: 1, faceUp: 'B', lx: 564, ly: 560, lz: 18, rotated: false, flip: null, edges: { LEFT: 'W2', RIGHT: 'W1', BOTTOM: 'L1', TOP: 'L2' }, grooves: [],
    drills: [
      { x: 530, y: 517, d: 15, depth: 13.5, through: false, purpose: 'CAM', jointId: 'a' }, { x: 34, y: 37, d: 15, depth: 13.5, through: false, purpose: 'CAM' }, { x: 34, y: 517, d: 15, depth: 13.5, through: false, purpose: 'CAM' },
      { x: 100, y: 50, d: 5, depth: 12, through: false, purpose: 'SHELF_PIN' }, { x: 100, y: 82, d: 5, depth: 12, through: false, purpose: 'SHELF_PIN' }, { x: 200, y: 50, d: 5, depth: 18, through: true, purpose: 'SHELF_PIN' },
    ],
    sideDrills: [
      { edge: 'TOP', x: 300, y: 560, z: 9, d: 8, depth: 30, purpose: 'DOWEL_EDGE' }, { edge: 'LEFT', x: 0, y: 37, z: 9, d: 8, depth: 34, purpose: 'CAM_BOLT_EDGE' }, { edge: 'LEFT', x: 0, y: 517, z: 9, d: 8, depth: 34, purpose: 'CAM_BOLT_EDGE' },
      { edge: 'RIGHT', x: 564, y: 37, z: 9, d: 8, depth: 34, purpose: 'CAM_BOLT_EDGE' }, { edge: 'BOTTOM', x: 300, y: 0, z: 9.5, d: 8, depth: 30, purpose: 'DOWEL_EDGE' },
    ],
  };
  it('gaurile la fel intr-un rand; „SUS” e doar gaurirea de sus, muchia de sus a desenului are alta cheie', () => {
    expect(holeTable(program)).toEqual([
      { mark: 'A', purpose: 'CAM', d: 15, depth: 13.5, through: false, face: 'SUS', points: [{ x: 34, y: 37 }, { x: 34, y: 517 }, { x: 530, y: 517 }] },
      { mark: 'B', purpose: 'SHELF_PIN', d: 5, depth: 12, through: false, face: 'SUS', points: [{ x: 100, y: 50 }, { x: 100, y: 82 }] },
      { mark: 'C', purpose: 'SHELF_PIN', d: 5, depth: 18, through: true, face: 'SUS', points: [{ x: 200, y: 50 }] },
      { mark: 'D', purpose: 'CAM_BOLT_EDGE', d: 8, depth: 34, through: false, face: 'STANGA', points: [{ x: 0, y: 37, z: 9 }, { x: 0, y: 517, z: 9 }] },
      { mark: 'E', purpose: 'CAM_BOLT_EDGE', d: 8, depth: 34, through: false, face: 'DREAPTA', points: [{ x: 564, y: 37, z: 9 }] },
      { mark: 'F', purpose: 'DOWEL_EDGE', d: 8, depth: 30, through: false, face: 'MUCHIE_JOS', points: [{ x: 300, y: 0, z: 9.5 }] },
      { mark: 'G', purpose: 'DOWEL_EDGE', d: 8, depth: 30, through: false, face: 'MUCHIE_SUS', points: [{ x: 300, y: 560, z: 9 }] },
    ]);
    expect(holeTable({ ...program, drills: [], sideDrills: [] })).toEqual([]);
    /* programul nu se schimba cand se face tabelul */
    expect(program.drills[0].x).toBe(530);
  });
  it('gaurile care difera prin orice (rost, diametru, adancime, trecere, muchie) raman pe randuri diferite', () => {
    const base = { x: 100, y: 50, d: 5, depth: 12, through: false, purpose: 'SHELF_PIN' as HolePurpose }, sideBase = { edge: 'LEFT' as TableEdge, x: 0, y: 37, z: 9, d: 8, depth: 34, purpose: 'DOWEL_EDGE' as HolePurpose };
    for (const other of [{ d: 6 }, { depth: 15 }, { depth: 12.5 }, { through: true }, { purpose: 'RUNNER' as HolePurpose }]) {
      const rows = holeTable({ ...program, drills: [base, { ...base, x: 200, ...other }], sideDrills: [] });
      expect(rows.length, JSON.stringify(other)).toBe(2);
      expect(rows.map((r) => [r.d, r.depth, r.through, r.purpose, r.points[0].x]).sort()).toEqual([[5, 12, false, 'SHELF_PIN', 100], [other.d ?? 5, other.depth ?? 12, other.through ?? false, other.purpose ?? 'SHELF_PIN', 200]].sort());
    }
    for (const other of [{ d: 7 }, { depth: 30 }, { edge: 'RIGHT' as TableEdge, x: 564 }, { purpose: 'CAM_BOLT_EDGE' as HolePurpose }]) expect(holeTable({ ...program, drills: [], sideDrills: [sideBase, { ...sideBase, y: 69, ...other }] }).length, JSON.stringify(other)).toBe(2);
    expect(holeTable({ ...program, drills: [base, { ...base, x: 200, jointId: 'z' }], sideDrills: [] }).length).toBe(1);
  });
  it('coordonatele se scriu adunate dupa cota comuna', () => {
    expect(holeTable(program).map((r) => holeCoordinates(r))).toEqual([
      ['Y 37: X 34', 'Y 517: X 34, 530'], ['X 100: Y 50, 82'], ['Y 50: X 200'], ['Y 37, 517, la 9 mm de fața de jos'], ['Y 37, la 9 mm de fața de jos'], ['X 300, la 9,5 mm de fața de jos'], ['X 300, la 9 mm de fața de jos'],
    ]);
  });
  it('tabelul din desen are toate randurile si se poate ascunde; peste 26 de feluri literele se dubleaza', () => {
    const p = { ...side('LEFT'), length: 564, width: 560 };
    const text = fullText(parseXml(partDrawingSvg(p, program)));
    for (const t of ['Găuri: 11', 'Excentric: Ø15 × 13,5 mm adâncime, de sus, 3 buc.', 'Suport de poliță: Ø5, străpunsă, de sus, 1 buc.', 'Y 517: X 34, 530']) expect(text).toContain(t);
    expect(fullText(parseXml(partDrawingSvg(p, program, { showHoleTable: false })))).not.toContain('Găuri: 11');
    const many = { ...program, sideDrills: [], drills: Array.from({ length: 28 }, (_, i) => ({ x: 20 + i * 18, y: 100, d: 3 + i, depth: 10, through: false, purpose: 'OTHER' as const })) };
    expect(holeTable(many).slice(24).map((r) => r.mark)).toEqual(['Y', 'Z', 'AA', 'AB']);
    expect(wrapText('unu doi trei', 10, 1)).toEqual(['unu', 'doi', 'trei']);
    /* coada ramane langa ultimul cuvant; un cuvant fara spatii se rupe, fara sa piarda litere */
    for (let max = Math.ceil(textWidth('mm · 12 buc.', 11)); max < 200; max += 3) expect(wrapText('PAL Alb 18 mm', 11, max, ' · 12 buc.').at(-1), String(max)).toMatch(/ · 12 buc\.$/);
    for (const rows of [wrapText('X'.repeat(500), 11, 336), wrapText(`PAL ${'Ș'.repeat(90)} alb`, 11, 120, ' · 3 buc.')]) expect(Math.max(...rows.map((r) => textWidth(r, 11)))).toBeLessThanOrEqual(336);
    expect(wrapText('X'.repeat(500), 11, 336).join('')).toBe('X'.repeat(500));
  });
});

/* ------------------------------ vederile corpului ------------------------------ */
/* raza spre privitor, socotita altfel decat in cod: intervalul (intrare, iesire) din fiecare cutie, fara tolerante */
const ray = (p: Vec3, b: Box3): [number, number] | null => {
  let from = -Infinity, to = Infinity;
  for (const i of [0, 1, 2]) { from = Math.max(from, b.min[i] - p[i]); to = Math.min(to, b.max[i] - p[i]); }
  return from < to ? [from, to] : null;
};
/* cat de departe de o schimbare e raspunsul (mm): punctele de pe granita nu se judeca */
const clearance = (p: Vec3, boxes: Box3[]) => Math.min(...boxes.map((b) => { let from = -Infinity, to = Infinity; for (const i of [0, 1, 2]) { from = Math.max(from, b.min[i] - p[i]); to = Math.min(to, b.max[i] - p[i]); } return Math.min(Math.abs(to - from), Math.abs(to)); }));
let seed = 99;
const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
/* cutii care nu se intersecteaza, puse la intamplare; multe se ating */
function scene(n: number): Box3[] {
  const out: Box3[] = [];
  for (let tries = 0; out.length < n && tries < 4000; tries++) {
    const at = [0, 1, 2].map(() => Math.round(random() * 9) * 20), size = [0, 1, 2].map(() => 20 * (1 + Math.floor(random() ** 3 * 9))), b = box(at[0], at[1], at[2], at[0] + size[0], at[1] + size[1], at[2] + size[2]);
    if (out.every((o) => [0, 1, 2].some((i) => o.max[i] <= b.min[i] || b.max[i] <= o.min[i]))) out.push(b);
  }
  return out;
}
/* trei bare care se acopera in cerc: fiecare e in fata uneia si in spatele celeilalte */
const RING = [box(0, 40, 60, 100, 50, 70), box(60, 0, 40, 70, 100, 50), box(40, 60, 0, 50, 70, 100)];

describe('productie — vederea izometrica', () => {
  it('directia privirii si o cutie singura: 9 muchii, cele 3 din coltul ascuns lipsesc', () => {
    expect(project([1, 1, 1]).map((x) => Math.abs(Math.round(x * 1e9)))).toEqual([0, 0]);
    expect(project([100, 0, 0])).toEqual([86.60254037844386, 50]);
    expect(project([0, 100, 0])).toEqual([0, -100]);
    expect(project([0, 0, 100])).toEqual([-86.60254037844386, 50]);
    const edges = visibleEdges([box(0, 0, 0, 100, 50, 30)]).map((e) => `${e.from.join(',')} ${e.to.join(',')}`).sort();
    expect(edges).toEqual([
      '0,0,30 100,0,30', '0,0,30 0,50,30', '0,50,0 0,50,30', '0,50,0 100,50,0', '0,50,30 100,50,30', '100,0,0 100,0,30', '100,0,0 100,50,0', '100,0,30 100,50,30', '100,50,0 100,50,30',
    ].sort());
  });

  it('un stalp pe o placa ascunde exact 20 mm din muchiile din spate ale placii', () => {
    const plate = box(0, 0, 0, 100, 10, 100), post = box(40, 10, 40, 60, 70, 60), edges = visibleEdges([plate, post]).filter((e) => e.of === 0);
    /* (t, 10, 0) + s(1, 1, 1) intra in stalp pentru s in (40, 60) si t + s in (40, 60): t < 20 */
    const back = edges.filter((e) => e.axis === 0 && e.from[1] === 10 && e.from[2] === 0), side2 = edges.filter((e) => e.axis === 2 && e.from[1] === 10 && e.from[0] === 0);
    for (const [list, i] of [[back, 0], [side2, 2]] as const) { expect(list.length).toBe(1); expect(list[0].from[i]).toBeCloseTo(20, 0); expect(list[0].to[i]).toBe(100); }
  });

  it('muchiile ascunse: acelasi raspuns ca razele, pe scene intamplatoare si pe corpurile din proiect', () => {
    const scenes = [RING, ...Array.from({ length: 40 }, (_, i) => scene(3 + (i % 12)))];
    for (const c of MODEL.cabinets) for (const explode of [0, 0.6]) { const b = cabinetSolids(MODEL, c.id).map((s) => s.box), d = explodeOffsets(b, explode); scenes.push(b.map((x, i) => ({ min: x.min.map((v, k) => v + d[i][k]) as Vec3, max: x.max.map((v, k) => v + d[i][k]) as Vec3 }))); }
    let judged = 0;
    for (const boxes of scenes) {
      const edges = visibleEdges(boxes);
      boxes.forEach((b, of) => {
        for (const axis of [0, 1, 2] as const) for (const cj of [0, 1]) for (const ck of [0, 1]) {
          const j = (axis + 1) % 3, k = (axis + 2) % 3, p: Vec3 = [...b.min];
          p[j] = cj ? b.max[j] : b.min[j]; p[k] = ck ? b.max[k] : b.min[k];
          const own = edges.filter((e) => e.of === of && e.axis === axis && e.from[j] === p[j] && e.from[k] === p[k]);
          for (let n = 0; n < 6; n++) {
            const t = b.min[axis] + random() * (b.max[axis] - b.min[axis]), q: Vec3 = [...p];
            q[axis] = t;
            if (clearance(q, boxes) < 0.5) { if (cj === 0 && ck === 0) expect(own.some((e) => t > e.from[axis] + 0.2 && t < e.to[axis] - 0.2)).toBe(false); continue; }
            const hidden = boxes.some((x) => { const r = ray(q, x); return r !== null && r[1] > 0; });
            if (own.some((e) => t >= e.from[axis] && t <= e.to[axis]) === hidden || isVisible(q, boxes) === hidden) throw new Error(`${JSON.stringify(b)} axa ${axis} la ${t}: trebuia ${hidden ? 'ascuns' : 'vizibil'}`);
            judged += 1;
          }
        }
      });
    }
    expect(judged).toBeGreaterThan(8000);
  });

  it('ordinea de umplere: ce se vede deasupra e cutia cea mai apropiata, si cand trei se acopera in cerc', () => {
    expect([isBehind(RING[1], RING[0]), isBehind(RING[2], RING[1]), isBehind(RING[0], RING[2])]).toEqual([true, true, true]);
    expect(paintOrder(RING).length).toBeGreaterThan(3);
    const scenes = [RING, ...Array.from({ length: 60 }, (_, i) => scene(3 + (i % 14))), ...MODEL.cabinets.map((c) => cabinetSolids(MODEL, c.id).map((s) => s.box))];
    let judged = 0;
    for (const boxes of scenes) {
      const order = paintOrder(boxes);
      expect(new Set(order.map((x) => x.of)).size).toBe(boxes.length);
      const lo = [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i]))), hi = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i])));
      for (let n = 0; n < 120; n++) {
        const p = [0, 1, 2].map((i) => lo[i] + random() * (hi[i] - lo[i])) as Vec3, hits = boxes.map((b, of) => ({ of, r: ray(p, b) })).filter((x) => x.r !== null) as { of: number; r: [number, number] }[];
        if (!hits.length || boxes.some((b) => { let f = -Infinity, t = Infinity; for (const i of [0, 1, 2]) { f = Math.max(f, b.min[i] - p[i]); t = Math.min(t, b.max[i] - p[i]); } return Math.abs(t - f) < 0.7; })) continue;
        const nearest = hits.sort((a, b) => b.r[1] - a.r[1]), last = [...order].reverse().find((x) => ray(p, x.box));
        const depth = (a: Box3, b: Box3) => Math.min(...[0, 1, 2].map((i) => Math.min(a.max[i] - b.min[i], b.max[i] - a.min[i])));
        if (nearest.length > 1 && (nearest[0].r[1] - nearest[1].r[1] < 0.6 || depth(boxes[nearest[0].of], boxes[nearest[1].of]) > 15)) continue;
        expect((last as { of: number }).of).toBe(nearest[0].of);
        judged += 1;
      }
    }
    expect(judged).toBeGreaterThan(2500);
  });

  it('piesele departate: laturile in parti, capacul in sus, usa in fata, spatele in spate; nicio piesa prin alta', () => {
    const solids = cabinetSolids(MODEL, 'C11'), offsets = explodeOffsets(solids.map((s) => s.box), 0.5), of = (test: (p: ProductionPart) => boolean) => offsets[solids.findIndex((s) => test(s.part))];
    const left = of((p) => p.kind === 'SIDE' && p.position === 'LEFT'), right = of((p) => p.kind === 'SIDE' && p.position === 'RIGHT');
    expect(left[0]).toBeLessThan(-20); expect(right[0]).toBe(-left[0]);
    expect(of((p) => p.kind === 'TOP')[1]).toBeGreaterThan(20); expect(of((p) => p.kind === 'BOTTOM')[1]).toBeLessThan(-20);
    expect(of((p) => p.kind === 'DOOR')[2]).toBeGreaterThan(20); expect(of((p) => p.kind === 'BACK_PANEL')[2]).toBeLessThan(-20);
    expect(explodeOffsets(solids.map((s) => s.box), 0)).toEqual(solids.map(() => [0, 0, 0]));
    const depth = (a: Box3, b: Box3) => Math.min(...[0, 1, 2].map((i) => Math.min(a.max[i] - b.min[i], b.max[i] - a.min[i])));
    for (const c of MODEL.cabinets) for (const e of [0.2, 1, 5]) {
      const solids = cabinetSolids(MODEL, c.id), list = solids.map((s) => s.box), slides = solids.map((s) => s.part.kind === 'SLIDING_DOOR'), d = explodeOffsets(list, e), moved = list.map((b, i): Box3 => ({ min: b.min.map((v, k) => v + d[i][k]) as Vec3, max: b.max.map((v, k) => v + d[i][k]) as Vec3 }));
      /* usa glisanta si politele / despartitorul prea adanci se calca si in corpul montat (SLIDING_*_DEPTH), deci nu se compara */
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (slides[i] === slides[j]) expect(depth(moved[i], moved[j]), `${c.no} ${i} ${j}`).toBeLessThanOrEqual(Math.max(0, depth(list[i], list[j])) + 0.31);
    }
  });

  it('un balon pentru fiecare piesa, cu ultimele cifre din cod; cele ascunse sunt scrise dedesubt', () => {
    expect(['C1-05', 'C10-12', 'CAM-03', 'C2-07b', 'X', ''].map(partNumber)).toEqual(['05', '12', '03', '07', 'X', '']);
    for (const c of MODEL.cabinets) for (const o of [{}, { explode: 0.7 }, { hideFronts: true, explode: 0.4, widthPx: 420 }, { hideFronts: true, theme: 'print', widthPx: 410, maxHeightPx: 330 }] as IsometricOptions[]) {
      const root = parseXml(cabinetIsometricSvg(MODEL, c.id, o)), balloons = all(root, (n) => 'data-balloon' in n.attrs), ids = [...new Set(cabinetSolids(MODEL, c.id, 'hideFronts' in o).map((s) => s.part.id))];
      const hiddenText = /Nu se văd în desen: ([\d, ]+)\./.exec(fullText(root).replace(/\s+/g, ' ')), unseen = hiddenText ? hiddenText[1].split(', ') : [];
      expect([...balloons.map((b) => partNumber(b.attrs['data-balloon'])), ...unseen].sort(), c.no).toEqual(ids.map(partNumber).sort());
      const discs = balloons.map((b) => ({ x: num(byTag(b, 'circle')[1], 'cx'), y: num(byTag(b, 'circle')[1], 'cy'), text: byTag(b, 'text')[0].text, id: b.attrs['data-balloon'] }));
      for (const d of discs) { expect(d.text).toBe(partNumber(d.id)); expect(d.x > 10 && d.x < num(root, 'width') - 10 && d.y > 10 && d.y < num(root, 'height') - 9, `${c.no} ${d.id}`).toBe(true); }
      for (let i = 0; i < discs.length; i++) for (let j = i + 1; j < discs.length; j++) expect(Math.hypot(discs[i].x - discs[j].x, discs[i].y - discs[j].y)).toBeGreaterThan(21);
      noTextOverText(root, `${c.no} ${JSON.stringify(o)}`);
    }
  });

  it('fara fronturi, fara baloane, corp fara piese, corp necunoscut, nume cu semne', () => {
    const ids = (svg: string) => new Set(all(parseXml(svg), (n) => 'data-part' in n.attrs).map((n) => n.attrs['data-part']));
    const door = MODEL.parts.find((p) => p.cabinetNo === 'C11' && p.kind === 'DOOR') as ProductionPart;
    expect(ids(cabinetIsometricSvg(MODEL, 'C11')).has(door.id)).toBe(true);
    expect(ids(cabinetIsometricSvg(MODEL, 'C11', { hideFronts: true })).has(door.id)).toBe(false);
    expect(byTag(parseXml(cabinetIsometricSvg(MODEL, 'C11', { labels: false })), 'text')).toEqual([]);
    expect(() => cabinetIsometricSvg(MODEL, 'nu-exista')).toThrow(/nu exista/);
    const c = MODEL.cabinets[0], empty: ProductionModel = { ...MODEL, cabinets: [{ ...c, name: '<b>"&' }], parts: [] };
    for (const svg of [cabinetIsometricSvg(empty, c.id), cabinetFrontSvg(empty, c.id)]) expect(parseXml(svg).attrs['aria-label']).toContain('<b>"&');
    expect(cabinetIsometricSvg(MODEL, c.id, { explode: 0.5 })).toBe(cabinetIsometricSvg(clona(MODEL) as ProductionModel, c.no, { explode: 0.5 }));
  });
});

describe('productie — vederea din fata', () => {
  it('usile: varful triunghiului e la balamale, stanga in stanga; sageata la glisante; cotele corpului', () => {
    let doors = 0;
    for (const c of MODEL.cabinets) {
      const root = parseXml(cabinetFrontSvg(MODEL, c.id)), marks = all(root, (n) => 'data-door' in n.attrs), texts = byTag(root, 'text').map((t) => t.text);
      expect(marks.length, c.no).toBe(c.doors.length);
      expect(texts).toContain(String(c.W)); expect(texts).toContain(String(c.H));
      if (c.plinth) for (const t of [c.plinth, c.plinth + c.H]) expect(texts).toContain(String(t));
      marks.forEach((m, i) => {
        const d = c.doors[i], n = (m.attrs.d.match(/-?[\d.]+/g) as string[]).map(Number);
        expect(m.attrs['data-hinge']).toBe(d.hinge ?? 'SLIDING');
        if (d.hinge === 'LEFT') { expect(n[2]).toBeLessThan(n[0]); expect(n[0]).toBe(n[4]); }
        if (d.hinge === 'RIGHT') { expect(n[2]).toBeGreaterThan(n[0]); expect(n[0]).toBe(n[4]); }
        if (d.hinge === 'TOP') { expect(n[3]).toBeLessThan(n[1]); expect(n[1]).toBe(n[5]); }
        doors += 1;
      });
      /* usa a doua e la dreapta primei */
      if (marks.length > 1 && c.doors[0].x1 <= c.doors[1].x0) { const first = marks.map((m) => Math.min(...(m.attrs.d.match(/M(-?[\d.]+) /) as string[]).slice(1).map(Number))); expect(first[0]).toBeLessThan(first[1] + 1000); }
      const drawers = MODEL.parts.filter((p) => p.cabinetId === c.id && p.kind === 'DRAWER_FRONT').reduce((s, p) => s + p.frames.length, 0);
      expect(all(root, (n) => 'data-drawer' in n.attrs).length, c.no).toBe(drawers);
      noTextOverText(root, c.no);
      noTextOverText(parseXml(cabinetFrontSvg(MODEL, c.id, { theme: 'print', widthPx: 270, maxHeightPx: 300 })), `${c.no} tiparit`);
    }
    expect(doors).toBeGreaterThan(12);
  });
  it('fiecare front e la scara, la locul lui, iar cel din fata acopera carcasa', () => {
    const c = MODEL.cabinets.find((x) => x.no === 'C11') as ProductionModel['cabinets'][number], root = parseXml(cabinetFrontSvg(MODEL, c.id)), groups = all(root, (n) => 'data-part' in n.attrs);
    const solids = cabinetSolids(MODEL, c.id), rects = groups.map((g) => ({ id: g.attrs['data-part'], kind: g.attrs['data-kind'], x: num(g.kids[0], 'x'), y: num(g.kids[0], 'y'), w: num(g.kids[0], 'width'), h: num(g.kids[0], 'height') }));
    expect(rects.length).toBe(solids.length);
    const left = rects.find((r) => r.id === solids.find((s) => s.part.position === 'LEFT')?.part.id) as (typeof rects)[number], scale = left.h / c.H;
    for (const s of solids) {
      const [w, h, x] = [(s.box.max[0] - s.box.min[0]) * scale, (s.box.max[1] - s.box.min[1]) * scale, left.x + (s.box.min[0] + c.W / 2) * scale];
      expect(rects.some((r) => r.id === s.part.id && Math.abs(r.w - w) < 0.03 && Math.abs(r.h - h) < 0.03 && Math.abs(r.x - x) < 0.03), s.part.id).toBe(true);
    }
    expect(rects.slice(-2).map((r) => r.kind)).toEqual(['DOOR', 'DOOR']);
  });
});
