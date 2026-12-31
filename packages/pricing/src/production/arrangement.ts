/* Productie: unde stau pe verticala usile, sertarele, politele, nisa si despartitoarele unui corp fara zone.
   Motorul da numarul si cotele pieselor; locul lor pe inaltime e regula de aici (o singura sursa, folosita si de desenul din
   ofertare — layout.ts), ca imaginea aprobata de client si gaurile sa fie acelasi corp.

   Regulile (practica din textele motorului): la corpurile joase cu sertar si usi, sertarul sta DEASUPRA usilor, iar
   despartitorul scurt sta pe fund, sub randul de sertare; la dulapuri (peste 1200 mm) sertarele stau jos. La coloana de cuptor:
   sertarul jos, apoi usa de jos, nisa, usa de sus. La coloana de frigider nisa porneste de la fund. inaltimeUsi = doar
   partea de jos are usi. La corpul facut dupa regulile firmei locul nisei vine din motor (`constructie.nisa`), iar usile suprapuse pot
   avea inaltimi diferite. Cote: x de la latura stanga, y de la fundul carcasei, mm. */
import type { DoorSlot, DrawerSlot, HingeSide, RailSlot } from './types';
import { positive, validRow, type CabinetExtras, type EngineResult, type EngineRow } from './engine-result';

export const FRONT_GAP_MM = 4;
/* rostul intreg dintre doua fronturi: al firmei, cand corpul e facut dupa regulile ei de constructie */
export const frontGap = (r: Pick<EngineResult, 'constructie'>): number => positive(r.constructie?.rost, FRONT_GAP_MM);
/* marginea din stanga a frontului k din n, pe toata latimea. Cu regulile firmei latimea e rotunjita in jos: primul si ultimul stau la
   jumatate de rost de margine, iar ce ramane mareste rosturile dintre ele */
export const frontStart = (r: Pick<EngineResult, 'constructie' | 'W'>, k: number, n: number, width: number): number => {
  const gap = frontGap(r);
  return r.constructie && n > 1 ? gap / 2 + (k * (r.W - gap - width)) / (n - 1) : (k * r.W) / n + gap / 2;
};
/* sub inaltimea asta un corp e „jos”: sertarul sta deasupra usilor (aceeasi limita ca muchia de sus vizibila din motor) */
export const LOW_CABINET_MM = 1200;
/* numarul regulilor de aici; se scrie in fotografia versiunii la inghetare. O schimbare care muta usi, sertare sau balamale
   cere numar nou si pastreaza regulile vechi pentru versiunile lor (1 = desenul de dinainte de docs/23, `legacyArrangement`) */
export const ARRANGEMENT_VERSION = 2;
/* de la polita la axul barei. Cu regulile firmei raman 50 liberi pana la bara, care are 30; la fel, polita de deasupra ei are numarul firmei */
export const railDrop = (own: boolean): number => (own ? 50 + 30 / 2 : 60);
const hangingTopShelf = (own: boolean): number => (own ? 400 : 300);
const HANGING_LOW_SHELF_STEP_MM = 320;
const MIN_SHELF_ROOM_MM = 60;          // sub atat spatiu liber o polita nu mai are loc (nici de pus, nici de folosit)

/* formele care nu trec prin asezarea standard (au regulile lor in assembly.ts / layout.ts) */
const OWN_SHAPES = new Set(['colt', 'clapeta', 'masa', 'panou', 'front', 'pat', 'masa_libera', 'banca', 'taburet', 'oglinda', 'produs']);
export const isStandardCabinet = (r: { forma: string; zone?: { ok: boolean } | null }): boolean => !OWN_SHAPES.has(r.forma) && !r.zone?.ok;

export interface ArrangementIssue { code: string; params?: Record<string, string | number> }

export interface Arrangement {
  columns: { x0: number; x1: number }[];
  doors: DoorSlot[];
  drawers: DrawerSlot[];
  niche: { y0: number; y1: number } | null;
  /* fata de jos a fiecarei polite fixe de nisa, in ordinea bucatilor */
  fixedShelves: number[];
  /* centrul politelor mobile, pe fiecare compartiment (aceleasi inaltimi in toate); si al celor fixe ale corpului inalt */
  shelfCentres: number[];
  fixedCentres: number[];
  dividerY0: number;
  rails: RailSlot[];
  sliding: 'NONE' | 'INSET' | 'OVERLAY';
  stackedDoors: boolean;
  issues: ArrangementIssue[];
}

export const isDoorRow = (p: EngineRow): boolean => /^Ușă/.test(p.nume);
export const isDrawerFrontRow = (p: EngineRow): boolean => /^Front sertar/.test(p.nume) && p.component === 'DRAWER_FRONT';
export const isFixedNicheRow = (p: EngineRow): boolean => p.nume === 'Poliță fixă nișă';
export const isDividerRow = (p: EngineRow): boolean => p.nume === 'Despărțitor vertical (median)';
export const isShelfRow = (p: EngineRow): boolean => /^Poliță( \(\d+ pe compartiment\))?$/.test(p.nume);
/* polita prinsa in laterale, a corpului inalt facut dupa regulile firmei */
export const isFixedShelfRow = (p: EngineRow): boolean => /^Poliță fixă( \(\d+ pe compartiment\))?$/.test(p.nume);
const count = (rows: EngineRow[]) => rows.reduce((s, p) => s + p.buc, 0);

/* cat loc trebuie lasat liber pe inaltime peste cota cutiei pe glisiere cu bile */
export const BALL_BOX_FREE_MM = 8;
/* locul cutiei unui sertar pe inaltime: intre placile orizontale [jos, sus] din dreptul lui */
export function drawerRoom(s: Pick<DrawerSlot, 'y0' | 'y1'>, boards: readonly (readonly [number, number])[]): [number, number] {
  let lo = s.y0, hi = s.y1;
  for (const [y0, y1] of boards) if ((y0 + y1) / 2 < (s.y0 + s.y1) / 2) lo = Math.max(lo, Math.min(y1, s.y1)); else hi = Math.min(hi, Math.max(y0, s.y0));
  return [lo, hi];
}

/* usile glisante ÄDOOR stau intre fund si capac si se suprapun cu o grosime; setul generic se aplica pe corp */
export function slidingMode(r: EngineResult, row: EngineRow | undefined, doors: number): 'NONE' | 'INSET' | 'OVERLAY' {
  if (r.deschidere !== 'glisante' || !row) return 'NONE';
  const G = positive(r.grosime, 18);
  /* cu regulile firmei cota e rotunjita in jos, deci poate fi cu aproape 1 mm mai mica */
  return Math.abs(row.l2 - (r.W - 2 * G + G * (doors - 1)) / doors) < (r.constructie ? 1.01 : 0.51) ? 'INSET' : 'OVERLAY';
}

/* partea balamalelor: perechi pe compartiment; o usa pe compartiment se deschide spre marginea corpului */
export function defaultHinge(index: number, doors: number, columns: number): 'LEFT' | 'RIGHT' {
  if (doors === 1) return 'LEFT';
  if (columns > 1 && doors === columns) return index < doors / 2 ? 'LEFT' : 'RIGHT';
  if (doors === 3 && columns === 1) return index === 2 ? 'RIGHT' : 'LEFT';
  return index % 2 === 0 ? 'LEFT' : 'RIGHT';
}

/* balamalele au nevoie de o placa verticala sub muchia usii: latura, sau un despartitor pe care usa il acopera */
function hingeSide(preferred: 'LEFT' | 'RIGHT', x0: number, x1: number, columns: { x0: number; x1: number }[], G: number): 'LEFT' | 'RIGHT' {
  const on = { LEFT: columns.some((c) => c.x0 - x0 >= 1 && c.x0 - x0 <= G + 6), RIGHT: columns.some((c) => x1 - c.x1 >= 1 && x1 - c.x1 <= G + 6) };
  const other = preferred === 'LEFT' ? 'RIGHT' : 'LEFT';
  return on[preferred] || !on[other] ? preferred : other;
}

/* n polite egal distantate in intervalele libere: fiecare polita merge in intervalul cu golul cel mai mare */
function spreadShelves(intervals: [number, number][], n: number, G: number): number[] {
  const usable = intervals.filter(([a, b]) => b - a > 2 * G);
  if (!usable.length || n <= 0) return [];
  const counts = usable.map(() => 0);
  const gap = (i: number, k: number) => (usable[i][1] - usable[i][0] - k * G) / (k + 1);
  for (let s = 0; s < n; s++) {
    let best = 0;
    for (let i = 1; i < usable.length; i++) if (gap(i, counts[i]) > gap(best, counts[best]) + 0.01) best = i;
    counts[best] += 1;
  }
  const out: number[] = [];
  usable.forEach(([a], i) => {
    const g = gap(i, counts[i]);
    for (let k = 1; k <= counts[i]; k++) out.push(a + k * g + (k - 0.5) * G);
  });
  return out.sort((x, y) => x - y);
}

/* cel mai mic spatiu liber dintre polite, sau dintre o polita si marginea intervalului ei; negativ = se calca */
function tightestRoom(intervals: [number, number][], centres: number[], G: number): number {
  let out = Infinity;
  for (const [a, b] of intervals) {
    const own = centres.filter((c) => c > a && c < b);
    if (own.length) out = Math.min(out, own[0] - G / 2 - a, b - own[own.length - 1] - G / 2, ...own.slice(1).map((c, i) => c - own[i] - G));
  }
  return out;
}

export function arrangeStandard(r: EngineResult, extras: CabinetExtras = {}): Arrangement {
  const { W, H } = r;
  const G = positive(r.grosime, 18), gap = frontGap(r);
  const nc = Math.max(1, Math.round(r.compartimente || 1));
  const wInt = (W - 2 * G - (nc - 1) * G) / nc;
  const columns = Array.from({ length: nc }, (_, i) => ({ x0: G + i * (wInt + G), x1: G + i * (wInt + G) + wInt }));
  const issues: ArrangementIssue[] = [];
  const rows = r.panouri.filter((p) => validRow(p) && !p.at);
  const doorRows = rows.filter(isDoorRow), drawerRows = rows.filter(isDrawerFrontRow);
  const U = count(doorRows), S = count(drawerRows);
  const stacked = U > 0 && (doorRows.some((p) => /suprapuse/.test(p.nume)) || (U === 1 && r.optiuni.usiStivuite === true));
  const sliding = slidingMode(r, doorRows[0], U);
  const hDoor = doorRows[0]?.l1 ?? 0, doorSlots = doorRows.flatMap((p) => Array.from({ length: p.buc }, () => p.l1 + gap));
  const doorZone = !U ? 0 : stacked ? U * (hDoor + gap) : sliding === 'INSET' ? hDoor + 2 * G : hDoor + gap;
  const drawerCols = S ? Math.max(1, Number(/\((\d+) coloane\)/.exec(drawerRows[0].nume)?.[1] ?? 1)) : 1;
  const drawerSlots: number[] = [];
  for (const p of drawerRows) for (let i = 0; i < p.buc; i++) drawerSlots.push(p.l1 + gap);
  const colHeights = new Array<number>(drawerCols).fill(0);
  drawerSlots.forEach((h, k) => { colHeights[k % drawerCols] += h; });
  const drawerZone = Math.max(0, ...colHeights);

  /* ---- randurile pe verticala ---- */
  const nisa = Math.max(0, Number(r.optiuni.nisa) || 0);
  const nrFixed = count(rows.filter(isFixedNicheRow));
  let niche: Arrangement['niche'] = null;
  const fixedShelves: number[] = [];
  let drawersY0 = 0, lowerY0 = 0, upperY0 = 0, upperCount = 0;
  const intervals: [number, number][] = [];
  const own = r.constructie?.nisa, fridge = !own && nisa > 0 && nrFixed === 1 && H > 1500;
  /* locul usilor suprapuse, cand nisa vine din motor: cele de deasupra ei coboara de la capatul corpului, celelalte de la nisa */
  const stackedY: number[] = [];
  if (nisa > 0 && nrFixed > 0) {
    if (own) {
      niche = { y0: own.y0, y1: own.y1 };
      upperCount = stacked ? Math.min(own.usi, U) : 0;
      lowerY0 = drawerZone;
      if (upperCount) doorSlots.reduce((top, h, i) => { const y = (i === upperCount ? own.usiJos ?? own.y0 : top) - h; stackedY.push(y); return y; }, H);
      fixedShelves.push(own.y0 - G);
      if (nrFixed > 1) fixedShelves.push(own.y1);
      if (own.y0 - G < G - 0.5) issues.push({ code: 'NICHE_AT_BOTTOM' });
      intervals.push([Math.max(G, drawerZone), own.y0 - G]);
      if (nrFixed > 1) intervals.push([own.y1 + G, H - G]);
    } else if (fridge) {
      /* nisa libera = exact cota ceruta, masurata de pe placa de jos */
      niche = { y0: G, y1: G + nisa };
      fixedShelves.push(niche.y1);
      drawersY0 = nisa;
      lowerY0 = nisa + drawerZone;
      intervals.push([Math.max(niche.y1 + G, lowerY0), H - G]);
      if (S > 0) issues.push({ code: 'NICHE_WITH_DRAWERS' });
    } else {
      upperCount = stacked && (U > 1 || S > 0) ? 1 : 0;
      const upperZone = upperCount * (hDoor + gap);
      const y1 = H - upperZone, y0 = y1 - nisa;
      niche = { y0, y1 };
      lowerY0 = drawerZone;
      upperY0 = y1;
      fixedShelves.push(y0 - G);
      if (nrFixed > 1) fixedShelves.push(y1);
      if (nrFixed > 1 && y1 + G > H - G + 0.5) { fixedShelves[1] = H - 2 * G; issues.push({ code: 'NICHE_AT_TOP' }); }
      if (y0 - G < G - 0.5) issues.push({ code: 'NICHE_AT_BOTTOM' });
      intervals.push([Math.max(G, drawerZone), y0 - G]);
      if (nrFixed > 1) intervals.push([y1 + G, H - G]);
    }
  } else {
    const onTop = U > 0 && S > 0 && !r.suspendat && (extras.production?.drawersAt ? extras.production.drawersAt === 'TOP' : H <= LOW_CABINET_MM && !extras.legacyArrangement);
    if (onTop) {
      lowerY0 = 0;
      drawersY0 = doorZone;
      intervals.push([G, doorZone]);
      if (doorZone + drawerZone < H - 1) intervals.push([doorZone + drawerZone, H - G]);
    } else {
      drawersY0 = 0;
      lowerY0 = drawerZone;
      intervals.push([Math.max(G, drawerZone), H - G]);
    }
  }

  /* ---- usile ---- */
  const doors: DoorSlot[] = [];
  let k = 0;
  /* suprapuse: prima usa e cea de sus (DOOR_UPPER); restul, de sus in jos, sub ea sau sub nisa */
  const lowerCount = stacked ? U - upperCount : 0;
  for (const p of doorRows) {
    for (let i = 0; i < p.buc; i++, k++) {
      const hinge: HingeSide | null = sliding !== 'NONE' ? null : (extras.production?.hinges?.[k] ?? (extras.legacyArrangement ? (k % 2 === 0 ? 'LEFT' : 'RIGHT') : stacked ? 'LEFT' : defaultHinge(k, U, nc)));
      if (stacked) {
        const slot = hDoor + gap;
        const y = stackedY[k] ?? (k < upperCount ? upperY0 : lowerY0 + (lowerCount - 1 - (k - upperCount)) * slot);
        doors.push({ index: k, x0: gap / 2, x1: gap / 2 + p.l2, y0: y + gap / 2, y1: y + gap / 2 + p.l1, hinge });
      } else if (sliding === 'INSET') {
        const x0 = G + k * (p.l2 - G);
        doors.push({ index: k, x0, x1: x0 + p.l2, y0: lowerY0 + G, y1: lowerY0 + G + p.l1, hinge });
      } else {
        const x0 = frontStart(r, k, U, p.l2);
        const chosen = extras.production?.hinges?.[k];
        const side = hinge === null || chosen ? hinge : hingeSide(hinge as 'LEFT' | 'RIGHT', x0, x0 + p.l2, columns, G);
        doors.push({ index: k, x0, x1: x0 + p.l2, y0: lowerY0 + gap / 2, y1: lowerY0 + gap / 2 + p.l1, hinge: side });
      }
    }
  }
  /* ---- sertarele: de jos in sus, pe coloane ---- */
  const drawers: DrawerSlot[] = [];
  const cursor = new Array<number>(drawerCols).fill(drawersY0);
  const system = r.optiuni.tipSertar === 'tandembox' ? 'BOX_SYSTEM' : 'BALL_SLIDE';
  drawerSlots.forEach((h, i) => {
    const c = i % drawerCols;
    const inner = drawerCols > 1 ? columns[c] : { x0: G, x1: W - G };
    drawers.push({ index: i, column: c, y0: cursor[c], y1: cursor[c] + h, innerX0: inner.x0, innerX1: inner.x1, system });
    cursor[c] += h;
  });

  /* ---- despartitoarele: pe toata inaltimea sau scurte, langa randul de sertare pe toata latimea ---- */
  const divider = rows.find(isDividerRow);
  let dividerY0 = G;
  if (divider && divider.l1 < H - 2 * G - 1) {
    dividerY0 = drawersY0 > 0 ? G : H - G - divider.l1;
    issues.push({ code: 'SHORT_DIVIDER', params: { free: drawersY0 > 0 ? 'TOP' : 'BOTTOM' } });
  }

  /* ---- politele si bara ---- */
  const nFixedOwn = Math.round(count(rows.filter(isFixedShelfRow)) / nc), nShelves = Math.round(count(rows.filter(isShelfRow)) / nc) + nFixedOwn;
  const rails: RailSlot[] = [];
  let shelfCentres: number[];
  const tallest = intervals.reduce<[number, number] | null>((m, iv) => (!m || iv[1] - iv[0] > m[1] - m[0] ? iv : m), null);
  if (extras.bara && tallest && tallest[1] - tallest[0] >= 900) {
    /* bara sub polita de sus; restul politelor jos (incaltaminte), ca hainele sa atarne */
    const [lo, hi] = tallest;
    shelfCentres = [];
    if (nShelves > 0) {
      const top = hi - hangingTopShelf(!!r.constructie) - G / 2;
      for (let s = 1; s < nShelves; s++) shelfCentres.push(lo + s * HANGING_LOW_SHELF_STEP_MM + G / 2);
      shelfCentres.push(top);
      if (nShelves > 2 && shelfCentres[nShelves - 2] > top - 700) shelfCentres = spreadShelves(intervals, nShelves, G);
    }
    const under = shelfCentres.length ? shelfCentres[shelfCentres.length - 1] - G / 2 : hi;
    for (const c of columns) rails.push({ x0: c.x0, x1: c.x1, y: under - railDrop(!!r.constructie) });
  } else {
    shelfCentres = spreadShelves(intervals, nShelves, G);
    if (extras.bara && tallest) for (const c of columns) rails.push({ x0: c.x0, x1: c.x1, y: tallest[1] - railDrop(!!r.constructie) });
  }
  const room = shelfCentres.length < nShelves ? 0 : tightestRoom(intervals, shelfCentres, G);
  if (room < MIN_SHELF_ROOM_MM) issues.push({ code: 'SHELVES_NO_ROOM', params: { n: nShelves, gap: Math.max(0, Math.floor(room)) } });
  if (shelfCentres.length < nShelves) shelfCentres = spreadShelves([[G, H - G]], nShelves, G);
  /* corp mai scund decat o polita cu loc: tot primesc un loc, ca desenul si fisierele sa nu primeasca o cota fara valoare */
  if (shelfCentres.length < nShelves) shelfCentres = Array.from({ length: nShelves }, (_, k) => (H * (k + 1)) / (nShelves + 1));

  /* care sunt fixe: cea de deasupra barei, apoi cele mai apropiate de mijlocul celui mai inalt gol (la egalitate, cea de jos) */
  let fixedCentres: number[] = [];
  if (nFixedOwn > 0 && tallest) {
    const middle = (tallest[0] + tallest[1]) / 2, far = (c: number) => Math.round(Math.abs(c - middle));
    const order = [...shelfCentres].sort((a, b) => far(a) - far(b) || a - b), above = rails.length ? shelfCentres[shelfCentres.length - 1] : null;
    fixedCentres = (above === null ? order : [above, ...order.filter((c) => c !== above)]).slice(0, nFixedOwn).sort((a, b) => a - b);
    shelfCentres = shelfCentres.filter((c) => !fixedCentres.includes(c));
  }
  return { columns, doors, drawers, niche, fixedShelves, shelfCentres, fixedCentres, dividerY0, rails, sliding, stackedDoors: stacked, issues };
}
