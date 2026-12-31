/* Productie: lista pentru masina de cantuit (docs/23). Un rand de lucru = un fel de cant pe un material: intai cantul gros (clasa '2'),
   apoi cel subtire ('0.4'); grosimea lui adevarata, cand firma are regulile ei de constructie, e in `bandMm`. In el, piesele la fel (acelasi nume, aceeasi cota, acelasi cant pe aceleasi laturi) stau pe un singur rand.
   Placa e descrisa exact ca pe eticheta ei: cum sta pe masa cu fata numita in sus, deci lista, eticheta si desenul de gaurire
   nu se pot contrazice. Metrii sunt neti: fara pierderi, fara capete. Functii pure, nimic nu se schimba in model. */
import type { ConstructionRules } from '../v2/construction';
import { edgeWords, faceUpLabel } from './export/drawing';
import { bandSize, type DrawingLocale } from './export/drawing-texts';
import { firstPlacement, programPartEdges, type TableEdge } from './programs';
import type { ProductionRules } from './rules';
import type { BoardKind, EdgeBand, ProductionModel, ProductionPart } from './types';
import { blockedParts } from './validate';

type Band = Exclude<EdgeBand, ''>;
const EDGES = ['L1', 'L2', 'W1', 'W2'] as const;
const TABLE: TableEdge[] = ['BOTTOM', 'TOP', 'LEFT', 'RIGHT'];
/* latura L1 / L2 are lungimea piesei, W1 / W2 latimea ei; cote finite */
const sideOf = (p: Pick<ProductionPart, 'length' | 'width'>, e: (typeof EDGES)[number]): number => (e[0] === 'L' ? p.length : p.width);
const metres = (mm: number): number => Math.round(mm / 10) / 100;

/* placa cum sta pe masa la prima ei asezare; lx pe orizontala, ly pe verticala: proportia adevarata a desenului */
export interface EdgePicture {
  lx: number; ly: number;
  bands: Record<TableEdge, EdgeBand>;
  words: Partial<Record<TableEdge, string>>;     // „FAȚĂ”, „SUS”…; lipseste cand exemplarele se monteaza diferit
  faceUp: 'A' | 'B';
  up: string;                                    // „fața interioară”: fata care e in sus (se spune „… în sus”)
}
/* o latura cu cant, cu lungimea ei scrisa: la piesele aproape patrate desenul singur nu ajunge */
export interface EdgeSide { at: TableEdge; mm: number; band: Band; word: string | null; /** grosimea adevarata, doar cu regulile de constructie ale firmei */ bandMm?: number }
/* fara regulile firmei campul lipseste: clasa cantului e chiar grosimea lui */
const thickness = (band: Band, construction?: ConstructionRules | null): { bandMm?: number } => (construction ? { bandMm: bandSize(band, true, construction) as number } : {});

/** desenul cantului unei piese, acelasi cu cel de pe eticheta */
export function edgePicture(part: ProductionPart, files: ProductionRules['files'], drilled = true, locale: DrawingLocale = 'ro'): EdgePicture {
  const lies = firstPlacement(part, files, drilled), flat = lies.edges.BOTTOM[0] === 'L';
  return {
    lx: flat ? part.length : part.width, ly: flat ? part.width : part.length, bands: programPartEdges(lies, part.edges), words: edgeWords(part, lies, locale), faceUp: lies.faceUp, up: faceUpLabel(part, lies.faceUp, locale),
  };
}
/** laturile cu cant ale desenului, cea mai lunga intai */
export function edgeSides(picture: EdgePicture, construction?: ConstructionRules | null): EdgeSide[] {
  return TABLE.flatMap((at): EdgeSide[] => {
    const band = picture.bands[at];
    return band ? [{ at, mm: at === 'BOTTOM' || at === 'TOP' ? picture.lx : picture.ly, band, word: picture.words[at] ?? null, ...thickness(band, construction) }] : [];
  }).sort((a, b) => b.mm - a.mm);
}

export interface EdgeTotal {
  materialId: string | null;
  materialName: string;        // materialul PLACII; culoarea cantului nu e in date, deci „cant pentru PAL alb”, nu „cant alb”
  materialCode: string;
  thickness: number;
  band: Band;
  bandMm?: number;             // grosimea adevarata a cantului; doar cu regulile de constructie ale firmei
  metres: number;              // neti, pe cota finita
  edges: number;               // laturi de cantuit, cu tot cu bucatile
  pieces: number;
  codes: number;
  shortest: { mm: number; partId: string };      // cea mai scurta latura cantuita
  narrowest: { mm: number; partId: string };     // cea mai ingusta placa, masurata de la latura cantuita in jos
}
export interface EdgeRow {
  name: string;
  kind: BoardKind;
  length: number; width: number;                 // finite
  cutLength: number; cutWidth: number;           // cum vine placa de la fierastrau
  parts: { id: string; quantity: number }[];
  quantity: number;
  sides: EdgeSide[];                             // doar laturile cu cantul acestei liste
  others: EdgeSide[];                            // laturile aceleiasi placi cu celalalt cant (sunt in lista lor)
  picture: EdgePicture;                          // cuvintele sunt doar pe laturile cantuite; toate cele patru: `edgePicture`
}
export interface EdgeJob extends EdgeTotal { rows: EdgeRow[] }

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/* piesele cu cant, adunate pe (material, grosime, cant): intai cel gros, apoi in ordinea materialelor din proiect */
function groups(model: Pick<ProductionModel, 'parts' | 'materials'>, construction?: ConstructionRules | null): { total: EdgeTotal; parts: ProductionPart[] }[] {
  const rank = new Map(model.materials.map((m, i) => [m.id, i])), out = new Map<string, { total: EdgeTotal; parts: ProductionPart[]; mm: number }>();
  for (const p of model.parts) {
    for (const band of ['2', '0.4'] as const) {
      const own = EDGES.filter((e) => p.edges[e] === band);
      if (!own.length || p.quantity <= 0) continue;
      const key = JSON.stringify([p.materialId, p.materialName, p.thickness, band]);
      let g = out.get(key);
      if (!g) {
        g = { parts: [], mm: 0, total: { materialId: p.materialId, materialName: p.materialName, materialCode: p.materialCode, thickness: p.thickness, band, ...thickness(band, construction), metres: 0, edges: 0, pieces: 0, codes: 0, shortest: { mm: Infinity, partId: p.id }, narrowest: { mm: Infinity, partId: p.id } } };
        out.set(key, g);
      }
      const t = g.total;
      g.parts.push(p);
      t.codes += 1; t.pieces += p.quantity; t.edges += own.length * p.quantity;
      for (const e of own) {
        const side = sideOf(p, e), across = e[0] === 'L' ? p.width : p.length;
        g.mm += side * p.quantity;
        if (side < t.shortest.mm) t.shortest = { mm: side, partId: p.id };
        if (across < t.narrowest.mm) t.narrowest = { mm: across, partId: p.id };
      }
    }
  }
  const at = (t: EdgeTotal): number => (t.materialId !== null ? rank.get(t.materialId) : undefined) ?? model.materials.length;
  return [...out.values()].map(({ total, parts, mm }) => ({ total: { ...total, metres: metres(mm) }, parts }))
    .sort((a, b) => Number(a.total.band !== '2') - Number(b.total.band !== '2') || at(a.total) - at(b.total) || a.total.thickness - b.total.thickness || byText(a.total.materialName, b.total.materialName));
}

/** cati metri de cant, pe material, grosime si fel de cant (pentru comanda) */
export const edgeTotals = (model: Pick<ProductionModel, 'parts' | 'materials'>, construction?: ConstructionRules | null): EdgeTotal[] => groups(model, construction).map((g) => g.total);

/** lista de lucru la masina de cantuit; randurile sunt in ordinea latimii, ca piesele la fel de late sa vina una dupa alta */
export function edgeJobs(model: ProductionModel, files: ProductionRules['files'], locale: DrawingLocale = 'ro', construction?: ConstructionRules | null): EdgeJob[] {
  const wrong = blockedParts(model);
  return groups(model, construction).map(({ total, parts }) => {
    const rows = new Map<string, EdgeRow>();
    for (const p of parts) {
      const full = edgePicture(p, files, !wrong.has(p.id), locale);
      /* latura stanga si cea dreapta a corpului au „SUS” si „JOS” invers, dar la cant sunt la fel: raman doar cuvintele laturilor cantuite */
      const picture: EdgePicture = { ...full, words: Object.fromEntries(TABLE.flatMap((e) => (full.bands[e] && full.words[e] ? [[e, full.words[e]]] : []))) };
      const key = JSON.stringify([p.name, p.kind, p.length, p.width, p.cutLength, p.cutWidth, TABLE.map((e) => [picture.bands[e], picture.words[e] ?? '']), picture.lx, picture.up]);
      let row = rows.get(key);
      if (!row) {
        const sides = edgeSides(picture, construction);
        row = { name: p.name, kind: p.kind, length: p.length, width: p.width, cutLength: p.cutLength, cutWidth: p.cutWidth, parts: [], quantity: 0, sides: sides.filter((s) => s.band === total.band), others: sides.filter((s) => s.band !== total.band), picture };
        rows.set(key, row);
      }
      row.parts.push({ id: p.id, quantity: p.quantity });
      row.quantity += p.quantity;
    }
    /* sortarea e stabila: la cote egale ramane ordinea din proiect */
    return { ...total, rows: [...rows.values()].sort((a, b) => b.width - a.width || b.length - a.length) };
  });
}
