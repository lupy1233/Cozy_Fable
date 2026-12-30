/* Productie: lucrul la o placa, pregatit pentru cuvinte (docs/23) — ce gauri se dau, de la ce muchii se masoara, ce se intampla
   daca nu e atent omul, unde vine cant si ce burghie trebuie. Aici sunt doar coduri si cote; propozitiile sunt in
   export/work-texts.ts, aceleasi pe hartie si pe ecran.
   Nicio cota nu se masoara din nou: toate vin din programul placii (holeTable), acelasi din fisierele masinii si din desen. */
import { holeTable, mirrorPairOf, type HoleRow, type HoleTableFace } from './export/drawing';
import { isOwn } from './export/drawing-texts';
import { holeLines, type HoleLine } from './hole-lines';
import { faceSides, programsFor, type CncProgram, type TableEdge, type WorldSide } from './programs';
import type { ProductionRules } from './rules';
import type { EdgeBand, EdgeId, HolePurpose, ProductionModel, ProductionPart } from './types';

/* ------------------------------ gaurile unei placi ------------------------------ */
export const WORK_NOTES = [
  'STOP_COLLAR',      // gaura infundata care lasa cel mult 6 mm de placa
  'TRY_ON_SCRAP',     // cupele si burghiele de cel putin 26 mm (20 la piesele facute dupa regulile firmei: carcasele Ø20 si Ø25)
  'ONLY_THIS_PART',   // perechea in oglinda nu are gauri cu rostul acesta
  'SCRAP_UNDER',      // strapunsa
  'KEEP_SQUARE',      // in muchie
  'COUNTERSINK',      // tesirea capului de confirmat: lucru de mana, doar cand firma are regula
] as const;
export type WorkNoteKind = (typeof WORK_NOTES)[number];
/* valabile la orice gaura de felul lor: pe hartie se spun o singura data, la inceputul desenelor */
export const GENERAL_WORK_NOTES = ['SCRAP_UNDER', 'KEEP_SQUARE'] as const;
export type GeneralWorkNote = (typeof GENERAL_WORK_NOTES)[number];
export const isGeneralNote = (kind: WorkNoteKind): kind is GeneralWorkNote => (GENERAL_WORK_NOTES as readonly WorkNoteKind[]).includes(kind);
/* pe ce fata a placii, asa cum sta pe desen, intra capul surubului; BOTH = nu e aceeasi la toate gaurile randului */
export type HeadFace = 'UP' | 'DOWN' | 'BOTH';
export type WorkNote =
  | { kind: 'STOP_COLLAR'; /** cata placa ramane sub gaura, mm */ left: number }
  | { kind: 'ONLY_THIS_PART'; /** codul perechii in oglinda */ pair: string }
  | { kind: 'COUNTERSINK'; d: number; head: HeadFace; /** eurosurub, nu confirmat (vezi WorkStep.own) */ own?: true }
  | { kind: 'TRY_ON_SCRAP' | 'SCRAP_UNDER' | 'KEEP_SQUARE' };

/** un rand din tabelul gaurilor unui desen, gata de spus in cuvinte */
export interface WorkStep {
  /** programul („C1-05”, partea a doua „C1-05_2”) si semnul de pe desenul lui (A, B, C…) */
  program: string; side: 1 | 2; mark: string;
  purpose: HolePurpose; count: number; d: number; depth: number; through: boolean;
  /** de unde se da gaura pe desen; `edge` = ce muchie a corpului e aceea (doar la gaurile din muchie) */
  face: HoleTableFace; edge: WorldSide | null;
  /** piesa facuta dupa regulile firmei: alte cuvinte (eurosurub, diblul cupei) */
  own?: true;
  /** locasul iese prin capatul placii */
  open?: true;
  /** masina care da ambele fete dintr-o trecere: gaura e pe fata de dedesubt */
  below?: true;
  lines: HoleLine[];
  /** X se masoara de la muchia din stanga a desenului, Y de la cea de jos: ce muchii sunt in corp; null = exemplarele piesei
      stau diferit, deci muchia nu are un nume adevarat pentru toate */
  left: WorldSide | null; bottom: WorldSide | null;
  /** la gaurile din muchie: inaltimile de la fata de jos a placii si daca sunt la mijlocul grosimii; gol la cele de sus */
  heights: { mm: number; middle: boolean }[];
  notes: WorkNote[];
}

export const STOP_COLLAR_MM = 6;
export const TRY_ON_SCRAP_MM = 26;
const OWN_TRY_ON_SCRAP_MM = 20;
const EDGE_OF: Partial<Record<HoleTableFace, TableEdge>> = { STANGA: 'LEFT', DREAPTA: 'RIGHT', MUCHIE_JOS: 'BOTTOM', MUCHIE_SUS: 'TOP' };
const tidy = (x: number): number => Math.round(x * 100) / 100;

/** ce muchie a corpului sta pe fiecare latura a desenului; lipseste cand exemplarele piesei stau diferit (vezi edgeWords) */
export function tableSides(part: Pick<ProductionPart, 'frames'>, program: Pick<CncProgram, 'edges'>): Partial<Record<TableEdge, WorldSide>> {
  const sides = part.frames.map(faceSides), out: Partial<Record<TableEdge, WorldSide>> = {};
  for (const e of Object.keys(program.edges) as TableEdge[]) {
    const id = program.edges[e], first = sides[0]?.[id];
    if (first && sides.every((s) => s[id] === first)) out[e] = first;
  }
  return out;
}

/* capul confirmatului sta pe fata de unde a fost ceruta gaura; programul o strapunge din fata care e in sus */
function headFace(part: Pick<ProductionPart, 'ops'>, program: Pick<CncProgram, 'faceUp' | 'drills'>): HeadFace {
  const faces = new Set(part.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'CONFIRMAT_FACE' ? [o.face] : [])));
  return faces.size > 1 ? 'BOTH' : faces.has(program.faceUp) ? 'UP' : 'DOWN';
}

type WorkRules = Pick<ProductionRules, 'files' | 'hand'>;

/** randurile unui program, in ordinea tabelului de pe desen */
export function programWork(part: ProductionPart, program: CncProgram, model: Pick<ProductionModel, 'parts'>, rules: Pick<WorkRules, 'hand'>): WorkStep[] {
  const at = tableSides(part, program), pair = mirrorPairOf(model, part), countersink = rules.hand?.countersinkMm, own = isOwn(part);
  const opens = (row: HoleRow): boolean => part.ops.some((o) => o.kind === 'HOLE' && !!o.open && o.purpose === row.purpose);
  const notesOf = (row: HoleRow): WorkNote[] => {
    const notes: WorkNote[] = [], left = tidy(program.lz - row.depth), inEdge = row.face !== 'SUS';
    if (!inEdge && !row.through && left <= STOP_COLLAR_MM) notes.push({ kind: 'STOP_COLLAR', left });
    if (row.purpose === 'HINGE_CUP' || row.d >= (own ? OWN_TRY_ON_SCRAP_MM : TRY_ON_SCRAP_MM)) notes.push({ kind: 'TRY_ON_SCRAP' });
    if (pair && !pair.ops.some((o) => o.kind === 'HOLE' && o.purpose === row.purpose)) notes.push({ kind: 'ONLY_THIS_PART', pair: pair.id });
    if (row.through) notes.push({ kind: 'SCRAP_UNDER' });
    if (inEdge) notes.push({ kind: 'KEEP_SQUARE' });
    if (typeof countersink === 'number' && row.purpose === 'CONFIRMAT_FACE') notes.push({ kind: 'COUNTERSINK', d: countersink, head: headFace(part, program), ...(own ? { own: true as const } : {}) });
    return notes;
  };
  return holeTable(program).map((row): WorkStep => {
    const edge = EDGE_OF[row.face], lines = holeLines(row);
    return {
      program: program.name, side: program.side, mark: row.mark, purpose: row.purpose, count: row.points.length, d: row.d, depth: row.depth, through: row.through,
      ...(own ? { own: true as const } : {}), ...(opens(row) ? { open: true as const } : {}), ...(row.below ? { below: true as const } : {}),
      face: row.face, edge: edge ? at[edge] ?? null : null, lines, left: at.LEFT ?? null, bottom: at.BOTTOM ?? null,
      heights: edge ? [...new Set(lines.flatMap((l) => l.at))].sort((a, b) => a - b).map((mm) => ({ mm, middle: Math.abs(mm - program.lz / 2) < 0.05 })) : [],
      notes: notesOf(row),
    };
  });
}

/** toate gaurile unei piese, program cu program: aceleasi randuri, aceleasi cote si aceleasi semne ca pe desenele ei */
export function workSteps(part: ProductionPart, model: Pick<ProductionModel, 'parts'>, rules: WorkRules): WorkStep[] {
  return programsFor(part, rules.files).flatMap((program) => programWork(part, program, model, rules));
}

/* ------------------------------ cantul ------------------------------ */
/** un fel de cant al piesei si laturile lui; `side` = numele laturii in corp, null cand exemplarele piesei stau diferit */
export interface BandWork { band: Exclude<EdgeBand, ''>; around: boolean; edges: { edge: EdgeId; side: WorldSide | null; mm: number }[] }
const EDGES: EdgeId[] = ['L1', 'L2', 'W1', 'W2'];
const SIDE_ORDER: WorldSide[] = ['FRONT', 'BACK', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT'];

/** pe ce laturi vine cant si de ce grosime: intai cel gros. `around` = toate patru laturile au acelasi cant */
export function bandWords(part: Pick<ProductionPart, 'edges' | 'frames' | 'length' | 'width'>): BandWork[] {
  const sides = part.frames.map(faceSides), order = (s: WorldSide | null) => (s ? SIDE_ORDER.indexOf(s) : SIDE_ORDER.length);
  const nameOf = (e: EdgeId): WorldSide | null => { const first = sides[0]?.[e]; return first && sides.every((s) => s[e] === first) ? first : null; };
  return (['2', '0.4'] as const).flatMap((band): BandWork[] => {
    const own = EDGES.filter((e) => part.edges[e] === band);
    if (!own.length) return [];
    const edges = own.map((edge) => ({ edge, side: nameOf(edge), mm: edge[0] === 'L' ? part.length : part.width })).sort((a, b) => order(a.side) - order(b.side));
    return [{ band, around: own.length === EDGES.length, edges }];
  });
}

/* ------------------------------ burghiele ------------------------------ */
/** un burghiu de pregatit: cate gauri face in tot proiectul (cu toate bucatile), cat de adanc si pentru ce */
export interface DrillBit { d: number; where: 'FACE' | 'EDGE'; through: boolean; /** cea mai adanca, mm; la strapunse: placa cea mai groasa */ depth: number; holes: number; purposes: HolePurpose[]; /** face gauri in piese facute dupa regulile firmei: alte cuvinte */ own?: true }

/** burghiele proiectului, din programe: suma gaurilor lor e numarul de gauri de pe prima fisa */
export function drillBits(model: Pick<ProductionModel, 'parts'>, files?: ProductionRules['files']): DrillBit[] {
  const bits = new Map<string, DrillBit>();
  /* o piesa cu cote gresite, fara program, nu opreste lista */
  const rowsOf = (part: ProductionPart): HoleRow[] => { try { return programsFor(part, files).flatMap(holeTable); } catch { return []; } };
  for (const part of model.parts) for (const row of rowsOf(part)) {
    const where = row.face === 'SUS' ? 'FACE' : 'EDGE', key = `${where}|${row.d}|${row.through}`, bit = bits.get(key), holes = row.points.length * part.quantity;
    if (!bit) bits.set(key, { d: row.d, where, through: row.through, depth: row.depth, holes, purposes: [row.purpose], ...(isOwn(part) ? { own: true as const } : {}) });
    else { bit.depth = Math.max(bit.depth, row.depth); bit.holes += holes; if (!bit.purposes.includes(row.purpose)) bit.purposes.push(row.purpose); }
  }
  return [...bits.values()].sort((a, b) => Number(a.where === 'EDGE') - Number(b.where === 'EDGE') || a.d - b.d || Number(a.through) - Number(b.through));
}
