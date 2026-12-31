#!/usr/bin/env node
/* Redari: scena unei imagini, din motorul nostru, ca JSON pentru Blender (render-scene.py).
 *
 *   node tools/render/export-scene.mjs hero-kitchen <fisier.json>
 *
 * Placile, gaurile, feroneria si locul lor vin din productie (docs/23); locul corpurilor, blaturile si picioarele meselor din
 * scena ofertei; desfacerea si placa cu gauri din vizualizatorul interfetei. JSON-ul nu are preturi, coduri sau nume de materiale.
 * Unitati: metri, sistemul camerei (y in sus); trecerea in Blender (z in sus) se face doar acolo.
 * La sfarsit scriptul se verifica singur: numarul de placi, potrivirea cu scena din oferta si ciocnirile pieselor desfacute. */
import fs from 'node:fs';
import path from 'node:path';
import { P, solve } from './lib/engine.mjs';
import { loadViewer } from './lib/viewer.mjs';

const [name, outFile, ...flags] = process.argv.slice(2);
if (!name || !outFile) { console.error('folosire: export-scene.mjs <scena> <fisier.json>'); process.exit(2); }
const { default: scene } = await import(new URL(`./scenes/${name}.mjs`, import.meta.url).href);
const V = await loadViewer();
const { production, room } = solve(scene.draft, scene.rules ?? {});
const { model } = production;

const MM = 0.001, r6 = (x) => Math.round(x * 1e6) / 1e6 || 0;
const problems = [];

/* locul corpului in camera, ca matrice (aceeasi conventie ca toRoom din scene3d.ts) */
const placementOf = (id) => {
  const it = room.items.find((x) => x.cabinetId === id);
  if (!it) throw new Error(`corpul ${id} nu are loc in scena`);
  if (it.placement.mirror) throw new Error(`corpul ${id} e oglindit: neacceptat la redare`);
  if (it.approximate) problems.push(`corpul ${id} e asezat aproximativ in scena`);
  const { x, y, z, rot } = it.placement;
  return new V.Matrix4().makeRotationY((rot * Math.PI) / 180).setPosition(x * MM, y * MM, z * MM);
};
const rows = (m) => { const e = m.elements; return [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]].map(r6); };
const turn = (m, v) => { if (!Math.hypot(...v)) return [0, 0, 0]; const w = new V.Vector3(v[0], v[1], v[2]).transformDirection(m).multiplyScalar(Math.hypot(...v)); return [w.x, w.y, w.z]; };
const boxOf = (m, size) => {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const p = new V.Vector3(i & 1 ? size[0] : 0, i & 2 ? size[1] : 0, i & 4 ? size[2] : 0).applyMatrix4(m).toArray();
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
  }
  return { min, max };
};

/* ------------------------------ placile si feroneria ------------------------------ */
/* dulapul cu oglinda are fronturi de oglinda (asa spune tipul lui); la celelalte corpuri `sticla` e geam */
const mirrored = new Set(scene.draft.corpuri.filter((c) => c.tip === 'bai_oglinda').map((c) => c.id));
const looks = (part, cabinet) => (part.mat === 'pfl' ? 'hdf' : part.materialId === 'sticla' && mirrored.has(cabinet) ? 'oglinda' : part.materialId ?? 'stejar');
const whole = new Set(scene.explode ? scene.whole ?? [] : scene.draft.corpuri.map((c) => c.id)), kindScale = scene.explode?.kinds ?? {}, apartScale = scene.explode?.apart ?? {};
const shapes = {}, boards = [], hardware = [], hardwareShapes = {}, cabinets = [];
for (const cabinet of model.cabinets) {
  const view = V.buildViewerModel(model, cabinet.id), place = placementOf(cabinet.id);
  const spread = whole.has(cabinet.id) ? [0, 0, 0] : scene.explode?.cabinets?.[cabinet.id] ?? [0, 0, 0];
  const first = boards.length;
  /* explode.open = { 'corp/miscare': 0..1 }: un front se deschide pe pivotul si unghiul din vizualizator, inainte sa fie departat */
  const swingOf = (motion) => {
    const m = motion >= 0 ? view.motions[motion] : null, share = m && !whole.has(cabinet.id) ? scene.explode?.open?.[`${cabinet.id}/${m.key}`] ?? 0 : 0;
    if (!share || m.type === 'SLIDE') return {};
    const p = new V.Vector3(...m.pivot.map((x) => x * MM)).applyMatrix4(place);
    return { swing: { pivot: [p.x, p.y, p.z].map(r6), axis: turn(place, m.type === 'ROTATE_X' ? [1, 0, 0] : [0, 1, 0]).map(r6), angle: m.angle * share } };
  };
  for (const b of view.boards) {
    const { part } = b;
    if (!shapes[part.id]) {
      const g = V.createBoardGeometry({ ...part, materialKind: part.materialKind });
      const position = Array.from(g.geometry.getAttribute('position').array, r6), info = g.geometry.getAttribute('aInfo').array;
      const zones = []; for (let i = 0; i < position.length / 3; i += 3) zones.push(info[i * 4]);
      shapes[part.id] = { size: [part.length, part.width, part.thickness].map((x) => r6(x * MM)), position, zones };
    }
    const matrix = place.clone().multiply(V.frameMatrix(b.frame));
    /* scene.turned = placi intoarse cap la cap (acelasi loc, aceeasi cota, celalalt capat in fata); doar pentru placi fara gauri */
    if (scene.turned?.includes(`${cabinet.id}/${b.key}`)) matrix.multiply(new V.Matrix4().makeTranslation(part.length * MM, 0, part.thickness * MM)).multiply(new V.Matrix4().makeRotationY(Math.PI));
    const step = V.explodeStep(b, view), still = whole.has(cabinet.id);
    const k = still ? 0 : kindScale[part.kind] ?? 0.4, a = still ? 0 : apartScale[part.kind] ?? 0;
    /* partea usii intr-o pereche si etajul sertarului, pentru ritmul ales de scena */
    const pair = view.boards.filter((x) => x.part.kind === part.kind && Math.abs(x.box.min[1] - b.box.min[1]) < 5).sort((p, q) => p.box.min[0] - q.box.min[0]);
    const levels = [...new Set(view.boards.filter((x) => x.drawer !== null).map((x) => x.drawer))].sort((p, q) => p - q);
    const tuned = still ? [0, 0, 0] : scene.explode?.tune?.({ kind: part.kind, cabinet: cabinet.id, position: pair.length < 2 ? 'ONLY' : pair[0] === b ? 'LEFT' : 'RIGHT', level: b.drawer === null ? 0 : levels.indexOf(b.drawer), box: b.box }) ?? [0, 0, 0];
    const move = turn(place, step.move.map((x, i) => (x * k + tuned[i]) * MM)), apart = turn(place, (step.apart ?? [0, 0, 0]).map((x) => x * a * MM));
    boards.push({
      key: `${cabinet.id}/${b.key}`, cabinet: cabinet.id, part: part.id, kind: part.kind, look: looks(part, cabinet.id), edges: part.edges, grain: part.grain,
      ...(b.motion >= 0 ? { motion: view.motions[b.motion].key } : {}), matrix: rows(matrix),
      offset: [0, 1, 2].map((i) => r6(spread[i] * MM + move[i] + apart[i])), ...swingOf(b.motion),
    });
  }
  for (const h of view.hardware) {
    const shapesFor = V.shapesOf(h.item.kind), basis = place.clone().multiply(V.hardwareBasis(h, h.board >= 0 ? view.boards[h.board] : null));
    for (const shape of shapesFor) {
      const id = [shape, h.item.size ?? '', h.item.variant ?? ''].join('|');
      if (!hardwareShapes[id] && shape !== 'HANDLE') {
        const g = V.hardwareGeometry(shape, h.item.size, h.item.variant);
        hardwareShapes[id] = { position: Array.from(g.getAttribute('position').array, r6), normal: Array.from(g.getAttribute('normal').array, (x) => Math.round(x * 1e4) / 1e4), color: Array.from(g.getAttribute('color').array, (x) => Math.round(x * 1e3) / 1e3), metal: Array.from(g.getAttribute('aMetal').array) };
      }
      /* sina interioara a glisierei pleaca odata cu cutia sertarului, ca in vizualizator */
      let on = h.board;
      if (shape === 'RUNNER_IN') {
        const side = view.boards.map((b, i) => [b, i]).filter(([b]) => b.part.kind === 'BOX_SIDE' && b.drawer === (h.item.drawer ?? null)).sort(([p], [q]) => Math.abs(p.box.min[0] - h.item.position[0]) - Math.abs(q.box.min[0] - h.item.position[0]))[0];
        if (side) on = side[1];
      }
      /* desfacut, conectorii plutesc in fata gaurii lor: pleaca invers fata de directia montajului (mm) */
      const away = whole.has(cabinet.id) ? 0 : scene.explode?.float?.[h.item.kind] ?? 0, e = basis.elements;
      const float = !away ? null : h.item.kind === 'LEG' ? [0, -away * MM, 0] : [e[8], e[9], e[10]].map((x) => r6((-x * away * MM) / Math.hypot(e[8], e[9], e[10])));
      hardware.push({ kind: h.item.kind, shape: id, size: h.item.size ?? 0, variant: h.item.variant ?? '', cabinet: cabinet.id, board: on >= 0 ? first + on : -1, matrix: rows(basis), ...(float ? { float } : {}), ...(on >= 0 ? swingOf(view.boards[on].motion) : {}) });
    }
  }
  const own = boards.slice(first), at = own.map((b) => boxOf(new V.Matrix4().set(...b.matrix, 0, 0, 0, 1), shapes[b.part].size));
  const min = [0, 1, 2].map((i) => Math.min(...at.map((x) => x.min[i]))), max = [0, 1, 2].map((i) => Math.max(...at.map((x) => x.max[i])));
  const fixed = own.map((b, i) => [b, at[i]]).filter(([b]) => b.kind === 'FIXED_SHELF').map(([, x]) => x).sort((p, q) => p.min[1] - q.min[1]);
  cabinets.push({
    id: cabinet.id, type: cabinet.type, support: cabinet.support, size: [cabinet.W, cabinet.H, cabinet.D].map((x) => x * MM), plinth: cabinet.plinth * MM, spread: spread.map((x) => x * MM),
    box: { min: min.map(r6), max: max.map(r6) }, place: rows(place),
    ...(fixed.length === 2 ? { niche: { y0: r6(fixed[0].max[1]), y1: r6(fixed[1].min[1]) } } : cabinet.type === 'buc_corp_cuptor' && fixed.length === 1 ? { niche: { y0: r6(fixed[0].max[1]), y1: r6(max[1]) } } : {}),
  });
}

/* ------------------------------ blaturile si picioarele de catalog (nu sunt placi din lista de taiere) ------------------------------ */
const panelBox = (p) => ({ min: [p.x - p.w / 2, p.y - p.h / 2, p.z - p.d / 2], max: [p.x + p.w / 2, p.y + p.h / 2, p.z + p.d / 2] });
/* un sir rotit (bucatarie in L) se scrie ca si cum n-ar fi rotit: cutia lui, intoarsa inapoi in jurul coltului camerei, plus `yaw` (gradele cu care Blender o pune la loc) */
const yawOf = (id) => { const { place } = cabinets.find((c) => c.id === id); return Math.round((Math.atan2(place[2], place[0]) * 180) / Math.PI); };
const turned = ({ min, max, ...rest }, yaw) => {
  if (!yaw) return { ...rest, min: [...min], max: [...max] };
  const a = (yaw * Math.PI) / 180, c = Math.round(Math.cos(a) * 1e9) / 1e9, s = Math.round(Math.sin(a) * 1e9) / 1e9;
  const at = [[min, min], [max, min], [min, max], [max, max]].map(([p, q]) => [c * p[0] + s * q[2], -s * p[0] + c * q[2]]);
  return { ...rest, min: [Math.min(...at.map((p) => p[0])), min[1], Math.min(...at.map((p) => p[1]))], max: [Math.max(...at.map((p) => p[0])), max[1], Math.max(...at.map((p) => p[1]))] };
};
/* la coltul unui L, blatul si plinta unui brat merg pana la fata celuilalt: intre ele sta masca de colt */
const meet = (runs, limit) => {
  for (const a of runs) for (const b of runs) {
    if ((a.yaw ?? 0) === (b.yaw ?? 0)) continue;
    const q = turned(b, (b.yaw ?? 0) - (a.yaw ?? 0));
    if (q.min[2] > a.max[2] - 0.001 || q.max[2] < a.min[2] + 0.001) continue;
    const after = q.min[0] - a.max[0], before = a.min[0] - q.max[0];
    if (after > 0 && after < limit) a.max[0] = q.min[0]; else if (before > 0 && before < limit) a.min[0] = q.max[0];
  }
};
const worktops = [];
for (const p of room.panels.filter((x) => x.role === 'WORKTOP').map((x) => { const cabinet = room.items[x.item].cabinetId, yaw = yawOf(cabinet); return { ...turned(panelBox(x), -yaw), look: x.materialId, cabinet, yaw }; }).sort((a, b) => a.yaw - b.yaw || a.min[0] - b.min[0])) {
  const last = worktops.at(-1), same = (i) => Math.abs(last.min[i] - p.min[i]) < 0.6 && Math.abs(last.max[i] - p.max[i]) < 0.6;
  /* motorul da cate o bucata pe corp; pe un sir drept e o singura placa de blat */
  if (last && (last.yaw ?? 0) === p.yaw && last.look === p.look && same(1) && same(2) && Math.abs(last.max[0] - p.min[0]) < 0.6) { last.max[0] = p.max[0]; last.cabinets.push(p.cabinet); } else worktops.push({ min: p.min, max: p.max, look: p.look, cabinets: [p.cabinet], ...(p.yaw ? { yaw: p.yaw } : {}) });
}
/* la capat, blatul acopera si laterala vazuta a corpului de sub el */
for (const w of worktops) for (const b of boards.filter((q) => q.kind === 'END_PANEL' && w.cabinets.includes(q.cabinet))) {
  const { min, max } = turned(boxOf(new V.Matrix4().set(...b.matrix, 0, 0, 0, 1), shapes[b.part].size), -(w.yaw ?? 0)), p = [min[0] / MM, max[0] / MM];
  if (max[1] / MM > w.min[1] + 1) continue;
  if (Math.abs(p[0] - w.max[0]) < 1) w.max[0] = p[1]; else if (Math.abs(p[1] - w.min[0]) < 1) w.min[0] = p[0];
}
meet(worktops, 100);
const mirrors = room.panels.filter((x) => x.role === 'MIRROR').map((x) => ({ ...panelBox(x), cabinet: room.items[x.item].cabinetId }));
const legs = room.panels.filter((x) => x.role === 'LEG').map((x) => ({ ...panelBox(x), look: x.materialId, cabinet: room.items[x.item].cabinetId }));
/* plinta de bucatarie e profil la metru (nu are placa in lista de taiere): intre picioare si front, retrasa cu 50 mm ca in productie */
const plinths = [], kitchen = scene.draft.camere[0].tip === 'bucatarie';
const standing = cabinets.filter((x) => kitchen && x.plinth > 0.02 && x.box.min[1] < 0.2 && !boards.some((b) => b.cabinet === x.id && b.kind === 'PLINTH'))
  .map((c) => { const yaw = yawOf(c.id), p = [c.place[3], 0, c.place[11]]; return { c, yaw, at: turned({ min: p, max: p }, -yaw).min }; });
for (const { c, yaw, at } of standing.sort((p, q) => p.yaw - q.yaw || p.at[0] - q.at[0])) {
  const [W, , D] = c.size, x0 = r6(at[0] - W / 2), x1 = r6(at[0] + W / 2), z1 = r6(at[2] + D / 2 - 0.05), last = plinths.at(-1);
  if (last && (last.yaw ?? 0) === yaw && Math.abs(last.max[0] - x0) < 0.02 && Math.abs(last.max[2] - z1) < 0.001) last.max[0] = x1; else plinths.push({ min: [x0, 0.003, r6(z1 - 0.016)], max: [x1, r6(c.plinth - 0.001), z1], ...(yaw ? { yaw } : {}) });
}
meet(plinths, 0.15);
for (const p of plinths) { p.min = p.min.map(r6); p.max = p.max.map(r6); }
/* cotele schitei: { axis, of: [primul corp, ultimul corp], ... } devine linia dintre marginile corpurilor, deci numarul e al motorului */
const measured = (scene.set?.sketch?.dims ?? []).map(({ axis, of, ...rest }) => {
  const k = 'xyz'.indexOf(axis), [first, last] = of.map((id) => cabinets.find((c) => c.id === id)), at = [rest.x ?? 0, rest.y ?? 0, rest.z ?? 0];
  if (!first || !last) throw new Error(`cota schitei cere un corp care nu exista: ${of}`);
  const from = [...at], to = [...at];
  from[k] = axis === 'y' ? 0 : r6(first.box.min[k]);
  to[k] = r6(last.box.max[k]);
  return { ...rest, from, to };
});
const inMetres = (b) => ({ ...b, min: b.min.map((x) => r6(x * MM)), max: b.max.map((x) => r6(x * MM)) });

/* ------------------------------ verificarile ------------------------------ */
const wanted = model.parts.reduce((s, p) => s + p.perCabinet, 0);
if (boards.length !== wanted) problems.push(`placi exportate ${boards.length}, in productie ${wanted}`);
for (const i of model.issues) if (i.severity !== 'INFO') problems.push(`${i.severity} ${i.cabinetId}: ${i.message}`);
for (const c of model.cabinets) if (c.support !== 'FULL' && !whole.has(c.id)) problems.push(`corpul ${c.id}: suport ${c.support}`);

/* aceeasi mobila in scena ofertei (cea pe care o vede clientul) si in productie */
const ROLE = { SIDE: ['SIDE', 'FURNITURE', 'TABLE_LEG'], TOP: ['TOP', 'RAIL', 'FURNITURE', 'TABLE_TOP'], BOTTOM: ['BOTTOM'], DOOR: ['DOOR', 'FLAP', 'SLIDING_DOOR'], DRAWER_FRONT: ['DRAWER_FRONT'], END_PANEL: ['END_PANEL'], SHELF: ['SHELF', 'FIXED_SHELF', 'FURNITURE'], DIVIDER: ['DIVIDER', 'FURNITURE'], PLINTH: ['PLINTH'] };
const restBoxes = boards.map((b) => boxOf(new V.Matrix4().set(...b.matrix, 0, 0, 0, 1), shapes[b.part].size));
let matched = 0, worst = 0; const loose = [];
for (const p of room.panels) {
  const kinds = ROLE[p.role]; if (!kinds) continue;
  const id = room.items[p.item].cabinetId, a = panelBox(p); let best = Infinity;
  boards.forEach((b, i) => { if (b.cabinet !== id || !kinds.includes(b.kind)) return; const q = restBoxes[i]; best = Math.min(best, Math.max(...[0, 1, 2].flatMap((k) => [Math.abs(q.min[k] / MM - a.min[k]), Math.abs(q.max[k] / MM - a.max[k])]))); });
  if (best <= 2.6) { matched++; worst = Math.max(worst, best); } else loose.push(`${id} ${p.role} (${best.toFixed(1)} mm)`);
}

/* asa cum se vede in imagine (asezata sau desfacuta): nicio piesa in alta, in perete sau in podea */
/* un front deschis ocupa cutia lui rotita */
const opened = (b, i) => {
  if (!b.swing) return restBoxes[i];
  const p = new V.Vector3(...b.swing.pivot), m = new V.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new V.Matrix4().makeRotationAxis(new V.Vector3(...b.swing.axis), (b.swing.angle * Math.PI) / 180)).multiply(new V.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  return boxOf(m.multiply(new V.Matrix4().set(...b.matrix, 0, 0, 0, 1)), shapes[b.part].size);
};
const shifted = boards.map((b, i) => { const box = opened(b, i); return { id: b.key, kind: b.kind, min: box.min.map((x, k) => x + b.offset[k]), max: box.max.map((x, k) => x + b.offset[k]) }; });
const top = (scene.explode?.worktop ?? [0, 0, 0]).map((x) => x * MM);
worktops.map((w) => turned(inMetres(w), w.yaw ?? 0)).forEach((w, i) => shifted.push({ id: `blat-${i}`, kind: 'WORKTOP', min: w.min.map((x, k) => x + top[k]), max: w.max.map((x, k) => x + top[k]) }));
const hits = [];
for (let i = 0; i < shifted.length; i++) {
  const a = shifted[i];
  if (a.min[1] < -0.001) hits.push(`${a.id} sub podea ${(a.min[1] / MM).toFixed(0)}`);
  if (!scene.set.studio && a.min[2] < -0.004) hits.push(`${a.id} in peretele din spate ${(a.min[2] / MM).toFixed(0)}`);
  if (!scene.set.studio && a.min[0] < -0.001) hits.push(`${a.id} in peretele din stanga ${(a.min[0] / MM).toFixed(0)}`);
  for (let j = 0; j < i; j++) { const b = shifted[j]; const deep = Math.min(...[0, 1, 2].map((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]))); if (deep > 0.0006) hits.push(`${a.id} (${a.kind}) x ${b.id} (${b.kind}) ${(deep / MM).toFixed(1)}`); }
}

/* scene.lay = placile unui corp intinse pe un banc: { board, at: [x, z] (mijlocul placii, m), yaw, up: 1 | -1 (care fata sta in sus), pile, base }.
   Cota, gaurile si cantul raman cele din productie; doar locul e altul. In aceeasi gramada, fiecare placa sta pe cea dinainte. */
const laid = [], piles = {};
for (const { board: key, at: [x, z], yaw = 0, up = 1, pile = 'a', base = 0 } of scene.lay ?? []) {
  const b = boards.find((q) => q.key === key); if (!b) throw new Error(`placa ${key} nu exista`);
  const [L, W, T] = shapes[b.part].size, a = (yaw * Math.PI) / 180, y = piles[pile] ?? base;
  const ex = new V.Vector3(Math.cos(a), 0, -Math.sin(a)), ez = new V.Vector3(0, up, 0), ey = ez.clone().cross(ex);
  const o = new V.Vector3(x, y + T / 2, z).addScaledVector(ex, -L / 2).addScaledVector(ey, -W / 2).addScaledVector(ez, -T / 2);
  piles[pile] = y + T;
  laid.push({ ...b, matrix: rows(new V.Matrix4().makeBasis(ex, ey, ez).setPosition(o.x, o.y, o.z)), offset: [0, 0, 0], swing: undefined });
}
if (scene.lay) { boards.splice(0, Infinity, ...laid); hardware.length = 0; legs.length = 0; worktops.length = 0; plinths.length = 0; mirrors.length = 0; }

const { draft, rules, explode, lay, default: _d, ...rest } = scene;
const all = shifted.reduce((m, s) => ({ min: m.min.map((x, k) => Math.min(x, s.min[k])), max: m.max.map((x, k) => Math.max(x, s.max[k])) }), { min: [9, 9, 9], max: [-9, -9, -9] });
const json = {
  version: 1, ...rest, ...(rest.set ? { set: { ...rest.set, sketch: { ...rest.set.sketch, dims: measured } } } : {}), name, fingerprint: production.fingerprint,
  counts: { boards: boards.length, shapes: Object.keys(shapes).length, hardware: hardware.length, cabinets: cabinets.length },
  room: { walls: room.walls.map((w) => ({ id: w.id, x0: w.x0 * MM, z0: w.z0 * MM, x1: w.x1 * MM, z1: w.z1 * MM, height: w.height * MM })), openings: (room.openings ?? []).map((o) => ({ wall: o.wall, kind: o.kind, offset: o.offset * MM, width: o.width * MM, height: o.height * MM, sill: o.sill * MM })) },
  cabinets, shapes, boards, hardware, hardwareShapes, worktops: worktops.map((w) => ({ ...inMetres(w), offset: top })), legs: legs.map(inMetres), mirrors: mirrors.map(inMetres), plinths, extraOffsets: Object.fromEntries(Object.entries(scene.explode?.appliances ?? {}).map(([k, v]) => [k, v.map((x) => x * MM)])), exploded: { min: all.min.map(r6), max: all.max.map(r6) },
};
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(json));
console.log(`${name}: ${boards.length} placi${lay ? ' intinse pe banc' : ''} (${wanted} in productie), ${json.counts.shapes} forme, ${hardware.length} piese de feronerie, amprenta ${production.fingerprint}`);
console.log(`scena ofertei = productie: ${matched} piese potrivite, abatere maxima ${worst.toFixed(2)} mm${loose.length ? `; fara pereche: ${loose.join(', ')}` : ''}`);
console.log(`${scene.explode ? 'desfacut' : 'asezat'}: x ${all.min[0].toFixed(2)}…${all.max[0].toFixed(2)}, y ${all.min[1].toFixed(2)}…${all.max[1].toFixed(2)}, z ${all.min[2].toFixed(2)}…${all.max[2].toFixed(2)} m; ${hits.length} ciocniri`);
if (hits.length) console.log(hits.slice(0, flags.includes('--all') ? 400 : 24).map((x) => `  ${x}`).join('\n'));
for (const p of problems) console.log(`! ${p}`);
if (flags.includes('--quiet')) process.exit(0);
for (const c of cabinets) console.log(`  ${c.id.padEnd(12)} ${c.type.padEnd(18)} ${c.support} x ${c.box.min[0].toFixed(3)}…${c.box.max[0].toFixed(3)} y ${c.box.min[1].toFixed(3)}…${c.box.max[1].toFixed(3)} z ${c.box.min[2].toFixed(3)}…${c.box.max[2].toFixed(3)}${c.niche ? ` nisa ${c.niche.y0}…${c.niche.y1}` : ''}`);
