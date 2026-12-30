/* Productie: locul exact al fiecarei placi din rezultatul motorului. Fiecare rand din panouri e cerut de o regula scrisa pe
   numele lui; un nume necunoscut NU primeste un loc inventat: corpul iese CUT_ONLY cu avertizarea UNKNOWN_PIECE (testul de
   acoperire trece prin toate tipurile si optiunile). Cotele de lucru: x de la latura stanga, y de la fundul carcasei,
   f de la planul din fata al carcasei spre spate (fronturile au f negativ). */
import {
  arrangeStandard, BALL_BOX_FREE_MM, drawerRoom, frontGap, frontStart, isDividerRow, isDoorRow, isDrawerFrontRow, isFixedNicheRow, isFixedShelfRow, isShelfRow, isStandardCabinet, railDrop, slidingMode, type Arrangement,
} from './arrangement';
import { drawerBoxOf, num, partName, positive, validRow, WALL_CABINET_MOUNT_MM, type CabinetExtras, type EngineResult, type EngineRow } from './engine-result';
import { axisIndex, boxOf, cross, frameFromBox, type Box3 } from './geometry';
import { undermountBox } from './hardware';
import { DEFAULT_PRODUCTION_RULES, START_PRODUCTION_RULES, type ProductionRules } from './rules';
import { hangingMm, hiddenBoxPlay, OWN_FRONT_SETBACK_MM, type ConstructionRules } from '../v2/construction';
import type {
  AxisDir, BoardKind, BoardPosition, CabinetAssembly, DoorSlot, DrawerSlot, EdgeBand, EdgeBands, FrontMotion, HingeSide, IssueSeverity,
  PlacedBoard, ProductionIssue, RailSlot, SupportLevel, Vec3,
} from './types';

export interface AssemblyOptions {
  /* grosimea spatelui / fundurilor de PFL (din catalog) */
  thinPanelMm?: number;
  /* distanta dintre carcasa si spatele frontului (tampoanele) */
  frontSetbackMm?: number;
  /* regulile firmei de care tin cotele placilor: usile glisante si sertarele cu laterale metalice */
  rules?: Pick<ProductionRules, 'sliding' | 'runners'>;
  /* regulile de constructie cu care a fost facut corpul (docs/23 §11); lipsa = geometria dinainte */
  construction?: ConstructionRules | null;
}

const GLASS_MM = 4;
const PLINTH_SETBACK_MM = 50;          // ca RETRAGERE_PLINTA din layout.ts
const BALL_SLIDE_SIDE_MM = 13;         // glisiera cu bile: 13 mm pe fiecare parte a cutiei (wInt − 26 in motor)
const APPLIANCE_GAP_MM = 3;            // stackedGapMm implicit
const MIN_SLIDING_DOOR_MM = 100;       // sub atat, dupa ce se scad sinele, nu mai ramane usa
const TRACK_ROOM_MM = 2;               // jocul dintre sine si politele din spatele lor
const FRONT_SETBACK_MM = 2;
const OPEN_ANGLE = 105;
/* sertarele cu laterale metalice (docs/23 §4): fundul = (golul − w) × (lungimea − l), spatele = golul − back; `thick` = grosimea
   fundului si `heights` = inaltimile spatelui, doar unde fisa le spune */
const BOX_SYSTEMS: Record<Exclude<ProductionRules['runners']['box'], 'TEMPLATE'>, { name: string; w: number; l: number; back: number; thick: number; heights: string }> = {
  MATRIX_BOX_S35: { name: 'Matrix Box S35', w: 75, l: 24, back: 87, thick: 16, heights: '84, 120, 135, 199' },
  MATRIX_BOX_P35: { name: 'Matrix Box P35', w: 62, l: 3, back: 62, thick: 16, heights: '69, 92, 157' },
  TANDEMBOX_30: { name: 'TANDEMBOX', w: 75, l: 24, back: 87, thick: 0, heights: '' },
  LEGRABOX_40: { name: 'LEGRABOX', w: 35, l: 10, back: 38, thick: 0, heights: '' },
};
const PLINTH_ARMS = ['Plintă braț 1 (material front)', 'Plintă braț 2 (material front)'] as const;
const comma = (v: unknown): string => String(v).replace('.', ',');

const T = {
  UNKNOWN_PIECE: (p: Record<string, unknown>) => `Piesa „${p.name}” nu are o regulă de așezare — corpul are doar lista de tăiere, fără găuri.`,
  SHORT_DIVIDER: (p: Record<string, unknown>) => `Despărțitorul vertical e scurt (lângă rândul de sertare pe toată lățimea) și are capătul de ${p.free === 'TOP' ? 'sus' : 'jos'} liber — adăugați o traversă sau o poliță fixă, ori împărțiți corpul pe zone.`,
  NICHE_AT_TOP: () => 'Nișa electrocasnicului ajunge până la capac — polița de deasupra nișei stă lipită de capac; verificați înălțimea nișei.',
  NICHE_AT_BOTTOM: () => 'Nișa electrocasnicului pornește de la fundul corpului — polița de sub nișă nu are loc; verificați înălțimea nișei.',
  NICHE_WITH_DRAWERS: () => 'Corp cu nișă pentru frigider și sertare — locul sertarelor este orientativ.',
  SLIDING_DOOR_SIZE: (p: Record<string, unknown>) => `Ușa glisantă are ${p.opening} mm, cât tot golul: nu rămâne loc pentru șine. Luați din fișa sistemului cât se scade din înălțime ${p.own ? 'și cât ocupă șinele din adâncime și scrieți-le' : 'și scrieți'} în Reguli, fila Producție; până atunci ușa nu are fișiere.`,
  SLIDING_DOOR_LOW: (p: Record<string, unknown>) => `Golul ușilor glisante are ${p.opening} mm: după ce se scad ${comma(p.deduction)} mm pentru șine nu mai rămâne ușă. Alegeți alt fel de deschidere sau un corp mai înalt; până atunci ușa nu are fișiere.`,
  SLIDING_DOOR_CUT: (p: Record<string, unknown>) => `Ușile glisante se taie la ${p.cut} mm înălțime, nu la ${p.billed} ca în ofertă: s-au scăzut ${comma(p.deduction)} mm pentru șine. Verificați în fișa sistemului și lățimea ușilor, înainte de tăiere.`,
  SLIDING_SHELF_DEPTH: (p: Record<string, unknown>) => `Polițele au ${p.shelf} mm adâncime și ajung în șinele ușilor glisante, care ocupă ${comma(p.doors)} mm din corp — tăiați-le la cel mult ${p.max} mm.`,
  SLIDING_DIVIDER_DEPTH: (p: Record<string, unknown>) => `„${p.board}” are ${p.divider} mm adâncime și ajunge în șinele ușilor glisante, care ocupă ${comma(p.doors)} mm din corp. Nu tăiați placa mai îngustă de mână, găurile ei și ale plăcilor de care se prinde sunt pentru cota aceasta: puneți „Reducerea la mediana ușilor glisante” din Reguli, fila Avansat, la cel puțin ${p.less} mm.`,
  SLIDING_DRAWERS: (p: Record<string, unknown>) => `Sertar în spatele ușilor glisante: frontul de ${p.front} mm nu intră în golul de ${p.opening} mm și trece prin uși. Schimbați corpul (sertare sub uși sau fronturi între laterale); până atunci frontul nu are fișiere.`,
  SLIDING_TRACK_SUPPORT: (p: Record<string, unknown>) => `Sub ușile glisante nu e nicio placă pe care să stea șina de jos — adăugați o placă fixă la ${p.y} mm de fundul corpului.`,
  SHELVES_NO_ROOM: (p: Record<string, unknown>) => `${p.n === 1 ? 'Polița nu are' : `Cele ${p.n} polițe nu au`} loc: ar rămâne doar ${p.gap} mm liberi — locul lor este orientativ.`,
  DRAWER_BOX_DEEP: (p: Record<string, unknown>) => `Cutia sertarului are ${p.box} mm adâncime cu tot cu față și spate, iar corpul are ${p.depth} mm — alegeți o glisieră mai scurtă.`,
  DRAWER_BOX_TIGHT: (p: Record<string, unknown>) => `Cutia sertarului (${p.box} mm) nu încape pe înălțime în locul de ${p.room} mm — verificați înălțimea sertarului.`,
  DRAWER_BOTTOM_SIZE: (p: Record<string, unknown>) => `Fundul cutiei de sertar se taie la ${p.boxW}×${p.boxL} mm, cât cutia la exterior, nu la ${p.w}×${p.l} ca în ofertă — dacă la voi intră în canal, ajustați-l după cutia montată.`,
  BOX_SYSTEM_TEMPLATE: () => 'Sertar cu laterale metalice: fundul și spatele au în listă cotele din ofertă, nu cele ale unui sistem. Nu le tăiați așa: alegeți sistemul în Reguli, fila Producție, și luați cotele din fișa lui.',
  BOX_SYSTEM_SIZES: (p: Record<string, unknown>) => `Sertar ${p.system}: tăiați fundul la ${p.bottomW} × ${p.bottomL} mm și spatele la ${p.backW} mm lățime, nu la ${p.quoteW} × ${p.quoteL} și ${p.quoteBackW} ca în ofertă. Grosimea fundului și înălțimea spatelui sunt în fișa sistemului.`,
  BOX_SYSTEM_BOARDS: (p: Record<string, unknown>) => `Sertar ${p.system}: fundul e din placă de ${p.thick} mm, iar spatele are una dintre înălțimile sistemului: ${p.heights} mm.`,
  CORNER_TEMPLATE: () => 'Corp de colț în L: polițele în două bucăți și fronturile pliante se ajustează la montaj — găurile lor nu sunt în program.',
  CORNER_DOORS_CUT: (p: Record<string, unknown>) => `Foile pliante de la colț se taie la ${p.first} și ${p.second} mm lățime, nu la ${p.billedFirst} și ${p.billedSecond} ca în ofertă — altfel se suprapun la colț. Verificați lățimile cu balamaua aleasă înainte de tăiere.`,
  CORNER_PLINTH_CUT: (p: Record<string, unknown>) => `Plinta colțului se taie la ${p.first} mm (brațul 1) și ${p.second} mm (brațul 2) lungime, nu la ${p.billedFirst} și ${p.billedSecond} ca în ofertă — altfel rămâne un gol la colțul dinăuntru.`,
  CORNER_INVALID: () => 'Corp de colț cu un braț mai scurt decât adâncimea — verificați lățimile.',
  FURNITURE_CUT_ONLY: () => 'Piesă fără corp (pat, masă, bancă, taburet, oglindă): are lista de tăiere și locul plăcilor, fără program de găurire.',
  PANEL_CUT_ONLY: () => 'Panou sau front de sine stătător: doar tăiere și cant; prinderea se face după șablonul electrocasnicului sau pe loc.',
} as const;
export type AssemblyIssueCode = keyof typeof T;

const SEVERITY: Record<AssemblyIssueCode, IssueSeverity> = {
  UNKNOWN_PIECE: 'ERROR', SHORT_DIVIDER: 'WARN', NICHE_AT_TOP: 'WARN', NICHE_AT_BOTTOM: 'WARN', NICHE_WITH_DRAWERS: 'WARN', SHELVES_NO_ROOM: 'WARN',
  SLIDING_DOOR_SIZE: 'ERROR', SLIDING_DOOR_LOW: 'ERROR', SLIDING_DOOR_CUT: 'WARN', SLIDING_SHELF_DEPTH: 'WARN', SLIDING_DIVIDER_DEPTH: 'WARN', SLIDING_DRAWERS: 'ERROR', SLIDING_TRACK_SUPPORT: 'WARN',
  DRAWER_BOX_DEEP: 'WARN', DRAWER_BOX_TIGHT: 'WARN', DRAWER_BOTTOM_SIZE: 'WARN', BOX_SYSTEM_TEMPLATE: 'WARN', BOX_SYSTEM_SIZES: 'WARN', BOX_SYSTEM_BOARDS: 'WARN', CORNER_TEMPLATE: 'INFO', CORNER_DOORS_CUT: 'WARN', CORNER_PLINTH_CUT: 'WARN', CORNER_INVALID: 'WARN',
  FURNITURE_CUT_ONLY: 'INFO', PANEL_CUT_ONLY: 'INFO',
};

const NO_EDGES: EdgeBands = { L1: '', L2: '', W1: '', W2: '' };
const band = (v: unknown): EdgeBand => (v === '2' ? '2' : v === '0.4' ? '0.4' : '');
/* W1 = u 0: la piesele cu u in jos e capatul de sus; `flip` = muchiile scurte din motor (w1 sus, w2 jos) in ordinea inversa */
function edgesOf(p: EngineRow, flip: boolean): EdgeBands {
  const m = p.muchii;
  if (!m) return { ...NO_EDGES };
  return { L1: band(m.l1), L2: band(m.l2), W1: band(flip ? m.w2 : m.w1), W2: band(flip ? m.w1 : m.w2) };
}

interface PutOptions {
  u: AxisDir; v: AxisDir;
  /* coltul de minim (x, y, f); null pe o axa = centrat in intervalul dat */
  x: number | [number, number];
  y: number | [number, number];
  f: number | [number, number];
  position?: BoardPosition;
  flip?: boolean;
  hinge?: HingeSide;
  door?: number;
  drawer?: number;
  approximate?: boolean;
  /* cotele de taiat, cand nu sunt cele din oferta (foile de la colt; usile glisante, mai scunde cu sinele) */
  width?: number;
  length?: number;
}

class Builder {
  readonly W: number; readonly H: number; readonly D: number; readonly G: number; readonly plinth: number;
  readonly boards: PlacedBoard[] = [];
  readonly issues: ProductionIssue[] = [];
  readonly motions: FrontMotion[] = [];
  readonly placedPerRow = new Map<number, number>();
  drawers: DrawerSlot[] = [];
  doors: DoorSlot[] = [];
  rails: RailSlot[] = [];
  niche: CabinetAssembly['niche'] = null;
  support: SupportLevel = 'FULL';
  /* cat ocupa sinele usilor glisante din adancimea carcasei si golul fiecarei usi (cu tot cu sine) */
  slidingDepth = 0;
  readonly slidingOpenings: { x0: number; x1: number; y0: number; y1: number }[] = [];
  readonly mountMm: number;
  /* rostul dintre fronturi si cat sta plinta in spatele fetei corpului */
  readonly gap: number; readonly plinthSetback: number;
  /* politele stau lipite de spate, sau retrase dupa regula firmei */
  readonly shelfRear: number;

  constructor(readonly r: EngineResult, readonly options: Required<AssemblyOptions>, extras: CabinetExtras) {
    this.W = r.W; this.H = r.H; this.D = r.D;
    this.G = positive(r.grosime, 18);
    this.plinth = r.suspendat ? 0 : Math.max(0, num(r.yCarcasa, 0));
    this.mountMm = extras.mountMm ?? (r.suspendat && typeof r.constructie?.montaj === 'number' ? hangingMm(r.constructie.montaj, r.H, extras.ceilingMm) : extras.usualMountMm ?? (r.suspendat ? WALL_CABINET_MOUNT_MM : 0));
    this.gap = frontGap(r);
    this.shelfRear = r.constructie ? options.construction?.shelves.rearMm ?? 0 : 0;
    this.plinthSetback = r.constructie ? num(r.constructie.retragerePlinta, PLINTH_SETBACK_MM) : PLINTH_SETBACK_MM;
  }

  /* `board` = placa cu problema: piesa ei nu primeste fisiere cand e o eroare */
  issue(code: AssemblyIssueCode, params: Record<string, string | number> = {}, board?: PlacedBoard): void {
    if (this.issues.some((i) => i.code === code && i.boardKey === board?.key && JSON.stringify(i.params ?? {}) === JSON.stringify(params))) return;
    this.issues.push({
      code, severity: SEVERITY[code], ...(board ? { boardKey: board.key } : {}), ...(Object.keys(params).length ? { params } : {}),
      message: (T[code] as (p: Record<string, unknown>) => string)(params),
    });
  }
  lower(level: SupportLevel): void {
    const rank: SupportLevel[] = ['CUT_ONLY', 'PARTIAL', 'FULL'];
    if (rank.indexOf(level) < rank.indexOf(this.support)) this.support = level;
  }

  /* cantul se pune doar pe PAL, ca in lista de debitare (v2/cut-list.js): sticla si MDF-ul vopsit nu au cant */
  banded(p: EngineRow): boolean {
    if (p.mat === 'pfl' || p.mat === 'sticla') return false;
    const m = p.mat === 'corp' ? this.r.matCorp : (p.materialId && this.r.frontPeMaterial?.[p.materialId]?.material) || this.r.matFront;
    return m?.fel === 'pal';
  }

  thickness(p: EngineRow): number {
    if (p.mat === 'pfl') return this.options.thinPanelMm;
    if (p.mat === 'sticla') return GLASS_MM;
    if (p.mat === 'corp') return this.G;
    const m = (p.materialId && this.r.frontPeMaterial?.[p.materialId]?.material) || this.r.matFront;
    return positive(m?.grosime, this.G);
  }

  put(p: EngineRow, kind: BoardKind, o: PutOptions): PlacedBoard {
    const row = this.r.panouri.indexOf(p);
    const instance = this.placedPerRow.get(row) ?? 0;
    this.placedPerRow.set(row, instance + 1);
    const length = Math.round(o.length ?? p.l1), width = Math.round(o.width ?? p.l2), thickness = this.thickness(p);
    const n = cross(o.u, o.v);
    const ext: Vec3 = [0, 0, 0];
    ext[axisIndex(o.u)] = length; ext[axisIndex(o.v)] = width; ext[axisIndex(n)] = thickness;
    const low = (v: number | [number, number], e: number) => (typeof v === 'number' ? v : (v[0] + v[1] - e) / 2);
    const x = low(o.x, ext[0]) - this.W / 2;
    const y = low(o.y, ext[1]) + this.plinth;
    const zMax = this.D / 2 - low(o.f, ext[2]);
    const box: Box3 = { min: [x, y, zMax - ext[2]], max: [x + ext[0], y + ext[1], zMax] };
    const board: PlacedBoard = {
      key: `${row}:${instance}`, row, instance, name: partName(p.nume), kind,
      ...(o.position ? { position: o.position } : {}),
      ...(p.role ? { role: p.role } : {}), ...(p.component ? { component: p.component } : {}),
      mat: p.mat, materialId: p.materialId ?? null,
      length, width, thickness, frame: frameFromBox(box, o.u, o.v), edges: this.banded(p) ? edgesOf(p, !!o.flip) : { ...NO_EDGES },
      ...(o.hinge ? { hinge: o.hinge } : {}),
      ...(o.door !== undefined ? { door: o.door } : {}), ...(o.drawer !== undefined ? { drawer: o.drawer } : {}),
      ...(o.approximate ? { approximate: true } : {}),
      ops: [],
    };
    this.boards.push(board);
    return board;
  }

  /* ---- piesele care se repeta in mai multe forme ---- */
  /* cu regulile firmei laterala poate porni de pe fund (y0), iar cele doua pot fi diferite (un rand pe fiecare parte) */
  sides(p: EngineRow): void {
    const y = p.y0 ?? 0;
    if (p.side !== 'RIGHT') this.put(p, 'SIDE', { u: '-Y', v: '-Z', x: 0, y, f: 0, position: 'LEFT' });
    if (p.side === 'RIGHT' || (!p.side && p.buc > 1)) this.put(p, 'SIDE', { u: '+Y', v: '-Z', x: this.W - this.G, y, f: 0, position: 'RIGHT', flip: true });
  }
  bottom(p: EngineRow): void { this.put(p, 'BOTTOM', { u: '+X', v: '-Z', x: p.x0 ?? [0, this.W], y: 0, f: 0 }); }
  /* u merge spre stanga, deci capatul din stanga al motorului (w1) e W2 */
  top(p: EngineRow): void { this.put(p, 'TOP', { u: '-X', v: '-Z', x: p.x0 ?? [0, this.W], y: this.H - this.G, f: 0, flip: true }); }
  rail(p: EngineRow): void {
    const back = p.edge === 'BACK';
    this.put(p, 'RAIL', { u: '-X', v: '-Z', x: [0, this.W], y: this.H - this.G, f: back ? this.D - Math.round(p.l2) : 0, position: back ? 'BACK' : 'FRONT', flip: true });
  }
  shelf(p: EngineRow, x: [number, number], yCentre: number, kind: BoardKind = 'SHELF', approximate = false): void {
    /* politele mobile (D − 30) si despartitoarele scurtate sunt retrase in fata: stau lipite de spatele carcasei */
    this.put(p, kind, { u: '-X', v: '-Z', x, y: yCentre - this.G / 2, f: this.D - this.shelfRear - Math.round(p.l2), flip: true, approximate });
  }
  divider(p: EngineRow, xCentre: number, y0: number): void {
    this.put(p, 'DIVIDER', { u: '-Y', v: '-Z', x: xCentre - this.G / 2, y: y0, f: this.D - Math.round(p.l2) });
  }
  /* cu regulile firmei spatele coloanei poate fi din doua bucati, fara cea din dreptul aparatului: fiecare porneste de la y0 */
  backPanel(p: EngineRow): void { this.put(p, 'BACK_PANEL', { ...(p.ax === 'HW' ? { u: '+Y', v: '-X' } as const : { u: '+X', v: '+Y' } as const), x: [0, this.W], y: p.y0 ?? [0, this.H], f: this.D }); }
  backBoard(p: EngineRow): void { this.put(p, 'BACK_BOARD', { u: '+Y', v: '-X', x: [0, this.W], y: [0, this.H], f: this.D }); }

  door(p: EngineRow, d: DoorSlot, kind: BoardKind = 'DOOR', sliding: 'NONE' | 'INSET' | 'OVERLAY' = 'NONE', width?: number): PlacedBoard {
    const t = this.thickness(p), s = this.options.frontSetbackMm;
    /* L1 (v = 0) = muchia cu balamale; clapeta are balamalele sus (W1) */
    const flipped = d.hinge === 'RIGHT' || d.hinge === 'TOP';
    const lane = d.index % 2, { heightDeductionMm: deduction, trackDepthMm } = this.options.rules.sliding;
    /* intre fund si capac: doua sine una langa alta, usa la mijlocul sinei ei */
    const f = sliding === 'INSET' ? (lane * trackDepthMm) / 2 + Math.max(0, (trackDepthMm / 2 - t) / 2) : -(s + t) - (sliding === 'OVERLAY' ? lane * (t + 2) : 0);
    /* sinele iau din inaltimea golului; cat, scrie doar in fisa sistemului ales. In pret usa ramane cat golul */
    const opening = Math.round(p.l1);
    const cut = sliding === 'INSET' && deduction !== null && opening - deduction >= MIN_SLIDING_DOOR_MM ? Math.floor(opening - deduction) : null;
    if (sliding === 'INSET') {
      this.slidingDepth = Math.max(this.slidingDepth, trackDepthMm, f + t);
      this.slidingOpenings.push({ x0: d.x0, x1: d.x1, y0: d.y0, y1: d.y1 });
      if (cut !== null) { const spare = (d.y1 - d.y0 - cut) / 2; d.y0 += spare; d.y1 -= spare; }
    }
    const b = this.put(p, sliding !== 'NONE' ? 'SLIDING_DOOR' : kind, {
      u: flipped ? '-Y' : '+Y', v: flipped ? '-X' : '+X', x: [d.x0, d.x1], y: [d.y0, d.y1], f, door: d.index, ...(d.hinge ? { hinge: d.hinge } : {}), flip: !flipped,
      ...(width ? { width } : {}), ...(cut !== null ? { length: cut } : {}),
    });
    if (sliding === 'INSET') {
      if (cut !== null) this.issue('SLIDING_DOOR_CUT', { cut, billed: opening, deduction: deduction as number });
      else { if (deduction === null) this.issue('SLIDING_DOOR_SIZE', { opening, ...(this.options.construction ? { own: 1 } : {}) }, b); else this.issue('SLIDING_DOOR_LOW', { opening, deduction }, b); this.lower('PARTIAL'); }
    }
    const box = boxOf(b);
    const key = `door-${d.index}`;
    if (sliding !== 'NONE') this.motions.push({ key, boardKeys: [b.key], type: 'SLIDE', travel: [d.index % 2 ? -(box.max[0] - box.min[0]) : box.max[0] - box.min[0], 0, 0] });
    else if (d.hinge === 'TOP') this.motions.push({ key, boardKeys: [b.key], type: 'ROTATE_X', pivot: [0, box.max[1], box.min[2]], angle: -95 });
    else {
      const left = d.hinge === 'LEFT';
      this.motions.push({ key, boardKeys: [b.key], type: 'ROTATE_Y', pivot: [left ? box.min[0] : box.max[0], 0, box.min[2]], angle: left ? -OPEN_ANGLE : OPEN_ANGLE });
    }
    return b;
  }

  drawerFront(p: EngineRow, s: DrawerSlot, x: [number, number], kind: BoardKind = 'DRAWER_FRONT'): void {
    const t = this.thickness(p);
    const b = this.put(p, kind, { u: '+Y', v: '+X', x, y: [s.y0, s.y1], f: -(this.options.frontSetbackMm + t), drawer: s.index });
    this.motions.push({ key: `drawer-${s.index}`, boardKeys: [b.key], type: 'SLIDE', travel: [0, 0, Math.round(this.D * 0.8)] });
  }

  /* ---- cutiile de sertar: ordinea bucatilor din motor = ordinea sertarelor din `order` ---- */
  drawerBoxes(rows: EngineRow[], order: DrawerSlot[]): void {
    if (!rows.length || !order.length) return;
    const setback = this.options.frontSetbackMm;
    const horizontal = this.boards.filter((b) => ['BOTTOM', 'TOP', 'RAIL', 'FIXED_SHELF'].includes(b.kind)).map((b) => boxOf(b));
    const room = (s: DrawerSlot): [number, number] => {
      const x0 = s.innerX0 - this.W / 2 + 5, x1 = s.innerX1 - this.W / 2 - 5;
      return drawerRoom(s, horizontal.filter((b) => b.max[0] >= x0 && b.min[0] <= x1).map((b) => [b.min[1] - this.plinth, b.max[1] - this.plinth] as const));
    };
    const link = (s: DrawerSlot, b: PlacedBoard) => { this.motions.find((m) => m.key === `drawer-${s.index}`)?.boardKeys.push(b.key); };
    const nth = { side: 0, frontBack: 0, bottom: 0, back: 0 };
    /* sertarul k are al k-lea fund si al k-lea spate: coloanele pot avea latimi diferite */
    const kth = (name: string, k: number): EngineRow | undefined => rows.flatMap((q) => (q.nume === name ? Array.from({ length: q.buc }, () => q) : []))[k];
    const sideRow = rows.find((p) => p.nume === 'Laterală cutie sertar');
    const runnerL = sideRow ? Math.round(sideRow.l1) : 0;
    /* sertarul bucatii i: cel spus de motor, altfel dupa ordinea bucatilor */
    const slotOf = (p: EngineRow, i: number, per: number, k: number): DrawerSlot => (p.sertare && order.find((s) => s.index === p.sertare?.[Math.floor(i / per)])) || order[Math.min(order.length - 1, Math.floor(k / per))];
    const yBox = (s: DrawerSlot, h: number): number => {
      const [lo, hi] = room(s);
      if (hi - lo < h + BALL_BOX_FREE_MM - (this.r.constructie ? 1e-6 : 0)) this.issue('DRAWER_BOX_TIGHT', { box: Math.round(h), room: Math.round(hi - lo) });
      return lo + Math.max(2, Math.min(18, (hi - lo - h) / 2));
    };
    /* cutiile pe bile ale firmei pot avea inaltimi diferite */
    const heightOf = (s: DrawerSlot): number => { const own = rows.find((q) => q.nume === 'Laterală cutie sertar' && q.sertare?.includes(s.index)) ?? sideRow; return own ? Math.round(own.l2) : 150; };
    for (const p of rows) {
      const G = this.G;
      for (let i = 0; i < p.buc; i++) {
        if (p.nume === 'Laterală cutie sertar') {
          const k = nth.side++, s = slotOf(p, i, 2, k), left = k % 2 === 0;
          const b = this.put(p, 'BOX_SIDE', {
            u: left ? '+Z' : '-Z', v: '-Y', x: left ? s.innerX0 + BALL_SLIDE_SIDE_MM : s.innerX1 - BALL_SLIDE_SIDE_MM - G, y: yBox(s, p.l2), f: G - setback,
            position: left ? 'LEFT' : 'RIGHT', drawer: s.index,
          });
          link(s, b);
        } else if (p.nume === 'Față/spate cutie sertar') {
          const k = nth.frontBack++, s = slotOf(p, i, 2, k), front = k % 2 === 0;
          const b = this.put(p, front ? 'BOX_FRONT' : 'BOX_BACK', {
            u: front ? '+X' : '-X', v: '-Y', x: [s.innerX0, s.innerX1], y: yBox(s, p.l2), f: front ? -setback : -setback + G + runnerL,
            position: front ? 'FRONT' : 'BACK', drawer: s.index,
          });
          link(s, b);
        } else if (p.nume === 'Fund sertar PFL') {
          const s = slotOf(p, i, 1, nth.bottom++);
          /* cota din oferta nu e a niciunei cutii: placa se taie cat cutia la exterior (cea ceruta de glisiera, cand e alta), ca sa
             aiba loc in planul de debitare; fundul care intra in canal se ajusteaza din ea */
          const own = undermountBox(this.boards, s, this.options.rules), asked = own && !own.fits ? own : null;
          const w = Math.round(p.l1), l = Math.round(p.l2), boxW = asked?.need ?? Math.round(s.innerX1 - s.innerX0 - 2 * BALL_SLIDE_SIDE_MM), boxL = asked?.needDeep ?? runnerL + 2 * G;
          const other = Math.abs(w - boxW) > 1 || Math.abs(l - boxL) > 1, whole = other || !!this.r.constructie;
          link(s, this.put(p, 'BOX_BOTTOM', {
            u: '+X', v: '-Z', x: [s.innerX0, s.innerX1], y: yBox(s, heightOf(s)) - this.options.thinPanelMm, f: whole ? -setback : G - setback, drawer: s.index, ...(other ? { length: boxW, width: boxL } : {}),
          }));
          if (other) this.issue('DRAWER_BOTTOM_SIZE', { w, l, boxW, boxL });
          /* `quoted` = adancimea cutiei din oferta, dupa care se recunosc lateralele ei in lista */
          const deep = asked?.needDeep ?? runnerL + 2 * G;
          if (deep - setback > this.D) this.issue('DRAWER_BOX_DEEP', { box: deep, depth: this.D, quoted: runnerL + 2 * G });
        } else if (p.nume === 'Fund sertar (tandembox)') {
          const k = nth.bottom++, s = order[Math.min(order.length - 1, k)];
          const [lo] = room(s);
          link(s, this.put(p, 'BOX_BOTTOM', { u: '+X', v: '-Z', x: [s.innerX0, s.innerX1], y: lo + 25, f: 0, drawer: s.index, approximate: true }));
          this.metalBox(s, p, kth('Spate sertar (tandembox)', k));
        } else if (p.nume === 'Spate sertar (tandembox)') {
          const k = nth.back++, s = order[Math.min(order.length - 1, k)];
          const [lo] = room(s);
          const depth = kth('Fund sertar (tandembox)', k)?.l2 ?? this.D - 60;
          link(s, this.put(p, 'BOX_BACK', { u: '-X', v: '-Y', x: [s.innerX0, s.innerX1], y: lo + 25 + this.options.thinPanelMm, f: Math.round(depth) - G, position: 'BACK', drawer: s.index, approximate: true }));
        }
      }
    }
  }

  /* cutia pe glisiere ascunse, dupa regulile firmei: fata si spatele stau pe fund, intre laterale; porneste din planul fetei corpului.
     Locul fiecareia vine din motor (constructie.cutii), iar randurile isi spun sertarele */
  hiddenBoxes(rows: EngineRow[]): void {
    const k = this.options.construction, G = this.G;
    if (!k) return;
    const play = hiddenBoxPlay(k, G);
    for (const p of rows) {
      const per = p.nume === 'Fund cutie sertar' ? 1 : 2;
      for (let i = 0; i < p.buc; i++) {
        const drawer = p.sertare?.[Math.floor(i / per)], c = drawer === undefined ? undefined : drawerBoxOf(this.r, drawer);
        if (drawer === undefined || !c) continue;
        const first = i % 2 === 0, left = c.x0 + play / 2, inner = left + G, right = c.x0 + c.gol - play / 2 - G, floor = c.y + k.drawers.bottomLiftMm;
        const b = p.nume === 'Laterală cutie sertar'
          ? this.put(p, 'BOX_SIDE', { u: first ? '+Z' : '-Z', v: '-Y', x: first ? left : right, y: c.y, f: 0, position: first ? 'LEFT' : 'RIGHT', drawer })
          : p.nume === 'Față/spate cutie sertar'
            ? this.put(p, first ? 'BOX_FRONT' : 'BOX_BACK', { u: first ? '+X' : '-X', v: '-Y', x: inner, y: floor + G, f: first ? 0 : c.lungime - G, position: first ? 'FRONT' : 'BACK', drawer })
            : this.put(p, 'BOX_BOTTOM', { u: '+X', v: '-Z', x: inner, y: floor, f: c.lungime - Math.round(p.l2), drawer });
        this.motions.find((m) => m.key === `drawer-${drawer}`)?.boardKeys.push(b.key);
      }
    }
    for (const c of this.r.constructie?.cutii ?? []) if (c.h > c.loc) this.issue('DRAWER_BOX_TIGHT', { box: c.h, room: Math.max(0, c.loc) });
  }
  /* cutiile din lista motorului: pe glisiere ascunse cand motorul le-a dat locul, altfel cele pe bile */
  boxes(rows: EngineRow[], order: DrawerSlot[]): void {
    const hidden = rows.filter((p) => p.sertare && drawerBoxOf(this.r, p.sertare[0]));
    if (hidden.length) this.hiddenBoxes(hidden);
    this.drawerBoxes(rows.filter((p) => !hidden.includes(p)), order);
  }

  /* fundul si spatele sertarului cu laterale metalice: in oferta au o cota de estimare, care nu intra in niciun sistem */
  metalBox(s: DrawerSlot, bottom: EngineRow, back: EngineRow | undefined): void {
    this.lower('PARTIAL');
    const system = this.options.rules.runners.box;
    if (system === 'TEMPLATE') { this.issue('BOX_SYSTEM_TEMPLATE'); return; }
    const x = BOX_SYSTEMS[system], room = Math.floor(s.innerX1 - s.innerX0 + 0.01);
    this.issue('BOX_SYSTEM_SIZES', {
      system: x.name, bottomW: room - x.w, bottomL: Math.round(bottom.l2) - x.l, backW: room - x.back,
      quoteW: Math.round(bottom.l1), quoteL: Math.round(bottom.l2), quoteBackW: Math.round(back?.l1 ?? bottom.l1),
    });
    if (x.thick) this.issue('BOX_SYSTEM_BOARDS', { system: x.name, thick: x.thick, heights: x.heights });
  }

  /* usile glisante dintre fund si capac: ce le sta in cale si pe ce se sprijina sina de jos */
  checkSliding(): void {
    const openings = this.slidingOpenings, D = this.D, depth = this.slidingDepth;
    if (!openings.length) return;
    const behind = (b: PlacedBoard): boolean => {
      const box = boxOf(b);
      return openings.some((o) => box.max[0] + this.W / 2 > o.x0 + 1 && box.min[0] + this.W / 2 < o.x1 - 1 && box.max[1] - this.plinth > o.y0 + 1 && box.min[1] - this.plinth < o.y1 - 1);
    };
    const reach = (...kinds: BoardKind[]) => this.boards.filter((b) => kinds.includes(b.kind) && D - b.width < depth && behind(b));
    const widest = (list: PlacedBoard[]) => Math.max(0, ...list.map((b) => b.width));
    const shelf = widest(reach('SHELF')), max = Math.floor(D - depth - TRACK_ROOM_MM);
    if (shelf) this.issue('SLIDING_SHELF_DEPTH', { shelf, doors: depth, max });
    /* placile prinse cu gauri (despartitoare, polite fixe): mai inguste ar avea excentricele la margine si gaurile alaturi de cele din
       laterale, deci nu se scurteaza de mana, ca politele mobile; se mareste regula care le scurteaza in calcul */
    const joined = reach('DIVIDER', 'FIXED_SHELF');
    for (const board of new Set(joined.map((b) => b.name))) this.issue('SLIDING_DIVIDER_DEPTH', { board, divider: widest(joined.filter((b) => b.name === board)), doors: depth, less: D - max });
    for (const b of this.boards.filter((x) => x.kind === 'DRAWER_FRONT' && behind(x))) {
      const s = this.drawers.find((x) => x.index === b.drawer), box = boxOf(b);
      this.issue('SLIDING_DRAWERS', { front: Math.round(box.max[0] - box.min[0]), opening: Math.round(s ? s.innerX1 - s.innerX0 : this.W - 2 * this.G) }, b);
      this.lower('PARTIAL');
    }
    const y = Math.min(...openings.map((o) => o.y0));
    if (!this.boards.some((b) => (b.kind === 'BOTTOM' || b.kind === 'FIXED_SHELF') && Math.abs(boxOf(b).max[1] - this.plinth - y) <= 2)) this.issue('SLIDING_TRACK_SUPPORT', { y: Math.round(y) });
  }

  /* plinta coltului: in oferta fiecare bucata merge pana la coltul carcasei, dar montate stau cu 50 mm in spate, deci intre ele ramanea
     un gol. Prima merge pana la fata celei de-a doua, iar a doua trece peste capatul primei */
  cornerPlinth(p: EngineRow, arm: 0 | 1): number {
    const half = this.thickness(p) / 2, billed = Math.round(p.l1);
    if (!PLINTH_ARMS.every((name) => this.r.panouri.some((q) => q.nume === name && validRow(q)))) return billed;
    return arm === 0 ? Math.floor(billed + PLINTH_SETBACK_MM - half) : Math.ceil(billed + PLINTH_SETBACK_MM + half);
  }

  /* laturile vazute, umplerile si plinta: la fel la toate formele cu carcasa */
  extras(p: EngineRow, armEnd?: number): boolean {
    const t = this.thickness(p), setback = this.options.frontSetbackMm;
    const right = p.side === 'RIGHT' || /dreapta/.test(p.nume);
    if (armEnd !== undefined && right && /^(Panou de capăt|Umplere) dreapta/.test(p.nume)) {
      /* coltul: „dreapta” e capatul bratului 2 (planul f = −armEnd), cu fata spre stanga */
      const cap = /^Umplere/.test(p.nume) && this.r.panouri.some((q) => q.component === 'END_PANEL' && (q.side === 'RIGHT' || /dreapta/.test(q.nume))) ? t : 0;
      const w = Math.round(p.l2);
      if (/^Panou/.test(p.nume)) this.put(p, 'END_PANEL', { u: '+Y', v: '+X', x: this.W - w, y: this.H - Math.round(p.l1), f: -armEnd - t, position: 'ARM_2', flip: true });
      else this.put(p, 'FILLER', { u: '+Y', v: '+Z', x: this.W - this.D - setback - t, y: this.H - Math.round(p.l1), f: -armEnd - cap - w, position: 'ARM_2', flip: true });
      return true;
    }
    if (/^Panou de capăt (stânga|dreapta)$/.test(p.nume)) {
      this.put(p, 'END_PANEL', {
        u: right ? '+Y' : '-Y', v: '-Z', x: right ? this.W : -t, y: this.H - Math.round(p.l1), f: this.D - Math.round(p.l2), position: right ? 'RIGHT' : 'LEFT', flip: right,
      });
      return true;
    }
    if (/^Umplere (stânga|dreapta) \(\d+ mm\)$/.test(p.nume)) {
      /* langa un panou de capat pe aceeasi latura, umplerea vine in afara lui */
      const cap = this.r.panouri.some((q) => q.component === 'END_PANEL' && (q.side === 'RIGHT') === right) ? t : 0;
      const w = Math.round(p.l2);
      this.put(p, 'FILLER', {
        u: right ? '+Y' : '-Y', v: right ? '+X' : '-X', x: right ? this.W + cap : -cap - w, y: this.H - Math.round(p.l1), f: -(setback + t), position: right ? 'RIGHT' : 'LEFT', flip: right,
      });
      return true;
    }
    if (this.r.constructie && p.role === 'PLINTH') { this.ownPlinth(p); return true; }
    if (p.nume === 'Plintă (material front)' || p.nume === PLINTH_ARMS[0]) {
      this.put(p, 'PLINTH', { u: '+X', v: '-Y', x: 0, y: -Math.round(p.l2), f: PLINTH_SETBACK_MM - t / 2, position: 'FRONT', ...(p.nume === PLINTH_ARMS[0] ? { length: this.cornerPlinth(p, 0) } : {}) });
      return true;
    }
    if (p.nume === PLINTH_ARMS[1]) {
      this.put(p, 'PLINTH', { u: '+Z', v: '-Y', x: this.W - this.D + PLINTH_SETBACK_MM - t / 2, y: -Math.round(p.l2), f: -Math.round(p.l1), position: 'ARM_2', length: this.cornerPlinth(p, 1) });
      return true;
    }
    return false;
  }

  /* plinta dupa regulile firmei: sta pe podea, cu fibra in sus (l1 = inaltimea); la capatul liber se intoarce in spatele ei, pana la
     perete. La colt, plinta bratului 2 trece peste capatul primei */
  ownPlinth(p: EngineRow): void {
    const t = this.thickness(p), y = -this.plinth, s = this.plinthSetback, w = Math.round(p.l2);
    if (p.ax === 'HD') {
      const right = p.side === 'RIGHT';
      for (let i = 0; i < p.buc; i++) this.put(p, 'PLINTH', { u: right ? '+Y' : '-Y', v: '-Z', x: right ? this.W - t : 0, y, f: s + t + i * w, position: right ? 'RIGHT' : 'LEFT', flip: right });
    } else if (p.arm === 2) {
      for (let i = 0; i < p.buc; i++) this.put(p, 'PLINTH', { u: '+Y', v: '+Z', x: this.W - this.D + s, y, f: s + t - (i + 1) * w, position: 'ARM_2', flip: true });
    } else for (let i = 0; i < p.buc; i++) this.put(p, 'PLINTH', { u: '+Y', v: '+X', x: (p.x0 ?? 0) + i * w, y, f: s, position: this.r.forma === 'colt' ? 'ARM_1' : 'FRONT', flip: true });
  }

  finish(): CabinetAssembly {
    this.checkSliding();
    const byRow = this.r.panouri.map((p, i) => ({ p, placed: this.placedPerRow.get(i) ?? 0 }));
    for (const { p, placed } of byRow) {
      if (validRow(p) && placed !== p.buc) { this.issue('UNKNOWN_PIECE', { name: partName(p.nume) }); this.lower('CUT_ONLY'); }
    }
    return {
      W: this.W, H: this.H, D: this.D, G: this.G, plinth: this.plinth, mountMm: this.mountMm, shape: this.r.forma, suspended: this.r.suspendat,
      boards: this.boards, drawers: this.drawers, doors: this.doors, rails: this.rails, niche: this.niche, ...(this.options.construction && this.r.constructie ? { construction: this.options.construction, seen: { ...this.r.constructie.vazut } } : {}), ...(this.slidingOpenings.length ? { tracks: { depth: this.slidingDepth + TRACK_ROOM_MM, openings: this.slidingOpenings } } : {}), motions: this.motions, issues: this.issues, support: this.support,
    };
  }
}

const BOX_ROW = /^(Laterală cutie sertar|Față\/spate cutie sertar|Fund cutie sertar|Fund sertar PFL|Fund sertar \(tandembox\)|Spate sertar \(tandembox\))$/;

/* ------------------------------ standard si jolly ------------------------------ */
function placeStandard(b: Builder, extras: CabinetExtras): void {
  const { r, H, G } = b;
  const a: Arrangement = arrangeStandard(r, extras);
  /* sertarul a carui cutie nu are loc (cel de sub cuptor): motorul nu i-a taiat placile */
  const left = new Map((r.constructie?.faraCutie ?? []).map((c) => [c.sertar, { room: c.loc, least: c.minim, runner: c.lungime }]));
  b.doors = a.doors; b.drawers = left.size ? a.drawers.map((d) => { const noBox = left.get(d.index); return noBox ? { ...d, noBox } : d; }) : a.drawers; b.rails = a.rails; b.niche = a.niche;
  if (left.size) b.lower('PARTIAL');
  for (const i of a.issues) { b.issue(i.code as AssemblyIssueCode, i.params); if (i.code !== 'SHORT_DIVIDER') b.lower('PARTIAL'); }
  const rows = r.panouri.filter(validRow);
  /* politele fara niciun loc sunt doar desenate: gaurile lor ar cadea in nisa sau in dreptul sertarelor */
  const nowhere = !!r.constructie && a.issues.some((i) => i.code === 'SHELVES_NO_ROOM' && i.params?.gap === 0);
  let doorK = 0, frontK = 0, fixedK = 0, dividerK = 0;
  for (const p of rows) {
    if (p.nume === 'Laterală') b.sides(p);
    else if (p.nume === 'Fund (jos)') b.bottom(p);
    else if (p.nume === 'Capac (sus)') b.top(p);
    else if (p.nume === 'Traversă sus față' || p.nume === 'Traversă sus spate') b.rail(p);
    else if (isShelfRow(p)) {
      const per = Math.round(p.buc / a.columns.length);
      for (const c of a.columns) for (let i = 0; i < per; i++) b.shelf(p, [c.x0, c.x1], a.shelfCentres[Math.min(i, a.shelfCentres.length - 1)], 'SHELF', nowhere);
    } else if (isFixedShelfRow(p)) {
      const per = Math.round(p.buc / a.columns.length);
      for (const c of a.columns) for (let i = 0; i < per; i++) b.shelf(p, [c.x0, c.x1], a.fixedCentres[Math.min(i, a.fixedCentres.length - 1)], 'FIXED_SHELF');
    } else if (isFixedNicheRow(p)) {
      for (let i = 0; i < p.buc; i++) b.shelf(p, [0, r.W], a.fixedShelves[Math.min(fixedK++, a.fixedShelves.length - 1)] + G / 2, 'FIXED_SHELF');
    } else if (isDividerRow(p)) {
      for (let i = 0; i < p.buc; i++, dividerK++) b.divider(p, a.columns[dividerK].x1 + G / 2, a.dividerY0);
    } else if (isThinBack(p)) b.backPanel(p);
    else if (p.nume === 'Spate PAL (văzut)') b.backBoard(p);
    else if (isDoorRow(p)) { for (let i = 0; i < p.buc; i++) b.door(p, a.doors[doorK++], 'DOOR', a.sliding); }
    else if (isDrawerFrontRow(p)) {
      const cols = Math.max(1, ...a.drawers.map((d) => d.column + 1));
      for (let i = 0; i < p.buc; i++) {
        const s = a.drawers[frontK++], w = r.W / cols, own = r.constructie ? frontStart(r, s.column, cols, p.l2) : null;
        b.drawerFront(p, s, own === null ? [s.column * w, (s.column + 1) * w] : [own, own + p.l2]);
      }
    } else if (p.nume === 'Front jolly') {
      const d: DoorSlot = { index: 0, x0: b.gap / 2, x1: b.gap / 2 + p.l2, y0: b.gap / 2, y1: b.gap / 2 + p.l1, hinge: extras.production?.hinges?.[0] ?? 'LEFT' };
      b.doors = [d];
      b.door(p, d);
    } else if (p.nume === 'Front coș extractibil') {
      const own = r.constructie ? frontStart(r, 0, 1, p.l2) : null;
      b.drawerFront(p, { index: 0, column: 0, y0: 0, y1: own === null ? H : p.l1 + b.gap, innerX0: G, innerX1: r.W - G, system: 'BALL_SLIDE' }, own === null ? [0, r.W] : [own, own + p.l2], 'PULLOUT_FRONT');
    } else if (!BOX_ROW.test(p.nume)) b.extras(p);
  }
  /* cutiile vin din motor pe coloane (fiecare coloana de jos in sus); la inaltimi proprii, de jos in sus */
  const order = [...a.drawers].sort((x, y) => x.column - y.column || x.y0 - y.y0);
  b.boxes(rows.filter((p) => BOX_ROW.test(p.nume)), order);
}

/* spatele din PFL: intreg sau, la coloana cu aparat, in doua bucati (sub nisa si deasupra ei) */
const isThinBack = (p: EngineRow): boolean => /^Spate PFL( jos| sus)?$/.test(p.nume);

/* ------------------------------ corpul cu zone ------------------------------ */
function placeZones(b: Builder, extras: CabinetExtras): void {
  const { r, W, G } = b;
  const rows = r.panouri.filter(validRow);
  const zone = r.zone && r.zone.ok ? r.zone : null;
  const columnAt = (x: number) => zone?.columns.find((c) => x >= c.x0 - 0.5 && x <= c.x1 + 0.5);
  const order: DrawerSlot[] = [];
  let doorK = 0;
  const system = r.optiuni.tipSertar === 'tandembox' ? 'BOX_SYSTEM' : 'BALL_SLIDE';
  for (const p of rows) {
    if (p.nume === 'Laterală') b.sides(p);
    else if (p.nume === 'Fund (jos)') b.bottom(p);
    else if (p.nume === 'Capac (sus)') b.top(p);
    else if (p.nume === 'Traversă sus față' || p.nume === 'Traversă sus spate') b.rail(p);
    else if (p.nume === 'Spate PFL') b.backPanel(p);
    else if (p.nume === 'Spate PAL (văzut)') b.backBoard(p);
    else if (isDividerRow(p) && p.at) for (const at of p.at) b.divider(p, at.x, at.y - Math.round(p.l1) / 2);
    else if (p.nume === 'Despărțitor orizontal' && p.at) {
      for (const at of p.at) { const c = columnAt(at.x); b.shelf(p, c ? [c.x0, c.x1] : [at.x - p.l1 / 2, at.x + p.l1 / 2], at.y, 'FIXED_SHELF'); }
    } else if ((p.nume === 'Poliță' || p.nume === 'Poliță pantofi') && p.at) {
      for (const at of p.at) { const c = columnAt(at.x); b.shelf(p, c ? [c.x0, c.x1] : [at.x - p.l1 / 2, at.x + p.l1 / 2], at.y); }
    } else if (isDoorRow(p) && p.at) {
      const mode = slidingMode(r, p, p.buc);
      p.at.forEach((at, i) => {
        const k = doorK++;
        const x0 = mode === 'INSET' ? G + i * (p.l2 - G) : at.x - p.l2 / 2;
        const hinge: HingeSide | null = mode !== 'NONE' ? null : (extras.production?.hinges?.[k] ?? at.hinge ?? 'LEFT');
        const d: DoorSlot = { index: k, x0, x1: x0 + p.l2, y0: at.y - p.l1 / 2, y1: at.y + p.l1 / 2, hinge };
        b.doors.push(d);
        b.door(p, d, 'DOOR', mode);
      });
    } else if (p.nume === 'Front clapetă' && p.at) {
      for (const at of p.at) {
        const d: DoorSlot = { index: doorK++, x0: at.x - p.l2 / 2, x1: at.x + p.l2 / 2, y0: at.y - p.l1 / 2, y1: at.y + p.l1 / 2, hinge: 'TOP' };
        b.doors.push(d);
        b.door(p, d, 'FLAP');
      }
    } else if (isDrawerFrontRow(p) && p.at) {
      for (const at of p.at) {
        const c = columnAt(at.x);
        const s: DrawerSlot = {
          index: order.length, column: c?.index ?? 0, y0: at.y - (p.l1 + b.gap) / 2, y1: at.y + (p.l1 + b.gap) / 2,
          innerX0: c?.x0 ?? G, innerX1: c?.x1 ?? W - G, system,
        };
        order.push(s);
        b.drawerFront(p, s, [at.x - p.l2 / 2, at.x + p.l2 / 2]);
      }
    } else if (!BOX_ROW.test(p.nume)) b.extras(p);
  }
  b.drawers = order;
  b.boxes(rows.filter((p) => BOX_ROW.test(p.nume)), order);
  for (const c of zone?.columns ?? []) {
    for (const z of c.cells) {
      if (z.cell.fill !== 'HANGING' || z.cell.type === 'DRAWERS') continue;
      const n = Math.max(1, Math.round(z.cell.count ?? 1));
      for (let j = 0; j < n; j++) b.rails.push({ x0: c.x0, x1: c.x1, y: z.y1 - (j * z.height) / n - railDrop(!!r.constructie) });
    }
  }
}

/* ------------------------------ clapeta ------------------------------ */
function placeFlap(b: Builder): void {
  const { r, H, G, W } = b;
  for (const p of r.panouri.filter(validRow)) {
    if (p.nume === 'Laterală') b.sides(p);
    else if (p.nume === 'Fund (jos)') b.bottom(p);
    else if (p.nume === 'Capac (sus)') b.top(p);
    else if (p.nume === 'Poliță') for (let i = 0; i < p.buc; i++) b.shelf(p, [0, W], G + ((H - 2 * G) * (i + 1)) / (p.buc + 1));
    else if (p.nume === 'Spate PFL') b.backPanel(p);
    else if (p.nume === 'Spate PAL (văzut)') b.backBoard(p);
    else if (p.nume === 'Front clapetă') {
      const d: DoorSlot = { index: 0, x0: b.gap / 2, x1: b.gap / 2 + p.l2, y0: b.gap / 2, y1: b.gap / 2 + p.l1, hinge: 'TOP' };
      b.doors = [d];
      b.door(p, d, 'FLAP');
    } else b.extras(p);
  }
}

/* ------------------------------ coltul in L ------------------------------
   Bratul 1 pe peretele din spate, bratul 2 pe peretele din dreapta, spre fata. Latura 2 inchide capatul bratului 2. */
function placeCorner(b: Builder): void {
  const { r, W, H, D, G } = b;
  const rows = r.panouri.filter(validRow);
  const back2 = rows.find((p) => p.nume === 'Spate PFL — perete 2');
  const B = back2 ? back2.l1 + (r.constructie?.spate ?? 4) : D + 100;
  b.issue('CORNER_TEMPLATE');
  b.lower('PARTIAL');
  if (W <= D + G || B <= D + G) { b.issue('CORNER_INVALID'); b.lower('CUT_ONLY'); }
  const setback = b.options.frontSetbackMm;
  /* in oferta foile au toata deschiderea bratului; montate, amandoua se opresc in coltul dinauntru al fronturilor, deci
     fiecare se taie mai ingusta cu distanta pana la corp + grosimea foii (raman 2 mm intre ele) */
  const leaf = (p: EngineRow) => Math.round(p.l2) - setback - b.thickness(p);
  const leaves = rows.filter((p) => p.nume.startsWith('Front bifold'));
  if (leaves.length === 2) b.issue('CORNER_DOORS_CUT', { first: leaf(leaves[0]), second: leaf(leaves[1]), billedFirst: Math.round(leaves[0].l2), billedSecond: Math.round(leaves[1].l2) });
  const [plinth1, plinth2] = PLINTH_ARMS.map((name) => rows.find((p) => p.nume === name));
  if (plinth1 && plinth2) b.issue('CORNER_PLINTH_CUT', { first: b.cornerPlinth(plinth1, 0), second: b.cornerPlinth(plinth2, 1), billedFirst: Math.round(plinth1.l1), billedSecond: Math.round(plinth2.l1) });
  for (const p of rows) {
    const t = b.thickness(p), l2 = Math.round(p.l2), l1 = Math.round(p.l1);
    const levels = (i: number) => G + ((H - 2 * G) * (i + 1)) / (p.buc + 1) - G / 2;
    switch (p.nume) {
      case 'Laterală':
        b.put(p, 'SIDE', { u: '-Y', v: '-Z', x: 0, y: 0, f: 0, position: 'LEFT' });
        if (p.buc > 1) b.put(p, 'SIDE', { u: '+Y', v: '+X', x: W - D, y: 0, f: -(B - D), position: 'ARM_2', flip: true });
        break;
      case 'Fund (jos) — piesa 1': b.put(p, 'BOTTOM', { u: '+X', v: '-Z', x: G, y: 0, f: 0, position: 'ARM_1' }); break;
      case 'Fund (jos) — piesa 2': b.put(p, 'BOTTOM', { u: '+Z', v: '+X', x: W - D, y: 0, f: -l1, position: 'ARM_2' }); break;
      case 'Capac (sus) — piesa 1': b.put(p, 'TOP', { u: '-X', v: '-Z', x: G, y: H - G, f: 0, position: 'ARM_1' }); break;
      case 'Capac (sus) — piesa 2': b.put(p, 'TOP', { u: '-Z', v: '+X', x: W - D, y: H - G, f: -l1, position: 'ARM_2' }); break;
      case 'Poliță — piesa 1': for (let i = 0; i < p.buc; i++) b.put(p, 'SHELF', { u: '-X', v: '-Z', x: G, y: levels(i), f: D - l2, position: 'ARM_1', approximate: true }); break;
      case 'Poliță — piesa 2': for (let i = 0; i < p.buc; i++) b.put(p, 'SHELF', { u: '-Z', v: '+X', x: W - l2, y: levels(i), f: -l1, position: 'ARM_2', approximate: true }); break;
      case 'Spate PFL — perete 1': b.put(p, 'BACK_PANEL', { u: '+X', v: '+Y', x: [0, W], y: [0, H], f: D, position: 'ARM_1' }); break;
      case 'Spate PFL — perete 2': b.put(p, 'BACK_PANEL', { u: '+Z', v: '+Y', x: W, y: [0, H], f: [-(B - D), D], position: 'ARM_2' }); break;
      case 'Front bifold — foaia 1': {
        const d: DoorSlot = { index: 0, x0: b.gap / 2, x1: b.gap / 2 + leaf(p), y0: b.gap / 2, y1: b.gap / 2 + l1, hinge: 'LEFT' };
        b.doors.push(d);
        b.door(p, d, 'DOOR', 'NONE', leaf(p));
        break;
      }
      case 'Front bifold — foaia 2': {
        const board = b.put(p, 'DOOR', { u: '+Y', v: '+Z', x: W - D - setback - t, y: b.gap / 2, f: -(l2 + b.gap / 2), position: 'ARM_2', door: 1, approximate: true, flip: true, width: leaf(p) });
        const first = b.motions.find((m) => m.key === 'door-0');
        if (first) first.boardKeys.push(board.key);
        break;
      }
      default: b.extras(p, B - D);
    }
  }
}

/* ------------------------------ biroul, cuierul, frontul de sine statator ------------------------------ */
function placeTable(b: Builder): void {
  const { r, W, H, D, G } = b;
  for (const p of r.panouri.filter(validRow)) {
    if (p.nume === 'Blat birou') b.put(p, 'TABLE_TOP', { u: '-X', v: '-Z', x: [0, W], y: H - G, f: [0, D] });
    else if (p.nume === 'Laterală (picior)') {
      b.put(p, 'TABLE_LEG', { u: '-Y', v: '-Z', x: 0, y: 0, f: [0, D], position: 'LEFT' });
      if (p.buc > 1) b.put(p, 'TABLE_LEG', { u: '+Y', v: '-Z', x: W - G, y: 0, f: [0, D], position: 'RIGHT', flip: true });
    } else if (p.nume === 'Traversă spate') b.put(p, 'TABLE_RAIL', { u: '+X', v: '+Y', x: [0, W], y: H - G - Math.round(p.l2), f: D - G, position: 'BACK' });
    else b.extras(p);
  }
}
function placePanels(b: Builder): void {
  b.issue('PANEL_CUT_ONLY');
  b.lower('CUT_ONLY');
  let y = 0;
  for (const p of b.r.panouri.filter(validRow)) {
    if (p.nume === 'Panou cuier') { b.put(p, 'COAT_PANEL', { u: '+Y', v: '-X', x: [0, b.W], y: 0, f: 0 }); continue; }
    if (p.nume === 'Front / panou' || /^Front \(\d+ suprapuse\)$/.test(p.nume)) {
      const kind: BoardKind = p.component === 'END_PANEL' ? 'END_PANEL' : p.component === 'FILLER' ? 'FILLER' : 'APPLIANCE_FRONT';
      for (let i = 0; i < p.buc; i++) { b.put(p, kind, { u: '+Y', v: '+X', x: [0, b.W], y, f: 0 }); y += Math.round(p.l1) + (b.options.construction?.fronts.gapMm ?? APPLIANCE_GAP_MM); }
      continue;
    }
    b.extras(p);
  }
}

/* ------------------------------ piesele fara corp (furniture.js) ------------------------------ */
const FURNITURE_NAMES = new Set([
  'Laterală pat', 'Capăt pat (picioare)', 'Tăblie', 'Capăt pat (cap)', 'Riglă sprijin somieră', 'Traversă centrală pat', 'Fund ladă pat', 'Front sertar pat',
  'Laterală cutie sertar pat', 'Față/spate cutie sertar pat', 'Fund sertar pat',
  'Blat masă', 'Ramă masă (lungă)', 'Ramă masă (scurtă)', 'Șezut bancă', 'Laterală bancă', 'Față / spate ladă bancă', 'Fund ladă bancă', 'Traversă bancă',
  'Poliță pantofi', 'Șezut taburet', 'Ramă taburet (lungă)', 'Ramă taburet (scurtă)', 'Ramă oglindă (verticală)', 'Ramă oglindă (orizontală)', 'Spate oglindă',
]);
function furnitureAxes(p: EngineRow, x: number, z: number, W: number): { u: AxisDir; v: AxisDir; flip?: boolean } {
  const left = x < W / 2;
  switch (p.ax) {
    case 'WD': return p.role === 'TOP' ? { u: '-X', v: '-Z' } : { u: '+X', v: '-Z' };
    case 'WH': return z >= 0 ? { u: '-X', v: '-Y' } : { u: '+X', v: '-Y' };
    case 'HD': return left ? { u: '-Y', v: '-Z' } : { u: '+Y', v: '-Z', flip: true };
    case 'DH': return left ? { u: '+Z', v: '-Y' } : { u: '-Z', v: '-Y', flip: true };
    default: return { u: '+Y', v: '-X' };
  }
}
function placeFurniture(b: Builder): void {
  const { r, W, D, G } = b;
  b.issue('FURNITURE_CUT_ONLY');
  b.lower('CUT_ONLY');
  const drawerAt = r.panouri.filter((p) => p.nume === 'Front sertar pat').flatMap((p) => p.at ?? []);
  let frontK = 0;
  for (const p of r.panouri.filter(validRow)) {
    if (!FURNITURE_NAMES.has(p.nume)) continue;
    if (p.at && p.at.length === p.buc) {
      for (const at of p.at) {
        const axes = furnitureAxes(p, at.x, at.z ?? 0, W);
        const t = b.thickness(p), n = cross(axes.u, axes.v);
        /* frontul sertarului sta pe fata din afara a laterale patului (in rezultat are doar latura, x = 0 sau x = W) */
        const x = p.nume === 'Front sertar pat' ? (at.x < W / 2 ? -t / 2 : W + t / 2) : at.x;
        const ext: Vec3 = [0, 0, 0];
        ext[axisIndex(axes.u)] = Math.round(p.l1); ext[axisIndex(axes.v)] = Math.round(p.l2); ext[axisIndex(n)] = t;
        const board = b.put(p, 'FURNITURE', { ...axes, x: x - ext[0] / 2, y: at.y - ext[1] / 2 - b.plinth, f: D / 2 - (at.z ?? 0) - ext[2] / 2, ...(p.nume === 'Front sertar pat' ? { drawer: frontK } : {}) });
        if (p.nume === 'Front sertar pat') {
          b.motions.push({ key: `drawer-${frontK}`, boardKeys: [board.key], type: 'SLIDE', travel: [at.x < W / 2 ? -400 : 400, 0, 0] });
          frontK++;
        }
      }
      continue;
    }
    /* cutiile sertarelor de pat: pe adancimea sertarului spre mijlocul patului, in dreptul frontului lor */
    for (let i = 0; i < p.buc; i++) {
      const per = Math.max(1, Math.round(p.buc / Math.max(1, drawerAt.length)));
      const at = drawerAt[Math.min(drawerAt.length - 1, Math.floor(i / per))] ?? { x: 0, y: 150, z: 0 };
      const leftBed = at.x < W / 2, z = at.z ?? 0, first = i % 2 === 0;
      const frontRow = r.panouri.find((q) => q.nume === 'Front sertar pat');
      const halfW = Math.max(100, (frontRow?.l1 ?? 600) - 30) / 2, y = 60;
      const drawer = Math.min(drawerAt.length - 1, Math.floor(i / per));
      const sideRow = r.panouri.find((q) => q.nume === 'Laterală cutie sertar pat');
      const L = Math.round(sideRow?.l1 ?? 500);
      /* ca la orice cutie din placi: laterale intre fata si spate */
      const xIn = leftBed ? G + 5 : W - G - 5 - L - 2 * G;
      let board: PlacedBoard;
      if (p.nume === 'Laterală cutie sertar pat') {
        board = b.put(p, 'FURNITURE', { u: '+X', v: '-Y', x: xIn + G, y, f: D / 2 - (z + (first ? halfW - G / 2 : -halfW + G / 2)) - G / 2, drawer, approximate: true });
      } else if (p.nume === 'Față/spate cutie sertar pat') {
        board = b.put(p, 'FURNITURE', { u: '+Z', v: '-Y', x: first ? xIn : xIn + G + L, y, f: D / 2 - z - Math.round(p.l1) / 2, drawer, approximate: true });
      } else board = b.put(p, 'FURNITURE', { u: '+Z', v: '+X', x: xIn + G, y: y - b.options.thinPanelMm, f: D / 2 - z - Math.round(p.l1) / 2, drawer, approximate: true });
      b.motions.find((m) => m.key === `drawer-${drawer}`)?.boardKeys.push(board.key);
    }
  }
}

const FURNITURE_SHAPES = new Set(['pat', 'masa_libera', 'banca', 'taburet', 'oglinda']);

export function assembleCabinet(result: EngineResult, extras: CabinetExtras = {}, options: AssemblyOptions = {}): CabinetAssembly {
  const k = result.constructie ? options.construction ?? null : null;
  const b = new Builder(result, {
    thinPanelMm: positive(options.thinPanelMm, 3), frontSetbackMm: Math.max(0, num(options.frontSetbackMm, k ? OWN_FRONT_SETBACK_MM : FRONT_SETBACK_MM)),
    rules: options.rules ?? (k ? START_PRODUCTION_RULES : DEFAULT_PRODUCTION_RULES), construction: k,
  }, extras);
  const shape = result.forma;
  if (shape === 'colt') placeCorner(b);
  else if (shape === 'clapeta') placeFlap(b);
  else if (shape === 'masa') placeTable(b);
  else if (shape === 'panou' || shape === 'front') placePanels(b);
  else if (FURNITURE_SHAPES.has(shape)) placeFurniture(b);
  else if (shape === 'produs') { /* produs cumparat: nicio placa */ b.lower('CUT_ONLY'); }
  else if (!isStandardCabinet(result)) placeZones(b, extras);
  else placeStandard(b, extras);
  return b.finish();
}
