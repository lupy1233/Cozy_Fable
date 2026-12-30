/* OR-Z (D-OR-31): zonele unui corp — coloane cu latimi, fiecare impartita pe inaltime in compartimente cu continutul lor.
   Modelul e aliniat cu configuratorul 3D al clientului (packages/shared/src/questionnaire/piece3d/config.ts: columns[].zones[],
   type OPEN / DOOR / DRAWERS, fill SHELVES / HANGING, count, latimi / inaltimi „blocate sau impartite egal”), in mm.
   O singura functie de geometrie (resolveCabinetZones) e folosita de motor, de desen si de editorul din panou.
   Cotele sunt LIBERE (fara grosimea placilor), ca in configurator; fronturile acopera carcasa (rost 2 + 2 mm) pana la
   mijlocul despartitorului vecin sau pana la muchia carcasei, deci o singura zona = usile / sertarele de azi. */

export const ZONE_TYPES = ['OPEN', 'DOOR', 'DRAWERS', 'FLAP'] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];
export const ZONE_FILLS = ['SHELVES', 'HANGING', 'SHOE_RACK'] as const;
export type ZoneFill = (typeof ZONE_FILLS)[number];

/* limitele de numar (aceleasi in @marketplace/shared, quoting.schemas.ts; testul le compara) */
export const MAX_ZONE_COLUMNS = 10;
export const MAX_ZONE_CELLS = 10;
export const MAX_ZONE_DRAWERS = 10;
export const MAX_ZONE_SHELVES = 20;
export const MAX_ZONE_RAILS = 3;
export const MAX_ZONE_SHOE_SHELVES = 10;
/* usi + sertare + polite pe tot corpul (ca MAX_CABINET_COUNT) */
export const MAX_ZONE_TOTAL = 50;
/* geometria: sub acestea zonele nu se pot construi */
export const ZONE_COLUMN_MIN_MM = 150;
export const ZONE_CELL_MIN_MM = 100;
/* bara de haine (ca in configurator: HANGING_MIN_DEPTH 0,55 m, HANGING_MIN_ZONE_H 0,8 m pe bara) */
export const ZONE_HANGING_MIN_DEPTH_MM = 550;
export const ZONE_HANGING_MIN_HEIGHT_MM = 800;
/* o usa batanta peste atat (front) primeste implicit doua foi */
export const ZONE_SINGLE_LEAF_MAX_MM = 600;
/* rostul fronturilor (2 + 2), ca frontGapMm implicit; motorul il ia din reguli */
export const ZONE_FRONT_GAP_MM = 4;

export interface ZoneCell {
  type: ZoneType;
  fill?: ZoneFill;
  count?: number;
  heightMm?: number;
  doorLeaves?: 1 | 2;
  joinAbove?: boolean;
  frontMaterialId?: string;
}
export interface ZoneColumn { widthMm?: number; cells: ZoneCell[] }
export interface CabinetZones { columns: ZoneColumn[] }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const numOr = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

/* plafonul `count` al unui compartiment; undefined = continutul nu are elemente numarabile */
export function zoneCountMax(cell: Pick<ZoneCell, 'type' | 'fill'>): number | undefined {
  if (cell.type === 'DRAWERS') return MAX_ZONE_DRAWERS;
  if (cell.type === 'OPEN' || cell.type === 'DOOR' || cell.type === 'FLAP') {
    if (cell.fill === 'SHELVES') return MAX_ZONE_SHELVES;
    if (cell.fill === 'HANGING') return MAX_ZONE_RAILS;
    if (cell.fill === 'SHOE_RACK') return MAX_ZONE_SHOE_SHELVES;
  }
  return undefined;
}

/* minimul `count`: sertarele, bara si raftul de pantofi au cel putin unul (altfel desenul si rezumatul ar arata ce pretul
   nu are); politele pot fi 0 (= gol) */
export function zoneCountMin(cell: Pick<ZoneCell, 'type' | 'fill'>): number {
  return cell.type === 'DRAWERS' || cell.fill === 'HANGING' || cell.fill === 'SHOE_RACK' ? 1 : 0;
}

/* numarul efectiv de elemente ale compartimentului (implicitele: 1 sertar, 1 bara, 1 polita de pantofi; politele 0 = gol) */
export function zoneCount(cell: ZoneCell): number {
  const max = zoneCountMax(cell);
  if (max === undefined) return 0;
  const min = zoneCountMin(cell);
  const n = cell.count === undefined ? min : Math.round(cell.count);
  return Math.max(min, n);
}

/* Citeste zonele dintr-un corp (ciorna stocata, API, import): forma sigura sau null (fara zone).
   Tipurile vechi ale configuratorului se citesc ca acolo (SHELVES / HANGING → OPEN + fill, TILT_OUT → DRAWERS).
   Nu taie nimic peste limite: checkZoneLimits spune daca trec (motorul arunca, editorul nu le produce). */
export function readZones(raw: unknown): CabinetZones | null {
  if (!isObj(raw) || !Array.isArray(raw.columns) || raw.columns.length === 0) return null;
  const columns: ZoneColumn[] = raw.columns.map((c): ZoneColumn => {
    const col = isObj(c) ? c : {};
    const cellsRaw = Array.isArray(col.cells) ? col.cells : [];
    const cells = cellsRaw.map((z): ZoneCell => {
      const m = isObj(z) ? z : {};
      let type = String(m.type ?? 'OPEN');
      let fill = m.fill === undefined || m.fill === null ? undefined : String(m.fill);
      if (type === 'SHELVES') { type = 'OPEN'; fill = 'SHELVES'; }
      else if (type === 'HANGING') { type = 'OPEN'; fill = 'HANGING'; }
      else if (type === 'TILT_OUT') { type = 'DRAWERS'; fill = undefined; }
      if (!(ZONE_TYPES as readonly string[]).includes(type)) type = 'OPEN';
      const cell: ZoneCell = { type: type as ZoneType };
      if (cell.type !== 'DRAWERS' && fill && (ZONE_FILLS as readonly string[]).includes(fill)) cell.fill = fill as ZoneFill;
      const count = numOr(m.count);
      if (count !== undefined) cell.count = Math.max(0, Math.round(count));
      const h = numOr(m.heightMm);
      if (h !== undefined && h > 0) cell.heightMm = h;
      if (cell.type === 'DOOR') {
        const leaves = numOr(m.doorLeaves);
        if (leaves === 1 || leaves === 2) cell.doorLeaves = leaves;
        if (m.joinAbove === true) cell.joinAbove = true;
      }
      if (cell.type !== 'OPEN' && typeof m.frontMaterialId === 'string' && m.frontMaterialId) cell.frontMaterialId = m.frontMaterialId;
      return cell;
    });
    const out: ZoneColumn = { cells: cells.length ? cells : [{ type: 'OPEN' }] };
    const w = numOr(col.widthMm);
    if (w !== undefined && w > 0) out.widthMm = w;
    return out;
  });
  return { columns };
}

/* usi + sertare + polite (+ bare, clapete) pe tot corpul: ce numara limita MAX_ZONE_TOTAL (editorul o foloseste ca sa nu
   produca o ciorna pe care serverul o refuza) */
export function zonesTotal(zones: CabinetZones): number {
  let total = 0;
  for (const col of zones.columns) for (const cell of col.cells) total += zoneCount(cell) + (cell.type === 'DOOR' ? (cell.doorLeaves ?? 1) : cell.type === 'FLAP' ? 1 : 0);
  return total;
}

/* Limitele de numar; null = in regula, altfel textul (motorul il pune intr-un PricingInputError CABINET_COUNT_TOO_LARGE) */
export function checkZoneLimits(raw: unknown): string | null {
  if (!isObj(raw) || !Array.isArray(raw.columns)) return null;
  if (raw.columns.length > MAX_ZONE_COLUMNS) return `${raw.columns.length} coloane (limita ${MAX_ZONE_COLUMNS})`;
  for (const c of raw.columns) {
    const cells = isObj(c) && Array.isArray(c.cells) ? c.cells : [];
    if (cells.length > MAX_ZONE_CELLS) return `${cells.length} compartimente într-o coloană (limita ${MAX_ZONE_CELLS})`;
  }
  const zones = readZones(raw);
  if (!zones) return null;
  for (const col of zones.columns) {
    for (const cell of col.cells) {
      const max = zoneCountMax(cell);
      if (max !== undefined && cell.count !== undefined && cell.count > max) return `${cell.count} elemente într-un compartiment (limita ${max})`;
    }
  }
  const total = zonesTotal(zones);
  if (total > MAX_ZONE_TOTAL) return `${total} uși, sertare și polițe în total (limita ${MAX_ZONE_TOTAL})`;
  return null;
}

/* ------------------------------ geometria ------------------------------ */
export interface ResolvedZoneCell {
  index: number;
  cell: ZoneCell;
  /* interiorul liber, mm, de la fundul exterior al carcasei (y = 0) */
  y0: number; y1: number; height: number;
  /* zona frontului (inainte de rost): pana la mijlocul despartitorului vecin sau la muchia carcasei */
  frontY0: number; frontY1: number;
}
export interface ResolvedZoneColumn {
  index: number;
  /* interiorul liber, mm, de la latura stanga exterioara (x = 0) */
  x0: number; x1: number; width: number;
  frontX0: number; frontX1: number;
  locked: boolean;
  cells: ResolvedZoneCell[];
}
export interface ResolvedZones { ok: boolean; errors: string[]; columns: ResolvedZoneColumn[] }

/* blocate + libere egale in spatiul dat; erori daca nu incap sau sub minim */
function distribute(locked: (number | undefined)[], avail: number, min: number, what: (i: number) => string, errors: string[]): number[] {
  const out = locked.map(v => (v !== undefined && v > 0 ? v : NaN));
  const free = out.map((v, i) => (Number.isNaN(v) ? i : -1)).filter(i => i >= 0);
  /* ultima intrare nu se blocheaza: daca toate au cota, ultima ia restul (ca normalizePieceConfig) */
  if (free.length === 0 && out.length) { free.push(out.length - 1); out[out.length - 1] = NaN; }
  const sumLocked = out.reduce((s, v) => (Number.isNaN(v) ? s : s + v), 0);
  const rest = (avail - sumLocked) / free.length;
  for (const i of free) out[i] = rest;
  out.forEach((v, i) => {
    if (!(v >= min - 0.5)) errors.push(`${what(i)} are ${Math.round(v)} mm (minim ${min} mm)`);
  });
  return out;
}

/* W, H = carcasa (fara soclu), G = grosimea placii de carcasa */
export function resolveCabinetZones(zones: CabinetZones, dims: { W: number; H: number; G: number }): ResolvedZones {
  const { W, H, G } = dims;
  const errors: string[] = [];
  const n = zones.columns.length;
  const availW = W - 2 * G - (n - 1) * G;
  const widths = distribute(zones.columns.map(c => c.widthMm), availW, ZONE_COLUMN_MIN_MM, i => `coloana ${i + 1}`, errors);
  let x = G;
  const columns: ResolvedZoneColumn[] = zones.columns.map((col, ci) => {
    const w = widths[ci];
    const x0 = x, x1 = x + w;
    x = x1 + G;
    const nz = col.cells.length;
    const availH = H - 2 * G - (nz - 1) * G;
    const heights = distribute(col.cells.map(c => c.heightMm), availH, ZONE_CELL_MIN_MM, k => `coloana ${ci + 1}, compartimentul ${k + 1}`, errors);
    let y = H - G;
    const cells: ResolvedZoneCell[] = col.cells.map((cell, k) => {
      const h = heights[k];
      const y1 = y, y0 = y - h;
      y = y0 - G;
      return { index: k, cell, y0, y1, height: h, frontY0: k === nz - 1 ? 0 : y0 - G / 2, frontY1: k === 0 ? H : y1 + G / 2 };
    });
    return { index: ci, x0, x1, width: w, frontX0: ci === 0 ? 0 : x0 - G / 2, frontX1: ci === n - 1 ? W : x1 + G / 2, locked: col.widthMm !== undefined && ci !== n - 1, cells };
  });
  return { ok: errors.length === 0, errors, columns };
}

/* foile unei usi pe compartiment: alese, sau 1 pana la 600 mm de front, apoi 2. Cu regulile de constructie ale firmei, pana la ce
   latime merge o singura usa si rostul vin din ele */
export function doorLeavesFor(cell: ZoneCell, frontSpanMm: number, oneLeafMaxMm = ZONE_SINGLE_LEAF_MAX_MM, gapMm = ZONE_FRONT_GAP_MM): number {
  if (cell.doorLeaves === 1 || cell.doorLeaves === 2) return cell.doorLeaves;
  return frontSpanMm - gapMm > oneLeafMaxMm ? 2 : 1;
}
