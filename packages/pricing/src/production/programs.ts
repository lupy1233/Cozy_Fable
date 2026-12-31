/* Productie: programul de prelucrare al unei piese, independent de masina. O singura trecere din coordonatele placii in cele
   ale mesei; toate formatele (MPR, CIX, XXL, TCN, KDT, DXF) si desenele pleaca de aici, ca sa nu existe doua reguli de
   oglindire. Placa oglindita e greseala cea mai scumpa: trecerea e mereu o rotatie (determinant +1), verificata in teste.

   Sistemul programului: placa vazuta de SUS, originea in coltul din stanga jos, X spre dreapta (latura lunga), Y in sus,
   adancimile pozitive in jos de la fata de sus, z-ul gaurilor laterale de la fata de JOS a placii. */
import { START_MACHINE_RULES } from './export-rules';
import { clean, faceNormal } from './geometry';
import type { ProductionRules } from './rules';
import type { AxisDir, BoardKind, EdgeBands, EdgeId, FaceId, HoleOp, HolePurpose, GrooveOp, PartFrame, ProductionPart } from './types';

export type TableEdge = 'LEFT' | 'RIGHT' | 'BOTTOM' | 'TOP';
/* `below` = gaura de pe fata de jos (masina care face ambele fete dintr-o trecere); adancimea se masoara de la fata de jos.
   `open` = locas care iese intentionat prin capatul placii (Rafix la polita fixa): centrul lui e pe placa */
export interface VerticalDrill { x: number; y: number; d: number; depth: number; through: boolean; purpose: HolePurpose; jointId?: string; below?: true; open?: true }
export interface SideDrill { edge: TableEdge; x: number; y: number; z: number; d: number; depth: number; purpose: HolePurpose; jointId?: string }
export interface ProgramGroove { x0: number; y0: number; x1: number; y1: number; width: number; depth: number; purpose: GrooveOp['purpose']; below?: true }

export interface CncProgram {
  partId: string;
  /* numele fisierului, fara extensie: „C1-05”, partea a doua „C1-05_2” */
  name: string;
  side: 1 | 2;
  sides: 1 | 2;                                // cate programe are piesa
  faceUp: 'A' | 'B';
  lx: number; ly: number; lz: number;
  /* true = latimea piesei sta pe X: piesele mai scurte decat late, in afara de montantul de la `lieOf` */
  rotated: boolean;
  /* cum se intoarce placa dupa partea 1: SHORT = peste latura scurta (x se inverseaza), LONG = peste cea lunga */
  flip: 'SHORT' | 'LONG' | null;
  /* care muchie a piesei sta pe fiecare latura a mesei */
  edges: Record<TableEdge, EdgeId>;
  drills: VerticalDrill[];
  sideDrills: SideDrill[];
  grooves: ProgramGroove[];
}

export interface ProgramOptions {
  flipAxis?: ProductionRules['files']['flipAxis'];
  programSize?: ProductionRules['files']['programSize'];
  /* masina da ambele fete dintr-o trecere: un singur program, iar gaurile celeilalte fete sunt `below`. Placa e vazuta dinspre interior
     (fata A sus), in afara de fata si spatele cutiei de sertar; cum sta pe masa spune `lieOf` */
  onePass?: boolean;
  /* cat de scurta poate fi latura de pe X; lipsa = limita de pornire. Conteaza doar la onePass, la montantul mai lat decat inalt */
  minLengthMm?: number;
}

const BAND_MM = 2;                              // doar cantul gros schimba cota de taiere, ca in lista de debitare
/* cu cat e placa taiata mai mica pe o muchie; cu regulile firmei o spune piesa (grosimea cantului minus frezarea) */
const bandOf = (part: Pick<ProductionPart, 'edges' | 'trims'>, k: EdgeId): number => part.trims?.[k] ?? (part.edges[k] === '2' ? BAND_MM : 0);

/* trecerea (u, v) → (x, y) pentru fata de sus data; pastreaza orientarea (nu oglindeste) */
interface Placement { rotated: boolean; up: 'A' | 'B'; mirrorX: boolean; mirrorY: boolean }
/* `up` = fata de sus cand masina da ambele fete dintr-o trecere */
interface Lie { rotated: boolean; halfTurn: boolean; up: 'A' | 'B' }
function placementFor({ rotated, halfTurn }: Lie, up: 'A' | 'B', flip: 'SHORT' | 'LONG'): Placement {
  /* fata A in sus: x = u, y = v; rotita: x = v, y = L − u; ambele axe deodata = jumatate de tura, nu oglinda. Fata B in sus = placa intoarsa
     peste latura aleasa */
  if (up === 'A') return { rotated, up, mirrorX: halfTurn, mirrorY: halfTurn };
  return { rotated, up, mirrorX: flip === 'SHORT', mirrorY: flip === 'LONG' };
}
function mapPoint(p: Placement, L: number, W: number, u: number, v: number): [number, number] {
  const lx = p.rotated ? W : L, ly = p.rotated ? L : W;
  let x = p.rotated ? v : u, y = p.rotated ? L - u : v;
  if (p.mirrorX) x = lx - x;
  if (p.mirrorY) y = ly - y;
  return [x, y];
}
/* muchia piesei de pe fiecare latura a mesei */
function edgesFor(p: Placement): Record<TableEdge, EdgeId> {
  const e: Record<TableEdge, EdgeId> = p.rotated
    ? { LEFT: 'L1', RIGHT: 'L2', BOTTOM: 'W2', TOP: 'W1' }
    : { LEFT: 'W1', RIGHT: 'W2', BOTTOM: 'L1', TOP: 'L2' };
  if (p.mirrorX) { const t = e.LEFT; e.LEFT = e.RIGHT; e.RIGHT = t; }
  if (p.mirrorY) { const t = e.BOTTOM; e.BOTTOM = e.TOP; e.TOP = t; }
  return e;
}

/* Ambele fete dintr-o trecere: placa sta ca in programele adevarate ale unei asemenea masini (docs/23 §11.5), ca omul sa o puna la fel. De
   obicei L1 e spre operator, iar la placa mai lata decat lunga, in stanga. Altfel stau: peretii cutiei si frontul de sertar, cu muchia de jos
   spre operator (fata si spatele cutiei, vazute din exterior, cu locasurile excentricelor in sus); laterala mai joasa decat adanca, cu muchia
   din fata in dreapta; montantul, care nu se roteste cat timp masina ia latura lui scurta pe X */
function lieOf(kind: BoardKind, L: number, W: number, { onePass, minLengthMm = START_MACHINE_RULES.minLengthMm }: ProgramOptions): Lie {
  const wide = W > L, up = kind === 'BOX_FRONT' || kind === 'BOX_BACK' ? 'B' : 'A';
  if (!onePass) return { rotated: wide, halfTurn: false, up: 'A' };
  if (wide) return { rotated: kind !== 'DIVIDER' || L < minLengthMm, halfTurn: kind === 'SIDE' || kind === 'DRAWER_FRONT', up };
  return { rotated: false, halfTurn: kind === 'BOX_SIDE', up };
}
/* fata si spatele cutiei, singurele vazute din exterior, se intorc peste latura lunga: muchia de jos ajunge spre operator */
const ONE_PASS_FLIP = 'LONG' as const;

type ProgramPart = Pick<ProductionPart, 'id' | 'kind' | 'length' | 'width' | 'cutLength' | 'cutWidth' | 'thickness' | 'edges' | 'ops' | 'program' | 'trims'>;

/* programele unei piese: niciunul (fara prelucrari), unul, sau doua cand ambele fete au gauri infundate / canale */
export function programsFor(part: ProgramPart, options: ProgramOptions = {}): CncProgram[] {
  if (!part.ops.length) return [];
  const flip = options.flipAxis ?? 'SHORT';
  const cut = options.programSize === 'CUT';
  /* gaurire inainte de cant: placa e mai mica, iar originea se muta cu cantul de pe muchiile L1 / W1 */
  const du = cut ? bandOf(part, 'W1') : 0, dv = cut ? bandOf(part, 'L1') : 0;
  const L = cut ? part.cutLength : part.length, W = cut ? part.cutWidth : part.width, T = part.thickness;
  const lie = lieOf(part.kind, L, W, options), { rotated } = lie;

  const onFace = (f: 'A' | 'B') => part.ops.filter((o) => o.face === f && !(o.kind === 'HOLE' && o.through));
  const a = onFace('A').length, b = onFace('B').length;
  /* fata cu prelucrari infundate se da in sus; cand sunt pe ambele, intai cea cu mai multe (la egalitate, A) */
  const first: 'A' | 'B' = b > a ? 'B' : 'A';
  const oneGo = !!options.onePass;
  const faces: ('A' | 'B')[] = oneGo ? [lie.up] : a > 0 && b > 0 ? [first, first === 'A' ? 'B' : 'A'] : [first];

  return faces.map((up, i) => {
    const place = placementFor(lie, up, oneGo ? ONE_PASS_FLIP : flip), below = oneGo ? { below: true as const } : {};
    const edges = edgesFor(place);
    const edgeAt = (id: FaceId): TableEdge => (Object.keys(edges) as TableEdge[]).find((k) => edges[k] === id) as TableEdge;
    const at = (u: number, v: number): [number, number] => {
      const [x, y] = mapPoint(place, L, W, u - du, v - dv);
      return [clean(x), clean(y)];
    };
    const program: CncProgram = {
      partId: part.id, name: i === 0 ? part.program ?? part.id : `${part.program ?? part.id}_2`, side: (i + 1) as 1 | 2, sides: faces.length as 1 | 2, faceUp: up,
      lx: rotated ? W : L, ly: rotated ? L : W, lz: T, rotated, flip: faces.length > 1 ? flip : null, edges, drills: [], sideDrills: [], grooves: [],
    };
    for (const o of part.ops) {
      if (o.kind === 'GROOVE') {
        if (o.face !== up && !oneGo) continue;
        const [x0, y0] = at(o.u0, o.v0), [x1, y1] = at(o.u1, o.v1);
        program.grooves.push({ x0, y0, x1, y1, width: o.width, depth: o.depth, purpose: o.purpose, ...(o.face === up ? {} : below) });
        continue;
      }
      if (o.face === 'A' || o.face === 'B') {
        /* gaurile de trecere se fac o singura data, in primul program */
        if (o.through ? i > 0 : o.face !== up && !oneGo) continue;
        const [x, y] = at(o.p, o.q);
        program.drills.push({ x, y, d: o.d, depth: o.through ? T : clean(o.depth), through: !!o.through, purpose: o.purpose, ...(o.jointId ? { jointId: o.jointId } : {}), ...(o.through || o.face === up ? {} : below), ...(o.open ? { open: true as const } : {}) });
        continue;
      }
      if (i > 0) continue;
      program.sideDrills.push(sideDrill(o, up, T, edgeAt(o.face), at, L, W, du, dv, cut ? bandOf(part, o.face) : 0));
    }
    const order = (x: { x: number; y: number }, y: { x: number; y: number }) => x.x - y.x || x.y - y.y;
    program.drills.sort((x, y) => x.d - y.d || order(x, y));
    program.sideDrills.sort((x, y) => (x.edge < y.edge ? -1 : x.edge > y.edge ? 1 : 0) || x.d - y.d || order(x, y));
    return program;
  });
}

function sideDrill(
  o: HoleOp, up: 'A' | 'B', T: number, edge: TableEdge, at: (u: number, v: number) => [number, number], L: number, W: number, du: number, dv: number, band: number,
): SideDrill {
  /* p e pe lungul muchiei: u la L1 / L2, v la W1 / W2; q = inaltimea fata de fata B */
  const u = o.face === 'L1' || o.face === 'L2' ? o.p : o.face === 'W1' ? du : L + du;
  const v = o.face === 'L1' ? dv : o.face === 'L2' ? W + dv : o.p;
  const [x, y] = at(u, v);
  return { edge, x, y, z: clean(up === 'A' ? o.q : T - o.q), d: o.d, depth: clean(o.depth - band), purpose: o.purpose, ...(o.jointId ? { jointId: o.jointId } : {}) };
}

/* ------------------------------ orientarea pe desen si pe eticheta ------------------------------ */
export type WorldSide = 'FRONT' | 'BACK' | 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT';
const SIDE_OF: Record<AxisDir, WorldSide> = { '+Z': 'FRONT', '-Z': 'BACK', '+Y': 'TOP', '-Y': 'BOTTOM', '+X': 'RIGHT', '-X': 'LEFT' };
/* incotro priveste fiecare muchie si fata a piesei cand e montata in corp („FATA”, „SUS”…) */
export function faceSides(frame: PartFrame): Record<FaceId, WorldSide> {
  const at = (f: FaceId) => SIDE_OF[faceNormal(frame, f)];
  return { A: at('A'), B: at('B'), L1: at('L1'), L2: at('L2'), W1: at('W1'), W2: at('W2') };
}
/* cum sta piesa pe masa la prima ei asezare (eticheta); fara gauri, sau cu gauri gresite: cu fata A in sus */
export function firstPlacement(part: ProgramPart, options: ProgramOptions = {}, drilled = true): Pick<CncProgram, 'edges' | 'faceUp'> {
  const first = drilled ? programsFor(part, options)[0] : undefined;
  if (first) return first;
  const lie = options.programSize === 'CUT' ? lieOf(part.kind, part.cutLength, part.cutWidth, options) : lieOf(part.kind, part.length, part.width, options);
  return { faceUp: lie.up, edges: edgesFor(placementFor(lie, lie.up, ONE_PASS_FLIP)) };
}
export const programPartEdges = (program: Pick<CncProgram, 'edges'>, bands: EdgeBands): Record<TableEdge, EdgeBands['L1']> => ({
  LEFT: bands[program.edges.LEFT], RIGHT: bands[program.edges.RIGHT], BOTTOM: bands[program.edges.BOTTOM], TOP: bands[program.edges.TOP],
});
