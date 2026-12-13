import {
  MAX_ZONE_CELLS,
  MAX_ZONE_COLUMNS,
  MAX_ZONE_TOTAL,
  checkZoneLimits,
  ZONE_CELL_MIN_MM,
  ZONE_COLUMN_MIN_MM,
  readZones,
  resolveCabinetZones,
  zoneCount,
  zoneCountMax,
  zoneCountMin,
  zonesTotal,
  type CabinetZones,
  type ResolvedZones,
  type ZoneCell,
  type ZoneFill,
  type ZoneType,
} from '@marketplace/pricing';
import { newCabinet, typeDef, type CabinetPatch, type DraftCabinet } from './workspace-model';

// OR-Z (D-OR-31) — editarile zonelor unui corp, functii pure (editorul din panou le foloseste, testele le verifica).
// Geometria vine din aceeasi functie ca in motor (resolveCabinetZones), deci desenul editorului = pretul.

export type { CabinetZones, ZoneCell, ZoneFill, ZoneType };
export interface ZoneSel {
  col: number;
  cell: number;
}

const DEFAULT_G = 18;
// pasul sagetilor pe separatoare (Shift = pas mare)
export const ZONE_STEP_MM = 10;
export const ZONE_STEP_BIG_MM = 50;

// zonele se aplica doar formei standard a motorului (ca in engine.js)
export function zonesAllowed(tip: string): boolean {
  return (typeDef(tip).forma || 'standard') === 'standard';
}

// fetele pe care deschiderea corpului le permite (ca in motor): fara fronturi → doar deschis / sertare; glisante → fara
// clapeta (usile compartimentelor devin usile glisante)
export function zoneFrontTypes(c: Pick<DraftCabinet, 'tip' | 'optiuni'>): ZoneType[] {
  const def = typeDef(c.tip) as { deschidereFixa?: string };
  const deschidere = def.deschidereFixa || String(c.optiuni?.deschidere ?? '');
  if (deschidere === 'fara') return ['OPEN', 'DRAWERS'];
  if (deschidere === 'glisante') return ['OPEN', 'DOOR', 'DRAWERS'];
  return ['OPEN', 'DOOR', 'DRAWERS', 'FLAP'];
}

// limita de 50 de usi / sertare / polite pe corp (ca schema de salvare si motorul)
export function zonesWithinLimits(z: CabinetZones): boolean {
  return checkZoneLimits(z) === null;
}
export { MAX_ZONE_TOTAL, zonesTotal };

export function zonesOf(c: Pick<DraftCabinet, 'zones'>): CabinetZones | null {
  return readZones(c.zones);
}

export function resolveDraftZones(c: Pick<DraftCabinet, 'zones' | 'latime' | 'inaltime'>, thicknessMm?: number | null): ResolvedZones | null {
  const z = zonesOf(c);
  if (!z) return null;
  const G = thicknessMm && thicknessMm > 0 ? thicknessMm : DEFAULT_G;
  return resolveCabinetZones(z, { W: c.latime, H: c.inaltime, G });
}

const clone = (z: CabinetZones): CabinetZones => JSON.parse(JSON.stringify(z)) as CabinetZones;

/* ------------------------------ presetarile ------------------------------ */
export const ZONE_PRESETS: { key: string; zones: CabinetZones }[] = [
  { key: 'wardrobe2', zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'HANGING' }] }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] }] } },
  {
    key: 'wardrobe3',
    zones: {
      columns: [
        { cells: [{ type: 'DOOR', fill: 'HANGING' }] },
        { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] },
        { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 4, heightMm: 720 }] },
      ],
    },
  },
  { key: 'dresser4', zones: { columns: [{ cells: [{ type: 'DRAWERS', count: 4 }] }] } },
  { key: 'dresser2x3', zones: { columns: [{ cells: [{ type: 'DRAWERS', count: 3 }] }, { cells: [{ type: 'DRAWERS', count: 3 }] }] } },
  { key: 'baseDrawerDoors', zones: { columns: [{ cells: [{ type: 'DRAWERS', count: 1, heightMm: 160 }, { type: 'DOOR', fill: 'SHELVES', count: 1, doorLeaves: 2 }] }] } },
  { key: 'bookcase', zones: { columns: [{ cells: [{ type: 'OPEN', fill: 'SHELVES', count: 4 }, { type: 'DOOR', fill: 'SHELVES', count: 1, heightMm: 700 }] }] } },
  { key: 'shoeCabinet', zones: { columns: [{ cells: [{ type: 'FLAP', heightMm: 300 }, { type: 'DOOR', fill: 'SHOE_RACK', count: 3 }] }] } },
];

/* ------------------------------ pornirea / oprirea zonelor ------------------------------ */
// campurile vechi pe care motorul nu le mai citeste la un corp cu zone: se golesc (pretul vine doar din zone)
export const LEGACY_FIELDS_CLEARED: CabinetPatch = { usi: 0, sertare: 0, polite: 0, bara: false, inaltimeUsi: 0 };

// zonele de pornire, din ce are corpul azi (un punct de plecare; pretul vine apoi doar din zone). Ca motorul de azi:
// compartimente egale peste 900 mm (nu cand corpul are nisa sau decupaje), cu politele si bara pe fiecare compartiment
// (P × compartimente, o bara pe compartiment). Usile se impart pe coloane cu 1 sau 2 foi fiecare (numarul de azi); daca
// nu incap asa, se schimba numarul de coloane, dar totalul de polite si bare ramane. Bara cu polite → politele sus, bara
// dedesubt (aceeasi usa); usile doar jos (inaltimeUsi) → usa jos, politele deasupra in deschis; sertarele sub usi sau sub
// polite → 200 mm pe sertar, impartite pe coloane. Totalul ramane in limita de 50.
export function zonesFromCabinet(c: DraftCabinet, thicknessMm?: number | null): CabinetZones {
  const G = thicknessMm && thicknessMm > 0 ? thicknessMm : DEFAULT_G;
  const W = c.latime;
  const H = c.inaltime;
  const opt = c.optiuni ?? {};
  const deschidere = (typeDef(c.tip) as { deschidereFixa?: string }).deschidereFixa || String(opt.deschidere ?? '');
  // fara fronturi: nicio usa (motorul de azi nu le pune); glisante: o coloana pe usa glisanta (motorul pune max(2, coloane))
  const U = deschidere === 'fara' ? 0 : Math.max(0, Number(c.usi ?? 0));
  const S = Math.max(0, Number(c.sertare ?? 0));
  const P = Math.max(0, Number(c.polite ?? 0));
  const glis = deschidere === 'glisante';
  const blocked = Number(opt.nisa ?? 0) > 0 || Number(opt.decupaje ?? 0) > 0;
  const legacy = W - 2 * G > 900 && !blocked ? Math.min(MAX_ZONE_COLUMNS, Math.ceil((W - G) / (900 + G))) : 1;
  let nc = legacy;
  // comoda (doar sertare): un rand de sertare pe toata latimea cand nu se impart egal
  if (S > 0 && U === 0 && P === 0 && !c.bara && S % nc !== 0) nc = 1;
  if (U > 0 && (glis ? Math.max(2, U) !== Math.max(2, nc) : U < nc || U > 2 * nc)) {
    const fits = (n: number) => n >= 1 && n <= MAX_ZONE_COLUMNS && (glis ? Math.max(2, n) === Math.max(2, U) : U >= n && U <= 2 * n) && (W - 2 * G - (n - 1) * G) / n >= ZONE_COLUMN_MIN_MM;
    const options = Array.from({ length: MAX_ZONE_COLUMNS }, (_, i) => i + 1).filter(fits).sort((x, y) => Math.abs(x - nc) - Math.abs(y - nc) || x - y);
    if (options.length) nc = options[0];
  }
  const doorH = Number(c.inaltimeUsi ?? 0) > 0 && Number(c.inaltimeUsi) < H - 2 * G - ZONE_CELL_MIN_MM ? Number(c.inaltimeUsi) : 0;
  // totalurile de azi impartite pe coloane (restul in primele)
  const spread = (total: number, i: number) => Math.floor(total / nc) + (i < total % nc ? 1 : 0);
  const shelvesTotal = P * legacy;
  const railsTotal = c.bara ? legacy : 0;
  const leavesOf = (i: number): Pick<ZoneCell, 'doorLeaves'> => {
    const n = spread(U, i);
    return n === 1 || n === 2 ? { doorLeaves: n } : {};
  };
  // continutul unei coloane: type = OPEN sau DOOR
  const body = (type: 'OPEN' | 'DOOR', i: number): ZoneCell[] => {
    const door = type === 'DOOR' ? leavesOf(i) : {};
    const sh = Math.min(spread(shelvesTotal, i), 20);
    const rails = Math.min(spread(railsTotal, i), 3);
    if (rails > 0 && sh > 0) {
      const top = Math.max(ZONE_CELL_MIN_MM, Math.min(Math.round(H / 4), sh * 300));
      return [{ type, fill: 'SHELVES', count: sh, heightMm: top, ...door }, { type, fill: 'HANGING', count: rails, ...(type === 'DOOR' ? { joinAbove: true } : {}) }];
    }
    const inside: Pick<ZoneCell, 'fill' | 'count'> = rails > 0 ? { fill: 'HANGING', count: rails } : sh > 0 ? { fill: 'SHELVES', count: sh } : {};
    return [{ type, ...inside, ...door }];
  };
  const drawers = (n: number, heightMm?: number): ZoneCell => ({ type: 'DRAWERS', count: Math.max(1, Math.min(10, n)), ...(heightMm ? { heightMm } : {}) });
  const columns = Array.from({ length: nc }, (_, i) => {
    const perS = spread(S, i);
    const drawersH = Math.round(perS * 200 - G);
    const under = perS > 0 ? [drawers(perS, drawersH)] : [];
    // usile doar jos (inaltimeUsi, sertarele inclusiv): deasupra deschis cu politele / bara, usa, sertarele. Nu la
    // glisante: usile glisante acopera toata inaltimea in motor
    if (U > 0 && doorH && !glis) {
      const doorCell = Math.round(doorH - G - (perS > 0 ? drawersH + G : 0));
      if (doorCell >= ZONE_CELL_MIN_MM) return { cells: [...body('OPEN', i), { type: 'DOOR' as const, heightMm: doorCell, ...leavesOf(i) }, ...under] };
    }
    if (U > 0) return { cells: [...body('DOOR', i), ...under] };
    if (shelvesTotal > 0 || railsTotal > 0) return { cells: [...body('OPEN', i), ...under] };
    if (perS > 0) return { cells: [drawers(perS)] };
    return { cells: body('OPEN', i) };
  });
  // cotele blocate trebuie sa incapa in inaltimea coloanei (altfel zonele nu se rezolva si nimic din interior nu intra in
  // pret): se micsoreaza intai compartimentele deschise de sus, apoi sertarele, apoi usa (inaltimea usilor e a omului);
  // daca tot nu incap, se deblocheaza
  for (const col of columns) {
    const cells: ZoneCell[] = col.cells;
    const avail = H - 2 * G - (cells.length - 1) * G;
    const free = cells.filter((x) => x.heightMm === undefined).length;
    const room = avail - free * ZONE_CELL_MIN_MM;
    let excess = cells.reduce((n, x) => n + (x.heightMm ?? 0), 0) - room;
    for (const type of ['OPEN', 'DRAWERS', 'DOOR'] as const) {
      for (const x of cells) {
        if (excess <= 0 || x.type !== type || x.heightMm === undefined) continue;
        const cut = Math.min(excess, x.heightMm - ZONE_CELL_MIN_MM);
        x.heightMm -= cut;
        excess -= cut;
      }
    }
    if (excess > 0) for (const x of cells) delete x.heightMm;
  }
  const out: CabinetZones = { columns };
  // peste limita (corp lat cu multe polite): politele se reduc pana incape
  while (!zonesWithinLimits(out)) {
    const cell = out.columns.flatMap((col) => col.cells).filter((x) => x.fill === 'SHELVES' && (x.count ?? 0) > 0).sort((x, y) => (y.count ?? 0) - (x.count ?? 0))[0];
    if (!cell) break;
    cell.count = (cell.count ?? 0) - 1;
  }
  return out;
}

export function enableZonesPatch(c: DraftCabinet, zones: CabinetZones): CabinetPatch {
  const cleared: CabinetPatch = { ...LEGACY_FIELDS_CLEARED, zones };
  // fronturile pe bucati nu se citesc la un corp cu zone (din panou nu se pot sterge): pleaca odata cu pornirea
  if (Array.isArray(c.fronts) && c.fronts.length) cleared.fronts = undefined;
  // usile suprapuse si nisa nu se citesc la un corp cu zone
  const opt = c.optiuni ?? {};
  if (opt.usiStivuite || Number(opt.nisa ?? 0) > 0) cleared.optiuni = { usiStivuite: false, nisa: 0 };
  return cleared;
}

// „Fără zone”: corpul revine la bucatile implicite ale tipului (ca un corp nou), nu la o carcasa goala
export function disableZonesPatch(c: DraftCabinet): CabinetPatch {
  const d = newCabinet(c.tip);
  // nisa si usile suprapuse (golite la pornire) revin si ele la ale tipului
  return { zones: undefined, usi: d.usi, sertare: d.sertare, polite: d.polite, bara: Boolean(d.bara), inaltimeUsi: d.inaltimeUsi ?? 0, optiuni: { usiStivuite: d.optiuni?.usiStivuite ?? false, nisa: d.optiuni?.nisa ?? 0 } };
}

/* ------------------------------ editarile ------------------------------ */
export function splitColumn(z: CabinetZones, col: number): CabinetZones {
  if (z.columns.length >= MAX_ZONE_COLUMNS) return z;
  const out = clone(z);
  const src = out.columns[col];
  // coloana noua: acelasi continut, fara cote blocate (imparte spatiul cu restul)
  const copy = { cells: src.cells.map((cell) => ({ ...cell })) };
  delete src.widthMm;
  out.columns.splice(col + 1, 0, JSON.parse(JSON.stringify(copy)));
  return out;
}

export function splitCell(z: CabinetZones, col: number, cell: number): CabinetZones {
  const c = z.columns[col];
  if (!c || c.cells.length >= MAX_ZONE_CELLS) return z;
  const out = clone(z);
  const cells = out.columns[col].cells;
  delete cells[cell].heightMm;
  cells.splice(cell + 1, 0, { type: 'OPEN' });
  return out;
}

export function removeCell(z: CabinetZones, col: number, cell: number): CabinetZones | null {
  const out = clone(z);
  const c = out.columns[col];
  if (!c) return z;
  if (c.cells.length > 1) {
    c.cells.splice(cell, 1);
    // daca toate raman cu cota, ultimul ia restul (rezolvarea l-ar ignora oricum)
    if (c.cells.every((x) => x.heightMm !== undefined)) delete c.cells[c.cells.length - 1].heightMm;
    if (c.cells[0]?.joinAbove) delete c.cells[0].joinAbove;
    return out;
  }
  if (out.columns.length === 1) return null;
  out.columns.splice(col, 1);
  if (out.columns.every((x) => x.widthMm !== undefined)) delete out.columns[out.columns.length - 1].widthMm;
  return out;
}

// continutul ales (fata + interior); count adus in plafonul noului continut, campurile fara sens se sterg
export function setCellContent(z: CabinetZones, col: number, cell: number, patch: Partial<ZoneCell>): CabinetZones {
  const out = clone(z);
  const cur = out.columns[col]?.cells[cell];
  if (!cur) return z;
  const next: ZoneCell = { ...cur, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (next as unknown as Record<string, unknown>)[k];
  if (next.type === 'DRAWERS') delete next.fill;
  if (next.type !== 'DOOR') {
    delete next.doorLeaves;
    delete next.joinAbove;
  }
  if (next.type === 'OPEN') delete next.frontMaterialId;
  if (cell === 0) delete next.joinAbove;
  const max = zoneCountMax(next);
  if (max === undefined) delete next.count;
  else if (next.count !== undefined) next.count = Math.max(zoneCountMin(next), Math.min(max, Math.round(next.count)));
  else if (next.fill === 'SHELVES') next.count = 3;
  else if (next.type === 'DRAWERS') next.count = 3;
  out.columns[col].cells[cell] = next;
  // limita pe corp: numarul compartimentului scade cat sa incapa; daca tot nu incape, editarea nu se face
  if (!zonesWithinLimits(out)) {
    if (next.count !== undefined) next.count = Math.max(zoneCountMin(next), next.count - (zonesTotal(out) - MAX_ZONE_TOTAL));
    if (!zonesWithinLimits(out)) return z;
  }
  return out;
}

// toate celelalte au cota: inca una blocata ar bloca tot (rezolvarea o ignora pe ultima), deci nu se blocheaza
export function allOthersLocked<T extends { widthMm?: number; heightMm?: number }>(arr: T[], i: number, key: 'widthMm' | 'heightMm'): boolean {
  return arr.every((x, j) => j === i || x[key] !== undefined);
}

/* cota blocata a unei coloane / unui compartiment (null = libera); ultima nu se blocheaza (ia restul) */
export function setColumnWidth(z: CabinetZones, col: number, widthMm: number | null): CabinetZones {
  const out = clone(z);
  const c = out.columns[col];
  if (!c || (widthMm !== null && allOthersLocked(out.columns, col, 'widthMm'))) return z;
  if (widthMm === null) delete c.widthMm;
  else c.widthMm = Math.max(ZONE_COLUMN_MIN_MM, Math.round(widthMm));
  return out;
}

export function setCellHeight(z: CabinetZones, col: number, cell: number, heightMm: number | null): CabinetZones {
  const out = clone(z);
  const c = out.columns[col]?.cells[cell];
  if (!c || (heightMm !== null && allOthersLocked(out.columns[col].cells, cell, 'heightMm'))) return z;
  if (heightMm === null) delete c.heightMm;
  else c.heightMm = Math.max(ZONE_CELL_MIN_MM, Math.round(heightMm));
  return out;
}

/* separatorul dintre coloana i si i + 1 mutat cu delta mm: coloana i se blocheaza; vecina blocata cedeaza aceeasi cota
   (cele libere iau restul singure). Coloanele raman peste minim. */
export function moveColumnSeparator(z: CabinetZones, resolved: ResolvedZones, i: number, deltaMm: number): CabinetZones {
  const a = resolved.columns[i];
  const b = resolved.columns[i + 1];
  if (!a || !b) return z;
  const room = a.width + b.width - ZONE_COLUMN_MIN_MM;
  const wa = Math.round(Math.max(ZONE_COLUMN_MIN_MM, Math.min(room, a.width + deltaMm)));
  const out = clone(z);
  out.columns[i].widthMm = wa;
  if (out.columns[i + 1].widthMm !== undefined) out.columns[i + 1].widthMm = Math.round(a.width + b.width - wa);
  // niciodata toate blocate (rezolvarea ar ignora-o pe ultima): ultima ia restul
  if (out.columns.every((x) => x.widthMm !== undefined)) delete out.columns[out.columns.length - 1].widthMm;
  return out;
}

export function moveCellSeparator(z: CabinetZones, resolved: ResolvedZones, col: number, k: number, deltaMm: number): CabinetZones {
  const cells = resolved.columns[col]?.cells;
  const a = cells?.[k];
  const b = cells?.[k + 1];
  if (!a || !b) return z;
  const room = a.height + b.height - ZONE_CELL_MIN_MM;
  const ha = Math.round(Math.max(ZONE_CELL_MIN_MM, Math.min(room, a.height + deltaMm)));
  const out = clone(z);
  const oc = out.columns[col].cells;
  oc[k].heightMm = ha;
  if (oc[k + 1].heightMm !== undefined) oc[k + 1].heightMm = Math.round(a.height + b.height - ha);
  if (oc.every((x) => x.heightMm !== undefined)) delete oc[oc.length - 1].heightMm;
  return out;
}

/* ------------------------------ rezumatul (lista corpurilor) ------------------------------ */
export type ZoneWord = (key: string, values?: Record<string, number>) => string;

// un compartiment in cuvinte: „haine”, „polițe”, „4 sertare”, „pantofi”, „clapetă”, „gol”
export function cellWords(cell: ZoneCell, t: ZoneWord): string {
  const n = zoneCount(cell);
  if (cell.type === 'DRAWERS') return t('summary.drawers', { n });
  const inside = cell.fill === 'HANGING' ? t('summary.hanging') : cell.fill === 'SHOE_RACK' ? t('summary.shoes') : cell.fill === 'SHELVES' && n > 0 ? t('summary.shelves') : null;
  if (cell.type === 'FLAP') return inside ? `${t('summary.flap')} (${inside})` : t('summary.flap');
  return inside ?? (cell.type === 'DOOR' ? t('summary.door') : t('summary.open'));
}

// „3 coloane: haine · polițe · polițe + 4 sertare”; o coloana: doar compartimentele
export function zonesSummary(z: CabinetZones | null, t: ZoneWord): string | null {
  if (!z) return null;
  const cols = z.columns.map((c) => c.cells.map((cell) => cellWords(cell, t)).join(' + '));
  if (cols.length === 1) return cols[0];
  return `${t('summary.columns', { n: cols.length })}: ${cols.join(' · ')}`;
}

// selectia ramasa valida dupa o editare
export function clampSel(z: CabinetZones | null, sel: ZoneSel): ZoneSel {
  if (!z) return { col: 0, cell: 0 };
  const col = Math.max(0, Math.min(z.columns.length - 1, sel.col));
  const cell = Math.max(0, Math.min(z.columns[col].cells.length - 1, sel.cell));
  return { col, cell };
}
